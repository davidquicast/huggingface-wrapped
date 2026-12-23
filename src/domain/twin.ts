import { cosineSimilarity, fnv1aHex, SIGNATURE_PREFIXES, type TasteGroup, type TasteVector } from "./taste";
import type { RepoArtifact } from "./types";

/**
 * Hub Twin (twin@5): the real, public Hugging Face user whose 2026 looks most
 * like yours, named and linked to their profile. Pure: no I/O, no clock.
 *
 * Evidence, measured the same way for every candidate (all fetched live from
 * the public Hub by src/application/hub-twin.ts):
 *  1. Taste in what you LIKE: public repos you both liked in 2026, weighted by
 *     how niche they are (two people liking a 40-like repo says much more than
 *     both liking a 10k-like one). Repos made by either of you or your orgs
 *     do not count.
 *  2. Taste in what you MAKE: cosine over the tasks, libraries, niche tags,
 *     languages, Space SDKs, modality and repo kinds of your 2026 repos.
 *
 * Nobody is shown without real evidence (see `scoreCandidate().eligible`).
 * Never shown as a twin: you, organizations, people you follow who follow you
 * back (you already know each other), and bulk accounts (mass uploaders / mass
 * likers). Sharing an org does not rule anybody out: Hub orgs are also courses,
 * hackathons and events with thousands of members. A one-way follow does not
 * either: an account with thousands of followers does not know them all.
 *
 * In pairs: a person is one other person's twin. Whoever already has me as
 * their twin is mine too when I arrive, and somebody who is already paired is
 * not offered to anybody else (only when there is nobody else to show). The
 * story says "you're their twin too" once both have opened their Wrapped.
 *
 * A twin is for keeps: once found it stays, even if somebody closer shows up
 * later or the two start following each other (`describeTwin` only reads its
 * facts again).
 */

export const TWIN_ALGO_VERSION = "twin@5";

/** Plain-English explanation for UI copy and docs. */
export const TWIN_EXPLAINER = {
  short:
    "Your Hub twin is a real person on Hugging Face whose 2026 looks most like yours: the niche repos you both liked and the kind of work you both shipped.",
  long: [
    "We look for people who liked the same less-known repos as you in 2026, people who published 2026 repos with your main and most unusual tags, and people on the community wall.",
    "Every candidate is measured the same way, from their public Hub activity: the repos they liked this year and the repos they made this year.",
    "Shared likes count more when the repo is niche. What you make is compared on tasks, libraries, niche tags, languages, Space SDKs and repo types.",
    "We never show a weak guess: without at least two niche repos in common, or clearly the same kind of work, there is no twin.",
    "Not shown as a twin: organizations, bulk accounts, and people you follow who follow you back. Sharing an org or a one-way follow is fine.",
    "Being twins is not always mutual: somebody else can be even closer to your twin. When you are each other's closest match, the story says so.",
    "Only public Hub data is used. Once found, your twin stays your twin.",
  ],
} as const;

/** Groups compared for "what you make". Hours are left out on purpose: for
 * people found on the Hub they come from repo timestamps only, too weak to
 * claim "you work at the same time". */
export const WORK_GROUPS: readonly TasteGroup[] = ["task", "lib", "tag", "lang", "sdk", "mod", "kind"];

export const TWIN_RULES = {
  /** Shared-like evidence that alone qualifies (≈ two niche repos). */
  minLikeEvidence: 1.5,
  /** Like overlap normalised by both like volumes (weighted cosine of the two
   * like sets) at which the like score saturates. Stops mass likers winning
   * on volume alone. */
  likeCosineSaturation: 0.25,
  /** Work similarity that qualifies together with a shared core/niche tag. */
  minWorkCosine: 0.5,
  /** Weights when both kinds of evidence exist. */
  workWeight: 0.6,
  likeWeight: 0.4,
  /** ≤ this is subtracted for very different output volumes. */
  volumeWeight: 0.2,
  /** Bulk accounts are skipped unless I am at that scale too (2026 repos, or lifetime). */
  bulkRepos: 400,
  bulkLifetimeRepos: 1500,
  /** Share of 2026 repos that are quantized re-uploads (GGUF, AWQ…) above which
   * an account is a re-uploader, not a peer (unless I am one too). */
  reuploadShare: 0.7,
  bulkLikes: 3000,
  /** Scores this close to the best are the same match for all we can measure (see `findTwin`). */
  tieMargin: 0.05,
  /** More 2026 likes per day of account life than this reads as automated. */
  maxLikesPerDay: 25,
  /** Accounts younger than this are never shown (no real year to compare). */
  minAccountAgeDays: 30,
} as const;

export type RepoMainKind = "model" | "dataset" | "space";
export type TwinSource = "wall" | "hub";

export interface TwinPerson {
  handle: string;
  displayName: string;
  avatarUrl: string | null;
  isPro: boolean;
  joinYear: number | null;
  /** Account creation (ISO), for the age / like-rate rules. */
  createdAt: string | null;
  /** Public repos ever (profile counters), for the bulk rule. */
  lifetimeRepos: number;
  followers: number | null;
  /** Lower-cased org handles. */
  orgs: string[];
}

export interface LikedRepo {
  repoId: string;
  kind: string;
}

/** Everything known about one candidate (same fields for wall and hub people). */
export interface TwinCandidate {
  source: TwinSource;
  person: TwinPerson;
  /** Work taste from their 2026 repos (null when they made none). */
  taste: TasteVector | null;
  /** Public repos they liked in 2026. */
  likes2026: LikedRepo[];
  /** Their own public repos created in 2026 (newest 100 per kind). */
  repos2026: RepoArtifact[];
  /** True when a kind hit the 100-repo page: the real 2026 count is higher. */
  repos2026Capped: boolean;
}

export interface TwinSelf {
  handle: string;
  /** Lower-cased. */
  orgs: string[];
  /** Lower-cased handles I follow. */
  following: string[];
  /** Lower-cased handles that follow me. Can be incomplete for accounts with many followers. */
  followers: string[];
  taste: TasteVector | null;
  likes2026: LikedRepo[];
  /** Every repo I ever liked (lower-cased ids): never recommended to me. */
  likedEver: string[];
  repos2026: number;
  /** Share of my 2026 repos that are quantized re-uploads. */
  reuploadShare: number;
}

export interface SharedTag {
  kind: "task" | "lib" | "tag";
  name: string;
}

export interface TwinRepoRef {
  repoId: string;
  kind: RepoMainKind;
  url: string;
}

/** Client payload. Everything in it is public on the twin's Hub profile. */
export interface TwinPayloadTwin {
  person: TwinPerson & { profileUrl: string };
  source: TwinSource;
  /** How the two are already connected, if at all. Both follows are true only for a twin found before they followed each other. */
  relation: { sharedOrg: string | null; youFollow: boolean; followsYou: boolean };
  /** Which evidence made the match. */
  basis: "both" | "likes" | "work";
  sharedLikes: { count: number; top: TwinRepoRef[] };
  sharedTags: SharedTag[];
  /** `reposCapped`: at least `repos` (the real count is higher). */
  year: { repos: number; reposCapped: boolean; mainKind: RepoMainKind | null; likes: number };
  /** Their most-liked 2026 repo that I have not liked yet. */
  startHere: (TwinRepoRef & { likes: number }) | null;
}

export interface TwinMatch {
  twin: TwinPayloadTwin;
  score: number;
  /** INTERNAL diagnostics (no handles). */
  ranking: Array<{ source: TwinSource; score: number; work: number; likeEvidence: number }>;
}

const REPO_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,95}\/[A-Za-z0-9][A-Za-z0-9._-]{0,95}$/;

export function repoUrl(repoId: string, kind: string): string {
  const prefix = kind === "dataset" ? "datasets/" : kind === "space" ? "spaces/" : "";
  return `https://huggingface.co/${prefix}${repoId}`;
}

export function mainKindOf(c: { models: number; datasets: number; spaces: number }): RepoMainKind | null {
  const order: Array<[RepoMainKind, number]> = [
    ["model", c.models],
    ["dataset", c.datasets],
    ["space", c.spaces],
  ];
  let best: [RepoMainKind, number] | null = null;
  for (const e of order) if (e[1] > 0 && (!best || e[1] > best[1])) best = e;
  return best ? best[0] : null;
}

/** Keeps only the dims of the given groups (cosine re-normalises). */
export function projectDims(dims: Readonly<Record<string, number>>, groups: readonly string[]): Record<string, number> {
  const allowed = new Set(groups);
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(dims)) {
    const g = k.slice(0, k.indexOf(":"));
    if (allowed.has(g)) out[k] = v;
  }
  return out;
}

/** True when the vector carries repo-derived signal (tasks, libraries, tags or repo kinds). */
export function hasWorkSignal(t: TasteVector | null): boolean {
  return !!t && Object.keys(t.dims).some((k) => /^(task|lib|tag|kind):/.test(k));
}

/**
 * Weight of one shared like by popularity: 1 for niche repos (≤ ~20 likes),
 * ≈ 0.73 at 100, 0.5 at 1k, 0.375 at 10k, never below 0.2. Unknown → 0.5.
 */
export function likeWeight(likes: number | null | undefined): number {
  if (typeof likes !== "number" || !Number.isFinite(likes) || likes < 0) return 0.5;
  return Math.max(0.2, Math.min(1, 1.5 / Math.log10(10 + likes)));
}

/** A quantized / converted re-upload of someone else's model (GGUF, AWQ, GPTQ, EXL2, MLX…). */
export function isReupload(r: Pick<RepoArtifact, "name" | "tags" | "kind">): boolean {
  if (r.kind !== "model") return false;
  if (r.tags.some((t) => t === "gguf" || t.startsWith("base_model:quantized:"))) return true;
  return /[-_.](gguf|awq|gptq|exl2|mlx|[0-9]bit|q[2-8](_[a-z0-9]+)*)$/i.test(r.name);
}

export function reuploadShareOf(repos: ReadonlyArray<Pick<RepoArtifact, "name" | "tags" | "kind">>): number {
  return repos.length ? repos.filter(isReupload).length / repos.length : 0;
}

const owner = (repoId: string) => (repoId.split("/")[0] ?? "").toLowerCase();

/** Shared 2026 likes that count as taste evidence (not made by either side or their orgs). */
export function sharedLikes(me: TwinSelf, c: TwinCandidate): LikedRepo[] {
  const blocked = new Set([me.handle.toLowerCase(), c.person.handle.toLowerCase(), ...me.orgs, ...c.person.orgs]);
  const theirs = new Set(c.likes2026.map((l) => l.repoId.toLowerCase()));
  const seen = new Set<string>();
  const out: LikedRepo[] = [];
  for (const l of me.likes2026) {
    const id = l.repoId.toLowerCase();
    if (!REPO_ID.test(l.repoId) || seen.has(id) || !theirs.has(id) || blocked.has(owner(id))) continue;
    seen.add(id);
    out.push(l);
  }
  return out;
}

/** Why a candidate is never shown (null = may be shown). */
export function excludedReason(me: TwinSelf, c: TwinCandidate, now: number = Date.now()): string | null {
  const h = c.person.handle.toLowerCase();
  if (!h || h === me.handle.toLowerCase()) return "self";
  if (me.orgs.includes(h)) return "my_org";
  if (me.following.includes(h) && me.followers.includes(h)) return "mutual_follow";
  if (c.repos2026.length > TWIN_RULES.bulkRepos && me.repos2026 <= TWIN_RULES.bulkRepos) return "bulk_repos";
  if (c.person.lifetimeRepos > TWIN_RULES.bulkLifetimeRepos && me.repos2026 <= TWIN_RULES.bulkRepos) return "bulk_repos";
  if (reuploadShareOf(c.repos2026) > TWIN_RULES.reuploadShare && me.reuploadShare < TWIN_RULES.reuploadShare / 2) return "reuploader";
  if (c.likes2026.length > TWIN_RULES.bulkLikes && me.likes2026.length <= TWIN_RULES.bulkLikes) return "bulk_likes";
  const created = c.person.createdAt ? Date.parse(c.person.createdAt) : NaN;
  if (Number.isFinite(created)) {
    const ageDays = (now - created) / 86_400_000;
    if (ageDays < TWIN_RULES.minAccountAgeDays) return "new_account";
    const activeDays = Math.max(1, (now - Math.max(created, YEAR_START)) / 86_400_000);
    if (c.likes2026.length / activeDays > TWIN_RULES.maxLikesPerDay) return "like_rate";
  }
  // A twin of someone who builds must build too: a pure liker is not "like you".
  if (hasWorkSignal(me.taste) && !hasWorkSignal(c.taste)) return "not_a_builder";
  return null;
}

const YEAR_START = Date.parse("2026-01-01T00:00:00Z");

export interface CandidateScore {
  work: number;
  likeEvidence: number;
  /** Σ shared weights / √(|my likes| · |their likes|). */
  likeCosine: number;
  shared: LikedRepo[];
  sharedTagKeys: string[];
  score: number;
  eligible: boolean;
}

function signatureKeys(t: TasteVector | null): Set<string> {
  return new Set(Object.keys(t?.dims ?? {}).filter((k) => SIGNATURE_PREFIXES.some((p) => k.startsWith(p))));
}

/** Volume penalty in [0, w): w · tanh(|ln((1+a)/(1+b))| / ln 8). */
export function volumePenalty(a: number, b: number, w: number = TWIN_RULES.volumeWeight): number {
  const d = Math.abs(Math.log((1 + Math.max(0, a)) / (1 + Math.max(0, b))));
  return w * Math.tanh(d / Math.log(8));
}

export function scoreCandidate(me: TwinSelf, c: TwinCandidate, likeCounts: ReadonlyMap<string, number>): CandidateScore {
  const shared = sharedLikes(me, c);
  const likeEvidence = shared.reduce((s, l) => s + likeWeight(likeCounts.get(l.repoId.toLowerCase())), 0);

  const bothWork = hasWorkSignal(me.taste) && hasWorkSignal(c.taste);
  const work = bothWork ? cosineSimilarity(projectDims(me.taste!.dims, WORK_GROUPS), projectDims(c.taste!.dims, WORK_GROUPS)) : 0;

  const mine = signatureKeys(me.taste);
  const theirs = signatureKeys(c.taste);
  const sharedTagKeys = [...mine].filter((k) => theirs.has(k));
  // Asked from both sides, so that who is looking does not change the answer.
  const signs = (t: TasteVector | null, other: Set<string>) => [t?.core, t?.distinct].some((k) => !!k && other.has(k));
  const sharesSignature = signs(me.taste, theirs) || signs(c.taste, mine);

  const denom = Math.sqrt(Math.max(1, me.likes2026.length) * Math.max(1, c.likes2026.length));
  const likeCosine = likeEvidence / denom;
  const likePart = Math.min(1, likeCosine / TWIN_RULES.likeCosineSaturation);
  let score = bothWork ? TWIN_RULES.workWeight * work + TWIN_RULES.likeWeight * likePart : likePart;
  // Peers at a similar scale: output volume for builders, like volume for likers.
  score -= bothWork ? volumePenalty(me.repos2026, c.repos2026.length) : volumePenalty(me.likes2026.length, c.likes2026.length);

  const eligible =
    likeEvidence >= TWIN_RULES.minLikeEvidence || (bothWork && work >= TWIN_RULES.minWorkCosine && sharesSignature);
  return { work, likeEvidence, likeCosine, shared, sharedTagKeys, score, eligible };
}

function toTag(key: string): SharedTag | null {
  const i = key.indexOf(":");
  const kind = key.slice(0, i);
  if (kind !== "task" && kind !== "lib" && kind !== "tag") return null;
  return { kind, name: key.slice(i + 1) };
}

function asKind(k: string): RepoMainKind | null {
  return k === "model" || k === "dataset" || k === "space" ? k : null;
}

export function profileUrl(handle: string): string {
  return `https://huggingface.co/${encodeURIComponent(handle)}`;
}

/**
 * Best eligible candidate, or null. Ties are broken by a pair hash (never by
 * handle order). `likeCounts`: public like counts (lower-cased repo id → likes)
 * known for shared repos; unknown ones weigh 0.5. `twinOf`: lower-cased handles
 * whose twin I already am: they come first. `taken`: people paired with
 * somebody else: they come last. Within each group the best score wins.
 */
export function findTwin(
  me: TwinSelf,
  candidates: ReadonlyArray<TwinCandidate>,
  likeCounts: ReadonlyMap<string, number> = new Map(),
  now: number = Date.now(),
  twinOf: ReadonlySet<string> = new Set(),
  taken: ReadonlySet<string> = new Set(),
): TwinMatch | null {
  const byHandle = new Map<string, TwinCandidate>();
  for (const c of candidates) {
    const h = c.person.handle.toLowerCase();
    const prev = byHandle.get(h);
    if (!prev || (prev.source === "hub" && c.source === "wall")) byHandle.set(h, c);
  }

  const ranked: Array<{ c: TwinCandidate; s: CandidateScore; tie: string }> = [];
  for (const c of byHandle.values()) {
    if (excludedReason(me, c, now)) continue;
    const s = scoreCandidate(me, c, likeCounts);
    if (!s.eligible) continue;
    ranked.push({ c, s, tie: fnv1aHex(`${me.handle.toLowerCase()}|${c.person.handle.toLowerCase()}`) });
  }
  ranked.sort((x, y) => (Math.abs(x.s.score - y.s.score) > 1e-9 ? y.s.score - x.s.score : x.tie.localeCompare(y.tie)));
  if (!ranked.length) return null;
  // Twins come in pairs. First whoever already has me as their twin, then people
  // without a twin, and somebody else's twin only when there is nobody else.
  const key = (x: (typeof ranked)[number]) => x.c.person.handle.toLowerCase();
  const turn = (x: (typeof ranked)[number]) => (twinOf.has(key(x)) ? 0 : taken.has(key(x)) ? 2 : 1);
  const first = Math.min(...ranked.map(turn));
  const field = ranked.filter((x) => turn(x) === first);
  // The best score wins, wherever the person was found; a tie goes to the most shared likes.
  const best = field
    .filter((x) => field[0]!.s.score - x.s.score <= TWIN_RULES.tieMargin)
    .sort((x, y) => y.s.likeEvidence - x.s.likeEvidence)[0]!;
  return {
    score: best.s.score,
    ranking: ranked.slice(0, 5).map((x) => ({
      source: x.c.source,
      score: Math.round(x.s.score * 1000) / 1000,
      work: Math.round(x.s.work * 1000) / 1000,
      likeEvidence: Math.round(x.s.likeEvidence * 100) / 100,
    })),
    twin: describeTwin(me, best.c, likeCounts, best.s),
  };
}

/** What the story shows about a twin. */
export function describeTwin(
  me: TwinSelf,
  c: TwinCandidate,
  likeCounts: ReadonlyMap<string, number>,
  s: CandidateScore = scoreCandidate(me, c, likeCounts),
): TwinPayloadTwin {

  // Evidence shown: shared likes, most niche first.
  const topLikes = s.shared
    .map((l) => ({ l, w: likeWeight(likeCounts.get(l.repoId.toLowerCase())) }))
    .sort((a, b) => b.w - a.w || a.l.repoId.localeCompare(b.l.repoId))
    .flatMap(({ l }) => {
      const kind = asKind(l.kind);
      return kind ? [{ repoId: l.repoId, kind, url: repoUrl(l.repoId, kind) }] : [];
    })
    .slice(0, 3);

  // Shared tags: my core, my distinct, then the strongest other shared ones.
  const order = [me.taste?.core, me.taste?.distinct].filter((k): k is string => !!k && s.sharedTagKeys.includes(k));
  const rest = s.sharedTagKeys
    .filter((k) => !order.includes(k))
    .sort((a, b) => (me.taste?.dims[b] ?? 0) - (me.taste?.dims[a] ?? 0) || a.localeCompare(b));
  // One chip per name (a task and a tag can share it, e.g. object-detection).
  const names = new Set<string>();
  const sharedTags = [...order, ...rest]
    .map(toTag)
    .filter((x): x is SharedTag => !!x && !names.has(x.name) && !!names.add(x.name))
    .slice(0, 3);

  const counts = {
    models: c.repos2026.filter((r) => r.kind === "model").length,
    datasets: c.repos2026.filter((r) => r.kind === "dataset").length,
    spaces: c.repos2026.filter((r) => r.kind === "space").length,
  };
  const liked = new Set(me.likedEver.map((x) => x.toLowerCase()));
  const start = c.repos2026
    .filter((r) => !r.private && !liked.has(r.id.toLowerCase()) && !isReupload(r))
    .slice()
    .sort((a, b) => b.likes - a.likes || b.downloads - a.downloads || a.id.localeCompare(b.id))[0];

  const likesOk = s.likeEvidence >= TWIN_RULES.minLikeEvidence;
  const workOk = s.work >= TWIN_RULES.minWorkCosine;
  const basis: TwinPayloadTwin["basis"] = likesOk && workOk ? "both" : likesOk ? "likes" : "work";

  return {
      person: { ...c.person, profileUrl: profileUrl(c.person.handle) },
      source: c.source,
      relation: {
        sharedOrg: c.person.orgs.find((o) => me.orgs.includes(o)) ?? null,
        youFollow: me.following.includes(c.person.handle.toLowerCase()),
        followsYou: me.followers.includes(c.person.handle.toLowerCase()),
      },
      basis,
      sharedLikes: { count: s.shared.length, top: topLikes },
      sharedTags,
      year: { repos: c.repos2026.length, reposCapped: c.repos2026Capped, mainKind: mainKindOf(counts), likes: c.likes2026.length },
      startHere:
        start && start.likes > 0
          ? { repoId: start.id, kind: start.kind, url: repoUrl(start.id, start.kind), likes: start.likes }
          : null,
  };
}
