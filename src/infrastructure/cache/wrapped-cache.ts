import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import {
  AI_VERSION,
  ANALYTICS_VERSION,
  SCHEMA_VERSION,
  ShareCardFormat,
  SubjectType,
  TEMPLATE_VERSION,
  WRAPPED_YEAR,
  WrappedReport,
} from "@/domain/types";
import type { HubExtractionBundle } from "@/infrastructure/hf-hub/client";
import { singleton } from "@/infrastructure/runtime/singleton";

const CACHE_ROOT = path.join(process.cwd(), ".cache", "wrapped-2026");
const SOFT_TTL_MS = 15 * 60 * 1000; // 15 minutes before re-checking HF Hub for deltas

const inFlightRequests = singleton("inflight-reports", () => new Map<string, Promise<WrappedReport>>());
const inFlightBundles = singleton("inflight-bundles", () => new Map<string, Promise<HubExtractionBundle>>());

export function getCacheKey(
  subjectType: SubjectType,
  handle: string,
): string {
  const safe = handle.trim().toLowerCase().replace(/[^a-z0-9._-]/g, "_");
  return `${WRAPPED_YEAR}-${subjectType}-${safe}`;
}

export function computeSourceFingerprint(
  bundle: HubExtractionBundle,
  timeZone = "UTC",
): string {
  const repoDigest = (repos: HubExtractionBundle["createdModels"]) =>
    repos
      .map((r) => `${r.id}:${r.lastModified ?? ""}:${r.likes}:${r.downloads}`)
      .sort();

  const material = {
    schema: SCHEMA_VERSION,
    analytics: ANALYTICS_VERSION,
    ai: AI_VERSION,
    template: TEMPLATE_VERSION,
    year: WRAPPED_YEAR,
    subjectType: bundle.profile.subjectType,
    handle: bundle.profile.handle.toLowerCase(),
    displayName: bundle.profile.displayName,
    avatarUrl: bundle.profile.avatarUrl ?? "",
    followers: bundle.profile.followers ?? 0,
    models: repoDigest(bundle.createdModels),
    datasets: repoDigest(bundle.createdDatasets),
    spaces: repoDigest(bundle.createdSpaces),
    maintained: repoDigest(bundle.maintainedRepos),
    orgRepos: repoDigest(bundle.orgRepos ?? []),
    likesGivenCount: bundle.likesGiven.length,
    latestLikeAt: bundle.likesGiven[0]?.createdAt ?? "",
    papers: bundle.papers.map((p) => p.id).sort(),
    // Everything else the story shows: a post, an upvote or a collection is news too.
    isPro: bundle.profile.isPro ?? null,
    orgs: [...(bundle.profile.orgs ?? [])].sort(),
    members: bundle.profile.orgMembersCount,
    orgWork: bundle.orgWorkCounts ?? null,
    collections: bundle.collections2026 ?? null,
    kernels: bundle.kernels2026 ?? null,
    social: bundle.social2026 ?? null,
    actions: [...(bundle.actionTimes ?? [])].sort(),
    health: bundle.sourceHealth.map((h) => `${h.source}:${h.status}`).sort(),
    timeZone,
  };

  return crypto
    .createHash("sha256")
    .update(JSON.stringify(material))
    .digest("hex");
}

/** What produced a report. A report from another build is never served as fresh. */
export const BUILD_TAG = [SCHEMA_VERSION, ANALYTICS_VERSION, AI_VERSION, TEMPLATE_VERSION].join("/");

/**
 * Narrower fingerprint used to decide whether the AI narrative can be reused.
 * Opening a Wrapped again must show the same words: the model writes again only
 * when what the words are about changes (another persona, another hit of the
 * year, another rhythm), never for one more repo or like. Hours are left out for
 * organizations: they depend on the time zone of whoever is looking.
 */
export function computeNarrativeFingerprint(params: {
  bundle: HubExtractionBundle;
  personaId: string;
  chronotypeId: string | null;
  busiestMonth: string | null;
  /** The hit of the year: the written lines name it. */
  hitId: string | null;
}): string {
  const org = params.bundle.profile.subjectType === "organization";
  const material = {
    ai: AI_VERSION,
    handle: params.bundle.profile.handle.toLowerCase(),
    persona: params.personaId,
    chronotype: org ? null : params.chronotypeId,
    busiestMonth: org ? null : params.busiestMonth,
    hit: params.hitId,
  };
  return crypto.createHash("sha256").update(JSON.stringify(material)).digest("hex");
}

async function ensureCacheDirs(): Promise<void> {
  await fs.mkdir(path.join(CACHE_ROOT, "cards"), { recursive: true });
  await fs.mkdir(path.join(CACHE_ROOT, "bundles"), { recursive: true });
}

/** Whole file or nothing: a reader never sees half a file. */
async function writeAtomic(file: string, data: string | Buffer): Promise<void> {
  await ensureCacheDirs();
  const tmp = `${file}.${crypto.randomUUID()}.tmp`;
  try {
    await fs.writeFile(tmp, data);
    await fs.rename(tmp, file);
  } catch (err) {
    await fs.unlink(tmp).catch(() => undefined);
    throw err;
  }
}

const CARDS_MAX_BYTES = 4 * 1024 ** 3;
const BUNDLES_MAX_BYTES = 1024 ** 3;
const PRUNE_EVERY = 100;
const writes = singleton("cache-writes", () => ({ n: 0 }));

/** Deletes the oldest files of a cache folder until it fits. */
export async function pruneDir(dir: string, maxBytes: number): Promise<void> {
  const names = await fs.readdir(dir).catch(() => [] as string[]);
  const files: Array<{ file: string; size: number; at: number }> = [];
  for (const n of names) {
    const st = await fs.stat(path.join(dir, n)).catch(() => null);
    if (st?.isFile()) files.push({ file: path.join(dir, n), size: st.size, at: st.mtimeMs });
  }
  let total = files.reduce((s, f) => s + f.size, 0);
  for (const f of files.sort((a, b) => a.at - b.at)) {
    if (total <= maxBytes) break;
    await fs.unlink(f.file).catch(() => undefined);
    total -= f.size;
  }
}

function countWrite() {
  writes.n += 1;
  if (writes.n % PRUNE_EVERY !== 0) return;
  void pruneDir(path.join(CACHE_ROOT, "cards"), CARDS_MAX_BYTES);
  void pruneDir(path.join(CACHE_ROOT, "bundles"), BUNDLES_MAX_BYTES);
}

/**
 * Public Hub data of a subject, read once per 15 minutes whoever asks: the same
 * organization opened by a thousand people (each in their own time zone) costs
 * one set of Hub requests. `maxAgeMs` lets a refresh ask for newer data.
 */
export async function readBundle(
  subjectType: SubjectType,
  handle: string,
  load: () => Promise<HubExtractionBundle>,
  maxAgeMs = SOFT_TTL_MS,
): Promise<HubExtractionBundle> {
  const key = getCacheKey(subjectType, handle);
  const file = path.join(CACHE_ROOT, "bundles", `${key}.json`);
  const running = inFlightBundles.get(key);
  if (running) return running;
  const job = (async () => {
    try {
      const hit = JSON.parse(await fs.readFile(file, "utf8")) as { v: string; at: number; bundle: HubExtractionBundle };
      if (hit.v === `${SCHEMA_VERSION}|${ANALYTICS_VERSION}` && Date.now() - hit.at < maxAgeMs) return hit.bundle;
    } catch {
      // No usable copy: read the Hub.
    }
    const bundle = await load();
    await writeAtomic(file, JSON.stringify({ v: `${SCHEMA_VERSION}|${ANALYTICS_VERSION}`, at: Date.now(), bundle })).catch(() => undefined);
    return bundle;
  })().finally(() => inFlightBundles.delete(key));
  inFlightBundles.set(key, job);
  return job;
}

export async function readCachedReport(
  subjectType: SubjectType,
  handle: string,
): Promise<WrappedReport | null> {
  const key = getCacheKey(subjectType, handle);
  const filePath = path.join(CACHE_ROOT, `${key}.json`);
  try {
    const raw = await fs.readFile(filePath, "utf8");
    const parsed = JSON.parse(raw) as WrappedReport;
    if (!parsed?.sourceFingerprint || !parsed?.narrative) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function isWithinSoftTtl(report: WrappedReport, now = Date.now()): boolean {
  if (report.buildTag !== BUILD_TAG) return false;
  const gen = Date.parse(report.generatedAt);
  if (Number.isNaN(gen)) return false;
  return now - gen < SOFT_TTL_MS;
}

export async function writeCachedReport(report: WrappedReport): Promise<void> {
  const key = getCacheKey(report.subjectType, report.profile.handle);
  await writeAtomic(path.join(CACHE_ROOT, `${key}.json`), JSON.stringify(report));
}

const CARD_FORMATS: ShareCardFormat[] = ["portrait", "story", "square"];

/** Card files are keyed by data fingerprint + template version so no format can go stale. */
function cardFilePath(
  subjectType: SubjectType,
  handle: string,
  format: ShareCardFormat,
  fingerprint: string,
): string {
  const key = getCacheKey(subjectType, handle);
  const tag = `${TEMPLATE_VERSION}-${fingerprint.slice(0, 16)}`.replace(/[^a-z0-9.-]/gi, "_");
  return path.join(CACHE_ROOT, "cards", `${key}-${format}-${tag}.png`);
}

export async function writeCachedShareCardPng(
  subjectType: SubjectType,
  handle: string,
  format: ShareCardFormat,
  fingerprint: string,
  png: Buffer,
): Promise<void> {
  await writeAtomic(cardFilePath(subjectType, handle, format, fingerprint), png);
  countWrite();
}

export async function readCachedShareCardPng(
  subjectType: SubjectType,
  handle: string,
  format: ShareCardFormat,
  fingerprint: string,
): Promise<Buffer | null> {
  const cardPath = cardFilePath(subjectType, handle, format, fingerprint);
  try {
    return await fs.readFile(cardPath);
  } catch {
    return null;
  }
}

/** Everything kept on this server about a subject: report, cards, Hub data and twin. */
export async function deleteLocalWrappedCache(
  subjectType: SubjectType,
  handle: string,
): Promise<void> {
  const key = getCacheKey(subjectType, handle);
  const cardDir = path.join(CACHE_ROOT, "cards");
  const cardFiles = await fs.readdir(cardDir).catch(() => [] as string[]);
  const files = [
    path.join(CACHE_ROOT, `${key}.json`),
    path.join(CACHE_ROOT, "bundles", `${key}.json`),
    path.join(CACHE_ROOT, "twin", `${key.slice(`${WRAPPED_YEAR}-`.length)}.json`),
    ...cardFiles.filter((f) => CARD_FORMATS.some((x) => f.startsWith(`${key}-${x}-`))).map((f) => path.join(cardDir, f)),
  ];
  await Promise.all(
    files.map((f) => fs.unlink(f).catch(() => undefined)),
  );
}

export async function deduplicateGeneration(
  dedupeKey: string,
  producer: () => Promise<WrappedReport>,
): Promise<WrappedReport> {
  const existing = inFlightRequests.get(dedupeKey);
  if (existing) {
    return existing;
  }
  const job = producer().finally(() => {
    inFlightRequests.delete(dedupeKey);
  });
  inFlightRequests.set(dedupeKey, job);
  return job;
}
