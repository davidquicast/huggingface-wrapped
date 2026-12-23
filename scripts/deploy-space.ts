/**
 * Deploy the committed tree of a git ref to a Hugging Face Docker Space.
 *
 * Only files tracked by git at that ref are uploaded (never the working tree),
 * files in the Space that are no longer tracked are deleted, and the Space card
 * comes from deploy/space/README.md.
 *
 *   SPACE_ID=<owner>/<space> pnpm deploy:space            # dry run
 *   SPACE_ID=<owner>/<space> pnpm deploy:space --confirm  # upload
 *
 * Options:
 *   --ref <git-ref>  ref to deploy (default: HEAD)
 *   --squash         squash the Space git history into one commit after the upload
 *
 * Token: HF_DEPLOY_TOKEN, else HF_TOKEN2, else HF_TOKEN (from the environment or .env).
 * Runtime secrets are managed in the Space settings, never by this script.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { commit } from "@huggingface/hub";

const ROOT = path.resolve(import.meta.dirname, "..");
const args = process.argv.slice(2);
const confirm = args.includes("--confirm");
const squash = args.includes("--squash");
const refIndex = args.indexOf("--ref");
const ref = refIndex >= 0 ? args[refIndex + 1] : "HEAD";

loadDotEnv();
const token = process.env.HF_DEPLOY_TOKEN || process.env.HF_TOKEN2 || process.env.HF_TOKEN;
const SPACE_ID = process.env.SPACE_ID;
const SPACE_CARD = "deploy/space/README.md";
const NOT_DEPLOYED = [/^deploy\//, /^tests\//, /^scripts\//, /^\.github\//];
const TOKEN_PATTERN = /hf_[A-Za-z0-9]{30,}/;

function loadDotEnv() {
  const file = path.join(ROOT, ".env");
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]!]) process.env[m[1]!] = m[2]!.replace(/^["']|["']$/g, "");
  }
}

function git(...argv: string[]): Buffer {
  return execFileSync("git", argv, { cwd: ROOT, maxBuffer: 256 * 1024 * 1024 });
}

async function hub(method: string, suffix: string) {
  const res = await fetch(`https://huggingface.co/api/spaces/${SPACE_ID}${suffix}`, {
    method,
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error(`${method} ${suffix || "/"} failed: HTTP ${res.status} ${await res.text()}`);
  return res.json() as Promise<Record<string, unknown>>;
}

async function main() {
  if (!SPACE_ID) throw new Error("Set SPACE_ID=<owner>/<space>.");
  if (!token) throw new Error("No Hugging Face token (HF_DEPLOY_TOKEN, HF_TOKEN2 or HF_TOKEN).");

  const sha = git("rev-parse", "--verify", `${ref}^{commit}`).toString().trim();
  const dirty = git("status", "--porcelain", "--untracked-files=no").toString().trim();
  const files = git("ls-tree", "-r", "--name-only", sha)
    .toString()
    .split("\n")
    .filter(Boolean)
    .filter((f) => !NOT_DEPLOYED.some((re) => re.test(f)));

  const blobs = new Map<string, Buffer>();
  for (const f of files) {
    const buf = git("show", `${sha}:${f}`);
    if (!buf.includes(0) && TOKEN_PATTERN.test(buf.toString("utf8"))) {
      throw new Error(`Possible token in ${f}, aborting.`);
    }
    blobs.set(f, buf);
  }
  blobs.set("README.md", git("show", `${sha}:${SPACE_CARD}`));

  const info = await hub("GET", "");
  const existing = ((info.siblings as Array<{ rfilename: string }>) ?? []).map((s) => s.rfilename);
  const stale = existing.filter((f) => !blobs.has(f) && f !== ".gitattributes");
  const bytes = [...blobs.values()].reduce((n, b) => n + b.length, 0);

  console.log(`Space    ${SPACE_ID} (${info.private ? "private" : "PUBLIC"})`);
  console.log(`Ref      ${ref} = ${sha.slice(0, 10)}${dirty ? " (working tree has uncommitted changes, they are NOT deployed)" : ""}`);
  console.log(`Upload   ${blobs.size} files, ${(bytes / 1e6).toFixed(1)} MB`);
  console.log(`Delete   ${stale.length} files no longer tracked${stale.length ? `: ${stale.slice(0, 8).join(", ")}${stale.length > 8 ? ", ..." : ""}` : ""}`);
  if (!confirm) {
    console.log("Dry run, nothing uploaded. Re-run with --confirm.");
    return;
  }

  await commit({
    repo: { type: "space", name: SPACE_ID },
    accessToken: token,
    title: `Deploy ${sha.slice(0, 10)}`,
    operations: [
      ...[...blobs].map(([p, buf]) => ({ operation: "addOrUpdate" as const, path: p, content: new Blob([new Uint8Array(buf)]) })),
      ...stale.map((p) => ({ operation: "delete" as const, path: p })),
    ],
  });
  console.log("Uploaded.");

  if (squash) {
    await hub("POST", "/super-squash/main");
    console.log("Space history squashed into a single commit.");
  }
  console.log(`Building: https://huggingface.co/spaces/${SPACE_ID}`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
