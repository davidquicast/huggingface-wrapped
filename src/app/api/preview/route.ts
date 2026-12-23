import { csrfRejection } from "@/infrastructure/security/same-origin";
import { NextResponse } from "next/server";
import { z } from "zod";
import { executeGenerateWrapped, InvalidSubjectError } from "@/application/generate-wrapped";
import { HandleSchema } from "@/domain/schemas";
import { readServerSession } from "@/infrastructure/auth/session";
import { HandleNotFoundError } from "@/infrastructure/hf-hub/client";
import { previewAllowed, previewRateKey } from "@/infrastructure/security/preview-mode";
import { busyResponse } from "@/infrastructure/security/busy";
import { checkRateLimit } from "@/infrastructure/security/rate-limit";

/**
 * Test-only: the Wrapped of any public user or organization, without signing
 * in as them. See src/infrastructure/security/preview-mode.ts for the rules.
 * Disabled → 404, as if the route did not exist.
 */
const PreviewRequestSchema = z.object({
  kind: z.enum(["user", "organization"]),
  handle: HandleSchema,
  forceRefresh: z.boolean().optional().default(false),
  timeZone: z
    .string()
    .trim()
    .max(64)
    .regex(/^[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+){0,2}$|^UTC$/, "Invalid time zone")
    .optional(),
});

export async function POST(req: Request) {
  const forbidden = csrfRejection(req, { json: true });
  if (forbidden) return forbidden;
  const s = await readServerSession();
  if (!previewAllowed(s?.session.username)) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const rl = checkRateLimit(previewRateKey(req, s?.session.username ?? null), { windowMs: 60_000, maxRequests: 10 });
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Rate limit exceeded. Please wait a moment." },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } },
    );
  }

  const parsed = PreviewRequestSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid request" }, { status: 400 });
  }
  const { kind, handle, forceRefresh, timeZone } = parsed.data;

  try {
    const report = await executeGenerateWrapped({
      // Synthetic subject: only the handle is used, nothing is signed in as them.
      session: { username: handle, displayName: handle, authMethod: "hf_token", issuedAt: 0, expiresAt: 0 },
      mode: kind === "organization" ? "organization" : "individual",
      organizationHandle: kind === "organization" ? handle : undefined,
      forceRefresh,
      // Previews are never published to the community wall.
      syncGallery: false,
      timeZone,
    });
    return NextResponse.json({ ...report, preview: true }, { status: 200 });
  } catch (err) {
    if (err instanceof InvalidSubjectError) return NextResponse.json({ error: err.message }, { status: 400 });
    if (err instanceof HandleNotFoundError) return NextResponse.json({ error: err.message }, { status: 404 });
    const busy = busyResponse(err);
    if (busy) return busy;
    console.error("[preview] Generation failed:", (err as Error).message);
    return NextResponse.json({ error: "Unable to generate this preview right now. Please retry." }, { status: 500 });
  }
}
