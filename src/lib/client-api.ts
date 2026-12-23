import type { ShareCardFormat, WrappedReport } from "@/domain/types";
import { apiFetch, clearSessionToken } from "./session-token";

export interface SessionUser {
  username: string;
  displayName: string;
  avatarUrl?: string;
  authMethod: "hf_oauth" | "hf_token";
}

export interface MeInfo {
  username: string;
  displayName: string;
  avatarUrl?: string;
  isPro: boolean;
  orgs: Array<{ name: string; fullname: string; avatarUrl?: string }>;
}

export interface GalleryItem {
  username: string;
  kind: "user" | "organization";
  imageUrl: string;
  /** Small WebP for tiles; imageUrl is the full PNG. */
  thumbUrl: string;
  isYou: boolean;
}

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    /** Set when the server is at capacity: retry after this many seconds. */
    public retryAfterSec?: number,
  ) {
    super(message);
  }
}

async function json<T>(res: Response): Promise<T> {
  const body = (await res.json().catch(() => ({}))) as { error?: string; code?: string; retryAfterSec?: number } & T;
  if (!res.ok) throw new ApiError(body.error || `Request failed (${res.status})`, res.status, body.code === "busy" ? (body.retryAfterSec ?? 15) : undefined);
  return body;
}

/** The Hub quota resets every 5 minutes: worth waiting for one full window, not more. */
const BUSY_PATIENCE_MS = 6 * 60_000;

/**
 * Repeats a request the server refused at capacity, when it said to come back.
 * `onWait` tells the screen how long this pause is. Everything else throws at once.
 */
async function whenFree<T>(call: () => Promise<T>, onWait?: (seconds: number) => void): Promise<T> {
  const giveUpAt = Date.now() + BUSY_PATIENCE_MS;
  for (;;) {
    try {
      return await call();
    } catch (e) {
      const after = e instanceof ApiError ? e.retryAfterSec : undefined;
      if (after === undefined) throw e;
      // Spread out, so everyone refused together does not come back together.
      const pause = Math.round(after * 1000 + Math.random() * 10_000);
      if (Date.now() + pause > giveUpAt) throw e;
      onWait?.(Math.ceil(pause / 1000));
      await new Promise((r) => setTimeout(r, pause));
    }
  }
}

function viewerTimeZone(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
  } catch {
    return undefined;
  }
}

export const api = {
  me: () => apiFetch("/api/me", { cache: "no-store" }).then((r) => json<MeInfo>(r)),

  /** One page of the wall (newest first, own card on top; at most 300). `total` counts every match. */
  gallery: (params: { offset?: number; limit?: number; kind?: "user" | "organization"; q?: string } = {}) => {
    const q = new URLSearchParams(Object.entries(params).flatMap(([k, v]) => (v === undefined || v === "" ? [] : [[k, String(v)]])));
    return apiFetch(`/api/gallery${q.size ? `?${q}` : ""}`, { cache: "no-store" }).then((r) =>
      json<{ items: GalleryItem[]; total: number; nextOffset: number | null }>(r),
    );
  },

  generate: (params: { mode: "individual" | "organization"; organizationHandle?: string; forceRefresh?: boolean }, onWait?: (seconds: number) => void) =>
    whenFree(
      () =>
        apiFetch("/api/wrapped", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...params, timeZone: viewerTimeZone() }),
        }).then((r) => json<WrappedReport>(r)),
      onWait,
    ),

  /** Test-only: any public user's or org's Wrapped (404 unless the server enables preview mode). */
  preview: (params: { kind: "user" | "organization"; handle: string; forceRefresh?: boolean }) =>
    apiFetch("/api/preview", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...params, timeZone: viewerTimeZone() }),
    }).then((r) => json<WrappedReport>(r)),

  cardUrl: (report: WrappedReport, format: ShareCardFormat, download = false) => {
    const q = new URLSearchParams({
      mode: report.subjectType === "organization" ? "organization" : "individual",
      format,
      ...(report.subjectType === "organization" || report.preview ? { handle: report.profile.handle } : {}),
      ...(report.preview ? { preview: "1" } : {}),
      ...(download ? { download: "1" } : {}),
      v: report.sourceFingerprint.slice(0, 10),
    });
    return `/api/wrapped/share-card?${q.toString()}`;
  },

  removeCard: (report: WrappedReport) =>
    apiFetch("/api/wrapped/share-card", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: report.subjectType === "organization" ? "organization" : "individual",
        organizationHandle: report.subjectType === "organization" ? report.profile.handle : undefined,
      }),
    }).then((r) => json<{ ok: boolean; error?: string }>(r)),

  logout: async () => {
    await apiFetch("/api/auth/logout", { method: "POST" }).catch(() => undefined);
    clearSessionToken();
  },

  session: () =>
    apiFetch("/api/auth/session", { cache: "no-store" }).then((r) =>
      json<{ authenticated: boolean; user: SessionUser | null }>(r),
    ),

  /** The rendered card as a blob (the share-card route needs the session header). */
  cardBlob: async (report: WrappedReport, format: ShareCardFormat) => {
    const res = await apiFetch(api.cardUrl(report, format));
    if (!res.ok) throw new ApiError("Could not render the image. Try again.", res.status);
    return res.blob();
  },
};

/**
 * Sign-in that stays inside the Space page: this frame goes to Hugging Face's
 * sign-in and comes back (see in-frame-login.ts on the server). No popup.
 * `silent` shows no screen: it only works for somebody signed in to Hugging Face who already accepted the app.
 */
export async function startSignIn(silent = false): Promise<void> {
  const res = await fetch(`/api/auth/start${silent ? "?silent=1" : ""}`, { method: "POST", cache: "no-store", credentials: "same-origin", signal: AbortSignal.timeout(10_000) });
  const body = await json<{ url: string; nonce: string }>(res);
  try {
    window.sessionStorage.setItem("hfw26_login_nonce", body.nonce);
  } catch {
    throw new ApiError("This browser blocks storage for the app, so sign-in cannot finish here.", 400);
  }
  if (silent) window.location.replace(body.url);
  else window.location.assign(body.url);
}

