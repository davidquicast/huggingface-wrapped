import { describe, expect, it } from "vitest";
import { newLoginState, openLoginState } from "@/infrastructure/auth/in-frame-login";
import { signMediaToken, verifyMediaToken } from "@/infrastructure/auth/media-token";
import { sealPayload } from "@/infrastructure/auth/session";

describe("in-frame sign-in state (no popup, no cookies)", () => {
  it("opens only with the nonce of the browser that started it", () => {
    const { state, nonce } = newLoginState({ verifier: "v123", redirectUri: "https://x.hf.space/api/auth/callback" });
    expect(openLoginState(state, nonce)?.verifier).toBe("v123");
    // A sign-in link started by someone else: the victim's browser has another or no nonce.
    expect(openLoginState(state, "someone-else")).toBeNull();
    expect(openLoginState(state, "")).toBeNull();
  });

  it("refuses tampered, foreign-purpose and expired states", () => {
    const { state, nonce } = newLoginState({ verifier: "v", redirectUri: "r" });
    expect(openLoginState(state.slice(0, -2) + "AA", nonce)).toBeNull();
    // A session or media seal is never accepted as a sign-in state.
    expect(openLoginState(sealPayload({ verifier: "v", nonceHash: "x", exp: Date.now() + 1e6 }), nonce)).toBeNull();
    const expired = sealPayload({ verifier: "v", redirectUri: "r", nonceHash: "x", exp: Date.now() - 1 }, "oauth-tx");
    expect(openLoginState(expired, nonce)).toBeNull();
  });
});

describe("signed wall image tokens", () => {
  it("only opens the image it was signed for", () => {
    const token = signMediaToken("user", "Alice-Dev");
    expect(verifyMediaToken(token, "user", "alice-dev")).toBe(true);
    expect(verifyMediaToken(token, "organization", "alice-dev")).toBe(false);
    expect(verifyMediaToken(token, "user", "bob")).toBe(false);
    expect(verifyMediaToken("garbage", "user", "alice-dev")).toBe(false);
    expect(verifyMediaToken(null, "user", "alice-dev")).toBe(false);
  });
});
