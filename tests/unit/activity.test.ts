import { afterEach, describe, expect, it, vi } from "vitest";
import { type ActivityEvent, digestActivity, fetchActivity2026, paperDay, readPageProps, rhythmMoments, scheduledRepos } from "@/infrastructure/hf-hub/activity";

const ev = (p: Partial<ActivityEvent> & Pick<ActivityEvent, "type">): ActivityEvent => ({ time: "2026-05-01T10:00:00Z", user: "alice", ...p });

describe("activity feed digest", () => {
  it("credits repos the person shipped inside their own orgs only", () => {
    const d = digestActivity(
      [
        ev({ type: "publish", repoId: "lab/new-model", repoType: "model" }),
        ev({ type: "update", repoId: "lab/new-model", repoType: "model" }),
        ev({ type: "update", repoId: "lab/old-data", repoType: "dataset" }),
        ev({ type: "update", repoId: "alice/mine", repoType: "model" }), // own namespace: listings cover it
        ev({ type: "update", repoId: "stranger/repo", repoType: "model" }), // not a member: staff edits don't count
        ev({ type: "update", repoId: "lab/README", repoType: "space" }), // org card
        ev({ type: "publish", repoId: "lab/by-bob", repoType: "model", user: "bob" }), // someone else
      ],
      "alice",
      "user",
      ["lab"],
    );
    expect(d.orgRepos.map((r) => [r.repoId, r.published])).toEqual([
      ["lab/new-model", true],
      ["lab/old-data", false],
    ]);
  });

  it("counts posts, reactions, articles and upvotes by target", () => {
    const d = digestActivity(
      [
        ev({ type: "social-post", targetId: "p1" }),
        ev({ type: "social-post-reaction", targetId: "p2" }),
        ev({ type: "article", targetId: "my-blog", article: { title: "My blog", path: "/blog/lab/my-blog", publishedAt: "2026-05-01T00:00:00Z", upvotes: 4, coauthors: 2 } }),
        ev({ type: "article", targetId: "my-blog", article: { title: "My blog", path: "/blog/lab/my-blog", publishedAt: "2026-05-01T00:00:00Z" } }), // same article twice
        ev({ type: "article", targetId: "my-blog", article: { title: "Another", path: "/blog/my-blog", publishedAt: "2026-06-01T00:00:00Z" } }), // same slug, other blog
        ev({ type: "article", targetId: "mcp-jul-26", article: { title: "MCP updates", path: "/changelog/mcp-jul-26", publishedAt: "2026-07-22T00:00:00Z" } }), // changelog note
        ev({ type: "article", targetId: "old", article: { title: "Old", path: "/blog/old", publishedAt: "2025-12-31T00:00:00Z" } }),
        ev({ type: "upvote", targetType: "paper" }),
        ev({ type: "upvote", targetType: "paper" }),
        ev({ type: "upvote", targetType: "article" }),
        ev({ type: "collection", targetId: "c1" }),
        ev({ type: "collection", targetId: "c1" }),
        ev({ type: "like", repoId: "x/y", repoType: "model" }),
      ],
      "alice",
      "user",
    );
    expect(d.postsWritten).toBe(1);
    expect(d.reactionsGiven).toBe(1);
    expect(d.articlesFromFeed.map((a) => [a.link, a.title, a.coauthors])).toEqual([
      ["https://huggingface.co/blog/lab/my-blog", "My blog", 2],
      ["https://huggingface.co/blog/my-blog", "Another", undefined],
    ]);
    expect(d.upvotesGiven).toEqual({ paper: 2, article: 1, collection: 0 });
    // Likes are timed by the likes source; repeats on the same target and day
    // count once (two paper upvotes with no id, two touches of collection c1).
    expect(d.actionTimes).toHaveLength(9);
  });

  it("ranks the crew by different org repos published or updated", () => {
    const d = digestActivity(
      [
        ev({ type: "update", user: "bob", repoId: "lab/m", repoType: "model" }),
        ev({ type: "update", user: "bob", repoId: "lab/m", repoType: "model", time: "2026-05-01T18:00:00Z" }), // same repo, same day
        ev({ type: "update", user: "bob", repoId: "lab/m", repoType: "model", time: "2026-05-02T10:00:00Z" }), // a second day is still one repo
        ev({ type: "update", user: "bob", repoId: "lab/n", repoType: "model" }),
        ev({ type: "publish", user: "dan", repoId: "lab/d", repoType: "dataset" }),
        ev({ type: "update", user: "eve", repoId: "other/x", repoType: "model" }), // not the org's repo
        ev({ type: "like", user: "carol" }), // liking is not shipping
        ev({ type: "discussion", user: "frank", repoId: "lab/m", repoType: "model" } as never),
      ],
      "lab",
      "organization",
    );
    expect(d.contributors).toEqual([
      { user: "bob", actions: 2 },
      { user: "dan", actions: 1 },
    ]);
    expect(d.contributorsTotal).toBe(2);
    expect(d.orgRepos).toEqual([]);
  });
});

describe("rhythm moments", () => {
  it("leaves out org repos, first commits, repos timed elsewhere and scheduled jobs", () => {
    const cron = Array.from({ length: 10 }, (_, i) => ev({ type: "update", repoId: "alice/daily", repoType: "dataset", time: `2026-03-${10 + i}T00:12:00Z` }));
    const events = [
      ...cron,
      ev({ type: "publish", repoId: "alice/new", repoType: "model" }),
      ev({ type: "update", repoId: "alice/new", repoType: "model", time: "2026-05-01T12:00:00Z" }),
      ev({ type: "update", repoId: "alice/new", repoType: "model", time: "2026-05-09T12:00:00Z" }),
      ev({ type: "update", repoId: "alice/old", repoType: "model" }),
      ev({ type: "update", repoId: "lab/x", repoType: "model" }),
    ];
    expect([...scheduledRepos(events)]).toEqual(["dataset:alice/daily"]);
    expect(rhythmMoments(events, "alice", new Set(["model:alice/old"]))).toEqual(["2026-05-09T12:00:00Z"]);
  });
});

describe("activity feed paging", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("asks per type and keeps going through empty pages until 2025 or no cursor", async () => {
    const pages: Record<string, unknown> = {
      "": { recentActivity: [], cursor: "a" },
      a: { recentActivity: [{ time: "2026-01-01T00:00:00.000Z", type: "upvote", user: "alice", targetType: "paper", target: { slug: "p" } }], cursor: "b" },
      b: { recentActivity: [{ time: "2025-12-31T23:59:59.999Z", type: "upvote", user: "alice", targetType: "paper", target: { slug: "q" } }], cursor: "c" },
    };
    const urls: string[] = [];
    vi.stubGlobal("fetch", async (u: string) => {
      urls.push(u);
      return new Response(JSON.stringify(pages[new URL(u).searchParams.get("cursor") ?? ""]));
    });
    const f = await fetchActivity2026("alice", "user", ["upvote"]);
    expect(f).toMatchObject({ status: "ok", truncated: false, pagesFetched: 3 });
    expect(f.events.map((e) => e.targetId)).toEqual(["p"]);
    expect(urls.every((u) => u.includes("activityType=upvote"))).toBe(true);
    expect((await fetchActivity2026("alice", "user", ["upvote"], 2)).truncated).toBe(true);
  });
});

describe("paper dates", () => {
  it.each([
    ["2026-12-15T13:31:32.000Z", "2026-12-15"],
    ["2026-01-28T18:38:25.000Z", "2026-01-28"],
    ["2026-12-17T19:00:00.000Z", "2026-12-18"],
    ["2026-10-31T20:00:00.000Z", "2026-11-01"],
    ["2025-12-31T18:59:59.000Z", "2025-12-31"],
    ["2025-12-31T19:00:00.000Z", "2026-01-01"],
    ["2026-06-12T00:00:00.000Z", "2026-06-12"],
  ])("%s shows as %s, like the paper page", (at, day) => {
    expect(paperDay(at)).toBe(`${day}T00:00:00.000Z`);
  });
});

describe("profile page props", () => {
  it("decodes data-props even when values contain raw '>'", () => {
    const props = { papers: [{ id: "2601.00001", title: "A > B & C" }], totalPosts: 3 };
    const enc = JSON.stringify(props).replace(/&/g, "&amp;").replace(/"/g, "&quot;");
    const html = `<div class="SVELTE_HYDRATER contents" data-target="UserProfile" data-props="${enc.replace("&gt;", ">")}"></div>`;
    expect(readPageProps(html, "UserProfile")).toEqual(props);
    expect(readPageProps(html, "OrgProfile")).toBeNull();
  });
});
