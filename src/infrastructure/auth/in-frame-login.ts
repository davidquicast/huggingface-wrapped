import crypto from "node:crypto";
import { sealPayload, unsealPayload } from "./session";

/**
 * Sign-in that stays inside the Space page (huggingface.co/spaces/<owner>/<name>).
 *
 * The app's iframe navigates itself to Hugging Face's authorize page (allowed:
 * that page may be framed by huggingface.co, which is the Space page), and
 * Hugging Face sends it back to /api/auth/callback in the same iframe. No popup,
 * no new tab, and the address bar never leaves huggingface.co.
 *
 * Cookies of the iframe are often blocked, so nothing relies on them:
 *  - the PKCE verifier travels inside the OAuth `state`, sealed (only this
 *    server can open it) and short-lived;
 *  - the state is bound to the browser that started the sign-in by a random
 *    nonce the app keeps in its own storage: the callback page hands the nonce
 *    back, and a code + state without the matching nonce (a sign-in started
 *    somewhere else, e.g. a link from someone) is refused;
 *  - the resulting session seal is returned to the page and lives only as long
 *    as the page is open (see src/lib/session-token.ts).
 */
export interface LoginState {
  verifier: string;
  redirectUri: string;
  nonceHash: string;
  exp: number;
  /** Local development only: sign in with the server's HF_TOKEN, no OAuth. */
  local?: boolean;
}

const TTL_MS = 10 * 60 * 1000;
const hash = (s: string) => crypto.createHash("sha256").update(s).digest("base64url");

export function newLoginState(p: { verifier: string; redirectUri: string; local?: boolean }): { state: string; nonce: string } {
  const nonce = crypto.randomBytes(24).toString("base64url");
  const payload: LoginState = { verifier: p.verifier, redirectUri: p.redirectUri, nonceHash: hash(nonce), exp: Date.now() + TTL_MS, ...(p.local ? { local: true } : {}) };
  return { state: sealPayload(payload, "oauth-tx"), nonce };
}

/** Opens a state only for the browser holding its nonce, before it expires. */
export function openLoginState(state: string, nonce: string): LoginState | null {
  const s = unsealPayload<LoginState>(state, "oauth-tx");
  if (!s || typeof s.nonceHash !== "string" || typeof s.verifier !== "string" || Date.now() > s.exp) return null;
  const a = Buffer.from(s.nonceHash);
  const b = Buffer.from(hash(nonce));
  return a.length === b.length && crypto.timingSafeEqual(a, b) ? s : null;
}

/** Callback page: hands code + state + this browser's nonce to /api/auth/complete, then opens the app. */
export function callbackPage(): Response {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="darkreader-lock" content="true"><meta name="referrer" content="no-referrer"><title>Signing in</title><style>html,body{height:100%;margin:0}body{display:grid;place-items:center;background:#0B0F19;color:#fff;font:600 18px/1.4 system-ui,sans-serif;text-align:center;padding:24px}</style></head><body><p id="m">Signing you in…</p><script>(function(){var q=new URLSearchParams(location.search);var K="hfw26_login_nonce";var n=null;try{n=sessionStorage.getItem(K);sessionStorage.removeItem(K)}catch(e){}function fail(c){location.replace("/?auth_error="+encodeURIComponent(c))}if(q.get("error"))return fail(q.get("error"));if(!q.get("code")||!q.get("state"))return fail("missing_oauth_parameters");if(!n)return fail("sign_in_not_started_here");history.replaceState(null,"",location.pathname);fetch("/api/auth/complete",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({code:q.get("code"),state:q.get("state"),nonce:n})}).then(function(r){return r.json().then(function(b){if(!r.ok||!b.session)throw b.error||"oauth_exchange_failed";try{sessionStorage.setItem("hfw26_session",b.session)}catch(e){}location.replace("/")})}).catch(function(e){fail(typeof e==="string"?e:"oauth_exchange_failed")})})();</script></body></html>`;
  return new Response(html, {
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
  });
}

/** Local development only (never a deployed Space): sign in with the server's HF_TOKEN. */
export function isLocalDev(origin: string): boolean {
  const host = new URL(origin).hostname;
  return process.env.NODE_ENV !== "production" && (host === "localhost" || host === "127.0.0.1" || host === "::1");
}
