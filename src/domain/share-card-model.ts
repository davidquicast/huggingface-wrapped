import { huggyFile, personaVibe, selectPersonaHuggy } from "./huggy-catalog";
import type { AnalyticsSummary, PaletteKey, WrappedReport } from "./types";
import { rankHits } from "./hits";

export interface CardStat {
  value: string;
  /** Set next to the value, smaller: what they published inside their orgs. */
  extra?: string;
  label: string;
}

export interface ShareCardModel {
  handle: string;
  displayName: string;
  subjectType: "user" | "organization";
  isPro: boolean;
  avatarUrl?: string;
  /** Official Huggy persona name, as on the home page's cast shelf. */
  personaTitle: string;
  /** The AI's personal nickname ("your vibe"), or null when there is none. */
  personaVibe: string | null;
  personaHuggyFile: string;
  palette: PaletteKey;
  /** Public activity per month, January first (the strokes on the medal). */
  months: number[];
  yearLabel: string;
  stats: CardStat[];
  /** `fresh`: created in 2026; otherwise an older repo kept alive this year. */
  hit: { name: string; kindLabel: string; fresh?: boolean } | null;
  superpowers: string[];
  prediction: string;
}

export function compactNumber(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1).replace(/\.0$/, "")}M`;
  if (n >= 10_000) return `${Math.round(n / 1000)}K`;
  if (n >= 1_000) return `${(n / 1000).toFixed(1).replace(/\.0$/, "")}K`;
  return String(n);
}

const KIND_LABEL = { model: "Model", dataset: "Dataset", space: "Space" } as const;

/** Picks the three most meaningful numbers for this account. Never pads with zeros. */
export function pickCardStats(report: WrappedReport): CardStat[] {
  const a = report.analytics;
  const out: CardStat[] = [];
  const push = (cond: boolean, value: string, label: string, extra?: string) => {
    if (cond && out.length < 3) out.push(extra ? { value, label, extra } : { value, label });
  };
  const created = a.created2026.total.value;
  // Repos published inside orgs, all orgs together: for many people that is where the year went.
  const inOrgs = report.subjectType === "user" ? (a.orgWork2026?.created ?? 0) : 0;
  const likes = a.engagement.likesGiven2026.value ?? 0;
  const langs = a.ecosystem.languagesTotal ?? a.ecosystem.languages.length;
  // Full years since sign-up, not calendar years.
  const joined = Date.parse(report.profile.createdAt ?? "");
  const years = Number.isNaN(joined) ? 0 : Math.floor((Date.parse(a.asOfIso) - joined) / (365.25 * 86_400_000));

  if (created > 0 && inOrgs > 0) push(true, compactNumber(created), "new repos + in orgs", `+${compactNumber(inOrgs)}`);
  else if (inOrgs > 0) push(true, compactNumber(inOrgs), inOrgs === 1 ? "new repo in orgs" : "new repos in orgs");
  else push(created > 0, compactNumber(created), created === 1 ? "new repo" : "new repos");
  push(a.papers2026.value > 0, String(a.papers2026.value), a.papers2026.value === 1 ? "paper" : "papers");
  push(likes > 0, compactNumber(likes), likes === 1 ? "like given" : "likes given");
  push(
    a.engagement.likesOn2026Repos.value > 0,
    compactNumber(a.engagement.likesOn2026Repos.value),
    "likes on new repos",
  );
  push(langs >= 2, String(langs), "languages");
  push(
    a.maintained2026.total.value > 0,
    String(a.maintained2026.total.value),
    a.maintained2026.total.value === 1 ? "repo kept alive" : "repos kept alive",
  );
  push(a.temporal.activeMonthsCount > 0, String(a.temporal.activeMonthsCount), a.temporal.activeMonthsCount === 1 ? "active month" : "active months");
  push(years >= 1, String(years), years === 1 ? "year on the Hub" : "years on the Hub");
  push(true, String(report.profile.lifetimeCounts.models + report.profile.lifetimeCounts.datasets + report.profile.lifetimeCounts.spaces), "public repos");
  return out;
}

export function buildShareCardModel(report: WrappedReport): ShareCardModel {
  const a = report.analytics;
  const persona = selectPersonaHuggy(report.profile, a);
  const top = rankHits(a)[0] ?? null;
  return {
    handle: report.profile.handle,
    displayName: report.profile.displayName,
    subjectType: report.subjectType,
    isPro: Boolean(report.profile.isPro),
    avatarUrl: report.profile.avatarUrl,
    personaTitle: persona.name,
    personaVibe: personaVibe(report.narrative.archetypeTitle, persona),
    personaHuggyFile: huggyFile(persona),
    palette: persona.palette,
    months: a.temporal.monthly.map((m) => m.totalEvents),
    yearLabel: a.isInterim ? "2026 so far" : "2026",
    stats: pickCardStats(report),
    hit: top ? { name: top.name, kindLabel: KIND_LABEL[top.kind], fresh: top.activityType !== "maintained_2026" } : null,
    superpowers: (report.narrative.superpowers ?? []).slice(0, 3),
    prediction: report.narrative.closingMotto,
  };
}
