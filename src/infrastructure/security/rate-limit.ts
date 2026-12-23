import { singleton } from "@/infrastructure/runtime/singleton";

const buckets = singleton("rate-limit", () => new Map<string, number[]>());
const MAX_KEYS = 10_000;
/** Longest window in use (organizations per hour). */
const MAX_WINDOW_MS = 60 * 60_000;

/** Drops buckets with no recent hits so the map cannot grow without bound. */
function sweep(now: number) {
  for (const [k, hits] of buckets) if (!hits.length || now - hits[hits.length - 1]! > MAX_WINDOW_MS) buckets.delete(k);
  // Still too many live keys (flood of distinct keys): drop the oldest.
  while (buckets.size > MAX_KEYS) {
    const oldest = buckets.keys().next().value;
    if (oldest === undefined) break;
    buckets.delete(oldest);
  }
}

export function checkRateLimit(
  key: string,
  options: { windowMs?: number; maxRequests?: number } = {},
): { allowed: boolean; remaining: number; retryAfterSec: number } {
  const windowMs = options.windowMs ?? 60_000;
  const maxRequests = options.maxRequests ?? 30;
  const now = Date.now();
  if (buckets.size > MAX_KEYS) sweep(now);

  const hits = (buckets.get(key) ?? []).filter((ts) => now - ts < windowMs);
  if (hits.length >= maxRequests) {
    const oldest = hits[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((windowMs - (now - oldest)) / 1000));
    buckets.set(key, hits);
    return { allowed: false, remaining: 0, retryAfterSec };
  }

  hits.push(now);
  buckets.delete(key); // re-insert: Map order = least recently used first
  buckets.set(key, hits);
  return {
    allowed: true,
    remaining: Math.max(0, maxRequests - hits.length),
    retryAfterSec: 0,
  };
}

/**
 * Client IP for rate limits. X-Forwarded-For is "client, proxy1, proxy2": the
 * left part can be written by the client, the right part is added by the
 * proxies in front of the app. TRUSTED_PROXY_HOPS = how many proxies append to
 * it (the entry that many places from the right is the client as seen by the
 * first trusted proxy). On a Hugging Face Space (SPACE_ID is set by the
 * platform) the default is 1: measured on the deployed Space, its proxy sends a
 * single entry and appends the real address after anything the client sends.
 * Elsewhere, unset means the leftmost entry.
 */
export function clientIp(req: Request): string {
  const xff = (req.headers.get("x-forwarded-for") ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const hops = trustedProxyHops();
  if (xff.length && Number.isFinite(hops) && hops > 0) return xff[Math.max(0, xff.length - hops)]!;
  return xff[0] || req.headers.get("x-real-ip") || "local";
}

function trustedProxyHops(): number {
  const raw = process.env.TRUSTED_PROXY_HOPS?.trim();
  if (raw) return Number.parseInt(raw, 10);
  return process.env.SPACE_ID ? 1 : 0;
}
