import crypto from "node:crypto";
import { headers } from "next/headers";
import { AuthSession } from "@/domain/types";
import { singleton } from "@/infrastructure/runtime/singleton";

const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours

// Signed-out sessions (sid -> expiry): a copy of the seal must stop working too.
// In memory: a restart forgets it, which is bounded by the 12 h session lifetime.
const revokedSessions = () => singleton("revoked-sessions", () => new Map<string, number>());
function revoke(sid: string, expiresAt: number) {
  const now = Date.now();
  const revoked = revokedSessions();
  if (revoked.size > 20_000) for (const [k, exp] of revoked) if (exp <= now) revoked.delete(k);
  revoked.set(sid, expiresAt);
}

/**
 * Root secret for sealing. Production needs a real one: SESSION_SECRET, or the
 * OAuth client secret Hugging Face injects into OAuth Spaces (≥ 32 chars).
 * The fixed development fallback is never used by a production build.
 */
function rootSecret(): string {
  const candidates = [process.env.SESSION_SECRET?.trim(), process.env.OAUTH_CLIENT_SECRET?.trim()];
  const strong = candidates.find((c) => c && c.length >= 32);
  if (strong) return strong;
  const configured = candidates.find(Boolean);
  if (process.env.NODE_ENV === "production") {
    throw new Error("SESSION_SECRET (or OAUTH_CLIENT_SECRET) of at least 32 characters is required in production");
  }
  return configured || process.env.HF_TOKEN?.trim() || "hf-wrapped-2026-ephemeral-dev-fallback";
}

/** Purpose-bound key: a sealed value for one purpose never opens as another. */
export type SealPurpose = "session" | "oauth-tx" | "media";
const keys = new Map<string, Buffer>();
export function purposeKey(purpose: SealPurpose): Buffer {
  const secret = rootSecret();
  const id = `${purpose}:${secret}`;
  let key = keys.get(id);
  if (!key) keys.set(id, (key = Buffer.from(crypto.hkdfSync("sha256", secret, "hfw26-seal", `hfw26:${purpose}`, 32))));
  return key;
}

interface SealedSessionPayload extends AuthSession {
  sid: string;
}

export function sealPayload<T extends object>(payload: T, purpose: SealPurpose = "session"): string {
  const key = purposeKey(purpose);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const json = JSON.stringify(payload);
  const encrypted = Buffer.concat([cipher.update(json, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]).toString("base64url");
}

export function unsealPayload<T>(sealed: string, purpose: SealPurpose = "session"): T | null {
  try {
    const raw = Buffer.from(sealed, "base64url");
    if (raw.length < 29) return null;
    const iv = raw.subarray(0, 12);
    const tag = raw.subarray(12, 28);
    const ciphertext = raw.subarray(28);
    const key = purposeKey(purpose);
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([
      decipher.update(ciphertext),
      decipher.final(),
    ]).toString("utf8");
    return JSON.parse(decrypted) as T;
  } catch {
    return null;
  }
}

export function createSessionSeal(params: {
  username: string;
  displayName: string;
  avatarUrl?: string;
  authMethod: "hf_oauth" | "hf_token";
}): { session: AuthSession; sealedToken: string } {
  const now = Date.now();
  const expiresAt = now + SESSION_TTL_MS;
  const sid = crypto.randomUUID();

  const payload: SealedSessionPayload = {
    sid,
    username: params.username,
    // Bounded, so the seal always fits in a header.
    displayName: params.displayName.slice(0, 120),
    avatarUrl: params.avatarUrl && params.avatarUrl.length <= 1000 ? params.avatarUrl : undefined,
    authMethod: params.authMethod,
    issuedAt: now,
    expiresAt,
  };

  return {
    session: {
      username: payload.username,
      displayName: payload.displayName,
      avatarUrl: payload.avatarUrl,
      authMethod: payload.authMethod,
      issuedAt: payload.issuedAt,
      expiresAt: payload.expiresAt,
    },
    sealedToken: sealPayload(payload),
  };
}

/** Opens a session seal: right key, right shape, not expired, not signed out. */
function openSession(seal: string | null | undefined): SealedSessionPayload | null {
  // A seal is ~400 characters; anything huge is not ours.
  if (!seal || seal.length > 4096) return null;
  const d = unsealPayload<SealedSessionPayload>(seal);
  if (!d || typeof d.username !== "string" || !d.username || typeof d.sid !== "string") return null;
  if (!(typeof d.expiresAt === "number" && Date.now() <= d.expiresAt)) return null;
  return revokedSessions().has(d.sid) ? null : d;
}

export async function readServerSession(): Promise<{ session: AuthSession } | null> {
  // Only the header: a cookie would outlive the visit (see session-token.ts).
  const s = openSession((await headers()).get("x-wrapped-session"));
  if (!s) return null;
  return {
    session: {
      username: s.username,
      displayName: s.displayName,
      avatarUrl: s.avatarUrl,
      authMethod: s.authMethod,
      issuedAt: s.issuedAt,
      expiresAt: s.expiresAt,
    },
  };
}

export async function destroyServerSession(): Promise<void> {
  const seal = (await headers()).get("x-wrapped-session");
  const decoded = seal ? unsealPayload<SealedSessionPayload>(seal) : null;
  if (decoded?.sid) revoke(decoded.sid, decoded.expiresAt);
}
