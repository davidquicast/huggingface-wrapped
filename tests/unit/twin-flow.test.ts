import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { TwinApiPayload } from "@/application/hub-twin";

const db = vi.hoisted(() => ({ records: [] as Array<Record<string, unknown>>, saved: [] as Array<[string, string]> }));
vi.mock("@/infrastructure/cache/wrapped-cache", () => ({ readCachedReport: async () => null }));
vi.mock("@/infrastructure/dataset/record-store", () => ({ loadGalleryRecordsResult: async () => ({ records: db.records }) }));
vi.mock("@/infrastructure/dataset/gallery-client", () => ({
  datasetAccess: () => null,
  saveTwinToDataset: async (handle: string, twin: { handle: string }) => {
    db.saved.push([handle, twin.handle]);
    const r = db.records.find((x) => x.handle === handle);
    if (r) r.twin = twin;
  },
}));

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "twin-flow-"));
const record = (handle: string) => ({
  record_version: 2,
  subject_type: "user",
  handle,
  orgs: [],
  taste: { dims: [], core: null, distinct: null },
  run_id: `run-${handle}`,
  stats: { created: { total: 0, models: 0, datasets: 0, spaces: 0 } },
  twin: null,
});
const like = (repo: string) => ({ createdAt: "2026-06-01T00:00:00Z", repo: { name: repo, type: "model" } });
const both = [like("x/niche1"), like("y/niche2")];
let people = ["ada", "bob"];
const twinName = (p: TwinApiPayload) => (p.available ? p.twin.person.handle : p.reason);

let findHubTwin: typeof import("@/application/hub-twin").findHubTwin;

beforeAll(async () => {
  vi.spyOn(process, "cwd").mockReturnValue(dir);
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const u = String(input);
    const json = (v: unknown) => new Response(JSON.stringify(v), { status: 200 });
    if (u.includes("/likers")) return json(people.map((user) => ({ user, type: "user" })));
    if (/\/api\/models\/(x|y)\/niche/.test(u)) return json({ likes: 8, private: false });
    for (const p of people) {
      if (u.includes(`/api/users/${p}/likes`)) return json(both);
      if (u.includes(`/api/users/${p}/overview`)) return json({ user: p, createdAt: "2021-01-01T00:00:00Z", numModels: 0 });
    }
    return json([]);
  });
  ({ findHubTwin } = await import("@/application/hub-twin"));
});
beforeEach(() => {
  people = ["ada", "bob"];
  db.records = people.map(record);
  db.saved = [];
  fs.rmSync(path.join(dir, ".cache"), { recursive: true, force: true });
});
afterAll(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("a twin from start to finish", () => {
  it("a preview saves nothing and leaves no trace in the real result", async () => {
    expect(twinName(await findHubTwin({ handle: "bob" }))).toBe("ada");
    expect(db.saved).toEqual([]);
    const real = await findHubTwin({ handle: "ada", persist: true });
    // bob was only looked at: nobody can be told that they are bob's twin.
    expect(real).toMatchObject({ available: true, mutual: false });
    expect(fs.readdirSync(path.join(dir, ".cache", "wrapped-2026", "twin")).sort()).toEqual(["preview-bob.json", "user-ada.json"]);
  });

  it("pairs people two by two: nobody is given somebody else's twin while others are free", async () => {
    people = ["ada", "bob", "cleo", "dan"];
    db.records = people.map(record);
    const twins: Record<string, string> = {};
    for (const p of people) twins[p] = twinName(await findHubTwin({ handle: p, persist: true }));
    for (const p of people) {
      expect(twins[twins[p]!]).toBe(p);
      expect(await findHubTwin({ handle: p, persist: true })).toMatchObject({ mutual: true });
    }
    // One more than a pair: they still get somebody, without breaking the pairs.
    people.push("eve");
    db.records.push(record("eve"));
    expect(people.slice(0, 4)).toContain(twinName(await findHubTwin({ handle: "eve", persist: true })));
    expect(await findHubTwin({ handle: "ada", persist: true })).toMatchObject({ mutual: true });
  });

  it("a real twin is saved once, stays after the disk is wiped, and is mutual only when both have it", async () => {
    const ada = await findHubTwin({ handle: "ada", persist: true });
    expect([twinName(ada), ada.available && ada.mutual]).toEqual(["bob", false]);
    fs.rmSync(path.join(dir, ".cache"), { recursive: true, force: true });
    expect(twinName(await findHubTwin({ handle: "ada", persist: true }))).toBe("bob");
    expect(await findHubTwin({ handle: "bob", persist: true })).toMatchObject({ available: true, mutual: true });
    expect(await findHubTwin({ handle: "ada", persist: true })).toMatchObject({ available: true, mutual: true });
    expect(db.saved).toEqual([["ada", "bob"], ["bob", "ada"]]);
  });
});
