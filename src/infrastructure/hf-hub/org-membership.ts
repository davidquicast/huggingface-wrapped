import { hubReadHeaders } from "./read-auth";
import { absoluteAvatar } from "./avatar";

export interface PublicOverview {
  isPro: boolean;
  orgs: Array<{ name: string; fullname: string; avatarUrl?: string }>;
}

const cache = new Map<string, { at: number; value: PublicOverview }>();
const TTL_MS = 5 * 60_000;
const MAX_ENTRIES = 5_000;

/** Public profile bits of a user (PRO, public organizations), cached 5 minutes. Null when the Hub did not answer. */
export async function readPublicOverview(username: string): Promise<PublicOverview | null> {
  const key = username.toLowerCase();
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
  try {
    const res = await fetch(`https://huggingface.co/api/users/${encodeURIComponent(username)}/overview`, {
      headers: hubReadHeaders({ Accept: "application/json" }),
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const d = (await res.json()) as { isPro?: boolean; orgs?: Array<{ name?: string; fullname?: string; avatarUrl?: string }> };
    const value: PublicOverview = {
      isPro: Boolean(d.isPro),
      orgs: (d.orgs ?? []).flatMap((o) => (typeof o.name === "string" ? [{ name: o.name, fullname: o.fullname || o.name, avatarUrl: absoluteAvatar(o.avatarUrl) }] : [])),
    };
    cache.delete(key);
    cache.set(key, { at: Date.now(), value });
    if (cache.size > MAX_ENTRIES) cache.delete(cache.keys().next().value!);
    return value;
  } catch {
    return null;
  }
}

/**
 * Is `username` a PUBLIC member of `org` (listed on their Hub profile)? Private
 * memberships are invisible to the app, so those members count as non-members.
 * Null when the Hub did not answer: callers must not grant anything, and must
 * not claim the person is not a member either.
 */
export async function isPublicOrgMember(username: string, org: string): Promise<boolean | null> {
  const o = await readPublicOverview(username);
  return o ? o.orgs.some((x) => x.name.toLowerCase() === org.toLowerCase()) : null;
}
