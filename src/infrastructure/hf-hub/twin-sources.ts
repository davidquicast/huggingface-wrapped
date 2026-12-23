import type { HubSearch, HubSearchHit } from "@/domain/twin-hub";
import type { RepoArtifact, RepoKind, WrappedProfile } from "@/domain/types";
import { normalizeRepo, parseNextLinkHeader, type RawHubRepo } from "./client";
import { hubReadHeaders } from "./read-auth";
import { absoluteAvatar } from "./avatar";

/**
 * Read-only, anonymous, budgeted Hub calls for the Hub Twin.
 * Every call goes through a `HubBudget`: a hard cap on requests, a per-request
 * timeout, an overall deadline and a concurrency limit. No retries, the twin
 * is a bonus feature and must fail soft (callers get null / []).
 */

const HUB = "https://huggingface.co";

export interface HubBudgetOptions {
  /** Hard cap on HTTP requests for one twin computation. Default 48. */
  maxRequests?: number;
  /** Per-request timeout. Default 5 s. */
  timeoutMs?: number;
  /** No new request starts after this many ms. Default 20 s. */
  deadlineMs?: number;
  /** Parallel requests. Default 4. */
  concurrency?: number;
  fetchImpl?: typeof fetch;
}

export class HubBudget {
  readonly maxRequests: number;
  readonly timeoutMs: number;
  readonly concurrency: number;
  private readonly deadline: number;
  private readonly fetchImpl: typeof fetch;
  used = 0;
  failures = 0;
  /** The Hub answered 429: nothing more is sent, the quota is shared with everyone else. */
  limited = false;

  constructor(o: HubBudgetOptions = {}) {
    this.maxRequests = o.maxRequests ?? 48;
    this.timeoutMs = o.timeoutMs ?? 5_000;
    this.concurrency = Math.max(1, o.concurrency ?? 4);
    this.deadline = Date.now() + (o.deadlineMs ?? 20_000);
    this.fetchImpl = o.fetchImpl ?? globalThis.fetch.bind(globalThis);
  }

  /** True when so much failed that "nothing found" would be a guess, not an answer. */
  get unreliable(): boolean {
    return this.limited || Date.now() > this.deadline || this.failures * 4 > this.used;
  }

  get exhausted(): boolean {
    return this.limited || this.used >= this.maxRequests || Date.now() > this.deadline;
  }

  /** GET JSON. Returns {status, data, next page}; status 0 = skipped (budget) or network error. */
  async getJson<T>(url: string): Promise<{ status: number; data: T | null; next?: string | null }> {
    if (this.exhausted) return { status: 0, data: null };
    this.used += 1;
    try {
      const res = await this.fetchImpl(url, {
        headers: hubReadHeaders({ Accept: "application/json", "User-Agent": "hf-wrapped-2026/1.0 (hub-twin)" }),
        signal: AbortSignal.timeout(this.timeoutMs),
        cache: "no-store",
      });
      if (!res.ok) {
        if (res.status === 429) this.limited = true;
        if (res.status !== 404) this.failures += 1;
        return { status: res.status, data: null };
      }
      return { status: res.status, data: (await res.json()) as T, next: parseNextLinkHeader(res.headers.get("link")) };
    } catch {
      this.failures += 1;
      return { status: 0, data: null };
    }
  }

  /** Maps with the budget's concurrency limit, preserving order. */
  async map<T, R>(items: ReadonlyArray<T>, fn: (x: T, i: number) => Promise<R>): Promise<R[]> {
    const out = new Array<R>(items.length);
    let next = 0;
    const worker = async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]!, i);
      }
    };
    await Promise.all(Array.from({ length: Math.min(this.concurrency, items.length) }, worker));
    return out;
  }
}

const PLURAL: Record<RepoKind, string> = { model: "models", dataset: "datasets", space: "spaces" };

function expandFor(kind: RepoKind): string[] {
  const common = ["author", "createdAt", "tags", "likes", "private"];
  if (kind === "model") return [...common, "pipeline_tag", "library_name", "downloads"];
  if (kind === "dataset") return [...common, "downloads"];
  return [...common, "sdk"];
}

function listUrl(kind: RepoKind, params: Array<[string, string]>): string {
  const q = new URLSearchParams(params);
  for (const e of expandFor(kind)) q.append("expand[]", e);
  return `${HUB}/api/${PLURAL[kind]}?${q.toString()}`;
}

/** Newest 100 public repos matching ALL filters. */
export async function searchHubRepos(budget: HubBudget, s: HubSearch): Promise<HubSearchHit[]> {
  const params: Array<[string, string]> = s.filters.map((f) => ["filter", f]);
  params.push(["sort", "createdAt"], ["direction", "-1"], ["limit", "100"]);
  const { data } = await budget.getJson<HubSearchHit[]>(listUrl(s.kind, params));
  return Array.isArray(data) ? data.filter((x) => x && typeof x.id === "string") : [];
}

interface RawOverview {
  user?: string;
  fullname?: string;
  avatarUrl?: string;
  createdAt?: string;
  isPro?: boolean;
  numModels?: number;
  numDatasets?: number;
  numSpaces?: number;
  numPapers?: number;
  numFollowers?: number;
  numFollowing?: number;
  orgs?: Array<{ name?: string }>;
}

export type OverviewResult =
  | { kind: "user"; profile: WrappedProfile }
  /** `/api/users/<x>/overview` is 404 for organizations (and for unknown handles). */
  | { kind: "not_user" }
  | { kind: "error" };

export async function fetchUserOverview(budget: HubBudget, handle: string): Promise<OverviewResult> {
  const { status, data } = await budget.getJson<RawOverview>(
    `${HUB}/api/users/${encodeURIComponent(handle)}/overview`,
  );
  if (status === 404) return { kind: "not_user" };
  if (!data) return { kind: "error" };
  return {
    kind: "user",
    profile: {
      handle: data.user ?? handle,
      displayName: data.fullname?.trim() || data.user || handle,
      subjectType: "user",
      avatarUrl: absoluteAvatar(data.avatarUrl),
      isPro: Boolean(data.isPro),
      createdAt: data.createdAt,
      orgs: (data.orgs ?? []).map((o) => o.name).filter((n): n is string => !!n),
      followers: typeof data.numFollowers === "number" ? data.numFollowers : null,
      following: typeof data.numFollowing === "number" ? data.numFollowing : null,
      orgMembersCount: null,
      lifetimeCounts: {
        models: data.numModels ?? 0,
        datasets: data.numDatasets ?? 0,
        spaces: data.numSpaces ?? 0,
        papers: data.numPapers ?? 0,
      },
    },
  };
}

/**
 * Public repos of one kind CREATED in 2026 by `author` (newest 100 only).
 * `capped`: the page was full and still inside 2026, so there are more.
 * Null when the Hub did not answer (never "they made nothing").
 */
export async function fetchAuthorRepos2026(
  budget: HubBudget,
  kind: RepoKind,
  author: string,
): Promise<{ repos: RepoArtifact[]; capped: boolean } | null> {
  const url = listUrl(kind, [
    ["author", author],
    ["sort", "createdAt"],
    ["direction", "-1"],
    ["limit", "100"],
  ]);
  const { data } = await budget.getJson<RawHubRepo[]>(url);
  if (!Array.isArray(data)) return null;
  const start = Date.parse("2026-01-01T00:00:00Z");
  const end = Date.parse("2027-01-01T00:00:00Z");
  const oldest = Date.parse(data[data.length - 1]?.createdAt ?? "");
  const repos = data
    .filter((r) => {
      const t = r?.createdAt ? Date.parse(r.createdAt) : NaN;
      if (!r || typeof r.id !== "string" || r.private || !(t >= start && t < end)) return false;
      return !(kind === "space" && r.id.toLowerCase() === `${author.toLowerCase()}/readme`);
    })
    .map((r) => normalizeRepo(r, kind, author, "created_2026"));
  return { repos, capped: data.length >= 100 && oldest >= start };
}

/** All public likes of a user, newest first ([] on failure). */
export async function fetchUserLikes(
  budget: HubBudget,
  handle: string,
): Promise<{ ok: boolean; likes: Array<{ repoId: string; kind: string; createdAt: string }> }> {
  const { data } = await budget.getJson<Array<{ createdAt?: string; repo?: { name?: string; type?: string } }>>(
    `${HUB}/api/users/${encodeURIComponent(handle)}/likes`,
  );
  if (!Array.isArray(data)) return { ok: false, likes: [] };
  const likes = data
    .filter((x) => typeof x?.repo?.name === "string")
    .map((x) => ({ repoId: x.repo!.name!, kind: x.repo!.type ?? "model", createdAt: x.createdAt ?? "" }));
  return { ok: true, likes };
}

const repoLikesCache = new Map<string, { at: number; likes: number | null }>();
const REPO_LIKES_TTL_MS = 60 * 60_000;
const REPO_LIKES_MAX = 20_000;

/** Public like count of a repo (private / missing / error → null). Cached 1 h. */
export async function fetchPublicRepoLikes(budget: HubBudget, repoId: string, kind: string): Promise<number | null> {
  const key = `${kind}:${repoId.toLowerCase()}`;
  const hit = repoLikesCache.get(key);
  if (hit && Date.now() - hit.at < REPO_LIKES_TTL_MS) return hit.likes;
  const seg = kind === "dataset" ? "datasets" : kind === "space" ? "spaces" : "models";
  const [owner, name] = repoId.split("/");
  const { status, data } = await budget.getJson<{ likes?: unknown; private?: unknown }>(
    `${HUB}/api/${seg}/${encodeURIComponent(owner ?? "")}/${encodeURIComponent(name ?? "")}?expand[]=likes&expand[]=private`,
  );
  const likes = data && data.private !== true && typeof data.likes === "number" ? data.likes : null;
  // Only cache definite answers (not budget skips, network errors, 429 or 5xx).
  if (status === 200 || (status >= 401 && status <= 404)) {
    repoLikesCache.delete(key);
    repoLikesCache.set(key, { at: Date.now(), likes });
    if (repoLikesCache.size > REPO_LIKES_MAX) repoLikesCache.delete(repoLikesCache.keys().next().value!);
  }
  return likes;
}

/** Users (not orgs) who liked a public repo. Null on failure. Full list in one response. */
export async function fetchRepoLikers(budget: HubBudget, repoId: string, kind: string): Promise<string[] | null> {
  const seg = kind === "dataset" ? "datasets" : kind === "space" ? "spaces" : "models";
  const [o, n] = repoId.split("/");
  const { data } = await budget.getJson<Array<{ user?: string; type?: string }>>(
    `${HUB}/api/${seg}/${encodeURIComponent(o ?? "")}/${encodeURIComponent(n ?? "")}/likers`,
  );
  if (!Array.isArray(data)) return null;
  return data.filter((x) => x && x.type === "user" && typeof x.user === "string").map((x) => x.user!);
}

/** The Hub lists 500 followed accounts per page; past this many pages the list is cut. */
const FOLLOWING_MAX_PAGES = 6;

export interface FollowList {
  /** Lower-cased. */
  handles: string[];
  /** False when there were more pages than we read. */
  complete: boolean;
}

/** Who a user follows, or who follows them, up to `maxPages`. Null on failure. */
export async function fetchFollows(budget: HubBudget, handle: string, list: "following" | "followers", maxPages = FOLLOWING_MAX_PAGES): Promise<FollowList | null> {
  const out: string[] = [];
  let url: string | null = `${HUB}/api/users/${encodeURIComponent(handle)}/${list}`;
  for (let page = 0; url && page < maxPages; page++) {
    const res: { data: Array<{ user?: string }> | null; next?: string | null } = await budget.getJson(url);
    if (!Array.isArray(res.data)) return null;
    for (const x of res.data) if (x?.user) out.push(x.user.toLowerCase());
    url = res.next?.startsWith(`${HUB}/api/`) ? res.next : null;
  }
  return { handles: out, complete: !url };
}
