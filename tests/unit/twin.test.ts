import { describe, expect, it } from "vitest";
import {
  excludedReason,
  findTwin,
  isReupload,
  likeWeight,
  reuploadShareOf,
  sharedLikes,
  volumePenalty,
  type TwinCandidate,
  type TwinSelf,
} from "@/domain/twin";
import { computeTwinPayload, type TwinMe } from "@/application/hub-twin";
import { HubBudget } from "@/infrastructure/hf-hub/twin-sources";
import { parseTwinPayload } from "@/components/story/twin";
import type { TasteVector } from "@/domain/taste";
import type { RepoArtifact } from "@/domain/types";

const NOW = Date.parse("2026-12-15T00:00:00Z");

const taste = (dims: Record<string, number>, core: string | null = null, distinct: string | null = null): TasteVector => ({
  version: "taste@2",
  dims,
  core,
  distinct,
});
const TTS = taste({ "task:text-to-speech": 0.8, "lib:transformers": 0.5, "tag:quechua": 0.3 }, "task:text-to-speech", "tag:quechua");
const IMG = taste({ "task:text-to-image": 0.9, "lib:diffusers": 0.4 }, "task:text-to-image", null);

const repo = (id: string, over: Partial<RepoArtifact> = {}): RepoArtifact => ({
  id,
  name: id.split("/")[1]!,
  author: id.split("/")[0]!,
  kind: "model",
  likes: 0,
  downloads: 0,
  tags: [],
  languages: [],
  baseModels: [],
  private: false,
  createdAt: "2026-05-01T00:00:00Z",
  lastModified: "2026-05-01T00:00:00Z",
  activityType: "created_2026",
  ...over,
});

const likes = (...ids: string[]) => ids.map((repoId) => ({ repoId, kind: "model" }));

const me = (over: Partial<TwinSelf> = {}): TwinSelf => ({
  handle: "me",
  orgs: ["myorg"],
  following: [],
  followers: [],
  taste: TTS,
  likes2026: likes("x/niche1", "y/niche2", "z/popular"),
  likedEver: ["x/niche1", "y/niche2", "z/popular", "old/liked"],
  repos2026: 4,
  reuploadShare: 0,
  ...over,
});

const cand = (handle: string, over: Partial<TwinCandidate> & { orgs?: string[]; createdAt?: string; lifetimeRepos?: number } = {}): TwinCandidate => {
  const { orgs, createdAt, lifetimeRepos, ...rest } = over;
  return {
    source: "hub",
    person: {
      handle,
      displayName: handle.toUpperCase(),
      avatarUrl: null,
      isPro: false,
      joinYear: 2022,
      createdAt: createdAt ?? "2022-03-01T00:00:00Z",
      lifetimeRepos: lifetimeRepos ?? 10,
      followers: 5,
      orgs: orgs ?? [],
    },
    taste: TTS,
    likes2026: likes("x/niche1", "y/niche2"),
    repos2026: [repo(`${handle}/voice-a`, { likes: 12 }), repo(`${handle}/voice-b`, { likes: 3 })],
    repos2026Capped: false,
    ...rest,
  };
};

const counts = new Map([
  ["x/niche1", 8],
  ["y/niche2", 15],
  ["z/popular", 40_000],
]);

describe("twin rules (pure)", () => {
  it("weights niche likes more than popular ones, bounded", () => {
    expect(likeWeight(5)).toBe(1);
    expect(likeWeight(1000)).toBeCloseTo(0.5, 2);
    expect(likeWeight(1e12)).toBe(0.2);
    expect(likeWeight(null)).toBe(0.5);
  });

  it("never counts likes on repos owned by either side or their orgs", () => {
    const c = cand("ana", { orgs: ["anaorg"], likes2026: likes("x/niche1", "me/mine", "myorg/m", "ana/self", "anaorg/a") });
    const m = me({ likes2026: likes("x/niche1", "me/mine", "myorg/m", "ana/self", "anaorg/a") });
    expect(sharedLikes(m, c).map((l) => l.repoId)).toEqual(["x/niche1"]);
  });

  it("excludes me, my orgs, mutual follows, bulk and brand-new accounts", () => {
    const m = me({ following: ["followed", "friend"], followers: ["fan", "friend"] });
    expect(excludedReason(m, cand("me"), NOW)).toBe("self");
    expect(excludedReason(m, cand("myorg"), NOW)).toBe("my_org");
    expect(excludedReason(m, cand("friend"), NOW)).toBe("mutual_follow");
    // An org in common or a one-way follow is not "you know each other".
    expect(excludedReason(m, cand("colleague", { orgs: ["myorg"] }), NOW)).toBeNull();
    expect(excludedReason(m, cand("followed"), NOW)).toBeNull();
    expect(excludedReason(m, cand("fan"), NOW)).toBeNull();
    expect(excludedReason(m, cand("factory", { lifetimeRepos: 5000 }), NOW)).toBe("bulk_repos");
    expect(excludedReason(m, cand("fresh", { createdAt: "2026-12-10T00:00:00Z" }), NOW)).toBe("new_account");
    expect(excludedReason(m, cand("spree", { likes2026: Array.from({ length: 9000 }, (_, i) => ({ repoId: `a/r${i}`, kind: "model" })) }), NOW)).toBe("bulk_likes");
    expect(excludedReason(m, cand("liker", { taste: null }), NOW)).toBe("not_a_builder");
    expect(excludedReason(m, cand("ok"), NOW)).toBeNull();
  });

  it("spots quantized re-uploaders and excludes them unless I am one", () => {
    expect(isReupload(repo("q/Llama-3-8B-GGUF"))).toBe(true);
    expect(isReupload(repo("q/model-awq"))).toBe(true);
    expect(isReupload(repo("q/plain", { tags: ["base_model:quantized:a/b"] }))).toBe(true);
    expect(isReupload(repo("q/my-tts"))).toBe(false);
    const quant = Array.from({ length: 10 }, (_, i) => repo(`quant/m${i}-GGUF`));
    expect(reuploadShareOf(quant)).toBe(1);
    expect(excludedReason(me(), cand("quant", { repos2026: quant }), NOW)).toBe("reuploader");
    expect(excludedReason(me({ reuploadShare: 0.9 }), cand("quant", { repos2026: quant }), NOW)).toBeNull();
  });

  it("volume helpers are smooth, bounded and symmetric", () => {
    expect(volumePenalty(4, 4)).toBe(0);
    expect(volumePenalty(4, 400)).toBeCloseTo(volumePenalty(400, 4), 10);
    expect(volumePenalty(0, 1e9)).toBeLessThan(0.2 + 1e-9);
  });
});

describe("findTwin", () => {
  it("finds a named twin with evidence, a profile link and a start-here repo", () => {
    const m = findTwin(me(), [cand("ana")], counts, NOW)!;
    expect(m).not.toBeNull();
    const t = m.twin;
    expect(t.person.handle).toBe("ana");
    expect(t.person.profileUrl).toBe("https://huggingface.co/ana");
    expect(t.basis).toBe("both");
    expect(t.sharedLikes.count).toBe(2);
    expect(t.sharedLikes.top.map((r) => r.repoId)).toEqual(["x/niche1", "y/niche2"]);
    expect(t.sharedTags.map((x) => x.name)).toEqual(["text-to-speech", "quechua", "transformers"]);
    expect(t.startHere?.repoId).toBe("ana/voice-a");
    expect(t.year).toEqual({ repos: 2, reposCapped: false, mainKind: "model", likes: 2 });
  });

  it("returns null when nobody is close enough (no invented twin)", () => {
    const stranger = cand("bob", { taste: IMG, likes2026: likes("z/popular") });
    expect(findTwin(me(), [stranger], counts, NOW)).toBeNull();
    expect(findTwin(me(), [], counts, NOW)).toBeNull();
  });

  it("a single popular shared like is not enough evidence on its own", () => {
    const fan = cand("fan", { taste: IMG, likes2026: likes("z/popular") });
    expect(findTwin(me({ taste: null }), [fan], counts, NOW)).toBeNull();
  });

  it("matches pure likers on shared niche likes", () => {
    const m = findTwin(me({ taste: null, repos2026: 0 }), [cand("liker", { taste: null, repos2026: [] })], counts, NOW)!;
    expect(m.twin.person.handle).toBe("liker");
    expect(m.twin.basis).toBe("likes");
    expect(m.twin.sharedTags).toEqual([]);
  });

  it("prefers a peer at my scale over a prolific account with the same taste", () => {
    const big = cand("big", { repos2026: Array.from({ length: 300 }, (_, i) => repo(`big/r${i}`)) });
    const peer = cand("peer");
    expect(findTwin(me(), [big, peer], counts, NOW)!.twin.person.handle).toBe("peer");
  });

  it("does not pass over a clearly better match because it made more repos", () => {
    const prolific = cand("prolific", { repos2026: Array.from({ length: 60 }, (_, i) => repo(`prolific/r${i}`)) });
    const weak = cand("weak", { likes2026: likes("x/niche1", "y/niche2", ...Array.from({ length: 400 }, (_, i) => `other/r${i}`)), taste: { ...TTS, dims: { "task:text-to-speech": 0.3, "task:robotics": 0.95 } } });
    expect(findTwin(me(), [weak, prolific], counts, NOW)!.twin.person.handle).toBe("prolific");
  });

  it("never recommends a repo I already liked, or a re-upload, as start-here", () => {
    const c = cand("ana", {
      repos2026: [repo("ana/top-GGUF", { likes: 99 }), repo("ana/liked", { likes: 50 }), repo("ana/fresh", { likes: 2 })],
    });
    const m = findTwin(me({ likedEver: ["ana/liked"] }), [c], counts, NOW)!;
    expect(m.twin.startHere?.repoId).toBe("ana/fresh");
  });

  it("prefers the wall record for the same person and is order-independent", () => {
    const hub = cand("ana");
    const wall = { ...cand("ana"), source: "wall" as const };
    expect(findTwin(me(), [hub, wall], counts, NOW)!.twin.source).toBe("wall");
    const a = findTwin(me(), [cand("ana"), cand("bea"), cand("cid")], counts, NOW)!;
    const b = findTwin(me(), [cand("cid"), cand("bea"), cand("ana")], counts, NOW)!;
    expect(a.twin.person.handle).toBe(b.twin.person.handle);
  });

  it("prefers somebody whose twin I already am, as long as the match is real", () => {
    const first = findTwin(me(), [cand("ana"), cand("bea")], counts, NOW)!.twin.person.handle;
    const other = first === "ana" ? "bea" : "ana";
    expect(findTwin(me(), [cand("ana"), cand("bea")], counts, NOW, new Set([other]))!.twin.person.handle).toBe(other);
    const far = cand(other, { likes2026: [] });
    const near = cand(first, { likes2026: me().likes2026 });
    expect(findTwin(me(), [near, far], counts, NOW, new Set([other]))!.twin.person.handle).toBe(other);
    const nothing = cand(other, { likes2026: [], taste: null });
    expect(findTwin(me(), [near, nothing], counts, NOW, new Set([other]))!.twin.person.handle).toBe(first);
  });

  it("settles a tie with the likes they really share", () => {
    const n = findTwin(me(), [cand("ana"), cand("bea")], counts, NOW)!.twin.person.handle;
    const other = n === "ana" ? "bea" : "ana";
    const run = findTwin(me(), [cand(n, { likes2026: likes("x/niche1") }), cand(other)], counts, NOW)!;
    expect(run.twin.person.handle).toBe(other);
  });

  it("twins come in pairs: who has me first, then people without a twin, paired people last", () => {
    const strong = cand("strong");
    const weaker = cand("weaker", { likes2026: [] });
    const pick = (twinOf: string[], taken: string[]) => findTwin(me(), [strong, weaker], counts, NOW, new Set(twinOf), new Set(taken))!.twin.person.handle;
    expect(pick([], [])).toBe("strong");
    expect(pick([], ["strong"])).toBe("weaker");
    expect(pick(["weaker"], [])).toBe("weaker");
    expect(pick([], ["strong", "weaker"])).toBe("strong"); // Nobody left: still somebody real.
  });

  it("diagnostics never carry handles", () => {
    const m = findTwin(me(), [cand("ana"), cand("bea")], counts, NOW)!;
    expect(JSON.stringify(m.ranking)).not.toMatch(/ana|bea/);
  });
});

describe("computeTwinPayload (mocked Hub)", () => {
  const meTwin: TwinMe = { handle: "me", taste: null, orgs: [], repos2026: 0, reuploadShare: 0, mainKind: null, fingerprint: "f" };

  function hub(routes: Record<string, unknown>, fail = false) {
    const calls: string[] = [];
    const fetchImpl = (async (input: RequestInfo | URL) => {
      const u = String(input);
      calls.push(u);
      if (fail) return new Response("down", { status: 503 });
      for (const [k, v] of Object.entries(routes)) if (u.includes(k)) return new Response(JSON.stringify(v), { status: 200 });
      return new Response("[]", { status: 200 });
    }) as typeof fetch;
    return { budget: new HubBudget({ maxRequests: 60, concurrency: 4, deadlineMs: 10_000, fetchImpl }), calls };
  }

  const like = (repo: string) => ({ createdAt: "2026-06-01T00:00:00Z", repo: { name: repo, type: "model" } });

  it("finds a real person from co-likers, skipping people I follow who follow me back", async () => {
    const { budget } = hub({
      "/api/users/me/likes": [like("x/niche1"), like("y/niche2")],
      "/api/users/me/following": [{ user: "friend" }, { user: "twin" }],
      "/api/users/me/followers": [{ user: "friend" }],
      "/api/models/x/niche1/likers": [{ user: "me", type: "user" }, { user: "friend", type: "user" }, { user: "twin", type: "user" }],
      "/api/models/y/niche2/likers": [{ user: "twin", type: "user" }],
      "/api/models/x/niche1?": { likes: 8, private: false },
      "/api/models/y/niche2?": { likes: 15, private: false },
      "/api/users/twin/overview": { user: "twin", fullname: "Twin Person", createdAt: "2021-01-01T00:00:00Z", numModels: 0 },
      "/api/users/twin/likes": [like("x/niche1"), like("y/niche2")],
    });
    const { payload } = await computeTwinPayload({ me: meTwin, wall: [], budget });
    expect(payload.available).toBe(true);
    if (payload.available) {
      expect(payload.twin.person.handle).toBe("twin");
      expect(payload.twin.person.displayName).toBe("Twin Person");
      expect(payload.twin.sharedLikes.count).toBe(2);
      expect(payload.twin.relation).toEqual({ sharedOrg: null, youFollow: true, followsYou: false });
    }
  });

  it("keeps the twin I already have, even if we follow each other now or somebody is closer", async () => {
    const routes = {
      "/api/users/me/likes": [like("x/niche1"), like("y/niche2")],
      "/api/users/me/following": [{ user: "old" }],
      "/api/users/me/followers": [{ user: "old" }],
      "/api/models/x/niche1/likers": [{ user: "closer", type: "user" }],
      "/api/models/y/niche2/likers": [{ user: "closer", type: "user" }],
      "/api/models/x/niche1?": { likes: 8, private: false },
      "/api/models/y/niche2?": { likes: 15, private: false },
      "/api/users/old/overview": { user: "old", createdAt: "2021-01-01T00:00:00Z", numModels: 0 },
      "/api/users/old/likes": [like("x/niche1")],
      "/api/users/closer/overview": { user: "closer", createdAt: "2021-01-01T00:00:00Z", numModels: 0 },
      "/api/users/closer/likes": [like("x/niche1"), like("y/niche2")],
    };
    const run = async (keep: string | null) => {
      const { payload } = await computeTwinPayload({ me: meTwin, wall: [], budget: hub(routes).budget, keep });
      return payload.available ? payload.twin : null;
    };
    expect((await run(null))?.person.handle).toBe("closer");
    expect(await run("old")).toMatchObject({ person: { handle: "old" }, relation: { youFollow: true, followsYou: true } });
  });

  it("asks from their side when my follower list is too long to read", async () => {
    const routes = (theyFollow: string[]) => ({
      "/api/users/me/likes": [like("x/niche1"), like("y/niche2")],
      "/api/users/me/following": [{ user: "star" }],
      "/api/models/x/niche1/likers": [{ user: "star", type: "user" }],
      "/api/models/y/niche2/likers": [{ user: "star", type: "user" }],
      "/api/models/x/niche1?": { likes: 8, private: false },
      "/api/models/y/niche2?": { likes: 15, private: false },
      "/api/users/star/following": theyFollow.map((user) => ({ user })),
      "/api/users/star/overview": { user: "star", createdAt: "2021-01-01T00:00:00Z", numModels: 0 },
      "/api/users/star/likes": [like("x/niche1"), like("y/niche2")],
    });
    const run = async (theyFollow: string[]) => {
      const { budget } = hub(routes(theyFollow));
      const get = budget.getJson.bind(budget);
      // Every follower page says there is one more.
      budget.getJson = (async (url: string) => (url.includes("/me/followers") ? { status: 200, data: [{ user: "someone" }], next: "https://huggingface.co/api/users/me/followers?cursor=x" } : get(url))) as typeof budget.getJson;
      return (await computeTwinPayload({ me: meTwin, wall: [], budget })).payload;
    };
    expect((await run(["nobody"])).available).toBe(true);
    expect(await run(["me"])).toEqual({ available: false, reason: "no_match" });
  });

  it("does not offer the only person on the wall to everybody, only to people who do similar work", async () => {
    const asked = async (taste: TwinMe["taste"]) => {
      const { budget, calls } = hub({ "/api/users/me/likes": [like("x/niche1")] });
      await computeTwinPayload({ me: { ...meTwin, taste, repos2026: 3 }, wall: [{ handle: "alone", taste: TTS }], budget });
      return calls.some((u) => u.includes("/api/users/alone/overview"));
    };
    expect(await asked(null)).toBe(false);
    expect(await asked({ ...TTS, core: "task:robotics", distinct: null, dims: { "task:robotics": 1 } })).toBe(false);
    expect(await asked(TTS)).toBe(true);
  });

  it("says not_enough_activity for people with no 2026 repos and no 2026 likes", async () => {
    const { budget } = hub({ "/api/users/me/likes": [{ createdAt: "2025-03-01T00:00:00Z", repo: { name: "a/b", type: "model" } }] });
    const { payload } = await computeTwinPayload({ me: meTwin, wall: [], budget });
    expect(payload).toEqual({ available: false, reason: "not_enough_activity" });
  });

  it("says unavailable (not no_match) when the Hub is down, within budget", async () => {
    const { budget, calls } = hub({}, true);
    const { payload } = await computeTwinPayload({ me: meTwin, wall: [], budget });
    expect(payload).toEqual({ available: false, reason: "unavailable" });
    expect(calls.length).toBeLessThanOrEqual(60);
  });
});

describe("Hub Twin payload (client)", () => {
  const good = {
    available: true,
    source: "hub",
    twin: {
      person: { handle: "ana", displayName: "Ana", avatarUrl: "https://cdn-avatars.huggingface.co/a.png", isPro: true, joinYear: 2022, followers: 3, profileUrl: "https://huggingface.co/ana" },
      source: "hub",
      basis: "both",
      sharedLikes: { count: 2, top: [{ repoId: "x/niche1", kind: "model", url: "https://huggingface.co/x/niche1" }] },
      sharedTags: [{ kind: "task", name: "text-to-speech" }],
      year: { repos: 100, reposCapped: true, mainKind: "model", likes: 4 },
      startHere: { repoId: "ana/voice", kind: "model", url: "https://huggingface.co/ana/voice", likes: 12 },
    },
  };

  it("accepts the full contract", () => {
    const r = parseTwinPayload(good);
    expect("twin" in r).toBe(true);
    if ("twin" in r) {
      expect(r.twin.handle).toBe("ana");
      expect(r.twin.avatarUrl).toBe("https://cdn-avatars.huggingface.co/a.png");
      expect(r.twin.year.reposCapped).toBe(true);
      expect(r.twin.startHere?.likes).toBe(12);
    }
  });

  it("drops unsafe links and degrades instead of breaking", () => {
    expect(parseTwinPayload({ available: false, reason: "no_match" })).toEqual({ reason: "no_match" });
    expect(parseTwinPayload(null)).toEqual({ reason: "unavailable" });
    expect(parseTwinPayload({ available: true })).toEqual({ reason: "unavailable" });
    const bad = structuredClone(good) as typeof good;
    bad.twin.person.avatarUrl = "https://evil.example/x.png";
    bad.twin.startHere.url = "javascript:alert(1)";
    bad.twin.sharedLikes.top[0]!.url = "https://evil.example/x";
    const r = parseTwinPayload(bad);
    expect("twin" in r && r.twin.avatarUrl).toBeNull();
    expect("twin" in r && r.twin.startHere).toBeNull();
    expect("twin" in r && r.twin.sharedLikes.top).toEqual([]);
    const badProfile = structuredClone(good) as typeof good;
    badProfile.twin.person.profileUrl = "https://evil.example/ana";
    expect(parseTwinPayload(badProfile)).toEqual({ reason: "unavailable" });
  });

  it("refuses a twin with no evidence at all", () => {
    const empty = structuredClone(good) as typeof good;
    empty.twin.sharedLikes = { count: 0, top: [] };
    empty.twin.sharedTags = [];
    expect(parseTwinPayload(empty)).toEqual({ reason: "unavailable" });
  });
});
