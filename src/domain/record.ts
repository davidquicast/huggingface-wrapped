import { rankHits } from "./hits";
import pkg from "../../package.json";
import { selectPersonaHuggy, unlockedHuggies } from "./huggy-catalog";
import { computeTasteVector, safeTasteToken, TASTE_VERSION, type TasteVector } from "./taste";
import {
  AI_VERSION,
  ANALYTICS_VERSION,
  SCHEMA_VERSION,
  TEMPLATE_VERSION,
  VOICE_FIELDS,
  type MetricValue,
  type SubjectType,
  type VoiceField,
  type WrappedReport,
} from "./types";

/**
 * Gallery dataset record, version 2.
 *
 * One JSON object per subject (user or organization), stored next to the card
 * PNG and mirrored as one line of a JSONL index (Parquet/`datasets`-friendly:
 * snake_case, no maps, only scalars, arrays and fixed structs).
 *
 * The dataset is the app's own database: only the server reads it, and the app
 * serves it through its API. Every value is derived from PUBLIC Hub data
 * (no user token, `includePrivateForOwner: false`). Never add e-mails, tokens,
 * time-zone names, private repos or anything typed by the user.
 */

export const GALLERY_RECORD_VERSION = 2 as const;
export const GALLERY_RECORD_SCHEMA = "hf-wrapped-2026/record@2" as const;
export const APP_VERSION: string = (pkg as { version?: string }).version ?? "0.0.0";

export type DatasetSplit = "users" | "organizations";

export interface RecordCount {
  name: string;
  count: number;
}

export interface RecordKindCounts {
  models: number;
  datasets: number;
  spaces: number;
  total: number;
}

export interface GalleryRecordV2 {
  record_version: 2;
  schema: typeof GALLERY_RECORD_SCHEMA;
  handle: string;
  subject_type: SubjectType;
  /** UUID of the generation that produced this record (WrappedReport.id). */
  run_id: string;
  generated_at: string;
  /** When the record itself was built (may differ for cached re-syncs). */
  recorded_at: string;
  as_of: string;
  year: number;
  is_interim: boolean;
  versions: {
    app: string;
    record: number;
    schema: string;
    analytics: string;
    template: string;
    ai: string;
    taste: string;
  };
  card: { split: DatasetSplit; file_name: string };
  persona: {
    huggy_id: string | null;
    huggy_name: string | null;
    tier: string | null;
    archetype_title: string | null;
    archetype_emblem: string | null;
    narrative_source: string | null;
  };
  /** Unlocked Huggy ids (sorted). The basis for future profile badges. */
  badges: string[];
  profile: {
    join_year: number | null;
    is_pro: boolean | null;
    followers: number | null;
    org_members: number | null;
    lifetime: { models: number; datasets: number; spaces: number; papers: number };
  };
  stats: {
    created: RecordKindCounts;
    maintained: RecordKindCounts;
    likes_given: number | null;
    likes_received: number;
    likes_received_new_repos: number;
    downloads_30d: number;
    downloads_30d_new_repos: number;
    papers: number;
    collections: number | null;
    active_months: number;
    busiest_month: string | null;
    peak_hour: number | null;
    weekend_share_pct: number | null;
    chronotype: string | null;
    /** 24 buckets, the subject's local hour. */
    hour_histogram: number[];
    /** 12 buckets, Jan..Dec, total events. */
    month_histogram: number[];
  };
  /** Community activity (AnalyticsSummary.social2026, optional). null when unknown. */
  social: {
    posts_written: number;
    articles: number;
    reactions_given: number;
    upvotes_given: { paper: number; article: number; collection: number };
    collections_touched: number;
    community_score: number | null;
    /** Users: number of orgs they shipped repos in. Orgs: number of active contributors. */
    orgs_contributed: number;
    contributors: number;
    /** Repos created in 2026 inside orgs (RepoArtifact.viaOrg). */
    repos_via_orgs: number;
  } | null;
  /**
   * Lower-cased org handles: public memberships + orgs the user shipped repos
   * in (users), or the org's own handle (organizations). Used by the twin
   * matcher (repos of these orgs are not evidence) and for org-level stats.
   * Records written before 2026-12-10 had `org_hashes` instead (ignored).
   */
  orgs: string[];
  top: {
    tasks: RecordCount[];
    libraries: RecordCount[];
    languages: RecordCount[];
    sdks: RecordCount[];
    licenses: RecordCount[];
    /** Lower-cased authors whose repos the subject liked most in 2026 (≤ 5). */
    liked_authors: RecordCount[];
  };
  /** Best public repo they made in 2026 (see hits.ts). Public Hub data. */
  top_repo: { repo_id: string; kind: string; likes: number; downloads_30d: number } | null;
  taste: {
    version: string;
    core: string | null;
    distinct: string | null;
    dims: Array<{ k: string; w: number }>;
  };
  /** The lines the model wrote, so that opening the Wrapped again (even after a restart) shows the same ones. */
  voice: RecordVoice | null;
  /** The Hub Twin they were given (users). It stays theirs; only its facts are read again. */
  twin: RecordTwin | null;
}

export interface RecordVoice {
  /** Narrative fingerprint the lines belong to. */
  key: string;
  model: string | null;
  lines: Record<VoiceField, string>;
  /** Repo names said in the lines: a line naming a repo that is gone is not used again. */
  mentions: string[];
}

export interface RecordTwin {
  handle: string;
  algo: string;
  matched_at: string;
}

/** A pre-v2 row: only `metadata.jsonl` `{file_name, username}` exists. */
export interface LegacyGalleryRecord {
  record_version: 1;
  handle: string;
  subject_type: SubjectType;
  card: { split: DatasetSplit; file_name: string };
}

export type AnyGalleryRecord = GalleryRecordV2 | LegacyGalleryRecord;

export function isRecordV2(r: AnyGalleryRecord | null | undefined): r is GalleryRecordV2 {
  return !!r && r.record_version === 2;
}

// ---------------------------------------------------------------------------
// Paths
// ---------------------------------------------------------------------------

/** Same rule as gallery-client's sanitizeRepoFileHandle (kept in sync by test). */
export function safeFileHandle(handle: string): string {
  return handle.trim().toLowerCase().replace(/[^a-z0-9._-]/g, "_");
}

export function splitFor(subjectType: SubjectType): DatasetSplit {
  return subjectType === "organization" ? "organizations" : "users";
}

/** Repo paths used by record v2 (all relative to the dataset root). */
export function recordPaths(subjectType: SubjectType, handle: string) {
  const split = splitFor(subjectType);
  const safe = safeFileHandle(handle);
  return {
    split,
    imageFileName: `images/${safe}.png`,
    image: `${split}/images/${safe}.png`,
    legacyMetadata: `${split}/metadata.jsonl`,
    recordJson: `records/${split}/${safe}.json`,
    recordIndex: `records/${split}.jsonl`,
    /** Append-only (capped) log of every generation, one JSON line per run. */
    history: `history/${split}/${safe}.jsonl`,
  };
}

// ---------------------------------------------------------------------------
// Builder
// ---------------------------------------------------------------------------

function mv(m: MetricValue<number | null> | undefined): number | null {
  if (!m) return null;
  if (m.status === "unavailable" || m.status === "unsupported" || m.status === "failed") return null;
  return typeof m.value === "number" && Number.isFinite(m.value) ? m.value : null;
}
const n0 = (m: MetricValue<number | null> | undefined) => mv(m) ?? 0;

function topList<T>(
  items: ReadonlyArray<T> | undefined,
  name: (x: T) => string,
  count: (x: T) => number,
  max = 5,
): RecordCount[] {
  const out: RecordCount[] = [];
  for (const it of items ?? []) {
    const nm = safeTasteToken(name(it));
    if (!nm) continue;
    out.push({ name: nm, count: Math.max(0, Math.round(count(it) || 0)) });
    if (out.length >= max) break;
  }
  return out;
}

const REPO_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,95}\/[A-Za-z0-9][A-Za-z0-9._-]{0,95}$/;

function pickTopRepo(report: WrappedReport): GalleryRecordV2["top_repo"] {
  // Same ranking as the "hit of the year" shown in the story and on the card.
  const r = rankHits(report.analytics, 15).find((x) => !x.private && x.activityType === "created_2026" && REPO_ID.test(x.id));
  if (!r) return null;
  return { repo_id: r.id, kind: r.kind, likes: r.likes, downloads_30d: r.downloads };
}

function kindCounts(g: {
  models: MetricValue<number>;
  datasets: MetricValue<number>;
  spaces: MetricValue<number>;
  total: MetricValue<number>;
}): RecordKindCounts {
  return { models: n0(g.models), datasets: n0(g.datasets), spaces: n0(g.spaces), total: n0(g.total) };
}

const HANDLE = /^[a-z0-9][a-z0-9._-]{0,95}$/;

/** Lower-cased, validated Hub handle (user or org) or null. */
export function cleanHandle(raw: string | null | undefined): string | null {
  const h = (raw ?? "").trim().toLowerCase();
  return HANDLE.test(h) ? h : null;
}

function buildSocial(report: WrappedReport): GalleryRecordV2["social"] {
  const so = report.analytics.social2026;
  if (!so) return null;
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
  const h = report.analytics.highlights;
  const viaOrgs =
    report.analytics.orgWork2026?.created ??
    [...(h?.topModels ?? []), ...(h?.topDatasets ?? []), ...(h?.topSpaces ?? [])].filter(
      (r) => r.viaOrg && r.activityType === "created_2026",
    ).length;
  return {
    posts_written: n(so.postsWritten),
    articles: so.articles?.length ?? 0,
    reactions_given: n(so.reactionsGiven),
    upvotes_given: {
      paper: n(so.upvotesGiven?.paper),
      article: n(so.upvotesGiven?.article),
      collection: n(so.upvotesGiven?.collection),
    },
    collections_touched: n(so.collectionsTouched),
    community_score: typeof so.communityScore === "number" ? so.communityScore : null,
    orgs_contributed: so.orgContributions?.length ?? 0,
    contributors: so.contributors?.length ?? 0,
    repos_via_orgs: viaOrgs,
  };
}

function recordOrgs(report: WrappedReport): string[] {
  const raw: string[] = [];
  if (report.subjectType === "organization") raw.push(report.profile.handle);
  else {
    raw.push(...(report.profile.orgs ?? []));
    for (const c of report.analytics.social2026?.orgContributions ?? []) if (c.org) raw.push(c.org);
    const h = report.analytics.highlights;
    for (const r of [...(h?.topModels ?? []), ...(h?.topDatasets ?? []), ...(h?.topSpaces ?? []), ...(h?.maintainedRepos ?? []), ...(h?.orgRepos ?? [])]) {
      if (r.viaOrg) raw.push(r.viaOrg);
    }
  }
  return [...new Set(raw.map(cleanHandle).filter((x): x is string => !!x))].sort();
}

function likedAuthors(report: WrappedReport): RecordCount[] {
  const out: RecordCount[] = [];
  for (const c of report.analytics.ecosystem?.topCreatorsLiked ?? []) {
    const a = cleanHandle(c.author);
    if (!a || out.some((x) => x.name === a)) continue;
    out.push({ name: a, count: Math.max(0, Math.round(c.count || 0)) });
    if (out.length >= 5) break;
  }
  return out;
}

export function tasteToRecord(t: TasteVector): GalleryRecordV2["taste"] {
  return {
    version: t.version,
    core: t.core,
    distinct: t.distinct,
    dims: Object.keys(t.dims)
      .sort()
      .map((k) => ({ k, w: t.dims[k]! })),
  };
}

export function tasteFromRecord(r: GalleryRecordV2): TasteVector {
  const dims: Record<string, number> = {};
  for (const d of r.taste.dims) dims[d.k] = d.w;
  return { version: TASTE_VERSION, dims, core: r.taste.core, distinct: r.taste.distinct };
}

function voiceToRecord(report: WrappedReport): RecordVoice | null {
  const n = report.narrative;
  if (!n || n.source !== "ai" || !report.narrativeFingerprint) return null;
  return {
    key: report.narrativeFingerprint,
    model: n.modelId ?? null,
    lines: Object.fromEntries(VOICE_FIELDS.map((f) => [f, n[f]])) as Record<VoiceField, string>,
    mentions: n.mentions ?? [],
  };
}

/**
 * Builds the v2 dataset record for a finished Wrapped. Pure apart from the
 * clock (`now`), so the integrator can call it right before the dataset sync.
 */
export function buildGalleryRecordV2(
  report: WrappedReport,
  opts: { runId?: string; now?: Date } = {},
): GalleryRecordV2 {
  const a = report.analytics;
  const p = report.profile;
  const paths = recordPaths(report.subjectType, p.handle);

  let huggy: { id: string; name: string } | null = null;
  let badges: string[] = [];
  try {
    const h = selectPersonaHuggy(p, a);
    huggy = { id: h.id, name: h.name };
    badges = [...unlockedHuggies(p, a)].sort();
  } catch {
    // The catalog is optional for the record; never fail the sync over it.
  }

  const taste = computeTasteVector(a);
  const joinYear = p.createdAt ? Number.parseInt(p.createdAt.slice(0, 4), 10) : NaN;
  const monthly = a.temporal?.monthly ?? [];
  const month_histogram = Array.from({ length: 12 }, (_, i) => monthly.find((m) => m.monthIndex === i)?.totalEvents ?? 0);
  const hour_histogram = Array.from({ length: 24 }, (_, i) => a.temporal?.hourHistogram?.[i] ?? 0);
  const likesNew = n0(a.engagement.likesOn2026Repos);
  const dlNew = n0(a.engagement.downloads30dOn2026Repos);

  return {
    record_version: GALLERY_RECORD_VERSION,
    schema: GALLERY_RECORD_SCHEMA,
    handle: p.handle,
    subject_type: report.subjectType,
    run_id: opts.runId ?? report.id,
    generated_at: report.generatedAt,
    recorded_at: (opts.now ?? new Date()).toISOString(),
    as_of: a.asOfIso,
    year: report.year,
    is_interim: a.isInterim,
    versions: {
      app: APP_VERSION,
      record: GALLERY_RECORD_VERSION,
      schema: SCHEMA_VERSION,
      analytics: ANALYTICS_VERSION,
      template: TEMPLATE_VERSION,
      ai: AI_VERSION,
      taste: TASTE_VERSION,
    },
    card: { split: paths.split, file_name: paths.imageFileName },
    persona: {
      huggy_id: huggy?.id ?? null,
      huggy_name: huggy?.name ?? null,
      tier: a.tier ?? null,
      archetype_title: report.narrative?.archetypeTitle ?? a.deterministicArchetype?.title ?? null,
      archetype_emblem: report.narrative?.archetypeEmblem ?? a.deterministicArchetype?.emblem ?? null,
      narrative_source: report.narrative?.source ?? null,
    },
    badges,
    profile: {
      join_year: Number.isFinite(joinYear) ? joinYear : null,
      is_pro: typeof p.isPro === "boolean" ? p.isPro : null,
      followers: p.followers,
      org_members: p.orgMembersCount,
      lifetime: { ...p.lifetimeCounts },
    },
    stats: {
      created: kindCounts(a.created2026),
      maintained: kindCounts(a.maintained2026),
      likes_given: mv(a.engagement.likesGiven2026),
      likes_received: likesNew + n0(a.engagement.likesOnActiveLegacyRepos),
      likes_received_new_repos: likesNew,
      downloads_30d: dlNew + n0(a.engagement.downloads30dOnActiveLegacyRepos),
      downloads_30d_new_repos: dlNew,
      papers: n0(a.papers2026),
      collections: mv(a.collections2026),
      active_months: a.temporal?.activeMonthsCount ?? 0,
      busiest_month: a.temporal?.busiestMonth?.monthName ?? null,
      peak_hour: a.temporal?.peakLocalHour ?? null,
      weekend_share_pct: a.temporal?.weekendSharePct ?? null,
      chronotype: a.temporal?.chronotype?.id ?? null,
      hour_histogram,
      month_histogram,
    },
    social: buildSocial(report),
    orgs: recordOrgs(report),
    top: {
      tasks: topList(a.ecosystem?.topTasks, (x) => x.tag, (x) => x.count),
      libraries: topList(a.ecosystem?.topLibraries, (x) => x.name, (x) => x.count),
      languages: topList(a.ecosystem?.languages, (x) => x.code, (x) => x.count),
      sdks: topList(a.ecosystem?.spaceSdks, (x) => x.sdk, (x) => x.count),
      licenses: topList(a.ecosystem?.licenses, (x) => x.name, (x) => x.count),
      liked_authors: likedAuthors(report),
    },
    top_repo: pickTopRepo(report),
    taste: tasteToRecord(taste),
    voice: voiceToRecord(report),
    twin: null, // kept by the wall store, set once the twin is found
  };
}

// ---------------------------------------------------------------------------
// Lenient reader (accepts v2, legacy metadata rows and partial/future rows)
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === "string" && v.length > 0 ? v : null);
const numOr = (v: unknown, d: number): number => (typeof v === "number" && Number.isFinite(v) ? v : d);
const numOrNull = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const boolOrNull = (v: unknown): boolean | null => (typeof v === "boolean" ? v : null);
const obj = (v: unknown): Obj => (isObj(v) ? v : {});
const numArr = (v: unknown, len: number): number[] =>
  Array.from({ length: len }, (_, i) => (Array.isArray(v) ? numOr(v[i], 0) : 0));

function counts(v: unknown): RecordCount[] {
  if (!Array.isArray(v)) return [];
  const out: RecordCount[] = [];
  for (const x of v) {
    if (!isObj(x)) continue;
    const name = str(x.name);
    if (name) out.push({ name, count: numOr(x.count, 0) });
  }
  return out;
}

function kinds(v: unknown): RecordKindCounts {
  const o = obj(v);
  const models = numOr(o.models, 0);
  const datasets = numOr(o.datasets, 0);
  const spaces = numOr(o.spaces, 0);
  return { models, datasets, spaces, total: numOr(o.total, models + datasets + spaces) };
}

function subjectTypeOf(v: unknown, fallback: SubjectType): SubjectType {
  return v === "organization" || v === "user" ? v : fallback;
}

function parseVoice(v: unknown): RecordVoice | null {
  const o = obj(v);
  const key = str(o.key);
  const l = obj(o.lines);
  if (!key || !VOICE_FIELDS.every((f) => str(l[f]))) return null;
  return {
    key,
    model: str(o.model),
    lines: Object.fromEntries(VOICE_FIELDS.map((f) => [f, l[f]])) as Record<VoiceField, string>,
    mentions: Array.isArray(o.mentions) ? o.mentions.filter((x): x is string => typeof x === "string") : [],
  };
}

function parseTwin(v: unknown): RecordTwin | null {
  const o = obj(v);
  const handle = cleanHandle(str(o.handle));
  const algo = str(o.algo);
  return handle && algo ? { handle, algo, matched_at: str(o.matched_at) ?? "" } : null;
}

/**
 * Parses one stored row. Accepts:
 * - v2 records (`record_version >= 2`; unknown extra fields are ignored, missing ones defaulted),
 * - legacy `metadata.jsonl` rows `{file_name, username}` → `record_version: 1`.
 * Returns null for anything unusable.
 */
export function parseGalleryRecord(
  raw: unknown,
  ctx: { subjectType?: SubjectType } = {},
): AnyGalleryRecord | null {
  if (typeof raw === "string") {
    try {
      return parseGalleryRecord(JSON.parse(raw), ctx);
    } catch {
      return null;
    }
  }
  if (!isObj(raw)) return null;
  const fallbackType = ctx.subjectType ?? "user";

  const version = numOr(raw.record_version, 1);
  if (version < 2) {
    const handle = str(raw.username) ?? str(raw.handle);
    if (!handle) return null;
    const subject_type = subjectTypeOf(raw.subject_type, fallbackType);
    const paths = recordPaths(subject_type, handle);
    return {
      record_version: 1,
      handle,
      subject_type,
      card: { split: paths.split, file_name: str(raw.file_name) ?? paths.imageFileName },
    };
  }

  const handle = str(raw.handle);
  if (!handle) return null;
  const subject_type = subjectTypeOf(raw.subject_type, fallbackType);
  const paths = recordPaths(subject_type, handle);
  const versions = obj(raw.versions);
  const card = obj(raw.card);
  const persona = obj(raw.persona);
  const profile = obj(raw.profile);
  const lifetime = obj(profile.lifetime);
  const stats = obj(raw.stats);
  const top = obj(raw.top);
  const topRepo = obj(raw.top_repo);
  const taste = obj(raw.taste);
  const social = isObj(raw.social) ? raw.social : null;
  const upv = obj(social?.upvotes_given);

  const dims: Array<{ k: string; w: number }> = [];
  if (Array.isArray(taste.dims)) {
    for (const d of taste.dims) {
      if (isObj(d) && typeof d.k === "string" && typeof d.w === "number" && Number.isFinite(d.w) && d.w > 0) {
        // taste@1 rows carried hashed liked-author buckets; they are not read any more.
        if (!d.k.startsWith("auth:")) dims.push({ k: d.k, w: d.w });
      }
    }
  }
  const generatedAt = str(raw.generated_at) ?? new Date(0).toISOString();

  return {
    record_version: 2,
    schema: GALLERY_RECORD_SCHEMA,
    handle,
    subject_type,
    run_id: str(raw.run_id) ?? "",
    generated_at: generatedAt,
    recorded_at: str(raw.recorded_at) ?? generatedAt,
    as_of: str(raw.as_of) ?? generatedAt,
    year: numOr(raw.year, 2026),
    is_interim: raw.is_interim === true,
    versions: {
      app: str(versions.app) ?? "unknown",
      record: numOr(versions.record, version),
      schema: str(versions.schema) ?? "unknown",
      analytics: str(versions.analytics) ?? "unknown",
      template: str(versions.template) ?? "unknown",
      ai: str(versions.ai) ?? "unknown",
      taste: str(versions.taste) ?? str(taste.version) ?? "unknown",
    },
    card: { split: paths.split, file_name: str(card.file_name) ?? paths.imageFileName },
    persona: {
      huggy_id: str(persona.huggy_id),
      huggy_name: str(persona.huggy_name),
      tier: str(persona.tier),
      archetype_title: str(persona.archetype_title),
      archetype_emblem: str(persona.archetype_emblem),
      narrative_source: str(persona.narrative_source),
    },
    badges: Array.isArray(raw.badges) ? raw.badges.filter((b): b is string => typeof b === "string") : [],
    profile: {
      join_year: numOrNull(profile.join_year),
      is_pro: boolOrNull(profile.is_pro),
      followers: numOrNull(profile.followers),
      org_members: numOrNull(profile.org_members),
      lifetime: {
        models: numOr(lifetime.models, 0),
        datasets: numOr(lifetime.datasets, 0),
        spaces: numOr(lifetime.spaces, 0),
        papers: numOr(lifetime.papers, 0),
      },
    },
    stats: {
      created: kinds(stats.created),
      maintained: kinds(stats.maintained),
      likes_given: numOrNull(stats.likes_given),
      likes_received: numOr(stats.likes_received, 0),
      likes_received_new_repos: numOr(stats.likes_received_new_repos, 0),
      downloads_30d: numOr(stats.downloads_30d, 0),
      downloads_30d_new_repos: numOr(stats.downloads_30d_new_repos, 0),
      papers: numOr(stats.papers, 0),
      collections: numOrNull(stats.collections),
      active_months: numOr(stats.active_months, 0),
      busiest_month: str(stats.busiest_month),
      peak_hour: numOrNull(stats.peak_hour),
      weekend_share_pct: numOrNull(stats.weekend_share_pct),
      chronotype: str(stats.chronotype),
      hour_histogram: numArr(stats.hour_histogram, 24),
      month_histogram: numArr(stats.month_histogram, 12),
    },
    social: social
      ? {
          posts_written: numOr(social.posts_written, 0),
          articles: numOr(social.articles, 0),
          reactions_given: numOr(social.reactions_given, 0),
          upvotes_given: {
            paper: numOr(upv.paper, 0),
            article: numOr(upv.article, 0),
            collection: numOr(upv.collection, 0),
          },
          collections_touched: numOr(social.collections_touched, 0),
          community_score: numOrNull(social.community_score),
          orgs_contributed: numOr(social.orgs_contributed, 0),
          contributors: numOr(social.contributors, 0),
          repos_via_orgs: numOr(social.repos_via_orgs, 0),
        }
      : null,
    orgs: Array.isArray(raw.orgs)
      ? [...new Set(raw.orgs.map((x) => (typeof x === "string" ? cleanHandle(x) : null)).filter((x): x is string => !!x))]
      : [],
    top: {
      tasks: counts(top.tasks),
      libraries: counts(top.libraries),
      languages: counts(top.languages),
      sdks: counts(top.sdks),
      licenses: counts(top.licenses),
      liked_authors: counts(top.liked_authors),
    },
    top_repo:
      typeof topRepo.repo_id === "string" && REPO_ID.test(topRepo.repo_id)
        ? {
            repo_id: topRepo.repo_id,
            kind: str(topRepo.kind) ?? "model",
            likes: numOr(topRepo.likes, 0),
            downloads_30d: numOr(topRepo.downloads_30d, 0),
          }
        : null,
    taste: {
      version: str(taste.version) ?? "unknown",
      core: str(taste.core),
      distinct: str(taste.distinct),
      dims,
    },
    voice: parseVoice(raw.voice),
    twin: parseTwin(raw.twin),
  };
}

/** Parses a JSONL body (index or legacy metadata.jsonl). Malformed lines are skipped. */
export function parseGalleryRecordsJsonl(
  text: string,
  ctx: { subjectType?: SubjectType } = {},
): AnyGalleryRecord[] {
  const out: AnyGalleryRecord[] = [];
  for (const line of text.split(/\r?\n/)) {
    const t = line.trim();
    if (!t) continue;
    const r = parseGalleryRecord(t, ctx);
    if (r) out.push(r);
  }
  return out;
}

/** Keeps the newest record per (subject_type, handle); v2 beats legacy. */
export function dedupeLatestRecords(records: ReadonlyArray<AnyGalleryRecord>): AnyGalleryRecord[] {
  const best = new Map<string, AnyGalleryRecord>();
  for (const r of records) {
    const key = `${r.subject_type}:${r.handle.toLowerCase()}`;
    const prev = best.get(key);
    if (!prev) {
      best.set(key, r);
      continue;
    }
    if (isRecordV2(r) && !isRecordV2(prev)) best.set(key, r);
    else if (isRecordV2(r) && isRecordV2(prev) && r.generated_at > prev.generated_at) best.set(key, r);
  }
  return [...best.values()];
}

/** Serialises records as JSONL (one record per line, trailing newline). */
export function serializeRecordsJsonl(records: ReadonlyArray<GalleryRecordV2>): string {
  return records.length ? `${records.map((r) => JSON.stringify(r)).join("\n")}\n` : "";
}

// ---------------------------------------------------------------------------
// Generation history (history/<split>/<handle>.jsonl)
// ---------------------------------------------------------------------------

export const HISTORY_ENTRY_VERSION = 1 as const;
/** Oldest lines are dropped past this many generations per subject. */
export const HISTORY_MAX_ENTRIES = 200;

/**
 * One compact line per generation (≈ 0.6 KB). Written in the same commit as
 * the card + record; the base for a future "time machine" and global trends.
 */
export interface GalleryHistoryEntry {
  history_version: typeof HISTORY_ENTRY_VERSION;
  run_id: string;
  generated_at: string;
  recorded_at: string;
  versions: GalleryRecordV2["versions"];
  persona: { huggy_id: string | null; tier: string | null; archetype_title: string | null };
  headline: {
    created: RecordKindCounts;
    maintained_total: number;
    likes_given: number | null;
    likes_received: number;
    downloads_30d: number;
    papers: number;
    active_months: number;
    peak_hour: number | null;
    chronotype: string | null;
    badges: number;
  };
  taste: { core: string | null; distinct: string | null };
}

export function buildHistoryEntry(r: GalleryRecordV2): GalleryHistoryEntry {
  return {
    history_version: HISTORY_ENTRY_VERSION,
    run_id: r.run_id,
    generated_at: r.generated_at,
    recorded_at: r.recorded_at,
    versions: { ...r.versions },
    persona: { huggy_id: r.persona.huggy_id, tier: r.persona.tier, archetype_title: r.persona.archetype_title },
    headline: {
      created: { ...r.stats.created },
      maintained_total: r.stats.maintained.total,
      likes_given: r.stats.likes_given,
      likes_received: r.stats.likes_received,
      downloads_30d: r.stats.downloads_30d,
      papers: r.stats.papers,
      active_months: r.stats.active_months,
      peak_hour: r.stats.peak_hour,
      chronotype: r.stats.chronotype,
      badges: r.badges.length,
    },
    taste: { core: r.taste.core, distinct: r.taste.distinct },
  };
}

/** Parses a history file; malformed lines and lines without a run_id are skipped. */
export function parseHistoryJsonl(text: string | null | undefined): GalleryHistoryEntry[] {
  const out: GalleryHistoryEntry[] = [];
  for (const line of (text ?? "").split(/\r?\n/)) {
    const t = line.trim();
    if (!t) continue;
    try {
      const o = JSON.parse(t) as Partial<GalleryHistoryEntry>;
      if (isObj(o) && typeof o.run_id === "string" && o.run_id && typeof o.generated_at === "string") {
        out.push(o as GalleryHistoryEntry);
      }
    } catch {
      // skip
    }
  }
  return out;
}

/**
 * Appends one entry (oldest first, newest last). Idempotent on run_id: a
 * cached re-sync of the same generation does not add a second line.
 * Returns null when nothing changes.
 */
export function appendHistory(
  existing: string | null | undefined,
  entry: GalleryHistoryEntry,
  max = HISTORY_MAX_ENTRIES,
): string | null {
  const rows = parseHistoryJsonl(existing);
  if (rows.some((r) => r.run_id === entry.run_id)) return null;
  const next = [...rows, entry].slice(-max);
  return `${next.map((r) => JSON.stringify(r)).join("\n")}\n`;
}

// ---------------------------------------------------------------------------
// Cached-path re-sync rule
// ---------------------------------------------------------------------------

/** What the dataset says about one subject (`ok: false` = could not read it). */
export type DatasetSubjectState = { ok: false } | { ok: true; record: AnyGalleryRecord | null };

/**
 * Should a cached (same-fingerprint) report be pushed to the dataset again?
 * - never synced (or removed since)                         → yes
 * - dataset unreadable                                       → no (don't commit blind; next visit retries)
 * - not on the wall / only a v1 row / v2 of another run_id   → yes
 * - the dataset already holds a NEWER generation             → no (never roll back)
 */
export function needsGalleryResync(
  cache: { id: string; generatedAt: string; gallerySynced: boolean },
  state: DatasetSubjectState,
): boolean {
  if (!cache.gallerySynced) return true;
  if (!state.ok) return false;
  const r = state.record;
  if (!r || !isRecordV2(r)) return true;
  if (r.run_id === cache.id) return false;
  if (r.generated_at > cache.generatedAt) return false;
  return true;
}
