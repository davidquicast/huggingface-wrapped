import { describe, expect, it } from "vitest";
import { computeAnalyticsSummary } from "@/domain/analytics";
import {
  buildDeterministicNarrative,
  composeAdaptiveChapters,
} from "@/domain/story-composer";
import type { SourceEndpointHealth, WrappedProfile, WrappedReport } from "@/domain/types";
import {
  computeSourceFingerprint,
  deduplicateGeneration, BUILD_TAG, isWithinSoftTtl } from "@/infrastructure/cache/wrapped-cache";
import { reuseVoice } from "@/infrastructure/ai/personalizer";
import {
  buildShareCardSvg,
  renderShareCardPng,
} from "@/infrastructure/render/share-card";

function readPngDimensions(png: Buffer): { width: number; height: number } {
  // PNG signature + IHDR chunk starts at byte 16
  expect(png.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
  return {
    width: png.readUInt32BE(16),
    height: png.readUInt32BE(20),
  };
}

function buildSampleReport(): WrappedReport {
  const profile: WrappedProfile = {
    handle: "sample-builder",
    displayName: "Sample Builder",
    subjectType: "user",
    followers: 312,
    following: 44,
    orgMembersCount: null,
    lifetimeCounts: { models: 9, datasets: 3, spaces: 2, papers: 0 },
  };
  const health: SourceEndpointHealth[] = [
    { source: "overview", status: "ok", itemsFetched: 1, pagesFetched: 1, truncated: false },
    { source: "models", status: "ok", itemsFetched: 2, pagesFetched: 1, truncated: false },
    { source: "datasets", status: "ok", itemsFetched: 1, pagesFetched: 1, truncated: false },
    { source: "spaces", status: "ok", itemsFetched: 1, pagesFetched: 1, truncated: false },
    { source: "likesGiven", status: "ok", itemsFetched: 3, pagesFetched: 1, truncated: false },
    { source: "papers", status: "ok", itemsFetched: 0, pagesFetched: 1, truncated: false },
  ];
  const analytics = computeAnalyticsSummary({
    profile,
    createdModels: [
      {
        id: "sample-builder/vision-tiny",
        name: "vision-tiny",
        author: "sample-builder",
        kind: "model",
        createdAt: "2026-04-12T18:00:00Z",
        lastModified: "2026-04-12T18:00:00Z",
        likes: 45,
        downloads: 8200,
        pipelineTag: "image-text-to-text",
        libraryName: "transformers",
        tags: ["vision", "en", "es"],
        baseModels: ["google/gemma-3-4b-it"],
        languages: ["en", "es"],
        license: "apache-2.0",
        private: false,
        activityType: "created_2026",
      },
    ],
    createdDatasets: [],
    createdSpaces: [],
    maintainedRepos: [],
    likesGiven: [
      {
        createdAt: "2026-05-02T14:00:00Z",
        repoId: "huggingface/smolagents",
        repoType: "space",
        repoAuthor: "huggingface",
      },
    ],
    papers: [],
    sourceHealth: health,
  });

  const narrative = buildDeterministicNarrative(profile, analytics);
  const chapters = composeAdaptiveChapters(profile, analytics, narrative);
  return {
    id: "test-report-1",
    year: 2026,
    subjectType: "user",
    profile,
    analytics,
    narrative,
    chapters,
    sourceHealth: health,
    sourceFingerprint: "abc123",
    generatedAt: new Date().toISOString(),
    cached: false,
    gallerySynced: false,
  };
}

describe("Share-Card PNG Renderer & Cache Fingerprinting", () => {
  it("renders crisp deterministic PNGs at exact 4:5, 9:16, and 1:1 dimensions", async () => {
    const report = buildSampleReport();

    const expected: Array<["portrait" | "story" | "square", number, number]> = [
      ["portrait", 1080, 1350],
      ["story", 1080, 1920],
      ["square", 1080, 1080],
    ];

    for (const [format, w, h] of expected) {
      const svg = await buildShareCardSvg({ report, format });
      expect(svg).toContain("Sample Builder");
      expect(svg).toContain("@sample-builder");
      const png = await renderShareCardPng(svg);
      const dims = readPngDimensions(png);
      expect(dims).toEqual({ width: w, height: h });
      expect(png.byteLength).toBeGreaterThan(20_000);
    }
  }, 30_000);

  it("changes sourceFingerprint when repo metrics change and deduplicates concurrent jobs", async () => {
    const report = buildSampleReport();
    const baseBundle = {
      profile: report.profile,
      createdModels: report.analytics.highlights.topModels,
      createdDatasets: [],
      createdSpaces: [],
      maintainedRepos: [],
      likesGiven: report.analytics.highlights.recentLikesGiven,
      papers: [],
      sourceHealth: report.sourceHealth,
    };

    const fp1 = computeSourceFingerprint(baseBundle);
    const fp2 = computeSourceFingerprint(baseBundle);
    expect(fp1).toBe(fp2);

    const mutatedBundle = {
      ...baseBundle,
      createdModels: baseBundle.createdModels.map((m) => ({
        ...m,
        likes: m.likes + 1,
      })),
    };
    const fp3 = computeSourceFingerprint(mutatedBundle);
    expect(fp3).not.toBe(fp1);

    let calls = 0;
    const producer = async () => {
      calls += 1;
      await new Promise((r) => setTimeout(r, 30));
      return report;
    };

    const [r1, r2] = await Promise.all([
      deduplicateGeneration("user:sample-builder", producer),
      deduplicateGeneration("user:sample-builder", producer),
    ]);

    expect(calls).toBe(1);
    expect(r1.id).toBe(r2.id);
  });

  it("never serves a report from another build as fresh", () => {
    const report = buildSampleReport();
    expect(isWithinSoftTtl({ ...report, buildTag: BUILD_TAG })).toBe(true);
    expect(isWithinSoftTtl({ ...report, buildTag: "older" })).toBe(false);
    expect(isWithinSoftTtl(report)).toBe(false);
  });

  it("keeps the model's lines but writes the facts again", () => {
    const { profile, analytics } = buildSampleReport();
    const earlier = { ...buildDeterministicNarrative(profile, analytics), source: "ai" as const, openingHook: "The kettle was always on.", communityNote: "9999 likes.", playfulNote: "9999 likes: wow." };
    const now = reuseVoice(earlier, profile, analytics);
    expect(now.openingHook).toBe("The kettle was always on.");
    expect(JSON.stringify(now)).not.toContain("9999");
    expect(now.source).toBe("ai");
  });
});
