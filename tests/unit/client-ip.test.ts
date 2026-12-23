import { afterEach, describe, expect, it, vi } from "vitest";
import { clientIp } from "@/infrastructure/security/rate-limit";

const req = (xff: string) => new Request("http://x/", { headers: { "x-forwarded-for": xff } });

describe("clientIp", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("on a Space, trusts the address the platform proxy appends (a forged prefix is ignored)", () => {
    vi.stubEnv("SPACE_ID", "owner/space");
    vi.stubEnv("TRUSTED_PROXY_HOPS", "");
    expect(clientIp(req("203.0.113.9, 198.51.100.7"))).toBe("198.51.100.7");
    expect(clientIp(req("198.51.100.7"))).toBe("198.51.100.7");
  });

  it("elsewhere, without configuration, uses the leftmost entry", () => {
    vi.stubEnv("SPACE_ID", "");
    vi.stubEnv("TRUSTED_PROXY_HOPS", "");
    expect(clientIp(req("203.0.113.9, 198.51.100.7"))).toBe("203.0.113.9");
  });

  it("honours an explicit hop count", () => {
    vi.stubEnv("TRUSTED_PROXY_HOPS", "2");
    expect(clientIp(req("203.0.113.9, 198.51.100.7, 10.0.0.1"))).toBe("198.51.100.7");
  });
});
