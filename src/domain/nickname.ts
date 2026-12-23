import { handleSeed } from "./huggy-catalog";
import type { AnalyticsSummary, WrappedProfile } from "./types";

export const NICKNAME_MAX = 28;

/** What each persona does, as a nickname. Up to 15 characters. */
export const TRADES: Record<string, [string, string]> = {
  "safety-guardian": ["Jailbreak Foe", "Refusal Tuner"],
  "agent-conductor": ["Agent Wrangler", "Tool Juggler"],
  "harness-pilot": ["Harness Rider", "Diff Reader"],
  "rl-coach": ["Reward Tuner", "Policy Trainer"],
  "robotics-tinkerer": ["Robot Tamer", "Servo Charmer"],
  "world-builder": ["World Sketcher", "Voxel Stacker"],
  "video-director": ["Frame Chaser", "Scene Stitcher"],
  "diffusion-painter": ["Noise Sculptor", "Pixel Dreamer"],
  "multimodal-director": ["Detail Spotter", "Pixel Reader"],
  "doc-archivist": ["Page Decoder", "Scan Reader"],
  "speech-dj": ["Voice Mixer", "Sound Shaper"],
  "code-wizard": ["Syntax Charmer", "Bug Enchanter"],
  "reasoning-thinker": ["Proof Chaser", "Puzzle Solver"],
  "rag-librarian": ["Vector Keeper", "Needle Finder"],
  "edge-squeezer": ["Bit Trimmer", "Weight Shrinker"],
  "kernel-speedster": ["Token Racer", "Latency Hunter"],
  "fine-tuner": ["Weight Tailor", "Adapter Artisan"],
  "benchmark-judge": ["Score Keeper", "Leakage Hunter"],
  "bio-scientist": ["Protein Reader", "Cell Listener"],
  polyglot: ["Tongue Twister", "Phrase Keeper"],
  "paper-scholar": ["Idea Publisher", "Abstract Author"],
  "paper-scout": ["Abstract Hunter", "Idea Spotter"],
  columnist: ["Story Filer", "Release Teller"],
  "team-player": ["Org Backbone", "Merge Partner"],
  "collection-curator": ["Shelf Keeper", "Gem Sorter"],
  "space-showrunner": ["Demo Host", "Stage Builder"],
  "data-alchemist": ["Row Refiner", "Dataset Brewer"],
  "weights-smith": ["Weight Forger", "Tensor Shaper"],
  "repo-mechanic": ["Repo Healer", "Version Keeper"],
  "heart-thrower": ["Like Sender", "Builder Cheerer"],
  "viral-star": ["Trend Starter", "Crowd Magnet"],
  "open-weights-titan": ["Weight Sharer", "Download Giant"],
  newcomer: ["First Committer", "Fresh Pusher"],
  explorer: ["Hub Wanderer", "Rabbit Holer"],
  "team-builders": ["Shipping Squad", "Repo Factory"],
};

const HOURS = { dawn_compiler: "Sunrise", meridian_architect: "Daylight", twilight_sculptor: "Golden Hour", nocturnal_alchemist: "Midnight" } as const;

/**
 * The line under the persona's name when no model writes one: when or how this
 * account worked, plus what it did. Both halves come from its own year.
 */
export function buildNickname(profile: WrappedProfile, a: AnalyticsSummary, personaId: string): string {
  const seed = handleSeed(profile.handle);
  const events = a.temporal.weekdayEvents + a.temporal.weekendEvents;
  const hours = a.temporal.chronotype && HOURS[a.temporal.chronotype.id];
  const ways = [
    hours,
    a.temporal.activeMonthsCount === 12 && "Year-Round",
    events >= 20 && (a.temporal.weekendSharePct ?? 0) >= 35 && "Weekend",
    personaId !== "polyglot" && (a.ecosystem.languagesTotal ?? a.ecosystem.languages.length) >= 5 && "Multilingual",
  ].filter((x): x is string => Boolean(x));
  const way = ways.length ? ways[seed % ways.length]! : "Open-Source";
  const trades = TRADES[personaId] ?? TRADES.explorer!;
  const trade = trades[(seed >>> 3) % 2]!;
  const full = `The ${way} ${trade}`;
  return full.length <= NICKNAME_MAX ? full : `${way} ${trade}`;
}
