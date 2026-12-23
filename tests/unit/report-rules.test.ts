import { describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({ get: () => undefined }),
}));

import { computeAnalyticsSummary } from "@/domain/analytics";
import { HUGGIES, paletteSequence, personaVibe, selectPersonaHuggy } from "@/domain/huggy-catalog";
import { formatLanguageLabel } from "@/domain/language-names";
import { buildShareCardModel, pickCardStats } from "@/domain/share-card-model";
import { buildDeterministicNarrative, composeAdaptiveChapters } from "@/domain/story-composer";
import type { RepoArtifact, SourceEndpointHealth, WrappedProfile, WrappedReport } from "@/domain/types";
import { composeShareCardSvg, wrap } from "@/design/share-card-svg";
import { computeNarrativeFingerprint } from "@/infrastructure/cache/wrapped-cache";
import { GET as galleryGet } from "@/app/api/gallery/route";
import { GET as galleryImageGet } from "@/app/api/gallery/[kind]/[handle]/route";
import { GET as meGet } from "@/app/api/me/route";

const OK: SourceEndpointHealth[] = (["overview", "models", "datasets", "spaces", "likesGiven", "papers"] as const).map((source) => ({
  source,
  status: "ok",
  itemsFetched: 1,
  pagesFetched: 1,
  truncated: false,
}));

const profile: WrappedProfile = {
  handle: "night-builder",
  displayName: "Night Builder",
  subjectType: "user",
  followers: 10,
  following: 2,
  orgMembersCount: null,
  lifetimeCounts: { models: 3, datasets: 1, spaces: 0, papers: 0 },
};

const repo = (over: Partial<RepoArtifact>): RepoArtifact => ({
  id: "night-builder/x",
  name: "x",
  author: "night-builder",
  kind: "model",
  likes: 0,
  downloads: 0,
  tags: [],
  baseModels: [],
  languages: [],
  private: false,
  activityType: "created_2026",
  ...over,
});

function analyticsFor(timeZone: string, extra: Partial<Parameters<typeof computeAnalyticsSummary>[0]> = {}) {
  return computeAnalyticsSummary({
    profile,
    // 05:30 UTC = 00:30 in Lima (UTC-5), 06:30 in Madrid (UTC+1)
    createdModels: [
      repo({ id: "a/1", name: "one", createdAt: "2026-03-10T05:30:00Z" }),
      repo({ id: "a/2", name: "two", createdAt: "2026-04-11T05:10:00Z" }),
      repo({ id: "a/3", name: "three", createdAt: "2026-05-12T05:45:00Z", languages: ["multilingual", "jv", "es"] }),
    ],
    createdDatasets: [],
    createdSpaces: [],
    maintainedRepos: [],
    likesGiven: [],
    papers: [],
    sourceHealth: OK,
    asOfDate: new Date("2026-11-18T00:00:00Z"),
    timeZone,
    ...extra,
  });
}

describe("Time of day follows the viewer's time zone (not UTC)", () => {
  it("05:30 UTC is a Night Owl in Lima and an Early Bird in Madrid", () => {
    const enough = { actionTimes: ["01", "02", "03", "04", "05"].map((d) => `2026-06-${d}T05:20:00Z`) };
    expect(analyticsFor("America/Lima", enough).temporal.chronotype?.title).toBe("Night Owl");
    expect(analyticsFor("Europe/Madrid", enough).temporal.chronotype?.title).toBe("Early Bird");
    // Three timed moments say nothing about someone's hours.
    expect(analyticsFor("America/Lima").temporal.chronotype).toBeNull();
  });

  it("keeps the yearly window in UTC regardless of zone and exposes a 24h histogram", () => {
    const a = analyticsFor("Pacific/Kiritimati");
    expect(a.periodStartIso).toBe("2026-01-01T00:00:00.000Z");
    expect(a.temporal.hourHistogram).toHaveLength(24);
    expect(a.temporal.hourHistogram.reduce((s, n) => s + n, 0)).toBe(3);
  });

  it("falls back to UTC for an invalid zone instead of throwing", () => {
    expect(analyticsFor("Not/AZone").temporal.timeZone).toBe("UTC");
  });
});

describe("Readable labels", () => {
  it("turns language codes into names and drops non-languages", () => {
    expect(formatLanguageLabel("jv")).toBe("Javanese");
    expect(formatLanguageLabel("es")).toBe("Spanish");
    expect(formatLanguageLabel("zh")).toBe("Chinese");
    const langs = analyticsFor("UTC").ecosystem.languages.map((l) => l.code);
    expect(langs).not.toContain("multilingual");
    expect(langs).toEqual(expect.arrayContaining(["jv", "es"]));
  });
});

function reportFor(title: string): WrappedReport {
  const analytics = analyticsFor("America/Lima");
  const narrative = { ...buildDeterministicNarrative(profile, analytics), archetypeTitle: title };
  return {
    id: "r",
    year: 2026,
    subjectType: "user",
    profile: { ...profile, displayName: "<script>alert(1)</script> & co", isPro: true },
    analytics,
    narrative,
    chapters: composeAdaptiveChapters(profile, analytics, narrative),
    sourceHealth: OK,
    sourceFingerprint: "f".repeat(64),
    generatedAt: new Date().toISOString(),
    cached: false,
    gallerySynced: false,
  };
}

describe("Share card composer", () => {
  const assets = { huggyHref: "/h.webp", logoHref: "/l.png", avatarHref: null };

  it("escapes every user-provided string", () => {
    const svg = composeShareCardSvg(buildShareCardModel(reportFor("Title")), "portrait", assets);
    expect(svg).not.toContain("<script>");
    expect(svg).toContain("&lt;script&gt;");
    expect(svg).toContain("&amp; co");
  });

  it("wraps long persona titles into at most three lines and never truncates with an ellipsis", () => {
    const long = "Midnight Dataset Chef of Multilingual Safety";
    for (const f of ["portrait", "story", "square"] as const) {
      const svg = composeShareCardSvg({ ...buildShareCardModel(reportFor("Title")), personaTitle: long }, f, assets);
      const lines = [...svg.matchAll(/class="c-title-line">([^<]*)</g)].map((m) => m[1]);
      expect(lines.length).toBeGreaterThan(0);
      expect(lines.length).toBeLessThanOrEqual(3);
      expect(lines.join(" ")).toBe(long);
      expect(svg).not.toContain("…");
    }
  });

  it("titles the card with the official Huggy name and keeps the AI nickname as the vibe", () => {
    const report = reportFor("The Midnight Weight Forger");
    const persona = selectPersonaHuggy(report.profile, report.analytics);
    const model = buildShareCardModel(report);
    expect(model.personaTitle).toBe(persona.name);
    expect(model.personaVibe).toBe("The Midnight Weight Forger");
    const svg = composeShareCardSvg(model, "portrait", assets);
    expect([...svg.matchAll(/class="c-title-line">([^<]*)</g)].map((m) => m[1]).join(" ")).toBe(persona.name);
    expect(svg).toContain("The Midnight Weight Forger");
    // The deterministic fallback repeats the persona name, so no vibe is shown twice.
    expect(buildShareCardModel(reportFor(persona.name)).personaVibe).toBeNull();
    expect(personaVibe(persona.name.replace(/^The /, "").toUpperCase(), persona)).toBeNull();
  });

  it("word wrap refuses impossible fits instead of overflowing", () => {
    expect(wrap("supercalifragilistic", 100, 80, "black", 2)).toBeNull();
  });

  it("only shows non-zero stats with full-word labels", () => {
    const stats = pickCardStats(reportFor("x"));
    expect(stats).toHaveLength(3);
    for (const s of stats) {
      expect(s.value).not.toBe("0");
      expect(s.label).toMatch(/^[a-z ]+$/i);
      expect(s.label.length).toBeGreaterThan(3);
    }
  });

  it("marks interim reports as 2026 so far", () => {
    expect(buildShareCardModel(reportFor("x")).yearLabel).toBe("2026 so far");
  });
});

describe("Personas and colour worlds", () => {
  it("gives different accounts different palette rotations, deterministically", () => {
    expect(paletteSequence("alice", 6)).toEqual(paletteSequence("alice", 6));
    expect(paletteSequence("alice", 6)).not.toEqual(paletteSequence("bob-builder", 6));
  });

  it("never paints two consecutive slides with the same palette", () => {
    const r = reportFor("x");
    for (let i = 1; i < r.chapters.length; i++) {
      expect(r.chapters[i]!.palette).not.toBe(r.chapters[i - 1]!.palette);
    }
  });

  it("picks the Guardian for safety work and the Crew for organizations", () => {
    const a = analyticsFor("UTC");
    a.highlights.topModels = [repo({ name: "refusal-guard-7b" })];
    a.ecosystem.signalRepos = undefined;
    expect(selectPersonaHuggy({ ...profile, bio: "" }, a).id).toBe(HUGGIES.safetyGuardian.id);
    expect(selectPersonaHuggy({ ...profile, subjectType: "organization" }, analyticsFor("UTC")).id).toBe(HUGGIES.teamBuilders.id);
  });
});

describe("Inference cost control", () => {
  it("narrative fingerprint ignores volatile download/like counters", () => {
    const bundle = {
      profile,
      createdModels: [repo({ id: "a/1", downloads: 10, likes: 1 })],
      createdDatasets: [],
      createdSpaces: [],
      maintainedRepos: [],
      likesGiven: [],
      papers: [],
      sourceHealth: OK,
    };
    const fp1 = computeNarrativeFingerprint({ bundle, personaId: "polyglot", chronotypeId: "x", busiestMonth: "May", hitId: "a/1" });
    const fp2 = computeNarrativeFingerprint({
      // More downloads and one more repo: the same story.
      bundle: { ...bundle, createdModels: [repo({ id: "a/1", downloads: 9999, likes: 40 }), repo({ id: "a/2" })] },
      personaId: "polyglot",
      chronotypeId: "x",
      busiestMonth: "May", hitId: "a/1",
    });
    const fp3 = computeNarrativeFingerprint({
      bundle,
      personaId: "code-wizard",
      chronotypeId: "x",
      busiestMonth: "May", hitId: "a/1",
    });
    expect(fp1).toBe(fp2);
    expect(fp1).not.toBe(fp3);
    // An organization is opened from every time zone: that alone never changes its words.
    const org = { ...bundle, profile: { ...bundle.profile, subjectType: "organization" as const } };
    const seen = (chronotypeId: string) => computeNarrativeFingerprint({ bundle: org, personaId: "polyglot", chronotypeId, busiestMonth: chronotypeId, hitId: "a/1" });
    expect(seen("night")).toBe(seen("morning"));
  });
});

describe("Community wall privacy", () => {
  it("requires sign-in for the list, the images and /api/me", async () => {
    expect((await galleryGet(new Request("http://localhost/api/gallery"))).status).toBe(401);
    expect((await meGet()).status).toBe(401);
    const res = await galleryImageGet(new Request("http://localhost/api/gallery/user/someone"), {
      params: Promise.resolve({ kind: "user", handle: "someone" }),
    });
    expect(res.status).toBe(401);
  });
});
