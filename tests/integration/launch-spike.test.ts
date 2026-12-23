import type { CommitOperation } from "@huggingface/hub";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const current = vi.hoisted(() => ({ headers: new Headers() }));
vi.mock("next/headers", () => ({
  headers: async () => current.headers,
  cookies: async () => ({ get: () => undefined }),
}));
vi.mock("@/infrastructure/render/share-card", () => ({
  generateShareCardAssets: async ({ report }: { report: { profile: { handle: string } } }) => ({ svg: "", png: Buffer.from(`card of ${report.profile.handle}`) }),
}));

import { GET as galleryGet } from "@/app/api/gallery/route";
import { GET as imageGet } from "@/app/api/gallery/[kind]/[handle]/route";
import { DELETE as cardDelete, GET as cardGet } from "@/app/api/wrapped/share-card/route";
import { POST as wrappedPost } from "@/app/api/wrapped/route";
import { POST as tokenPost } from "@/app/api/auth/token/route";
import { createSessionSeal } from "@/infrastructure/auth/session";
import { deleteLocalWrappedCache } from "@/infrastructure/cache/wrapped-cache";
import { WallStore, type DatasetPort } from "@/infrastructure/dataset/wall-store";
import { noteRateLimit, resetHubQuota } from "@/infrastructure/hf-hub/quota";
import { singleton } from "@/infrastructure/runtime/singleton";

const files = new Map<string, string>();
let commits = 0;
const port: DatasetPort = {
  head: async () => `c${commits}`,
  read: async (_a, p) => files.get(p) ?? null,
  existing: async (_a, paths) => new Set(paths.filter((p) => files.has(p))),
  commit: async (_a, p: { operations: CommitOperation[] }) => {
    for (const o of p.operations) {
      if (o.operation === "delete") files.delete(o.path);
      else if (o.operation === "addOrUpdate") files.set(o.path, await (o.content as Blob).text());
    }
    return `c${++commits}`;
  },
};

/** Hub calls per subject, and how many subjects were being read at once. */
const calls = new Map<string, number>();
let reading = 0;
let peak = 0;
const page = (target: string) => new Response(`<div data-target="${target}" data-props="{&quot;papers&quot;:[],&quot;blogPosts&quot;:[],&quot;orgPapers&quot;:[]}"></div>`);

async function hub(input: unknown): Promise<Response> {
  const url = new URL(String(input));
  const who = /(spike-[a-z0-9-]+)/.exec(url.pathname + url.search)?.[1] ?? "?";
  calls.set(who, (calls.get(who) ?? 0) + 1);
  if (url.pathname.endsWith("/overview")) {
    reading += 1;
    peak = Math.max(peak, reading);
    await new Promise((r) => setTimeout(r, 15));
    reading -= 1;
    return Response.json({ user: who, name: who, fullname: who, createdAt: "2022-01-01T00:00:00Z", orgs: who === "spike-member" ? [{ name: "spike-org" }] : [] });
  }
  if (url.pathname.includes("recent-activity")) return Response.json({ recentActivity: [] });
  if (url.pathname.startsWith("/api/")) return Response.json([]);
  return page(who.startsWith("spike-org") ? "OrgProfile" : "UserProfile");
}

const as = (username: string) => {
  current.headers = new Headers({ "x-wrapped-session": createSessionSeal({ username, displayName: username, authMethod: "hf_oauth" }).sealedToken });
};
const post = (body: object) =>
  wrappedPost(new Request("http://x/api/wrapped", { method: "POST", headers: { "Content-Type": "application/json", "Sec-Fetch-Site": "same-origin" }, body: JSON.stringify(body) }));
const remove = (body: object) =>
  cardDelete(new Request("http://x/api/wrapped/share-card", { method: "DELETE", headers: { "Content-Type": "application/json", "Sec-Fetch-Site": "same-origin" }, body: JSON.stringify(body) }));
const wall = async (query = "") => (await (await galleryGet(new Request(`http://x/api/gallery${query}`))).json()) as { items: Array<{ username: string; imageUrl: string; thumbUrl: string; isYou: boolean }>; total: number; nextOffset: number | null };

const PEOPLE = Array.from({ length: 24 }, (_, i) => `spike-user${i}`);
const store = () => singleton("wall-stores", () => new Map<string, WallStore>());

beforeEach(() => {
  vi.stubEnv("WRAPPED_DATASET_ID", "spike/db");
  vi.stubEnv("HF_TOKEN", "hf_test");
  vi.stubEnv("HF_TOKEN2", "");
  vi.stubGlobal("fetch", vi.fn(hub));
  if (!store().has("spike/db")) store().set("spike/db", new WallStore({ datasetId: "spike/db", token: "hf_test" }, port));
  resetHubQuota();
});
afterAll(async () => {
  store().delete("spike/db");
  for (const h of [...PEOPLE, "spike-member", "spike-late"]) await deleteLocalWrappedCache("user", h);
  await deleteLocalWrappedCache("organization", "spike-org");
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("launch spike", () => {
  it("serves 24 people at once, six at a time, and commits their cards together", async () => {
    // Sessions are read when the handler starts, so each request keeps its own user.
    const results = await Promise.all(
      PEOPLE.map(async (u) => {
        as(u);
        return post({ mode: "individual" });
      }),
    );
    expect(results.map((r) => r.status)).toEqual(PEOPLE.map(() => 200));
    const reports = (await Promise.all(results.map((r) => r.json()))) as Array<{ profile: { handle: string }; gallerySynced: boolean }>;
    expect(reports.map((r) => r.profile.handle)).toEqual(PEOPLE);
    expect(reports.every((r) => r.gallerySynced)).toBe(true);
    expect(peak).toBeLessThanOrEqual(6);
    // A profile with little activity: at most 11 API requests + 2 pages.
    expect(calls.get("spike-user0")).toBeLessThanOrEqual(13);

    as(PEOPLE[3]!);
    const w = await wall();
    expect(w.total).toBe(24);
    expect(w.items[0]).toMatchObject({ username: "spike-user3", isYou: true });
    await store().get("spike/db")!.drain();
    expect(commits).toBe(1);
  });

  it("asks the Hub nothing again within 15 minutes, also in another time zone", async () => {
    as("spike-user0");
    const before = calls.get("spike-user0");
    expect(((await (await post({ mode: "individual" })).json()) as { cached: boolean }).cached).toBe(true);
    expect((await post({ mode: "individual", timeZone: "Asia/Tokyo" })).status).toBe(200);
    expect(calls.get("spike-user0")).toBe(before);
  });

  it("reads an organization once for everyone who opens it, and only members publish it", async () => {
    const zones = ["Europe/Paris", "Asia/Tokyo", "America/Lima", "UTC"];
    const res = await Promise.all(
      zones.map((timeZone, i) => {
        as(`spike-user${i}`);
        return post({ mode: "organization", organizationHandle: "spike-org", timeZone });
      }),
    );
    for (const r of res) expect(await r.json()).toMatchObject({ wallBlocked: "not_org_member", gallerySynced: false });
    expect(calls.get("spike-org")).toBeLessThanOrEqual(12);
    as("spike-member");
    expect(await (await post({ mode: "organization", organizationHandle: "spike-org" })).json()).toMatchObject({ gallerySynced: true });
  });

  it("answers 503 with a time to come back when the Hub quota is spent, cached people unaffected", async () => {
    noteRateLimit('"api";r=5;t=120');
    as("spike-late");
    const res = await post({ mode: "individual" });
    expect(res.status).toBe(503);
    expect(Number(res.headers.get("Retry-After"))).toBeGreaterThan(100);
    expect(await res.json()).toMatchObject({ code: "busy" });
    as("spike-user1");
    expect((await post({ mode: "individual" })).status).toBe(200);
    // Membership could not be checked: never "you are not a member".
    vi.stubGlobal("fetch", async () => new Response("", { status: 429 }));
    as("spike-late");
    expect((await post({ mode: "organization", organizationHandle: "spike-org" })).status).toBe(503);
  });
});

describe("access rules", () => {
  it("pages, filters and searches the wall with stable, card-specific image URLs", async () => {
    as("spike-user0");
    const a = await wall("?limit=10");
    expect(a.items).toHaveLength(10);
    expect(a.nextOffset).toBe(10);
    expect((await wall("?limit=10&offset=20")).nextOffset).toBeNull();
    expect((await wall("?q=USER1")).total).toBe(11);
    expect((await wall("?kind=organization")).items.map((i) => i.username)).toEqual(["spike-org"]);
    expect((await wall("?limit=10")).items[0]!.imageUrl).toBe(a.items[0]!.imageUrl);
  });

  it("opens an image only with its own token, and never without one", async () => {
    as("spike-user0");
    const [mine, other] = (await wall()).items;
    current.headers = new Headers();
    const get = (url: string, handle: string) => imageGet(new Request(`http://x${url}`), { params: Promise.resolve({ kind: "user", handle }) });
    expect((await get(`/i?t=${new URL(mine!.imageUrl, "http://x").searchParams.get("t")}`, other!.username)).status).toBe(401);
    expect((await get("/i", mine!.username)).status).toBe(401);
  });

  it("lets nobody read, remove or publish as somebody else", async () => {
    as("spike-user1");
    expect((await cardGet(new Request("http://x/c?mode=individual&handle=spike-user2"))).status).toBe(403);
    expect((await post({ mode: "individual", requestedUsername: "spike-user2" })).status).toBe(403);
    expect((await remove({ mode: "organization", organizationHandle: "spike-org" })).status).toBe(403);
    // A handle in the body changes nothing: it is always the caller's own card.
    void remove({ mode: "individual", organizationHandle: "spike-user2", handle: "spike-user2" });
    await new Promise((r) => setTimeout(r, 20));
    const names = (await wall()).items.map((i) => i.username);
    expect(names).toContain("spike-user2");
    expect(names).not.toContain("spike-user1");
    await store().get("spike/db")!.drain();
    expect([...files.keys()].some((f) => f.includes("spike-user1."))).toBe(false);
  });

  it("does not accept pasted tokens in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const res = await tokenPost(new Request("http://x/api/auth/token", { method: "POST", body: "{}" }));
    expect(res.status).toBe(404);
  });
});
