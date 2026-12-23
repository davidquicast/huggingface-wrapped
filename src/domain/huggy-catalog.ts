import type {
  AnalyticsSummary,
  PaletteKey,
  RepoArtifact,
  StoryChapterKind,
  WrappedProfile,
} from "./types";
import AVAILABLE from "./huggy-manifest.json";

export { formatLanguageLabel } from "./language-names";

/**
 * The Huggy cast: 35 personas + 15 story characters. Each one is tied
 * to a concrete signal in the account's public 2026 activity. Until a drawing
 * exists the official Hugging Face logo is shown in its place.
 */
export type HuggyRole = "persona" | "cast";

export interface HuggyAsset {
  id: string;
  /** Persona / character name. */
  name: string;
  /** What in your data unlocks it, in plain words. */
  unlock: string;
  role: HuggyRole;
  /** Colour world the reveal is painted with. */
  palette: PaletteKey;
}

const h = (id: string, name: string, unlock: string, palette: PaletteKey, role: HuggyRole = "persona"): HuggyAsset => ({
  id,
  name,
  unlock,
  palette,
  role,
});

export const HUGGIES = {
  // ── Personas: what you worked on ────────────────────────────────────────
  safetyGuardian: h("safety-guardian", "The Guardian", "Work on safety, privacy or alignment", "ultramarine"),
  agentConductor: h("agent-conductor", "The Conductor", "Work with agents, tools or MCP servers", "lilac"),
  harnessPilot: h("harness-pilot", "The Pilot", "Work with coding agents and their harnesses", "ink"),
  rlCoach: h("rl-coach", "The Coach", "Work with RL, rewards or environments", "tangerine"),
  roboticsTinkerer: h("robotics-tinkerer", "The Tinkerer", "Build for robots", "ultramarine"),
  worldBuilder: h("world-builder", "The Worldbuilder", "Make 3D assets, splats, games or world models", "mint"),
  videoDirector: h("video-director", "The Filmmaker", "Work with video generation", "bubblegum"),
  diffusionPainter: h("diffusion-painter", "The Painter", "Work with image generation", "bubblegum"),
  multimodalDirector: h("multimodal-director", "The Observer", "Work with vision: VLMs, detection, segmentation", "tangerine"),
  docArchivist: h("doc-archivist", "The Archivist", "Work with documents: OCR, PDFs, layouts", "lemon"),
  speechDj: h("speech-dj", "The DJ", "Work with speech, audio or music", "bubblegum"),
  codeWizard: h("code-wizard", "The Code Wizard", "Work with code: models, datasets or tools", "lilac"),
  reasoningThinker: h("reasoning-thinker", "The Thinker", "Work on reasoning or maths", "lilac"),
  ragLibrarian: h("rag-librarian", "The Librarian", "Work with embeddings, search or RAG", "mint"),
  edgeSqueezer: h("edge-squeezer", "The Squeezer", "Quantize models for small devices", "tangerine"),
  kernelSpeedster: h("kernel-speedster", "The Speedster", "Make models run faster (kernels, CUDA, serving)", "tangerine"),
  fineTuner: h("fine-tuner", "The Fine-Tuner", "Fine-tune on top of base models", "bubblegum"),
  benchmarkJudge: h("benchmark-judge", "The Judge", "Work with evaluations and benchmarks", "lilac"),
  bioScientist: h("bio-scientist", "The Scientist", "Work on biology, chemistry or health", "mint"),
  polyglot: h("polyglot", "The Polyglot", "Cover five or more languages", "mint"),
  // ── Personas: how you showed up ─────────────────────────────────────────
  paperScholar: h("paper-scholar", "The Scholar", "Author a paper on the Hub", "mint"),
  paperScout: h("paper-scout", "The Scout", "Upvote fifteen or more papers", "lemon"),
  columnist: h("columnist", "The Columnist", "Write articles or posts on the Hub", "lemon"),
  teamPlayer: h("team-player", "The Team Player", "Ship most of your work inside your organizations", "ultramarine"),
  collectionCurator: h("collection-curator", "The Collector", "Curate three or more collections", "lilac"),
  spaceShowrunner: h("space-showrunner", "The Showrunner", "Launch more Spaces than anything else", "bubblegum"),
  dataAlchemist: h("data-alchemist", "The Alchemist", "Publish more datasets than anything else", "lilac"),
  weightsSmith: h("weights-smith", "The Smith", "Release new models", "tangerine"),
  repoMechanic: h("repo-mechanic", "The Mechanic", "Keep older repos up to date", "mint"),
  heartThrower: h("heart-thrower", "The Champion", "Like ten or more projects", "bubblegum"),
  viralStar: h("viral-star", "The Star", "Collect 100+ likes on new work", "lemon"),
  openWeightsTitan: h("open-weights-titan", "The Titan", "Pass 10K monthly downloads", "tangerine"),
  newcomer: h("newcomer", "The Newcomer", "Join the Hub this year", "mint"),
  explorer: h("explorer", "The Explorer", "Explore the Hub your own way", "lemon"),
  teamBuilders: h("team-builders", "The Crew", "Unwrap an organization", "lemon"),
  // ── Story cast ──────────────────────────────────────────────────────────
  giftUnwrap: h("gift-unwrap", "Surprise", "Opening scene", "lemon", "cast"),
  nightOwl: h("night-owl", "The Night Owl", "Most activity late at night", "ink", "cast"),
  earlyBird: h("early-bird", "The Early Bird", "Most activity early in the day", "lemon", "cast"),
  middayBuilder: h("midday-builder", "The Daylighter", "Most activity around midday", "lemon", "cast"),
  twilightSculptor: h("twilight-sculptor", "The Twilight Sculptor", "Most activity in the evening", "lilac", "cast"),
  marathon: h("marathon", "The Marathoner", "Active six or more months", "tangerine", "cast"),
  crystalOracle: h("crystal-oracle", "The Oracle", "Your 2027 prediction", "ink", "cast"),
  partyPopper: h("party-popper", "Party", "The finale", "lemon", "cast"),
  quillWriter: h("quill-writer", "The Writer", "Huggy writing your story", "lemon", "cast"),
  quietNapper: h("quiet-napper", "The Dreamer", "A quiet year on the Hub", "lilac", "cast"),
  heartCatcher: h("heart-catcher", "The Catcher", "Likes received on your work", "bubblegum", "cast"),
  museumCurator: h("museum-curator", "The Curator", "Your hit of the year", "lemon", "cast"),
  followerMagnet: h("follower-magnet", "The Magnet", "Fifty or more followers", "bubblegum", "cast"),
  shareMessenger: h("share-messenger", "The Messenger", "Sending your card out", "lemon", "cast"),
  hubTwin: h("hub-twin", "The Twin", "Meet someone on the Hub with your taste", "lilac", "cast"),
} as const satisfies Record<string, HuggyAsset>;

export type HuggyKey = keyof typeof HUGGIES;

const AVAILABLE_SET = new Set<string>(AVAILABLE as string[]);

export const HUGGY_PLACEHOLDER = "/images/huggies/hf-logo.png";

/** Public path of the drawing for a Huggy, or the official logo until it is drawn. */
export function huggyFile(a: HuggyAsset): string {
  return AVAILABLE_SET.has(a.id) ? `/images/huggies/2026/${a.id}.webp` : HUGGY_PLACEHOLDER;
}

export function isDrawn(a: HuggyAsset): boolean {
  return AVAILABLE_SET.has(a.id);
}

const BY_ID = new Map<string, HuggyAsset>(Object.values(HUGGIES).map((a) => [a.id, a]));
export function huggyById(id: string): HuggyAsset {
  return BY_ID.get(id) ?? HUGGIES.explorer;
}

export const ALL_HUGGIES: HuggyAsset[] = Object.values(HUGGIES);
export const PERSONAS: HuggyAsset[] = ALL_HUGGIES.filter((x) => x.role === "persona");

// ── Signals ────────────────────────────────────────────────────────────────
// Whole words only (text is normalised by `themeText`): "rna" must not match
// "internal", "rag" must not match "storage", "logic" must not match "biological".
const RX = {
  safety: /\b(safety|security|cybersec\w*|refusals?|privacy|guardrails?|guard|alignment(?!-handbook)|red-?team\w*|jailbreak\w*|pii|toxicity|moderation)\b/,
  agents: /\b(agents?|agentic|mcp|tool-?use|tool-?calling|function-?calling|smolagents|autonomous|orchestrat\w*)\b/,
  harness: /\b(swe-?bench|swe-?gym|swe-?smith|terminal-?bench|openhands|harness(es)?|trajector\w*|agentic-?cod\w*|coding-?agents?|coding-?tools?|claude-?code|codex|aider)\b/,
  rl: /\b(grpo|ppo|reinforcement\w*|rlhf|rlvr|reward-?models?|rl|rl-?envs?|environments?|gym|verifiers|openenv)\b/,
  edge: /\b(gguf|mlx|onnx|quantiz\w*|awq|gptq|exl2|int4|int8|llama-?cpp|bitsandbytes)\b/,
  tuning: /\b(peft|q?lora|fine-?tun\w*|sft|dpo|orpo|adapters?|unsloth)\b/,
  painter: /\b(text-to-image|image-to-image|diffusers|stable-diffusion|flux\w*|sdxl)\b/,
  vision: /\b(image-classification|object-detection|image-segmentation|zero-shot-object\w*|mask-generation|vision|vlms?|image-to-text|image-text-to-text|video-classification|video-text-to-text|depth-estimation|keypoint\w*|multimodal)\b/,
  video: /\b(text-to-video|image-to-video|video-generation|video-diffusion|video-to-video|wan2\w*|ltx-?video|hunyuan-?video|cogvideo\w*|mochi)\b/,
  doc: /\b(ocr|documents?|pdfs?|layouts?|docling|table-extraction|handwrit\w*|invoices?|receipts?|scanned)\b/,
  speech: /\b(audio|speech|tts|text-to-speech|automatic-speech\w*|asr|music|whisper|voices?)\b/,
  bench: /\b(bench|\w*benchmarks?|leaderboards?|evals?|evaluation|lighteval|arena)\b/,
  reasoning: /\b(reasoning|maths?|gsm8k|chain-of-thought|cot|thinking|r1|logic|proofs?)\b/,
  robotics: /\b(robots?|lerobot|robotics|manipulation|embodied)\b/,
  code: /\b((?<!claude-|vs-|custom-)code|coder|coding(?!-(agents?|tools?))|programming|sql|software-engineering)\b/,
  rag: /\b(embeddings?|retrieval|rag|sentence-similarity|feature-extraction|rerank\w*|sentence-transformers|search)\b/,
  bio: /\b(bio|biology|biomedical|proteins?|dna|rna|genom\w*|medical|clinical|chemistry|chemical|molecul\w*|health\w*)\b/,
  world3d: /\b(3d|gaussian-?splat\w*|splats?|mesh(es)?|nerf|point-?clouds?|world-?models?|games?|unity|minecraft)\b/,
  speed: /\b(kernels?|cuda|triton|flash-?attn\w*|flash-?attention|vllm|tensorrt|sglang|throughput|latency|speculative|speculator)\b/,
};
export type Signal = keyof typeof RX;

/** Tags that say nothing about the theme: ids of other repos, regions, licences, loader flags. */
const SILENT_TAG = /^(region|license|arxiv|doi|dataset|format|size_categories|library|modality|language|deploy|eval_results|model-index):|^(custom_code|endpoints_compatible|autotrain_compatible|text-generation-inference|text-embeddings-inference)$/;

/** "base_model:finetune:org/name" keeps only "finetune": the base's name is not the person's theme. */
const readTag = (t: string) => (t.startsWith("base_model:") ? (/^base_model:(finetune|adapter|quantized|merge):/.exec(t)?.[1] ?? "") : SILENT_TAG.test(t) ? "" : t);

/** Lower case, with "_", "." and "/" read as word breaks. */
const themeText = (xs: Array<string | undefined>) => xs.filter(Boolean).join(" ").toLowerCase().replace(/[_./]+/g, "-");

const repoText = (r: RepoArtifact) => themeText([r.name, r.pipelineTag, r.libraryName, ...r.tags.map((t) => readTag(t.toLowerCase()))]);

/** For every theme, how many of these repos are about it (each repo counts once per theme). */
export function countSignalRepos(repos: RepoArtifact[]): Partial<Record<Signal, number>> {
  const out: Partial<Record<Signal, number>> = {};
  const texts = repos.map(repoText);
  for (const key of Object.keys(RX) as Signal[]) {
    const n = texts.filter((t) => RX[key].test(t)).length;
    if (n > 0) out[key] = n;
  }
  return out;
}

function activeRepos(a: AnalyticsSummary): RepoArtifact[] {
  return [
    ...a.highlights.topModels,
    ...a.highlights.topDatasets,
    ...a.highlights.topSpaces,
    ...a.highlights.maintainedRepos,
  ];
}

/** How strongly a theme shows up: matching repos, ecosystem tags, or the bio. */
export function signalScore(profile: WrappedProfile, a: AnalyticsSummary, key: Signal): number {
  const rx = RX[key];
  const repos = activeRepos(a);
  const hits = repos.filter((r) =>
    rx.test(repoText(r)),
  ).length;
  const eco = [
    ...a.ecosystem.topTasks.map((t) => t.tag),
    ...a.ecosystem.topLibraries.map((t) => t.name),
    ...a.ecosystem.distinctiveTags.map((t) => t.tag),
  ].filter((t) => rx.test(themeText([t]))).length;
  const bio = rx.test(themeText([profile.bio])) ? 3 : 0;
  const share = repos.length ? hits / repos.length : 0;
  return bio + hits + eco * 0.5 + share * 4;
}

const strong = (score: number) => score >= 3;

/**
 * Repos behind a theme when they are enough to call it what the person worked
 * on: half of a tiny year (3 repos or fewer), otherwise 2+ repos and a fifth of
 * the year. 0 when the evidence is thinner; a bio alone is not 2026 work.
 * Without a full count (`signalRepos`), the theme score decides.
 */
export function themeStrength(profile: WrappedProfile, a: AnalyticsSummary, key: Signal): number {
  const counts = a.ecosystem.signalRepos;
  if (!counts) {
    const score = signalScore(profile, a, key);
    return strong(score) ? score : 0;
  }
  const n = counts[key] ?? 0;
  const total = a.created2026.total.value + a.maintained2026.total.value;
  const need = total <= 3 ? Math.ceil(total / 2) : Math.max(2, Math.ceil(total * 0.2));
  // The persona slide shows proof from the standout repos: there must be some.
  return n >= need && n > 0 && signalScore({ ...profile, bio: "" }, a, key) > 0 ? n : 0;
}

/** Bio and tags only break ties; the count of repos decides. */
function strongestTheme(profile: WrappedProfile, a: AnalyticsSummary): HuggyKey | null {
  let best: { key: HuggyKey; n: number } | null = null;
  for (const [sig, key] of PERSONA_ORDER) {
    const n = themeStrength(profile, a, sig);
    if (n > 0 && (!best || n > best.n)) best = { key, n };
  }
  return best?.key ?? null;
}

const PERSONA_ORDER: Array<[Signal, HuggyKey]> = [
  ["safety", "safetyGuardian"],
  ["harness", "harnessPilot"],
  ["agents", "agentConductor"],
  ["robotics", "roboticsTinkerer"],
  ["rl", "rlCoach"],
  ["bio", "bioScientist"],
  ["world3d", "worldBuilder"],
  ["video", "videoDirector"],
  ["doc", "docArchivist"],
  ["code", "codeWizard"],
  ["speed", "kernelSpeedster"],
  ["edge", "edgeSqueezer"],
  ["painter", "diffusionPainter"],
  ["speech", "speechDj"],
  ["rag", "ragLibrarian"],
  ["reasoning", "reasoningThinker"],
  ["bench", "benchmarkJudge"],
  ["tuning", "fineTuner"],
  ["vision", "multimodalDirector"],
];

/** Social side of the year (optional data). */
function social(a: AnalyticsSummary) {
  const s = a.social2026;
  const orgRepos = s?.orgContributions.reduce((n, o) => n + o.repos, 0) ?? 0;
  // Own counts never include org repos: nothing to subtract.
  const ownRepos = a.created2026.total.value + a.maintained2026.total.value;
  return {
    articles: s?.articles.length ?? 0,
    posts: s?.postsWritten ?? 0,
    paperUpvotes: s?.upvotesGiven.paper ?? 0,
    orgRepos,
    ownRepos,
  };
}

/**
 * The personal nickname for this year ("your vibe"), shown next to the official
 * persona name. Null when it just repeats the persona name, and when it is another persona's name (a report
 * cached before the persona rules changed), so the two never contradict.
 */
export function personaVibe(archetypeTitle: string | undefined | null, persona: HuggyAsset): string | null {
  const norm = (x: string) => x.toLowerCase().replace(/^the\s+/, "").replace(/[^a-z0-9]+/g, "");
  const vibe = archetypeTitle?.trim();
  if (!vibe || [persona, ...PERSONAS].some((p) => norm(p.name) === norm(vibe))) return null;
  return vibe;
}

/**
 * Deterministic persona Huggy. Its official name (the one on the home page's
 * cast shelf) is the persona title everywhere; the AI only adds a nickname.
 */
export function selectPersonaHuggy(profile: WrappedProfile, a: AnalyticsSummary): HuggyAsset {
  const m = a.created2026.models.value;
  const d = a.created2026.datasets.value;
  const s = a.created2026.spaces.value;
  const likes = a.engagement.likesGiven2026.value ?? 0;
  const received = a.engagement.likesOn2026Repos.value;
  const downloads = a.engagement.downloads30dOn2026Repos.value + a.engagement.downloads30dOnActiveLegacyRepos.value;

  // Strongest theme wins, ties broken by the order above.
  const theme = strongestTheme(profile, a);
  if (theme) return HUGGIES[theme];

  if (profile.subjectType === "organization") {
    if (a.papers2026.value > 0) return HUGGIES.paperScholar;
    return HUGGIES.teamBuilders;
  }
  if (a.papers2026.value > 0) return HUGGIES.paperScholar;
  const so = social(a);
  const made = m + d + s;
  const wrote = so.articles + so.posts;
  if ((wrote >= 2 && wrote * 4 >= made) || (so.articles >= 1 && made <= 2)) return HUGGIES.columnist;
  if (so.orgRepos > 0 && so.orgRepos >= so.ownRepos) return HUGGIES.teamPlayer;
  if (so.paperUpvotes >= 15 && made === 0) return HUGGIES.paperScout;
  // Five languages, and not all from one multilingual repo.
  if (a.ecosystem.languages.length >= 5 && a.ecosystem.languages.filter((l) => l.count >= 2).length >= 3) return HUGGIES.polyglot;
  if (received >= 100) return HUGGIES.viralStar;
  if (downloads >= 10_000) return HUGGIES.openWeightsTitan;
  const collections = a.collections2026?.value ?? 0;
  if (collections >= 3 && collections >= m + d + s) return HUGGIES.collectionCurator;
  if (m > 0 && m >= d && m >= s && a.ecosystem.baseModels.length > 0) return HUGGIES.fineTuner;
  if (s > 0 && s >= m && s >= d) return HUGGIES.spaceShowrunner;
  if (d > 0 && d > m) return HUGGIES.dataAlchemist;
  if (m > 0) return HUGGIES.weightsSmith;
  if (a.maintained2026.total.value > 0) return HUGGIES.repoMechanic;
  if (profile.createdAt?.startsWith(String(a.year))) return HUGGIES.newcomer;
  if (likes >= 10) return HUGGIES.heartThrower;
  return HUGGIES.explorer;
}

/** Picks the character for each chapter. Never repeats the persona earlier in the story. */
export function selectChapterHuggy(
  kind: StoryChapterKind,
  profile: WrappedProfile,
  a: AnalyticsSummary,
): HuggyAsset {
  const persona = selectPersonaHuggy(profile, a);
  const not = (x: HuggyAsset, alt: HuggyAsset) => (x.id === persona.id && kind !== "persona" ? alt : x);
  const m = a.created2026.models.value;
  const d = a.created2026.datasets.value;
  const s = a.created2026.spaces.value;
  switch (kind) {
    case "intro":
      return HUGGIES.giftUnwrap;
    case "creations":
      if (m + d + s === 0)
        return a.maintained2026.total.value > 0 ? not(HUGGIES.repoMechanic, HUGGIES.museumCurator) : HUGGIES.quietNapper;
      if (s >= m && s >= d) return not(HUGGIES.spaceShowrunner, HUGGIES.museumCurator);
      if (d > m) return not(HUGGIES.dataAlchemist, HUGGIES.museumCurator);
      return not(HUGGIES.weightsSmith, HUGGIES.museumCurator);
    case "spotlight": {
      const received = a.engagement.likesOn2026Repos.value;
      const downloads = a.engagement.downloads30dOn2026Repos.value;
      if (received >= 100) return not(HUGGIES.viralStar, HUGGIES.museumCurator);
      if (downloads >= 10_000) return not(HUGGIES.openWeightsTitan, HUGGIES.museumCurator);
      if (received >= 5) return HUGGIES.heartCatcher;
      return HUGGIES.museumCurator;
    }
    case "stack": {
      if (a.ecosystem.languages.length >= 4) return not(HUGGIES.polyglot, HUGGIES.reasoningThinker);
      for (const [sig, key] of PERSONA_ORDER) {
        if (signalScore(profile, a, sig) >= 1.5 && HUGGIES[key].id !== persona.id) return HUGGIES[key];
      }
      return not(HUGGIES.reasoningThinker, HUGGIES.explorer);
    }
    case "rhythm": {
      switch (a.temporal.chronotype?.id) {
        case "nocturnal_alchemist":
          return HUGGIES.nightOwl;
        case "dawn_compiler":
          return HUGGIES.earlyBird;
        case "meridian_architect":
          return HUGGIES.middayBuilder;
        case "twilight_sculptor":
          return HUGGIES.twilightSculptor;
      }
      return a.temporal.activeMonthsCount >= 6 ? HUGGIES.marathon : HUGGIES.middayBuilder;
    }
    case "community": {
      const followers = profile.followers ?? 0;
      const given = a.engagement.likesGiven2026.value ?? 0;
      if (profile.subjectType === "user") {
        const so = social(a);
        if (so.articles > 0 || so.posts >= 3) return not(HUGGIES.columnist, HUGGIES.quillWriter);
        if (given < 10 && followers >= 50) return not(HUGGIES.followerMagnet, HUGGIES.heartCatcher);
        return not(HUGGIES.heartThrower, HUGGIES.heartCatcher);
      }
      return followers >= 100 ? HUGGIES.followerMagnet : HUGGIES.heartCatcher;
    }
    case "papers":
      return not(HUGGIES.paperScholar, HUGGIES.paperScout);
    case "discovery":
      return not(HUGGIES.explorer, HUGGIES.reasoningThinker);
    case "persona":
      return persona;
    case "finale":
      return HUGGIES.partyPopper;
    case "voice": {
      const so = social(a);
      // The community chapter already uses the Columnist for writers who also liked things.
      const communityTookColumnist =
        profile.subjectType === "user" && (a.engagement.likesGiven2026.value ?? 0) > 0 && (so.articles > 0 || so.posts >= 3);
      if (!communityTookColumnist && (so.articles > 0 || so.posts > 0)) return not(HUGGIES.columnist, HUGGIES.quillWriter);
      if (so.paperUpvotes >= 3) return not(HUGGIES.paperScout, HUGGIES.quillWriter);
      if ((a.collections2026?.value ?? a.social2026?.collectionsTouched ?? 0) > 0) return not(HUGGIES.collectionCurator, HUGGIES.quillWriter);
      return HUGGIES.quillWriter;
    }
    case "crew":
      return not(HUGGIES.teamPlayer, HUGGIES.teamBuilders);
    case "twin":
      return HUGGIES.hubTwin;
    case "ahead":
      return HUGGIES.crystalOracle;
  }
}

/** Which Huggies this account unlocked (for the collection shelf). */
export function unlockedHuggies(profile: WrappedProfile, a: AnalyticsSummary): Set<string> {
  const out = new Set<string>();
  const kinds: StoryChapterKind[] = ["intro", "creations", "spotlight", "stack", "rhythm", "community", "discovery", "persona", "finale"];
  for (const k of kinds) out.add(selectChapterHuggy(k, profile, a).id);
  for (const [sig, key] of PERSONA_ORDER) if (themeStrength(profile, a, sig) > 0) out.add(HUGGIES[key].id);
  if (a.temporal.activeMonthsCount >= 6) out.add(HUGGIES.marathon.id);
  const so = social(a);
  if (so.articles > 0 || so.posts >= 3) out.add(HUGGIES.columnist.id);
  if (so.paperUpvotes >= 15) out.add(HUGGIES.paperScout.id);
  if (so.orgRepos > 0) out.add(HUGGIES.teamPlayer.id);
  if ((profile.followers ?? 0) >= 50) out.add(HUGGIES.followerMagnet.id);
  if ((a.collections2026?.value ?? 0) >= 3) out.add(HUGGIES.collectionCurator.id);
  out.add(HUGGIES.crystalOracle.id);
  out.add(HUGGIES.quillWriter.id);
  out.add(HUGGIES.shareMessenger.id);
  out.add(HUGGIES.hubTwin.id);
  return out;
}

/**
 * Account-specific colour world: each account gets its own rotation of palettes
 * so two people never see the same sequence, and adjacent slides never repeat.
 */
const ROTATION: PaletteKey[] = ["lemon", "ultramarine", "bubblegum", "mint", "tangerine", "lilac", "ink"];

export function handleSeed(handle: string): number {
  let hash = 2166136261;
  for (const ch of handle.trim().toLowerCase()) {
    hash ^= ch.charCodeAt(0);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return hash;
}

export function paletteSequence(handle: string, count: number): PaletteKey[] {
  const seed = handleSeed(handle);
  const step = [1, 2, 3, 4, 5, 6][seed % 6]!;
  const start = seed % ROTATION.length;
  return Array.from({ length: count }, (_, i) => ROTATION[(start + i * step) % ROTATION.length]!);
}
