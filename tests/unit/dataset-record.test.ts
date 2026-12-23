import { describe, expect, it } from "vitest";
import { computeAnalyticsSummary } from "@/domain/analytics";
import {
  appendHistory,
  buildGalleryRecordV2,
  buildHistoryEntry,
  dedupeLatestRecords,
  isRecordV2,
  needsGalleryResync,
  parseHistoryJsonl,
  parseGalleryRecord,
  parseGalleryRecordsJsonl,
  recordPaths,
  safeFileHandle,
  serializeRecordsJsonl,
  type GalleryRecordV2,
} from "@/domain/record";
import { aggregateGalleryRecords } from "@/domain/record-stats";
import {
  computeTasteVector,
  cosineSimilarity,
  hashAuthor,
  safeTasteToken,
  tasteSignature,
} from "@/domain/taste";
import type {
  AnalyticsSummary,
  LikeEvent,
  RepoArtifact,
  SourceEndpointHealth,
  WrappedProfile,
  WrappedReport,
} from "@/domain/types";
import { sanitizeRepoFileHandle } from "@/infrastructure/dataset/gallery-client";

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const OK: SourceEndpointHealth[] = (["overview", "models", "datasets", "spaces", "likesGiven", "papers"] as const).map(
  (source) => ({ source, status: "ok", itemsFetched: 1, pagesFetched: 1, truncated: false }),
);

const profile = (handle = "alice", over: Partial<WrappedProfile> = {}): WrappedProfile => ({
  handle,
  displayName: handle,
  subjectType: "user",
  followers: 12,
  following: 3,
  orgMembersCount: null,
  createdAt: "2022-03-04T00:00:00Z",
  lifetimeCounts: { models: 4, datasets: 1, spaces: 1, papers: 0 },
  ...over,
});

const repo = (over: Partial<RepoArtifact>): RepoArtifact => ({
  id: "alice/x",
  name: "x",
  author: "alice",
  kind: "model",
  likes: 0,
  downloads: 0,
  tags: [],
  baseModels: [],
  languages: [],
  private: false,
  activityType: "created_2026",
  createdAt: "2026-05-01T22:00:00Z",
  ...over,
});

const like = (repoId: string, at = "2026-06-01T23:00:00Z"): LikeEvent => ({
  createdAt: at,
  repoId,
  repoType: "model",
  repoAuthor: repoId.split("/")[0]!,
});

function analyticsFor(p: WrappedProfile, models: RepoArtifact[], likes: LikeEvent[] = []): AnalyticsSummary {
  return computeAnalyticsSummary({
    profile: p,
    createdModels: models,
    createdDatasets: [],
    createdSpaces: [],
    maintainedRepos: [],
    likesGiven: likes,
    papers: [],
    sourceHealth: OK,
    timeZone: "UTC",
  });
}

function reportFor(p: WrappedProfile, models: RepoArtifact[], likes: LikeEvent[] = []): WrappedReport {
  const analytics = analyticsFor(p, models, likes);
  return {
    id: "11111111-2222-4333-8444-555555555555",
    year: 2026,
    subjectType: p.subjectType,
    profile: p,
    analytics,
    narrative: {
      archetypeTitle: "The Voice",
      archetypeSubtitle: "",
      archetypeEmblem: "beacon",
      openingHook: "",
      craftObservation: "",
      hiddenDiscovery: "",
      playfulNote: "",
      closingMotto: "",
      shareCaption: "",
      source: "deterministic_fallback",
    },
    chapters: [],
    sourceHealth: OK,
    sourceFingerprint: "fp",
    timeZone: "Europe/Madrid",
    generatedAt: "2026-12-01T10:00:00.000Z",
    cached: false,
    gallerySynced: false,
  };
}

const ttsModels = (author: string) => [
  repo({ id: `${author}/tts-a`, name: "tts-a", author, pipelineTag: "text-to-speech", libraryName: "transformers", likes: 40, languages: ["en", "es"], tags: ["tts", "speech"] }),
  repo({ id: `${author}/tts-b`, name: "tts-b", author, pipelineTag: "text-to-speech", libraryName: "transformers", languages: ["en"], tags: ["tts"] }),
  repo({ id: `${author}/ts-c`, name: "ts-c", author, pipelineTag: "time-series-forecasting", libraryName: "chronos", tags: ["timeseries"] }),
];

/** Synthetic v2 record with a hand-made taste vector. */
function rec(
  handle: string,
  dims: Record<string, number>,
  opts: Partial<Omit<GalleryRecordV2, "persona">> & { peak?: number; join?: number; persona?: string } = {},
): GalleryRecordV2 {
  const { peak, join, persona, ...over } = opts;
  const base = buildGalleryRecordV2(reportFor(profile(handle), []), { now: new Date("2026-12-01T00:00:00Z") });
  const keys = Object.keys(dims).sort();
  const norm = Math.sqrt(keys.reduce((s, k) => s + dims[k]! ** 2, 0)) || 1;
  const sig = tasteSignature(Object.fromEntries(keys.map((k) => [k, dims[k]! / norm])));
  return {
    ...base,
    persona: { ...base.persona, huggy_id: persona ?? "weights-smith", huggy_name: "The Smith" },
    profile: { ...base.profile, join_year: join ?? 2022 },
    stats: { ...base.stats, peak_hour: peak ?? 22, chronotype: "nocturnal_alchemist" },
    taste: { version: "taste@2", core: sig.core, distinct: sig.distinct, dims: keys.map((k) => ({ k, w: dims[k]! / norm })) },
    ...over,
  } as GalleryRecordV2;
}

const TTS = { "task:text-to-speech": 0.8, "lib:chronos": 0.4, "hour:h20": 0.4 };
const IMG = { "task:text-to-image": 0.9, "lib:diffusers": 0.4, "hour:h08": 0.2 };

// ---------------------------------------------------------------------------
// Taste vector
// ---------------------------------------------------------------------------

describe("taste vector", () => {
  it("is deterministic, L2-normalised and namespaced", () => {
    const a = analyticsFor(profile(), ttsModels("alice"), [like("bob/m1"), like("bob/m2"), like("carol/m3")]);
    const t1 = computeTasteVector(a);
    const t2 = computeTasteVector(a);
    expect(t1).toEqual(t2);
    const norm = Math.sqrt(Object.values(t1.dims).reduce((s, v) => s + v * v, 0));
    expect(norm).toBeCloseTo(1, 3);
    expect(t1.dims["task:text-to-speech"]).toBeGreaterThan(t1.dims["task:time-series-forecasting"]!);
    expect(Object.keys(t1.dims).every((k) => /^[a-z]+:/.test(k))).toBe(true);
    expect(t1.core).toBe("task:text-to-speech");
    expect(t1.distinct).not.toBeNull();
    expect(t1.distinct).not.toBe(t1.core);
  });

  it("taste@2 has no liked-author dims (likes are matched on real repos by the twin)", () => {
    const a = analyticsFor(profile(), ttsModels("alice"), [like("bob/m1"), like("bob/m2")]);
    const t = computeTasteVector(a);
    expect(t.version).toBe("taste@2");
    expect(Object.keys(t.dims).some((k) => k.startsWith("auth:"))).toBe(false);
    expect(t.dims[`auth:${hashAuthor("bob")}`]).toBeUndefined();
  });

  it("is scale-invariant (same mix, different volume → cosine 1)", () => {
    const small = computeTasteVector(analyticsFor(profile("a"), ttsModels("a").slice(0, 1)));
    const big = computeTasteVector(
      analyticsFor(profile("b"), [...ttsModels("b").slice(0, 1), repo({ id: "b/tts-z", name: "tts-z", author: "b", pipelineTag: "text-to-speech", libraryName: "transformers", languages: ["en", "es"], tags: ["tts", "speech"] })]),
    );
    expect(cosineSimilarity(small.dims, big.dims)).toBeGreaterThan(0.99);
  });

  it("returns an empty vector for an empty year and drops unsafe tokens", () => {
    const t = computeTasteVector(analyticsFor(profile(), []));
    expect(t.core).toBeNull();
    expect(safeTasteToken("base_model:meta/llama")).toBeNull();
    expect(safeTasteToken("2401.12345")).toBeNull();
    expect(safeTasteToken("someone/repo")).toBeNull();
    expect(safeTasteToken("Text-To-Speech")).toBe("text-to-speech");
  });

  it("signature prefers the rarest non-common key when population frequencies are given", () => {
    const dims = { "task:text-generation": 0.7, "tag:tts": 0.5, "tag:speech": 0.4 };
    expect(tasteSignature(dims).distinct).toBe("tag:tts");
    expect(tasteSignature(dims, new Map([["tag:tts", 50], ["tag:speech", 2]])).distinct).toBe("tag:speech");
    expect(tasteSignature(dims).core).toBe("task:text-generation");
  });
});

// ---------------------------------------------------------------------------
// Record v2
// ---------------------------------------------------------------------------

describe("gallery record v2", () => {
  const report = reportFor(profile("Alice"), ttsModels("Alice"), [like("bob/m1"), like("Alice/own"), like("carol/m3")]);
  const r = buildGalleryRecordV2(report, { now: new Date("2026-12-02T00:00:00Z") });

  it("has versions, run id, persona, badges, stats and taste", () => {
    expect(r.record_version).toBe(2);
    expect(r.run_id).toBe(report.id);
    expect(r.versions.analytics).toMatch(/^2026\./);
    expect(r.versions.taste).toBe("taste@2");
    expect(r.card).toEqual({ split: "users", file_name: "images/alice.png" });
    expect(r.stats.created.models).toBe(3);
    expect(r.stats.likes_given).toBe(3);
    expect(r.stats.hour_histogram).toHaveLength(24);
    expect(r.stats.month_histogram).toHaveLength(12);
    expect(r.profile.join_year).toBe(2022);
    expect(r.top.tasks[0]?.name).toBe("text-to-speech");
    expect(r.top_repo?.repo_id).toBe("Alice/tts-a");
    expect(r.taste.dims.length).toBeGreaterThan(0);
    expect(typeof r.persona.huggy_id).toBe("string");
    expect(r.badges).toEqual([...r.badges].sort());
  });

  it("contains no time-zone name, token or e-mail, and a twin only once it is found", () => {
    const json = JSON.stringify(r);
    expect(json).not.toContain("Europe/Madrid");
    expect(json).not.toMatch(/hf_[A-Za-z0-9]{10,}/);
    expect(json).not.toMatch(/@[a-z0-9-]+\.[a-z]{2,}/i);
    expect(r.twin).toBeNull();
  });

  it("stores the same top repo as the story: likes before downloads", () => {
    const x = buildGalleryRecordV2(reportFor(profile("p"), [repo({ id: "p/loved", author: "p", likes: 20, downloads: 0 }), repo({ id: "p/pulled", author: "p", likes: 4, downloads: 90_000 })]));
    expect(x.top_repo?.repo_id).toBe("p/loved");
  });

  it("excludes private repos from top_repo", () => {
    const priv = buildGalleryRecordV2(reportFor(profile("p"), [repo({ id: "p/secret", author: "p", likes: 999, private: true })]));
    expect(priv.top_repo).toBeNull();
  });

  it("round-trips through JSON / JSONL", () => {
    const back = parseGalleryRecord(JSON.stringify(r));
    expect(back).toEqual(r);
    const rows = parseGalleryRecordsJsonl(serializeRecordsJsonl([r, r]) + "not json\n");
    expect(rows).toHaveLength(2);
  });

  it("reads legacy metadata.jsonl rows", () => {
    const legacy = parseGalleryRecord({ file_name: "images/bob.png", username: "bob" }, { subjectType: "organization" });
    expect(legacy).toEqual({
      record_version: 1,
      handle: "bob",
      subject_type: "organization",
      card: { split: "organizations", file_name: "images/bob.png" },
    });
    expect(isRecordV2(legacy)).toBe(false);
    expect(parseGalleryRecord({ nope: true })).toBeNull();
    expect(parseGalleryRecord("garbage")).toBeNull();
  });

  it("fills defaults for partial / future v2 rows", () => {
    const p = parseGalleryRecord({ record_version: 3, handle: "z", extra: 1, stats: { created: { models: 2 } } });
    expect(isRecordV2(p)).toBe(true);
    if (!isRecordV2(p)) return;
    expect(p.stats.created).toEqual({ models: 2, datasets: 0, spaces: 0, total: 2 });
    expect(p.taste.dims).toEqual([]);
    expect(p.social).toBeNull();
    expect(p.orgs).toEqual([]);
    expect(p.top.liked_authors).toEqual([]);
  });

  it("keeps paths in sync with the gallery client and prefers v2 over legacy", () => {
    expect(safeFileHandle("Some User!")).toBe(sanitizeRepoFileHandle("Some User!"));
    expect(recordPaths("user", "Bob").recordJson).toBe("records/users/bob.json");
    expect(recordPaths("organization", "Org").recordIndex).toBe("records/organizations.jsonl");
    const legacy = parseGalleryRecord({ file_name: "images/alice.png", username: "alice" })!;
    const out = dedupeLatestRecords([legacy, r]);
    expect(out).toHaveLength(1);
    expect(isRecordV2(out[0])).toBe(true);
  });

  it("records social2026 counts, plain org names and activity taste dims", () => {
    const rep = reportFor(profile("s"), ttsModels("s"));
    rep.analytics = {
      ...rep.analytics,
      social2026: {
        postsWritten: 4,
        totalPostsAllTime: 10,
        reactionsGiven: 7,
        articles: [{ slug: "a", title: "A", publishedAt: "2026-02-01", upvotes: 3, link: "x" }],
        upvotesGiven: { paper: 2, article: 1, collection: 0 },
        collectionsTouched: 2,
        communityScore: 42,
        orgContributions: [{ org: "AcmeLabs", repos: 3, created: 1 }],
        contributors: [],
      },
    };
    const sr = buildGalleryRecordV2(rep);
    expect(sr.social).toMatchObject({ posts_written: 4, articles: 1, reactions_given: 7, orgs_contributed: 1, community_score: 42 });
    expect(sr.orgs).toEqual(["acmelabs"]);
    expect(sr.taste.dims.some((d) => d.k === "act:posts")).toBe(true);
  });

  it("stores public org memberships and liked authors plainly (private dataset), lower-cased", () => {
    const rep = reportFor(profile("o", { orgs: ["BigOrg", "bad/name"] }), ttsModels("o"), [like("Bob/m1"), like("Bob/m2"), like("carol/m3")]);
    const r2 = buildGalleryRecordV2(rep);
    expect(r2.orgs).toEqual(["bigorg"]);
    expect(r2.top.liked_authors[0]).toEqual({ name: "bob", count: 2 });
    expect(parseGalleryRecord(JSON.stringify(r2))).toEqual(r2);
  });
});

// ---------------------------------------------------------------------------
// Aggregation
// ---------------------------------------------------------------------------

describe("aggregateGalleryRecords", () => {
  it("computes totals, sums, distributions and k-suppressed top lists", () => {
    const rows = [
      ...["a", "b", "c", "d"].map((h) => rec(h, TTS, { persona: "voice-artist" })),
      rec("e", IMG, { persona: "diffusion-painter" }),
      parseGalleryRecord({ file_name: "images/old.png", username: "old" })!,
    ];
    const s = aggregateGalleryRecords(rows, { k: 3 });
    expect(s.totals).toMatchObject({ records: 6, v2: 5, legacy: 1, users: 6 });
    expect(s.distributions.peak_hour[22]).toBe(5);
    expect(s.top.personas[0]).toMatchObject({ name: "voice-artist", records: 4 });
    expect(s.top.personas.find((p) => p.name === "diffusion-painter")).toBeUndefined();
    expect(s.top.personas.find((p) => p.name === "other")?.records).toBe(1);
    expect(s.distributions.created_total.reduce((x, b) => x + b.records, 0)).toBe(5);
    expect(s.suppressed_categories).toBeGreaterThan(0);
  });

  it("handles an empty dataset", () => {
    const s = aggregateGalleryRecords([]);
    expect(s.totals.records).toBe(0);
    expect(s.medians.created_total).toBeNull();
  });
});


// ---------------------------------------------------------------------------
// History + re-sync rule
// ---------------------------------------------------------------------------

describe("generation history", () => {
  const r = buildGalleryRecordV2(reportFor(profile("hist"), ttsModels("hist")), { now: new Date("2026-12-02T00:00:00Z") });

  it("builds a compact entry with run id, versions, persona and headline stats", () => {
    const e = buildHistoryEntry(r);
    expect(e).toMatchObject({ history_version: 1, run_id: r.run_id, generated_at: r.generated_at });
    expect(e.versions.taste).toBe("taste@2");
    expect(e.headline.created.models).toBe(3);
    expect(e.taste.core).toBe(r.taste.core);
    expect(JSON.stringify(e).length).toBeLessThan(1000);
  });

  it("appends newest last, is idempotent per run_id and capped", () => {
    const first = appendHistory(null, buildHistoryEntry(r))!;
    expect(parseHistoryJsonl(first)).toHaveLength(1);
    expect(appendHistory(first, buildHistoryEntry(r))).toBeNull();
    const second = appendHistory(first + "garbage\n", buildHistoryEntry({ ...r, run_id: "run-2" }))!;
    expect(parseHistoryJsonl(second).map((x) => x.run_id)).toEqual([r.run_id, "run-2"]);
    let text: string | null = null;
    for (let i = 0; i < 5; i++) text = appendHistory(text, buildHistoryEntry({ ...r, run_id: `r${i}` }), 3) ?? text;
    expect(parseHistoryJsonl(text).map((x) => x.run_id)).toEqual(["r2", "r3", "r4"]);
  });

  it("has its own path next to the record", () => {
    expect(recordPaths("user", "Bob").history).toBe("history/users/bob.jsonl");
    expect(recordPaths("organization", "Org X").history).toBe("history/organizations/org_x.jsonl");
  });
});

describe("needsGalleryResync (cached path)", () => {
  const cache = { id: "run-A", generatedAt: "2026-12-05T00:00:00.000Z", gallerySynced: true };
  const v2 = (run_id: string, generated_at = "2026-12-04T00:00:00.000Z") => ({ ...rec("me", TTS), run_id, generated_at });
  const legacy = parseGalleryRecord({ file_name: "images/me.png", username: "me" });

  it("re-syncs when never synced, not on the wall, v1 only, or another run", () => {
    expect(needsGalleryResync({ ...cache, gallerySynced: false }, { ok: false })).toBe(true);
    expect(needsGalleryResync(cache, { ok: true, record: null })).toBe(true);
    expect(needsGalleryResync(cache, { ok: true, record: legacy })).toBe(true);
    expect(needsGalleryResync(cache, { ok: true, record: v2("run-OLD") })).toBe(true);
  });

  it("does nothing when in sync, unreadable, or the dataset already has a newer run", () => {
    expect(needsGalleryResync(cache, { ok: true, record: v2("run-A") })).toBe(false);
    expect(needsGalleryResync(cache, { ok: false })).toBe(false);
    expect(needsGalleryResync(cache, { ok: true, record: v2("run-B", "2026-12-06T00:00:00.000Z") })).toBe(false);
  });
});
