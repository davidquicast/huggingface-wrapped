import { clientIp } from "./rate-limit";

/**
 * Test-only "preview any handle" mode: generate the Wrapped of any public user
 * or organization without being that person.
 *
 * Off unless WRAPPED_PREVIEW=true. Even when on:
 *  - in a production build it also requires a signed-in user listed in
 *    WRAPPED_PREVIEW_USERS (comma-separated Hub usernames), so a flag left on
 *    by mistake opens nothing to anonymous visitors or to other users;
 *  - previews never write to the app dataset (no wall card, no record);
 *  - only public Hub data is read, exactly as for a normal Wrapped;
 *  - requests are rate limited per signed-in user or per client address.
 * Never set WRAPPED_PREVIEW on a public deployment.
 */
export function previewFlagOn(): boolean {
  return process.env.WRAPPED_PREVIEW === "true";
}

/** `username`: the signed-in user, or null. */
export function previewAllowed(username: string | null | undefined): boolean {
  if (!previewFlagOn()) return false;
  if (process.env.NODE_ENV !== "production") return true;
  if (!username) return false;
  const allowed = (process.env.WRAPPED_PREVIEW_USERS ?? "")
    .split(",")
    .map((u) => u.trim().toLowerCase())
    .filter(Boolean);
  return allowed.includes(username.toLowerCase());
}

/** Rate-limit key for a preview request: the user when signed in, else the client address. */
export function previewRateKey(req: Request, username: string | null): string {
  if (username) return `preview:u:${username.toLowerCase()}`;
  return `preview:ip:${clientIp(req)}`;
}
