import { beforeEach, describe, expect, it, vi } from "vitest";

const sent = vi.hoisted(() => ({ header: null as string | null, cookie: null as string | null }));
vi.mock("next/headers", () => ({
  headers: async () => ({ get: (k: string) => (k === "x-wrapped-session" ? sent.header : null) }),
  cookies: async () => ({ get: () => (sent.cookie ? { value: sent.cookie } : undefined) }),
}));

import { buildAuthorizeUrl } from "@/infrastructure/auth/oauth";
import { createSessionSeal, destroyServerSession, readServerSession } from "@/infrastructure/auth/session";

const store = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
};
const seal = (username: string) => createSessionSeal({ username, displayName: username, authMethod: "hf_oauth" }).sealedToken;

describe("a session belongs to one visit", () => {
  beforeEach(() => {
    vi.resetModules();
    Object.assign(sent, { header: null, cookie: null });
    vi.stubGlobal("window", { localStorage: store(), sessionStorage: store() });
  });

  it("starts signed out after the page closes, even in the same tab", async () => {
    window.sessionStorage.setItem("hfw26_session", "seal-of-ana");
    const visit = await import("@/lib/session-token");
    expect(visit.takeSessionToken()).toBe("seal-of-ana");
    expect(visit.takeSessionToken()).toBe("seal-of-ana"); // still signed in while the page is open
    vi.resetModules(); // the page is loaded again
    expect((await import("@/lib/session-token")).takeSessionToken()).toBeNull();
  });

  it("erases and never uses a session kept by an older version", async () => {
    window.localStorage.setItem("hfw26_session", "seal-of-ana");
    expect((await import("@/lib/session-token")).takeSessionToken()).toBeNull();
    expect(window.localStorage.getItem("hfw26_session")).toBeNull();
  });

  it("remembers only that somebody signed in, once, and forgets it at sign-out", async () => {
    const visit = await import("@/lib/session-token");
    expect(visit.takeReturning()).toBe(false); // a new visitor sees the button
    window.sessionStorage.setItem("hfw26_session", "seal-of-ana");
    visit.takeSessionToken();
    expect(window.localStorage.getItem("hfw26_returning")).toBe("1"); // no name, no session
    expect(visit.takeReturning()).toBe(true);
    expect(visit.takeReturning()).toBe(false); // a silent sign-in that fails is not tried again
    window.sessionStorage.setItem("hfw26_session", "seal-of-ana");
    visit.takeSessionToken();
    visit.clearSessionToken();
    expect(visit.takeReturning()).toBe(false);
  });

  it("asks without a screen only when told to", () => {
    const ask = (silent?: boolean) => new URL(buildAuthorizeUrl({ clientId: "c", redirectUri: "r", scopes: "openid", state: "s", codeChallenge: "x", silent })).searchParams.get("prompt");
    expect(ask(true)).toBe("none");
    expect(ask()).toBeNull();
  });

  it("ignores cookies on the server and stops a signed-out session", async () => {
    sent.cookie = seal("ana");
    expect(await readServerSession()).toBeNull();
    sent.header = seal("bea");
    expect((await readServerSession())?.session.username).toBe("bea");
    await destroyServerSession();
    expect(await readServerSession()).toBeNull();
  });
});
