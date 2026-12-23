import { afterEach, describe, expect, it, vi } from "vitest";
import { signMediaToken, verifyMediaToken } from "@/infrastructure/auth/media-token";
import { exchangeOAuthCode, resolvePublicOrigin, verifyOAuthUserInfo } from "@/infrastructure/auth/oauth";
import { fetchAvatarAsDataUri } from "@/infrastructure/render/share-card";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("OAuth identity", () => {
  it("never takes the display name (free text) for the account", async () => {
    vi.stubGlobal("fetch", async () => Response.json({ name: "ada", sub: "1" }));
    await expect(verifyOAuthUserInfo("t")).rejects.toThrow();
    vi.stubGlobal("fetch", async () => Response.json({ name: "ada", preferred_username: "mallory" }));
    expect((await verifyOAuthUserInfo("t")).username).toBe("mallory");
  });

  it("does not repeat the provider's answer in errors", async () => {
    vi.stubGlobal("fetch", async () => new Response("client_secret=abc", { status: 400 }));
    await expect(exchangeOAuthCode({ code: "c", codeVerifier: "v", redirectUri: "r", clientId: "i", clientSecret: "s" })).rejects.toThrow(/^OAuth token exchange failed \(400\)$/);
  });

  it("on a Space, a request naming another host cannot change the redirect", () => {
    vi.stubEnv("SPACE_HOST", "hf-wrapped-2026.hf.space");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "");
    const origin = (host: string) => resolvePublicOrigin(new Request("http://10.0.0.1/", { headers: { "x-forwarded-host": host, "x-forwarded-proto": "https" } }));
    expect(origin("evil.example")).toBe("https://hf-wrapped-2026.hf.space");
    expect(origin("hf-wrapped-2026.hf.space")).toBe("https://hf-wrapped-2026.hf.space");
  });
});

describe("wall image tokens", () => {
  it("stay the same within the hour (browser cache) and expire", () => {
    const t = Date.parse("2026-12-20T10:05:00Z");
    const token = signMediaToken("user", "Alice", t);
    expect(signMediaToken("user", "alice", t + 50 * 60_000)).toBe(token);
    expect(verifyMediaToken(token, "user", "alice", t + 2 * 3_600_000)).toBe(true);
    expect(verifyMediaToken(token, "user", "alice", t + 3 * 3_600_000)).toBe(false);
    const later = `${(Number.parseInt(token.split(".")[0]!, 36) + 9).toString(36)}.${token.split(".")[1]}`;
    expect(verifyMediaToken(later, "user", "alice", t)).toBe(false);
  });
});

describe("avatar fetch (SSRF)", () => {
  it("only talks to Hub hosts, also after a redirect, and stops at the size limit", async () => {
    const asked: string[] = [];
    let reply = () => new Response(null, { status: 302, headers: { Location: "http://169.254.169.254/latest" } });
    vi.stubGlobal("fetch", async (u: URL) => {
      asked.push(String(u));
      return reply();
    });
    expect(await fetchAvatarAsDataUri("https://evil.example/a.png")).toBeNull();
    expect(await fetchAvatarAsDataUri("https://huggingface.co:8443/a.png")).toBeNull();
    expect(asked).toEqual([]);
    expect(await fetchAvatarAsDataUri("https://huggingface.co/avatars/a.svg")).toBeNull();
    expect(asked).toEqual(["https://huggingface.co/avatars/a.svg"]);
    let pulled = 0;
    reply = () =>
      new Response(
        new ReadableStream({
          pull(c) {
            pulled += 1;
            c.enqueue(new Uint8Array(1_000_000));
          },
        }),
      );
    expect(await fetchAvatarAsDataUri("https://huggingface.co/avatars/a.svg")).toBeNull();
    expect(pulled).toBeLessThan(8);
  });
});
