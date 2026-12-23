import type { AnalyticsSummary, RepoArtifact } from "./types";

export type HitMetric = "likes" | "downloads";

/**
 * What decides the hit of the year. Likes, because a person gives them one by
 * one and every repo type has them (Spaces have no downloads). When no repo has
 * reached 3 likes they say too little, and downloads of the last 30 days decide.
 * On a full tie, the one launched first.
 */
export function hitMetric(repos: RepoArtifact[]): HitMetric {
  return repos.some((r) => r.likes >= 3) || repos.every((r) => r.downloads === 0) ? "likes" : "downloads";
}

const other = (m: HitMetric): HitMetric => (m === "likes" ? "downloads" : "likes");

export function byHit(metric: HitMetric) {
  return (x: RepoArtifact, y: RepoArtifact) =>
    y[metric] - x[metric] ||
    y[other(metric)] - x[other(metric)] ||
    (x.createdAt ?? "").localeCompare(y.createdAt ?? "") ||
    x.name.localeCompare(y.name);
}

function pool(a: AnalyticsSummary): RepoArtifact[] {
  const fresh = [...a.highlights.topModels, ...a.highlights.topSpaces, ...a.highlights.topDatasets];
  return fresh.length ? fresh : a.highlights.maintainedRepos;
}

/** The repos that did best this year. Single source for the Spotlight slide, the notes and the share card. */
export function rankHits(a: AnalyticsSummary, limit = 3): RepoArtifact[] {
  const repos = pool(a);
  const metric = hitMetric(repos);
  // The Hub publishes no downloads for Spaces: they cannot be ranked by them.
  return repos.filter((r) => metric === "likes" || r.kind !== "space").sort(byHit(metric)).slice(0, limit);
}

export const hitMetricOf = (a: AnalyticsSummary): HitMetric => hitMetric(pool(a));

/** Whether "which one did best?" is a real question: two or more repos and at least one behind the best. */
export function canGuessHit(a: AnalyticsSummary): boolean {
  const ranked = rankHits(a);
  const metric = hitMetricOf(a);
  return ranked.length > 1 && ranked[0]![metric] > ranked[ranked.length - 1]![metric];
}
