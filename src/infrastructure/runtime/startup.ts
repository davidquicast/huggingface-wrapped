import { verifyInferenceBilling } from "@/infrastructure/ai/personalizer";
import { drainWallStores } from "@/infrastructure/dataset/wall-store";
import { observeHubQuota } from "@/infrastructure/hf-hub/quota";
import { singleton } from "./singleton";

/** Configuration problems of a production server. Names only, never values. */
export function configProblems(env: Record<string, string | undefined>): { fatal: string[]; warnings: string[] } {
  const has = (k: string) => Boolean(env[k]?.trim());
  const fatal: string[] = [];
  const warnings: string[] = [];
  if (![env.SESSION_SECRET, env.OAUTH_CLIENT_SECRET].some((s) => (s?.trim().length ?? 0) >= 32)) {
    fatal.push("SESSION_SECRET (or OAUTH_CLIENT_SECRET) of at least 32 characters is required to seal sessions.");
  }
  if (!has("OAUTH_CLIENT_ID") || !has("OAUTH_CLIENT_SECRET")) warnings.push("OAuth is not configured: nobody can sign in (set hf_oauth: true in the Space README).");
  if (!has("WRAPPED_DATASET_ID") || !has("HF_TOKEN")) warnings.push("WRAPPED_DATASET_ID or HF_TOKEN is missing: the community wall is off.");
  if (!has("HF_TOKEN2") || !has("HF_INFERENCE_BILL_TO")) warnings.push("HF_TOKEN2 or HF_INFERENCE_BILL_TO is missing: stories use the built-in copy, no AI.");
  if (!has("HF_PUBLIC_READ_TOKEN")) warnings.push("HF_PUBLIC_READ_TOKEN is missing: every visitor shares the anonymous Hub quota (500 requests per 5 minutes).");
  if (env.WRAPPED_PREVIEW === "true") warnings.push("WRAPPED_PREVIEW is on: turn it off on a public deployment.");
  return { fatal, warnings };
}

/** Asks the Hub if the two tokens can do their job, so a wrong one shows in the logs before a visitor meets it. */
export async function tokenProblems(env: Record<string, string | undefined>): Promise<string[]> {
  const out: string[] = [];
  if (env.HF_TOKEN2?.trim()) {
    const ai = await verifyInferenceBilling(env.HF_TOKEN2);
    if (!ai.ok) out.push(`Stories use the built-in copy, no AI: ${ai.reason}.`);
  }
  const id = env.WRAPPED_DATASET_ID?.trim();
  if (id && env.HF_TOKEN?.trim()) {
    const res = await fetch(`https://huggingface.co/api/datasets/${id}/tree/main`, {
      headers: { Authorization: `Bearer ${env.HF_TOKEN.trim()}` },
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    }).catch(() => null);
    if (!res?.ok) out.push(`HF_TOKEN cannot read the dataset (${res ? `HTTP ${res.status}` : "no answer"}): the community wall is off.`);
  }
  return out;
}

/** Hugging Face stops a container with SIGTERM: commit the queued cards first. */
const SHUTDOWN_MS = 25_000;

export function startServer(): void {
  const once = singleton("started", () => ({ done: false }));
  if (once.done) return;
  once.done = true;

  observeHubQuota();
  // `next build` has no runtime secrets: only a real server is checked.
  if (process.env.NODE_ENV !== "production" || process.env.NEXT_PHASE === "phase-production-build") return;

  const { fatal, warnings } = configProblems(process.env);
  for (const w of warnings) console.warn(`[config] ${w}`);
  if (fatal.length) {
    for (const f of fatal) console.error(`[config] ${f}`);
    process.exit(1);
  }

  void tokenProblems(process.env).then((p) => (p.length ? p.forEach((w) => console.warn(`[config] ${w}`)) : console.log("[config] Tokens checked: AI and dataset ready.")));

  // The Dockerfile sets NEXT_MANUAL_SIG_HANDLE, so Next.js leaves these signals to us.
  if (process.env.NEXT_MANUAL_SIG_HANDLE !== "true") return;
  let stopping = false;
  for (const signal of ["SIGTERM", "SIGINT"] as const) {
    process.on(signal, () => {
      if (stopping) return;
      stopping = true;
      const giveUp = new Promise<boolean>((r) => setTimeout(() => r(false), SHUTDOWN_MS));
      void Promise.race([drainWallStores().catch(() => false), giveUp]).then((saved) => {
        console.log(saved ? "[wall] Queue saved, bye." : "[wall] Stopped with cards still queued: they are published again when their owners come back.");
        process.exit(0);
      });
    });
  }
}
