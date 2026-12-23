import { describe, expect, it } from "vitest";
import { computeTwinPayload, type TwinMe } from "@/application/hub-twin";
import { fetchAuthorRepos2026, fetchFollows, HubBudget } from "@/infrastructure/hf-hub/twin-sources";

const budget = (reply: (url: string, n: number) => Response) => {
  let n = 0;
  return new HubBudget({ maxRequests: 90, fetchImpl: (async (u: RequestInfo | URL) => reply(String(u), n++)) as typeof fetch });
};
const me: TwinMe = { handle: "me", taste: null, orgs: [], repos2026: 0, reuploadShare: 0, mainKind: null, fingerprint: "f" };

describe("twin sources", () => {
  it("reads every page of the follow list (mutual follows are never a twin)", async () => {
    const b = budget((url) =>
      url.includes("cursor=2")
        ? Response.json([{ user: "Late" }])
        : Response.json([{ user: "early" }], { headers: { Link: '<https://huggingface.co/api/users/me/following?cursor=2>; rel="next"' } }),
    );
    expect(await fetchFollows(b, "me", "following")).toEqual({ handles: ["early", "late"], complete: true });
  });

  it("stops asking after a 429 and never calls that 'no match'", async () => {
    const b = budget((url) =>
      url.endsWith("/likes") ? Response.json([{ createdAt: "2026-05-01T00:00:00Z", repo: { name: "a/b", type: "model" } }]) : url.endsWith("/following") ? Response.json([]) : new Response("", { status: 429 }),
    );
    const { payload, debug } = await computeTwinPayload({ me, wall: [{ handle: "x", taste: null as never }], budget: b });
    expect(payload).toEqual({ available: false, reason: "unavailable" });
    expect(debug.requests).toBeLessThanOrEqual(4);
  });

  it("does not guess when the follow list is missing", async () => {
    const b = budget((url) => (url.endsWith("/following") ? new Response("", { status: 500 }) : Response.json([])));
    expect((await computeTwinPayload({ me, wall: [], budget: b })).payload).toEqual({ available: false, reason: "unavailable" });
  });

  it("tells 'made nothing' from 'no answer', and marks a full 2026 page as capped", async () => {
    expect(await fetchAuthorRepos2026(budget(() => new Response("", { status: 500 })), "model", "a")).toBeNull();
    const full = Array.from({ length: 100 }, (_, i) => ({ id: i ? `a/r${i}` : "a/README", createdAt: "2026-03-01T00:00:00Z" }));
    const r = await fetchAuthorRepos2026(budget(() => Response.json(full)), "space", "a");
    expect(r).toMatchObject({ capped: true });
    expect(r!.repos).toHaveLength(99);
  });
});
