import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { buildGalleryRecordV2, isRecordV2, tasteFromRecord, type AnyGalleryRecord, type GalleryRecordV2 } from "@/domain/record";
import { computeTasteVector, cosineSimilarity, type TasteVector } from "@/domain/taste";
import {
  describeTwin,
  excludedReason,
  findTwin,
  hasWorkSignal,
  likeWeight,
  reuploadShareOf,
  projectDims,
  sharedLikes,
  TWIN_ALGO_VERSION,
  TWIN_RULES,
  WORK_GROUPS,
  type LikedRepo,
  type TwinCandidate,
  type TwinMatch,
  type TwinPayloadTwin,
  type TwinSelf,
  type TwinSource,
} from "@/domain/twin";
import { hubSearchPlan, rankSearchAuthors, workTasteFromRepos, type HubSearchHit } from "@/domain/twin-hub";
import type { RepoKind, WrappedReport } from "@/domain/types";
import { readCachedReport } from "@/infrastructure/cache/wrapped-cache";
import { datasetAccess, saveTwinToDataset } from "@/infrastructure/dataset/gallery-client";
import { loadGalleryRecordsResult } from "@/infrastructure/dataset/record-store";
import {
  fetchAuthorRepos2026,
  fetchFollows,
  fetchPublicRepoLikes,
  fetchRepoLikers,
  fetchUserLikes,
  fetchUserOverview,
  HubBudget,
  searchHubRepos,
  type HubBudgetOptions,
} from "@/infrastructure/hf-hub/twin-sources";
import { hubQuotaWait } from "@/infrastructure/hf-hub/quota";
import { ServerBusyError, twinGate } from "@/infrastructure/runtime/gate";
import { singleton } from "@/infrastructure/runtime/singleton";

/**
 * Hub Twin use case (personal Wrapped only). Matching rules: src/domain/twin.ts.
 *
 * Candidate sources (handles only; everything else is fetched live and the
 * same way for every candidate, so the comparison is fair):
 *  - co-likers: people who liked the same niche repos as me in 2026;
 *  - tag authors: people who published 2026 repos with my core / niche tags;
 *  - the community wall: people who opened their Wrapped;
 *  - people whose twin I already am, so that twins can find each other.
 * Works for the very first user (no wall needed). Nothing is stored about
 * candidates except short-lived caches of their public Hub data.
 */

export type TwinUnavailableReason =
  /** No Wrapped yet (no cached report and no dataset record). */
  | "no_wrapped"
  /** No repos and no likes in 2026: nothing to match on (the chapter is not shown). */
  | "not_enough_activity"
  /** Nobody with enough evidence. */
  | "no_match"
  /** Hub unreachable or internal error. */
  | "unavailable";

export type TwinApiPayload =
  /** `mutual`: I am their twin too (known only once they have opened their own). */
  | { available: true; source: TwinSource; twin: TwinPayloadTwin; mutual?: boolean }
  | { available: false; reason: TwinUnavailableReason };

export const TWIN_LIMITS = {
  /** My most recent 2026 likes considered for co-likers. */
  likedRepos: 12,
  /** Repos above this many likes say little about taste (and their liker lists are huge). */
  nicheMaxLikes: 600,
  /** Niche repos whose likers we fetch. */
  likerLookups: 6,
  colikers: 9,
  tagAuthors: 8,
  wall: 3,
  /** People whose twin I already am. */
  twinOf: 3,
  candidates: 22,
  /** Pages (500 each) of my followers read up front. */
  followerPages: 3,
  /** Like-count lookups for shared repos not seen yet. */
  sharedLookups: 8,
} as const;

/** Hub quota a twin needs before it starts, leaving the rest of the window to the Wrappeds themselves. */
const HUB_QUOTA_NEEDED = 200;
const BUDGET: HubBudgetOptions = { maxRequests: 160, timeoutMs: 6_000, deadlineMs: 28_000, concurrency: 6 };

export interface TwinMe {
  handle: string;
  /** Work taste (null when I made no repos in 2026). */
  taste: TasteVector | null;
  /** Lower-cased orgs (memberships + orgs I shipped in). */
  orgs: string[];
  repos2026: number;
  reuploadShare: number;
  mainKind: RepoKind | null;
  /** Changes when my Wrapped changes (cache key). */
  fingerprint: string;
}

export interface WallEntry {
  handle: string;
  taste: TasteVector;
}

export interface TwinDebug {
  myLikes2026: number;
  following: number;
  colikers: number;
  tagAuthors: number;
  wall: number;
  candidates: number;
  requests: number;
  requestFailures: number;
  ranking: TwinMatch["ranking"];
}

const YEAR_START = Date.parse("2026-01-01T00:00:00Z");
const YEAR_END = Date.parse("2027-01-01T00:00:00Z");
const in2026 = (iso: string) => {
  const t = Date.parse(iso);
  return t >= YEAR_START && t < YEAR_END;
};

function mainKind(c: { models: number; datasets: number; spaces: number }): RepoKind | null {
  const best = (["model", "dataset", "space"] as const)
    .map((k) => [k, k === "model" ? c.models : k === "dataset" ? c.datasets : c.spaces] as const)
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1])[0];
  return best ? best[0] : null;
}

export function meFromReport(report: WrappedReport): TwinMe {
  const rec = buildGalleryRecordV2(report);
  const taste = computeTasteVector(report.analytics);
  return {
    handle: report.profile.handle,
    taste: hasWorkSignal(taste) ? taste : null,
    orgs: rec.orgs,
    repos2026: rec.stats.created.total,
    reuploadShare: reuploadShareOf([
      ...report.analytics.highlights.topModels,
      ...report.analytics.highlights.topDatasets,
      ...report.analytics.highlights.topSpaces,
    ]),
    mainKind: mainKind(rec.stats.created),
    fingerprint: `${report.sourceFingerprint}|${report.timeZone ?? "UTC"}`,
  };
}

export function meFromRecord(r: GalleryRecordV2): TwinMe {
  const taste = tasteFromRecord(r);
  return {
    handle: r.handle,
    taste: hasWorkSignal(taste) ? taste : null,
    orgs: r.orgs,
    repos2026: r.stats.created.total,
    reuploadShare: 0,
    mainKind: mainKind(r.stats.created),
    fingerprint: `record:${r.run_id}`,
  };
}

const ownerOf = (repoId: string) => (repoId.split("/")[0] ?? "").toLowerCase();

/** Co-likers: who else liked my niche 2026 likes, scored by Σ niche weight. */
async function gatherColikers(
  budget: HubBudget,
  me: TwinMe,
  myLikes2026: LikedRepo[],
  blocked: Set<string>,
  likeCounts: Map<string, number>,
): Promise<string[]> {
  const pool = myLikes2026
    .filter((l) => !blocked.has(ownerOf(l.repoId)) && ownerOf(l.repoId) !== me.handle.toLowerCase())
    .slice(0, TWIN_LIMITS.likedRepos);
  const counts = await budget.map(pool, (l) => fetchPublicRepoLikes(budget, l.repoId, l.kind));
  pool.forEach((l, i) => {
    const n = counts[i];
    if (typeof n === "number") likeCounts.set(l.repoId.toLowerCase(), n);
  });
  const niche = pool
    .map((l, i) => ({ l, n: counts[i] }))
    .filter((x): x is { l: LikedRepo; n: number } => typeof x.n === "number" && x.n >= 2 && x.n <= TWIN_LIMITS.nicheMaxLikes)
    .sort((a, b) => a.n - b.n)
    .slice(0, TWIN_LIMITS.likerLookups);
  const likers = await budget.map(niche, (x) => fetchRepoLikers(budget, x.l.repoId, x.l.kind));
  const tally = new Map<string, { handle: string; w: number }>();
  niche.forEach((x, i) => {
    const w = likeWeight(x.n);
    for (const u of likers[i] ?? []) {
      const k = u.toLowerCase();
      if (blocked.has(k)) continue;
      const e = tally.get(k) ?? { handle: u, w: 0 };
      e.w += w;
      tally.set(k, e);
    }
  });
  return [...tally.values()]
    .sort((a, b) => b.w - a.w || a.handle.localeCompare(b.handle))
    .slice(0, TWIN_LIMITS.colikers)
    .map((e) => e.handle);
}

async function gatherTagAuthors(budget: HubBudget, me: TwinMe, blocked: Set<string>): Promise<string[]> {
  if (!me.taste) return [];
  const plan = hubSearchPlan(me.taste, me.mainKind);
  const results = await budget.map(plan, (s) => searchHubRepos(budget, s));
  const hits: HubSearchHit[] = results.flat();
  // Prolific builders need prolific peers: let several hits per author count for them.
  const perAuthorCap = me.repos2026 > 20 ? 3 : 1;
  return rankSearchAuthors({ me: { handle: me.handle, taste: me.taste, orgs: me.orgs }, hits, exclude: blocked, perAuthorCap })
    .slice(0, TWIN_LIMITS.tagAuthors)
    .map((a) => a.handle);
}

/**
 * People on the wall whose work is close to mine. Below `minWork` they are not
 * even compared: a small wall would otherwise offer the same few people to everybody.
 */
function pickWall(me: TwinMe, wall: WallEntry[], blocked: Set<string>, minWork: number, paired: ReadonlySet<string> = new Set()): string[] {
  const others = wall.filter((w) => !blocked.has(w.handle.toLowerCase()));
  if (!me.taste) return []; // Likes are matched through the repos themselves (co-likers).
  const mine = projectDims(me.taste.dims, WORK_GROUPS);
  return others
    .map((w) => ({ w, cos: cosineSimilarity(mine, projectDims(w.taste.dims, WORK_GROUPS)) }))
    .filter((x) => x.cos >= minWork)
    .sort((a, b) => Number(paired.has(a.w.handle.toLowerCase())) - Number(paired.has(b.w.handle.toLowerCase())) || b.cos - a.cos)
    .slice(0, TWIN_LIMITS.wall)
    .map((x) => x.w.handle);
}

/** Candidates recently fetched, for anyone: people with the same taste share candidates. */
const candidateCache = singleton("twin-candidates", () => new Map<string, { at: number; c: TwinCandidate }>());
const CANDIDATE_TTL_MS = 6 * 60 * 60_000;
const CANDIDATE_MAX = 600;

async function loadCandidate(budget: HubBudget, me: TwinSelf, handle: string, source: TwinSource, followersComplete: boolean, kept = false): Promise<TwinCandidate | null> {
  const key = handle.toLowerCase();
  // I follow them and my own follower list was too long to read: ask from their side.
  if (!kept && me.following.includes(key) && !me.followers.includes(key) && !followersComplete) {
    const theirs = await fetchFollows(budget, handle, "following");
    if (!theirs || theirs.handles.includes(me.handle.toLowerCase())) return null;
  }
  const hit = candidateCache.get(key);
  if (hit && Date.now() - hit.at < CANDIDATE_TTL_MS) return { ...hit.c, source };
  const c = await fetchCandidate(budget, me, handle, source, kept);
  if (c) {
    candidateCache.delete(key);
    candidateCache.set(key, { at: Date.now(), c });
    if (candidateCache.size > CANDIDATE_MAX) candidateCache.delete(candidateCache.keys().next().value!);
  }
  return c;
}

/** Fetches one candidate the same way for every source. Null for orgs / unknown / errors / people never shown to `me`. */
async function fetchCandidate(budget: HubBudget, me: TwinSelf, handle: string, source: TwinSource, kept: boolean): Promise<TwinCandidate | null> {
  const ov = await fetchUserOverview(budget, handle);
  if (ov.kind !== "user") return null;
  const p = ov.profile;
  const kinds = (["model", "dataset", "space"] as const).filter((k) =>
    k === "model" ? p.lifetimeCounts.models > 0 : k === "dataset" ? p.lifetimeCounts.datasets > 0 : p.lifetimeCounts.spaces > 0,
  );
  const join = p.createdAt ? Number.parseInt(p.createdAt.slice(0, 4), 10) : NaN;
  const person: TwinCandidate["person"] = {
    handle: p.handle,
    displayName: p.displayName,
    avatarUrl: p.avatarUrl ?? null,
    isPro: Boolean(p.isPro),
    joinYear: Number.isFinite(join) ? join : null,
    createdAt: p.createdAt ?? null,
    lifetimeRepos: p.lifetimeCounts.models + p.lifetimeCounts.datasets + p.lifetimeCounts.spaces,
    followers: p.followers,
    orgs: (p.orgs ?? []).map((o) => o.toLowerCase()),
  };
  // The profile alone may rule them out (bulk or brand-new account): stop at one request.
  const early = excludedReason(me, { source, person, taste: null, likes2026: [], repos2026: [], repos2026Capped: false });
  if (!kept && early && early !== "not_a_builder") return null;
  const [likes, ...repoLists] = await Promise.all([
    fetchUserLikes(budget, p.handle),
    ...kinds.map((k) => fetchAuthorRepos2026(budget, k, p.handle)),
  ]);
  if (!likes.ok) return null; // without their likes the comparison would not be fair
  if (repoLists.some((l) => !l)) return null; // same for their repos
  const repos2026 = repoLists.flatMap((l) => l!.repos);
  return {
    source,
    person,
    taste: workTasteFromRepos(p, repos2026),
    likes2026: likes.likes.filter((l) => in2026(l.createdAt)).map((l) => ({ repoId: l.repoId, kind: l.kind })),
    repos2026,
    repos2026Capped: repoLists.some((l) => l!.capped),
  };
}

/** Core computation, no disk cache (testable with a mocked fetch). */
export async function computeTwinPayload(params: {
  me: TwinMe;
  wall: WallEntry[];
  /** Handles whose twin I already am. */
  twinOf?: string[];
  /** People paired with somebody else. Read when needed: it can change while we search. */
  taken?: () => Promise<ReadonlySet<string>>;
  /** The twin I already have: it stays, unless that account or what we shared is gone. */
  keep?: string | null;
  budget?: HubBudget;
  budgetOptions?: HubBudgetOptions;
}): Promise<{ payload: TwinApiPayload; debug: TwinDebug }> {
  const budget = params.budget ?? new HubBudget({ ...BUDGET, ...params.budgetOptions });
  const me = params.me;
  const debug: TwinDebug = { myLikes2026: 0, following: 0, colikers: 0, tagAuthors: 0, wall: 0, candidates: 0, requests: 0, requestFailures: 0, ranking: [] };
  const done = (payload: TwinApiPayload) => {
    debug.requests = budget.used;
    debug.requestFailures = budget.failures;
    return { payload, debug };
  };

  const [likesRes, follows, fans] = await Promise.all([
    fetchUserLikes(budget, me.handle),
    fetchFollows(budget, me.handle, "following"),
    fetchFollows(budget, me.handle, "followers", TWIN_LIMITS.followerPages),
  ]);
  // Without the follow lists we could show somebody they already know.
  if (!likesRes.ok || !follows || !fans) return done({ available: false, reason: "unavailable" });
  const following = follows.handles;
  const followers = fans.handles;
  const myLikes2026 = likesRes.likes.filter((l) => in2026(l.createdAt)).map((l) => ({ repoId: l.repoId, kind: l.kind }));
  debug.myLikes2026 = myLikes2026.length;
  debug.following = following.length;
  if (!me.taste && myLikes2026.length === 0) return done({ available: false, reason: "not_enough_activity" });

  const self: TwinSelf = {
    handle: me.handle,
    orgs: me.orgs.map((o) => o.toLowerCase()),
    following,
    followers,
    taste: me.taste,
    likes2026: myLikes2026,
    likedEver: likesRes.likes.map((l) => l.repoId.toLowerCase()),
    repos2026: me.repos2026,
    reuploadShare: me.reuploadShare,
  };
  const likeCounts = new Map<string, number>();
  /** Popularity of shared repos not looked up yet (weights the evidence). */
  const weigh = async (candidates: TwinCandidate[]) => {
    const missing = new Map<string, LikedRepo>();
    for (const c of candidates) for (const l of sharedLikes(self, c)) if (!likeCounts.has(l.repoId.toLowerCase())) missing.set(l.repoId.toLowerCase(), l);
    const lookups = [...missing.values()].slice(0, TWIN_LIMITS.sharedLookups);
    const n = await budget.map(lookups, (l) => fetchPublicRepoLikes(budget, l.repoId, l.kind));
    lookups.forEach((l, i) => {
      const v = n[i];
      if (typeof v === "number") likeCounts.set(l.repoId.toLowerCase(), v);
    });
  };

  if (params.keep) {
    const c = await loadCandidate(budget, self, params.keep, "hub", true, true);
    if (c) {
      await weigh([c]);
      const twin = describeTwin(self, c, likeCounts);
      if (twin.sharedLikes.count || twin.sharedTags.length) return done({ available: true, source: twin.source, twin });
    } else if (budget.failures || budget.exhausted) return done({ available: false, reason: "unavailable" });
  }

  // Never sourced: me, my orgs' own accounts, people I follow who follow me back.
  const fanSet = new Set(followers);
  const blocked = new Set([me.handle.toLowerCase(), ...self.orgs, ...following.filter((h) => fanSet.has(h))]);
  // Many people can have me as their twin: compare those with the most similar work.
  const mine = new Set((params.twinOf ?? []).map((h) => h.toLowerCase()));
  const known = pickWall(me, params.wall.filter((w) => mine.has(w.handle.toLowerCase())), blocked, 0);
  const twinOf = [...new Set([...known.map((h) => h.toLowerCase()), ...mine])].filter((h) => !blocked.has(h)).slice(0, TWIN_LIMITS.twinOf);

  const taken = params.taken ?? (async () => new Set<string>());
  const paired = await taken();
  const [colikers, tagAuthors] = await Promise.all([
    gatherColikers(budget, me, myLikes2026, blocked, likeCounts),
    gatherTagAuthors(budget, me, blocked),
  ]);
  const wallPicks = pickWall(me, params.wall, blocked, TWIN_RULES.minWorkCosine, paired);
  debug.colikers = colikers.length;
  debug.tagAuthors = tagAuthors.length;
  debug.wall = wallPicks.length;

  const wallSet = new Set(wallPicks.map((h) => h.toLowerCase()));
  const order: string[] = [];
  const seen = new Set<string>();
  for (const h of [...twinOf, ...colikers, ...wallPicks, ...tagAuthors]) {
    const k = h.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    order.push(h);
  }
  // Only so many are compared: people without a twin go before the ones already paired.
  order.sort((a, b) => Number(paired.has(a.toLowerCase())) - Number(paired.has(b.toLowerCase())));
  const loaded = await budget.map(order.slice(0, TWIN_LIMITS.candidates), (h) =>
    loadCandidate(budget, self, h, wallSet.has(h.toLowerCase()) ? "wall" : "hub", fans.complete),
  );
  const candidates = loaded.filter((c): c is TwinCandidate => !!c);
  debug.candidates = candidates.length;
  // "No match" is remembered for hours: only say it when the Hub really answered.
  const nobody = (): TwinApiPayload => ({ available: false, reason: budget.unreliable ? "unavailable" : "no_match" });
  if (candidates.length === 0) return done(nobody());

  await weigh(candidates);

  const match = findTwin(self, candidates, likeCounts, Date.now(), new Set(twinOf), await taken());
  if (!match) return done(nobody());
  debug.ranking = match.ranking;
  return done({ available: true, source: match.twin.source, twin: match.twin });
}

// ---------------------------------------------------------------------------
// Disk cache (.cache/wrapped-2026/twin/<user>.json)
// ---------------------------------------------------------------------------

const TWIN_CACHE_DIR = path.join(process.cwd(), ".cache", "wrapped-2026", "twin");
export const TWIN_CACHE_TTL_MS = 24 * 60 * 60_000;
/** "No match" is retried sooner: the wall and the Hub grow. */
export const TWIN_NO_MATCH_TTL_MS = 6 * 60 * 60_000;

interface TwinCacheFile {
  v: string;
  fingerprint: string;
  at: number;
  payload: TwinApiPayload;
}

/** A preview (test mode) has its own file: looking at somebody never touches their real result. */
function twinCachePath(handle: string, preview: boolean): string {
  const safe = handle.trim().toLowerCase().replace(/[^a-z0-9._-]/g, "_");
  return path.join(TWIN_CACHE_DIR, `${preview ? "preview" : "user"}-${safe}.json`);
}

function cacheFingerprint(me: TwinMe): string {
  return crypto.createHash("sha256").update(`${TWIN_ALGO_VERSION}|${me.fingerprint}`).digest("hex").slice(0, 32);
}

export function isTwinCacheFresh(f: TwinCacheFile, fingerprint: string, now = Date.now()): boolean {
  if (f.v !== TWIN_ALGO_VERSION || f.fingerprint !== fingerprint) return false;
  const ttl = f.payload.available ? TWIN_CACHE_TTL_MS : TWIN_NO_MATCH_TTL_MS;
  return now - f.at < ttl;
}

async function readTwinCache(handle: string, preview: boolean): Promise<TwinCacheFile | null> {
  try {
    return JSON.parse(await fs.readFile(twinCachePath(handle, preview), "utf8")) as TwinCacheFile;
  } catch {
    return null;
  }
}

/** The twin somebody was given, from their record in the dataset. */
function storedTwin(records: ReadonlyArray<AnyGalleryRecord>, handle: string): string | null {
  const r = records.find((x) => x.subject_type === "user" && x.handle.toLowerCase() === handle);
  return r && isRecordV2(r) && r.twin?.algo === TWIN_ALGO_VERSION ? r.twin.handle : null;
}

/** Everyone whose record says that `handle` is their twin. */
const twinsInRecords = (records: ReadonlyArray<AnyGalleryRecord>, handle: string) =>
  records.flatMap((r) => (isRecordV2(r) && r.twin?.algo === TWIN_ALGO_VERSION && r.twin.handle === handle ? [r.handle] : []));

/** Everyone already paired with somebody other than `handle`: they have a twin, or are one. */
function pairedPeople(records: ReadonlyArray<AnyGalleryRecord>, handle: string): Set<string> {
  const out = new Set<string>();
  for (const r of records) {
    if (!isRecordV2(r) || r.twin?.algo !== TWIN_ALGO_VERSION) continue;
    const a = r.handle.toLowerCase();
    if (a !== handle && r.twin.handle !== handle) out.add(a).add(r.twin.handle);
  }
  return out;
}

/** Says whether both are each other's twin. Asked every time: the other side changes on its own. */
function withMutual(handle: string, payload: TwinApiPayload, records: ReadonlyArray<AnyGalleryRecord>): TwinApiPayload {
  if (!payload.available) return payload;
  return { ...payload, mutual: storedTwin(records, payload.twin.person.handle.toLowerCase()) === handle };
}

async function writeTwinCache(handle: string, preview: boolean, f: TwinCacheFile): Promise<void> {
  try {
    await fs.mkdir(TWIN_CACHE_DIR, { recursive: true });
    await fs.writeFile(twinCachePath(handle, preview), JSON.stringify(f), "utf8");
  } catch {
    // cache is best-effort
  }
}

const inflight = singleton("inflight-twins", () => new Map<string, Promise<TwinApiPayload>>());
/** After "unavailable", the same person waits this long before the Hub is asked again. */
const UNAVAILABLE_PAUSE_MS = 60_000;
const pausedUntil = singleton("twin-paused", () => new Map<string, number>());

function wallEntries(records: ReadonlyArray<AnyGalleryRecord>): WallEntry[] {
  return records
    .filter((r): r is GalleryRecordV2 => isRecordV2(r) && r.subject_type === "user")
    .map((r) => ({ handle: r.handle, taste: tasteFromRecord(r) }));
}

/**
 * Hub Twin of a user. "Me" = local cached Wrapped (freshest), else my own
 * dataset record. The twin itself is kept for good in my dataset record; its
 * facts are cached on disk for 24 h (6 h for "no_match"; "unavailable" is never
 * cached), keyed by my Wrapped fingerprint. `persist` false (previews) writes
 * nothing to the dataset. Throws ServerBusyError
 * when too many twins are being computed or the Hub quota is nearly spent.
 */
export async function findHubTwin(params: { handle: string; persist?: boolean }): Promise<TwinApiPayload> {
  const key = params.handle.trim().toLowerCase();
  const preview = !params.persist;
  const job = `${preview ? "preview" : "user"}:${key}`;
  const running = inflight.get(job);
  if (running) return running;
  const p = (async (): Promise<TwinApiPayload> => {
    const [report, wall] = await Promise.all([readCachedReport("user", params.handle), loadGalleryRecordsResult(datasetAccess())]);

    let me: TwinMe | null = null;
    if (report) {
      try {
        me = meFromReport(report);
      } catch {
        me = null;
      }
    }
    if (!me) {
      const own = wall.records.find(
        (r: AnyGalleryRecord) => isRecordV2(r) && r.subject_type === "user" && r.handle.toLowerCase() === key,
      );
      if (own && isRecordV2(own)) me = meFromRecord(own);
    }
    if (!me) return { available: false, reason: "no_wrapped" };

    const fingerprint = cacheFingerprint(me);
    const cached = await readTwinCache(key, preview);
    const stored = storedTwin(wall.records, key);
    const cachedTwin = cached?.v === TWIN_ALGO_VERSION && cached.payload.available ? cached.payload.twin.person.handle.toLowerCase() : null;
    const keep = stored ?? cachedTwin;
    const save = async (p: TwinApiPayload) => {
      const h = p.available ? p.twin.person.handle.toLowerCase() : null;
      if (h && h !== stored && params.persist) await saveTwinToDataset(key, { handle: h, algo: TWIN_ALGO_VERSION, matched_at: new Date().toISOString() });
      return withMutual(key, p, wall.records);
    };
    if (cached && isTwinCacheFresh(cached, fingerprint) && cachedTwin === keep) return save(cached.payload);

    if ((pausedUntil.get(job) ?? 0) > Date.now()) return { available: false, reason: "unavailable" };

    const { payload } = await twinGate().run(async () => {
      const wait = hubQuotaWait({ api: HUB_QUOTA_NEEDED });
      if (wait > 0) throw new ServerBusyError(wait);
      return computeTwinPayload({ me: me!, wall: wallEntries(wall.records), twinOf: twinsInRecords(wall.records, key), taken: async () => pairedPeople((await loadGalleryRecordsResult(datasetAccess())).records, key), keep });
    });
    if (!payload.available && payload.reason === "unavailable") {
      if (pausedUntil.size > 5_000) pausedUntil.clear();
      pausedUntil.set(job, Date.now() + UNAVAILABLE_PAUSE_MS);
      // Yesterday's facts about the same twin are better than no twin.
      if (cached && cachedTwin && cachedTwin === keep) return save(cached.payload);
    }
    if (payload.available || payload.reason === "no_match" || payload.reason === "not_enough_activity") {
      const saved = await save(payload); // The pair first: from now on nobody else is offered this person.
      await writeTwinCache(key, preview, { v: TWIN_ALGO_VERSION, fingerprint, at: Date.now(), payload });
      return saved;
    }
    return save(payload);
  })().finally(() => inflight.delete(job));
  inflight.set(job, p);
  return p;
}
