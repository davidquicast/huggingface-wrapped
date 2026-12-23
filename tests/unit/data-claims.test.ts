import { afterEach, describe, expect, it, vi } from "vitest";
import { buildChronotype, computeAnalyticsSummary } from "@/domain/analytics";
import { HUGGIES, countSignalRepos, personaVibe, selectPersonaHuggy } from "@/domain/huggy-catalog";
import { personaEvidence } from "@/components/story/slides/persona-evidence";
import { rankHits } from "@/domain/hits";
import { pickCardStats } from "@/domain/share-card-model";
import { buildDeterministicNarrative, composeAdaptiveChapters } from "@/domain/story-composer";
import type { RepoArtifact, SourceEndpointHealth, WrappedProfile, WrappedReport } from "@/domain/types";
import { NARRATIVE_LIMITS } from "@/infrastructure/ai/personalizer";
import { extractHub2026Activity, normalizeRepo } from "@/infrastructure/hf-hub/client";
import { absoluteAvatar } from "@/infrastructure/hf-hub/avatar";

const OK: SourceEndpointHealth[] = (["overview", "models", "datasets", "spaces", "likesGiven", "papers"] as const).map((source) => ({
  source, status: "ok", itemsFetched: 1, pagesFetched: 1, truncated: false,
}));
const user: WrappedProfile = {
  handle: "ada", displayName: "Ada", subjectType: "user", followers: 1, following: 1, orgs: ["lab"],
  orgMembersCount: null, lifetimeCounts: { models: 1, datasets: 0, spaces: 0, papers: 0 }, createdAt: "2023-12-20T00:00:00Z",
};
const repo = (i: number, over: Partial<RepoArtifact> = {}): RepoArtifact => ({
  id: `ada/r${i}`, name: `r${i}`, author: "ada", kind: "model", likes: 0, downloads: 0, tags: [], baseModels: [], languages: [],
  private: false, activityType: "created_2026", createdAt: `2026-0${1 + (i % 9)}-1${i % 9}T10:00:00Z`, ...over,
});
type Input = Parameters<typeof computeAnalyticsSummary>[0];
const analyse = (over: Partial<Input> = {}) =>
  computeAnalyticsSummary({
    profile: user, createdModels: [], createdDatasets: [], createdSpaces: [], maintainedRepos: [], likesGiven: [], papers: [],
    sourceHealth: OK, asOfDate: new Date("2026-12-20T00:00:00Z"), ...over,
  });
const like = (author: string, i: number) => ({ createdAt: `2026-05-0${1 + (i % 9)}T10:00:00Z`, repoId: `${author}/x${i}`, repoType: "model" as const, repoAuthor: author });

describe("claims need evidence", () => {
  it("calls a base model a favorite only when it repeats and leads", () => {
    const one = analyse({ createdModels: [repo(1, { baseModels: ["org/base"] }), repo(2), repo(3)] });
    expect(one.unexpectedDiscoveries.join(" ")).not.toContain("org/base");
    const three = analyse({ createdModels: [1, 2, 3].map((i) => repo(i, { baseModels: ["org/base"] })) });
    expect(three.unexpectedDiscoveries).toContain("3 of your repos build on org/base. That is what a favorite looks like.");
    const tie = analyse({ createdModels: [1, 2, 3, 4, 5, 6].map((i) => repo(i, { baseModels: [i % 2 ? "org/a" : "org/b"] })) });
    expect(tie.unexpectedDiscoveries.join(" ")).not.toContain("favorite");
  });

  it("names a home turf only when the task dominates, never 'other'", () => {
    const few = analyse({ createdModels: [repo(0, { pipelineTag: "text-classification" }), ...Array.from({ length: 20 }, (_, i) => repo(i + 1))] });
    expect(few.ecosystem.homeTurf).toBeNull();
    const other = analyse({ createdModels: [1, 2, 3, 4].map((i) => repo(i, { pipelineTag: "other" })) });
    expect(other.ecosystem.homeTurf).toBeNull();
    expect(buildDeterministicNarrative(user, other).craftObservation).not.toMatch(/other/);
    expect(analyse({ createdModels: [1, 2, 3, 4].map((i) => repo(i, { pipelineTag: "text-generation" })) }).ecosystem.homeTurf).toBe("text-generation");
  });

  it("reports the real number of languages, not the eight it lists", () => {
    const languages = ["aai", "aak", "en", "es", "fr", "de", "it", "pt", "ja", "ko", "zz1", "zz2"];
    const a = analyse({ createdDatasets: [repo(1, { kind: "dataset", languages })] });
    expect(a.ecosystem.languages).toHaveLength(8);
    expect(a.ecosystem.languagesTotal).toBe(12);
    expect(a.ecosystem.languages.map((l) => l.code)).not.toContain("aai");
    expect(a.unexpectedDiscoveries[0]).toContain("12 languages");
  });

  it("counts liked builders without yourself and your orgs", () => {
    const a = analyse({ likesGiven: [like("ada", 1), like("lab", 2), like("x", 3), like("X", 4), like("y", 5), like("community", 6)] });
    expect(a.ecosystem.creatorsLikedTotal).toBe(2);
  });

  it("gives a theme persona only with enough repos, and matches whole words", () => {
    expect(countSignalRepos([repo(1, { name: "internal-storage-schema" }), repo(2, { tags: ["base_model:quantized:x/coder-vision"] })])).toEqual({ edge: 1 });
    const thin = analyse({ createdDatasets: Array.from({ length: 20 }, (_, i) => repo(i, { kind: "dataset", name: i < 2 ? `agent-${i}` : `d${i}` })) });
    expect(selectPersonaHuggy({ ...user, bio: "agents, mcp" }, thin).id).toBe("data-alchemist");
    const solid = analyse({ createdDatasets: Array.from({ length: 20 }, (_, i) => repo(i, { kind: "dataset", name: i < 6 ? `agent-${i}` : `d${i}`, likes: i < 6 ? 3 : 0 })) });
    expect(selectPersonaHuggy(user, solid).id).toBe("agent-conductor");
  });

  it("keeps date-only articles out of the hours and on their own day", () => {
    const a = analyse({ timeZone: "America/Lima", actionTimes: ["2026-06-01T00:00:00.774Z"] });
    expect(a.temporal.hourHistogram.reduce((s, n) => s + n, 0)).toBe(0);
    expect(a.temporal.monthly[5]!.totalEvents).toBe(1);
  });

  it("names the time of day from a stretch that holds the peak hour, or not at all", () => {
    const hist = (o: Record<number, number>) => Array.from({ length: 24 }, (_, h) => o[h] ?? 0);
    expect(buildChronotype(hist({ 9: 3, 10: 9, 11: 5, 14: 6, 15: 4 }), false)).toMatchObject({ id: "meridian_architect", windowLabel: "9 am – 4 pm" });
    expect(buildChronotype(hist({ 22: 4, 23: 6, 0: 5, 2: 3 }), false)).toMatchObject({ id: "nocturnal_alchemist" });
    // Two shifts: mornings hold more, but the single busiest hour is 19 h.
    expect(buildChronotype(hist({ 6: 5, 7: 5, 8: 5, 9: 5, 19: 8 }), false)).toBeNull();
    expect(buildChronotype(hist({ 12: 7 }), false)).toBeNull();
  });

  it("uses one total on every slide: new + kept alive, org work apart", () => {
    const rl = (i: number, over: Partial<RepoArtifact> = {}) => repo(i, { name: `grpo-${i}`, id: `ada/grpo-${i}`, tags: ["grpo"], ...over });
    const a = analyse({
      createdModels: [rl(1), rl(2), rl(3), repo(4)],
      maintainedRepos: [rl(5, { activityType: "maintained_2026", createdAt: "2025-01-01T00:00:00Z", lastModified: "2026-03-01T00:00:00Z" })],
      orgRepos: [repo(6, { id: "lab/x", author: "lab" })],
      orgWorkCounts: { created: 19, maintained: 3 },
    });
    expect(a.ecosystem.reposAnalyzed).toEqual({ own: a.created2026.total.value + a.maintained2026.total.value, inOrgs: 1 });
    expect(a.orgWork2026).toEqual({ created: 19, maintained: 3 });
    expect(personaEvidence(user, a, "rl-coach")?.text).toBe("4 of your 5 repos (4 new, 1 kept alive) point to reinforcement learning.");
  });

  it("says 'a bit of everything' only when no kind of repo dominates", () => {
    const spaces = Array.from({ length: 9 }, (_, i) => repo(i + 1, { kind: "space" }));
    for (let i = 0; i < 30; i++) {
      const who = { ...user, handle: `person-${i}` };
      const a = analyse({ profile: who, createdSpaces: spaces, createdModels: [repo(10)], createdDatasets: [repo(11, { kind: "dataset" })] });
      expect(buildDeterministicNarrative(who, a).craftObservation).not.toContain("a bit of everything");
    }
  });

  it("never prints another persona's name as the nickname", () => {
    expect(personaVibe(HUGGIES.columnist.name, HUGGIES.rlCoach)).toBeNull();
    expect(personaVibe("Reward Whisperer", HUGGIES.rlCoach)).toBe("Reward Whisperer");
  });

  it("leaves out the creations chapter when nothing was created or updated", () => {
    const a = analyse({ likesGiven: [like("x", 1)] });
    expect(composeAdaptiveChapters(user, a, buildDeterministicNarrative(user, a)).map((c) => c.kind)).not.toContain("creations");
  });

  it("times org work from the feed and never stores the raw times", () => {
    const a = analyse({ orgWorkCounts: { created: 2, maintained: 0, times: ["2026-02-01T10:00:00Z", "2026-03-01T10:00:00Z"] }, orgRepos: [repo(1, { viaOrg: "lab" })] });
    expect(a.temporal.monthly.reduce((s, m) => s + (m.orgWork ?? 0), 0)).toBe(2);
    expect(a.orgWork2026).toEqual({ created: 2, maintained: 0 });
  });

  it("does not read the instruction-tuned tag 'it' as Italian when the card is known", () => {
    const raw = { id: "ada/m", tags: ["it", "en"], cardData: { language: "en" } };
    expect(normalizeRepo(raw, "model", "ada", "created_2026").languages).toEqual(["en"]);
  });

  it("gives people without a picture the Hub's own drawing, and drops pictures from anywhere else", () => {
    expect(absoluteAvatar("/avatars/62d7.svg")).toBe("https://huggingface.co/avatars/62d7.svg");
    expect(absoluteAvatar("https://cdn-avatars.huggingface.co/v1/a.png")).toBe("https://cdn-avatars.huggingface.co/v1/a.png");
    expect(absoluteAvatar("https://evil.example/a.png")).toBeUndefined();
    expect(absoluteAvatar(undefined)).toBeUndefined();
  });

  it("counts full years on the Hub", () => {
    const profile = { ...user, createdAt: "2023-12-28T00:00:00Z" };
    const report = { profile, analytics: analyse({ profile }) } as WrappedReport;
    expect(pickCardStats(report).find((s) => s.label.includes("on the Hub"))).toEqual({ value: "2", label: "years on the Hub" });
  });
  it("adds the repos published inside orgs to the card, apart from their own", () => {
    const report = { profile: user, subjectType: "user", analytics: analyse({}) } as WrappedReport;
    const first = (own: number, orgs: number, type: "user" | "organization" = "user") => {
      report.subjectType = type;
      report.analytics.created2026.total.value = own;
      report.analytics.orgWork2026 = { created: orgs, maintained: 9 };
      return pickCardStats(report)[0];
    };
    expect(first(4, 132)).toEqual({ value: "4", extra: "+132", label: "new repos + in orgs" });
    expect(first(0, 132)).toEqual({ value: "132", label: "new repos in orgs" });
    expect(first(4, 0)).toEqual({ value: "4", label: "new repos" });
    expect(first(4, 132, "organization")).toEqual({ value: "4", label: "new repos" });
  });

});

describe("deterministic copy", () => {
  const cases: Array<[string, WrappedProfile, Partial<Input>]> = [
    ["empty", user, {}],
    ["one repo", user, { createdModels: [repo(1)] }],
    ["curator", user, { likesGiven: Array.from({ length: 60 }, (_, i) => like(`b${i}`, i)) }],
    ["keeper", user, { maintainedRepos: [repo(1, { activityType: "maintained_2026", createdAt: "2024-01-01T00:00:00Z", lastModified: "2026-02-02T00:00:00Z" })] }],
    ["prolific", user, { createdModels: Array.from({ length: 150 }, (_, i) => repo(i, { name: `n${"x".repeat(90)}${i}`, likes: i })) }],
    ["org", { ...user, subjectType: "organization", displayName: "The Extremely Long Institute of Open Science" }, { createdSpaces: Array.from({ length: 30 }, (_, i) => repo(i, { kind: "space" })) }],
  ];
  it.each(cases)("fits its limits and stays truthful: %s", (_n, base, over) => {
    for (let k = 0; k < 40; k++) {
      const profile = { ...base, handle: `h${k}` };
      const a = analyse({ profile, ...over });
      const n = buildDeterministicNarrative(profile, a);
      const text = n as unknown as Record<string, string | undefined>;
      for (const f of ["openingHook", "craftObservation", "projectSpotlightNote", "rhythmNote", "communityNote", "hiddenDiscovery", "playfulNote", "closingMotto"] as const) {
        if (text[f]) expect(text[f]!.length, `${f}: ${text[f]}`).toBeLessThanOrEqual(NARRATIVE_LIMITS[f]);
        expect(text[f] ?? "").not.toMatch(/undefined|null|NaN|\u2014/);
        if (base.subjectType === "organization" && f !== "projectSpotlightNote") expect(text[f] ?? "").not.toMatch(/\byou(r)?\b/i);
      }
      expect(n.superpowers).toHaveLength(3);
      for (const p of n.superpowers!) expect(p.length).toBeLessThanOrEqual(NARRATIVE_LIMITS.superpower);
      const hit = rankHits(a, 1)[0];
      if (hit && n.projectSpotlightNote) expect(n.projectSpotlightNote).toContain(hit.name);
    }
  });

  it("does not tell everyone the same thing", () => {
    const lines = new Set(Array.from({ length: 30 }, (_, k) => {
      const profile = { ...user, handle: `someone-${k}` };
      return buildDeterministicNarrative(profile, analyse({ profile, createdSpaces: Array.from({ length: 12 }, (_, i) => repo(i, { kind: "space" })), createdModels: [repo(50)], createdDatasets: [repo(51)] })).playfulNote;
    }));
    expect(lines.size).toBeGreaterThan(1);
  });
});

describe("Hub extraction", () => {
  afterEach(() => vi.unstubAllGlobals());
  const page = (props: unknown) => ["UserProfile", "OrgProfile"].map((t) => `<div data-target="${t}" data-props="${JSON.stringify(props).replace(/"/g, "&quot;")}"></div>`).join("");

  function stubHub(overview: Record<string, unknown>, routes: Record<string, unknown>) {
    const calls: string[] = [];
    vi.stubGlobal("fetch", async (u: string) => {
      const url = new URL(u);
      calls.push(url.pathname + (url.searchParams.get("activityType") ? `:${url.searchParams.get("activityType")}` : ""));
      if (!url.pathname.startsWith("/api/")) return new Response(page({ papers: [], blogPosts: [], collections: [], totalBlogPosts: 0, totalPosts: 0 }));
      if (url.pathname.endsWith("/overview")) return new Response(JSON.stringify({ user: "ada", ...overview }));
      if (url.pathname === "/api/recent-activity") return new Response(JSON.stringify(routes[`feed:${url.searchParams.get("activityType")}`] ?? { recentActivity: [] }));
      return new Response(JSON.stringify(routes[url.pathname] ?? []));
    });
    return calls;
  }

  it("never asks for posts of an organization: that feed is a random sample", async () => {
    const calls = stubHub({ name: "lab", fullname: "Lab", numModels: 1, numDatasets: 0, numSpaces: 0 }, {});
    const b = await extractHub2026Activity({ handle: "lab", subjectType: "organization" });
    expect(calls.some((c) => c.includes("recent-activity:update-model"))).toBe(true);
    expect(calls.some((c) => c.includes("recent-activity:post"))).toBe(false);
    expect(b.social2026?.postsWritten).toBe(0);
  });

  it("asks a quiet profile's Hub only for what the overview says exists", async () => {
    const calls = stubHub(
      { numModels: 1, numDatasets: 0, numSpaces: 0, numLikes: 0, numUpvotes: 0, numKernels: 0, orgs: [] },
      { "/api/models": [{ id: "ada/m", createdAt: "2026-02-01T00:00:00Z", lastModified: "2026-02-01T00:00:00Z" }] },
    );
    const b = await extractHub2026Activity({ handle: "ada", subjectType: "user" });
    expect(b.createdModels).toHaveLength(1);
    expect(calls.filter((c) => c.startsWith("/api/")).sort()).toEqual(["/api/models", "/api/recent-activity:post", "/api/recent-activity:update-model", "/api/users/ada/overview"]);
    expect(b.sourceHealth.every((h) => h.status === "ok")).toBe(true);
    expect(b.sourceHealth.find((h) => h.source === "datasets")).toMatchObject({ status: "ok", itemsFetched: 0, pagesFetched: 0 });
  });

  it("credits an older repo only when its owner updated it", async () => {
    const old = (id: string) => ({ id: `ada/${id}`, createdAt: "2025-12-31T23:59:59.000Z", lastModified: "2026-07-14T06:54:51.000Z" });
    stubHub(
      { numModels: 0, numDatasets: 0, numSpaces: 3, numLikes: 0, numUpvotes: 0, numKernels: 0, orgs: [] },
      {
        "/api/spaces": [old("by-feed"), old("by-commit"), old("by-staff")],
        "feed:update-space": { recentActivity: [{ time: "2026-07-14T06:54:51.000Z", type: "update", user: "ada", repoId: "ada/by-feed", repoType: "space" }] },
        "/api/spaces/ada/by-commit/commits/main": [{ date: "2026-07-14T06:54:51.000Z", authors: [{ user: "bot" }, { user: "Ada" }] }],
        "/api/spaces/ada/by-staff/commits/main": [{ date: "2026-07-14T06:54:51.000Z", authors: [{ user: "staff" }] }, { date: "2025-07-14T06:54:51.000Z", authors: [{ user: "ada" }] }],
      },
    );
    const b = await extractHub2026Activity({ handle: "ada", subjectType: "user" });
    expect(b.createdSpaces).toHaveLength(0); // created one second before 2026
    expect(b.maintainedRepos.map((r) => r.name)).toEqual(["by-feed", "by-commit"]);
  });
});
