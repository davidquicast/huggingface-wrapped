/**
 * Session for the app when it runs inside the Hugging Face page, where cookies
 * of the iframe are often blocked. The sealed session is kept in this origin's
 * storage and sent as a header on every API call (the server accepts either).
 */
const KEY = "hfw26_session";

export function getSessionToken(): string | null {
  try {
    return window.localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function setSessionToken(token: string | null): void {
  try {
    if (token) window.localStorage.setItem(KEY, token);
    else window.localStorage.removeItem(KEY);
  } catch {
    // Storage unavailable (private mode): the cookie session still works where allowed.
  }
}

/** fetch() for the app's own API, with the stored session attached. */
export function apiFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const token = getSessionToken();
  if (!token) return fetch(input, { credentials: "same-origin", ...init });
  const headers = new Headers(init.headers);
  headers.set("x-wrapped-session", token);
  return fetch(input, { credentials: "same-origin", ...init, headers });
}
