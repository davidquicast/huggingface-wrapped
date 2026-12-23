import {
  type SocialSummary2026,
  AnalyticsSummary,
  ArchetypeEmblem,
  ChronotypeProfile,
  EcosystemProfile,
  LikeEvent,
  MetricStatus,
  MetricValue,
  MilestoneItem,
  MonthlyCadence,
  PaperArtifact,
  RepoArtifact,
  SourceEndpointHealth,
  TemporalRhythm,
  UserTier,
  WRAPPED_YEAR,
  WrappedProfile,
  YEAR_END_ISO,
  YEAR_START_ISO,
} from "./types";
import { byHit, hitMetric, type HitMetric } from "./hits";
import { countSignalRepos, handleSeed } from "./huggy-catalog";
import { canonicalLanguage, formatLanguageLabel, hasLanguageName } from "./language-names";

const QUARTER_LABELS = {
  Q1: "January to March",
  Q2: "April to June",
  Q3: "July to September",
  Q4: "October to December",
} as const;

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

const SHORT_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

const NOISE_TAG_PREFIXES = [
  "region:",
  "license:",
  "arxiv:",
  "base_model:",
  "dataset:",
  "doi:",
  "eval_results:",
  "model-index:",
];

const NOISE_TAGS = new Set([
  "autotrain_compatible",
  "endpoints_compatible",
  "has_space",
  "deploy:azure",
  "text-embeddings-inference",
  "safetensors",
]);

const LANGUAGE_TAGS = new Set([
  "en", "es", "fr", "de", "it", "pt", "zh", "ja", "ko", "ar", "hi", "ru",
  "nl", "pl", "tr", "vi", "th", "id", "uk", "sv", "bn", "sw", "jv", "multilingual",
]);

export interface AnalyticsInput {
  profile: WrappedProfile;
  createdModels: RepoArtifact[];
  createdDatasets: RepoArtifact[];
  createdSpaces: RepoArtifact[];
  maintainedRepos: RepoArtifact[];
  /** Repos made or updated inside the person's orgs. Feed the stack and the rhythm, never the counts. */
  orgRepos?: RepoArtifact[];
  /** Exact counts of org work (feed); defaults to counting orgRepos. `times`: when each of those repos was published or last updated. */
  orgWorkCounts?: { created: number; maintained: number; times?: string[] };
  likesGiven: LikeEvent[];
  papers: PaperArtifact[];
  /** Public collections curated in 2026; null/undefined when unknown. */
  collections2026?: number | null;
  /** Kernels published in 2026; null/undefined when unknown. */
  kernels2026?: number | null;
  social2026?: SocialSummary2026;
  /** Other hands-on moments (updates, posts, upvotes…) that count toward the rhythm. */
  actionTimes?: string[];
  sourceHealth: SourceEndpointHealth[];
  asOfDate?: Date;
  /** Viewer's IANA time zone (validated upstream). Used only for hour-of-day / weekday rhythm. */
  timeZone?: string;
}

const NON_LANGUAGE_CODES = new Set(["multilingual", "code", "und", "mul", "other"]);

function resolveTimeZone(tz: string | undefined): string {
  if (!tz) return "UTC";
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return tz;
  } catch {
    return "UTC";
  }
}

function localHourAndWeekday(d: Date, tz: string): { hour: number; weekday: number; month: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hour: "numeric",
    hourCycle: "h23",
    weekday: "short",
    month: "numeric",
    year: "numeric",
  }).formatToParts(d);
  const hour = Number(parts.find((p) => p.type === "hour")?.value ?? d.getUTCHours()) % 24;
  const wd = parts.find((p) => p.type === "weekday")?.value ?? "Mon";
  const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(wd);
  // Months follow the same clock as hours; an event whose local date falls in
  // another year (e.g. 1 Jan 03:00 UTC in the Americas) keeps its UTC month.
  const y = Number(parts.find((p) => p.type === "year")?.value);
  const mo = Number(parts.find((p) => p.type === "month")?.value) - 1;
  const month = y === WRAPPED_YEAR && mo >= 0 && mo < 12 ? mo : d.getUTCMonth();
  return { hour, weekday: weekday < 0 ? d.getUTCDay() : weekday, month };
}

function healthToStatus(
  healthMap: Map<string, SourceEndpointHealth>,
  source: SourceEndpointHealth["source"],
): MetricStatus {
  const h = healthMap.get(source);
  if (!h) return "unavailable";
  if (h.status === "ok") return "available";
  if (h.status === "partial") return "partial";
  if (h.status === "unsupported") return "unsupported";
  if (h.status === "failed") return "failed";
  return "unavailable";
}

function combineStatuses(statuses: MetricStatus[]): MetricStatus {
  if (statuses.every((s) => s === "available")) return "available";
  if (statuses.every((s) => s === "failed")) return "failed";
  if (statuses.some((s) => s === "failed" || s === "partial")) return "partial";
  return "unavailable";
}

/** Best first, by what decides the hit of the year, so the top 5 per kind kept here contain the overall top 3. */
function rankRepos(repos: RepoArtifact[], metric: HitMetric): RepoArtifact[] {
  return [...repos].sort(byHit(metric));
}

function mapFrequency<T extends string>(
  items: T[],
  limit: number,
): Array<{ key: T; count: number }> {
  const counts = new Map<T, number>();
  for (const item of items) {
    counts.set(item, (counts.get(item) ?? 0) + 1);
  }
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([key, count]) => ({ key, count }));
}

/** Fewer timed moments than this say nothing about anyone's hours. */
const MIN_HOURS_FOR_CHRONOTYPE = 8;

/** Length of the stretch that names the chronotype, in hours. */
const STRETCH = 7;

/**
 * Names the busiest 7-hour stretch of the day. The stretch always holds the peak
 * hour, so the label and the chart never disagree. Null when they would: someone
 * with two separate shifts has no single one.
 */
export function buildChronotype(histogram: number[], isOrg: boolean): ChronotypeProfile | null {
  if (histogram.reduce((s, n) => s + n, 0) < MIN_HOURS_FOR_CHRONOTYPE) return null;
  const peak = histogram.indexOf(Math.max(...histogram));
  const stretches = Array.from({ length: 24 }, (_, start) => ({
    start,
    events: Array.from({ length: STRETCH }, (_, i) => histogram[(start + i) % 24]!).reduce((s, n) => s + n, 0),
    // How far the peak is from the middle of the stretch; over 3 means outside.
    off: Math.min((peak - start - 3 + 48) % 24, (start + 3 - peak + 48) % 24),
  }));
  const most = Math.max(...stretches.map((x) => x.events));
  const best = stretches.filter((x) => x.events === most && x.off <= 3).sort((x, y) => x.off - y.off)[0];
  if (!best) return null;
  const middle = (best.start + 3) % 24;
  const label = (h: number) => `${h % 12 === 0 ? 12 : h % 12} ${h % 24 < 12 ? "am" : "pm"}`;
  const windowLabel = `${label(best.start)} – ${label((best.start + STRETCH) % 24)}`;
  const Your = isOrg ? "The team's" : "Your";
  if (middle >= 5 && middle < 11)
    return { id: "dawn_compiler", title: "Early Bird", subtitle: `${Your} busiest stretch is the early part of the day.`, windowLabel };
  if (middle >= 11 && middle < 18)
    return { id: "meridian_architect", title: "Daylight Shipper", subtitle: `${Your} busiest stretch is the middle of the day.`, windowLabel };
  if (middle >= 18 && middle < 23)
    return { id: "twilight_sculptor", title: "Golden Hour Builder", subtitle: `${Your} busiest stretch is the evening.`, windowLabel };
  return { id: "nocturnal_alchemist", title: "Night Owl", subtitle: `${Your} busiest stretch is late at night.`, windowLabel };
}

const isTimestampInYear = (iso: string | undefined) =>
  !!iso && Date.parse(iso) >= Date.parse(YEAR_START_ISO) && Date.parse(iso) < Date.parse(YEAR_END_ISO);

function computeTemporalRhythm(params: {
  createdModels: RepoArtifact[];
  createdDatasets: RepoArtifact[];
  createdSpaces: RepoArtifact[];
  maintainedRepos: RepoArtifact[];
  orgRepos?: RepoArtifact[];
  likesGiven: LikeEvent[];
  papers: PaperArtifact[];
  actionTimes?: string[];
  orgWorkTimes?: string[];
  isOrg: boolean;
  timeZone: string;
}): TemporalRhythm {
  const monthly: MonthlyCadence[] = MONTH_NAMES.map((monthName, monthIndex) => ({
    monthIndex,
    monthName,
    shortName: SHORT_MONTHS[monthIndex]!,
    modelsCreated: 0,
    datasetsCreated: 0,
    spacesCreated: 0,
    reposMaintained: 0,
    likesGiven: 0,
    orgWork: 0,
    otherActions: 0,
    totalEvents: 0,
  }));

  const hourHistogram = new Array<number>(24).fill(0);
  const weekdayHistogram = new Array<number>(7).fill(0);
  let weekdayEvents = 0;
  let weekendEvents = 0;
  const milestones: MilestoneItem[] = [];

  const recordTimestamp = (iso: string | undefined, weightInHours = true) => {
    if (!iso) return null;
    const d = new Date(iso);
    if (Number.isNaN(d.valueOf()) || d.getUTCFullYear() !== WRAPPED_YEAR) {
      return null;
    }
    // Blog articles are dated "that day, 00:00 UTC": a date, not a moment.
    // Shifting it to a time zone could move it to the day before.
    const dateOnly = /T00:00:00(\.\d+)?Z?$/.test(iso);
    const local = localHourAndWeekday(d, dateOnly ? "UTC" : params.timeZone);
    if (local.weekday === 0 || local.weekday === 6) weekendEvents += 1;
    else weekdayEvents += 1;
    weekdayHistogram[local.weekday] = (weekdayHistogram[local.weekday] ?? 0) + 1;

    if (weightInHours && !dateOnly) {
      hourHistogram[local.hour] = (hourHistogram[local.hour] ?? 0) + 1;
    }
    return local.month;
  };

  for (const m of params.createdModels) {
    const mo = recordTimestamp(m.createdAt);
    if (mo !== null && monthly[mo]) {
      monthly[mo]!.modelsCreated += 1;
      monthly[mo]!.totalEvents += 1;
      milestones.push({
        kind: "model",
        title: m.name,
        dateIso: m.createdAt!,
        subtitle: m.pipelineTag ? `Model · ${m.pipelineTag}` : "Model launched",
        url: `https://huggingface.co/${m.id}`,
      });
    }
  }

  for (const ds of params.createdDatasets) {
    const mo = recordTimestamp(ds.createdAt);
    if (mo !== null && monthly[mo]) {
      monthly[mo]!.datasetsCreated += 1;
      monthly[mo]!.totalEvents += 1;
      milestones.push({
        kind: "dataset",
        title: ds.name,
        dateIso: ds.createdAt!,
        subtitle: "Dataset published",
        url: `https://huggingface.co/datasets/${ds.id}`,
      });
    }
  }

  for (const sp of params.createdSpaces) {
    const mo = recordTimestamp(sp.createdAt);
    if (mo !== null && monthly[mo]) {
      monthly[mo]!.spacesCreated += 1;
      monthly[mo]!.totalEvents += 1;
      milestones.push({
        kind: "space",
        title: sp.name,
        dateIso: sp.createdAt!,
        subtitle: sp.sdk ? `Space · ${sp.sdk}` : "Interactive Space launched",
        url: `https://huggingface.co/spaces/${sp.id}`,
      });
    }
  }

  for (const r of params.maintainedRepos) {
    const mo = recordTimestamp(r.lastModified, false);
    if (mo !== null && monthly[mo]) {
      monthly[mo]!.reposMaintained += 1;
      monthly[mo]!.totalEvents += 1;
      milestones.push({
        kind: "maintenance",
        title: r.name,
        dateIso: r.lastModified!,
        subtitle: `Older ${r.kind} updated in 2026`,
      });
    }
  }

  for (const l of params.likesGiven) {
    const mo = recordTimestamp(l.createdAt);
    if (mo !== null && monthly[mo]) {
      monthly[mo]!.likesGiven += 1;
      monthly[mo]!.totalEvents += 1;
      milestones.push({
        kind: "like",
        title: l.repoId,
        dateIso: l.createdAt,
        subtitle: `Liked ${l.repoType}`,
      });
    }
  }

  for (const r of params.orgRepos ?? []) {
    const isNew = r.activityType === "created_2026";
    const at = isNew ? r.createdAt : r.lastModified;
    // The feed times every org repo; the ones read in detail are only a part.
    const mo = params.orgWorkTimes ? null : recordTimestamp(at, isNew);
    if (mo !== null && monthly[mo]) {
      monthly[mo]!.orgWork! += 1;
      monthly[mo]!.totalEvents += 1;
    }
    if (isTimestampInYear(at)) {
      milestones.push({
        kind: isNew ? r.kind : "maintenance",
        title: r.name,
        dateIso: at!,
        subtitle: `${r.kind === "space" ? "Space" : r.kind === "model" ? "Model" : "Dataset"} ${isNew ? "launched" : "updated"} in ${r.viaOrg ?? "an org"}`,
        url: `https://huggingface.co/${r.kind === "model" ? "" : `${r.kind}s/`}${r.id}`,
      });
    }
  }

  for (const t of params.orgWorkTimes ?? []) {
    const mo = recordTimestamp(t);
    if (mo !== null && monthly[mo]) {
      monthly[mo]!.orgWork! += 1;
      monthly[mo]!.totalEvents += 1;
    }
  }

  for (const t of params.actionTimes ?? []) {
    const mo = recordTimestamp(t);
    if (mo !== null && monthly[mo]) {
      monthly[mo]!.otherActions! += 1;
      monthly[mo]!.totalEvents += 1;
    }
  }

  for (const p of params.papers) {
    milestones.push({
      kind: "paper",
      title: p.title,
      dateIso: p.publishedAt,
      subtitle: `arXiv:${p.id}`,
      url: p.link,
    });
  }

  const quarterly = [
    {
      quarter: "Q1" as const,
      totalEvents: monthly.slice(0, 3).reduce((s, m) => s + m.totalEvents, 0),
    },
    {
      quarter: "Q2" as const,
      totalEvents: monthly.slice(3, 6).reduce((s, m) => s + m.totalEvents, 0),
    },
    {
      quarter: "Q3" as const,
      totalEvents: monthly.slice(6, 9).reduce((s, m) => s + m.totalEvents, 0),
    },
    {
      quarter: "Q4" as const,
      totalEvents: monthly.slice(9, 12).reduce((s, m) => s + m.totalEvents, 0),
    },
  ];

  // With no activity at all there is no top month (not January by default).
  const maxMonthCount = Math.max(...monthly.map((m) => m.totalEvents), 0);
  const topMonth =
    maxMonthCount > 0
      ? monthly.find((m) => m.totalEvents === maxMonthCount) ?? null
      : null;

  const activeMonthsCount = monthly.filter((m) => m.totalEvents > 0).length;
  const totalDayEvents = weekdayEvents + weekendEvents;
  const weekendSharePct =
    totalDayEvents > 0 ? Math.round((weekendEvents / totalDayEvents) * 100) : null;

  const maxHourCount = Math.max(...hourHistogram, 0);
  const peakLocalHour =
    maxHourCount > 0 ? hourHistogram.findIndex((c) => c === maxHourCount) : null;

  const sortedMilestones = milestones
    .filter((m) => !Number.isNaN(Date.parse(m.dateIso)))
    .sort((a, b) => Date.parse(a.dateIso) - Date.parse(b.dateIso));

  // Prefer build/paper milestones over likes if available for first/latest milestone
  const creativeMilestones = sortedMilestones.filter((m) => m.kind !== "like");
  const milestonePool =
    creativeMilestones.length > 0 ? creativeMilestones : sortedMilestones;

  return {
    monthly,
    quarterly,
    busiestMonth: topMonth
      ? { monthName: topMonth.monthName, count: topMonth.totalEvents }
      : null,
    activeMonthsCount,
    weekdayEvents,
    weekendEvents,
    weekendSharePct,
    peakLocalHour,
    hourHistogram,
    weekdayHistogram,
    timeZone: params.timeZone,
    chronotype: buildChronotype(hourHistogram, params.isOrg),
    firstMilestone2026: milestonePool[0] ?? null,
    latestMilestone2026: milestonePool[milestonePool.length - 1] ?? null,
  };
}

function buildEcosystemProfile(params: {
  allActiveRepos: RepoArtifact[];
  createdSpaces: RepoArtifact[];
  likesGiven: LikeEvent[];
  ownRepos: RepoArtifact[];
  createdByKind: { model: number; dataset: number; space: number };
  /** The person and their orgs: liking your own work is not discovering a builder. */
  mine: Set<string>;
}): EcosystemProfile {
  const taskRaw: string[] = [];
  const libRaw: string[] = [];
  const sdkRaw: string[] = [];
  const baseRaw: string[] = [];
  const langRaw: string[] = [];
  const licenseRaw: string[] = [];
  const tagRaw: string[] = [];

  for (const repo of params.allActiveRepos) {
    // One set of tasks per repo: a dataset's pipelineTag is itself derived from
    // its task_categories: tag, so collecting both would count it twice.
    const repoTasks = new Set<string>();
    if (repo.pipelineTag) repoTasks.add(repo.pipelineTag.toLowerCase());
    if (repo.libraryName) libRaw.push(repo.libraryName.toLowerCase());
    if (repo.sdk) sdkRaw.push(repo.sdk.toLowerCase());
    for (const bm of repo.baseModels) baseRaw.push(bm);
    const repoLangs = new Set(repo.languages.map(canonicalLanguage));
    for (const code of repoLangs) if (code && !NON_LANGUAGE_CODES.has(code)) langRaw.push(code);
    if (repo.license) licenseRaw.push(repo.license.toLowerCase());

    for (const tag of repo.tags) {
      const lower = tag.toLowerCase();
      if (
        NOISE_TAGS.has(lower) ||
        LANGUAGE_TAGS.has(lower) ||
        NOISE_TAG_PREFIXES.some((p) => lower.startsWith(p))
      ) {
        continue;
      }
      if (lower.startsWith("task_categories:") || lower.startsWith("task_ids:")) {
        repoTasks.add(lower.split(":")[1] ?? lower);
      } else {
        tagRaw.push(lower);
      }
    }
    taskRaw.push(...repoTasks);
  }

  for (const sp of params.createdSpaces) {
    if (sp.sdk && !sdkRaw.includes(sp.sdk.toLowerCase())) {
      sdkRaw.push(sp.sdk.toLowerCase());
    }
  }

  const likesGivenByType = { model: 0, dataset: 0, space: 0, unknown: 0 };
  const likedAuthors: string[] = [];
  for (const like of params.likesGiven) {
    likesGivenByType[like.repoType] += 1;
    if (
      like.repoAuthor &&
      like.repoAuthor !== "community" &&
      !params.mine.has(like.repoAuthor.toLowerCase())
    ) {
      likedAuthors.push(like.repoAuthor);
    }
  }

  const topTasks = mapFrequency(taskRaw, 6).map((x) => ({
    tag: x.key,
    count: x.count,
  }));
  const topLibraries = mapFrequency(libRaw, 5).map((x) => ({
    name: x.key,
    count: x.count,
  }));
  const spaceSdks = mapFrequency(sdkRaw, 4).map((x) => ({
    sdk: x.key,
    count: x.count,
  }));
  const baseModels = mapFrequency(baseRaw, 4).map((x) => ({
    modelId: x.key,
    count: x.count,
  }));
  // Ties go to widely known languages, so a 1,000-language dataset does not read "AAI, AAK".
  const allLanguages = mapFrequency(langRaw, Infinity).map((x) => ({
    code: x.key,
    count: x.count,
  }));
  const languages = allLanguages
    .filter((l) => hasLanguageName(l.code))
    .slice()
    .sort((a, b) => b.count - a.count || Number(LANGUAGE_TAGS.has(b.code)) - Number(LANGUAGE_TAGS.has(a.code)))
    .slice(0, 8);
  const licenses = mapFrequency(licenseRaw, 4).map((x) => ({
    name: x.key,
    count: x.count,
  }));
  const distinctiveTags = mapFrequency(tagRaw, 8).map((x) => ({
    tag: x.key,
    count: x.count,
  }));
  const topCreatorsLiked = mapFrequency(likedAuthors, 9).map((x) => ({
    author: x.key,
    count: x.count,
  }));

  // One tagged repo out of forty is not what a year was about.
  const total = params.allActiveRepos.length;
  const lead = topTasks.find((t) => t.tag !== "other");
  const homeTurf = lead && lead.count >= 3 && lead.count / Math.max(total, 1) >= 0.25 ? lead.tag : null;
  const primaryTask = lead && (homeTurf || (total <= 3 && lead.count / total >= 0.5)) ? lead.tag : "";
  const { model, dataset, space } = params.createdByKind;
  let modalityFocus = "Open-Source AI Exploration";
  if (
    /(image|vision|video|object-detection|segmentation|mask-generation|depth|keypoint|multimodal|ocr|3d)/.test(primaryTask)
  ) {
    modalityFocus = "Multimodal & Visual Intelligence";
  } else if (
    /(audio|speech|tts|asr|music|voice)/.test(primaryTask)
  ) {
    modalityFocus = "Speech & Audio";
  } else if (
    /(text|question-answering|translation|summarization|classification|fill-mask|token|sentence-similarity|feature-extraction|table)/.test(primaryTask)
  ) {
    modalityFocus = "Language & Text";
  } else if (space > 0 && space >= dataset && space >= model) {
    modalityFocus = "Interactive Demos & Tooling";
  } else if (dataset > 0 && dataset >= model) {
    modalityFocus = "Dataset Building";
  } else if (model > 0) {
    modalityFocus = "Open Models";
  } else if (total > 0) {
    modalityFocus = "Open-Source Upkeep";
  } else if (params.likesGiven.length > 0) {
    modalityFocus = "Community Discovery";
  }

  return {
    topTasks,
    topLibraries,
    spaceSdks,
    baseModels,
    languages,
    licenses,
    distinctiveTags,
    topCreatorsLiked,
    likesGivenByType,
    modalityFocus,
    languagesTotal: allLanguages.length,
    baseModelsTotal: new Set(baseRaw).size,
    creatorsLikedTotal: new Set(likedAuthors.map((x) => x.toLowerCase())).size,
    homeTurf,
    signalRepos: countSignalRepos(params.ownRepos),
  };
}

function classifyTier(params: {
  profile: WrappedProfile;
  totalCreated2026: number;
  maintainedCount: number;
  likesGivenCount: number;
}): UserTier {
  if (params.profile.subjectType === "organization") {
    return "organization_chronicle";
  }
  if (params.totalCreated2026 >= 12) return "prolific_builder";
  if (params.totalCreated2026 >= 1) return "focused_creator";
  if (params.maintainedCount >= 1) return "legacy_maintainer";
  if (params.likesGivenCount >= 3) return "community_curator";
  return "new_explorer";
}

function deriveDeterministicArchetype(params: {
  profile: WrappedProfile;
  tier: UserTier;
  createdModels: number;
  createdDatasets: number;
  createdSpaces: number;
  maintainedCount: number;
  likesGivenCount: number;
  papersCount: number;
  ecosystem: EcosystemProfile;
}): { title: string; subtitle: string; emblem: ArchetypeEmblem } {
  const { ecosystem, profile } = params;
  const topTask = ecosystem.topTasks[0]?.tag;

  if (profile.subjectType === "organization") {
    if (params.createdModels >= params.createdDatasets && params.createdModels > 0) {
      return {
        title: "Open Model Foundry",
        subtitle: `${profile.displayName} published ${params.createdModels} new ${params.createdModels === 1 ? "model" : "models"} in 2026.`,
        emblem: "reactor",
      };
    }
    if (params.createdDatasets > 0) {
      return {
        title: "Open Corpus Guild",
        subtitle: `${profile.displayName} published ${params.createdDatasets} new ${params.createdDatasets === 1 ? "dataset" : "datasets"} in 2026.`,
        emblem: "loom",
      };
    }
    return {
      title: "Collective Research Beacon",
      subtitle: `${profile.displayName} kept its place on the Hub in 2026.`,
      emblem: "beacon",
    };
  }

  if (ecosystem.languages.length >= 6) {
    return {
      title: "Polyglot Latent Weaver",
      subtitle: `Repos covering ${ecosystem.languagesTotal ?? ecosystem.languages.length} languages in 2026.`,
      emblem: "loom",
    };
  }
  if (params.papersCount >= 1 && params.createdModels + params.createdDatasets >= 1) {
    return {
      title: "Paper-to-Checkpoint Pioneer",
      subtitle: "A paper and new repos in the same year.",
      emblem: "beacon",
    };
  }
  if (
    params.createdSpaces >= params.createdModels &&
    params.createdSpaces >= params.createdDatasets &&
    params.createdSpaces > 0
  ) {
    return {
      title: "Interactive Space Sculptor",
      subtitle: "More new Spaces than anything else in 2026.",
      emblem: "prism",
    };
  }
  if (params.createdDatasets > params.createdModels && params.createdDatasets > 0) {
    return {
      title: "Signal & Corpus Architect",
      subtitle: "More new datasets than models in 2026.",
      emblem: "loom",
    };
  }
  if (topTask?.includes("vision") || topTask?.includes("image")) {
    return {
      title: "Latent Lens Alchemist",
      subtitle: "Working with images on the Hub in 2026.",
      emblem: "prism",
    };
  }
  if (params.createdModels >= 1) {
    return {
      title: "Checkpoint Cartographer",
      subtitle: "New models on the Hub in 2026.",
      emblem: "reactor",
    };
  }
  if (params.maintainedCount >= 1) {
    return {
      title: "Steward of Living Weights",
      subtitle: "Older repos kept up to date in 2026.",
      emblem: "compass",
    };
  }
  if (params.likesGivenCount >= 1) {
    return {
      title: "Horizon Scout",
      subtitle: "Discovering what others built in 2026.",
      emblem: "compass",
    };
  }
  return {
    title: "Observatory Voyager",
    subtitle: "Standing at the edge of open AI with a fresh canvas for 2027.",
    emblem: "constellation",
  };
}

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;
const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

/**
 * Findings worth a card, each one provable from the data and with enough
 * evidence behind it. Ranked by how much they say about this account.
 */
function buildUnexpectedDiscoveries(params: {
  profile: WrappedProfile;
  created: RepoArtifact[];
  maintained: RepoArtifact[];
  ownRepos: RepoArtifact[];
  orgWork: { created: number; maintained: number };
  social?: SocialSummary2026;
  temporal: TemporalRhythm;
  ecosystem: EcosystemProfile;
}): string[] {
  const { profile, created, maintained, temporal, ecosystem } = params;
  const found: Array<{ text: string; weight: number }> = [];
  const add = (weight: number, text: string) => found.push({ weight, text });
  // Orgs are named, people are "you".
  const isOrg = profile.subjectType === "organization";
  const name = profile.displayName || profile.handle;
  const Your = isOrg ? `${name}'s` : "Your";
  const your = isOrg ? `${name}'s` : "your";
  const You = isOrg ? name : "You";
  const events = temporal.weekdayEvents + temporal.weekendEvents;
  // Two ways to say the common findings, fixed per account.
  const seed = handleSeed(profile.handle);
  const say = (salt: number, ...ways: string[]) => ways[(seed + salt) % ways.length]!;

  const langs = ecosystem.languagesTotal ?? ecosystem.languages.length;
  if (langs >= 4) {
    const sample = ecosystem.languages.slice(0, 3).map((l) => formatLanguageLabel(l.code)).join(", ");
    add(langs >= 10 ? 0.95 : 0.7, `${isOrg ? `${Your} 2026 repos` : "The repos you worked on in 2026"} cover ${count(langs, "language")}: ${sample} and ${(langs - 3).toLocaleString("en-US")} more.`);
  }

  // A favourite needs repeats, and no tie at the top. Org repos are left out:
  // the sentence is about the account's own repos.
  const bases = mapFrequency(params.ownRepos.flatMap((r) => Array.from(new Set(r.baseModels))), Infinity);
  const [first, second] = bases;
  if (first && first.count >= 3 && first.count > (second?.count ?? 0)) {
    add(0.9, `${first.count} of ${your} repos build on ${first.key}. That is what a favorite looks like.`);
  } else if (bases.length >= 5) {
    add(0.75, `${You} built on ${bases.length} different base models this year.`);
  } else if (first && first.count === 2 && (second?.count ?? 0) < 2) {
    add(0.45, `${You} came back to ${first.key} twice this year.`);
  }

  // The biggest publishing day, in the same clock as the rest of the rhythm.
  const fmt = new Intl.DateTimeFormat("en-US", { timeZone: temporal.timeZone, month: "long", day: "numeric" });
  const byDay = mapFrequency(created.filter((r) => r.createdAt).map((r) => fmt.format(new Date(r.createdAt!))), 1)[0];
  if (byDay && byDay.count >= 4 && byDay.count < created.length) {
    add(0.85, say(
      1,
      `${byDay.key} was a big one: ${byDay.count} new repos in a single day.`,
      `${byDay.count} new repos in one day. ${byDay.key} did not see it coming.`,
      `The busiest launch day was ${byDay.key}, with ${byDay.count} new repos.`,
    ));
  }

  if (maintained.length >= 2 && created.length > 0) {
    add(0.4, `Between ${count(created.length, "new repo")}, ${isOrg ? name : "you"} still updated ${maintained.length} from earlier years.`);
  } else if (maintained.length > 0 && created.length === 0) {
    add(0.8, `No new repos this year, but ${count(maintained.length, "older one")} got ${isOrg ? "the team's" : "your"} attention.`);
  }

  const orgWork = params.orgWork.created + params.orgWork.maintained;
  const orgCount = params.social?.orgContributions.length ?? 0;
  if (!isOrg && orgWork >= 3 && orgCount > 0) {
    add(
      orgWork > created.length ? 0.88 : 0.6,
      `You also worked on ${orgWork} repos inside ${orgCount === 1 ? params.social!.orgContributions[0]!.org : `${orgCount} organizations`}.`,
    );
  }

  const signed = params.social?.articles.length ?? 0;
  if (!isOrg && signed >= 3) add(0.65, say(
    2,
    `Your name is on ${signed} articles published on the Hub this year.`,
    `${signed} articles went out with your name on them this year.`,
  ));

  if (temporal.weekendSharePct !== null && events >= 20) {
    if (temporal.weekendSharePct >= 35) add(0.8, `${temporal.weekendSharePct}% of ${your} activity happened on weekends.`);
    else if (temporal.weekendEvents === 0) add(0.7, `Not one weekend on the clock: all of ${your} activity happened Monday to Friday.`);
    else if (temporal.weekendSharePct <= 7) add(0.35, `Weekends are for resting: only ${temporal.weekendSharePct === 0 ? "a sliver" : `${temporal.weekendSharePct}%`} of ${your} activity happened then.`);
  }

  if (events >= 30) {
    const top = temporal.weekdayHistogram.indexOf(Math.max(...temporal.weekdayHistogram));
    const share = Math.round((temporal.weekdayHistogram[top]! / events) * 100);
    if (share >= 25) add(0.55, `${DAYS[top]} is ${your} day: ${share}% of the year's activity landed on one.`);
  }

  const builders = ecosystem.creatorsLikedTotal ?? 0;
  if (builders >= 5) add(builders >= 50 ? 0.62 : 0.42, say(
    3,
    `You liked the work of ${builders} different builders this year.`,
    `Your likes reached ${builders} different builders this year.`,
  ));
  const [fan, runnerUp] = ecosystem.topCreatorsLiked;
  if (fan && fan.count >= 5 && fan.count > (runnerUp?.count ?? 0)) {
    add(0.58, `Nobody got more of your likes than ${fan.author}: ${fan.count} this year.`);
  }

  const topQuarter = [...temporal.quarterly].sort((a, b) => b.totalEvents - a.totalEvents)[0];
  const totalQ = temporal.quarterly.reduce((s, q) => s + q.totalEvents, 0);
  if (topQuarter && totalQ >= 12) {
    const share = Math.round((topQuarter.totalEvents / totalQ) * 100);
    if (share >= 45) add(share >= 70 ? 0.82 : 0.5, `${share}% of ${your} activity this year happened from ${QUARTER_LABELS[topQuarter.quarter]}.`);
  }

  // Quiet years still have a first step.
  const start = created.filter((r) => r.createdAt).sort((a, b) => Date.parse(a.createdAt!) - Date.parse(b.createdAt!))[0];
  if (start && created.length <= 10) add(0.38, `${Your} first new repo of 2026 was ${start.name}, on ${fmt.format(new Date(start.createdAt!))}.`);

  if (!isOrg && profile.createdAt) {
    const joinYear = new Date(profile.createdAt).getUTCFullYear();
    if (joinYear === WRAPPED_YEAR) add(1, "You joined Hugging Face this year. Welcome to the Hub.");
    else if (joinYear <= 2021 && created.length > 0) add(0.52, `On the Hub since ${joinYear}, and still publishing new repos in 2026.`);
    else if (joinYear <= 2022) add(0.3, `You have been on the Hub since ${joinYear}.`);
  }

  return found
    .filter((f) => f.text.length <= 130)
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 4)
    .map((f) => f.text);
}

export function computeAnalyticsSummary(input: AnalyticsInput): AnalyticsSummary {
  const healthMap = new Map(input.sourceHealth.map((h) => [h.source, h]));
  const asOf = input.asOfDate ?? new Date();
  const isInterim = asOf.getTime() < Date.parse(YEAR_END_ISO);

  const modelsStatus = healthToStatus(healthMap, "models");
  const datasetsStatus = healthToStatus(healthMap, "datasets");
  const spacesStatus = healthToStatus(healthMap, "spaces");
  const likesStatus = healthToStatus(healthMap, "likesGiven");
  const papersStatus = healthToStatus(healthMap, "papers");
  const totalRepoStatus = combineStatuses([
    modelsStatus,
    datasetsStatus,
    spacesStatus,
  ]);

  const createdAll = [
    ...input.createdModels,
    ...input.createdDatasets,
    ...input.createdSpaces,
  ];
  const orgRepos = input.orgRepos ?? [];
  const ownRepos = [...createdAll, ...input.maintainedRepos];
  const allActiveRepos = [...ownRepos, ...orgRepos];
  const isOrg = input.profile.subjectType === "organization";

  const maintainedModelsCount = input.maintainedRepos.filter(
    (r) => r.kind === "model",
  ).length;
  const maintainedDatasetsCount = input.maintainedRepos.filter(
    (r) => r.kind === "dataset",
  ).length;
  const maintainedSpacesCount = input.maintainedRepos.filter(
    (r) => r.kind === "space",
  ).length;

  const likesOn2026Repos = createdAll.reduce((sum, r) => sum + r.likes, 0);
  const downloads30dOn2026Repos = createdAll.reduce(
    (sum, r) => sum + r.downloads,
    0,
  );
  const likesOnActiveLegacyRepos = input.maintainedRepos.reduce(
    (sum, r) => sum + r.likes,
    0,
  );
  const downloads30dOnActiveLegacyRepos = input.maintainedRepos.reduce(
    (sum, r) => sum + r.downloads,
    0,
  );

  const temporal = computeTemporalRhythm({
    createdModels: input.createdModels,
    createdDatasets: input.createdDatasets,
    createdSpaces: input.createdSpaces,
    maintainedRepos: input.maintainedRepos,
    orgRepos,
    likesGiven: input.likesGiven,
    papers: input.papers,
    actionTimes: input.actionTimes,
    orgWorkTimes: input.orgWorkCounts?.times,
    isOrg,
    timeZone: resolveTimeZone(input.timeZone),
  });

  const ecosystem = {
    ...buildEcosystemProfile({
      allActiveRepos,
      createdSpaces: input.createdSpaces,
      likesGiven: input.likesGiven,
      ownRepos,
      createdByKind: { model: input.createdModels.length, dataset: input.createdDatasets.length, space: input.createdSpaces.length },
      mine: new Set([input.profile.handle, ...(input.profile.orgs ?? [])].map((h) => h.toLowerCase())),
    }),
    // What the stack counts were computed over. `own` = new + kept alive, the
    // same total the Creations and Persona slides use; `inOrgs` = the org repos
    // whose details were read, out of orgWork2026 (created + maintained).
    reposAnalyzed: { own: createdAll.length + input.maintainedRepos.length, inOrgs: orgRepos.length },
  };

  const tier = classifyTier({
    profile: input.profile,
    totalCreated2026: createdAll.length,
    maintainedCount: input.maintainedRepos.length,
    likesGivenCount: input.likesGiven.length,
  });

  const deterministicArchetype = deriveDeterministicArchetype({
    profile: input.profile,
    tier,
    createdModels: input.createdModels.length,
    createdDatasets: input.createdDatasets.length,
    createdSpaces: input.createdSpaces.length,
    maintainedCount: input.maintainedRepos.length,
    likesGivenCount: input.likesGiven.length,
    papersCount: input.papers.length,
    ecosystem,
  });

  const unexpectedDiscoveries = buildUnexpectedDiscoveries({
    profile: input.profile,
    created: createdAll,
    maintained: input.maintainedRepos,
    ownRepos,
    orgWork: input.orgWorkCounts ?? { created: 0, maintained: 0 },
    social: input.social2026,
    temporal,
    ecosystem,
  });

  const metric = <T>(
    value: T,
    semantics: MetricValue<T>["semantics"],
    status: MetricStatus,
    label: string,
    note?: string,
  ): MetricValue<T> => ({ value, semantics, status, label, note });

  const freshMetric = hitMetric([...input.createdModels, ...input.createdDatasets, ...input.createdSpaces]);
  return {
    year: WRAPPED_YEAR,
    isInterim,
    periodStartIso: YEAR_START_ISO,
    periodEndIso: YEAR_END_ISO,
    asOfIso: asOf.toISOString(),
    tier,
    created2026: {
      models: metric(
        input.createdModels.length,
        "event_2026",
        modelsStatus,
        "Models launched in 2026",
      ),
      datasets: metric(
        input.createdDatasets.length,
        "event_2026",
        datasetsStatus,
        "Datasets launched in 2026",
      ),
      spaces: metric(
        input.createdSpaces.length,
        "event_2026",
        spacesStatus,
        "Spaces launched in 2026",
      ),
      total: metric(
        createdAll.length,
        "event_2026",
        totalRepoStatus,
        "Total new repositories in 2026",
      ),
    },
    maintained2026: {
      models: metric(
        maintainedModelsCount,
        "maintenance_2026",
        modelsStatus,
        "Pre-2026 models updated in 2026",
      ),
      datasets: metric(
        maintainedDatasetsCount,
        "maintenance_2026",
        datasetsStatus,
        "Pre-2026 datasets updated in 2026",
      ),
      spaces: metric(
        maintainedSpacesCount,
        "maintenance_2026",
        spacesStatus,
        "Pre-2026 spaces updated in 2026",
      ),
      total: metric(
        input.maintainedRepos.length,
        "maintenance_2026",
        totalRepoStatus,
        "Pre-2026 repositories maintained in 2026",
      ),
    },
    engagement: {
      likesGiven2026: metric(
        likesStatus === "available" ? input.likesGiven.length : null,
        likesStatus === "available" ? "event_2026" : "unavailable",
        likesStatus,
        "Likes given during 2026",
        likesStatus === "unsupported"
          ? "Not exposed by HF API for organizations."
          : undefined,
      ),
      likesOn2026Repos: metric(
        likesOn2026Repos,
        "snapshot_current",
        totalRepoStatus,
        "Current likes on 2026 creations",
        "Point-in-time cumulative snapshot on artifacts created in 2026.",
      ),
      downloads30dOn2026Repos: metric(
        downloads30dOn2026Repos,
        "rolling_30d",
        totalRepoStatus,
        "30-day rolling downloads (2026 creations)",
        "Hub API reports rolling 30-day downloads, not annual totals.",
      ),
      likesOnActiveLegacyRepos: metric(
        likesOnActiveLegacyRepos,
        "snapshot_current",
        totalRepoStatus,
        "Current likes on 2026-maintained legacy repos",
      ),
      downloads30dOnActiveLegacyRepos: metric(
        downloads30dOnActiveLegacyRepos,
        "rolling_30d",
        totalRepoStatus,
        "30-day rolling downloads on maintained legacy repos",
      ),
    },
    orgWork2026: input.orgWorkCounts ? { created: input.orgWorkCounts.created, maintained: input.orgWorkCounts.maintained } : {
      created: orgRepos.filter((r) => r.activityType === "created_2026").length,
      maintained: orgRepos.filter((r) => r.activityType !== "created_2026").length,
    },
    papers2026: metric(
      input.papers.length,
      "event_2026",
      papersStatus,
      "Verified 2026 papers",
    ),
    ...(input.social2026 ? { social2026: input.social2026 } : {}),
    ...(input.collections2026 == null
      ? {}
      : { collections2026: metric(input.collections2026, "event_2026", "available", "Public collections updated in 2026") }),
    ...(input.kernels2026 == null
      ? {}
      : { kernels2026: metric(input.kernels2026, "event_2026", "available", "Kernels published in 2026") }),
    highlights: {
      topModels: rankRepos(input.createdModels, freshMetric).slice(0, 5),
      topDatasets: rankRepos(input.createdDatasets, freshMetric).slice(0, 5),
      topSpaces: rankRepos(input.createdSpaces, freshMetric).slice(0, 5),
      maintainedRepos: rankRepos(input.maintainedRepos, hitMetric(input.maintainedRepos)).slice(0, 5),
      orgRepos: rankRepos(orgRepos, hitMetric(orgRepos)).slice(0, 5),
      papers: input.papers.slice(0, 6),
      recentLikesGiven: input.likesGiven.slice(0, 8),
    },
    temporal,
    ecosystem,
    unexpectedDiscoveries,
    deterministicArchetype,
  };
}
