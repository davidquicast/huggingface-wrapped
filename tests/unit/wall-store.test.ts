import type { CommitOperation } from "@huggingface/hub";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseGalleryRecord, parseHistoryJsonl, type GalleryRecordV2 } from "@/domain/record";
import { subjectFiles, WALL_LIMITS, WallStore, type DatasetPort } from "@/infrastructure/dataset/wall-store";

/** A dataset repo in memory: atomic commits, parent check, scripted failures. */
class FakeRepo implements DatasetPort {
  files = new Map<string, string>();
  commits: Array<{ title: string; paths: string[] }> = [];
  fail: Array<number | "network" | "after-commit"> = [];
  reads = 0;
  private n = 0;
  head = async () => `c${this.n}`;
  read = async (_a: unknown, path: string) => {
    this.reads += 1;
    return this.files.get(path) ?? null;
  };
  existing = async (_a: unknown, paths: string[]) => new Set(paths.filter((p) => this.files.has(p)));
  commit = async (_a: unknown, p: { title: string; parent: string; operations: CommitOperation[] }) => {
    const f = this.fail.shift();
    if (typeof f === "number") throw Object.assign(new Error("hub"), { statusCode: f });
    if (f === "network") throw new Error("network");
    if (p.parent !== `c${this.n}`) throw Object.assign(new Error("moved"), { statusCode: 412 });
    for (const o of p.operations) {
      if (o.operation === "delete") {
        if (!this.files.delete(o.path)) throw Object.assign(new Error(`missing ${o.path}`), { statusCode: 400 });
      } else if (o.operation === "addOrUpdate") this.files.set(o.path, await (o.content as Blob).text());
    }
    this.n += 1;
    this.commits.push({ title: p.title, paths: p.operations.map((o) => o.path) });
    if (f === "after-commit") throw new Error("timeout after the server committed");
    return `c${this.n}`;
  };
  /** Someone else commits. */
  outside(path: string, content: string) {
    this.files.set(path, content);
    this.n += 1;
  }
  lines = (path: string) => (this.files.get(path) ?? "").split("\n").filter(Boolean).map((l) => JSON.parse(l) as Record<string, unknown>);
}

const record = (handle: string, run = `run-${handle}`) =>
  parseGalleryRecord({ record_version: 2, handle, run_id: run, generated_at: "2026-12-01T00:00:00Z" }) as GalleryRecordV2;
const card = (handle: string, run?: string) => ({ subjectType: "user" as const, handle, png: Buffer.from(`png:${run ?? handle}`), record: record(handle, run) });

let repo: FakeRepo;
let store: WallStore;
beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse("2026-12-20T10:00:00Z") });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  repo = new FakeRepo();
  store = new WallStore({ datasetId: "o/d", token: "t" }, repo);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("wall store: batched, durable writes", () => {
  it("shows a queued card at once and commits a burst together", async () => {
    for (let i = 0; i < 20; i++) expect(store.putCard(card(`user${i}`))).toBe(true);
    expect((await store.read()).entries.map((e) => e.username)[0]).toBe("user19");
    expect(repo.commits).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(repo.commits).toHaveLength(1);
    expect(repo.lines("users/metadata.jsonl")).toHaveLength(20);
    expect(repo.lines("records/users.jsonl")).toHaveLength(20);
    expect(repo.files.get("users/images/user3.png")).toBe("png:user3");
    expect(store.stats).toMatchObject({ pending: 0, pendingBytes: 0 });
  });

  it("remembers a twin without touching the card, and a new card keeps it", async () => {
    const twin = { handle: "bea", algo: "twin@4", matched_at: "2026-12-20T10:00:00Z" };
    const saved = () => JSON.parse(repo.files.get("records/users/ana.json")!) as GalleryRecordV2;
    expect(await store.setTwin("nobody", twin)).toBe(false);
    store.putCard(card("ana"));
    await vi.advanceTimersByTimeAsync(3_000);
    expect(await store.setTwin("ana", twin)).toBe(true);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(saved().twin).toEqual(twin);
    expect(repo.files.get("users/images/ana.png")).toBe("png:ana");
    expect(repo.lines("users/metadata.jsonl")).toHaveLength(1);
    store.putCard(card("ana", "run2"));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(saved()).toMatchObject({ run_id: "run2", twin });
    expect(repo.files.get("users/images/ana.png")).toBe("png:run2");
    // Found while the card is still waiting: both travel together.
    store.putCard(card("cat"));
    await store.setTwin("cat", twin);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(repo.files.get("users/images/cat.png")).toBe("png:cat");
    expect(repo.lines("records/users.jsonl").every((r) => (r.twin as typeof twin).handle === "bea")).toBe(true);
    expect(store.stats).toMatchObject({ pending: 0, pendingBytes: 0 });
  });

  it("stays under 81 commits per hour while cards keep coming", async () => {
    for (let i = 0; i < 720; i++) {
      store.putCard(card(`u${i}`));
      await vi.advanceTimersByTimeAsync(5_000);
    }
    expect(repo.commits.length).toBeLessThanOrEqual(81);
    await vi.advanceTimersByTimeAsync(WALL_LIMITS.commitGapMs);
    expect(repo.lines("users/metadata.jsonl")).toHaveLength(720);
  });

  it("keeps only the latest card of a subject, with one history line per run", async () => {
    store.putCard(card("Alice", "r1"));
    await store.drain();
    store.putCard(card("alice", "r2"));
    store.putCard(card("ALICE", "r3"));
    store.putCard(card("ALICE", "r3"));
    await store.drain();
    expect(repo.lines("users/metadata.jsonl")).toEqual([{ file_name: "images/alice.png", username: "ALICE" }]);
    expect(repo.files.get("users/images/alice.png")).toBe("png:r3");
    expect(parseHistoryJsonl(repo.files.get("history/users/alice.jsonl")).map((h) => h.run_id)).toEqual(["r1", "r3"]);
    expect((await store.read()).entries).toHaveLength(1);
  });

  it("retries with backoff and loses nothing", async () => {
    repo.fail = [429, "network", 500];
    store.putCard(card("alice"));
    await vi.advanceTimersByTimeAsync(3_000);
    expect(store.stats).toMatchObject({ pending: 1, failures: 1 });
    expect((await store.read()).entries).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(30_000 + 60_000 + 120_000);
    expect(repo.lines("users/metadata.jsonl")).toHaveLength(1);
    expect(store.stats).toMatchObject({ pending: 0, failures: 0 });
  });

  it("rebuilds on top of a commit made by someone else", async () => {
    store.putCard(card("alice"));
    await store.drain();
    repo.outside("users/metadata.jsonl", `{"file_name":"images/zoe.png","username":"zoe"}\n${repo.files.get("users/metadata.jsonl")}`);
    store.putCard(card("bob"));
    expect(await store.drain()).toBe(true);
    expect(repo.lines("users/metadata.jsonl").map((r) => r.username)).toEqual(["bob", "zoe", "alice"]);
  });

  it("is idempotent when a commit landed but its answer was lost", async () => {
    repo.fail = ["after-commit"];
    store.putCard(card("alice"));
    expect(await store.drain()).toBe(false);
    expect(await store.drain()).toBe(true);
    expect(repo.lines("users/metadata.jsonl")).toHaveLength(1);
    expect(repo.lines("history/users/alice.jsonl")).toHaveLength(1);
  });

  it("never writes when the dataset cannot be read", async () => {
    repo.read = async () => {
      throw new Error("down");
    };
    store.putCard(card("alice"));
    expect(await store.drain()).toBe(false);
    expect(repo.commits).toHaveLength(0);
    await expect(store.read()).rejects.toThrow();
  });

  it("drops a card the Hub rejects instead of blocking everyone behind it", async () => {
    const commit = repo.commit;
    repo.commit = async (a, p) => {
      if (p.operations.some((o) => o.operation !== "copy" && o.path === "users/images/bad.png")) throw Object.assign(new Error("bad"), { statusCode: 400 });
      return commit(a, p);
    };
    for (const h of ["a", "bad", "c", "d"]) store.putCard(card(h));
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(repo.lines("users/metadata.jsonl").map((r) => r.username).sort()).toEqual(["a", "c", "d"]);
    expect(store.stats.pending).toBe(0);
  });

  it("refuses new cards when too many images wait in memory", () => {
    const big = Buffer.alloc(60 * 1024 * 1024);
    expect(store.putCard({ ...card("a"), png: big })).toBe(true);
    expect(store.putCard({ ...card("b"), png: big })).toBe(true);
    expect(store.putCard({ ...card("c"), png: big })).toBe(false);
    // Replacing one's own queued card frees its room first.
    expect(store.putCard({ ...card("a"), png: big })).toBe(true);
  });
});

describe("wall store: removal", () => {
  it("deletes card, record, history and rows, and hides the subject at once", async () => {
    store.putCard(card("alice"));
    store.putCard(card("bob"));
    await store.drain();
    const done = store.removeSubject({ subjectType: "user", handle: "Alice" });
    expect((await store.read()).byKey.has("users/alice")).toBe(false);
    await vi.advanceTimersByTimeAsync(WALL_LIMITS.removalGapMs + 1);
    expect(await done).toEqual({ ok: true });
    expect([...repo.files.keys()].filter((p) => p.includes("alice"))).toEqual([]);
    expect([...repo.files.values()].join("")).not.toContain("alice");
    expect(repo.lines("records/users.jsonl")).toHaveLength(1);
  });

  it("removes the last subject and a queued card that was never committed", async () => {
    store.putCard(card("alice"));
    await store.drain();
    store.putCard(card("alice", "r2"));
    const done = store.removeSubject({ subjectType: "user", handle: "alice" });
    await vi.advanceTimersByTimeAsync(WALL_LIMITS.commitGapMs);
    expect((await done).ok).toBe(true);
    expect([...repo.files.keys()]).toEqual([]);
  });

  it("does not claim success while the commit keeps failing", async () => {
    store.putCard(card("alice"));
    await store.drain();
    repo.fail = Array(10).fill(500);
    const done = store.removeSubject({ subjectType: "user", handle: "alice" });
    await vi.advanceTimersByTimeAsync(51_000);
    expect((await done).ok).toBe(false);
    expect((await store.read()).entries).toHaveLength(0);
  });
});

describe("wall store: size", () => {
  const seed = (n: number) => {
    repo.files.set("users/metadata.jsonl", Array.from({ length: n }, (_, i) => `{"file_name":"images/u${i}.png","username":"u${i}"}\n`).join(""));
    repo.files.set("records/users.jsonl", Array.from({ length: n }, (_, i) => `${JSON.stringify(record(`u${i}`))}\n`).join(""));
  };

  it("rewrites a large index on a timer, keeps new rows visible, and saves it on shutdown", async () => {
    seed(1000);
    store.putCard(card("first"));
    await vi.advanceTimersByTimeAsync(3_000); // first commit after start: index due
    store.putCard(card("second"));
    await vi.advanceTimersByTimeAsync(WALL_LIMITS.commitGapMs);
    expect(repo.commits.at(-1)!.paths).not.toContain("records/users.jsonl");
    expect(((await store.read()).byKey.get("users/second")!.record as GalleryRecordV2).run_id).toBe("run-second");
    // An outside commit forces a reload: the row not indexed yet survives it.
    repo.outside("README.md", "x");
    store.putCard(card("third"));
    expect(await store.drain()).toBe(true);
    expect(repo.lines("records/users.jsonl")).toHaveLength(1003);
  });

  it("puts new subjects in sub-folders near the Hub's 10k files per folder, old ones stay", async () => {
    seed(WALL_LIMITS.flatFolderMax);
    store.putCard(card("newcomer"));
    store.putCard(card("u5", "again"));
    await store.drain();
    const row = repo.lines("users/metadata.jsonl").find((r) => r.username === "newcomer")!;
    expect(row.file_name).toMatch(/^images\/[0-9a-f]{2}\/newcomer\.png$/);
    expect(repo.files.get(`users/${row.file_name as string}`)).toBe("png:newcomer");
    expect(repo.files.get("users/images/u5.png")).toBe("png:again");
    expect(subjectFiles("users", "newcomer", row as never, 3).fileName).toBe(row.file_name);
    const done = store.removeSubject({ subjectType: "user", handle: "newcomer" });
    await vi.advanceTimersByTimeAsync(WALL_LIMITS.commitGapMs);
    expect((await done).ok).toBe(true);
    expect([...repo.files.keys()].filter((p) => p.includes("newcomer"))).toEqual([]);
  });

  it("lists 10,000 cards from memory", async () => {
    seed(10_000);
    const { entries } = await store.read();
    expect(entries).toHaveLength(10_000);
    const reads = repo.reads;
    await store.read();
    expect(repo.reads).toBe(reads);
  });
});
