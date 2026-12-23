#!/usr/bin/env tsx
/**
 * Refresh the wall: regenerate cards whose record is missing or, with --stale,
 * was made by an earlier version of the app. Each one goes through the NORMAL
 * pipeline (`executeGenerateWrapped`), which writes card +
 * metadata + record + index + history in one commit.
 *
 *   pnpm exec tsx scripts/backfill-records.ts                    # dry run: lists targets, writes nothing
 *   pnpm exec tsx scripts/backfill-records.ts --confirm          # really regenerates + commits
 *
 * Options:
 *   --limit N        max subjects this run (default 20)
 *   --delay S        seconds between subjects (default 30 → ≤ 120 commits/hour)
 *   --stale          also include v2 records whose data or card version is not the current one
 *   --only user|organization
 *   --with-ai        use the AI narrative (billed to the inference org). Default: deterministic narrative, no inference spend.
 *
 * Env (from .env, read-only): HF_TOKEN (dataset read/write), WRAPPED_DATASET_ID.
 * Time zone is unknown for these people → hours are bucketed in UTC.
 * Safe to re-run: already-backfilled subjects are skipped (they have a v2 record).
 */
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
for (const line of fs.existsSync(path.join(ROOT, ".env")) ? fs.readFileSync(path.join(ROOT, ".env"), "utf8").split(/\r?\n/) : []) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
  if (m && !process.env[m[1]!]) process.env[m[1]!] = m[2]!.replace(/^["']|["']$/g, "");
}

const argv = process.argv.slice(2);
const confirm = argv.includes("--confirm");
const flag = (name: string) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
};
const limit = Math.max(1, Number(flag("--limit") ?? 20) || 20);
const delaySec = Math.max(5, Number(flag("--delay") ?? 30) || 30);
const includeStale = argv.includes("--stale");
const only = flag("--only");
const withAi = argv.includes("--with-ai");

async function main() {
  // Imported after .env is loaded (modules read env lazily, but be safe).
  const { ANALYTICS_VERSION, TEMPLATE_VERSION } = await import("@/domain/types");
  const { isRecordV2 } = await import("@/domain/record");
  const { loadGalleryRecordsResult } = await import("@/infrastructure/dataset/record-store");

  const datasetId = process.env.WRAPPED_DATASET_ID?.trim();
  const token = process.env.HF_TOKEN?.trim();
  if (!datasetId || !token) throw new Error("WRAPPED_DATASET_ID and HF_TOKEN are required (in .env).");
  if (confirm && process.env.WRAPPED_DATASET_WRITE === "false") throw new Error("WRAPPED_DATASET_WRITE=false, refusing to run with --confirm.");

  const load = await loadGalleryRecordsResult({ datasetId, token });
  if (!load.ok) throw new Error("Could not read the dataset (nothing done).");

  const targets = load.records
    .filter((r) => !only || r.subject_type === only)
    .filter((r) => !isRecordV2(r) || (includeStale && (r.versions.analytics !== ANALYTICS_VERSION || r.versions.template !== TEMPLATE_VERSION)))
    .map((r) => ({ handle: r.handle, subjectType: r.subject_type, why: isRecordV2(r) ? `stale: data ${r.versions.analytics}, card ${r.versions.template}` : "v1 only" }));

  const batch = targets.slice(0, limit);
  const prefix = confirm ? "" : "[dry-run] ";
  console.log(`${prefix}Dataset ${datasetId}: ${load.records.length} wall subjects, ${targets.length} need a v2 record; this run: ${batch.length}.`);
  console.log(`${prefix}Plan: 1 regeneration + 1 commit per subject, ${delaySec}s apart (≈ ${Math.ceil((batch.length * delaySec) / 60)} min), AI narrative ${withAi ? "ON (billed)" : "OFF"}.`);
  for (const t of batch) console.log(`${prefix}  - ${t.subjectType} ${t.handle} (${t.why})`);
  if (!confirm) {
    console.log("\nNothing generated or uploaded. Re-run with --confirm to backfill.");
    return;
  }

  if (!withAi) process.env.HF_TOKEN2 = ""; // personalizer falls back to the deterministic narrative
  const { executeGenerateWrapped } = await import("@/application/generate-wrapped");
  const { drainWallStores } = await import("@/infrastructure/dataset/wall-store");

  let ok = 0;
  let failed = 0;
  for (const [i, t] of batch.entries()) {
    const started = Date.now();
    try {
      const now = Date.now();
      const report = await executeGenerateWrapped({
        session: {
          username: t.subjectType === "user" ? t.handle : "backfill-bot",
          displayName: "backfill",
          authMethod: "hf_token",
          issuedAt: now,
          expiresAt: now + 3_600_000,
        },
        mode: t.subjectType === "organization" ? "organization" : "individual",
        organizationHandle: t.subjectType === "organization" ? t.handle : undefined,
        syncGallery: true,
        forceRefresh: true,
        timeZone: "UTC",
      });
      // `gallerySynced` means queued; this script counts what is really committed.
      const committed = report.gallerySynced && (await drainWallStores());
      if (committed) ok += 1;
      else failed += 1;
      console.log(`${i + 1}/${batch.length} ${t.subjectType} ${t.handle}: ${committed ? "synced" : "NOT synced"} (${Math.round((Date.now() - started) / 1000)}s)`);
    } catch (err) {
      failed += 1;
      console.log(`${i + 1}/${batch.length} ${t.subjectType} ${t.handle}: ERROR ${(err as Error).message}`);
    }
    if (i < batch.length - 1) await new Promise((r) => setTimeout(r, delaySec * 1000));
  }
  if (!(await drainWallStores())) console.log("Some cards could not be committed. Run the script again.");
  console.log(`\nDone: ${ok} synced, ${failed} failed, ${targets.length - batch.length} left for later runs.`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
