import type { AnalyticsSummary } from "./types";

/**
 * Hub taste vector ("Hub Twin" input).
 *
 * A deterministic, sparse, L2-normalised vector built only from the public
 * analytics of one Wrapped. Every dimension is namespaced (`task:`, `lib:`,
 * `lang:` …). Inside each group the counts become a distribution (sum = 1), the
 * group is scaled by a fixed weight, and the whole vector is L2-normalised, so a
 * very prolific account and a quiet one with the same mix get the same vector.
 *
 * Likes are not part of it: the Hub Twin compares the liked repos themselves.
 */

export const TASTE_VERSION = "taste@2" as const;

export type TasteGroup =
  | "task"
  | "lib"
  | "tag"
  | "lang"
  | "sdk"
  | "mod"
  | "kind"
  | "like"
  | "hour"
  | "chrono"
  | "act";

/** Relative weight of each feature group before the final L2 normalisation. */
export const TASTE_GROUP_WEIGHTS: Record<TasteGroup, number> = {
  task: 1.0,
  lib: 0.8,
  tag: 0.6,
  lang: 0.5,
  sdk: 0.4,
  mod: 0.5,
  kind: 0.6,
  like: 0.4,
  hour: 0.4,
  chrono: 0.3,
  act: 0.3,
};

export interface TasteVector {
  version: typeof TASTE_VERSION;
  /** Sparse dims, key -> weight. L2 norm = 1 (or empty). Weights rounded to 4 decimals. */
  dims: Record<string, number>;
  /** Most-used task or library ("you are a text-generation person"). */
  core: string | null;
  /** Your most unusual task / library / tag ("…who also does time-series"). */
  distinct: string | null;
}

/** Tags/libraries so common on the Hub that they never count as "distinct". */
export const COMMON_TASTE_KEYS: ReadonlySet<string> = new Set([
  "task:text-generation",
  "task:text-classification",
  "task:feature-extraction",
  "task:sentence-similarity",
  "task:image-classification",
  "task:text-to-image",
  "task:image-text-to-text",
  "lib:transformers",
  "lib:pytorch",
  "lib:safetensors",
  "lib:diffusers",
  "lib:sentence-transformers",
  "lib:gguf",
  "lib:peft",
  "lib:datasets",
  "tag:conversational",
  "tag:text-generation-inference",
  "tag:pytorch",
  "tag:safetensors",
  "tag:transformers",
  "tag:gguf",
  "tag:llama",
  "tag:mistral",
  "tag:qwen2",
  "tag:gradio",
  "tag:mlx",
  "tag:trl",
  "tag:sft",
  "tag:lora",
]);

/** Keys eligible for the core/distinct signature and for "shared tags". */
export const SIGNATURE_PREFIXES = ["task:", "lib:", "tag:"] as const;

const SAFE_TOKEN = /^[a-z0-9][a-z0-9._+-]{0,47}$/;

/**
 * Only short, generic tokens become dims. Anything that could carry a handle or
 * repo id (`/`, `:`, arXiv ids, base_model:…, dataset:…) is dropped.
 */
export function safeTasteToken(raw: string | undefined | null): string | null {
  if (!raw) return null;
  const t = raw.trim().toLowerCase();
  if (!SAFE_TOKEN.test(t)) return null;
  if (/^\d{4}\.\d{4,5}$/.test(t)) return null; // arXiv id
  return t;
}

/** FNV-1a 32-bit, hex. Deterministic and dependency-free (domain stays pure). */
export function fnv1aHex(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

export function hashAuthor(author: string): string {
  return fnv1aHex(`hfw26-author:${author.trim().toLowerCase()}`);
}

function modalitySlug(focus: string): string | null {
  const s = focus
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return s ? s.slice(0, 48) : null;
}

type Counts = Map<string, number>;

function addGroup(
  out: Record<string, number>,
  group: TasteGroup,
  counts: Counts,
): void {
  let total = 0;
  for (const v of counts.values()) if (v > 0) total += v;
  if (total <= 0) return;
  const w = TASTE_GROUP_WEIGHTS[group];
  for (const [k, v] of counts) {
    if (v <= 0) continue;
    out[`${group}:${k}`] = (out[`${group}:${k}`] ?? 0) + (v / total) * w;
  }
}

function countsFrom<T>(
  items: ReadonlyArray<T> | undefined,
  key: (x: T) => string | null,
  count: (x: T) => number,
): Counts {
  const m: Counts = new Map();
  for (const it of items ?? []) {
    const k = key(it);
    const c = count(it);
    if (!k || !(c > 0)) continue;
    m.set(k, (m.get(k) ?? 0) + c);
  }
  return m;
}

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

export function l2Normalize(dims: Record<string, number>): Record<string, number> {
  let sq = 0;
  for (const v of Object.values(dims)) sq += v * v;
  if (sq <= 0) return {};
  const n = Math.sqrt(sq);
  const out: Record<string, number> = {};
  for (const k of Object.keys(dims).sort()) {
    const v = Math.round((dims[k]! / n) * 10_000) / 10_000;
    if (v > 0) out[k] = v;
  }
  return out;
}

/** Raw (group-normalised, not yet L2-normalised) feature weights. */
export function rawTasteDims(a: AnalyticsSummary): Record<string, number> {
  const e = a.ecosystem;
  const out: Record<string, number> = {};

  addGroup(out, "task", countsFrom(e?.topTasks, (x) => safeTasteToken(x.tag), (x) => x.count));
  addGroup(out, "lib", countsFrom(e?.topLibraries, (x) => safeTasteToken(x.name), (x) => x.count));
  addGroup(out, "tag", countsFrom(e?.distinctiveTags, (x) => safeTasteToken(x.tag), (x) => x.count));
  addGroup(out, "lang", countsFrom(e?.languages, (x) => safeTasteToken(x.code), (x) => x.count));
  addGroup(out, "sdk", countsFrom(e?.spaceSdks, (x) => safeTasteToken(x.sdk), (x) => x.count));

  const mod = e?.modalityFocus ? modalitySlug(e.modalityFocus) : null;
  if (mod) addGroup(out, "mod", new Map([[mod, 1]]));

  const kind: Counts = new Map([
    ["model", num(a.created2026?.models?.value) + num(a.maintained2026?.models?.value)],
    ["dataset", num(a.created2026?.datasets?.value) + num(a.maintained2026?.datasets?.value)],
    ["space", num(a.created2026?.spaces?.value) + num(a.maintained2026?.spaces?.value)],
  ]);
  addGroup(out, "kind", kind);

  const lb = e?.likesGivenByType;
  if (lb) {
    addGroup(
      out,
      "like",
      new Map([
        ["model", num(lb.model)],
        ["dataset", num(lb.dataset)],
        ["space", num(lb.space)],
      ]),
    );
  }

  // 24h histogram folded into six 4-hour buckets (00-04, 04-08, …) so the
  // vector is robust to small time-zone or habit shifts.
  const hist = a.temporal?.hourHistogram ?? [];
  const hours: Counts = new Map();
  for (let h = 0; h < 24; h++) {
    const c = num(hist[h]);
    if (c <= 0) continue;
    const b = `h${String(Math.floor(h / 4) * 4).padStart(2, "0")}`;
    hours.set(b, (hours.get(b) ?? 0) + c);
  }
  addGroup(out, "hour", hours);

  const chrono = a.temporal?.chronotype?.id;
  if (chrono) addGroup(out, "chrono", new Map([[chrono, 1]]));

  // Community activity mix (posts, articles, upvotes, likes) (optional data).
  const so = a.social2026;
  if (so) {
    addGroup(
      out,
      "act",
      new Map([
        ["posts", num(so.postsWritten)],
        ["articles", num(so.articles?.length)],
        ["upvote-paper", num(so.upvotesGiven?.paper)],
        ["upvote-article", num(so.upvotesGiven?.article)],
        ["upvote-collection", num(so.upvotesGiven?.collection)],
        ["collections", num(so.collectionsTouched)],
        ["likes", num(a.engagement?.likesGiven2026?.value)],
      ]),
    );
  }

  return out;
}

function isSignatureKey(k: string): boolean {
  return SIGNATURE_PREFIXES.some((p) => k.startsWith(p));
}

/**
 * Core + distinct signature.
 * - core: highest-weight `task:`/`lib:` dim (ties → alphabetical).
 * - distinct: among `task:`/`lib:`/`tag:` dims other than core and not in
 *   COMMON_TASTE_KEYS, the rarest one in the population when `docFreq` is given
 *   (key -> number of records having it), else the highest-weight one.
 */
export function tasteSignature(
  dims: Record<string, number>,
  docFreq?: ReadonlyMap<string, number>,
): { core: string | null; distinct: string | null } {
  const keys = Object.keys(dims).sort();
  let core: string | null = null;
  for (const k of keys) {
    if (!(k.startsWith("task:") || k.startsWith("lib:"))) continue;
    if (core === null || dims[k]! > dims[core]!) core = k;
  }
  let distinct: string | null = null;
  let bestScore = -Infinity;
  for (const k of keys) {
    if (!isSignatureKey(k) || k === core || COMMON_TASTE_KEYS.has(k)) continue;
    const w = dims[k]!;
    // Rarer first; weight breaks ties. Without docFreq: weight only.
    const score = docFreq ? -(docFreq.get(k) ?? 0) * 1000 + w : w;
    if (score > bestScore) {
      bestScore = score;
      distinct = k;
    }
  }
  return { core, distinct };
}

export function computeTasteVector(a: AnalyticsSummary): TasteVector {
  const dims = l2Normalize(rawTasteDims(a));
  const { core, distinct } = tasteSignature(dims);
  return { version: TASTE_VERSION, dims, core, distinct };
}

export function cosineSimilarity(
  a: Readonly<Record<string, number>>,
  b: Readonly<Record<string, number>>,
): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (const [k, v] of Object.entries(a)) {
    na += v * v;
    const w = b[k];
    if (typeof w === "number") dot += v * w;
  }
  for (const v of Object.values(b)) nb += v * v;
  if (na <= 0 || nb <= 0) return 0;
  return Math.max(0, Math.min(1, dot / Math.sqrt(na * nb)));
}

/** Human label for a taste key: "task:text-to-speech" -> "text-to-speech". */
export function tasteKeyLabel(key: string): string {
  const i = key.indexOf(":");
  return i >= 0 ? key.slice(i + 1) : key;
}
