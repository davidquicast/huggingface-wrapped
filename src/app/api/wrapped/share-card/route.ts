import { csrfRejection } from "@/infrastructure/security/same-origin";
import { NextResponse } from "next/server";
import { isPublicOrgMember } from "@/infrastructure/hf-hub/org-membership";
import {
  DeleteShareCardRequestSchema,
  HandleSchema,
  ShareCardFormatSchema,
} from "@/domain/schemas";
import { SubjectType } from "@/domain/types";
import { readServerSession } from "@/infrastructure/auth/session";
import {
  deleteLocalWrappedCache,
  readCachedReport,
  readCachedShareCardPng,
  writeCachedShareCardPng,
} from "@/infrastructure/cache/wrapped-cache";
import { removeShareCardFromDataset } from "@/infrastructure/dataset/gallery-client";
import { previewAllowed } from "@/infrastructure/security/preview-mode";
import { generateShareCardAssets } from "@/infrastructure/render/share-card";
import { busyResponse } from "@/infrastructure/security/busy";
import { checkRateLimit, clientIp } from "@/infrastructure/security/rate-limit";

export async function GET(req: Request) {
  const serverSession = await readServerSession();
  const url = new URL(req.url);
  // Test-only preview mode (see preview-mode.ts): render any cached report.
  const preview = url.searchParams.get("preview") === "1" && previewAllowed(serverSession?.session.username);
  if (!serverSession && !preview) {
    return NextResponse.json(
      { error: "Authentication required" },
      { status: 401 },
    );
  }

  const rl = checkRateLimit(`card:${serverSession?.session.username ?? clientIp(req)}`, { windowMs: 60_000, maxRequests: 60 });
  if (!rl.allowed) {
    return NextResponse.json({ error: "Too many images in a short time. Please wait a moment." }, { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } });
  }

  const modeParam = url.searchParams.get("mode") || "individual";
  const formatParam = url.searchParams.get("format") || "portrait";
  const handleParam = url.searchParams.get("handle");
  const download = url.searchParams.get("download") === "1";

  const formatParsed = ShareCardFormatSchema.safeParse(formatParam);
  if (!formatParsed.success) {
    return NextResponse.json({ error: "Invalid format" }, { status: 400 });
  }
  const format = formatParsed.data;

  let subjectType: SubjectType = "user";
  let targetHandle = serverSession?.session.username ?? "";

  if (modeParam === "individual" && preview) {
    const h = HandleSchema.safeParse(handleParam ?? "");
    if (!h.success) return NextResponse.json({ error: "Valid handle is required" }, { status: 400 });
    targetHandle = h.data;
  } else if (modeParam === "individual") {
    if (
      serverSession &&
      handleParam &&
      handleParam.trim().toLowerCase() !==
        serverSession.session.username.toLowerCase()
    ) {
      return NextResponse.json(
        { error: "Forbidden: cannot access another user's personal share card." },
        { status: 403 },
      );
    }
  } else if (modeParam === "organization") {
    const h = HandleSchema.safeParse(handleParam ?? "");
    if (!h.success) {
      return NextResponse.json(
        { error: "Valid organization handle is required" },
        { status: 400 },
      );
    }
    subjectType = "organization";
    targetHandle = h.data;
  } else {
    return NextResponse.json({ error: "Invalid mode" }, { status: 400 });
  }

  const report = await readCachedReport(subjectType, targetHandle);
  if (!report) {
    return NextResponse.json(
      { error: "Generate this Wrapped report first before exporting its share card." },
      { status: 404 },
    );
  }

  let png = await readCachedShareCardPng(
    subjectType,
    report.profile.handle,
    format,
    report.sourceFingerprint,
  );
  if (!png) {
    try {
      png = (await generateShareCardAssets({ report, format })).png;
    } catch (err) {
      const busy = busyResponse(err);
      if (busy) return busy;
      console.error("[share-card] Render failed:", (err as Error).name);
      return NextResponse.json({ error: "Could not render the image. Please retry." }, { status: 500 });
    }
    await writeCachedShareCardPng(
      subjectType,
      report.profile.handle,
      format,
      report.sourceFingerprint,
      png,
    ).catch(() => undefined);
  }

  return new NextResponse(new Uint8Array(png), {
    status: 200,
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "private, no-store",
      ...(download
        ? {
            "Content-Disposition": `attachment; filename="hf-wrapped-2026-${report.profile.handle}-${format}.png"`,
          }
        : {}),
    },
  });
}

export async function DELETE(req: Request) {
  const forbidden = csrfRejection(req, { json: true });
  if (forbidden) return forbidden;
  const serverSession = await readServerSession();
  if (!serverSession) {
    return NextResponse.json(
      { error: "Authentication required" },
      { status: 401 },
    );
  }

  const rl = checkRateLimit(`remove:${serverSession.session.username}`, { windowMs: 10 * 60_000, maxRequests: 10 });
  if (!rl.allowed) {
    return NextResponse.json({ error: "Too many removals in a short time. Please wait a bit." }, { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = DeleteShareCardRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid parameters" }, { status: 400 });
  }

  const subjectType: SubjectType =
    parsed.data.mode === "organization" ? "organization" : "user";
  const targetHandle =
    subjectType === "organization"
      ? parsed.data.organizationHandle?.trim().replace(/^@/, "")
      : serverSession.session.username;

  if (!targetHandle) {
    return NextResponse.json(
      { error: "Organization handle is required" },
      { status: 400 },
    );
  }

  // Organization cards can only be removed by a public member of that organization.
  if (subjectType === "organization") {
    const member = await isPublicOrgMember(serverSession.session.username, targetHandle);
    if (member === null) {
      return NextResponse.json({ error: "Hugging Face did not answer. Please try again in a moment." }, { status: 503, headers: { "Retry-After": "20" } });
    }
    if (!member) {
      return NextResponse.json(
        { error: "Only members of this organization can remove its card." },
        { status: 403 },
      );
    }
  }

  const result = await removeShareCardFromDataset({
    handle: targetHandle,
    subjectType,
  });

  // Nothing about the subject stays on this server either.
  await deleteLocalWrappedCache(subjectType, targetHandle);

  if (result.error) console.error("[share-card] Wall removal failed:", result.error);
  // No dataset id or raw upstream error in the response.
  return NextResponse.json({
    ok: result.removed,
    error: result.removed ? undefined : "Could not remove the card right now. Please retry.",
  });
}
