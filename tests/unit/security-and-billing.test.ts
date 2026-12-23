import { afterEach, describe, expect, it, vi } from "vitest";
import {
  executeGenerateWrapped,
  ForbiddenWrappedAccessError,
} from "@/application/generate-wrapped";
import { computeAnalyticsSummary } from "@/domain/analytics";
import type { AuthSession, SourceEndpointHealth, WrappedProfile } from "@/domain/types";
import {
  generatePersonalizedNarrative,
  resetBillingVerificationCache,
  verifyInferenceBilling,
} from "@/infrastructure/ai/personalizer";
import { sealPayload, unsealPayload } from "@/infrastructure/auth/session";
import { extractHub2026Activity } from "@/infrastructure/hf-hub/client";

const SAMPLE_SESSION: AuthSession = {
  username: "alice-dev",
  displayName: "Alice Dev",
  authMethod: "hf_oauth",
  issuedAt: Date.now(),
  expiresAt: Date.now() + 60_000,
};

afterEach(() => {
  vi.restoreAllMocks();
  resetBillingVerificationCache();
  delete process.env.HF_TOKEN2;
});

describe("Security, Privacy & Billing Isolation", () => {
  it("blocks cross-user individual Wrapped attempts with ForbiddenWrappedAccessError", async () => {
    await expect(
      executeGenerateWrapped({
        session: SAMPLE_SESSION,
        mode: "individual",
        requestedUsername: "bob-other",
      }),
    ).rejects.toThrow(ForbiddenWrappedAccessError);
  });

  it("seals and verifies encrypted session payloads and rejects tampered tokens", () => {
    const sealed = sealPayload({ username: "alice-dev", exp: 9999999999999 });
    const ok = unsealPayload<{ username: string }>(sealed);
    expect(ok?.username).toBe("alice-dev");

    const tampered = `${sealed.slice(0, -3)}xxx`;
    expect(unsealPayload(tampered)).toBeNull();
  });

  it("never passes auth tokens or includes private repos when fetching an organization", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      // Security invariant: no Authorization header on org fetches
      expect(headers.Authorization).toBeUndefined();

      const u = String(url);
      if (u.includes("/api/organizations/acme-ai/overview")) {
        return new Response(
          JSON.stringify({
            name: "acme-ai",
            fullname: "Acme AI",
            numModels: 2,
            numDatasets: 0,
            numSpaces: 0,
            numFollowers: 50,
            numUsers: 4,
          }),
          { status: 200 },
        );
      }
      if (u.includes("/api/models?")) {
        return new Response(
          JSON.stringify([
            {
              id: "acme-ai/public-llm",
              createdAt: "2026-04-01T10:00:00Z",
              lastModified: "2026-04-01T10:00:00Z",
              likes: 15,
              downloads: 200,
              private: false,
            },
            {
              id: "acme-ai/secret-internal-model",
              createdAt: "2026-04-02T10:00:00Z",
              lastModified: "2026-04-02T10:00:00Z",
              likes: 0,
              downloads: 0,
              private: true,
            },
          ]),
          { status: 200 },
        );
      }
      // Public profile page (papers + articles): an empty but valid org page.
      if (u === "https://huggingface.co/acme-ai" || u === "https://huggingface.co/acme-ai/papers") {
        return new Response('<div data-target="OrgProfile" data-props="{&quot;orgPapers&quot;:[],&quot;blogPosts&quot;:[]}"></div>', { status: 200 });
      }
      return new Response(JSON.stringify([]), { status: 200 });
    });

    const bundle = await extractHub2026Activity({
      handle: "acme-ai",
      subjectType: "organization",
      includePrivateForOwner: true,
      ownerToken: "hf_must_never_be_used_for_orgs",
    });

    expect(fetchSpy).toHaveBeenCalled();
    expect(bundle.createdModels.map((m) => m.id)).toEqual(["acme-ai/public-llm"]);
  });

  it("accepts a fine-grained token by the permission it lists, and refuses one without it", async () => {
    process.env.HF_INFERENCE_BILL_TO = "acme-ai";
    const ask = async (scoped: unknown[], canPay?: boolean) => {
      resetBillingVerificationCache();
      vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
        new Response(JSON.stringify({ orgs: [{ name: "acme-ai", canPay }], auth: { accessToken: { fineGrained: { scoped } } } }), { status: 200 }));
      return (await verifyInferenceBilling("hf_limited")).ok;
    };
    const may = { entity: { name: "acme-ai" }, permissions: ["inference.serverless.write"] };
    expect(await ask([may])).toBe(true);
    expect(await ask([may], false)).toBe(false);
    expect(await ask([{ ...may, permissions: ["repo.write"] }], true)).toBe(false);
    expect(await ask([{ ...may, entity: { name: "someone-else" } }])).toBe(false);
  });

  it("refuses paid inference and falls back deterministically when the billing org canPay is false", async () => {
    process.env.HF_TOKEN2 = "hf_test_token_2";
    process.env.HF_INFERENCE_BILL_TO = "acme-ai";
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
      const u = String(url);
      if (u.includes("whoami-v2")) {
        return new Response(
          JSON.stringify({
            name: "test-user",
            orgs: [{ name: "acme-ai", canPay: false, roleInOrg: "read" }],
          }),
          { status: 200 },
        );
      }
      throw new Error(`Unexpected call to paid endpoint: ${u}`);
    });

    const billing = await verifyInferenceBilling(process.env.HF_TOKEN2);
    expect(billing.ok).toBe(false);

    const profile: WrappedProfile = {
      handle: "alice-dev",
      displayName: "Alice Dev",
      subjectType: "user",
      followers: 5,
      following: 2,
      orgMembersCount: null,
      lifetimeCounts: { models: 1, datasets: 0, spaces: 0, papers: 0 },
    };
    const health: SourceEndpointHealth[] = [
      { source: "overview", status: "ok", itemsFetched: 1, pagesFetched: 1, truncated: false },
    ];
    const analytics = computeAnalyticsSummary({
      profile,
      createdModels: [],
      createdDatasets: [],
      createdSpaces: [],
      maintainedRepos: [],
      likesGiven: [],
      papers: [],
      sourceHealth: health,
    });

    const narrative = await generatePersonalizedNarrative({ profile, analytics });
    expect(narrative.source).toBe("deterministic_fallback");
    // Only whoami-v2 called; router.huggingface.co was NEVER called
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("asks the model to shorten a long 2027 line and never cuts it", async () => {
    process.env.HF_TOKEN2 = "hf_valid_org_payer";
    process.env.HF_INFERENCE_BILL_TO = "acme-ai";
    const LONG = "In 2027, you'll hand a coding agent your messiest project, go to sleep, and wake up impressed.";
    const run = async (answers: string[]) => {
      resetBillingVerificationCache();
      const asked: string[] = [];
      vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
        if (String(url).includes("whoami-v2")) return new Response(JSON.stringify({ orgs: [{ name: "acme-ai", canPay: true }] }), { status: 200 });
        asked.push(String(init?.body));
        const closingMotto = answers[Math.min(asked.length, answers.length) - 1];
        const content = JSON.stringify({ archetypeTitle: "Quiet Signal Weaver", openingHook: "You kept the kettle on.", playfulNote: "Your GPU sends regards.", closingMotto });
        return new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 });
      });
      const profile: WrappedProfile = { handle: "alice-dev", displayName: "Alice", subjectType: "user", followers: 1, following: 1, orgMembersCount: null, lifetimeCounts: { models: 0, datasets: 0, spaces: 0, papers: 0 } };
      const analytics = computeAnalyticsSummary({ profile, createdModels: [], createdDatasets: [], createdSpaces: [], maintainedRepos: [], likesGiven: [], papers: [], sourceHealth: [] });
      const n = await generatePersonalizedNarrative({ profile, analytics });
      return { calls: asked.length, last: asked.at(-1)!, line: n.closingMotto };
    };
    const good = await run(["In 2027, you'll nap while an agent works."]);
    expect(good).toMatchObject({ calls: 1, line: "In 2027, you'll nap while an agent works." });
    const fixed = await run([LONG, "In 2027, you'll nap while an agent works."]);
    expect(fixed).toMatchObject({ calls: 2, line: "In 2027, you'll nap while an agent works." });
    expect(fixed.last).toContain("Write a new, shorter one");
    const never = await run([LONG]);
    expect(never.calls).toBe(2);
    expect(never.line.length).toBeLessThanOrEqual(70);
    expect(LONG.startsWith(never.line.slice(0, 25))).toBe(false);
  });

  it("sends X-HF-Bill-To from HF_INFERENCE_BILL_TO and sanitizes AI JSON when billing passes", async () => {
    process.env.HF_TOKEN2 = "hf_valid_org_payer";
    process.env.HF_INFERENCE_BILL_TO = "acme-ai";
    vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
      const u = String(url);
      if (u.includes("whoami-v2")) {
        return new Response(
          JSON.stringify({
            name: "alice-dev",
            orgs: [{ name: "acme-ai", canPay: true, roleInOrg: "admin" }],
          }),
          { status: 200 },
        );
      }
      if (u.includes("router.huggingface.co")) {
        const headers = (init?.headers ?? {}) as Record<string, string>;
        expect(headers["X-HF-Bill-To"]).toBe("acme-ai");
        expect(headers.Authorization).toBe("Bearer hf_valid_org_payer");
        // The model is told which official Huggy persona was picked, so its nickname riffs on it.
        const sent = JSON.parse(String(init?.body)) as { messages: Array<{ content: string }> };
        const userMsg = sent.messages.map((m) => m.content).join("\n");
        expect(userMsg).toContain('"huggyPersona":{"name":"The ');
        expect(userMsg).toContain("Never just repeat the huggyPersona name");

        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    archetypeTitle: "Multilingual Signal Weaver <script>",
                    archetypeSubtitle: "Crafting open safety bridges across ten scripts.",
                    archetypeEmblem: "loom",
                    openingHook: "You forged clean cross-lingual safety tools in 2026 so far.",
                    craftObservation: "Transformers and open MIT releases anchored your stack.",
                    hiddenDiscovery: "November sparked your densest release cluster.",
                    playfulNote: "Ten languages in one Space? Bold telemetry flex.",
                    closingMotto: "Ship openly into 2027.",
                    shareCaption: "My 2026 #HFWrapped2026: Multilingual Signal Weaver!",
                  }),
                },
              },
            ],
          }),
          { status: 200 },
        );
      }
      throw new Error(`Unexpected URL: ${u}`);
    });

    const profile: WrappedProfile = {
      handle: "alice-dev",
      displayName: "Alice Dev",
      subjectType: "user",
      followers: 10,
      following: 5,
      orgMembersCount: null,
      lifetimeCounts: { models: 1, datasets: 0, spaces: 0, papers: 0 },
    };
    const analytics = computeAnalyticsSummary({
      profile,
      createdModels: [],
      createdDatasets: [],
      createdSpaces: [],
      maintainedRepos: [],
      likesGiven: [],
      papers: [],
      sourceHealth: [],
    });

    const narrative = await generatePersonalizedNarrative({ profile, analytics });
    expect(narrative.source).toBe("ai");
    expect(narrative.billedTo).toBe("acme-ai");
    expect(narrative.archetypeTitle).not.toContain("<script>");
  });
});
