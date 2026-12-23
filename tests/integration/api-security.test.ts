import { describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({
    get: () => undefined,
  }),
}));

import { GET as healthGet } from "@/app/api/health/route";
import { GET as sessionGet } from "@/app/api/auth/session/route";
import { POST as wrappedPost } from "@/app/api/wrapped/route";
import {
  DELETE as shareCardDelete,
  GET as shareCardGet,
} from "@/app/api/wrapped/share-card/route";
import { createSessionSeal } from "@/infrastructure/auth/session";

describe("API Route Security & Privacy Boundaries", () => {
  it("blocks anonymous requests to /api/wrapped and /api/wrapped/share-card with 401", async () => {
    const req1 = new Request("http://localhost:7860/api/wrapped", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Sec-Fetch-Site": "same-origin" },
      body: JSON.stringify({ mode: "individual" }),
    });
    const res1 = await wrappedPost(req1);
    expect(res1.status).toBe(401);

    const req2 = new Request(
      "http://localhost:7860/api/wrapped/share-card?mode=individual",
    );
    const res2 = await shareCardGet(req2);
    expect(res2.status).toBe(401);

    const req3 = new Request("http://localhost:7860/api/wrapped/share-card", {
      method: "DELETE",
      headers: { "Content-Type": "application/json", "Sec-Fetch-Site": "same-origin" },
      body: JSON.stringify({ mode: "individual" }),
    });
    const res3 = await shareCardDelete(req3);
    expect(res3.status).toBe(401);
  });

  it("refuses cross-site and non-JSON state-changing requests (CSRF) with 403", async () => {
    const body = JSON.stringify({ mode: "individual" });
    const crossSite = await wrappedPost(
      new Request("http://localhost:7860/api/wrapped", { method: "POST", headers: { "Content-Type": "application/json", "Sec-Fetch-Site": "cross-site" }, body }),
    );
    expect(crossSite.status).toBe(403);
    const formPost = await wrappedPost(
      new Request("http://localhost:7860/api/wrapped", { method: "POST", headers: { "Content-Type": "text/plain", "Sec-Fetch-Site": "same-origin" }, body }),
    );
    expect(formPost.status).toBe(403);
    const foreignOrigin = await shareCardDelete(
      new Request("http://localhost:7860/api/wrapped/share-card", { method: "DELETE", headers: { "Content-Type": "application/json", Origin: "https://evil.example" }, body }),
    );
    expect(foreignOrigin.status).toBe(403);
  });

  it("returns unauthenticated session without exposing secrets", async () => {
    const res = await sessionGet();
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.authenticated).toBe(false);
    expect(JSON.stringify(body)).not.toContain("hf_");
  });

  it("health endpoint exposes status metadata without leaking HF_TOKEN or HF_TOKEN2", async () => {
    const res = await healthGet();
    expect(res.status).toBe(200);
    const jsonText = await res.text();
    expect(jsonText).toContain("inferenceEnabled");
    expect(jsonText).not.toContain("hf_");
  });

  it("rejects cross-user share-card access with 403 when authenticated via header seal", async () => {
    const { sealedToken } = createSessionSeal({
      username: "alice-owner",
      displayName: "Alice Owner",
      authMethod: "hf_token",
    });

    // Re-mock headers to pass X-Wrapped-Session for this request check
    const headersMod = await import("next/headers");
    vi.spyOn(headersMod, "headers").mockResolvedValueOnce(
      new Headers({ "x-wrapped-session": sealedToken }),
    );

    const req = new Request(
      "http://localhost:7860/api/wrapped/share-card?mode=individual&handle=bob-target",
    );
    const res = await shareCardGet(req);
    expect(res.status).toBe(403);
  });
});
