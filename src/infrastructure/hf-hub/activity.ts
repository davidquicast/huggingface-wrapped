/**
 * Person-level Hub signals that the plain repo listings miss.
 * Endpoints:
 *
 *  - GET /api/recent-activity?feedType=user|org&entity=<handle>&activityType=<t>&limit=100[&cursor=…]
 *      The activity feed shown on profiles, one list per activity type. Always
 *      ask per type: the default mixed feed ("all") silently skips events
 *      (1 event all year instead of 300+ for an active person, 10 contributors
 *      instead of 400+ for a big organization). The typed repo feeds hold the publish event and the
 *      LATEST update of each repo per person. Newest first; `cursor` pages back.
 *  - https://huggingface.co/<handle>         → data-props of UserProfile / OrgProfile
 *  - https://huggingface.co/<handle>/papers  → `papers` (authored, claimed) or `orgPapers`
 *      There is no JSON endpoint for either list (/api/users/<u>/papers → 404,
 *      /api/papers?author= ignores the filter), so the page props are the source.
 */
import type { RepoKind, SubjectType } from "@/domain/types";
import { hubReadHeaders } from "./read-auth";

const HUB = "https://huggingface.co";
const YEAR_START = Date.parse("2026-01-01T00:00:00Z");
const YEAR_END = Date.parse("2027-01-01T00:00:00Z");
const in2026 = (iso?: string | null) => {
  const t = iso ? Date.parse(iso) : NaN;
  return t >= YEAR_START && t < YEAR_END;
};

export type ActivityType =
  | "publish"
  | "update"
  | "like"
  | "upvote"
  | "social-post"
  | "social-post-reaction"
  | "article"
  | "collection"
  | "other";

export interface ActivityEvent {
  time: string;
  type: ActivityType;
  /** Who acted (always a user, also in an org feed). */
  user: string;
  repoId?: string;
  repoType?: RepoKind;
  /** For upvotes: what was upvoted. */
  targetType?: "paper" | "article" | "collection" | string;
  /** Article slug / paper id / collection slug / post slug when known. */
  targetId?: string;
  /** Popularity of the repo when the feed was read (to rank org work). */
  score?: number;
  article?: { title?: string; path?: string; publishedAt?: string; upvotes?: number; coauthors?: number };
}

export interface ActivityFeed {
  events: ActivityEvent[];
  pagesFetched: number;
  /** True when the page cap was hit before reaching 2025. */
  truncated: boolean;
  status: "ok" | "failed";
  message?: string;
}

interface RawActivity {
  time?: string;
  type?: string;
  user?: string;
  repoId?: string;
  repoType?: string;
  targetType?: string;
  targetUrl?: string;
  target?: { slug?: string; id?: string };
  blog?: { slug?: string; title?: string; url?: string; publishedAt?: string; upvotes?: number; numCoauthors?: number };
  collection?: { slug?: string };
  socialPost?: { slug?: string };
  repoData?: { id?: string; repoType?: string; likes?: number; downloads?: number };
}

const KNOWN: ActivityType[] = ["publish", "update", "like", "upvote", "social-post", "social-post-reaction", "article", "collection"];
const asKind = (t?: string): RepoKind | undefined => (t === "model" || t === "dataset" || t === "space" ? t : undefined);

function normalize(raw: RawActivity): ActivityEvent | null {
  if (!raw.time || !raw.type || !raw.user) return null;
  const type = (KNOWN as string[]).includes(raw.type) ? (raw.type as ActivityType) : "other";
  const e: ActivityEvent = { time: raw.time, type, user: raw.user };
  if (type === "like") {
    e.repoId = raw.repoData?.id;
    e.repoType = asKind(raw.repoData?.repoType);
  } else if (type === "publish" || type === "update") {
    e.repoId = raw.repoId;
    e.repoType = asKind(raw.repoType);
    e.score = (raw.repoData?.likes ?? 0) * 50 + (raw.repoData?.downloads ?? 0);
  } else if (type === "upvote") {
    e.targetType = raw.targetType;
    e.targetId = raw.target?.slug ?? raw.target?.id ?? raw.targetUrl;
  } else if (type === "article") {
    const b = raw.blog;
    e.targetId = b?.slug;
    e.article = { title: b?.title, path: b?.url, publishedAt: b?.publishedAt, upvotes: b?.upvotes, coauthors: b?.numCoauthors };
  } else if (type === "collection") {
    e.targetId = raw.collection?.slug;
  } else if (type === "social-post" || type === "social-post-reaction") {
    e.targetId = raw.socialPost?.slug;
  }
  return e;
}

async function getJson<T>(url: string, timeoutMs = 12_000): Promise<T> {
  // Retries on Hub rate limits (429) and 5xx, honouring Retry-After (≤ 5 s).
  for (let attempt = 0; ; attempt++) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        headers: hubReadHeaders({ Accept: "application/json", "User-Agent": "hf-wrapped-2026/1.0" }),
        signal: ctl.signal,
        cache: "no-store",
      });
      if (res.ok) return (await res.json()) as T;
      const retryable = res.status === 429 || res.status >= 500;
      if (!retryable || attempt >= 3) throw new Error(`HTTP ${res.status} for ${url}`);
      const ra = Number(res.headers.get("retry-after"));
      await new Promise((r) => setTimeout(r, Number.isFinite(ra) && ra > 0 ? Math.min(ra * 1000, 5000) : 500 * 2 ** attempt));
    } finally {
      clearTimeout(timer);
    }
  }
}

/** The feeds the Wrapped needs. Likes have their own endpoint; collections come from their listing. */
export type FeedType = "upvote" | "article" | "post" | "update-model" | "update-dataset" | "update-space";
export const ALL_FEEDS: FeedType[] = ["upvote", "article", "post", "update-model", "update-dataset", "update-space"];

/** The busiest organizations need about 21 pages for their models. */
const MAX_PAGES_PER_FEED = 40;

async function fetchFeed(base: string, maxPages: number): Promise<{ events: ActivityEvent[]; pages: number; truncated: boolean }> {
  const events: ActivityEvent[] = [];
  let cursor: string | undefined;
  for (let pages = 1; ; pages++) {
    const data = await getJson<{ recentActivity?: RawActivity[]; cursor?: string | null }>(
      `${base}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`,
    );
    const batch = data.recentActivity ?? [];
    let reachedPast = false;
    for (const raw of batch) {
      const e = normalize(raw);
      if (!e) continue;
      if (Date.parse(e.time) < YEAR_START) reachedPast = true;
      else if (in2026(e.time)) events.push(e);
    }
    // A page can come back short or empty and still have a next one: only a
    // missing cursor (or an event from 2025) ends the list.
    if (reachedPast || !data.cursor || data.cursor === cursor) return { events, pages, truncated: false };
    if (pages >= maxPages) return { events, pages, truncated: true };
    cursor = data.cursor;
  }
}

/** All 2026 events of the given types for a user (or for an org's members), newest first. */
export async function fetchActivity2026(
  handle: string,
  subjectType: SubjectType,
  feeds: FeedType[] = ALL_FEEDS,
  maxPages = MAX_PAGES_PER_FEED,
): Promise<ActivityFeed> {
  const kind = subjectType === "organization" ? "org" : "user";
  try {
    const parts = await Promise.all(
      feeds.map((t) =>
        fetchFeed(`${HUB}/api/recent-activity?limit=100&activityType=${t}&feedType=${kind}&entity=${encodeURIComponent(handle)}`, maxPages),
      ),
    );
    return {
      events: parts.flatMap((p) => p.events).sort((a, b) => Date.parse(b.time) - Date.parse(a.time)),
      pagesFetched: parts.reduce((n, p) => n + p.pages, 0),
      truncated: parts.some((p) => p.truncated),
      status: "ok",
    };
  } catch (err) {
    return { events: [], pagesFetched: 0, truncated: false, status: "failed", message: (err as Error).message };
  }
}

// ── Profile page props ───────────────────────────────────────────────────────

export interface ProfilePaper {
  id: string;
  title: string;
  publishedAt: string;
  upvotes: number;
  thumbnailUrl?: string;
  /** For org papers: who submitted it on the org's behalf. */
  submittedBy?: string;
}

export interface ProfileArticle {
  slug: string;
  title: string;
  publishedAt: string;
  upvotes: number;
  link: string;
  /** Co-authors besides the person (undefined when unknown). */
  coauthors?: number;
}

export interface ProfileExtras {
  papers: ProfilePaper[];
  articles: ProfileArticle[];
  totalArticles: number | null;
  totalPosts: number | null;
  communityScore: number | null;
  /** Public collections the profile page lists (empty ones are hidden there); null when unknown. */
  collectionsListed: number | null;
  status: "ok" | "failed";
  message?: string;
}

/** Extracts and decodes the JSON in `data-props` of the component `target`. */
export function readPageProps(html: string, target: string): Record<string, unknown> | null {
  // Props may contain raw ">" (post bodies, org cards), so read quote-delimited:
  // inside the attribute every '"' is escaped as &quot;.
  const at = html.indexOf(`data-target="${target}"`);
  if (at < 0) return null;
  const tagStart = html.lastIndexOf("<", at);
  const propsAt = html.indexOf('data-props="', tagStart);
  if (propsAt < 0) return null;
  const from = propsAt + 'data-props="'.length;
  const to = html.indexOf('"', from);
  if (to < 0) return null;
  const raw = html.slice(from, to);
  const decoded = raw
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&amp;/g, "&");
  try {
    return JSON.parse(decoded) as Record<string, unknown>;
  } catch {
    return null;
  }
}

async function getHtml(url: string): Promise<string> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 12_000);
  try {
    const res = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 (hf-wrapped-2026)" }, signal: ctl.signal, cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

type RawPaper = { id?: string; title?: string; publishedAt?: string; upvotes?: number; thumbnailUrl?: string };
type RawOrgPaper = { paper?: RawPaper; title?: string; publishedAt?: string; thumbnail?: string; submittedBy?: { user?: string; name?: string } };
type RawBlog = { url?: string; numCoauthors?: number; slug?: string; title?: string; publishedAt?: string; upvotes?: number; canonical?: boolean; apiPrefix?: string };

/** Product changelog notes travel with the articles but are not articles. */
const isChangelog = (path: string | undefined) => Boolean(path?.startsWith("/changelog/"));

const num = (v: unknown) => (typeof v === "number" ? v : null);

/**
 * The day a paper's own page shows, as UTC midnight. An ORG's list runs 5 hours
 * behind the paper itself (arXiv day "Dec 18, 00:00" is listed as Dec 17, 19:00),
 * so its day turns at 19:00 UTC (18:38 stays, 19:00 moves on; 18 papers checked).
 * Used for the 2026 filter and the date shown.
 */
export function paperDay(iso: string | undefined): string | undefined {
  const ms = iso ? Date.parse(iso) : NaN;
  if (Number.isNaN(ms)) return iso;
  const day = 86_400_000;
  return new Date(Math.floor((ms + 5 * 3_600_000) / day) * day).toISOString();
}

/** Papers (authored for users, the org's list for orgs) and articles, all filtered to 2026. */
export async function fetchProfileExtras2026(handle: string, subjectType: SubjectType): Promise<ProfileExtras> {
  const target = subjectType === "organization" ? "OrgProfile" : "UserProfile";
  const h = encodeURIComponent(handle);
  try {
    const [main, papersPage] = await Promise.all([getHtml(`${HUB}/${h}`), getHtml(`${HUB}/${h}/papers`).catch(() => "")]);
    const p = readPageProps(main, target);
    if (!p) throw new Error(`${target} props not found`);
    const pp = papersPage ? readPageProps(papersPage, target) : null;

    const papers: ProfilePaper[] = [];
    if (subjectType === "organization") {
      for (const r of ((pp?.orgPapers as RawOrgPaper[] | undefined) ?? [])) {
        const id = r.paper?.id;
        const at = paperDay(r.paper?.publishedAt ?? r.publishedAt);
        if (!id || !in2026(at)) continue;
        papers.push({ id, title: r.paper?.title ?? r.title ?? id, publishedAt: at!, upvotes: r.paper?.upvotes ?? 0, thumbnailUrl: r.thumbnail, submittedBy: r.submittedBy?.user ?? r.submittedBy?.name });
      }
    } else {
      const list = ((pp?.papers ?? p.papers) as RawPaper[] | undefined) ?? [];
      for (const r of list) {
        if (!r.id || !in2026(r.publishedAt)) continue; // this list already has the page's own date
        papers.push({ id: r.id, title: r.title ?? r.id, publishedAt: r.publishedAt!, upvotes: r.upvotes ?? 0, thumbnailUrl: r.thumbnailUrl });
      }
    }

    const articles: ProfileArticle[] = [];
    for (const b of ((p.blogPosts as RawBlog[] | undefined) ?? [])) {
      if (!b.slug || !in2026(b.publishedAt)) continue;
      if (isChangelog(b.url)) continue;
      const path = b.url ?? (b.canonical ? `/blog/${b.slug}` : `/blog/${handle}/${b.slug}`);
      articles.push({ slug: b.slug, title: b.title ?? b.slug, publishedAt: b.publishedAt!, upvotes: b.upvotes ?? 0, link: `${HUB}${path}`, coauthors: b.numCoauthors });
    }

    return {
      papers,
      articles,
      totalArticles: num(p.totalBlogPosts),
      totalPosts: num(p.totalPosts),
      communityScore: num(p.communityScore),
      collectionsListed: Array.isArray(p.collections) ? p.collections.length : null,
      status: "ok",
    };
  } catch (err) {
    return { papers: [], articles: [], totalArticles: null, totalPosts: null, communityScore: null, collectionsListed: null, status: "failed", message: (err as Error).message };
  }
}

/**
 * Repos updated by a scheduled job: written in the same UTC hour on at least 8
 * days, and most of their days (seen on a real account: 42 days, always at 00 h).
 */
export function scheduledRepos(events: ReadonlyArray<ActivityEvent>): Set<string> {
  const daysByHour = new Map<string, Map<string, Set<string>>>();
  for (const e of events) {
    if (e.type !== "update" || !e.repoId) continue;
    const id = `${e.repoType}:${e.repoId}`.toLowerCase();
    const hours = daysByHour.get(id) ?? new Map<string, Set<string>>();
    daysByHour.set(id, hours);
    const h = e.time.slice(11, 13);
    hours.set(h, (hours.get(h) ?? new Set()).add(e.time.slice(0, 10)));
  }
  const out = new Set<string>();
  for (const [id, hours] of daysByHour) {
    const days = new Set(Array.from(hours.values()).flatMap((d) => Array.from(d))).size;
    const top = Math.max(...Array.from(hours.values(), (d) => d.size));
    if (top >= 8 && top / days >= 0.6) out.add(id);
  }
  return out;
}

/**
 * Hands-on moments for the rhythm. Repo creations, likes and org work are timed
 * from their own sources, so updates are kept only for repos in `ownNamespace`,
 * and an update on the day the repo was created (the first commits) is part of
 * the creation. Repos in `skipRepos` ("model:me/x") are timed elsewhere, and a
 * repo a scheduled job writes to says nothing about its owner's hours.
 * At most ONE moment per (action, target, UTC day); unknown event
 * types (discussion comments etc.) are left out.
 */
export function rhythmMoments(events: ReadonlyArray<ActivityEvent>, ownNamespace?: string, skipRepos: ReadonlySet<string> = new Set()): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const published = new Set(events.filter((e) => e.type === "publish").map((e) => `${e.repoId}|${e.time.slice(0, 10)}`));
  const scheduled = scheduledRepos(events);
  for (const e of events) {
    if (e.type === "like" || e.type === "publish" || e.type === "other") continue;
    if (e.type === "update") {
      if (ownNamespace && (e.repoId?.split("/")[0] ?? "").toLowerCase() !== ownNamespace.toLowerCase()) continue;
      const id = `${e.repoType}:${e.repoId}`.toLowerCase();
      if (skipRepos.has(id) || scheduled.has(id)) continue;
      if (published.has(`${e.repoId}|${e.time.slice(0, 10)}`)) continue;
    }
    const target = e.repoId ?? e.article?.path ?? e.targetId ?? "";
    const key = `${e.type}|${e.targetType ?? ""}|${target}|${e.time.slice(0, 10)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(e.time);
  }
  return out;
}

// ── Summaries over the feed ──────────────────────────────────────────────────

export interface ActivityDigest {
  /** Repos the person published / updated in 2026 OUTSIDE their own namespace (orgs). */
  orgRepos: Array<{ repoId: string; repoType: RepoKind; org: string; published: boolean; lastEvent: string; score: number }>;
  /** Own repos the person personally updated this year (lower-case ids). */
  ownUpdated: Set<string>;
  postsWritten: number;
  reactionsGiven: number;
  articlesFromFeed: ProfileArticle[];
  upvotesGiven: { paper: number; article: number; collection: number };
  /** Timestamps of every own action (for the daily/weekly rhythm). */
  actionTimes: string[];
  /** Org feeds only: people who published or updated the org's repos, ranked
   * by how many different repos they shipped (top 8). */
  contributors: Array<{ user: string; actions: number }>;
  /** Org feeds only: how many distinct people shipped (not capped). */
  contributorsTotal: number;
}

/**
 * `memberOf`: the person's organizations (from /api/users/<u>/overview). Only
 * repos in those namespaces are credited: Hub staff and admins can push to any
 * repo, and that is not "their" work.
 * `timedElsewhere`: repos ("model:me/x") whose update is already in the rhythm.
 */
export function digestActivity(feed: ActivityEvent[], handle: string, subjectType: SubjectType, memberOf: string[] = [], timedElsewhere: ReadonlySet<string> = new Set()): ActivityDigest {
  const me = handle.toLowerCase();
  const orgs = new Set(memberOf.map((o) => o.toLowerCase()));
  const mine = subjectType === "user" ? feed.filter((e) => e.user.toLowerCase() === me) : feed;
  const repos = new Map<string, ActivityDigest["orgRepos"][number]>();
  for (const e of mine) {
    if ((e.type !== "publish" && e.type !== "update") || !e.repoId || !e.repoType) continue;
    const ns = e.repoId.split("/")[0] ?? "";
    if (subjectType === "user" && ns.toLowerCase() === me) continue; // own repos come from the listings
    if (subjectType === "organization" || !orgs.has(ns.toLowerCase())) continue;
    if (e.repoId.toLowerCase().endsWith("/readme")) continue; // org profile card Space
    const cur = repos.get(`${e.repoType}:${e.repoId}`);
    if (!cur) repos.set(`${e.repoType}:${e.repoId}`, { repoId: e.repoId, repoType: e.repoType, org: ns, published: e.type === "publish", lastEvent: e.time, score: e.score ?? 0 });
    // Published this year: the publish time is when it counts.
    else if (e.type === "publish") Object.assign(cur, { published: true, lastEvent: e.time });
  }
  const up = { paper: 0, article: 0, collection: 0 };
  for (const e of mine) if (e.type === "upvote" && (e.targetType === "paper" || e.targetType === "article" || e.targetType === "collection")) up[e.targetType] += 1;
  // Shipping = publishing or updating a repo of the org (needs write access);
  // discussions, posts and likes in the feed are not shipping.
  const contributors = new Map<string, number>();
  if (subjectType === "organization") {
    const ns = me;
    const seen = new Set<string>();
    for (const e of feed) {
      if ((e.type !== "publish" && e.type !== "update") || !e.repoId || !e.repoType) continue;
      if ((e.repoId.split("/")[0] ?? "").toLowerCase() !== ns) continue;
      if (e.repoId.toLowerCase().endsWith("/readme")) continue;
      const key = `${e.user}|${e.repoType}|${e.repoId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      contributors.set(e.user, (contributors.get(e.user) ?? 0) + 1);
    }
  }
  const articles = new Map<string, ProfileArticle>();
  for (const e of mine) {
    if (e.type !== "article" || !e.targetId || isChangelog(e.article?.path) || (e.article?.publishedAt && !in2026(e.article.publishedAt))) continue;
    const link = `${HUB}${e.article?.path ?? `/blog/${handle}/${e.targetId}`}`;
    if (articles.has(link)) continue;
    articles.set(link, {
      slug: e.targetId,
      title: e.article?.title ?? e.targetId.replace(/-/g, " "),
      publishedAt: e.article?.publishedAt ?? e.time,
      upvotes: e.article?.upvotes ?? 0,
      link,
      coauthors: e.article?.coauthors,
    });
  }
  const ownUpdated = new Set<string>();
  for (const e of mine) if (e.type === "update" && e.repoId?.toLowerCase().startsWith(`${me}/`)) ownUpdated.add(`${e.repoType}:${e.repoId}`.toLowerCase());
  return {
    orgRepos: Array.from(repos.values()),
    ownUpdated,
    postsWritten: mine.filter((e) => e.type === "social-post").length,
    reactionsGiven: mine.filter((e) => e.type === "social-post-reaction").length,
    articlesFromFeed: Array.from(articles.values()),
    upvotesGiven: up,
    actionTimes: rhythmMoments(mine, handle, timedElsewhere),
    contributors: Array.from(contributors, ([user, actions]) => ({ user, actions })).sort((a, b) => b.actions - a.actions || a.user.localeCompare(b.user)).slice(0, 8),
    contributorsTotal: contributors.size,
  };
}
