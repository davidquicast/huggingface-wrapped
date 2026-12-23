import crypto from "node:crypto";
import { purposeKey } from "./session";

/**
 * Short-lived, signed access to one wall image. <img> requests cannot carry the
 * session header, and cookies are often blocked inside the Hugging Face iframe,
 * so the signed-in /api/gallery response hands out image URLs with a token.
 *
 * Format `<expiry, base36 hours>.<HMAC>`. The expiry is rounded to the hour, so
 * the URL of an image stays the same between visits and the browser cache works.
 */
const HOUR_MS = 60 * 60 * 1000;
const MEDIA_TTL_HOURS = 3;

function signature(kind: string, handle: string, exp: string): string {
  return crypto.createHmac("sha256", purposeKey("media")).update(`${kind}\n${handle.toLowerCase()}\n${exp}`).digest("base64url").slice(0, 27);
}

export function signMediaToken(kind: string, handle: string, now = Date.now()): string {
  const exp = (Math.floor(now / HOUR_MS) + MEDIA_TTL_HOURS).toString(36);
  return `${exp}.${signature(kind, handle, exp)}`;
}

export function verifyMediaToken(token: string | null, kind: string, handle: string, now = Date.now()): boolean {
  const [exp, sig, extra] = (token ?? "").split(".");
  if (!exp || !sig || extra !== undefined || !/^[0-9a-z]{1,8}$/.test(exp)) return false;
  if (Number.parseInt(exp, 36) * HOUR_MS <= now) return false;
  const a = Buffer.from(sig);
  const b = Buffer.from(signature(kind, handle, exp));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
