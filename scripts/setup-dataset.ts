#!/usr/bin/env tsx
/**
 * Create the app's own dataset, where the share cards of the wall are kept.
 *
 * The app never creates the repo itself: it only writes files into an existing
 * dataset (the first generation creates users/, organizations/, records/ and
 * history/ on its own). This script creates the empty repo (not public) and uploads
 * its README (schema doc from src/domain/dataset-card.ts). Nothing else.
 *
 *   pnpm exec tsx scripts/setup-dataset.ts                 # dry run, changes nothing
 *   pnpm exec tsx scripts/setup-dataset.ts --confirm       # create + upload README
 *
 *   pnpm exec tsx scripts/setup-dataset.ts --squash --confirm   # also squash the git history into one commit
 *
 * --squash erases removed and replaced cards from the history for good (it
 * cannot be undone) and keeps the repo fast after thousands of commits.
 *
 * Env (from the environment or .env, read-only): WRAPPED_DATASET_ID (<owner>/<name>),
 * HF_TOKEN (write access to the owner). Then set the same WRAPPED_DATASET_ID and
 * HF_TOKEN as secrets of the Space.
 *
 * Safety: refuses to touch a dataset that exists and is public; never deletes
 * files; an existing private dataset only gets its README refreshed.
 */
import fs from "node:fs";
import path from "node:path";
import { createRepo, uploadFile } from "@huggingface/hub";
import { DATASET_CARD_V2 } from "@/domain/dataset-card";

const ROOT = path.resolve(import.meta.dirname, "..");
for (const line of fs.existsSync(path.join(ROOT, ".env")) ? fs.readFileSync(path.join(ROOT, ".env"), "utf8").split(/\r?\n/) : []) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
  if (m && !process.env[m[1]!]) process.env[m[1]!] = m[2]!.replace(/^["']|["']$/g, "");
}

const confirm = process.argv.includes("--confirm");
const squash = process.argv.includes("--squash");
const datasetId = process.env.WRAPPED_DATASET_ID?.trim();
const token = process.env.HF_TOKEN?.trim();

async function main() {
  if (!datasetId || !/^[\w.-]+\/[\w.-]+$/.test(datasetId)) throw new Error("Set WRAPPED_DATASET_ID=<owner>/<name>.");
  if (!token) throw new Error("HF_TOKEN is required.");

  const res = await fetch(`https://huggingface.co/api/datasets/${datasetId}`, { headers: { Authorization: `Bearer ${token}` } });
  const exists = res.ok;
  if (!exists && res.status !== 404 && res.status !== 401) throw new Error(`Could not check ${datasetId}: HTTP ${res.status}`);
  const info = exists ? ((await res.json()) as { private?: boolean }) : null;
  if (info && info.private === false) throw new Error(`${datasetId} exists and is PUBLIC. Refusing: the app database must be private.`);

  console.log(`Dataset  ${datasetId}`);
  console.log(exists ? "State    exists (private): only the README will be refreshed" : "State    missing: will be created PRIVATE");
  if (squash) console.log("Squash   the whole git history into one commit (not reversible)");
  if (!confirm) {
    console.log("Dry run, nothing changed. Re-run with --confirm.");
    return;
  }

  if (!exists) {
    await createRepo({ repo: { type: "dataset", name: datasetId }, accessToken: token, private: true });
    console.log("Created (private).");
  }
  await uploadFile({
    repo: { type: "dataset", name: datasetId },
    accessToken: token,
    file: { path: "README.md", content: new Blob([DATASET_CARD_V2]) },
    commitTitle: "Dataset card",
  });
  if (squash) {
    const sq = await fetch(`https://huggingface.co/api/datasets/${datasetId}/super-squash/main`, { method: "POST", headers: { Authorization: `Bearer ${token}` } });
    if (!sq.ok) throw new Error(`Squash failed: HTTP ${sq.status}`);
    console.log("History squashed.");
  }
  console.log("README uploaded. The app fills in the rest on the first generation.");
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
