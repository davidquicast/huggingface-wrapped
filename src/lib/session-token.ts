/**
 * The session lives in this page's memory and nowhere else. Every visit asks
 * Hugging Face who is signed in there right now: with one click the first time,
 * and on its own (no screen) in a browser that has signed in before.
 * A session kept in the browser would still be the previous person's after
 * somebody switches accounts, or on a shared computer.
 *
 * The sign-in comes back through a page load (see in-frame-login.ts), so its
 * session waits in this tab's storage for that one load: it is read once and erased.
 */
const HANDOFF = "hfw26_session";
/** "Somebody signed in here before". It never says who. */
const RETURNING = "hfw26_returning";
let current: string | null = null;

/** Picks up the sign-in that just finished, if there is one. */
export function takeSessionToken(): string | null {
  try {
    // Older versions kept the session for hours in localStorage.
    window.localStorage.removeItem(HANDOFF);
    const fresh = window.sessionStorage.getItem(HANDOFF);
    window.sessionStorage.removeItem(HANDOFF);
    if (fresh) {
      current = fresh;
      window.localStorage.setItem(RETURNING, "1");
    }
  } catch {
    // Storage blocked: there is nothing to pick up.
  }
  return current;
}

export function clearSessionToken(): void {
  current = null;
  takeReturning();
}

/** True once per successful sign-in: the mark is used up, so a sign-in that fails is never retried in a loop. */
export function takeReturning(): boolean {
  try {
    const was = window.localStorage.getItem(RETURNING) !== null;
    window.localStorage.removeItem(RETURNING);
    return was;
  } catch {
    return false;
  }
}

/** fetch() for the app's own API, with the session attached. */
export function apiFetch(input: string, init: RequestInit = {}): Promise<Response> {
  if (!current) return fetch(input, { credentials: "same-origin", ...init });
  const headers = new Headers(init.headers);
  headers.set("x-wrapped-session", current);
  return fetch(input, { credentials: "same-origin", ...init, headers });
}
