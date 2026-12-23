import { downloadFile } from "@huggingface/hub";
import sharp from "sharp";
import { safeFileHandle, splitFor, type GalleryRecordV2, type RecordTwin } from "@/domain/record";
import type { SubjectType } from "@/domain/types";
import { imageGate } from "@/infrastructure/runtime/gate";
import { singleton } from "@/infrastructure/runtime/singleton";
import { wallStore, type DatasetAccess, type WallEntry } from "./wall-store";

/*
 * Community wall on top of the app's own dataset. Writes are queued and
 * committed in batches (wall-store.ts); the wall shows queued cards at once.
 */

export function getGalleryDatasetConfig(): {
  datasetId?: string;
  writeEnabled: boolean;
  token?: string;
} {
  const datasetId = process.env.WRAPPED_DATASET_ID?.trim() || undefined;
  const writeEnabled = process.env.WRAPPED_DATASET_WRITE !== "false";
  const token = process.env.HF_TOKEN?.trim() || undefined;
  return { datasetId, writeEnabled, token };
}

export function datasetAccess(): DatasetAccess | null {
  const cfg = getGalleryDatasetConfig();
  return cfg.datasetId && cfg.token ? { datasetId: cfg.datasetId, token: cfg.token } : null;
}

export const sanitizeRepoFileHandle = safeFileHandle;

/**
 * Puts a card (and its v2 record: record JSON, index row, one history line per
 * run_id) on the wall. `synced: true` means the wall serves this card from now
 * on; the commit follows within a minute, with retries.
 */
export function upsertShareCardToDataset(params: {
  handle: string;
  subjectType: SubjectType;
  pngBuffer: Buffer;
  record?: GalleryRecordV2;
}): { synced: boolean } {
  const access = datasetAccess();
  if (!access || !getGalleryDatasetConfig().writeEnabled) return { synced: false };
  const record = params.record && params.record.handle.toLowerCase() === params.handle.toLowerCase() ? params.record : null;
  const synced = wallStore(access).putCard({ subjectType: params.subjectType, handle: params.handle, png: params.pngBuffer, record });
  if (synced) forgetImages(params.subjectType, params.handle);
  return { synced };
}

/** Remembers who somebody's twin is, in their own record. */
export async function saveTwinToDataset(handle: string, twin: RecordTwin): Promise<void> {
  const access = datasetAccess();
  if (!access || !getGalleryDatasetConfig().writeEnabled) return;
  await wallStore(access).setTwin(handle, twin).catch(() => false);
}

/** Removes the card, record, history and index row. The wall hides it at once; resolves when committed. */
export async function removeShareCardFromDataset(params: {
  handle: string;
  subjectType: SubjectType;
}): Promise<{ removed: boolean; error?: string }> {
  const access = datasetAccess();
  if (!access || !getGalleryDatasetConfig().writeEnabled) return { removed: false, error: "Dataset not configured for writing" };
  forgetImages(params.subjectType, params.handle);
  const r = await wallStore(access).removeSubject(params);
  return { removed: r.ok, error: r.error };
}

/** Everyone on the wall, newest first ([] when no dataset is configured). Throws when it cannot be read. */
export async function listGalleryEntries(): Promise<WallEntry[]> {
  const access = datasetAccess();
  return access ? (await wallStore(access).read()).entries : [];
}

// ── Images ─────────────────────────────────────────────────────────────────

/** Bytes kept in memory, least recently used evicted first. Keys carry the card version. */
class ByteCache {
  private readonly map = new Map<string, Buffer>();
  private bytes = 0;
  constructor(private readonly maxBytes: number) {}

  get(key: string): Buffer | undefined {
    const hit = this.map.get(key);
    if (hit) {
      this.map.delete(key);
      this.map.set(key, hit);
    }
    return hit;
  }

  set(key: string, value: Buffer) {
    this.delete(key);
    if (value.length > this.maxBytes / 4) return;
    this.map.set(key, value);
    this.bytes += value.length;
    for (const [k] of this.map) {
      if (this.bytes <= this.maxBytes) break;
      this.delete(k);
    }
  }

  delete(key: string) {
    this.bytes -= this.map.get(key)?.length ?? 0;
    this.map.delete(key);
  }

  deletePrefix(prefix: string) {
    for (const k of [...this.map.keys()]) if (k.startsWith(prefix)) this.delete(k);
  }
}

const images = () =>
  singleton("wall-images", () => ({
    full: new ByteCache(48 * 1024 * 1024),
    thumb: new ByteCache(96 * 1024 * 1024),
    inflight: new Map<string, Promise<Buffer | null>>(),
  }));

const imageKey = (type: SubjectType, handle: string) => `${splitFor(type)}/${safeFileHandle(handle)}@`;

function forgetImages(type: SubjectType, handle: string) {
  images().full.deletePrefix(imageKey(type, handle));
  images().thumb.deletePrefix(imageKey(type, handle));
}

/** One load per image, however many visitors ask for it at once. */
function once(key: string, load: () => Promise<Buffer | null>): Promise<Buffer | null> {
  const { inflight } = images();
  const running = inflight.get(key);
  if (running) return running;
  const p = load().finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

export const THUMB_WIDTH = 480;

/**
 * A card image, only for subjects listed on the wall (null otherwise). `thumb`:
 * a 480 px WebP for tiles (a full PNG decodes to ~6 MB of GPU memory each).
 * Throws when the dataset cannot be read.
 */
export async function readGalleryImage(kind: "user" | "organization", handle: string, thumb = false): Promise<Buffer | null> {
  const access = datasetAccess();
  if (!access) return null;
  const store = wallStore(access);
  const split = splitFor(kind);
  const entry = (await store.read()).byKey.get(`${split}/${safeFileHandle(handle)}`);
  if (!entry) return null;
  const key = `${imageKey(kind, handle)}${entry.version}`;
  const { full: fulls, thumb: thumbs } = images();

  const full = () =>
    fulls.get(key) ??
    once(`full:${key}`, async () => {
      const queued = store.pendingImage(split, handle);
      if (queued) return queued;
      const res = await downloadFile({ repo: { type: "dataset", name: access.datasetId }, path: `${split}/${entry.fileName}`, accessToken: access.token });
      if (!res) return null;
      const png = Buffer.from(await res.arrayBuffer());
      fulls.set(key, png);
      return png;
    });
  if (!thumb) return full();

  return (
    thumbs.get(key) ??
    once(`thumb:${key}`, async () => {
      const png = await full();
      if (!png) return null;
      const webp = await imageGate().run(() => sharp(png).resize({ width: THUMB_WIDTH, withoutEnlargement: true }).webp({ quality: 80 }).toBuffer());
      thumbs.set(key, webp);
      return webp;
    })
  );
}
