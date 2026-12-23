import { describe, expect, it } from "vitest";
import { computeAnalyticsSummary } from "@/domain/analytics";
import {
  buildDeterministicNarrative,
  composeAdaptiveChapters,
} from "@/domain/story-composer";
import type {
  LikeEvent,
  PaperArtifact,
  RepoArtifact,
  SourceEndpointHealth,
  WrappedProfile,
} from "@/domain/types";
import {
  isTimestampBefore2026Utc,
  isTimestampIn2026Utc,
  parseNextLinkHeader,
} from "@/infrastructure/hf-hub/client";

const OK_HEALTH: SourceEndpointHealth[] = [
  { source: "overview", status: "ok", itemsFetched: 1, pagesFetched: 1, truncated: false },
  { source: "models", status: "ok", itemsFetched: 0, pagesFetched: 1, truncated: false },
  { source: "datasets", status: "ok", itemsFetched: 0, pagesFetched: 1, truncated: false },
  { source: "spaces", status: "ok", itemsFetched: 0, pagesFetched: 1, truncated: false },
  { source: "likesGiven", status: "ok", itemsFetched: 0, pagesFetched: 1, truncated: false },
  { source: "papers", status: "ok", itemsFetched: 0, pagesFetched: 1, truncated: false },
];

describe("UTC 2026 boundaries & RFC 8288 pagination", () => {
  it("enforces strict [2026-01-01T00:00:00Z, 2027-01-01T00:00:00Z) boundaries", () => {
    expect(isTimestampIn2026Utc("2025-12-31T23:59:59.999Z")).toBe(false);
    expect(isTimestampBefore2026Utc("2025-12-31T23:59:59.999Z")).toBe(true);

    expect(isTimestampIn2026Utc("2026-01-01T00:00:00.000Z")).toBe(true);
    expect(isTimestampBefore2026Utc("2026-01-01T00:00:00.000Z")).toBe(false);

    expect(isTimestampIn2026Utc("2026-12-31T23:59:59.000Z")).toBe(true);
    expect(isTimestampIn2026Utc("2027-01-01T00:00:00.000Z")).toBe(false);
    expect(isTimestampIn2026Utc("invalid-date")).toBe(false);
  });

  it("extracts next page URL from Hugging Face Link response header", () => {
    const header =
      '<https://huggingface.co/api/models?author=ada&limit=100&cursor=abc123>; rel="next"';
    expect(parseNextLinkHeader(header)).toBe(
      "https://huggingface.co/api/models?author=ada&limit=100&cursor=abc123",
    );
    expect(parseNextLinkHeader('<https://huggingface.co/api/models>; rel="prev"')).toBeNull();
    expect(parseNextLinkHeader(null)).toBeNull();
  });
});

describe("Deterministic Analytics & Adaptive Story Composer", () => {
  it("never hallucinates 'January' as busiestMonth when 0 events occurred in 2026", () => {
    const profile: WrappedProfile = {
      handle: "quiet-voyager",
      displayName: "Quiet Voyager",
      subjectType: "user",
      followers: 2,
      following: 5,
      orgMembersCount: null,
      lifetimeCounts: { models: 0, datasets: 0, spaces: 0, papers: 0 },
    };

    const analytics = computeAnalyticsSummary({
      profile,
      createdModels: [],
      createdDatasets: [],
      createdSpaces: [],
      maintainedRepos: [],
      likesGiven: [],
      papers: [],
      sourceHealth: OK_HEALTH,
      asOfDate: new Date("2026-11-17T12:00:00Z"),
    });

    expect(analytics.isInterim).toBe(true);
    expect(analytics.temporal.busiestMonth).toBeNull();
    expect(analytics.temporal.activeMonthsCount).toBe(0);
    expect(analytics.temporal.chronotype).toBeNull();
    expect(analytics.tier).toBe("new_explorer");

    const narrative = buildDeterministicNarrative(profile, analytics);
    const chapters = composeAdaptiveChapters(profile, analytics, narrative);
    expect(chapters.some((c) => c.kind === "rhythm")).toBe(false);
    expect(chapters.some((c) => c.kind === "papers")).toBe(false);
    expect(chapters[0]?.kind).toBe("intro");
    expect(chapters[chapters.length - 1]?.kind).toBe("finale");
  });

  it("propagates API failure status honestly without faking available zeros", () => {
    const profile: WrappedProfile = {
      handle: "partial-user",
      displayName: "Partial User",
      subjectType: "user",
      followers: 10,
      following: 3,
      orgMembersCount: null,
      lifetimeCounts: { models: 4, datasets: 1, spaces: 0, papers: 0 },
    };

    const degradedHealth: SourceEndpointHealth[] = [
      ...OK_HEALTH.filter((h) => h.source !== "models" && h.source !== "likesGiven"),
      { source: "models", status: "failed", itemsFetched: 0, pagesFetched: 0, truncated: false, message: "503" },
      { source: "likesGiven", status: "failed", itemsFetched: 0, pagesFetched: 0, truncated: false, message: "timeout" },
    ];

    const analytics = computeAnalyticsSummary({
      profile,
      createdModels: [],
      createdDatasets: [],
      createdSpaces: [],
      maintainedRepos: [],
      likesGiven: [],
      papers: [],
      sourceHealth: degradedHealth,
    });

    expect(analytics.created2026.models.status).toBe("failed");
    expect(analytics.engagement.likesGiven2026.status).toBe("failed");
    expect(analytics.engagement.likesGiven2026.value).toBeNull();
  });

  it("handles prolific builder with created, maintained, papers, languages & time semantics", () => {
    const profile: WrappedProfile = {
      handle: "alice-dev",
      displayName: "Alice Dev",
      subjectType: "user",
      createdAt: "2023-01-10T00:00:00Z",
      followers: 42,
      following: 18,
      orgMembersCount: null,
      lifetimeCounts: { models: 17, datasets: 32, spaces: 9, papers: 1 },
    };

    const createdModels: RepoArtifact[] = [
      {
        id: "alice-dev/tiny-refusal-bridge",
        name: "tiny-aya-xl-refusal-bridge",
        author: "alice-dev",
        kind: "model",
        createdAt: "2026-11-16T06:23:29.000Z",
        lastModified: "2026-11-16T10:46:37.000Z",
        likes: 12,
        downloads: 1400,
        pipelineTag: "text-generation",
        libraryName: "transformers",
        tags: ["safety", "en", "zh", "it", "vi", "ar", "ko", "arxiv:2611.12345"],
        baseModels: ["CohereLabs/tiny-aya-global"],
        languages: ["en", "zh", "it", "vi", "ar", "ko"],
        license: "mit",
        private: false,
        activityType: "created_2026",
      },
    ];

    const maintainedRepos: RepoArtifact[] = [
      {
        id: "alice-dev/legal-llm",
        name: "legal-llm",
        author: "alice-dev",
        kind: "model",
        createdAt: "2024-03-09T06:02:37.000Z",
        lastModified: "2026-06-12T15:00:00.000Z",
        likes: 8,
        downloads: 320,
        pipelineTag: "text-generation",
        libraryName: "peft",
        tags: ["es", "legal"],
        baseModels: [],
        languages: ["es"],
        license: "mit",
        private: false,
        activityType: "maintained_2026",
      },
    ];

    const likesGiven: LikeEvent[] = [
      {
        createdAt: "2026-11-11T12:50:56.000Z",
        repoId: "baidu/Unlimited-OCR",
        repoType: "model",
        repoAuthor: "baidu",
      },
      {
        createdAt: "2026-11-08T23:48:23.000Z",
        repoId: "mlx-community/Llama-4-8B",
        repoType: "model",
        repoAuthor: "mlx-community",
      },
    ];

    const papers: PaperArtifact[] = [
      {
        id: "2611.12345",
        title: "Cross-Lingual Refusal Bridging in Compact Models",
        publishedAt: "2026-11-15T00:00:00.000Z",
        upvotes: 19,
        link: "https://huggingface.co/papers/2611.12345",
        relation: "authored",
      },
    ];

    const analytics = computeAnalyticsSummary({
      profile,
      createdModels,
      createdDatasets: [],
      createdSpaces: [],
      maintainedRepos,
      likesGiven,
      papers,
      sourceHealth: OK_HEALTH,
      asOfDate: new Date("2026-11-17T18:00:00Z"),
    });

    expect(analytics.created2026.total.value).toBe(1);
    expect(analytics.created2026.total.semantics).toBe("event_2026");
    expect(analytics.maintained2026.total.value).toBe(1);
    expect(analytics.maintained2026.total.semantics).toBe("maintenance_2026");
    expect(analytics.engagement.downloads30dOn2026Repos.semantics).toBe("rolling_30d");
    expect(analytics.engagement.downloads30dOn2026Repos.value).toBe(1400);
    expect(analytics.engagement.likesOn2026Repos.semantics).toBe("snapshot_current");
    expect(analytics.temporal.busiestMonth?.monthName).toBe("November");
    expect(analytics.ecosystem.languages.length).toBeGreaterThanOrEqual(6);
    expect(analytics.papers2026.value).toBe(1);

    const narrative = buildDeterministicNarrative(profile, analytics);
    const chapters = composeAdaptiveChapters(profile, analytics, narrative);
    expect(chapters.some((c) => c.kind === "papers")).toBe(true);
    expect(chapters.some((c) => c.kind === "stack")).toBe(true);
    expect(chapters[0]!.kind).toBe("intro");
    expect(chapters[chapters.length - 1]!.kind).toBe("finale");
    expect(chapters.some((c) => c.kind === "rhythm")).toBe(true);
  });

  it("formats organization chronicles with unsupported likesGiven semantics", () => {
    const profile: WrappedProfile = {
      handle: "acme-lab",
      displayName: "Acme Lab",
      subjectType: "organization",
      isVerified: true,
      followers: 25,
      following: null,
      orgMembersCount: 1,
      lifetimeCounts: { models: 0, datasets: 0, spaces: 1, papers: 0 },
    };

    const orgHealth: SourceEndpointHealth[] = [
      ...OK_HEALTH.filter((h) => h.source !== "likesGiven"),
      { source: "likesGiven", status: "unsupported", itemsFetched: 0, pagesFetched: 0, truncated: false },
    ];

    const analytics = computeAnalyticsSummary({
      profile,
      createdModels: [],
      createdDatasets: [],
      createdSpaces: [
        {
          id: "acme-lab/README",
          name: "README",
          author: "acme-lab",
          kind: "space",
          createdAt: "2026-05-04T12:00:00Z",
          lastModified: "2026-05-04T12:00:00Z",
          likes: 3,
          downloads: 0,
          sdk: "static",
          tags: ["static"],
          baseModels: [],
          languages: [],
          private: false,
          activityType: "created_2026",
        },
      ],
      maintainedRepos: [],
      likesGiven: [],
      papers: [],
      sourceHealth: orgHealth,
    });

    expect(analytics.tier).toBe("organization_chronicle");
    expect(analytics.engagement.likesGiven2026.value).toBeNull();
    expect(analytics.engagement.likesGiven2026.status).toBe("unsupported");
  });
});
