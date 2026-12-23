import { handleSeed, paletteSequence, selectChapterHuggy, selectPersonaHuggy } from "./huggy-catalog";
import { rankHits } from "./hits";
import { buildNickname } from "./nickname";
import { buildPrediction } from "./prediction";
import type {
  AiNarrative,
  AnalyticsSummary,
  PaletteKey,
  StoryChapter,
  StoryChapterKind,
  WrappedProfile,
} from "./types";

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

/** Hub task tags that read badly in a sentence. */
const TASK_WORDS: Record<string, string> = {
  "image-text-to-text": "vision language models",
  "image-to-text": "reading images",
  "video-text-to-text": "video understanding",
  "text-to-image": "image generation",
  "text-to-video": "video generation",
  "text-to-speech": "speech synthesis",
  "automatic-speech-recognition": "speech recognition",
  "feature-extraction": "embeddings",
  "sentence-similarity": "sentence embeddings",
};

/** Character budgets of the lines below (same as the AI copy: NARRATIVE_LIMITS). */
const MAX = { hook: 110, craft: 140, spotlight: 120, rhythm: 110, community: 110, playful: 110, power: 22 } as const;

/**
 * Picks one of the lines that are true for this account, always the same one
 * for the same person. Lines that do not fit (very long names) are skipped.
 */
function choose(seed: number, salt: number, max: number, lines: Array<string | false | null | undefined>): string | undefined {
  const fit = lines.filter((x): x is string => Boolean(x) && (x as string).length <= max);
  return fit.length ? fit[(seed + salt * 7919) % fit.length] : undefined;
}

/**
 * Used when inference is unavailable. Same tone and length budget as the AI
 * copy. Every line states something the report proves; specific lines come
 * first and general ones only fill in when nothing specific is true.
 */
export function buildDeterministicNarrative(
  profile: WrappedProfile,
  analytics: AnalyticsSummary,
): AiNarrative {
  const a = analytics;
  const { temporal, ecosystem } = a;
  const persona = selectPersonaHuggy(profile, a);
  const seed = handleSeed(profile.handle);
  const isOrg = profile.subjectType === "organization";
  const name = profile.displayName || profile.handle;
  const you = isOrg ? name : "you";
  const You = isOrg ? name : "You";
  const Your = isOrg ? `${name}'s` : "Your";
  const your = isOrg ? "their" : "your";

  const models = a.created2026.models.value;
  const datasets = a.created2026.datasets.value;
  const spaces = a.created2026.spaces.value;
  const total = a.created2026.total.value;
  const maintained = a.maintained2026.total.value;
  const likes = a.engagement.likesGiven2026.value ?? 0;
  const received = a.engagement.likesOn2026Repos.value;
  const papers = a.papers2026.value ?? 0;
  const articles = isOrg ? 0 : (a.social2026?.articles.length ?? 0);
  const posts = a.social2026?.postsWritten ?? 0;
  const orgRepos = (a.orgWork2026?.created ?? 0) + (a.orgWork2026?.maintained ?? 0);
  const months = temporal.activeMonthsCount;
  const events = temporal.weekdayEvents + temporal.weekendEvents;
  const builders = ecosystem.creatorsLikedTotal ?? ecosystem.topCreatorsLiked.length;
  const langs = ecosystem.languagesTotal ?? ecosystem.languages.length;
  const upvotes = upvotesTotal(a);

  const kinds = ([
    [models, plural(models, "model")],
    [datasets, plural(datasets, "dataset")],
    [spaces, plural(spaces, "Space")],
  ] as Array<[number, string]>).filter(([n]) => n > 0).sort((x, y) => y[0] - x[0]);
  const breakdown = kinds.map(([, t]) => t);
  const listed = breakdown.length < 2 ? breakdown.join("") : `${breakdown.slice(0, -1).join(", ")} and ${breakdown[breakdown.length - 1]}`;

  const openingHook =
    (total > 0
      ? choose(seed, 1, MAX.hook, [
          `${You} put ${plural(total, "new repo")} on the Hub this year. Let's look closer.`,
          `${plural(total, "new repo")} in one year. Let's see what ${you} built.`,
          kinds.length > 1 && `${listed}. That is what ${you} made in 2026.`,
          total === 1 && `One new repo, made with care. This is ${isOrg ? `${name}'s` : "your"} 2026.`,
        ])
      : maintained > 0
        ? choose(seed, 1, MAX.hook, [
            `${You} kept ${plural(maintained, "older repo")} up to date this year.`,
            `Nothing new, nothing abandoned: ${plural(maintained, "older repo")} got an update this year.`,
          ])
        : orgRepos > 0
          ? `Your 2026 happened inside your orgs: ${plural(orgRepos, "repo")} touched there.`
          : papers > 0
            ? `${You} put ${plural(papers, "paper")} into the world this year.`
            : articles + posts > 0
              ? `${You} spent the year writing on the Hub. Let's reread it.`
              : likes > 0
                ? choose(seed, 1, MAX.hook, [
                    "You spent the year discovering what everyone else was building.",
                    `${plural(likes, "like")} given, zero repos made. Every scene needs an audience like you.`,
                  ])
                : undefined) ?? `Every year on the Hub tells a story. Here is ${isOrg ? "theirs" : "yours"}.`;

  const task = ecosystem.homeTurf ? (TASK_WORDS[ecosystem.homeTurf] ?? ecosystem.homeTurf.replace(/-/g, " ")) : undefined;
  const topLib = ecosystem.topLibraries[0];
  const lib = topLib && topLib.count >= 3 && topLib.count * 5 >= (ecosystem.reposAnalyzed ? ecosystem.reposAnalyzed.own + ecosystem.reposAnalyzed.inOrgs : total) ? topLib.name : undefined;
  const lead = kinds[0];
  const daysPerRepo = Math.max(1, (Date.parse(a.asOfIso) - Date.parse(a.periodStartIso)) / 86_400_000) / Math.max(total, 1);
  const pace =
    daysPerRepo >= 1.5
      ? `On average, a new repo every ${Math.round(daysPerRepo)} days of 2026.`
      : `On average, about ${Math.round(7 / daysPerRepo)} new repos a week.`;
  const craftObservation =
    (task
      ? choose(seed, 2, MAX.craft, [
          `${Your} home turf was ${task}${lib ? `, and ${lib} was the tool of choice` : ""}.`,
          `If ${your} year had a genre, it would be ${task}${lib ? `, produced with ${lib}` : ""}.`,
          `${You} kept coming back to ${task}${lib ? `, mostly with ${lib}` : ""}.`,
        ])
      : total >= 3 && lead
        ? choose(seed, 2, MAX.craft, [
            kinds.length === 1 && `All in on one format: ${lead[1]}, nothing else.`,
            kinds.length > 1 && lead[0] / total >= 0.5 && `${Your} favorite format was easy to spot: ${lead[1]} out of ${total} new repos.`,
            total >= 12 && pace,
            kinds.length === 3 && kinds[2]![0] >= 3 && `Models, datasets, Spaces: ${you} touched all three this year.`,
            lib && `${lib} shows up in ${topLib!.count} of the repos ${you} worked on.`,
            kinds.length === 3 && lead![0] / total < 0.6 && `${listed}: a bit of everything.`,
          ])
        : papers > 0
          ? `${Your} year had research in it: ${plural(papers, "paper")} on the Hub.`
          : orgRepos > 0
            ? `Team first: ${plural(orgRepos, "repo")} inside your orgs this year.`
            : lead
              ? `${listed}: small numbers, real work.`
              : builders > 1
                ? `You looked at a lot of work this year and liked what ${plural(builders, "builder")} made.`
                : undefined) ?? `${You} kept an eye on the Hub this year.`;

  // The same repo the Spotlight slide and the card call the hit.
  const hit = rankHits(a, 1)[0];
  const fresh = hit?.activityType !== "maintained_2026";
  const downloads = hit && hit.kind !== "space" ? hit.downloads : 0;
  const projectSpotlightNote = hit
    ? hit.likes >= 3 || downloads >= 100
      ? choose(seed, 3, MAX.spotlight, [
          `${hit.name} was the one people noticed.`,
          hit.likes >= 3 && `${plural(hit.likes, "like")} and counting for ${hit.name}.`,
          downloads >= 100 && `${plural(downloads, "download")} in the last 30 days. ${hit.name} gets around.`,
          !fresh && `${hit.name} is older than 2026 and people still show up for it.`,
        ])
      : choose(seed, 3, MAX.spotlight, [
          `${hit.name} is still a hidden gem. Early fans get bragging rights.`,
          `Not famous yet, but ${hit.name} leads ${your} 2026.`,
        ])
    : undefined;

  const month = temporal.busiestMonth;
  const monthShare = month && events > 0 ? Math.round((month.count / events) * 100) : 0;
  const rhythmNote = month
    ? choose(seed, 4, MAX.rhythm, [
        events >= 20 && monthShare >= 20 && `${month.monthName} alone holds ${monthShare}% of ${isOrg ? "the team's" : "your"} year.`,
        months === 12 && "Active in all twelve months. Not one off the grid.",
        months >= 6 && months < 12 && `${months} active months, and ${month.monthName} was the loudest.`,
        months < 6 && months > 1 && `${months} active months. ${month.monthName} did the heavy lifting.`,
        months === 1 && `It all happened in ${month.monthName}.`,
      ])
    : undefined;

  const communityNote = isOrg
    ? received > 0
      ? choose(seed, 5, MAX.community, [
          `${plural(received, "like")} on this year's repos. The community is paying attention.`,
          `This year's repos already collected ${plural(received, "like")}.`,
        ])
      : undefined
    : likes > 0
      ? choose(seed, 5, MAX.community, [
          `${plural(likes, "like")} handed out. Somebody's day got better each time.`,
          builders >= 5 && `${plural(builders, "builder")} got a like from you this year.`,
          likes >= 100 && `${plural(likes, "like")}. Generous is an understatement.`,
          likes < 10 && `${plural(likes, "like")}: you do not give them away easily.`,
        ])
      : undefined;

  const hiddenDiscovery =
    a.unexpectedDiscoveries[0] ??
    (months > 0
      ? `${You} ${isOrg ? "was" : "were"} active in ${plural(months, "month")} this year.`
      : a.papers2026.value > 0
        ? `${plural(a.papers2026.value, "paper")} on the Hub this year.`
        : `${You} ${isOrg ? "has" : "have"} the whole Hub left to explore.`);

  const playfulNote =
    choose(seed, 6, MAX.playful, [
      total >= 100 && `${plural(total, "new repo")}. At some point the Hub should name a server after ${isOrg ? "the team" : "you"}.`,
      total >= 40 && total < 100 && `${plural(total, "new repo")}. Naming them all must have been the hard part.`,
      total >= 12 && total < 40 && `${plural(total, "new repo")} and, we assume, at least one called "test-final-v2".`,
      spaces >= 10 && spaces > models + datasets && `${plural(spaces, "new Space")}. Localhost must feel abandoned.`,
      datasets >= 10 && datasets > models + spaces && `${plural(datasets, "new dataset")}. Someone has to feed the GPUs.`,
      models >= 10 && models > datasets + spaces && `${plural(models, "new model")}. The GPU would like a word.`,
      likes >= 100 && "Your like button is asking for a vacation.",
      likes > 0 && total + maintained + orgRepos === 0 && "All likes, no repos. The best seat in the house is still a seat.",
      upvotes >= 50 && `${plural(upvotes, "upvote")}. The algorithm sends its regards.`,
      temporal.chronotype?.id === "nocturnal_alchemist" && events >= 20 && !isOrg && "The Hub never sleeps, and your timestamps are not helping.",
      temporal.chronotype?.id === "dawn_compiler" && events >= 20 && !isOrg && "Up early and already on the Hub. Your coffee deserves co-author credit.",
      (temporal.weekendSharePct ?? 100) <= 5 && events >= 40 && "Weekends off, almost religiously. Teach the rest of us.",
      (temporal.weekendSharePct ?? 0) >= 35 && events >= 20 && "Weekends are a state of mind, and that mind was on the Hub.",
      total >= 3 && total < 12 && `${plural(total, "new repo")}: quality, quantity, and a README somewhere in between.`,
      (total === 1 || total === 2) && total + maintained + orgRepos <= 3 && "Small list, zero spam. Refreshing.",
      total === 0 && maintained > 0 && "Fixing old repos instead of starting new ones? Truly rare behavior.",
      !isOrg && orgRepos >= 20 && `${plural(orgRepos, "org repo")} touched. Your profile page is being modest.`,
      papers >= 3 && `${plural(papers, "paper")}. Reviewer 2 has met ${isOrg ? "the team" : "you"} by now.`,
    ]) ?? (events >= 20
      ? "Busy without making a fuss about it. The quiet kind of productive."
      : isOrg
        ? "A quiet year on the Hub. Even servers need a nap."
        : "A quiet year on the Hub. The best repos start as drafts anyway.");

  const closingMotto = buildPrediction(profile, a);

  // Badges the data can back, strongest first.
  const superpowers = [
    papers > 0 && "Paper Author",
    langs >= 4 && ecosystem.languages.filter((l) => l.count >= 2).length >= 2 && `${langs} Languages`,
    articles >= 3 && "Hub Writer",
    !isOrg && orgRepos >= 5 && "Org Teammate",
    total >= 100 && "100+ New Repos",
    kinds.length === 3 && total >= 6 && "Triple Threat",
    spaces >= 3 && spaces >= models && spaces >= datasets && "Space Maker",
    datasets >= 3 && datasets >= models && datasets >= spaces && "Dataset Maker",
    models >= 3 && models >= datasets && models >= spaces && "Model Maker",
    likes >= 100 && "Generous Liker",
    months === 12 && "Twelve for Twelve",
    maintained >= 3 && "Repo Caretaker",
    temporal.chronotype?.title,
    ...(isOrg ? ["Open Source", "Team Effort", "Built in Public"] : ["Open Source", "Curiosity", "Good Taste"]),
  ]
    .filter((x): x is string => Boolean(x) && (x as string).length <= MAX.power)
    .slice(0, 3);

  const subtitle = persona.unlock.endsWith(".") ? persona.unlock : `${persona.unlock}.`;

  return {
    archetypeTitle: buildNickname(profile, a, persona.id),
    archetypeSubtitle: subtitle,
    archetypeEmblem: "constellation",
    openingHook,
    craftObservation,
    projectSpotlightNote,
    rhythmNote,
    communityNote,
    hiddenDiscovery,
    playfulNote,
    closingMotto,
    shareCaption: isOrg
      ? `Our unofficial Hugging Face Wrapped 2026 is here. We're ${persona.name}. #HFWrapped2026`
      : `My unofficial Hugging Face Wrapped 2026 is here. I'm ${persona.name}. #HFWrapped2026`,
    superpowers,
    source: "deterministic_fallback",
  };
}

/** Total upvotes handed out in 2026 (papers + articles + collections). Optional data. */
function upvotesTotal(a: AnalyticsSummary): number {
  const u = a.social2026?.upvotesGiven;
  return u ? (u.paper ?? 0) + (u.article ?? 0) + (u.collection ?? 0) : 0;
}

/**
 * The "voice" chapter: what you wrote (articles, posts) and what you amplified
 * (upvotes, collections). Needs at least one piece of writing, a collection, or
 * a handful of upvotes; a single stray upvote is not a chapter.
 */
export function hasVoiceChapter(a: AnalyticsSummary): boolean {
  const so = a.social2026;
  if (!so) return false;
  const collections = a.collections2026?.value ?? so.collectionsTouched ?? 0;
  return (so.articles?.length ?? 0) > 0 || (so.postsWritten ?? 0) > 0 || collections > 0 || upvotesTotal(a) >= 3;
}

/** Organizations: the "crew" chapter needs at least two active members. */
export function hasCrewChapter(profile: WrappedProfile, a: AnalyticsSummary): boolean {
  return profile.subjectType === "organization" && (a.social2026?.contributors?.length ?? 0) >= 2;
}

/** Decides which chapters this account earns. No empty slides, no fake zeros. */
export function composeAdaptiveChapters(
  profile: WrappedProfile,
  analytics: AnalyticsSummary,
  _narrative: AiNarrative,
): StoryChapter[] {
  const a = analytics;
  const created = a.created2026.total.value;
  const maintained = a.maintained2026.total.value;
  const topRepo =
    a.highlights.topModels[0] ?? a.highlights.topSpaces[0] ?? a.highlights.topDatasets[0] ?? a.highlights.maintainedRepos[0];
  const hasStack =
    a.ecosystem.topTasks.length + a.ecosystem.topLibraries.length + a.ecosystem.spaceSdks.length + a.ecosystem.languages.length > 0;
  const hasRhythm = a.temporal.activeMonthsCount > 0;
  const likes = a.engagement.likesGiven2026.value ?? 0;
  const hasCommunity =
    likes > 0 || (profile.subjectType === "organization" && a.engagement.likesOn2026Repos.value > 0);

  const kinds: StoryChapterKind[] = ["intro"];
  if (created + maintained > 0) kinds.push("creations");
  if (topRepo) kinds.push("spotlight");
  if (hasStack) kinds.push("stack");
  if (hasRhythm) kinds.push("rhythm");
  if (hasCrewChapter(profile, a)) kinds.push("crew");
  if (hasCommunity) kinds.push("community");
  if (hasVoiceChapter(a)) kinds.push("voice");
  if (a.papers2026.value > 0) kinds.push("papers");
  kinds.push("discovery");
  // The twin is fetched by the player; it removes the chapter when there is none.
  // Only people (not orgs) with something to match on: 2026 repos or 2026 likes.
  if (profile.subjectType === "user" && (created > 0 || likes > 0)) kinds.push("twin");
  kinds.push("persona", "ahead", "finale");

  const persona = selectPersonaHuggy(profile, a);
  const seq = paletteSequence(profile.handle, kinds.length + 4);
  let cursor = 0;
  let prev: PaletteKey | null = null;
  /** Next palette in the person's rotation that is not lemon, not the previous one and not in `avoid`. */
  const pick = (avoid: PaletteKey[] = []): PaletteKey => {
    for (let tries = 0; tries < seq.length * 2; tries++) {
      const p = seq[cursor++ % seq.length]!;
      if (p !== prev && p !== "lemon" && !avoid.includes(p)) return p;
    }
    return (["mint", "lilac", "tangerine"] as PaletteKey[]).find((p) => p !== prev && !avoid.includes(p))!;
  };

  return kinds.map((kind, index) => {
    const next = kinds[index + 1];
    // The chapter right before the persona must not share its colour (the twin
    // chapter can disappear, so discovery also avoids it).
    const finalePalette: PaletteKey = persona.palette === "ink" ? "ultramarine" : "ink";
    const avoid: PaletteKey[] =
      kind === "ahead"
        ? [persona.palette, finalePalette]
        : next === "persona" || kind === "discovery" || kind === "twin"
          ? [persona.palette]
          : [];
    const palette =
      kind === "intro"
        ? "lemon"
        : kind === "persona"
          ? persona.palette
          : kind === "finale"
            ? persona.palette === "ink"
              ? "ultramarine"
              : "ink"
            : kind === "discovery" && prev !== "ink" && persona.palette !== "ink"
              ? "ink"
              : pick(avoid);
    prev = palette;
    return {
      id: kind,
      index,
      kind,
      palette,
      huggy: selectChapterHuggy(kind, profile, a).id,
    };
  });
}
