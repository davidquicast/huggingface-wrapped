export const WRAPPED_YEAR = 2026 as const;
export const YEAR_START_ISO = "2026-01-01T00:00:00.000Z";
export const YEAR_END_ISO = "2027-01-01T00:00:00.000Z";
export const SCHEMA_VERSION = "2026.4.0";
export const ANALYTICS_VERSION = "2026.12.1";
export const AI_VERSION = "2026.10.0";
export const TEMPLATE_VERSION = "2026.12.3";

export type SubjectType = "user" | "organization";
export type RepoKind = "model" | "dataset" | "space";

export type TimeSemantics =
  | "event_2026"
  | "maintenance_2026"
  | "rolling_30d"
  | "snapshot_current"
  | "lifetime"
  | "unavailable";

export type MetricStatus =
  | "available"
  | "partial"
  | "unavailable"
  | "unsupported"
  | "failed";

export interface MetricValue<T> {
  value: T;
  semantics: TimeSemantics;
  status: MetricStatus;
  label: string;
  note?: string;
}

export interface SourceEndpointHealth {
  source: "overview" | "models" | "datasets" | "spaces" | "likesGiven" | "papers" | "activity" | "profile";
  status: "ok" | "partial" | "unavailable" | "unsupported" | "failed";
  itemsFetched: number;
  pagesFetched: number;
  truncated: boolean;
  message?: string;
}

export interface WrappedProfile {
  handle: string;
  displayName: string;
  subjectType: SubjectType;
  avatarUrl?: string;
  bio?: string;
  isPro?: boolean;
  /** Organizations the user belongs to (public membership). */
  orgs?: string[];
  isVerified?: boolean;
  createdAt?: string;
  followers: number | null;
  following: number | null;
  orgMembersCount: number | null;
  /** All-time totals the overview gives (undefined when the Hub does not say). */
  hubTotals?: { likes?: number; upvotes?: number; kernels?: number };
  lifetimeCounts: {
    models: number;
    datasets: number;
    spaces: number;
    papers: number;
  };
}

export interface RepoArtifact {
  id: string;
  name: string;
  author: string;
  kind: RepoKind;
  createdAt?: string;
  lastModified?: string;
  likes: number;
  downloads: number;
  pipelineTag?: string;
  libraryName?: string;
  sdk?: string;
  tags: string[];
  baseModels: string[];
  languages: string[];
  license?: string;
  private: boolean;
  activityType: "created_2026" | "maintained_2026";
  /** Set when the repo lives in an organization the person belongs to (credited via the activity feed). */
  viaOrg?: string;
}

export interface LikeEvent {
  createdAt: string;
  repoId: string;
  repoType: RepoKind | "unknown";
  repoAuthor: string;
}

export interface PaperArtifact {
  id: string;
  title: string;
  summary?: string;
  publishedAt: string;
  upvotes: number;
  thumbnailUrl?: string;
  link: string;
  relation: "submitted" | "authored" | "linked_repo" | "org";
  /** Org papers: the member who submitted it for the org. */
  /** Display name, the only one the Hub gives here: never print it as a handle. */
  submittedBy?: string;
}

/** Community side of the year: posts, articles, upvotes, org work. All public Hub data. */
export interface SocialSummary2026 {
  /** Always 0 for organizations: the Hub has no reliable count of members' posts. */
  postsWritten: number;
  totalPostsAllTime: number | null;
  reactionsGiven: number;
  articles: Array<{ slug: string; title: string; publishedAt: string; upvotes: number; link: string; /** Co-authors besides the person (optional). */ coauthors?: number }>;
  upvotesGiven: { paper: number; article: number; collection: number };
  collectionsTouched: number;
  communityScore: number | null;
  /** Users: repos they shipped/updated inside each of their orgs. */
  orgContributions: Array<{ org: string; repos: number; created: number }>;
  /** Orgs: members ranked by how many different org repos they published or updated this year (`actions`). */
  contributors: Array<{ user: string; actions: number }>;
  /** Distinct people who shipped (optional: else contributors.length). */
  contributorsTotal?: number;
}

export interface MonthlyCadence {
  monthIndex: number; // 0..11
  monthName: string;
  shortName: string;
  modelsCreated: number;
  datasetsCreated: number;
  spacesCreated: number;
  reposMaintained: number;
  likesGiven: number;
  /** Repos created / updated inside the person's orgs (optional). */
  orgWork?: number;
  /** Other hands-on moments: commits, posts, upvotes, collections (one per target per day). */
  otherActions?: number;
  totalEvents: number;
}

export interface ChronotypeProfile {
  id: "dawn_compiler" | "meridian_architect" | "twilight_sculptor" | "nocturnal_alchemist";
  title: string;
  subtitle: string;
  windowLabel: string;
}

export interface MilestoneItem {
  kind: "model" | "dataset" | "space" | "like" | "paper" | "maintenance";
  title: string;
  dateIso: string;
  subtitle: string;
  url?: string;
}

export interface TemporalRhythm {
  monthly: MonthlyCadence[];
  quarterly: Array<{ quarter: "Q1" | "Q2" | "Q3" | "Q4"; totalEvents: number }>;
  busiestMonth: { monthName: string; count: number } | null;
  activeMonthsCount: number;
  weekdayEvents: number;
  weekendEvents: number;
  weekendSharePct: number | null;
  /** Peak hour of day in the viewer's time zone. */
  peakLocalHour: number | null;
  /** 24 buckets, viewer's local hour of day. */
  hourHistogram: number[];
  /** 7 buckets, Sunday = 0, viewer's local weekday. */
  weekdayHistogram: number[];
  timeZone: string;
  chronotype: ChronotypeProfile | null;
  firstMilestone2026: MilestoneItem | null;
  latestMilestone2026: MilestoneItem | null;
}

export interface EcosystemProfile {
  /**
   * Repos the counts below were computed over (optional). `own` is
   * created2026 + maintained2026; `inOrgs` is the most popular part of orgWork2026.
   */
  reposAnalyzed?: { own: number; inOrgs: number };
  topTasks: Array<{ tag: string; count: number }>;
  topLibraries: Array<{ name: string; count: number }>;
  spaceSdks: Array<{ sdk: string; count: number }>;
  /** Top 4 by repos. The real number is `baseModelsTotal` (optional). */
  baseModels: Array<{ modelId: string; count: number }>;
  baseModelsTotal?: number;
  /** Top 8 by repos, only codes with a readable name. The real number of languages is `languagesTotal`. */
  languages: Array<{ code: string; count: number }>;
  /** Distinct languages over all repos read (optional). */
  languagesTotal?: number;
  licenses: Array<{ name: string; count: number }>;
  distinctiveTags: Array<{ tag: string; count: number }>;
  topCreatorsLiked: Array<{ author: string; count: number }>;
  likesGivenByType: {
    model: number;
    dataset: number;
    space: number;
    unknown: number;
  };
  modalityFocus: string;
  /** Distinct builders liked, without the person and their orgs (topCreatorsLiked stops at 9). Optional. */
  creatorsLikedTotal?: number;
  /** The task that really dominates the year (3+ repos and a quarter of them), or null when none does. Optional. */
  homeTurf?: string | null;
  /** Own 2026 repos about each persona theme (see huggy-catalog). Optional. */
  signalRepos?: Record<string, number>;
}

export type UserTier =
  | "prolific_builder"
  | "focused_creator"
  | "legacy_maintainer"
  | "community_curator"
  | "new_explorer"
  | "organization_chronicle";

export interface AnalyticsSummary {
  year: number;
  isInterim: boolean;
  periodStartIso: string;
  periodEndIso: string;
  asOfIso: string;
  tier: UserTier;
  created2026: {
    models: MetricValue<number>;
    datasets: MetricValue<number>;
    spaces: MetricValue<number>;
    total: MetricValue<number>;
  };
  maintained2026: {
    models: MetricValue<number>;
    datasets: MetricValue<number>;
    spaces: MetricValue<number>;
    total: MetricValue<number>;
  };
  engagement: {
    likesGiven2026: MetricValue<number | null>;
    likesOn2026Repos: MetricValue<number>;
    downloads30dOn2026Repos: MetricValue<number>;
    likesOnActiveLegacyRepos: MetricValue<number>;
    downloads30dOnActiveLegacyRepos: MetricValue<number>;
  };
  /**
   * Repos created / updated in 2026 inside the person's orgs (from the activity
   * feed). NOT included in created2026 / maintained2026, which
   * count only the subject's own namespace, like their Hub profile.
   * Optional.
   */
  orgWork2026?: { created: number; maintained: number };
  papers2026: MetricValue<number>;
  /** Public collections curated in 2026. Optional. */
  collections2026?: MetricValue<number>;
  /** Kernels published in 2026 (not in created2026). Optional. */
  kernels2026?: MetricValue<number>;
  /** Optional. */
  social2026?: SocialSummary2026;
  highlights: {
    topModels: RepoArtifact[];
    topDatasets: RepoArtifact[];
    topSpaces: RepoArtifact[];
    maintainedRepos: RepoArtifact[];
    /** Top repos made inside orgs (optional). */
    orgRepos?: RepoArtifact[];
    papers: PaperArtifact[];
    recentLikesGiven: LikeEvent[];
  };
  temporal: TemporalRhythm;
  ecosystem: EcosystemProfile;
  unexpectedDiscoveries: string[];
  deterministicArchetype: {
    title: string;
    subtitle: string;
    emblem: ArchetypeEmblem;
  };
}

export type ArchetypeEmblem =
  | "constellation"
  | "prism"
  | "reactor"
  | "loom"
  | "compass"
  | "beacon";

/** The lines a model writes. Everything else is computed. */
export const VOICE_FIELDS = ["archetypeTitle", "openingHook", "playfulNote", "closingMotto"] as const;
export type VoiceField = (typeof VOICE_FIELDS)[number];

export interface AiNarrative {
  archetypeTitle: string;
  archetypeSubtitle: string;
  archetypeEmblem: ArchetypeEmblem;
  openingHook: string;
  craftObservation: string;
  hiddenDiscovery: string;
  playfulNote: string;
  closingMotto: string;
  shareCaption: string;
  superpowers?: string[];
  projectSpotlightNote?: string;
  rhythmNote?: string;
  communityNote?: string;
  /** Anything other than "deterministic_fallback" was written by the model. */
  source: "ai" | "deterministic_fallback";
  modelId?: string;
  billedTo?: string;
  /** Repo names said in the lines the model wrote. */
  mentions?: string[];
}

export type StoryChapterKind =
  | "intro"
  | "creations"
  | "spotlight"
  | "stack"
  | "rhythm"
  | "community"
  | "papers"
  | "discovery"
  | "persona"
  | "finale"
  /** Articles, posts, upvotes and collections (users and orgs). */
  | "voice"
  /** Organizations: the members who did the work. */
  | "crew"
  /** Personal Wrapped: the Hub Twin, fetched client-side from /api/twin. */
  | "twin"
  /** "Your 2027": the closing line and what the account carries into next year. */
  | "ahead";

export interface StoryChapter {
  id: string;
  index: number;
  kind: StoryChapterKind;
  /** Palette key the slide is painted with (see design tokens). */
  palette: PaletteKey;
  /** Huggy illustration id for this chapter. */
  huggy: string;
}

export type PaletteKey =
  | "lemon"
  | "ultramarine"
  | "bubblegum"
  | "mint"
  | "tangerine"
  | "lilac"
  | "ink";

export type ShareCardFormat = "portrait" | "story" | "square";

export interface WrappedReport {
  id: string;
  year: number;
  subjectType: SubjectType;
  profile: WrappedProfile;
  analytics: AnalyticsSummary;
  narrative: AiNarrative;
  chapters: StoryChapter[];
  sourceHealth: SourceEndpointHealth[];
  sourceFingerprint: string;
  narrativeFingerprint?: string;
  /** Versions that produced the report (wrapped-cache BUILD_TAG). */
  buildTag?: string;
  timeZone?: string;
  generatedAt: string;
  cached: boolean;
  gallerySynced: boolean;
  /** Test-only preview of someone else's Wrapped (never published, no Twin). Set by /api/preview only. */
  preview?: boolean;
  /** Set when this card may not go on the wall (org cards: public members only). */
  wallBlocked?: "not_org_member";
  /** @deprecated never sent to clients any more. */
  galleryDatasetId?: string;
}

export interface AuthSession {
  username: string;
  displayName: string;
  avatarUrl?: string;
  authMethod: "hf_oauth" | "hf_token";
  issuedAt: number;
  expiresAt: number;
}
