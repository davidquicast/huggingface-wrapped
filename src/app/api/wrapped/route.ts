import { csrfRejection } from "@/infrastructure/security/same-origin";
import { NextResponse } from "next/server";
import { ServerBusyError } from "@/infrastructure/runtime/gate";
import type { WrappedReport } from "@/domain/types";
import { isPublicOrgMember } from "@/infrastructure/hf-hub/org-membership";
import {
  executeGenerateWrapped,
  ForbiddenWrappedAccessError,
  InvalidSubjectError,
} from "@/application/generate-wrapped";
import { GenerateWrappedRequestSchema } from "@/domain/schemas";
import { readServerSession } from "@/infrastructure/auth/session";
import { HandleNotFoundError } from "@/infrastructure/hf-hub/client";
import { busyResponse } from "@/infrastructure/security/busy";
import { checkRateLimit } from "@/infrastructure/security/rate-limit";

export async function POST(req: Request) {
  const forbidden = csrfRejection(req, { json: true });
  if (forbidden) return forbidden;
  const serverSession = await readServerSession();
  if (!serverSession) {
    return NextResponse.json(
      { error: "Authentication with Hugging Face is required." },
      { status: 401 },
    );
  }

  const rl = checkRateLimit(`wrapped:${serverSession.session.username}`, {
    windowMs: 60_000,
    maxRequests: 20,
  });
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Rate limit exceeded. Please wait before regenerating." },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } },
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = GenerateWrappedRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          parsed.error.issues[0]?.message || "Invalid Wrapped request parameters",
      },
      { status: 400 },
    );
  }

  // Organization cards: anyone signed in may unwrap an org, but only its public
  // members put (or keep) its card on the wall, and unwrapping orgs is capped.
  let orgMember = true;
  if (parsed.data.mode === "organization") {
    const org = checkRateLimit(`wrapped-org:${serverSession.session.username}`, { windowMs: 60 * 60_000, maxRequests: 15 });
    if (!org.allowed) {
      return NextResponse.json(
        { error: "You unwrapped many organizations in a short time. Please wait a bit." },
        { status: 429, headers: { "Retry-After": String(org.retryAfterSec) } },
      );
    }
    const handle = parsed.data.organizationHandle?.trim().replace(/^@/, "") ?? "";
    const member = handle ? await isPublicOrgMember(serverSession.session.username, handle) : false;
    // Unknown (the Hub did not answer) is not "not a member": ask to come back.
    if (member === null) return busyResponse(new ServerBusyError(20, "Hugging Face did not answer. Please try again in a moment."))!;
    orgMember = member;
  }

  try {
    const report = await executeGenerateWrapped({
      session: serverSession.session,
      mode: parsed.data.mode,
      organizationHandle: parsed.data.organizationHandle,
      requestedUsername: parsed.data.requestedUsername,
      forceRefresh: parsed.data.forceRefresh,
      // Publishing to the community wall is part of the terms of use (org cards: members only).
      syncGallery: orgMember,
      timeZone: parsed.data.timeZone,
    });
    // Reports cached by older versions may still carry the dataset id: never send it.
    const out: WrappedReport = { ...report, galleryDatasetId: undefined };
    if (!orgMember) out.wallBlocked = "not_org_member";
    return NextResponse.json(out, { headers: { "Cache-Control": "private, no-store" } });
  } catch (err) {
    if (err instanceof ForbiddenWrappedAccessError) {
      return NextResponse.json({ error: err.message }, { status: 403 });
    }
    if (err instanceof InvalidSubjectError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    if (err instanceof HandleNotFoundError) {
      return NextResponse.json({ error: err.message }, { status: 404 });
    }
    const busy = busyResponse(err);
    if (busy) return busy;
    console.error("[wrapped] Generation failed:", (err as Error).message);
    return NextResponse.json(
      { error: "Unable to complete Wrapped generation right now. Please retry." },
      { status: 500 },
    );
  }
}
