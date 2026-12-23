import { NextResponse } from "next/server";
import { findHubTwin } from "@/application/hub-twin";
import { HandleSchema } from "@/domain/schemas";
import { readServerSession } from "@/infrastructure/auth/session";
import { previewAllowed, previewRateKey } from "@/infrastructure/security/preview-mode";
import { busyResponse } from "@/infrastructure/security/busy";
import { checkRateLimit } from "@/infrastructure/security/rate-limit";

/**
 * Hub Twin of the signed-in user (personal Wrapped only): a real public Hub
 * user, named, with the public evidence of the match. Payload: TwinApiPayload
 * in src/application/hub-twin.ts.
 * Test-only: with preview mode on, `?handle=` returns the twin of a previewed user.
 */
export async function GET(req: Request) {
  const s = await readServerSession();
  const asked = new URL(req.url).searchParams.get("handle");
  let handle = s?.session.username ?? null;

  if (asked && asked.toLowerCase() !== handle?.toLowerCase()) {
    const h = HandleSchema.safeParse(asked);
    if (!previewAllowed(s?.session.username) || !h.success) return NextResponse.json({ error: "Not found" }, { status: 404 });
    handle = h.data;
  }
  if (!handle) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

  const rl = checkRateLimit(asked && !s ? previewRateKey(req, null) : `twin:${s?.session.username ?? handle}`, {
    windowMs: 60_000,
    maxRequests: 20,
  });
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Rate limit exceeded." },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } },
    );
  }

  try {
    const payload = await findHubTwin({ handle, persist: handle === s?.session.username });
    return NextResponse.json(payload, {
      headers: { "Cache-Control": payload.available ? "private, max-age=300" : "private, no-store" },
    });
  } catch (err) {
    const busy = busyResponse(err);
    if (busy) return busy;
    return NextResponse.json({ available: false, reason: "unavailable" }, {
      headers: { "Cache-Control": "private, no-store" },
    });
  }
}
