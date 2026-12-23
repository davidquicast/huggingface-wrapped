import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AnyGalleryRecord, GalleryRecordV2 } from "@/domain/record";
import type { RepoArtifact, WrappedProfile } from "@/domain/types";

/**
 * Opening a Wrapped again shows the same words and costs no inference, even
 * after the server lost its disk (a Space restart). Only the Hub, the model and
 * the dataset are replaced; the disk cache is real, in a temporary folder.
 */
const hub = vi.hoisted(() => ({ repos: [] as RepoArtifact[], asked: 0, wall: null as AnyGalleryRecord | null, png: 0, collections: 0 }));

vi.mock("@/infrastructure/hf-hub/client", async (original) => ({
  ...(await original<object>()),
  extractHub2026Activity: async ({ handle, subjectType }: { handle: string; subjectType: "user" | "organization" }) => ({
    profile: { handle, displayName: handle, subjectType, createdAt: "2021-01-01T00:00:00Z", followers: 3, following: 1, orgMembersCount: null, lifetimeCounts: { models: hub.repos.length, datasets: 0, spaces: 0, papers: 0 } } satisfies WrappedProfile,
    createdModels: hub.repos, createdDatasets: [], createdSpaces: [], maintainedRepos: [], likesGiven: [], papers: [], collections2026: hub.collections,
    sourceHealth: (["overview", "models", "datasets", "spaces", "likes", "papers"] as const).map((source) => ({ source, status: "ok" as const, itemsFetched: 1, pagesFetched: 1, truncated: false })),
  }),
}));
vi.mock("@/infrastructure/render/share-card", () => ({ generateShareCardAssets: async () => ({ png: Buffer.from(`png${hub.png++}`) }) }));
vi.mock("@/infrastructure/dataset/gallery-client", () => ({
  datasetAccess: () => ({ datasetId: "o/d", token: "t" }),
  getGalleryDatasetConfig: () => ({ datasetId: "o/d", token: "t", writeEnabled: true }),
  upsertShareCardToDataset: ({ record }: { record: AnyGalleryRecord }) => {
    hub.wall = JSON.parse(JSON.stringify(record)) as AnyGalleryRecord;
    return { synced: true };
  },
}));
vi.mock("@/infrastructure/dataset/record-store", () => ({ readDatasetSubjectState: async () => ({ ok: true, record: hub.wall }) }));

const model = (name: string, over: Partial<RepoArtifact> = {}): RepoArtifact => ({
  id: `ana/${name}`, name, author: "ana", kind: "model", createdAt: "2026-05-05T10:00:00Z", lastModified: "2026-05-05T10:00:00Z", likes: 1, downloads: 5, private: false,
  pipelineTag: "text-to-speech", libraryName: "transformers", tags: ["tts"], languages: [], license: undefined, baseModels: [], activityType: "created_2026", ...over,
});

const start = process.cwd();
const wipeDisk = async () => process.chdir(await fs.mkdtemp(path.join(os.tmpdir(), "wrapped-")));
/** A fresh process: modules and memory are new, like after a restart. */
const open = async (mode: "individual" | "organization" = "individual", timeZone = "UTC") => {
  vi.resetModules();
  const { executeGenerateWrapped } = await import("@/application/generate-wrapped");
  const r = await executeGenerateWrapped({ session: { username: "ana", displayName: "Ana", authMethod: "hf_token", issuedAt: 0, expiresAt: 0 }, mode, organizationHandle: "acme", forceRefresh: true, timeZone });
  return { source: r.narrative.source, words: [r.narrative.archetypeTitle, r.narrative.openingHook, r.narrative.playfulNote, r.narrative.closingMotto] };
};

beforeEach(async () => {
  await wipeDisk();
  Object.assign(hub, { repos: [model("tiny-voice", { likes: 50 })], asked: 0, wall: null, collections: 0 });
  process.env.HF_TOKEN2 = "hf_valid_org_payer";
  process.env.HF_INFERENCE_BILL_TO = "acme-ai";
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
    if (String(url).includes("whoami-v2")) return new Response(JSON.stringify({ orgs: [{ name: "acme-ai", canPay: true }] }), { status: 200 });
    hub.asked += 1;
    // The model never says the same thing twice.
    const nth = "abcdefgh"[hub.asked];
    const content = JSON.stringify({ archetypeTitle: `Quiet Voice ${nth}`, openingHook: `The kettle ${nth} was on.`, playfulNote: `The tiny-voice ${nth} sang.`, closingMotto: `In 2027, you'll teach a voice ${nth} to laugh.` });
    return new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 });
  });
});
afterAll(() => {
  process.chdir(start);
  delete process.env.HF_TOKEN2;
  delete process.env.HF_INFERENCE_BILL_TO;
});

describe("opening a Wrapped again", () => {
  it("shows the same words with a new repo, more likes and a wiped disk, and asks the model once", async () => {
    const first = await open();
    expect(first.source).toBe("ai");
    hub.repos = [model("tiny-voice", { likes: 80, downloads: 900 }), model("tiny-song")];
    expect(await open()).toEqual(first);
    await wipeDisk();
    expect(await open()).toEqual(first);
    expect(hub.asked).toBe(1);
  });

  it("puts every change on the wall: numbers, another persona, a deleted repo, and nothing when all is the same", async () => {
    const wall = () => hub.wall as GalleryRecordV2;
    await open();
    const first = { run: wall().run_id, png: hub.png, persona: wall().persona.huggy_id };
    expect(wall().stats.created.total).toBe(1);

    await open();
    expect([wall().run_id, hub.png]).toEqual([first.run, first.png]);

    hub.repos = [model("tiny-voice", { likes: 80 }), model("tiny-song")];
    await open();
    expect(wall()).toMatchObject({ stats: { created: { total: 2 }, likes_received: 81 } });
    expect(hub.png).toBe(first.png + 1);

    hub.collections = 3;
    await open();
    expect(wall().stats.collections).toBe(3);

    hub.repos = ["a", "b", "c"].map((n) => model(`robot-${n}`, { pipelineTag: "robotics", libraryName: "lerobot", tags: ["robotics", "lerobot"], likes: 9 }));
    await open();
    expect(wall().persona.huggy_id).not.toBe(first.persona);
    // The stand-in model always says "tiny-voice": look at everything but its lines.
    expect(JSON.stringify({ ...wall(), voice: null })).not.toContain("tiny-voice");
  });

  it("does not say the name of a repo that is gone", async () => {
    hub.repos.push(model("main-hit", { likes: 900 }));
    const first = await open();
    expect(first.words[2]).toContain("tiny-voice");
    hub.repos = [model("main-hit", { likes: 900 })];
    await wipeDisk();
    const again = await open();
    expect(again.words[2]).not.toContain("tiny-voice");
    expect(again.words[3]).toBe(first.words[3]);
    expect(hub.asked).toBe(1);
  });

  it("does not ask again for an organization opened from another time zone", async () => {
    await open("organization", "UTC");
    const asked = hub.asked;
    await open("organization", "Asia/Tokyo");
    await open("organization", "America/Lima");
    expect(hub.asked).toBe(asked);
  });

  it("stops asking after a few rewrites in a day", async () => {
    for (let i = 0; i < 12; i++) {
      hub.repos = [model(`hit-number-${i}`, { likes: 900 })];
      await open();
    }
    expect(hub.asked).toBeLessThanOrEqual(5);
  });
});
