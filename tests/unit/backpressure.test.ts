import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { hubQuotaWait, noteRateLimit, observeHubQuota, resetHubQuota } from "@/infrastructure/hf-hub/quota";
import { Gate, ServerBusyError } from "@/infrastructure/runtime/gate";
import { configProblems } from "@/infrastructure/runtime/startup";
import { busyResponse } from "@/infrastructure/security/busy";
import { api, ApiError } from "@/lib/client-api";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  resetHubQuota();
});

describe("Gate", () => {
  const options = { concurrency: 3, maxQueue: 5, maxWaitMs: 1000, retryAfterSec: 9 };

  it("runs at most `concurrency` jobs, queues a few and refuses the rest at once", async () => {
    const gate = new Gate(options);
    let now = 0;
    let peak = 0;
    const job = async () => {
      peak = Math.max(peak, ++now);
      await new Promise((r) => setTimeout(r, 10));
      now -= 1;
    };
    const results = await Promise.allSettled(Array.from({ length: 20 }, () => gate.run(job)));
    expect(peak).toBe(3);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(8);
    expect(gate.stats).toEqual({ running: 0, waiting: 0 });
  });

  it("gives the slot back after an error and stops waiting after maxWaitMs", async () => {
    vi.useFakeTimers();
    const gate = new Gate({ ...options, concurrency: 1 });
    await expect(gate.run(async () => Promise.reject(new Error("x")))).rejects.toThrow("x");
    let free!: () => void;
    const long = gate.run(() => new Promise<void>((r) => (free = r)));
    const late = gate.run(async () => "late").catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(1001);
    expect(await late).toBeInstanceOf(ServerBusyError);
    free();
    await long;
    expect(await gate.run(async () => "ok")).toBe("ok");
  });
});

describe("Hub quota", () => {
  it("reads RateLimit headers, keeps the lowest count of a window and resets with it", () => {
    const t = 1_000_000;
    noteRateLimit('"api";r=40;t=100', t);
    noteRateLimit('"api";r=55;t=100', t + 10);
    expect(hubQuotaWait({ api: 50 }, t + 1000)).toBe(100);
    expect(hubQuotaWait({ api: 40, pages: 2 }, t)).toBe(0);
    expect(hubQuotaWait({ api: 50 }, t + 101_000)).toBe(0);
    noteRateLimit("garbage", t);
  });

  it("observes real fetch responses, but not those paid by another token", async () => {
    let left = 7;
    const server = http.createServer((_q, res) => res.setHeader("RateLimit", `"api";r=${left};t=60`).end("{}"));
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    observeHubQuota(origin);
    await (await fetch(`${origin}/x`, { headers: { Authorization: "Bearer hf_dataset" } })).text();
    expect(hubQuotaWait({ api: 10 })).toBe(0);
    await (await fetch(`${origin}/x`)).text();
    expect(hubQuotaWait({ api: 10 })).toBeGreaterThan(0);
    vi.stubEnv("HF_PUBLIC_READ_TOKEN", "hf_reader");
    left = 3;
    await (await fetch(`${origin}/x`, { headers: { Authorization: "Bearer hf_reader" } })).text();
    expect(hubQuotaWait({ api: 5 })).toBeGreaterThan(0);
    server.close();
  });
});

describe("busy answers", () => {
  it("are 503 with Retry-After, and the client comes back by itself", async () => {
    vi.useFakeTimers();
    const busy = () => busyResponse(new ServerBusyError(20))!;
    expect(busy().status).toBe(503);
    expect(busy().headers.get("Retry-After")).toBe("20");
    expect(busyResponse(new Error("x"))).toBeNull();
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementationOnce(async () => busy())
      .mockImplementationOnce(async () => busy())
      .mockImplementation(async () => Response.json({ id: "r" }));
    const waits: number[] = [];
    const done = api.generate({ mode: "individual" }, (s) => waits.push(s));
    await vi.advanceTimersByTimeAsync(65_000);
    expect((await done).id).toBe("r");
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(waits.every((s) => s >= 20 && s <= 30)).toBe(true);
  });

  it("other errors are shown at once", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => Response.json({ error: "nope" }, { status: 500 }));
    await expect(api.generate({ mode: "individual" })).rejects.toBeInstanceOf(ApiError);
  });
});

describe("start-up check", () => {
  it("refuses to run without a real session secret and names what is missing, never a value", () => {
    expect(configProblems({ SESSION_SECRET: "short" }).fatal).toHaveLength(1);
    const ok = configProblems({ OAUTH_CLIENT_ID: "id", OAUTH_CLIENT_SECRET: "s".repeat(36), HF_TOKEN: "hf_secretvalue", WRAPPED_PREVIEW: "true" });
    expect(ok.fatal).toEqual([]);
    expect(ok.warnings.join("\n")).toContain("WRAPPED_PREVIEW");
    expect(ok.warnings.join("\n")).not.toContain("hf_secretvalue");
  });
});
