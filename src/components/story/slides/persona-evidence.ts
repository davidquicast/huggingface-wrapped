import { signalScore, type Signal } from "@/domain/huggy-catalog";
import type { AnalyticsSummary, RepoArtifact, WrappedProfile } from "@/domain/types";
import { formatLanguageLabel } from "@/domain/language-names";

/**
 * Why this account got its persona, in its own numbers. It asks the same
 * questions selectPersonaHuggy asks (which repos, tags or bio carried the
 * signal, or which count won) and only says what the report can prove.
 */

/** Theme behind each "what you worked on" persona, and how to name it. */
const THEME: Record<string, [Signal, string]> = {
  "safety-guardian": ["safety", "safety and alignment"],
  "agent-conductor": ["agents", "agents and tools"],
  "harness-pilot": ["harness", "coding agents and their harnesses"],
  "rl-coach": ["rl", "reinforcement learning"],
  "robotics-tinkerer": ["robotics", "robotics"],
  "world-builder": ["world3d", "3D and worlds"],
  "video-director": ["video", "video generation"],
  "diffusion-painter": ["painter", "image generation"],
  "multimodal-director": ["vision", "vision and multimodal work"],
  "doc-archivist": ["doc", "documents and OCR"],
  "speech-dj": ["speech", "speech and audio"],
  "code-wizard": ["code", "code"],
  "reasoning-thinker": ["reasoning", "reasoning and maths"],
  "rag-librarian": ["rag", "embeddings and search"],
  "edge-squeezer": ["edge", "small, quantized models"],
  "kernel-speedster": ["speed", "making models faster"],
  "fine-tuner": ["tuning", "fine-tuning"],
  "benchmark-judge": ["bench", "evaluation"],
  "bio-scientist": ["bio", "biology and health"],
};

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
const list = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

const NO_REPOS: AnalyticsSummary["highlights"] = { topModels: [], topDatasets: [], topSpaces: [], maintainedRepos: [], papers: [], recentLikesGiven: [] };
const noEcosystem = (a: AnalyticsSummary): AnalyticsSummary["ecosystem"] => ({ ...a.ecosystem, topTasks: [], topLibraries: [], distinctiveTags: [] });

export interface Evidence {
  /** One or two plain sentences. */
  text: string;
  /** Repos that carried the signal, best first (may be empty). */
  repos: RepoArtifact[];
}

function themeEvidence(profile: WrappedProfile, a: AnalyticsSummary, signal: Signal, theme: string): Evidence | null {
  const mute = { ...profile, bio: "" };
  const seen = new Set<string>();
  const pool = [...a.highlights.topModels, ...a.highlights.topDatasets, ...a.highlights.topSpaces, ...a.highlights.maintainedRepos].filter((r) => {
    const k = `${r.kind}:${r.id}`;
    return seen.has(k) ? false : seen.add(k);
  });
  // The catalogue's own test, one repo at a time.
  const repos = pool
    .filter((r) => signalScore(mute, { ...a, highlights: { ...NO_REPOS, topModels: [r] }, ecosystem: noEcosystem(a) }, signal) > 0)
    .sort((x, y) => y.likes - x.likes || y.downloads - x.downloads);
  const inBio = signalScore(profile, { ...a, highlights: NO_REPOS, ecosystem: noEcosystem(a) }, signal) > 0;
  const org = profile.subjectType === "organization";
  const whose = org ? "its" : "your";
  // Every repo of the year counts (signalRepos); older reports only know the standout ones.
  const all = a.created2026.total.value + a.maintained2026.total.value;
  const full = a.ecosystem.signalRepos?.[signal];
  // The same total as Creations: new repos plus older ones kept alive, without org work.
  const complete = full !== undefined && full >= repos.length && all >= full;
  const [n, of] = complete ? [full, all] : [repos.length, pool.length];
  const kept = a.maintained2026.total.value;
  const fresh = a.created2026.total.value;
  const what = !complete ? "standout 2026 repos" : kept === 0 ? "new repos" : fresh === 0 ? "older repos kept alive" : `repos (${fresh.toLocaleString("en-US")} new, ${kept.toLocaleString("en-US")} kept alive)`;
  if (n > 0 && repos.length) {
    const count = of === 1 ? `The one repo ${org ? "it" : "you"} worked on in 2026 points` : n === of ? `All ${of.toLocaleString("en-US")} of ${whose} ${what} point` : `${n.toLocaleString("en-US")} of ${whose} ${of.toLocaleString("en-US")} ${what} ${n === 1 ? "points" : "point"}`;
    return { text: `${count} to ${theme}${inBio ? `, and ${whose} bio says it too` : ""}.`, repos };
  }
  const tags = [...a.ecosystem.topTasks.map((t) => t.tag), ...a.ecosystem.distinctiveTags.map((t) => t.tag), ...a.ecosystem.topLibraries.map((t) => t.name)].filter(
    (t, i, all) => all.indexOf(t) === i && signalScore(mute, { ...a, highlights: NO_REPOS, ecosystem: { ...noEcosystem(a), distinctiveTags: [{ tag: t, count: 1 }] } }, signal) > 0,
  );
  if (inBio) return { text: `${org ? "Its" : "Your"} Hub bio points straight at ${theme}${tags.length ? `, and so do tags like ${list(tags.slice(0, 2))}` : ""}.`, repos: [] };
  if (tags.length) return { text: `${org ? "Its" : "Your"} 2026 tags kept coming back to ${theme}: ${list(tags.slice(0, 3))}.`, repos: [] };
  return null;
}

export function personaEvidence(profile: WrappedProfile, a: AnalyticsSummary, personaId: string): Evidence | null {
  const theme = THEME[personaId];
  if (theme) {
    const e = themeEvidence(profile, a, ...theme);
    if (e) return e;
  }
  const org = profile.subjectType === "organization";
  const m = a.created2026.models.value;
  const d = a.created2026.datasets.value;
  const s = a.created2026.spaces.value;
  const likes = a.engagement.likesGiven2026.value ?? 0;
  const so = a.social2026;
  const say = (text: string, repos: RepoArtifact[] = []): Evidence => ({ text, repos });
  const made = (x: number, one: string) => (x > 0 ? plural(x, one) : "");
  switch (personaId) {
    case "paper-scholar": {
      const n = a.papers2026.value;
      const top = a.highlights.papers.slice().sort((x, y) => y.upvotes - x.upvotes)[0];
      if (n <= 0) return null;
      return say(`${plural(n, "paper")} ${org ? "from the team" : "with your name"} reached the Hub in 2026${top ? `${n > 1 ? ", led by" : ":"} \u201C${top.title}\u201D` : ""}.`);
    }
    case "paper-scout":
      return so ? say(`You upvoted ${plural(so.upvotesGiven.paper, "paper")} in 2026, helping others find what is worth reading.`) : null;
    case "columnist": {
      const parts = [made(so?.articles.length ?? 0, "article"), made(so?.postsWritten ?? 0, "post")].filter(Boolean);
      return parts.length ? say(`You published ${list(parts)} on the Hub in 2026.`) : null;
    }
    case "team-player": {
      const orgs = (so?.orgContributions ?? []).slice().sort((x, y) => y.repos - x.repos);
      const n = orgs.reduce((t, o) => t + o.repos, 0);
      const own = a.created2026.total.value + a.maintained2026.total.value;
      return n > 0 ? say(`You worked on ${plural(n, "repo")} inside ${orgs.length === 1 ? orgs[0]!.org : `${orgs.length} organizations, mostly ${orgs[0]!.org}`}, against ${own} under your own name.`) : null;
    }
    case "polyglot": {
      const l = a.ecosystem.languages;
      return l.length ? say(`The repos you worked on in 2026 cover ${plural(a.ecosystem.languagesTotal ?? l.length, "language")}, led by ${list(l.slice(0, 3).map((x) => formatLanguageLabel(x.code)))}.`) : null;
    }
    case "viral-star":
      return say(`The repos you launched in 2026 already gathered ${plural(a.engagement.likesOn2026Repos.value, "like")}.`);
    case "open-weights-titan":
      return say(`Your active repos were downloaded ${plural(a.engagement.downloads30dOn2026Repos.value + a.engagement.downloads30dOnActiveLegacyRepos.value, "time")} in the last 30 days.`);
    case "collection-curator":
      return a.collections2026?.value ? say(`You updated ${plural(a.collections2026.value, "collection")} in 2026, as many as the repos you published or more.`) : null;
    case "fine-tuner": {
      const b = a.ecosystem.baseModels;
      return b.length ? say(`You built on ${plural(a.ecosystem.baseModelsTotal ?? b.length, "base model")} this year, starting with ${b[0]!.modelId}.`) : null;
    }
    case "space-showrunner":
    case "data-alchemist":
    case "weights-smith": {
      const parts = [
        { n: m, t: made(m, "new model") },
        { n: d, t: made(d, "new dataset") },
        { n: s, t: made(s, "new Space") },
      ]
        .filter((x) => x.n > 0)
        .sort((x, y) => y.n - x.n);
      if (!parts.length) return null;
      return say(`You published ${parts[0]!.t}${parts.length > 1 ? `, more than anything else (${list(parts.slice(1).map((x) => x.t))})` : " in 2026"}.`);
    }
    case "repo-mechanic":
      return say(`You kept ${plural(a.maintained2026.total.value, "older repo")} up to date in 2026 instead of starting new ones.`, a.highlights.maintainedRepos);
    case "newcomer": {
      const when = profile.createdAt ? new Date(profile.createdAt).toLocaleDateString("en-US", { month: "long", timeZone: "UTC" }) : null;
      return when ? say(`You joined the Hub in ${when} 2026. This is where it starts.`) : null;
    }
    case "heart-thrower":
      return say(`You liked ${plural(likes, "project")} in 2026 and cheered from the front row.`);
    case "team-builders": {
      const people = so?.contributorsTotal ?? so?.contributors.length ?? 0;
      const n = a.created2026.total.value;
      if (people >= 2) return say(`${people} people shipped here in 2026${n > 0 ? `, with ${plural(n, "new repo")} between them` : ""}.`);
      return n > 0 ? say(`${plural(n, "new repo")} shipped under one name in 2026.`) : null;
    }
    default: {
      const months = a.temporal.activeMonthsCount;
      return months > 0 ? say(`You were around in ${plural(months, "month")} of 2026 and followed your curiosity, not a single topic.`) : null;
    }
  }
}
