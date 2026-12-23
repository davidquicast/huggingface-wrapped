import { handleSeed, selectPersonaHuggy } from "./huggy-catalog";
import type { AnalyticsSummary, WrappedProfile } from "./types";

/**
 * The 2027 line: something that will happen to this person, in the kind of work
 * that earned their persona. A playful wish, never a forecast sold as fact, and
 * never the name of one of their models, datasets or Spaces.
 */
/** How somebody worked this year. Only the AI prompt uses it, for the tone. */
type Trait =
  | "night" | "morning" | "weekend" | "steady" | "bursts" | "prolific" | "careful" | "generous"
  | "caretaker" | "teammate" | "writer" | "curious" | "focused" | "questioner" | "maker" | "quiet";

/** What each trait means, in the words the AI prompt gets. */
export const TRAIT_WORDS: Record<Trait, string> = {
  night: "does much of their work late at night",
  morning: "does much of their work early in the day",
  weekend: "often works on weekends",
  steady: "shows up nearly every month",
  bursts: "works in intense bursts with quiet stretches between",
  prolific: "starts a lot of things",
  careful: "publishes little and chooses it with care",
  generous: "cheers for other people's work far more than they show their own",
  caretaker: "looks after older work instead of leaving it behind",
  teammate: "puts most of their effort into shared team work",
  writer: "explains things to others in writing",
  curious: "follows their curiosity in many directions",
  focused: "keeps going deeper into one subject",
  questioner: "tests things and asks the uncomfortable questions",
  maker: "learns by building",
  quiet: "had a quiet year in public",
};

/**
 * The one rule for the 2027 line, whoever writes it: a single complete sentence
 * of at most this many characters, so it always takes the same room on the card.
 * Nothing ever trims it: a longer line is written again or not used.
 */
export const PREDICTION_MAX = 70;

/**
 * What 2027 brings, per persona: a small scene ahead of them that only makes
 * sense for somebody who does that work, and that they would like to live.
 * {you'll}, {you} and {your} also work for an organization ("Acme will", "it",
 * "its"). Lines starting with ~ are for people only.
 */
export const AHEAD: Record<string, string[]> = {
  "safety-guardian": ["~{you'll} catch a problem first, and sleep better for it.", "{you'll} say \u201Cnot yet\u201D, and be thanked for it later.", "{you'll} close a jailbreak nobody else believed in."],
  "agent-conductor": ["{you'll} hand an agent a dull chore and love the result.", "{you'll} let an agent work all day, and only peek twice.", "{you'll} settle an argument between two agents."],
  "harness-pilot": ["~{you'll} give an agent {your} worst bug and wake up to a fix.", "{you'll} trust a coding agent, and not regret it.", "{you'll} build with an agent in days what took months."],
  "rl-coach": ["{you'll} see an agent learn a trick nobody taught it.", "{you'll} find the right reward on the twenty-first try.", "{you'll} let one more run finish, and be glad."],
  "robotics-tinkerer": ["{you'll} see a robot finally hold on, and cheer loudly.", "{you'll} leave the simulator, and only fall over once."],
  "world-builder": ["{you'll} open a world that only existed in {your} head.", "{you'll} build a place where visitors ask for a map."],
  "video-director": ["{you'll} premiere a film that once needed a whole crew.", "{you'll} nail the first take, and shoot more anyway."],
  "diffusion-painter": ["{you'll} finally make the image {you} had in mind.", "{you'll} be asked who painted the picture on {your} wall."],
  "multimodal-director": ["{you'll} teach a machine to see what others walk past.", "{you'll} solve an everyday problem with just a camera.", "{you'll} make someone gasp at what a machine can see."],
  "doc-archivist": ["{you'll} rescue a page everyone else had given up on.", "{you'll} find a long lost answer in a box of old paper."],
  "speech-dj": ["{you'll} give something silent a voice, and get chills.", "{you'll} make a voice so real that someone talks back."],
  "code-wizard": ["{you'll} replace a thousand lines with ten, and brag.", "{you'll} fix an old bug five minutes after giving up."],
  "reasoning-thinker": ["{you'll} watch a machine doubt itself, and be right.", "~{you'll} solve an old problem on an ordinary walk.", "{you'll} turn a long wrong proof into a short right one."],
  "rag-librarian": ["{you'll} build a search that gets what people mean.", "{you'll} find the big answer in {your} own old notes."],
  "edge-squeezer": ["{you'll} fit something huge into something tiny.", "{you'll} cut a model in half, and lose nothing."],
  "kernel-speedster": ["{you'll} make it so fast that it looks broken.", "{you'll} win back a millisecond, and throw a party."],
  "fine-tuner": ["{you'll} find the tiny change that makes it all click.", "{you'll} teach an old model a trick nobody planned.", "{you'll} do more with less data, and trust {your} taste."],
  "benchmark-judge": ["{you'll} question a famous score, and turn out right.", "{you'll} write the test that humbles the biggest models."],
  "bio-scientist": ["{you'll} see {your} screen and a real lab finally agree.", "{you'll} help a lab ask a question nobody could before."],
  polyglot: ["{you'll} help someone chat in their family's language.", "{you'll} get fan mail that needs a dictionary."],
  "paper-scholar": ["{you'll} hear a stranger explain {your} idea perfectly.", "{you'll} win over the harshest reviewer, calmly.", "{you'll} see {your} research at work somewhere unexpected."],
  "paper-scout": ["{you'll} share a paper months before the crowd.", "{you'll} read one paper that changes all {your} plans."],
  columnist: ["{you'll} write the post everyone sends to a friend.", "{you'll} hear a stranger quote {you}, and just smile.", "{you'll} help a stranger pick what to build next."],
  "team-player": ["{you'll} start something solo, and gain a team by May.", "{you'll} be the first call before every big launch."],
  "collection-curator": ["{you'll} change someone's project with a single link.", "{you'll} spot a gem months before the Hub does."],
  "space-showrunner": ["~{you'll} post a demo for fun, and wake up to a crowd.", "{you'll} make a demo that even non-coders love."],
  "data-alchemist": ["{you'll} share the data everyone said was missing.", "{you'll} clean the last messy row, and finally exhale."],
  "weights-smith": ["{you'll} release something small that travels far.", "~{you'll} hit publish nervously, and be thanked by lunch."],
  "repo-mechanic": ["{you'll} be thanked out loud for keeping things alive.", "{you'll} bring an old project back, better than new."],
  "heart-thrower": ["{you'll} cheer someone up on the day they nearly quit.", "{you'll} step out of the crowd and show {your} own work."],
  "viral-star": ["{you'll} be known for {your} work before {your} name.", "{you'll} stop chasing attention, and get it anyway."],
  "open-weights-titan": ["{you'll} find {your} work running in a surprising place.", "{you'll} meet someone whose job {you} made easier."],
  newcomer: ["{you'll} answer a question that used to be {your} own.", "{you'll} outgrow {your} first project, and aim higher."],
  explorer: ["{you'll} follow a strange idea, and find {your} thing.", "{you'll} stop where others scroll past, and stay."],
  "team-builders": ["{you'll} take an odd bet that looks obvious by December.", "{you'll} open up something internal, and be glad.", "{you'll} welcome a stranger who ends up on the team."],
};

const QUESTIONERS = new Set(["safety-guardian", "benchmark-judge", "reasoning-thinker", "paper-scholar"]);

/** How this account worked in 2026, the most telling first. Every trait needs its own proof. */
export function workingTraits(profile: WrappedProfile, a: AnalyticsSummary): Trait[] {
  const persona = selectPersonaHuggy(profile, a).id;
  const t = a.temporal;
  const events = t.weekdayEvents + t.weekendEvents;
  const made = a.created2026.total.value;
  const kept = a.maintained2026.total.value;
  const likes = a.engagement.likesGiven2026.value ?? 0;
  const org = a.orgWork2026 ? a.orgWork2026.created + a.orgWork2026.maintained : 0;
  const kinds = [a.created2026.models.value, a.created2026.datasets.value, a.created2026.spaces.value].filter((n) => n > 0).length;
  const wrote = (a.social2026?.articles?.length ?? 0) + (a.social2026?.postsWritten ?? 0);
  const peak = t.busiestMonth && events > 0 ? t.busiestMonth.count / events : 0;
  const found: Array<[Trait, boolean]> = [
    ["teammate", profile.subjectType === "user" && org >= 5 && org > made + kept],
    ["caretaker", kept >= 3 && kept >= made],
    ["generous", likes >= 20 && likes >= 5 * Math.max(1, made)],
    ["writer", wrote >= 3],
    ["questioner", QUESTIONERS.has(persona)],
    ["night", t.chronotype?.id === "nocturnal_alchemist" && events >= 20],
    ["weekend", (t.weekendSharePct ?? 0) >= 35 && events >= 20],
    ["bursts", peak >= 0.35 && events >= 20 && t.activeMonthsCount >= 2],
    ["prolific", made >= 40],
    ["steady", t.activeMonthsCount >= 10],
    ["morning", t.chronotype?.id === "dawn_compiler" && events >= 20],
    ["careful", made >= 1 && made <= 5],
    ["focused", Boolean(a.ecosystem.homeTurf) && made >= 5],
    ["curious", kinds === 3],
    ["maker", made >= 3],
  ];
  const traits = found.filter(([, yes]) => yes).map(([x]) => x);
  return traits.length ? traits : ["quiet"];
}

export function buildPrediction(profile: WrappedProfile, a: AnalyticsSummary): string {
  const org = profile.subjectType === "organization";
  const all = AHEAD[selectPersonaHuggy(profile, a).id] ?? AHEAD.explorer!;
  const lines = org ? all.filter((x) => !x.startsWith("~")) : all;
  const line = lines[handleSeed(profile.handle) % lines.length]!.replace(/^~/, "");
  const say = (name: string) =>
    `In 2027, ${line.replace(/\{(you'll|your|you)\}/g, (_, w: string) => (!org ? w : w === "you'll" ? `${name} will` : w === "your" ? "its" : "it"))}`;
  if (!org) return say("");
  return [profile.displayName, profile.handle].filter(Boolean).map(say).find((x) => x.length <= PREDICTION_MAX) ?? say("the team");
}

/** True when a line keeps the rule above, looks ahead and speaks to the person ("you" for people), without naming one of their repos. */
export function isPersonalPrediction(text: string, repoNames: readonly string[], isOrg: boolean): boolean {
  const low = text.toLowerCase().replace(/\u2019/g, "'");
  if (text.length > PREDICTION_MAX || !/^In 2027, .+[.!?]$/.test(text) || /[.!?]\s/.test(text)) return false;
  return /\bwill\b|'ll\b/.test(low) && (isOrg || /\byou('ll|r|rs|rself)?\b/.test(low)) && !repoNames.some((n) => n.length > 3 && low.includes(n.toLowerCase()));
}
