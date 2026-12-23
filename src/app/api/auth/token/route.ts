import { csrfRejection } from "@/infrastructure/security/same-origin";
import { NextResponse } from "next/server";
import { TokenSignInRequestSchema } from "@/domain/schemas";
import { verifyHfAccessToken } from "@/infrastructure/auth/oauth";
import {
  attachSessionCookie,
  createSessionSeal,
  isRequestHttps,
} from "@/infrastructure/auth/session";
import { fetchWrappedProfile } from "@/infrastructure/hf-hub/client";
import { checkRateLimit, clientIp } from "@/infrastructure/security/rate-limit";

/**
 * Local development only: sign in by pasting a token. In production people sign
 * in with Hugging Face OAuth and the app never handles a token of theirs.
 */
export async function POST(req: Request) {
  if (process.env.NODE_ENV === "production") return NextResponse.json({ error: "Not found" }, { status: 404 });
  const forbidden = csrfRejection(req, { json: true });
  if (forbidden) return forbidden;
  const ip = clientIp(req);

  const rl = checkRateLimit(`auth-token:${ip}`, {
    windowMs: 60_000,
    maxRequests: 15,
  });
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many authentication attempts. Please wait a moment." },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } },
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = TokenSignInRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid token format" },
      { status: 400 },
    );
  }

  try {
    const verified = await verifyHfAccessToken(parsed.data.token);
    // Enrich avatarUrl from user overview if missing
    let avatarUrl = verified.avatarUrl;
    if (!avatarUrl) {
      try {
        const profile = await fetchWrappedProfile(verified.username, "user");
        avatarUrl = profile.avatarUrl;
      } catch {
        // Optional enrichment
      }
    }

    const { session, sealedToken } = createSessionSeal({
      username: verified.username,
      displayName: verified.displayName,
      avatarUrl,
      authMethod: "hf_token",
    });

    const isHttps = isRequestHttps(req);
    const res = NextResponse.json({
      authenticated: true,
      user: {
        username: session.username,
        displayName: session.displayName,
        avatarUrl: session.avatarUrl,
        authMethod: session.authMethod,
      },
      // Opaque encrypted session seal (contains zero HF tokens) for iframe compatibility
      sessionSeal: sealedToken,
    });
    attachSessionCookie(res, sealedToken, isHttps);
    return res;
  } catch {
    return NextResponse.json(
      { error: "This token could not be verified." },
      { status: 401 },
    );
  }
}
