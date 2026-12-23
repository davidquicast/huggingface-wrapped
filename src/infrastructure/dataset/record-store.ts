import type { AnyGalleryRecord, DatasetSubjectState } from "@/domain/record";
import type { SubjectType } from "@/domain/types";
import { wallStore, type DatasetAccess } from "./wall-store";

/**
 * Reads of the app's own dataset (writes and the snapshot: wall-store.ts).
 * The dataset is public, but the browser never reads it directly: it gets data
 * through our API routes.
 *
 * Layout (relative to the dataset root):
 *   users/images/<handle>.png             latest card
 *   users/metadata.jsonl                  wall membership {file_name, username} (2 columns, newest first)
 *   records/users/<handle>.json           latest v2 record per subject (source of truth)
 *   records/users.jsonl                   v2 index, one record per line (what readers load)
 *   history/users/<handle>.jsonl          one compact line per generation (append-only, capped)
 *   …same for organizations/
 */

export interface RecordsLoad {
  /** False when the dataset is not configured or could not be read. */
  ok: boolean;
  records: AnyGalleryRecord[];
}

/** Records of everyone on the wall (v2, or v1 for old rows), from the in-memory snapshot. */
export async function loadGalleryRecordsResult(access: DatasetAccess | null): Promise<RecordsLoad> {
  if (!access) return { ok: false, records: [] };
  try {
    return { ok: true, records: (await wallStore(access).read()).entries.map((e) => e.record) };
  } catch {
    return { ok: false, records: [] };
  }
}

/** What the dataset holds for one subject (latest v2 record, a v1 wall row, or null when not on the wall). */
export async function readDatasetSubjectState(
  access: DatasetAccess | null,
  subjectType: SubjectType,
  handle: string,
): Promise<DatasetSubjectState> {
  const res = await loadGalleryRecordsResult(access);
  if (!res.ok) return { ok: false };
  const h = handle.trim().toLowerCase();
  return { ok: true, record: res.records.find((r) => r.subject_type === subjectType && r.handle.toLowerCase() === h) ?? null };
}
