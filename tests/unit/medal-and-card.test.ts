import { describe, expect, it } from "vitest";
import { PERSONAS, huggyFile } from "@/domain/huggy-catalog";
import type { ShareCardModel } from "@/domain/share-card-model";
import { CARD_SIZE, composeShareCardSvg, measure, printable } from "@/design/share-card-svg";
import { badgeFit, huggyIdFromFile, medalBackLayers, medalMarkup, memberSince, monthStates } from "@/design/medal-svg";
import { personaEvidence } from "@/components/story/slides/persona-evidence";
import { computeAnalyticsSummary } from "@/domain/analytics";
import type { RepoArtifact, WrappedProfile } from "@/domain/types";

const assets = { huggyHref: "/h.webp", logoHref: "/l.png", avatarHref: null };
const card = (over: Partial<ShareCardModel> = {}): ShareCardModel => ({
  handle: "ada", displayName: "Ada", subjectType: "user", isPro: true, personaTitle: "The Conductor", personaVibe: null,
  personaHuggyFile: "/images/huggies/2026/agent-conductor.webp", palette: "lilac", months: [4, 4, 8, 2, 6, 6, 2, 0, 0, 4, 25, 0], yearLabel: "2026",
  stats: [{ value: "32", label: "new repos" }, { value: "194", label: "likes given" }, { value: "54", label: "likes on new repos" }],
  hit: { name: "tiny-vlm", kindLabel: "Model" }, superpowers: ["Triple Threat", "Generous Liker", "Early Bird"], prediction: "2027 forecast: more agents, with better READMEs.", ...over,
});
const FULL = card({
  handle: "a".repeat(39), displayName: "Maximiliana Konstantinopoulou-Vandenberghe von Hohenzollern", personaTitle: "The Worldbuilder", personaVibe: "The Midnight Multilingual Weight Forger",
  hit: { name: "Meta-Llama-4-Maverick-17B-128E-Instruct-FP8-Original-Extended-Context-Quantized-GGUF-Imatrix", kindLabel: "Model" },
  superpowers: ["Vision Language Whisperer", "Daylight Shipper Extraordinaire", "Eleven Languages Deep"],
  prediction: "2027 will be the year your detection models leave the lab, find a camera and refuse to look away from the world again.",
});

describe("Persona medal", () => {
  it("is one clean drawing with its name, for every persona", () => {
    for (const p of PERSONAS) {
      const f = badgeFit(p.id);
      expect(f.w, p.id).toBeGreaterThan(0.5);
      expect(huggyIdFromFile(huggyFile(p))).toBe(p.id);
      const svg = medalMarkup({ uid: "t", personaId: p.id, name: p.name, palette: p.palette, huggyHref: "/x.webp", months: [1, 2, 3] });
      expect(svg).toContain("/x.webp");
      expect(svg).not.toMatch(/filter|NaN|undefined/);
      expect(svg).toContain(p.name.toUpperCase().replace(/&/g, "&amp;").replace(/'/g, "&#39;"));
    }
  });

  it("draws one stroke per month, all the same size, with one busiest month", () => {
    expect(monthStates([10, 1, 10, 0])).toEqual(["busiest", "active", "active", ...Array(9).fill("quiet")]);
    expect(monthStates([])).toEqual(Array(12).fill("quiet"));
    const svg = medalMarkup({ uid: "t", personaId: "speech-dj", name: "The DJ", palette: "mint", huggyHref: "/x.webp", months: [900, 1, 40] });
    const strokes = [...svg.matchAll(/stroke-width="([\d.]+)" stroke-linecap="round"/g)].map((m) => m[1]);
    expect(strokes).toHaveLength(12);
    expect(new Set(strokes).size).toBe(1);
  });

  it("letters the back with public facts only, at any handle length", () => {
    expect(memberSince("user", "2023-04-24T00:00:00.000Z")).toBe("On the Hub since 2023");
    expect(memberSince("user")).toBe("Hub member");
    expect(memberSince("organization")).toBe("Hub organization");
    const size = (handle: string) => Number(/font-size="([\d.]+)"/.exec(medalBackLayers({ uid: "b", palette: "mint", handle, since: "Hub member", months: [] }).rim)![1]);
    expect(size("ada-lovelace")).toBe(11.6);
    expect(size("W".repeat(39))).toBeLessThan(8);
  });

  it("is the same drawing in every card format", () => {
    const inner = (f: "story" | "portrait" | "square") => /<g class="c-medal"[^>]*>([\s\S]*?)<\/g><\/g>\n?/.exec(composeShareCardSvg(card(), f, assets))![1];
    expect(inner("portrait")).toBe(inner("story"));
    expect(inner("square")).toBe(inner("story"));
  });
});

describe("Share card layout", () => {
  const cases = { typical: card(), full: FULL, bare: card({ hit: null, superpowers: [], prediction: "Ship it.", stats: [{ value: "1", label: "like given" }] }) };
  for (const format of ["story", "portrait", "square"] as const)
    for (const [name, model] of Object.entries(cases))
      it(`${format}, ${name}: readable text, inside the card, no colliding lines`, () => {
        const svg = composeShareCardSvg(model, format, assets, { grain: false });
        const { w, h } = CARD_SIZE[format];
        const body = svg.replace(/<g class="c-medal"[\s\S]*?<\/g><\/g>/, "");
        const texts = [...body.matchAll(/<text x="([\d.]+)" y="([\d.]+)" font-size="([\d.]+)"([^>]*)>([^<]*)/g)].map((m) => {
          const size = Number(m[3]);
          const face = /Instrument/.test(m[4]!) ? "serif" : /900/.test(m[4]!) ? "black" : /700/.test(m[4]!) ? "bold" : /600/.test(m[4]!) ? "semibold" : "regular";
          const tw = measure(m[5]!, size, face);
          const x = Number(m[1]) - (/anchor="middle"/.test(m[4]!) ? tw / 2 : /anchor="end"/.test(m[4]!) ? tw : 0);
          return { t: m[5]!, size, l: x, r: x + tw, top: Number(m[2]) - size * 0.62, bottom: Number(m[2]) };
        });
        expect(texts.length).toBeGreaterThan(6);
        for (const t of texts) {
          if (t.t !== "PRO") expect(t.size, t.t).toBeGreaterThanOrEqual(w * (t.t.startsWith("Unofficial") ? 0.02 : 0.024)); // the notice is small print
          if (t.t === "PRO") continue;
          expect(t.l, t.t).toBeGreaterThanOrEqual(70);
          expect(t.r, t.t).toBeLessThanOrEqual(w - 66);
          expect(t.bottom, t.t).toBeLessThanOrEqual(h - 30);
        }
        for (let i = 0; i < texts.length; i++)
          for (let j = i + 1; j < texts.length; j++) {
            const a = texts[i]!;
            const b = texts[j]!;
            const hit = Math.min(a.r, b.r) - Math.max(a.l, b.l) > 2 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2;
            expect(hit, `${a.t} x ${b.t}`).toBe(false);
          }
      });

  it("never drops part of a long name and never prints boxes for scripts the fonts lack", () => {
    const svg = composeShareCardSvg(FULL, "square", assets);
    for (const word of ["Maximiliana", "Hohenzollern", "Imatrix"]) expect(svg).toContain(word);
    expect(printable("Ada 🤗")).toBe("Ada");
    expect(printable("Émile Žižek 3#")).toBe("Émile Žižek 3#");
    expect(printable("山田 太郎", "yamada")).toBe("yamada");
    expect(printable("🚀🚀", "rocket")).toBe("rocket");
  });
});

describe("Why this persona", () => {
  const profile: WrappedProfile = { handle: "ada", displayName: "Ada", subjectType: "user", followers: 0, following: 0, orgMembersCount: null, lifetimeCounts: { models: 0, datasets: 0, spaces: 0, papers: 0 } };
  const repo = (name: string, over: Partial<RepoArtifact> = {}): RepoArtifact => ({ id: `ada/${name}`, name, author: "ada", kind: "model", createdAt: "2026-04-01T00:00:00Z", likes: 0, downloads: 0, tags: [], baseModels: [], languages: [], private: false, activityType: "created_2026", ...over });
  const summary = (models: RepoArtifact[]) =>
    computeAnalyticsSummary({ profile, createdModels: models, createdDatasets: [], createdSpaces: [], maintainedRepos: [], likesGiven: [], papers: [], sourceHealth: [], timeZone: "UTC" });

  it("names the repos that carried the theme", () => {
    const e = personaEvidence(profile, summary([repo("mcp-agent-tools", { likes: 3 }), repo("smolagents-demo"), repo("cat-pictures")]), "agent-conductor");
    expect(e?.text).toBe("2 of your 3 new repos point to agents and tools.");
    expect(e?.repos.map((r) => r.name)).toEqual(["mcp-agent-tools", "smolagents-demo"]);
  });

  it("says something true for every persona or nothing at all", () => {
    const a = summary([repo("x")]);
    for (const p of PERSONAS) {
      const e = personaEvidence(profile, a, p.id);
      if (e) expect(e.text, p.id).not.toMatch(/undefined|NaN|null/);
    }
  });
});
