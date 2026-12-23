import { hubReadHeaders } from "./read-auth";
import { type ActivityDigest, digestActivity, type FeedType, fetchActivity2026, fetchProfileExtras2026 } from "./activity";
import {
  LikeEvent,
  PaperArtifact,
  RepoArtifact,
  RepoKind,
  SocialSummary2026,
  SourceEndpointHealth,
  SubjectType,
  WrappedProfile,
  YEAR_END_ISO,
  YEAR_START_ISO,
} from "@/domain/types";
import { absoluteAvatar } from "./avatar";

const HUB_BASE_URL = "https://huggingface.co";
const DEFAULT_TIMEOUT_MS = 14_000;
const MAX_RETRIES = 4;
/** The listings accept 1000 when the fields are named with expand[]; nearly every account fits in one page. */
const PAGE_LIMIT = 1000;
const MAX_PAGES_PER_PASS = 10;
const LISTING_FIELDS: Record<RepoKind, string[]> = {
  model: ["createdAt", "lastModified", "author", "private", "likes", "downloads", "tags", "pipeline_tag", "library_name", "cardData"],
  dataset: ["createdAt", "lastModified", "author", "private", "likes", "downloads", "tags"],
  space: ["createdAt", "lastModified", "author", "private", "likes", "tags", "sdk"],
};

export class HandleNotFoundError extends Error {
  constructor(handle: string, subjectType: SubjectType) {
    super(
      `${subjectType === "organization" ? "Organization" : "User"} "${handle}" was not found on Hugging Face.`,
    );
    this.name = "HandleNotFoundError";
  }
}

export class HubUpstreamError extends Error {
  readonly status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.name = "HubUpstreamError";
    this.status = status;
  }
}

export function isTimestampIn2026Utc(iso: string | undefined | null): boolean {
  if (!iso || typeof iso !== "string") return false;
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return false;
  return ms >= Date.parse(YEAR_START_ISO) && ms < Date.parse(YEAR_END_ISO);
}

export function isTimestampBefore2026Utc(iso: string | undefined | null): boolean {
  if (!iso || typeof iso !== "string") return false;
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return false;
  return ms < Date.parse(YEAR_START_ISO);
}

export function parseNextLinkHeader(linkHeader: string | null): string | null {
  if (!linkHeader) return null;
  const parts = linkHeader.split(",");
  for (const part of parts) {
    const match = part.match(/<([^>]+)>\s*;\s*rel="next"/i);
    if (match?.[1]) {
      return match[1];
    }
  }
  return null;
}

async function fetchJsonWithRetry<T>(
  url: string,
  options: { token?: string; timeoutMs?: number; retries?: number } = {},
): Promise<{ data: T; linkHeader: string | null; status: number }> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxRetries = options.retries ?? MAX_RETRIES;
  let lastError: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const headers: Record<string, string> = {
        Accept: "application/json",
        "User-Agent": "hf-wrapped-2026/1.0",
      };
      if (options.token) {
        headers.Authorization = `Bearer ${options.token}`;
      } else {
        Object.assign(headers, hubReadHeaders({}));
      }

      const res = await fetch(url, {
        headers,
        signal: controller.signal,
        cache: "no-store",
      });

      if (res.ok) {
        const data = (await res.json()) as T;
        return {
          data,
          linkHeader: res.headers.get("link"),
          status: res.status,
        };
      }

      if (res.status === 404) {
        throw new HubUpstreamError(`Not found: ${url}`, 404);
      }

      const retryable = res.status === 429 || res.status >= 500;
      if (!retryable || attempt === maxRetries) {
        const text = await res.text().catch(() => "");
        throw new HubUpstreamError(
          `Hub API error ${res.status} for ${url}: ${text.slice(0, 180)}`,
          res.status,
        );
      }

      const retryAfterSec = Number(res.headers.get("retry-after"));
      const delayMs =
        !Number.isNaN(retryAfterSec) && retryAfterSec > 0
          ? Math.min(retryAfterSec * 1000, 5000)
          : 400 * Math.pow(2, attempt);
      await new Promise((r) => setTimeout(r, delayMs));
    } catch (err) {
      if (err instanceof HubUpstreamError && err.status === 404) {
        throw err;
      }
      lastError = err;
      if (attempt === maxRetries) {
        if (err instanceof HubUpstreamError) throw err;
        throw new HubUpstreamError(
          `Network error fetching ${url}: ${(err as Error).message}`,
        );
      }
      await new Promise((r) => setTimeout(r, 400 * Math.pow(2, attempt)));
    } finally {
      clearTimeout(timer);
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new HubUpstreamError(`Failed to fetch ${url}`);
}

interface RawUserOverview {
  _id?: string;
  avatarUrl?: string;
  isPro?: boolean;
  fullname?: string;
  user?: string;
  details?: string;
  createdAt?: string;
  numModels?: number;
  numDatasets?: number;
  numSpaces?: number;
  numPapers?: number;
  numFollowers?: number;
  numKernels?: number;
  numLikes?: number;
  numUpvotes?: number;
  numFollowing?: number;
  orgs?: Array<{ name?: string }>;
}

interface RawOrgOverview {
  _id?: string;
  avatarUrl?: string;
  fullname?: string;
  name?: string;
  details?: string;
  isVerified?: boolean;
  numUsers?: number;
  numModels?: number;
  numDatasets?: number;
  numSpaces?: number;
  numPapers?: number;
  numFollowers?: number;
  numKernels?: number;
}

export async function fetchWrappedProfile(
  handle: string,
  subjectType: SubjectType,
): Promise<WrappedProfile> {
  const cleanHandle = handle.trim().replace(/^@/, "");
  const endpoint =
    subjectType === "organization"
      ? `${HUB_BASE_URL}/api/organizations/${encodeURIComponent(cleanHandle)}/overview`
      : `${HUB_BASE_URL}/api/users/${encodeURIComponent(cleanHandle)}/overview`;

  try {
    if (subjectType === "organization") {
      const { data } = await fetchJsonWithRetry<RawOrgOverview>(endpoint);
      return {
        handle: data.name ?? cleanHandle,
        displayName: data.fullname?.trim() || data.name || cleanHandle,
        subjectType: "organization",
        avatarUrl: absoluteAvatar(data.avatarUrl),
        bio: data.details?.trim() || undefined,
        isVerified: Boolean(data.isVerified),
        followers: typeof data.numFollowers === "number" ? data.numFollowers : null,
        following: null,
        orgMembersCount: typeof data.numUsers === "number" ? data.numUsers : null,
        hubTotals: { kernels: data.numKernels },
        lifetimeCounts: {
          models: data.numModels ?? 0,
          datasets: data.numDatasets ?? 0,
          spaces: data.numSpaces ?? 0,
          papers: data.numPapers ?? 0,
        },
      };
    }

    const { data } = await fetchJsonWithRetry<RawUserOverview>(endpoint);
    return {
      handle: data.user ?? cleanHandle,
      displayName: data.fullname?.trim() || data.user || cleanHandle,
      subjectType: "user",
      avatarUrl: absoluteAvatar(data.avatarUrl),
      bio: data.details?.trim() || undefined,
      isPro: Boolean(data.isPro),
      createdAt: data.createdAt,
      orgs: (data.orgs ?? []).map((o) => o.name).filter((n): n is string => Boolean(n)),
      followers: typeof data.numFollowers === "number" ? data.numFollowers : null,
      following: typeof data.numFollowing === "number" ? data.numFollowing : null,
      orgMembersCount: null,
      hubTotals: { likes: data.numLikes, upvotes: data.numUpvotes, kernels: data.numKernels },
      lifetimeCounts: {
        models: data.numModels ?? 0,
        datasets: data.numDatasets ?? 0,
        spaces: data.numSpaces ?? 0,
        papers: data.numPapers ?? 0,
      },
    };
  } catch (err) {
    if (err instanceof HubUpstreamError && err.status === 404) {
      throw new HandleNotFoundError(cleanHandle, subjectType);
    }
    // Never invent a profile with zero counts: a story of zeros would be cached
    // and published. The caller serves the previous report or asks to retry.
    throw err instanceof HubUpstreamError ? err : new HubUpstreamError(`Hub overview unavailable for ${cleanHandle}: ${(err as Error).message}`);
  }
}

export interface RawHubRepo {
  id: string;
  author?: string;
  likes?: number;
  downloads?: number;
  private?: boolean;
  createdAt?: string;
  lastModified?: string;
  pipeline_tag?: string;
  library_name?: string;
  libraryName?: string;
  sdk?: string;
  tags?: string[];
  cardData?: {
    license?: string | string[];
    language?: string | string[];
    library_name?: string;
    pipeline_tag?: string;
    sdk?: string;
    base_model?: string | string[];
  };
}

const KNOWN_LANG_CODES = new Set([
  "en", "es", "fr", "de", "it", "pt", "zh", "ja", "ko", "ar", "hi", "ru",
  "nl", "pl", "tr", "vi", "th", "id", "uk", "sv", "bn", "sw", "jv", "multilingual",
]);

export function normalizeRepo(
  raw: RawHubRepo,
  kind: RepoKind,
  fallbackAuthor: string,
  activityType: "created_2026" | "maintained_2026",
): RepoArtifact {
  const tags = Array.isArray(raw.tags)
    ? raw.tags.filter((t): t is string => typeof t === "string")
    : [];

  const baseModels = new Set<string>();
  for (const tag of tags) {
    if (tag.startsWith("base_model:")) {
      const rest = tag.slice("base_model:".length);
      // Skip qualifier prefixes like base_model:finetune:org/model and grab the underlying model id
      const parts = rest.split(":");
      const modelId =
        parts.length >= 2 &&
        ["finetune", "adapter", "merge", "quantized"].includes(parts[0] ?? "")
          ? parts.slice(1).join(":")
          : rest;
      if (modelId.includes("/")) baseModels.add(modelId);
    }
  }
  if (raw.cardData?.base_model) {
    const bm = raw.cardData.base_model;
    const list = Array.isArray(bm) ? bm : [bm];
    for (const entry of list) {
      if (typeof entry === "string" && entry.includes("/")) {
        baseModels.add(entry);
      }
    }
  }

  // The card says which languages a repo covers. Bare tags ("it", "id") are only
  // a fallback: they are also free tags ("it" for instruction-tuned models).
  const languages = new Set<string>();
  const hasCard = Boolean(raw.cardData);
  for (const tag of tags) {
    if (!hasCard && KNOWN_LANG_CODES.has(tag.toLowerCase())) {
      languages.add(tag.toLowerCase());
    } else if (tag.startsWith("language:")) {
      languages.add(tag.slice("language:".length).toLowerCase());
    }
  }
  if (raw.cardData?.language) {
    const langList = Array.isArray(raw.cardData.language)
      ? raw.cardData.language
      : [raw.cardData.language];
    for (const l of langList) {
      if (typeof l === "string" && l.trim()) languages.add(l.trim().toLowerCase());
    }
  }

  let license: string | undefined;
  const licenseTag = tags.find((t) => t.startsWith("license:"));
  if (licenseTag) {
    license = licenseTag.slice("license:".length);
  } else if (typeof raw.cardData?.license === "string") {
    license = raw.cardData.license;
  } else if (Array.isArray(raw.cardData?.license) && raw.cardData.license[0]) {
    license = raw.cardData.license[0];
  }

  const pipelineTag =
    raw.pipeline_tag ??
    raw.cardData?.pipeline_tag ??
    tags.find((t) => t.startsWith("task_categories:"))?.slice("task_categories:".length);

  const libraryName =
    raw.library_name ?? raw.libraryName ?? raw.cardData?.library_name;

  const sdk = raw.sdk ?? raw.cardData?.sdk;
  const parts = raw.id.split("/");

  return {
    id: raw.id,
    name: parts[1] ?? raw.id,
    author: raw.author ?? parts[0] ?? fallbackAuthor,
    kind,
    createdAt: raw.createdAt,
    lastModified: raw.lastModified,
    likes: typeof raw.likes === "number" ? raw.likes : 0,
    downloads: typeof raw.downloads === "number" ? raw.downloads : 0,
    pipelineTag,
    libraryName,
    sdk,
    tags,
    baseModels: Array.from(baseModels),
    languages: Array.from(languages),
    license,
    private: Boolean(raw.private),
    activityType,
  };
}

async function paginateRepoPass(params: {
  kind: RepoKind;
  author: string;
  sortField: "createdAt" | "lastModified";
  includePrivate: boolean;
  token?: string;
}): Promise<{
  items: RawHubRepo[];
  pagesFetched: number;
  truncated: boolean;
  /** True when the pass read every repo of this kind (no older page left). */
  complete: boolean;
}> {
  const plural =
    params.kind === "model"
      ? "models"
      : params.kind === "dataset"
        ? "datasets"
        : "spaces";
  let nextUrl: string | null =
    `${HUB_BASE_URL}/api/${plural}?author=${encodeURIComponent(params.author)}&sort=${params.sortField}&direction=-1&limit=${PAGE_LIMIT}${LISTING_FIELDS[params.kind].map((f) => `&expand[]=${f}`).join("")}`;

  const collected: RawHubRepo[] = [];
  let pagesFetched = 0;
  let truncated = false;
  let complete = false;

  while (nextUrl && pagesFetched < MAX_PAGES_PER_PASS) {
    const { data, linkHeader } = await fetchJsonWithRetry<RawHubRepo[]>(
      nextUrl,
      { token: params.includePrivate ? params.token : undefined },
    );
    pagesFetched += 1;

    if (!Array.isArray(data)) throw new HubUpstreamError(`Unexpected ${plural} listing`);
    nextUrl = parseNextLinkHeader(linkHeader);
    if (!nextUrl) complete = true;
    if (data.length === 0) {
      break;
    }

    for (const item of data) {
      if (!params.includePrivate && item.private) {
        continue;
      }
      // `<org>/README` is the Space that renders an organization's profile card,
      // not a project anyone shipped.
      if (params.kind === "space" && item.id.toLowerCase() === `${params.author.toLowerCase()}/readme`) {
        continue;
      }
      collected.push(item);
    }

    // Stop early once we have scrolled past the start of 2026 UTC
    const dateField = params.sortField;
    const timestamps = data
      .map((item) => item[dateField])
      .filter((v): v is string => typeof v === "string");
    if (
      timestamps.length > 0 &&
      timestamps.every((ts) => isTimestampBefore2026Utc(ts))
    ) {
      break;
    }
    const lastTs = timestamps[timestamps.length - 1];
    if (lastTs && isTimestampBefore2026Utc(lastTs)) {
      break;
    }

    if (nextUrl && pagesFetched >= MAX_PAGES_PER_PASS) {
      truncated = true;
    }
  }

  return { items: collected, pagesFetched, truncated, complete };
}

async function fetchReposForKind2026(params: {
  kind: RepoKind;
  author: string;
  /** How many repos of this kind the profile overview counts. */
  listed: number;
  includePrivate: boolean;
  token?: string;
}): Promise<{
  created2026: RepoArtifact[];
  maintained2026: RepoArtifact[];
  health: SourceEndpointHealth;
}> {
  const sourceKey =
    params.kind === "model"
      ? "models"
      : params.kind === "dataset"
        ? "datasets"
        : "spaces";

  try {
    // Nothing of this kind on the profile: nothing to ask for.
    if (params.listed === 0 && !params.includePrivate) {
      return {
        created2026: [],
        maintained2026: [],
        health: { source: sourceKey, status: "ok", itemsFetched: 0, pagesFetched: 0, truncated: false },
      };
    }
    const createdPass = await paginateRepoPass({ ...params, sortField: "createdAt" });
    // The first pass usually returns every repo, updates included.
    const modifiedPass = createdPass.complete
      ? { ...createdPass, pagesFetched: 0 }
      : await paginateRepoPass({ ...params, sortField: "lastModified" });

    const seenIds = new Set<string>();
    const created2026: RepoArtifact[] = [];
    for (const raw of createdPass.items) {
      if (isTimestampIn2026Utc(raw.createdAt) && !seenIds.has(raw.id)) {
        seenIds.add(raw.id);
        created2026.push(
          normalizeRepo(raw, params.kind, params.author, "created_2026"),
        );
      }
    }

    const maintained2026: RepoArtifact[] = [];
    for (const raw of modifiedPass.items) {
      if (seenIds.has(raw.id)) continue;
      if (
        isTimestampIn2026Utc(raw.lastModified) &&
        isTimestampBefore2026Utc(raw.createdAt)
      ) {
        seenIds.add(raw.id);
        maintained2026.push(
          normalizeRepo(raw, params.kind, params.author, "maintained_2026"),
        );
      }
    }

    const truncated = createdPass.truncated || modifiedPass.truncated;
    return {
      created2026,
      maintained2026,
      health: {
        source: sourceKey,
        status: truncated ? "partial" : "ok",
        itemsFetched: created2026.length + maintained2026.length,
        pagesFetched: createdPass.pagesFetched + modifiedPass.pagesFetched,
        truncated,
      },
    };
  } catch (err) {
    return {
      created2026: [],
      maintained2026: [],
      health: {
        source: sourceKey,
        status: "failed",
        itemsFetched: 0,
        pagesFetched: 0,
        truncated: false,
        message: (err as Error).message,
      },
    };
  }
}

interface RawLikeItem {
  createdAt?: string;
  repo?: {
    name?: string;
    type?: string;
  };
}

async function fetchLikesGiven2026(
  username: string,
): Promise<{ likes: LikeEvent[]; health: SourceEndpointHealth }> {
  const url = `${HUB_BASE_URL}/api/users/${encodeURIComponent(username)}/likes`;
  try {
    const { data } = await fetchJsonWithRetry<RawLikeItem[]>(url);
    if (!Array.isArray(data)) {
      return {
        likes: [],
        health: {
          source: "likesGiven",
          status: "unavailable",
          itemsFetched: 0,
          pagesFetched: 1,
          truncated: false,
          message: "Unexpected response shape from likes endpoint",
        },
      };
    }

    const likes: LikeEvent[] = [];
    for (const item of data) {
      if (!item?.createdAt || !item.repo?.name) continue;
      if (isTimestampBefore2026Utc(item.createdAt)) {
        // Endpoint is sorted newest-first
        break;
      }
      if (!isTimestampIn2026Utc(item.createdAt)) continue;

      const rawType = item.repo.type;
      const repoType: LikeEvent["repoType"] =
        rawType === "model" || rawType === "dataset" || rawType === "space"
          ? rawType
          : "unknown";
      const repoAuthor = item.repo.name.includes("/")
        ? item.repo.name.split("/")[0] ?? "community"
        : "community";

      likes.push({
        createdAt: item.createdAt,
        repoId: item.repo.name,
        repoType,
        repoAuthor,
      });
    }

    return {
      likes,
      health: {
        source: "likesGiven",
        status: "ok",
        itemsFetched: likes.length,
        pagesFetched: 1,
        truncated: false,
      },
    };
  } catch (err) {
    return {
      likes: [],
      health: {
        source: "likesGiven",
        status: "failed",
        itemsFetched: 0,
        pagesFetched: 0,
        truncated: false,
        message: (err as Error).message,
      },
    };
  }
}

export interface HubExtractionBundle {
  profile: WrappedProfile;
  createdModels: RepoArtifact[];
  createdDatasets: RepoArtifact[];
  createdSpaces: RepoArtifact[];
  maintainedRepos: RepoArtifact[];
  /** Repos the person created or updated in 2026 inside their orgs (`viaOrg`). Not in the counts above. */
  orgRepos?: RepoArtifact[];
  /** Exact org-work counts from the activity feed (orgRepos holds the 12 most popular, for display and the stack). `times`: one per repo. */
  orgWorkCounts?: { created: number; maintained: number; times?: string[] };
  likesGiven: LikeEvent[];
  papers: PaperArtifact[];
  /** Public collections owned by the handle and updated in 2026 (null if the call failed). */
  collections2026?: number | null;
  kernels2026?: number | null;
  /** Posts, articles, upvotes, org work (activity feed + profile page). */
  social2026?: SocialSummary2026;
  /** Timestamps of other hands-on actions (updates, posts, upvotes…) for the rhythm. */
  actionTimes?: string[];
  sourceHealth: SourceEndpointHealth[];
}

/**
 * Repos a user published or updated in their organizations this year (from the
 * activity feed), fetched with their public metadata and tagged `viaOrg`.
 */
async function fetchOrgRepos2026(
  orgRepos: ActivityDigest["orgRepos"],
  cap = 12,
): Promise<{ created: RepoArtifact[]; maintained: RepoArtifact[] }> {
  const created: RepoArtifact[] = [];
  const maintained: RepoArtifact[] = [];
  const plural = { model: "models", dataset: "datasets", space: "spaces" } as const;
  await Promise.all(
    [...orgRepos].sort((a, b) => b.score - a.score).slice(0, cap).map(async (r) => {
      try {
        const { data } = await fetchJsonWithRetry<RawHubRepo>(
          `${HUB_BASE_URL}/api/${plural[r.repoType]}/${r.repoId}`,
          { retries: 1, timeoutMs: 8000 },
        );
        if (data.private) return;
        const isNew = r.published && isTimestampIn2026Utc(data.createdAt);
        const repo = { ...normalizeRepo(data, r.repoType, r.org, isNew ? "created_2026" : "maintained_2026"), viaOrg: r.org };
        (isNew ? created : maintained).push(repo);
      } catch {
        // deleted or renamed since: nothing to credit
      }
    }),
  );
  return { created, maintained };
}

/**
 * "You updated N older repos" must be the person's doing. A repo's lastModified
 * also moves when Hub staff or a bot merges a fix into it ("[Admin maintenance]
 * Support new ZeroGPU hardware"), so keep a repo only when the person's own feed
 * has the update, or when they signed one of its 2026 commits.
 */
async function keepOwnUpdates(repos: RepoArtifact[], handle: string, ownUpdated: Set<string>, maxChecks = 12): Promise<RepoArtifact[]> {
  const me = handle.toLowerCase();
  const plural = { model: "models", dataset: "datasets", space: "spaces" } as const;
  let checks = 0;
  const kept = await Promise.all(
    repos.map(async (r) => {
      if (ownUpdated.has(`${r.kind}:${r.id}`.toLowerCase())) return true;
      if (++checks > maxChecks) return false;
      try {
        const { data } = await fetchJsonWithRetry<Array<{ date?: string; authors?: Array<{ user?: string }> }>>(
          `${HUB_BASE_URL}/api/${plural[r.kind]}/${r.id}/commits/main`,
          { retries: 1, timeoutMs: 8000 },
        );
        return data.some((c) => isTimestampIn2026Utc(c.date) && c.authors?.some((a) => a.user?.toLowerCase() === me));
      } catch {
        return false; // gated or gone: no proof, no credit
      }
    }),
  );
  return repos.filter((_, i) => kept[i]);
}

/**
 * Collections owned by a user or an org that were curated (updated) in 2026.
 * Sorted by last update and paginated until the list leaves 2026, so accounts
 * with more than one page are counted in full.
 */
/**
 * Kernels (the Hub's compute-kernel repos) the subject published in 2026. Public
 * listing, filtered by author; the count matches the profile's kernels list.
 * Buckets are storage, not published work, and have no public listing: ignored.
 */
async function fetchKernels2026(handle: string): Promise<number | null> {
  try {
    let next: string | null = `${HUB_BASE_URL}/api/kernels?author=${encodeURIComponent(handle)}&limit=100`;
    let count = 0;
    for (let page = 0; next && page < 5; page++) {
      const { data, linkHeader } = await fetchJsonWithRetry<Array<{ createdAt?: string; private?: boolean }>>(next, {
        retries: 1,
        timeoutMs: 8000,
      });
      if (!Array.isArray(data) || data.length === 0) break;
      count += data.filter((k) => !k.private && isTimestampIn2026Utc(k.createdAt)).length;
      next = parseNextLinkHeader(linkHeader);
    }
    return count;
  } catch {
    return null;
  }
}

async function fetchCollections2026(handle: string): Promise<number | null> {
  try {
    let next: string | null =
      `${HUB_BASE_URL}/api/collections?owner=${encodeURIComponent(handle)}&sort=lastModified&limit=100`;
    let count = 0;
    for (let page = 0; next && page < 10; page++) {
      const { data, linkHeader } = await fetchJsonWithRetry<Array<{ lastUpdated?: string; private?: boolean }>>(next, {
        retries: 1,
        timeoutMs: 8000,
      });
      if (!Array.isArray(data) || data.length === 0) break;
      count += data.filter((c) => !c.private && isTimestampIn2026Utc(c.lastUpdated)).length;
      if (data.every((c) => isTimestampBefore2026Utc(c.lastUpdated))) break;
      next = parseNextLinkHeader(linkHeader);
    }
    return count;
  } catch {
    return null;
  }
}

export async function extractHub2026Activity(params: {
  handle: string;
  subjectType: SubjectType;
  includePrivateForOwner?: boolean;
  ownerToken?: string;
}): Promise<HubExtractionBundle> {
  // Organizations MUST NEVER send a user token or include private repos
  const includePrivate =
    params.subjectType === "user" && Boolean(params.includePrivateForOwner);
  const token = includePrivate ? params.ownerToken : undefined;

  const profile = await fetchWrappedProfile(params.handle, params.subjectType);
  const canonicalHandle = profile.handle;

  const isUser = params.subjectType === "user";
  const counts = profile.lifetimeCounts;
  const totals = profile.hubTotals;
  const listing = { author: canonicalHandle, includePrivate, token };
  // Repo feeds are needed for own repos and, for people, for work inside their orgs.
  const inOrgs = isUser && (profile.orgs?.length ?? 0) > 0;
  // Posts only for people: for an org the Hub reads a different sample of its
  // members on every call (huggingface gave 17 to 100 in a row), so no count is true.
  const feeds: FeedType[] = isUser ? ["article", "post"] : ["article"];
  if (isUser && totals?.upvotes !== 0) feeds.push("upvote");
  if (inOrgs || counts.models > 0) feeds.push("update-model");
  if (inOrgs || counts.datasets > 0) feeds.push("update-dataset");
  if (inOrgs || counts.spaces > 0) feeds.push("update-space");

  const [extras, modelsRes, datasetsRes, spacesRes, likesRes, repoFeed] = await Promise.all([
    fetchProfileExtras2026(canonicalHandle, params.subjectType),
    fetchReposForKind2026({ ...listing, kind: "model", listed: counts.models }),
    fetchReposForKind2026({ ...listing, kind: "dataset", listed: counts.datasets }),
    fetchReposForKind2026({ ...listing, kind: "space", listed: counts.spaces }),
    !isUser
      ? Promise.resolve({
          likes: [] as LikeEvent[],
          health: {
            source: "likesGiven" as const,
            status: "unsupported" as const,
            itemsFetched: 0,
            pagesFetched: 0,
            truncated: false,
            message: "Hugging Face does not expose an outbound likes feed for organizations.",
          },
        })
      : totals?.likes === 0
        ? Promise.resolve({
            likes: [] as LikeEvent[],
            health: { source: "likesGiven" as const, status: "ok" as const, itemsFetched: 0, pagesFetched: 0, truncated: false },
          })
        : fetchLikesGiven2026(canonicalHandle),
    fetchActivity2026(canonicalHandle, params.subjectType, feeds.filter((f) => f !== "article")),
  ]);
  // The profile page says whether there are articles and collections at all.
  const [articleFeed, collections2026, kernels2026] = await Promise.all([
    extras.status === "ok" && extras.totalArticles === 0
      ? Promise.resolve({ events: [], pagesFetched: 0, truncated: false, status: "ok" as const, message: undefined })
      : fetchActivity2026(canonicalHandle, params.subjectType, ["article"]),
    extras.collectionsListed === 0 ? Promise.resolve(0) : fetchCollections2026(canonicalHandle),
    totals?.kernels === 0 ? Promise.resolve(0) : fetchKernels2026(canonicalHandle),
  ]);
  const feed = {
    events: [...repoFeed.events, ...articleFeed.events],
    pagesFetched: repoFeed.pagesFetched + articleFeed.pagesFetched,
    truncated: repoFeed.truncated || articleFeed.truncated,
    status: repoFeed.status === "ok" && articleFeed.status === "ok" ? ("ok" as const) : ("failed" as const),
    message: repoFeed.message ?? articleFeed.message,
  };

  // Work done inside the person's organizations is kept APART from their own
  // repos: the headline counts must match what their Hub profile lists.
  const updatedOld = [...modelsRes.maintained2026, ...datasetsRes.maintained2026, ...spacesRes.maintained2026];
  const digest = digestActivity(
    feed.events,
    canonicalHandle,
    params.subjectType,
    profile.orgs ?? [],
    new Set(updatedOld.map((r) => `${r.kind}:${r.id}`.toLowerCase())),
  );
  const [orgWork, maintainedRepos] = await Promise.all([
    fetchOrgRepos2026(digest.orgRepos),
    isUser ? keepOwnUpdates(updatedOld, canonicalHandle, digest.ownUpdated) : Promise.resolve(updatedOld),
  ]);

  // Papers = exactly the profile's Papers list, published in 2026: papers the
  // person claimed as author (users) or the org's papers page (orgs). Papers
  // submitted to Daily Papers or cited by a repo's arxiv: tag are NOT counted
  // (submitting or citing a paper is not authoring it).
  const relation = params.subjectType === "organization" ? "org" : "authored";
  const seenPapers = new Set<string>();
  const papers: PaperArtifact[] = [];
  for (const p of extras.papers) {
    if (seenPapers.has(p.id)) continue;
    seenPapers.add(p.id);
    papers.push({
      id: p.id,
      title: p.title,
      publishedAt: p.publishedAt,
      upvotes: p.upvotes,
      thumbnailUrl: p.thumbnailUrl,
      link: `${HUB_BASE_URL}/papers/${p.id}`,
      relation,
      submittedBy: p.submittedBy,
    });
  }
  papers.sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));

  // Org work is counted from the activity feed (every repo published / updated
  // in the person's orgs this year), not from the few repos fetched for display.
  const orgCounts = new Map<string, { repos: number; created: number }>();
  for (const r of digest.orgRepos) {
    const c = orgCounts.get(r.org) ?? { repos: 0, created: 0 };
    c.repos += 1;
    if (r.published) c.created += 1;
    orgCounts.set(r.org, c);
  }
  const orgWorkCounts = {
    created: digest.orgRepos.filter((r) => r.published).length,
    maintained: digest.orgRepos.filter((r) => !r.published).length,
    times: digest.orgRepos.map((r) => r.lastEvent),
  };
  // The feed has every article the person signed, co-authored ones included; the
  // profile page only shows the latest.
  const articles = new Map([...extras.articles, ...digest.articlesFromFeed].map((a) => [a.link, a]));
  const social2026: SocialSummary2026 = {
    postsWritten: digest.postsWritten,
    totalPostsAllTime: extras.totalPosts,
    reactionsGiven: digest.reactionsGiven,
    articles: Array.from(articles.values()).sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt)),
    upvotesGiven: digest.upvotesGiven,
    collectionsTouched: collections2026 ?? 0,
    communityScore: extras.communityScore,
    orgContributions: Array.from(orgCounts, ([org, c]) => ({ org, ...c })).sort((a, b) => b.repos - a.repos),
    contributors: digest.contributors,
    contributorsTotal: digest.contributorsTotal,
  };

  // A Wrapped built from a failed source would show wrong numbers as facts.
  // Every core source must answer; otherwise fail (retryable), never cache.
  const failed = [
    modelsRes.health,
    datasetsRes.health,
    spacesRes.health,
    likesRes.health,
  ]
    .filter((h) => h.status === "failed" || h.status === "unavailable")
    .map((h) => h.source as string);
  if (feed.status !== "ok") failed.push("activity");
  if (extras.status !== "ok") failed.push("profile");
  if (failed.length) throw new HubUpstreamError(`Hub sources unavailable: ${failed.join(", ")}`, 503);

  const overviewHealth: SourceEndpointHealth = {
    source: "overview",
    status: "ok",
    itemsFetched: 1,
    pagesFetched: 1,
    truncated: false,
  };

  return {
    profile,
    createdModels: modelsRes.created2026,
    createdDatasets: datasetsRes.created2026,
    createdSpaces: spacesRes.created2026,
    maintainedRepos,
    orgRepos: [...orgWork.created, ...orgWork.maintained],
    orgWorkCounts,
    likesGiven: likesRes.likes,
    papers,
    collections2026,
    kernels2026,
    social2026,
    actionTimes: digest.actionTimes,
    sourceHealth: [
      overviewHealth,
      modelsRes.health,
      datasetsRes.health,
      spacesRes.health,
      likesRes.health,
      {
        source: "papers",
        status: extras.status === "ok" ? "ok" : "failed",
        itemsFetched: papers.length,
        pagesFetched: 1,
        truncated: false,
        message: extras.message,
      },
      {
        source: "activity",
        status: feed.status === "ok" ? (feed.truncated ? "partial" : "ok") : "failed",
        itemsFetched: feed.events.length,
        pagesFetched: feed.pagesFetched,
        truncated: feed.truncated,
        message: feed.message,
      },
      {
        source: "profile",
        status: extras.status,
        itemsFetched: extras.papers.length + extras.articles.length,
        pagesFetched: 2,
        truncated: false,
        message: extras.message,
      },
    ],
  };
}
