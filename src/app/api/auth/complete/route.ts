import { NextResponse } from "next/server";
import { exchangeOAuthCode, getOAuthConfig, resolvePublicOrigin, verifyHfAccessToken, verifyOAuthUserInfo } from "@/infrastructure/auth/oauth";
import { isLocalDev, openLoginState } from "@/infrastructure/auth/in-frame-login";
import { attachSessionCookie, createSessionSeal, isRequestHttps } from "@/infrastructure/auth/session";
import { csrfRejection } from "@/infrastructure/security/same-origin";
import { checkRateLimit, clientIp } from "@/infrastructure/security/rate-limit";

const NO_STORE = { "Cache-Control": "no-store" };
const fail = (error: string, status = 400) => NextResponse.json({ error }, { status, headers: NO_STORE });

/** Finishes the in-frame sign-in (called by the callback page with this browser's nonce). */
export async function POST(req: Request) {
  const forbidden = csrfRejection(req, { json: true });
  if (forbidden) return forbidden;
  // Generous (shared addresses): a request without a valid sealed state costs nothing.
  const rl = checkRateLimit(`auth-complete:${clientIp(req)}`, { windowMs: 60_000, maxRequests: 120 });
  if (!rl.allowed) return fail("too_many_attempts", 429);

  const body = (await req.json().catch(() => null)) as { code?: unknown; state?: unknown; nonce?: unknown } | null;
  const code = typeof body?.code === "string" ? body.code : "";
  const state = typeof body?.state === "string" ? body.state : "";
  const nonce = typeof body?.nonce === "string" ? body.nonce : "";
  if (!code || !state || !nonce || code.length > 512 || state.length > 4096) return fail("missing_oauth_parameters");

  const tx = openLoginState(state, nonce);
  if (!tx) return fail("invalid_oauth_state");

  try {
    let user: { username: string; displayName: string; avatarUrl?: string };
    let authMethod: "hf_oauth" | "hf_token";
    if (tx.local) {
      const token = process.env.HF_TOKEN?.trim();
      if (!isLocalDev(resolvePublicOrigin(req)) || !token || code !== "local") return fail("invalid_oauth_state");
      user = await verifyHfAccessToken(token);
      authMethod = "hf_token";
    } else {
      const oauth = getOAuthConfig();
      if (!oauth.enabled || !oauth.clientId || !oauth.clientSecret) return fail("oauth_not_configured", 501);
      const { accessToken } = await exchangeOAuthCode({
        code,
        codeVerifier: tx.verifier,
        redirectUri: tx.redirectUri,
        clientId: oauth.clientId,
        clientSecret: oauth.clientSecret,
      });
      user = await verifyOAuthUserInfo(accessToken);
      authMethod = "hf_oauth";
    }
    const { session, sealedToken } = createSessionSeal({ username: user.username, displayName: user.displayName, avatarUrl: user.avatarUrl, authMethod });
    const res = NextResponse.json(
      { session: sealedToken, user: { username: session.username, displayName: session.displayName, avatarUrl: session.avatarUrl, authMethod } },
      { headers: NO_STORE },
    );
    // Also a cookie, for browsers that allow it (the header is what the app relies on).
    attachSessionCookie(res, sealedToken, isRequestHttps(req));
    return res;
  } catch {
    return fail("oauth_exchange_failed", 502);
  }
}
