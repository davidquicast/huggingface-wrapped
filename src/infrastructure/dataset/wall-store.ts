import crypto from "node:crypto";
import { commit, datasetInfo, downloadFile, pathsInfo, type CommitOperation } from "@huggingface/hub";
import {
  appendHistory,
  buildHistoryEntry,
  isRecordV2,
  parseGalleryRecordsJsonl,
  recordPaths,
  safeFileHandle,
  serializeRecordsJsonl,
  splitFor,
  type AnyGalleryRecord,
  type DatasetSplit,
  type GalleryRecordV2,
  type RecordTwin,
} from "@/domain/record";
import type { SubjectType } from "@/domain/types";
import { singleton } from "@/infrastructure/runtime/singleton";

/*
 * The app database in memory, and its write queue.
 *
 * The app's dataset is a git repository: "not meant to work as a database
 * with a lot of writes" (https://huggingface.co/docs/hub/storage-limits), and
 * commits per repo are rate limited (https://huggingface.co/docs/hub/rate-limits,
 * "Granular user action Rate limits"; the number is not published). So writes
 * are queued and many cards travel in ONE commit.
 *
 *  - Readers see queued writes at once (a card is on the wall when it is
 *    accepted, a removed one is gone), then the commit makes them durable.
 *  - The latest write of a subject replaces its queued one.
 *  - Every commit names its parent: if anything else changed the repo, the Hub
 *    refuses it, we read the files again and rebuild. A failed read aborts.
 *    Nothing is ever overwritten blindly, and a commit is all or nothing.
 *  - Failures stay queued and retry with backoff. SIGTERM flushes
 *    (src/instrumentation.ts).
 *
 * One process writes (one Space container). The record files are the source of
 * truth; records/<split>.jsonl is a derived index, so once it is large it is
 * rewritten every few minutes instead of in every commit.
 */

export interface DatasetAccess {
  datasetId: string;
  token: string;
}

/**
 * Strict read: null ONLY when the file does not exist (the Hub answers 404
 * EntryNotFound); throws on any other failure. Treating a failed read as
 * "empty" and writing it back would wipe the wall.
 */
export async function readDatasetTextStrict(access: DatasetAccess, path: string, revision?: string): Promise<string | null> {
  const res = await downloadFile({
    repo: { type: "dataset", name: access.datasetId },
    path,
    revision,
    accessToken: access.token,
  });
  return res ? await res.text() : null;
}

/** Replaces (or inserts) one subject's row in an index; newest first. */
export function upsertIndexRows(rows: ReadonlyArray<GalleryRecordV2>, record: GalleryRecordV2): GalleryRecordV2[] {
  const h = record.handle.toLowerCase();
  return [record, ...rows.filter((r) => r.handle.toLowerCase() !== h)];
}

export function removeIndexRow(rows: ReadonlyArray<GalleryRecordV2>, handle: string): GalleryRecordV2[] {
  const h = handle.toLowerCase();
  return rows.filter((r) => r.handle.toLowerCase() !== h);
}

export interface WallRow {
  file_name: string;
  username: string;
}

interface SplitState {
  rows: WallRow[];
  index: GalleryRecordV2[];
}

type RepoState = { head: string; at: number } & Record<DatasetSplit, SplitState>;

export interface PendingWrite {
  op: "upsert" | "remove";
  split: DatasetSplit;
  handle: string;
  png: Buffer | null;
  record: GalleryRecordV2 | null;
  waiters: Array<(r: { ok: boolean; error?: string }) => void>;
}

export interface WallEntry {
  username: string;
  kind: "user" | "organization";
  /** Changes with the card (image cache key). */
  version: string;
  fileName: string;
  record: AnyGalleryRecord;
}

/** Hub calls the store needs (replaced in tests). */
export interface DatasetPort {
  head(access: DatasetAccess): Promise<string>;
  read(access: DatasetAccess, path: string, revision: string): Promise<string | null>;
  existing(access: DatasetAccess, paths: string[], revision: string): Promise<Set<string>>;
  commit(access: DatasetAccess, p: { title: string; parent: string; operations: CommitOperation[] }): Promise<string>;
}

const repoOf = (a: DatasetAccess) => ({ type: "dataset" as const, name: a.datasetId });

const hubPort: DatasetPort = {
  head: async (a) => (await datasetInfo({ name: a.datasetId, accessToken: a.token, additionalFields: ["sha"] })).sha,
  read: (a, path, revision) => readDatasetTextStrict(a, path, revision),
  existing: async (a, paths, revision) =>
    new Set((await pathsInfo({ repo: repoOf(a), accessToken: a.token, paths, revision })).map((p) => p.path)),
  commit: async (a, p) => {
    const out = await commit({
      repo: repoOf(a),
      accessToken: a.token,
      title: p.title,
      parentCommit: p.parent,
      operations: p.operations,
      abortSignal: AbortSignal.timeout(120_000),
    });
    if (!out?.commit?.oid) throw new Error("Commit answer without an id");
    return out.commit.oid;
  },
};

export const WALL_LIMITS = {
  /** Between commits: 45 s is at most 80 commits per hour. */
  commitGapMs: 45_000,
  /** A removal does not wait for the full gap. */
  removalGapMs: 10_000,
  /** Lets cards that finish together share a commit. */
  collectMs: 2_500,
  /** 3 files per card + shared files; the Hub docs advise 50-100 files per commit. */
  cardsPerCommit: 28,
  /** Card images waiting in memory. */
  maxPendingBytes: 160 * 1024 * 1024,
  /** Indexes up to this many rows go in every commit, larger ones on a timer. */
  indexEveryCommitRows: 400,
  indexGapMs: 10 * 60_000,
  /** The snapshot is re-read after this long (outside edits, e.g. the backfill script). */
  refreshMs: 10 * 60_000,
  retryBaseMs: 30_000,
  retryMaxMs: 10 * 60_000,
  /** The Hub allows 10k files per folder: later subjects go into sub-folders. */
  flatFolderMax: 9_000,
} as const;

const SPLITS: DatasetSplit[] = ["users", "organizations"];
const typeOf = (split: DatasetSplit): SubjectType => (split === "organizations" ? "organization" : "user");
const keyOf = (split: DatasetSplit, handle: string) => `${split}/${safeFileHandle(handle)}`;
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const statusOf = (e: unknown) => (e as { statusCode?: number } | null)?.statusCode;
const jsonl = (rows: WallRow[]) => rows.map((r) => `${JSON.stringify({ file_name: r.file_name, username: r.username })}\n`).join("");

/** A new card of the same person keeps the twin they already have. */
const keepTwin = (r: GalleryRecordV2 | null, before: GalleryRecordV2 | null | undefined) => (r && !r.twin && before?.twin ? { ...r, twin: before.twin } : r);

/** Files of one subject. An existing card keeps its folder. */
export function subjectFiles(split: DatasetSplit, handle: string, row: WallRow | undefined, rowCount: number) {
  const base = recordPaths(typeOf(split), handle);
  const known = row ? /^images\/([0-9a-f]{2})\//.exec(row.file_name)?.[1] : undefined;
  const shard = known ?? (!row && rowCount >= WALL_LIMITS.flatFolderMax ? crypto.createHash("sha256").update(safeFileHandle(handle)).digest("hex").slice(0, 2) : null);
  if (!shard) return { fileName: base.imageFileName, image: base.image, record: base.recordJson, history: base.history };
  const safe = safeFileHandle(handle);
  return {
    fileName: `images/${shard}/${safe}.png`,
    image: `${split}/images/${shard}/${safe}.png`,
    record: `records/${split}/${shard}/${safe}.json`,
    history: `history/${split}/${shard}/${safe}.jsonl`,
  };
}

export function parseWallRows(text: string | null): WallRow[] {
  const rows: WallRow[] = [];
  for (const line of (text ?? "").split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const p = JSON.parse(line) as Partial<WallRow>;
      if (typeof p.file_name === "string" && typeof p.username === "string") rows.push({ file_name: p.file_name, username: p.username });
    } catch {
      // A malformed line is skipped.
    }
  }
  return rows;
}

export class WallStore {
  private state: RepoState | null = null;
  private loading: Promise<RepoState> | null = null;
  private readonly pending = new Map<string, PendingWrite>();
  private pendingBytes = 0;
  /** Index rows committed as files but not yet in records/<split>.jsonl. */
  private readonly unindexed: Record<DatasetSplit, Map<string, GalleryRecordV2>> = { users: new Map(), organizations: new Map() };
  private indexAt = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private timerAt = Infinity;
  private flushing: Promise<void> | null = null;
  private lastCommitAt = 0;
  private retryAt = 0;
  private failures = 0;
  private batchSize: number = WALL_LIMITS.cardsPerCommit;
  private view: { entries: WallEntry[]; byKey: Map<string, WallEntry> } | null = null;

  constructor(
    readonly access: DatasetAccess,
    private readonly port: DatasetPort = hubPort,
  ) {}

  get stats() {
    return { pending: this.pending.size, pendingBytes: this.pendingBytes, failures: this.failures };
  }

  // ── Reading ──────────────────────────────────────────────────────────────

  /** Wall members with queued writes applied, newest first. Throws when the dataset was never readable. */
  async read(): Promise<{ entries: WallEntry[]; byKey: Map<string, WallEntry> }> {
    const s = await this.snapshot();
    this.view ??= this.buildView(s);
    return this.view;
  }

  pendingImage(split: DatasetSplit, handle: string): Buffer | null {
    return this.pending.get(keyOf(split, handle))?.png ?? null;
  }

  private async snapshot(): Promise<RepoState> {
    if (this.state && Date.now() - this.state.at < WALL_LIMITS.refreshMs) return this.state;
    try {
      return await this.load();
    } catch (err) {
      // An old wall is better than none; writers never use this path.
      if (this.state) {
        this.state.at = Date.now() - WALL_LIMITS.refreshMs + 60_000;
        return this.state;
      }
      throw err;
    }
  }

  private load(): Promise<RepoState> {
    this.loading ??= (async () => {
      const before = this.state;
      const head = await this.port.head(this.access);
      if (before && before.head === head) {
        before.at = Date.now();
        return before;
      }
      const [users, organizations] = await Promise.all(
        SPLITS.map(async (split): Promise<SplitState> => {
          const [meta, index] = await Promise.all([
            this.port.read(this.access, `${split}/metadata.jsonl`, head),
            this.port.read(this.access, `records/${split}.jsonl`, head),
          ]);
          let rows = parseGalleryRecordsJsonl(index ?? "", { subjectType: typeOf(split) }).filter(isRecordV2);
          for (const r of this.unindexed[split].values()) rows = upsertIndexRows(rows, r);
          return { rows: parseWallRows(meta), index: rows };
        }),
      );
      // A commit of ours landed while reading: its state is newer.
      if (this.state && this.state !== before) return this.state;
      this.state = { head, at: Date.now(), users: users!, organizations: organizations! };
      this.view = null;
      return this.state;
    })().finally(() => {
      this.loading = null;
    });
    return this.loading;
  }

  private buildView(s: RepoState) {
    const byKey = new Map<string, WallEntry>();
    const add = (split: DatasetSplit, row: WallRow, record: GalleryRecordV2 | null) => {
      const subject_type = typeOf(split);
      byKey.set(keyOf(split, row.username), {
        username: row.username,
        kind: subject_type,
        version: (record?.run_id ?? "").replace(/[^a-z0-9]/gi, "").slice(0, 10) || "1",
        fileName: row.file_name,
        record: record ?? { record_version: 1, handle: row.username, subject_type, card: { split, file_name: row.file_name } },
      });
    };
    for (const split of SPLITS) {
      const queued = [...this.pending.values()].filter((p) => p.split === split && p.op === "upsert").reverse();
      for (const p of queued) {
        const row = s[split].rows.find((r) => same(r.username, p.handle));
        add(split, { username: p.handle, file_name: subjectFiles(split, p.handle, row, s[split].rows.length).fileName }, p.record);
      }
      const index = new Map(s[split].index.map((r) => [r.handle.toLowerCase(), r]));
      for (const row of s[split].rows) {
        const key = keyOf(split, row.username);
        if (this.pending.has(key) || byKey.has(key)) continue;
        add(split, row, index.get(row.username.toLowerCase()) ?? null);
      }
    }
    return { entries: [...byKey.values()], byKey };
  }

  // ── Writing ──────────────────────────────────────────────────────────────

  /** Queues a card. False when too many images are already waiting (the caller offers a retry). */
  putCard(p: { subjectType: SubjectType; handle: string; png: Buffer; record: GalleryRecordV2 | null }): boolean {
    const split = splitFor(p.subjectType);
    const key = keyOf(split, p.handle);
    const old = this.pending.get(key);
    if (this.pendingBytes - (old?.png?.length ?? 0) + p.png.length > WALL_LIMITS.maxPendingBytes) return false;
    const before = old ? old.record : this.state?.[split].index.find((r) => same(r.handle, p.handle));
    this.queue(key, { op: "upsert", split, handle: p.handle, png: p.png, record: keepTwin(p.record, before), waiters: [] });
    return true;
  }

  /** Writes the twin into the record of somebody on the wall; the card stays as it is. */
  async setTwin(handle: string, twin: RecordTwin): Promise<boolean> {
    const key = keyOf("users", handle);
    const entry = (await this.read()).byKey.get(key);
    const old = this.pending.get(key);
    if (!entry || !isRecordV2(entry.record) || old?.op === "remove") return false;
    this.queue(key, { op: "upsert", split: "users", handle: entry.username, png: old?.png ?? null, record: { ...entry.record, twin }, waiters: [] });
    return true;
  }

  /** Hides a subject at once and resolves when the removal is committed (or `timeoutMs` passed; it stays queued). */
  removeSubject(p: { subjectType: SubjectType; handle: string }, timeoutMs = 50_000): Promise<{ ok: boolean; error?: string }> {
    const split = splitFor(p.subjectType);
    return new Promise((resolve) => {
      const t = setTimeout(() => resolve({ ok: false, error: "Removal still queued" }), timeoutMs);
      const done = (r: { ok: boolean; error?: string }) => {
        clearTimeout(t);
        resolve(r);
      };
      this.queue(keyOf(split, p.handle), { op: "remove", split, handle: p.handle, png: null, record: null, waiters: [done] });
    });
  }

  private queue(key: string, w: PendingWrite) {
    const old = this.pending.get(key);
    if (old) {
      this.pendingBytes -= old.png?.length ?? 0;
      // Whoever waited for the replaced write gets the answer of the new one.
      w.waiters.push(...old.waiters.splice(0));
    }
    this.pending.delete(key);
    this.pending.set(key, w);
    this.pendingBytes += w.png?.length ?? 0;
    this.view = null;
    this.schedule();
  }

  private schedule() {
    const now = Date.now();
    let at = Infinity;
    if (this.pending.size) {
      const gap = [...this.pending.values()].some((p) => p.op === "remove") ? WALL_LIMITS.removalGapMs : WALL_LIMITS.commitGapMs;
      at = Math.max(now + WALL_LIMITS.collectMs, this.lastCommitAt + gap, this.retryAt);
    } else if (this.unindexed.users.size + this.unindexed.organizations.size) {
      at = Math.max(now + WALL_LIMITS.collectMs, this.lastCommitAt + WALL_LIMITS.commitGapMs, this.indexAt + WALL_LIMITS.indexGapMs, this.retryAt);
    }
    if (at === Infinity || (this.timer && this.timerAt <= at)) return;
    if (this.timer) clearTimeout(this.timer);
    this.timerAt = at;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.timerAt = Infinity;
      void this.flushOnce(false);
    }, at - now);
    this.timer.unref?.();
  }

  /** Commits everything queued, now. True when nothing is left. For shutdown and scripts. */
  async drain(): Promise<boolean> {
    const empty = () => !this.pending.size && !this.unindexed.users.size && !this.unindexed.organizations.size;
    while (!empty()) {
      await this.flushOnce(true);
      if (this.failures) return false;
    }
    return true;
  }

  private async flushOnce(last: boolean): Promise<void> {
    while (this.flushing) await this.flushing;
    this.flushing = this.commitBatch(last).finally(() => {
      this.flushing = null;
      this.schedule();
    });
    return this.flushing;
  }

  private async commitBatch(last: boolean): Promise<void> {
    // Removals first: somebody waits for them.
    const batch = [...this.pending]
      .sort(([, a], [, b]) => Number(b.op === "remove") - Number(a.op === "remove"))
      .slice(0, this.batchSize);
    try {
      for (let conflicts = 0; ; conflicts++) {
        try {
          await this.commitWrites(batch, last);
          break;
        } catch (err) {
          // Someone else committed since our snapshot: read again and rebuild.
          if ((statusOf(err) === 412 || statusOf(err) === 409) && conflicts < 3) {
            await this.load();
            continue;
          }
          throw err;
        }
      }
      this.failures = 0;
      this.retryAt = 0;
      this.batchSize = WALL_LIMITS.cardsPerCommit;
      this.settle(batch, { ok: true });
    } catch (err) {
      this.failures += 1;
      const status = statusOf(err);
      this.retryAt = Date.now() + Math.min(WALL_LIMITS.retryMaxMs, WALL_LIMITS.retryBaseMs * 2 ** (this.failures - 1));
      console.error(`[wall] Commit of ${batch.length} cards failed (${status ?? (err as Error).name}), attempt ${this.failures}`);
      // The Hub rejects the content itself: narrow down to the bad card and drop it, so it cannot block the queue.
      if (status === 400 || status === 413 || status === 422) {
        if (batch.length > 1) this.batchSize = Math.ceil(batch.length / 2);
        else {
          this.settle(batch, { ok: false, error: `Rejected by the Hub (${status})` });
          this.batchSize = WALL_LIMITS.cardsPerCommit;
        }
        this.retryAt = Date.now() + WALL_LIMITS.removalGapMs;
      }
    }
  }

  private settle(batch: Array<[string, PendingWrite]>, r: { ok: boolean; error?: string }) {
    for (const [key, w] of batch) {
      if (this.pending.get(key) === w) {
        this.pending.delete(key);
        this.pendingBytes -= w.png?.length ?? 0;
      }
      for (const done of w.waiters.splice(0)) done(r);
    }
    this.view = null;
  }

  private async commitWrites(batch: Array<[string, PendingWrite]>, last: boolean): Promise<void> {
    // Never build on a stale guess: without a snapshot, read (or fail).
    const s = this.state ?? (await this.load());
    const next: Record<DatasetSplit, SplitState> = { users: { ...s.users }, organizations: { ...s.organizations } };
    const files = batch.map(([, w]) => {
      const row = s[w.split].rows.find((r) => same(r.username, w.handle));
      return subjectFiles(w.split, w.handle, row, s[w.split].rows.length);
    });
    const existing = files.length
      ? await this.port.existing(this.access, files.flatMap((f) => [f.image, f.record, f.history]), s.head)
      : new Set<string>();
    const histories = await Promise.all(
      batch.map(([, w], i) =>
        w.op === "upsert" && w.record && existing.has(files[i]!.history) ? this.port.read(this.access, files[i]!.history, s.head) : null,
      ),
    );

    const ops: CommitOperation[] = [];
    const put = (path: string, content: string | Buffer) =>
      ops.push({ operation: "addOrUpdate", path, content: new Blob([typeof content === "string" ? content : new Uint8Array(content)]) });
    const indexed: Record<DatasetSplit, Map<string, GalleryRecordV2 | null>> = { users: new Map(), organizations: new Map() };

    batch.forEach(([, w], i) => {
      const f = files[i]!;
      const st = next[w.split];
      const listed = st.rows;
      st.rows = st.rows.filter((r) => !same(r.username, w.handle));
      if (w.op === "remove") {
        for (const p of [f.image, f.record, f.history]) if (existing.has(p)) ops.push({ operation: "delete", path: p });
        st.index = removeIndexRow(st.index, w.handle);
        indexed[w.split].set(w.handle.toLowerCase(), null);
        return;
      }
      if (w.png) {
        st.rows.unshift({ file_name: f.fileName, username: w.handle });
        put(f.image, w.png);
      } else {
        // Only the record changes. Without their card (removed meanwhile) there is nothing to update.
        if (st.rows.length === listed.length) return;
        st.rows = listed;
      }
      if (!w.record) return;
      const before = st.index.find((r) => same(r.handle, w.handle));
      const record = { ...keepTwin(w.record, before)!, card: { ...w.record.card, file_name: f.fileName } };
      put(f.record, `${JSON.stringify(record, null, 2)}\n`);
      const history = appendHistory(histories[i], buildHistoryEntry(record));
      if (history !== null) put(f.history, history);
      st.index = upsertIndexRows(st.index, record);
      indexed[w.split].set(w.handle.toLowerCase(), record);
    });

    const indexDue = last || Date.now() - this.indexAt >= WALL_LIMITS.indexGapMs;
    const written: DatasetSplit[] = [];
    for (const split of SPLITS) {
      const touched = batch.some(([, w]) => w.split === split);
      const rowsChanged = touched && jsonl(next[split].rows) !== jsonl(s[split].rows);
      if (rowsChanged) {
        // An empty file is not accepted by the dataset viewer: delete it instead.
        if (next[split].rows.length) put(`${split}/metadata.jsonl`, jsonl(next[split].rows));
        else ops.push({ operation: "delete", path: `${split}/metadata.jsonl` });
      }
      const changes = [...indexed[split]];
      const removed = changes.some(([h, r]) => !r && s[split].index.some((x) => same(x.handle, h)));
      const dirty = removed || changes.some(([, r]) => r) || this.unindexed[split].size > 0;
      if (dirty && (removed || indexDue || next[split].index.length <= WALL_LIMITS.indexEveryCommitRows)) {
        written.push(split);
        if (next[split].index.length) put(`records/${split}.jsonl`, serializeRecordsJsonl(next[split].index));
        else if ((await this.port.existing(this.access, [`records/${split}.jsonl`], s.head)).size) ops.push({ operation: "delete", path: `records/${split}.jsonl` });
      }
    }

    if (ops.length) {
      const cards = batch.length;
      const head = await this.port.commit(this.access, {
        title: cards ? `Wall update (${cards} ${cards === 1 ? "card" : "cards"})` : "Records index",
        parent: s.head,
        operations: ops,
      });
      this.lastCommitAt = Date.now();
      this.state = { head, at: Date.now(), ...next };
      this.view = null;
    }
    for (const split of SPLITS) {
      if (written.includes(split)) {
        this.unindexed[split].clear();
        this.indexAt = Date.now();
      } else {
        for (const [h, r] of indexed[split]) {
          if (r) this.unindexed[split].set(h, r);
          else this.unindexed[split].delete(h);
        }
      }
    }
  }
}

const stores = () => singleton("wall-stores", () => new Map<string, WallStore>());

/** The store of a dataset (one per process). */
export function wallStore(access: DatasetAccess): WallStore {
  const hit = stores().get(access.datasetId);
  if (hit) return hit;
  const s = new WallStore(access);
  stores().set(access.datasetId, s);
  return s;
}

/** Commits everything still queued (shutdown, scripts). */
export async function drainWallStores(): Promise<boolean> {
  return (await Promise.all([...stores().values()].map((s) => s.drain()))).every(Boolean);
}
