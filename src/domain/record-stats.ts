import { dedupeLatestRecords, isRecordV2, type AnyGalleryRecord, type GalleryRecordV2 } from "./record";

/**
 * Global statistics over many gallery records (for a future /stats page or a
 * Hub-side badge service). Pure. Categories seen in fewer than `k` records are
 * folded into `other` so a public stats page never singles anyone out.
 */

export interface CategoryStat {
  name: string;
  /** Number of records having it. */
  records: number;
  /** records / v2 records, 0..1 (4 decimals). */
  share: number;
}

export interface GlobalStats {
  totals: {
    records: number;
    v2: number;
    legacy: number;
    users: number;
    organizations: number;
  };
  sums: {
    created: { models: number; datasets: number; spaces: number; total: number };
    maintained_total: number;
    likes_given: number;
    likes_received: number;
    downloads_30d: number;
    papers: number;
    collections: number;
  };
  medians: {
    created_total: number | null;
    likes_given: number | null;
    active_months: number | null;
    badges: number | null;
  };
  distributions: {
    created_total: Array<{ bucket: string; records: number }>;
    /** index = number of active months (0..12). */
    active_months: number[];
    /** index = local peak hour (0..23); records with no peak are skipped. */
    peak_hour: number[];
    chronotypes: CategoryStat[];
    join_years: CategoryStat[];
    tiers: CategoryStat[];
  };
  top: {
    personas: CategoryStat[];
    badges: CategoryStat[];
    tasks: CategoryStat[];
    libraries: CategoryStat[];
    languages: CategoryStat[];
    taste_cores: CategoryStat[];
  };
  /** Records folded into "other" across all categorical lists. */
  suppressed_categories: number;
}

export interface AggregateOptions {
  /** Minimum records per category before it is shown by name. Default 3. */
  k?: number;
  /** Max entries per top list. Default 10. */
  top?: number;
  /** Count users and organizations together (default) or one subject type only. */
  subjectType?: "user" | "organization";
}

const CREATED_BUCKETS: Array<{ bucket: string; min: number; max: number }> = [
  { bucket: "0", min: 0, max: 0 },
  { bucket: "1", min: 1, max: 1 },
  { bucket: "2-4", min: 2, max: 4 },
  { bucket: "5-9", min: 5, max: 9 },
  { bucket: "10-24", min: 10, max: 24 },
  { bucket: "25-99", min: 25, max: 99 },
  { bucket: "100+", min: 100, max: Number.POSITIVE_INFINITY },
];

function median(xs: number[]): number | null {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

const round4 = (x: number) => Math.round(x * 10_000) / 10_000;

function categories(
  rows: GalleryRecordV2[],
  pick: (r: GalleryRecordV2) => Iterable<string | null | undefined>,
  k: number,
  top: number,
  counter: { suppressed: number },
): CategoryStat[] {
  const m = new Map<string, number>();
  for (const r of rows) {
    const seen = new Set<string>();
    for (const v of pick(r)) if (v) seen.add(v);
    for (const v of seen) m.set(v, (m.get(v) ?? 0) + 1);
  }
  const denom = rows.length || 1;
  const visible: CategoryStat[] = [];
  let other = 0;
  for (const [name, records] of m) {
    if (records >= k) visible.push({ name, records, share: round4(records / denom) });
    else {
      other += records;
      counter.suppressed += 1;
    }
  }
  visible.sort((a, b) => b.records - a.records || a.name.localeCompare(b.name));
  const out = visible.slice(0, top);
  if (other > 0) out.push({ name: "other", records: other, share: round4(other / denom) });
  return out;
}

export function aggregateGalleryRecords(
  input: ReadonlyArray<AnyGalleryRecord>,
  opts: AggregateOptions = {},
): GlobalStats {
  const k = opts.k ?? 3;
  const topN = opts.top ?? 10;
  const all = dedupeLatestRecords(input).filter((r) => !opts.subjectType || r.subject_type === opts.subjectType);
  const v2 = all.filter(isRecordV2);
  const counter = { suppressed: 0 };

  const sums: GlobalStats["sums"] = {
    created: { models: 0, datasets: 0, spaces: 0, total: 0 },
    maintained_total: 0,
    likes_given: 0,
    likes_received: 0,
    downloads_30d: 0,
    papers: 0,
    collections: 0,
  };
  const activeMonths = new Array<number>(13).fill(0);
  const peakHour = new Array<number>(24).fill(0);
  const createdBuckets = CREATED_BUCKETS.map((b) => ({ bucket: b.bucket, records: 0 }));

  for (const r of v2) {
    const s = r.stats;
    sums.created.models += s.created.models;
    sums.created.datasets += s.created.datasets;
    sums.created.spaces += s.created.spaces;
    sums.created.total += s.created.total;
    sums.maintained_total += s.maintained.total;
    sums.likes_given += s.likes_given ?? 0;
    sums.likes_received += s.likes_received;
    sums.downloads_30d += s.downloads_30d;
    sums.papers += s.papers;
    sums.collections += s.collections ?? 0;
    const am = Math.max(0, Math.min(12, Math.round(s.active_months)));
    activeMonths[am] = (activeMonths[am] ?? 0) + 1;
    if (s.peak_hour !== null && s.peak_hour >= 0 && s.peak_hour <= 23) {
      peakHour[s.peak_hour] = (peakHour[s.peak_hour] ?? 0) + 1;
    }
    const i = CREATED_BUCKETS.findIndex((b) => s.created.total >= b.min && s.created.total <= b.max);
    if (i >= 0) createdBuckets[i]!.records += 1;
  }

  return {
    totals: {
      records: all.length,
      v2: v2.length,
      legacy: all.length - v2.length,
      users: all.filter((r) => r.subject_type === "user").length,
      organizations: all.filter((r) => r.subject_type === "organization").length,
    },
    sums,
    medians: {
      created_total: median(v2.map((r) => r.stats.created.total)),
      likes_given: median(v2.flatMap((r) => (r.stats.likes_given === null ? [] : [r.stats.likes_given]))),
      active_months: median(v2.map((r) => r.stats.active_months)),
      badges: median(v2.map((r) => r.badges.length)),
    },
    distributions: {
      created_total: createdBuckets,
      active_months: activeMonths,
      peak_hour: peakHour,
      chronotypes: categories(v2, (r) => [r.stats.chronotype], k, topN, counter),
      join_years: categories(v2, (r) => [r.profile.join_year === null ? null : String(r.profile.join_year)], k, 50, counter),
      tiers: categories(v2, (r) => [r.persona.tier], k, topN, counter),
    },
    top: {
      personas: categories(v2, (r) => [r.persona.huggy_id], k, topN, counter),
      badges: categories(v2, (r) => r.badges, k, topN * 5, counter),
      tasks: categories(v2, (r) => r.top.tasks.map((t) => t.name), k, topN, counter),
      libraries: categories(v2, (r) => r.top.libraries.map((t) => t.name), k, topN, counter),
      languages: categories(v2, (r) => r.top.languages.map((t) => t.name), k, topN, counter),
      taste_cores: categories(v2, (r) => [r.taste.core], k, topN, counter),
    },
    suppressed_categories: counter.suppressed,
  };
}
