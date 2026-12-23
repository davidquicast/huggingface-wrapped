import { describe, expect, it } from "vitest";
import { computeAnalyticsSummary } from "@/domain/analytics";
import { HUGGIES, selectChapterHuggy } from "@/domain/huggy-catalog";
import { buildDeterministicNarrative, composeAdaptiveChapters, hasVoiceChapter } from "@/domain/story-composer";
import type { RepoArtifact, SocialSummary2026, SourceEndpointHealth, StoryChapterKind, WrappedProfile } from "@/domain/types";

const OK: SourceEndpointHealth[] = (["overview", "models", "datasets", "spaces", "likesGiven", "papers"] as const).map((source) => ({
  source, status: "ok", itemsFetched: 1, pagesFetched: 1, truncated: false,
}));
const user: WrappedProfile = {
  handle: "voice-of-the-hub", displayName: "Voice", subjectType: "user", followers: 0, following: 0,
  orgMembersCount: null, lifetimeCounts: { models: 1, datasets: 0, spaces: 0, papers: 0 },
};
const org: WrappedProfile = { ...user, handle: "acme-lab", displayName: "Acme Lab", subjectType: "organization", orgMembersCount: 12 };
const repo = (over: Partial<RepoArtifact>): RepoArtifact => ({
  id: "voice-of-the-hub/x", name: "x", author: "voice-of-the-hub", kind: "model", likes: 0, downloads: 0, tags: [],
  baseModels: [], languages: [], private: false, activityType: "created_2026", createdAt: "2026-05-01T10:00:00Z", ...over,
});
const social = (over: Partial<SocialSummary2026>): SocialSummary2026 => ({
  postsWritten: 0, totalPostsAllTime: null, reactionsGiven: 0, articles: [], upvotesGiven: { paper: 0, article: 0, collection: 0 },
  collectionsTouched: 0, communityScore: null, orgContributions: [], contributors: [], ...over,
});
const summary = (profile: WrappedProfile, social2026?: SocialSummary2026) =>
  computeAnalyticsSummary({
    profile, createdModels: [repo({})], createdDatasets: [], createdSpaces: [], maintainedRepos: [],
    likesGiven: [], papers: [], sourceHealth: OK, timeZone: "UTC", social2026,
  });
const chaptersOf = (profile: WrappedProfile, social2026?: SocialSummary2026) => {
  const a = summary(profile, social2026);
  return composeAdaptiveChapters(profile, a, buildDeterministicNarrative(profile, a));
};
const kinds = (c: { kind: StoryChapterKind }[]) => c.map((x) => x.kind);

describe("New chapters: voice, crew, twin", () => {
  it("adds the voice chapter only when there is something to say", () => {
    expect(kinds(chaptersOf(user))).not.toContain("voice");
    expect(kinds(chaptersOf(user, social({ upvotesGiven: { paper: 1, article: 0, collection: 0 } })))).not.toContain("voice");
    const withArticle = social({ articles: [{ slug: "a", title: "A", publishedAt: "2026-02-01T00:00:00Z", upvotes: 1, link: "https://huggingface.co/blog/a" }] });
    expect(kinds(chaptersOf(user, withArticle))).toContain("voice");
    expect(hasVoiceChapter(summary(user, social({ upvotesGiven: { paper: 2, article: 1, collection: 0 } })))).toBe(true);
  });

  it("gives organizations a crew chapter (2+ members) and never a twin", () => {
    const k = kinds(chaptersOf(org, social({ contributors: [{ user: "a", actions: 3 }, { user: "b", actions: 1 }] })));
    expect(k).toContain("crew");
    expect(k).not.toContain("twin");
    expect(kinds(chaptersOf(org, social({ contributors: [{ user: "a", actions: 3 }] })))).not.toContain("crew");
  });

  it("puts the twin right before the persona for people", () => {
    const k = kinds(chaptersOf(user));
    expect(k.indexOf("twin")).toBe(k.indexOf("persona") - 1);
    expect(k.slice(-3)).toEqual(["persona", "ahead", "finale"]);
  });

  it("never paints neighbours alike, with or without the twin chapter", () => {
    for (const handle of ["voice-of-the-hub", "alice", "bob-builds", "zed", "Some-One", "x1", "night-owl-99"]) {
      const s = social({ postsWritten: 3, orgContributions: [{ org: "o", repos: 1, created: 1 }] });
      const full = chaptersOf({ ...user, handle }, s);
      const without = full.filter((c) => c.kind !== "twin");
      for (const list of [full, without]) {
        for (let i = 1; i < list.length; i++) expect(list[i]!.palette, `${handle} ${list[i]!.kind}`).not.toBe(list[i - 1]!.palette);
      }
    }
  });

  it("casts the right Huggies for the new chapters", () => {
    const a = summary(user, social({ postsWritten: 1 }));
    expect(selectChapterHuggy("twin", user, a).id).toBe(HUGGIES.hubTwin.id);
    expect(selectChapterHuggy("voice", user, a).id).toBe(HUGGIES.columnist.id);
    expect(selectChapterHuggy("crew", org, summary(org)).id).toBe(HUGGIES.teamPlayer.id);
  });
});
