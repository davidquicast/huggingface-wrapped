import { describe, expect, it } from "vitest";
import { scriptFor } from "@/components/story/Interlude";
import { computeAnalyticsSummary } from "@/domain/analytics";
import { canGuessHit } from "@/domain/hits";
import type { RepoArtifact, StoryChapter, WrappedProfile, WrappedReport } from "@/domain/types";

const profile: WrappedProfile = {
  handle: "alice",
  displayName: "alice",
  subjectType: "user",
  followers: 0,
  following: 0,
  orgMembersCount: null,
  createdAt: "2022-03-04T00:00:00Z",
  lifetimeCounts: { models: 3, datasets: 0, spaces: 0, papers: 0 },
};

const repo = (name: string, likes: number, month: string): RepoArtifact => ({
  id: `alice/${name}`,
  name,
  author: "alice",
  kind: "model",
  likes,
  downloads: 0,
  tags: [],
  baseModels: [],
  languages: [],
  private: false,
  activityType: "created_2026",
  createdAt: `2026-${month}-01T12:00:00Z`,
});

function reportFor(models: RepoArtifact[]): WrappedReport {
  const analytics = computeAnalyticsSummary({ profile, createdModels: models, createdDatasets: [], createdSpaces: [], maintainedRepos: [], likesGiven: [], papers: [], sourceHealth: [], timeZone: "UTC" });
  return { subjectType: "user", profile, analytics, narrative: {} } as unknown as WrappedReport;
}

const scene = (report: WrappedReport, kind: string) => JSON.stringify(scriptFor(report, { kind, huggy: "hacker", palette: "ink" } as unknown as StoryChapter));

describe("transitions never give the next answer away", () => {
  const report = reportFor([repo("winner-repo", 4321, "03"), repo("second-repo", 20, "03"), repo("third-repo", 5, "08")]);

  it("names no repo and no figure before asking which one did best", () => {
    expect(canGuessHit(report.analytics)).toBe(true);
    const s = scene(report, "spotlight");
    for (const x of ["winner-repo", "second-repo", "third-repo", "4321"]) expect(s).not.toContain(x);
  });

  it("names no month before asking for the busiest one", () => {
    const s = scene(report, "rhythm");
    for (const m of report.analytics.temporal.monthly) expect(s).not.toContain(m.monthName);
  });

  it("does not show the prediction before its own slide", () => {
    const line = "In 2027, you sleep more.";
    expect(scene({ ...report, narrative: { closingMotto: line } } as unknown as WrappedReport, "ahead")).not.toContain(line);
  });

  it("does not say guess when there is nothing to guess", () => {
    expect(canGuessHit(reportFor([repo("only-one", 9, "03")]).analytics)).toBe(false);
    expect(scene(reportFor([repo("only-one", 9, "03")]), "spotlight")).not.toContain("Guess");
  });
});
