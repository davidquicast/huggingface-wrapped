import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { computeAnalyticsSummary } from "@/domain/analytics";
import { ALL_HUGGIES, huggyFile, selectChapterHuggy, selectPersonaHuggy, unlockedHuggies } from "@/domain/huggy-catalog";
import type { RepoArtifact, SocialSummary2026, SourceEndpointHealth, WrappedProfile } from "@/domain/types";

const OK: SourceEndpointHealth[] = (["overview", "models", "datasets", "spaces", "likesGiven", "papers"] as const).map((source) => ({
  source, status: "ok", itemsFetched: 1, pagesFetched: 1, truncated: false,
}));
const profile: WrappedProfile = {
  handle: "someone", displayName: "Someone", subjectType: "user", followers: 0, following: 0,
  orgMembersCount: null, lifetimeCounts: { models: 0, datasets: 0, spaces: 0, papers: 0 },
};
const repo = (over: Partial<RepoArtifact>): RepoArtifact => ({
  id: "someone/x", name: "x", author: "someone", kind: "model", likes: 0, downloads: 0, tags: [],
  baseModels: [], languages: [], private: false, activityType: "created_2026", createdAt: "2026-05-01T10:00:00Z", ...over,
});
const summary = (models: RepoArtifact[], collections2026?: number, social2026?: SocialSummary2026) =>
  computeAnalyticsSummary({
    profile, createdModels: models, createdDatasets: [], createdSpaces: [], maintainedRepos: [],
    likesGiven: [], papers: [], sourceHealth: OK, timeZone: "UTC", collections2026, social2026,
  });
const social = (over: Partial<SocialSummary2026>): SocialSummary2026 => ({
  postsWritten: 0, totalPostsAllTime: null, reactionsGiven: 0, articles: [], upvotesGiven: { paper: 0, article: 0, collection: 0 },
  collectionsTouched: 0, communityScore: null, orgContributions: [], contributors: [], ...over,
});

describe("The 50-Huggy cast", () => {
  it("has exactly 50 unique ids, each with its drawing", () => {
    const ids = ALL_HUGGIES.map((h) => h.id);
    expect(ids).toHaveLength(50);
    expect(new Set(ids).size).toBe(50);
    expect(ALL_HUGGIES.filter((h) => h.role === "persona")).toHaveLength(35);
    for (const h of ALL_HUGGIES) expect(existsSync(`public${huggyFile(h)}`), h.id).toBe(true);
  });

  it.each([
    ["kernel-speedster", "triton-flash-attention-kernels"],
    ["harness-pilot", "swe-bench-trajectories-coder"],
    ["rl-coach", "grpo-math-verifiers"],
    ["world-builder", "image-to-3d-gaussian-splat"],
    ["video-director", "ltx-video-text-to-video-lora"],
    ["doc-archivist", "receipt-ocr-layout"],
  ])("routes %s from its repo signals", (id, name) => {
    const a = summary([repo({ id: `someone/${name}`, name }), repo({ id: `someone/${name}-2`, name: `${name}-2` })]);
    expect(selectPersonaHuggy(profile, a).id).toBe(id);
  });

  it("names curators who mostly made collections", () => {
    expect(selectPersonaHuggy(profile, summary([], 4)).id).toBe("collection-curator");
    expect(selectPersonaHuggy(profile, summary([], undefined)).id).not.toBe("collection-curator");
  });

  it("gives popular accounts the Magnet in the community chapter", () => {
    const a = summary([]);
    expect(selectChapterHuggy("community", { ...profile, followers: 120 }, a).id).toBe("follower-magnet");
    expect(unlockedHuggies(profile, a).has("share-messenger")).toBe(true);
  });

  it("credits writers, scouts and people who ship inside their orgs", () => {
    const article = { slug: "a", title: "A", publishedAt: "2026-03-01T00:00:00Z", upvotes: 1, link: "x" };
    expect(selectPersonaHuggy(profile, summary([], undefined, social({ articles: [article] }))).id).toBe("columnist");
    expect(selectPersonaHuggy(profile, summary([], undefined, social({ upvotesGiven: { paper: 20, article: 0, collection: 0 } }))).id).toBe("paper-scout");
    const orgRepo = repo({ id: "lab/thing", name: "thing", author: "lab", viaOrg: "lab" });
    const a = summary([orgRepo], undefined, social({ orgContributions: [{ org: "lab", repos: 1, created: 1 }] }));
    expect(selectPersonaHuggy(profile, a).id).toBe("team-player");
    expect(unlockedHuggies(profile, a).has("team-player")).toBe(true);
  });
});
