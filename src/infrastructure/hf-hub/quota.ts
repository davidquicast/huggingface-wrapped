import diagnostics from "node:diagnostics_channel";
import { singleton } from "@/infrastructure/runtime/singleton";

/**
 * What is left of the Hub quota that every visitor of this container shares.
 *
 * Hub limits are fixed 5-minute windows, counted per IP for anonymous reads
 * (500 API requests, 100 pages) and per account with a token
 * (https://huggingface.co/docs/hub/rate-limits). Each response says what
 * remains: `RateLimit: "api";r=412;t=93`. We listen to those headers on
 * Node's own fetch (undici diagnostics channel, observe only), so every Hub
 * call counts without each caller having to report it.
 */
export type HubBucket = "api" | "pages" | "resolvers";

interface Left {
  remaining: number;
  resetAt: number;
}

const state = () => singleton("hub-quota", () => ({ left: new Map<HubBucket, Left>(), installed: false }));

/** Parses a RateLimit header and remembers it. */
export function noteRateLimit(header: string | null | undefined, now = Date.now()): void {
  const m = /"(api|pages|resolvers)"\s*;\s*r=(\d+)\s*;\s*t=(\d+)/.exec(header ?? "");
  if (!m) return;
  const bucket = m[1] as HubBucket;
  const next: Left = { remaining: Number(m[2]), resetAt: now + Number(m[3]) * 1000 };
  const prev = state().left.get(bucket);
  // Parallel responses arrive out of order: within one window the lowest count is the latest.
  const sameWindow = prev && Math.abs(prev.resetAt - next.resetAt) < 5_000 && prev.resetAt > now;
  state().left.set(bucket, sameWindow ? { ...next, remaining: Math.min(prev.remaining, next.remaining) } : next);
}

/** Seconds until `cost` requests fit, or 0 when they fit now (or nothing is known). */
export function hubQuotaWait(cost: Partial<Record<HubBucket, number>>, now = Date.now()): number {
  let wait = 0;
  for (const [bucket, need] of Object.entries(cost) as Array<[HubBucket, number]>) {
    const l = state().left.get(bucket);
    if (l && l.resetAt > now && l.remaining < need) wait = Math.max(wait, Math.ceil((l.resetAt - now) / 1000));
  }
  return wait;
}

export function resetHubQuota(): void {
  state().left.clear();
}

/** undici keeps headers as [k, v, ...] (strings or Buffers); older versions as one string. */
function headerValue(raw: unknown, name: string): string | null {
  if (typeof raw === "string") return new RegExp(`^${name}:\\s*(.*)$`, "im").exec(raw)?.[1]?.trim() ?? null;
  if (!Array.isArray(raw)) return null;
  for (let i = 0; i + 1 < raw.length; i += 2) if (String(raw[i]).toLowerCase() === name) return String(raw[i + 1]);
  return null;
}

/** Starts listening (once). Calls made with another token (dataset, inference) have their own quota: ignored. */
export function observeHubQuota(origin = "https://huggingface.co"): void {
  if (state().installed) return;
  state().installed = true;
  diagnostics.subscribe("undici:request:headers", (message) => {
    try {
      const { request, response } = message as {
        request: { origin?: unknown; headers?: unknown };
        response: { headers?: unknown };
      };
      if (String(request.origin) !== origin) return;
      const auth = headerValue(request.headers, "authorization");
      if (auth && auth !== `Bearer ${process.env.HF_PUBLIC_READ_TOKEN?.trim()}`) return;
      noteRateLimit(headerValue(response.headers, "ratelimit"));
    } catch {
      // Observing must never break a request.
    }
  });
}
