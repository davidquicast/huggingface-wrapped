import { NextResponse } from "next/server";
import { buildAuthorizeUrl, generatePkcePair, getOAuthConfig, resolvePublicOrigin } from "@/infrastructure/auth/oauth";
import { isLocalDev, newLoginState } from "@/infrastructure/auth/in-frame-login";
import { csrfRejection } from "@/infrastructure/security/same-origin";
import { checkRateLimit, clientIp } from "@/infrastructure/security/rate-limit";

const NO_STORE = { "Cache-Control": "no-store" };

/** Starts a sign-in that stays inside the Space page (see in-frame-login.ts). */
export async function POST(req: Request) {
  const forbidden = csrfRejection(req, { json: false });
  if (forbidden) return forbidden;
  // Generous: a whole office or conference can share one address, and this only seals a state.
  const rl = checkRateLimit(`auth-start:${clientIp(req)}`, { windowMs: 60_000, maxRequests: 120 });
  if (!rl.allowed) return NextResponse.json({ error: "Too many sign-in attempts" }, { status: 429, headers: NO_STORE });

  const origin = resolvePublicOrigin(req);
  const redirectUri = `${origin}/api/auth/callback`;
  const oauth = getOAuthConfig();

  if (!oauth.enabled || !oauth.clientId) {
    // Local development without OAuth: the server's HF_TOKEN signs in (never on a deployed Space).
    if (!isLocalDev(origin) || !process.env.HF_TOKEN?.trim()) {
      return NextResponse.json({ error: "Sign-in with Hugging Face is not configured on this server." }, { status: 501, headers: NO_STORE });
    }
    const { state, nonce } = newLoginState({ verifier: "local", redirectUri, local: true });
    const url = `${redirectUri}?${new URLSearchParams({ code: "local", state })}`;
    return NextResponse.json({ url, nonce }, { headers: NO_STORE });
  }

  const silent = new URL(req.url).searchParams.get("silent") === "1";
  const { verifier, challenge } = generatePkcePair();
  const { state, nonce } = newLoginState({ verifier, redirectUri });
  const url = buildAuthorizeUrl({ clientId: oauth.clientId, redirectUri, scopes: oauth.scopes, state, codeChallenge: challenge, silent });
  return NextResponse.json({ url, nonce }, { headers: NO_STORE });
}
