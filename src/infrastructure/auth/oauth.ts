import crypto from "node:crypto";
import { HandleSchema } from "@/domain/schemas";
import { absoluteAvatar } from "@/infrastructure/hf-hub/avatar";

const HF_AUTHORIZE_URL = "https://huggingface.co/oauth/authorize";
const HF_TOKEN_URL = "https://huggingface.co/oauth/token";
const HF_USERINFO_URL = "https://huggingface.co/oauth/userinfo";
const HF_WHOAMI_URL = "https://huggingface.co/api/whoami-v2";

export interface OAuthConfig {
  enabled: boolean;
  clientId?: string;
  clientSecret?: string;
  scopes: string;
}

export function getOAuthConfig(): OAuthConfig {
  const clientId = process.env.OAUTH_CLIENT_ID?.trim();
  const clientSecret = process.env.OAUTH_CLIENT_SECRET?.trim();
  const scopes = process.env.OAUTH_SCOPES?.trim() || "openid profile";

  return {
    enabled: Boolean(clientId && clientSecret),
    clientId,
    clientSecret,
    scopes,
  };
}

export function resolvePublicOrigin(req: Request): string {
  const spaceHost = process.env.SPACE_HOST?.trim();
  const explicit = process.env.NEXT_PUBLIC_APP_URL?.trim();
  const forwarded = req.headers.get("x-forwarded-host") || req.headers.get("host");
  // On a Space the public host is known: a request naming any other host cannot
  // change the OAuth redirect or the origin check.
  const known = [spaceHost, explicit].filter((x): x is string => !!x).map((x) => x.replace(/^https?:\/\//, "").replace(/\/.*$/, ""));
  const host = spaceHost && forwarded && !known.includes(forwarded) ? known[0] : forwarded;
  const proto = req.headers.get("x-forwarded-proto") || "https";
  if (host) {
    const cleanProto =
      host.startsWith("localhost") || host.startsWith("127.0.0.1")
        ? "http"
        : proto.split(",")[0]?.trim() || "https";
    return `${cleanProto}://${host}`;
  }
  if (spaceHost) return `https://${spaceHost.replace(/^https?:\/\//, "").replace(/\/+$/, "")}`;
  if (explicit) return explicit.replace(/\/+$/, "");
  return new URL(req.url).origin;
}

export function generatePkcePair(): {
  verifier: string;
  challenge: string;
  state: string;
} {
  const verifier = crypto.randomBytes(32).toString("base64url");
  const challenge = crypto
    .createHash("sha256")
    .update(verifier)
    .digest("base64url");
  const state = crypto.randomBytes(24).toString("base64url");
  return { verifier, challenge, state };
}

export function buildAuthorizeUrl(params: {
  clientId: string;
  redirectUri: string;
  scopes: string;
  state: string;
  codeChallenge: string;
  /** Ask who is signed in without showing any screen: Hugging Face answers at once, with an error if it cannot. */
  silent?: boolean;
}): string {
  const url = new URL(HF_AUTHORIZE_URL);
  url.searchParams.set("client_id", params.clientId);
  url.searchParams.set("redirect_uri", params.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", params.scopes);
  url.searchParams.set("state", params.state);
  url.searchParams.set("code_challenge", params.codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  if (params.silent) url.searchParams.set("prompt", "none");
  return url.toString();
}

export async function exchangeOAuthCode(params: {
  code: string;
  codeVerifier: string;
  redirectUri: string;
  clientId: string;
  clientSecret: string;
}): Promise<{ accessToken: string }> {
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code: params.code,
    redirect_uri: params.redirectUri,
    code_verifier: params.codeVerifier,
    client_id: params.clientId,
    client_secret: params.clientSecret,
  });

  const res = await fetch(HF_TOKEN_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    },
    body: body.toString(),
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });

  if (!res.ok) throw new Error(`OAuth token exchange failed (${res.status})`);

  const data = (await res.json()) as { access_token?: string };
  if (!data.access_token) {
    throw new Error("OAuth response missing access_token");
  }
  return { accessToken: data.access_token };
}

export interface VerifiedHfUser {
  username: string;
  displayName: string;
  avatarUrl?: string;
}

export async function verifyOAuthUserInfo(
  accessToken: string,
): Promise<VerifiedHfUser> {
  const res = await fetch(HF_USERINFO_URL, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/json",
    },
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });

  if (!res.ok) {
    throw new Error(`Failed to fetch OAuth userinfo (${res.status})`);
  }

  const data = (await res.json()) as {
    preferred_username?: string;
    name?: string;
    picture?: string;
    sub?: string;
  };
  // Only the account's handle identifies it. `name` is free text anyone can set to someone else's handle.
  const username = data.preferred_username?.trim() ?? "";
  if (!HandleSchema.safeParse(username).success) throw new Error("OAuth userinfo response without a valid preferred_username");

  return {
    username,
    displayName: data.name?.trim() || username,
    avatarUrl: absoluteAvatar(data.picture),
  };
}

export async function verifyHfAccessToken(
  token: string,
): Promise<VerifiedHfUser> {
  const res = await fetch(HF_WHOAMI_URL, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
    },
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });

  if (!res.ok) {
    throw new Error("Invalid or expired Hugging Face token");
  }

  const data = (await res.json()) as {
    type?: string;
    name?: string;
    fullname?: string;
    avatarUrl?: string;
  };

  if (data.type !== "user" || !data.name) {
    throw new Error("Token must belong to an individual Hugging Face user account");
  }

  return {
    username: data.name,
    displayName: data.fullname?.trim() || data.name,
    avatarUrl: absoluteAvatar(data.avatarUrl),
  };
}
