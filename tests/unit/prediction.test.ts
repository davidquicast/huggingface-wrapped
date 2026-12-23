import { describe, expect, it } from "vitest";
import { computeAnalyticsSummary } from "@/domain/analytics";
import { PERSONAS, personaVibe, selectPersonaHuggy } from "@/domain/huggy-catalog";
import { AHEAD, PREDICTION_MAX, buildPrediction, isPersonalPrediction, workingTraits } from "@/domain/prediction";
import { NICKNAME_MAX, TRADES, buildNickname } from "@/domain/nickname";
import type { RepoArtifact, WrappedProfile } from "@/domain/types";

const profile = (over: Partial<WrappedProfile> = {}): WrappedProfile => ({
  handle: "ada", displayName: "Ada", subjectType: "user", followers: 0, following: 0, orgMembersCount: null,
  createdAt: "2022-03-04T00:00:00Z", lifetimeCounts: { models: 3, datasets: 0, spaces: 0, papers: 0 }, ...over,
});
const repo = (name: string, over: Partial<RepoArtifact> = {}): RepoArtifact => ({
  id: `ada/${name}`, name, author: "ada", kind: "model", likes: 0, downloads: 0, tags: [], baseModels: [], languages: [],
  private: false, activityType: "created_2026", createdAt: "2026-05-01T12:00:00Z", ...over,
});
const analyse = (p: WrappedProfile, models: RepoArtifact[]) =>
  computeAnalyticsSummary({ profile: p, createdModels: models, createdDatasets: [], createdSpaces: [], maintainedRepos: [], likesGiven: [], papers: [], sourceHealth: [], timeZone: "UTC" });
const speech = (n: string, likes = 0) => repo(n, { pipelineTag: "text-to-speech", tags: ["text-to-speech", "tts"], likes });

describe("the 2027 line", () => {
  it("looks ahead, at the person's own kind of work, and never names a repo", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 40; i++) {
      const p = profile({ handle: `someone-${i}` });
      const models = [speech("tiny-voice", 9), speech("tiny-song")];
      const line = buildPrediction(p, analyse(p, models));
      seen.add(line);
      expect(line).toMatch(/voice/);
      expect(isPersonalPrediction(line, models.map((m) => m.name), false), line).toBe(true);
    }
    expect(seen.size).toBe(2);
  });

  it("has lines for every persona that fit, for people and for organizations", () => {
    for (const p of PERSONAS) {
      const lines = AHEAD[p.id];
      expect(lines?.length, p.id).toBeGreaterThan(1);
      expect(lines!.some((x) => !x.startsWith("~")), p.id).toBe(true);
      for (const x of lines!) {
        expect(x).toMatch(/^~?\{you'll\} .+\.$/);
        const said = x.replace(/^~/, "").replace("{you'll}", x.startsWith("~") ? "you'll" : "the team will").replace(/\{(\w+)\}/g, "$1");
        expect(said.length + 9, x).toBeLessThanOrEqual(PREDICTION_MAX);
        // Outside the braces a "you" would reach an organization.
        if (!x.startsWith("~")) expect(x.replace(/\{[^}]+\}/g, ""), x).not.toMatch(/\byou/i);
      }
    }
  });

  it("only claims a trait the year proves", () => {
    const p = profile();
    expect(workingTraits(p, analyse(p, []))).toEqual(["quiet"]);
    expect(workingTraits(p, analyse(p, [speech("one")]))).toEqual(["careful"]);
    expect(workingTraits(p, analyse(p, Array.from({ length: 45 }, (_, k) => speech(`v-${k}`))))).toContain("prolific");
  });

  it("speaks of an organization by name and always fits", () => {
    for (const displayName of ["Ada Labs", "The Extremely Long Institute of Open and Reproducible Science of the North"])
      for (let i = 0; i < 12; i++) {
        const p = profile({ subjectType: "organization", displayName, handle: `lab-${i}` });
        for (const models of [[], [speech("a-tts"), speech("b-tts")], [repo("x".repeat(90))]]) {
          const line = buildPrediction(p, analyse(p, models));
          expect(line).toMatch(/^In 2027, .+\.$/);
          expect(line).not.toMatch(/\byou(r)?\b|[{}[\]|]|\u2014/i);
          expect(line.length).toBeLessThanOrEqual(PREDICTION_MAX);
        }
      }
  });
});

describe("the nickname under the persona", () => {
  it("exists for every persona, fits and never repeats a persona's name", () => {
    const a = analyse(profile(), []);
    for (const p of PERSONAS) {
      expect(TRADES[p.id], p.id).toBeDefined();
      for (const chronotype of [null, "dawn_compiler", "meridian_architect", "twilight_sculptor", "nocturnal_alchemist"])
        for (let i = 0; i < 60; i++) {
          const who = profile({ handle: `u${i}` });
          a.temporal.chronotype = chronotype ? ({ id: chronotype } as never) : null;
          a.temporal.activeMonthsCount = i % 2 ? 12 : 3;
          a.ecosystem.languagesTotal = i % 3 ? 9 : 1;
          const nick = buildNickname(who, a, p.id);
          expect(nick).not.toContain("undefined");
          expect(nick.length, nick).toBeLessThanOrEqual(NICKNAME_MAX);
          expect(personaVibe(nick, p)).toBe(nick);
        }
    }
  });
});
