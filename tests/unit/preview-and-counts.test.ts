import { afterEach, describe, expect, it, vi } from "vitest";
import { computeAnalyticsSummary } from "@/domain/analytics";
import type { RepoArtifact, SourceEndpointHealth, WrappedProfile } from "@/domain/types";
import { previewAllowed } from "@/infrastructure/security/preview-mode";

const HEALTH: SourceEndpointHealth[] = ["models", "datasets", "spaces", "likesGiven", "papers"].map((source) => ({
  source: source as SourceEndpointHealth["source"],
  status: "ok",
  itemsFetched: 1,
  pagesFetched: 1,
  truncated: false,
}));

function space(id: string, viaOrg?: string): RepoArtifact {
  return {
    id,
    name: id.split("/")[1]!,
    author: id.split("/")[0]!,
    kind: "space",
    createdAt: "2026-03-01T10:00:00Z",
    lastModified: "2026-03-02T10:00:00Z",
    likes: 3,
    downloads: 0,
    sdk: "gradio",
    tags: [],
    baseModels: [],
    languages: [],
    private: false,
    activityType: "created_2026",
    ...(viaOrg ? { viaOrg } : {}),
  };
}

describe("own-namespace counts", () => {
  it("never folds repos made inside orgs into the headline counts", () => {
    const profile: WrappedProfile = {
      handle: "someone",
      displayName: "Someone",
      subjectType: "user",
      followers: 0,
      following: 0,
      orgMembersCount: null,
      lifetimeCounts: { models: 0, datasets: 0, spaces: 9, papers: 0 },
    };
    const own = Array.from({ length: 9 }, (_, i) => space(`someone/app-${i}`));
    const a = computeAnalyticsSummary({
      profile,
      createdModels: [],
      createdDatasets: [],
      createdSpaces: own,
      maintainedRepos: [],
      orgRepos: [space("some-org/team-app", "some-org")],
      likesGiven: [],
      papers: [],
      sourceHealth: HEALTH,
      asOfDate: new Date("2026-11-17T12:00:00Z"),
    });
    expect(a.created2026.spaces.value).toBe(9);
    expect(a.created2026.total.value).toBe(9);
    expect(a.engagement.likesOn2026Repos.value).toBe(27);
    expect(a.orgWork2026).toEqual({ created: 1, maintained: 0 });
    expect(a.highlights.orgRepos?.map((r) => r.id)).toEqual(["some-org/team-app"]);
  });
});

describe("preview mode guard", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("is off unless WRAPPED_PREVIEW=true", () => {
    vi.stubEnv("WRAPPED_PREVIEW", "");
    vi.stubEnv("NODE_ENV", "development");
    expect(previewAllowed(null)).toBe(false);
    expect(previewAllowed("alice")).toBe(false);
  });

  it("needs no sign-in in development", () => {
    vi.stubEnv("WRAPPED_PREVIEW", "true");
    vi.stubEnv("NODE_ENV", "development");
    expect(previewAllowed(null)).toBe(true);
  });

  it("requires a signed-in user on the allowlist in production builds", () => {
    vi.stubEnv("WRAPPED_PREVIEW", "true");
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("WRAPPED_PREVIEW_USERS", " Alice , bob ");
    expect(previewAllowed(null)).toBe(false);
    expect(previewAllowed("alice")).toBe(true);
    expect(previewAllowed("BOB")).toBe(true);
    expect(previewAllowed("mallory")).toBe(false);
    vi.stubEnv("WRAPPED_PREVIEW_USERS", "");
    expect(previewAllowed("alice")).toBe(false);
  });
});

describe("AI voice lines", () => {
  const base = { archetypeTitle: "Base", openingHook: "Base hook.", playfulNote: "Base note.", closingMotto: "Base motto.", communityNote: "46,492 likes received.", source: "deterministic_fallback" } as never;
  const hook = async (openingHook: string, data: object = {}) => {
    const { withVoice } = await import("@/infrastructure/ai/personalizer");
    return withVoice({ openingHook }, { subjectType: "user", onTheHubSince: 2022, ...data }, base).openingHook;
  };
  it("keeps a clean line", async () => {
    expect(await hook("You taught a lot of models to look at pictures in 2026.")).toContain("taught");
  });
  it.each([
    ["figures", "You shipped 17 repos."],
    ["number words", "You shipped a dozen repos."],
    ["rankings", "You built the best vision models."],
    ["newcomer talk", "You didn't just join the Hub this year, you built on it."],
  ])("drops %s", async (_, text) => {
    expect(await hook(text)).toBe("Base hook.");
  });
  it("allows newcomer talk for accounts made in 2026 and never talks to an org as you", async () => {
    expect(await hook("You just joined the Hub.", { onTheHubSince: 2026 })).toContain("joined");
    expect(await hook("You kept shipping.", { subjectType: "organization" })).toBe("Base hook.");
  });
  it("never lets the model write a fact", async () => {
    const { withVoice } = await import("@/infrastructure/ai/personalizer");
    const out = withVoice({ communityNote: "gave likes", closingMotto: "In 2027, a robot will read your mind." } as never, { subjectType: "user" }, base);
    expect(out.communityNote).toBe("46,492 likes received.");
    expect(out.closingMotto).toContain("robot");
    expect(out.source).toBe("ai");
  });
  it("keeps a 2027 line only when it speaks to the person", async () => {
    const { withVoice } = await import("@/infrastructure/ai/personalizer");
    const motto = (closingMotto: string, subjectType = "user") => withVoice({ closingMotto }, { subjectType, newModels: ["tiny-voice"] }, base).closingMotto;
    expect(await motto("In 2027, you'll share it before it feels perfect.")).toContain("perfect");
    for (const x of ["In 2027, you look back at how far you came.", "In 2027, tiny-voice will make you famous.", "In 2027, the world will be kinder.", "In 2027, you'll share it before it feels perfect and then you'll share it again and again.", "In 2027, you'll share it before it feels"]) expect(await motto(x)).toBe("Base motto.");
    expect(await motto("In 2027, the team will slow down and enjoy it.", "organization")).toContain("team");
  });
});
