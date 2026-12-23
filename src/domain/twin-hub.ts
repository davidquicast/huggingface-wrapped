import { computeAnalyticsSummary } from "./analytics";
import { computeTasteVector, COMMON_TASTE_KEYS, fnv1aHex, safeTasteToken, type TasteVector } from "./taste";
import type { RepoArtifact, RepoKind, SourceEndpointHealth, WrappedProfile } from "./types";

/**
 * Cold-start Hub Twin candidates from the PUBLIC Hub (pure part).
 *
 * 1. `hubSearchPlan` turns my taste signature into ≤ 4 Hub searches
 *    (`/api/{models|datasets|spaces}?filter=…&sort=createdAt&direction=-1&limit=100`).
 * 2. `rankSearchAuthors` scores the authors of the hits by how much of MY
 *    signature their 2026 repos carry, capped per author so bulk uploaders
 *    (quantizers, mirror bots) cannot win on volume.
 * 3. `workTasteFromRepos` runs the normal analytics + taste pipeline on the
 *    author's public 2026 repos, so their work taste is comparable to mine.
 */

export interface HubSearch {
  kind: RepoKind;
  /** Hub `filter` values, ANDed. */
  filters: string[];
}

/** Hub filter value for a taste key, or null when that kind cannot be searched by it. */
export function hubFilterFor(key: string, kind: RepoKind): string | null {
  const i = key.indexOf(":");
  const group = key.slice(0, i);
  const name = safeTasteToken(key.slice(i + 1));
  if (!name) return null;
  if (group === "task") return kind === "dataset" ? `task_categories:${name}` : kind === "model" ? name : null;
  if (group === "lib") return kind === "model" ? name : null;
  if (group === "tag") return name;
  return null;
}

/**
 * Up to `max` searches, most specific first:
 *   core+distinct (models) → distinct (models) → distinct or core in my main
 *   kind when it is datasets/Spaces → core alone (models, only if not already
 *   covered). Returns [] when I have no signature (pure likers).
 */
export function hubSearchPlan(
  taste: Pick<TasteVector, "core" | "distinct">,
  mainKind: RepoKind | null,
  max = 4,
): HubSearch[] {
  const out: HubSearch[] = [];
  const push = (kind: RepoKind, keys: Array<string | null>) => {
    const filters = keys.map((k) => (k ? hubFilterFor(k, kind) : null));
    if (filters.length === 0 || filters.some((f) => !f)) return;
    const f = filters as string[];
    if (out.some((s) => s.kind === kind && s.filters.join("&") === f.join("&"))) return;
    out.push({ kind, filters: f });
  };
  const { core, distinct } = taste;
  if (core && distinct) push("model", [core, distinct]);
  if (distinct) push("model", [distinct]);
  if (mainKind === "dataset" || mainKind === "space") {
    if (distinct) push(mainKind, [distinct]);
    if (core) push(mainKind, [core]);
  }
  if (core) push("model", [core]);
  return out.slice(0, max);
}

/** Minimal shape of a Hub search hit (`expand[]=author,createdAt,tags,pipeline_tag,library_name`). */
export interface HubSearchHit {
  id: string;
  author?: string;
  createdAt?: string;
  tags?: string[];
  pipeline_tag?: string;
  library_name?: string;
  private?: boolean;
}

export interface RankedAuthor {
  handle: string;
  score: number;
  hits: number;
}

const YEAR_START = Date.parse("2026-01-01T00:00:00Z");
const YEAR_END = Date.parse("2027-01-01T00:00:00Z");
const HANDLE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,95}$/;

function in2026(iso: string | undefined): boolean {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) && t >= YEAR_START && t < YEAR_END;
}

/**
 * Ranks search-hit authors by overlap with my signature keys (task/lib/tag).
 * Per hit: Σ my weight of the keys it carries (+0.5 when it has my distinct
 * key); per author only the best `perAuthorCap` hits count. Excludes me, my
 * orgs and `exclude` (e.g. people already on the wall). Ties → pair hash.
 */
export function rankSearchAuthors(params: {
  me: { handle: string; taste: TasteVector; orgs?: string[] };
  hits: ReadonlyArray<HubSearchHit>;
  exclude?: Iterable<string>;
  perAuthorCap?: number;
}): RankedAuthor[] {
  const cap = params.perAuthorCap ?? 3;
  const myHandle = params.me.handle.toLowerCase();
  const blocked = new Set([myHandle, ...(params.me.orgs ?? []), ...(params.exclude ?? [])].map((x) => x.toLowerCase()));
  const dims = params.me.taste.dims;
  const distinct = params.me.taste.distinct;
  const perAuthor = new Map<string, { handle: string; scores: number[]; ids: Set<string> }>();

  for (const h of params.hits) {
    if (h.private || !in2026(h.createdAt)) continue;
    const author = (h.author ?? h.id.split("/")[0] ?? "").trim();
    if (!HANDLE.test(author) || blocked.has(author.toLowerCase())) continue;
    const keys = new Set<string>();
    const pipe = safeTasteToken(h.pipeline_tag);
    if (pipe) keys.add(`task:${pipe}`);
    const lib = safeTasteToken(h.library_name);
    if (lib) keys.add(`lib:${lib}`);
    for (const t of h.tags ?? []) {
      const tok = safeTasteToken(t);
      if (tok) {
        keys.add(`tag:${tok}`);
        keys.add(`lib:${tok}`);
      }
      if (t.startsWith("task_categories:")) {
        const tc = safeTasteToken(t.slice("task_categories:".length));
        if (tc) keys.add(`task:${tc}`);
      }
    }
    let s = 0;
    for (const k of keys) {
      const w = dims[k];
      if (typeof w === "number" && !COMMON_TASTE_KEYS.has(k)) s += w;
      else if (typeof w === "number") s += w * 0.5;
    }
    if (distinct && keys.has(distinct)) s += 0.5;
    if (s <= 0) continue;
    const key = author.toLowerCase();
    const entry = perAuthor.get(key) ?? { handle: author, scores: [], ids: new Set<string>() };
    if (entry.ids.has(h.id)) continue;
    entry.ids.add(h.id);
    entry.scores.push(s);
    perAuthor.set(key, entry);
  }

  return [...perAuthor.values()]
    .map((e) => ({
      handle: e.handle,
      hits: e.scores.length,
      score: e.scores
        .sort((a, b) => b - a)
        .slice(0, cap)
        .reduce((x, y) => x + y, 0),
    }))
    .sort(
      (a, b) =>
        b.score - a.score ||
        fnv1aHex(`${myHandle}|${a.handle.toLowerCase()}`).localeCompare(fnv1aHex(`${myHandle}|${b.handle.toLowerCase()}`)),
    );
}

const HEALTH_OK = (source: SourceEndpointHealth["source"]): SourceEndpointHealth => ({
  source,
  status: "ok",
  itemsFetched: 0,
  pagesFetched: 1,
  truncated: false,
});

/**
 * Work taste of anyone on the Hub from their public repos CREATED in 2026, with
 * the same analytics + taste pipeline as a real Wrapped (so it is comparable to
 * mine). Null when they made nothing in 2026.
 */
export function workTasteFromRepos(profile: WrappedProfile, repos: ReadonlyArray<RepoArtifact>, asOfDate?: Date): TasteVector | null {
  const own = repos.filter((r) => !r.private && in2026(r.createdAt));
  if (own.length === 0) return null;
  const by = (k: RepoKind) => own.filter((r) => r.kind === k).map((r) => ({ ...r, activityType: "created_2026" as const }));
  const analytics = computeAnalyticsSummary({
    profile,
    createdModels: by("model"),
    createdDatasets: by("dataset"),
    createdSpaces: by("space"),
    maintainedRepos: [],
    likesGiven: [],
    papers: [],
    sourceHealth: [HEALTH_OK("overview"), HEALTH_OK("models"), HEALTH_OK("datasets"), HEALTH_OK("spaces")],
    asOfDate,
  });
  const taste = computeTasteVector(analytics);
  return Object.keys(taste.dims).length ? taste : null;
}
