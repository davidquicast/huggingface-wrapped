"use client";

import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/session-token";

/**
 * Client view of `GET /api/twin` (twin@5: a real, named Hub user). Every field
 * is validated before use: a malformed payload degrades to "no twin", never to
 * a broken slide. Only huggingface.co links and Hub avatar hosts are accepted.
 */
export interface TwinTag {
  kind: "task" | "lib" | "tag";
  name: string;
}

export type TwinKind = "model" | "dataset" | "space";

export interface TwinRepo {
  repoId: string;
  kind: TwinKind;
  url: string;
}

export interface TwinView {
  handle: string;
  displayName: string;
  avatarUrl: string | null;
  profileUrl: string;
  isPro: boolean;
  joinYear: number | null;
  followers: number | null;
  source: "wall" | "hub";
  basis: "both" | "likes" | "work";
  /** I am their twin too. */
  mutual: boolean;
  relation: { sharedOrg: string | null; youFollow: boolean; followsYou: boolean };
  sharedLikes: { count: number; top: TwinRepo[] };
  sharedTags: TwinTag[];
  year: { repos: number; reposCapped: boolean; mainKind: TwinKind | null; likes: number };
  startHere: (TwinRepo & { likes: number }) | null;
}

export type TwinState =
  | { status: "loading" }
  | { status: "ready"; twin: TwinView }
  | { status: "none"; reason: string };

const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const KIND = (v: unknown): TwinKind | null => (v === "model" || v === "dataset" || v === "space" ? v : null);
const HANDLE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,95}$/;
const REPO_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,95}\/[A-Za-z0-9][A-Za-z0-9._-]{0,95}$/;

function hubUrl(v: unknown): string | null {
  const s = str(v);
  return s && /^https:\/\/huggingface\.co\//.test(s) ? s : null;
}

function avatar(v: unknown): string | null {
  const s = str(v);
  if (!s) return null;
  try {
    const u = new URL(s);
    return u.protocol === "https:" && (u.hostname === "huggingface.co" || u.hostname.endsWith(".huggingface.co")) ? u.toString() : null;
  } catch {
    return null;
  }
}

function repo(v: unknown): TwinRepo | null {
  const o = obj(v);
  const repoId = str(o?.repoId);
  const kind = KIND(o?.kind);
  const url = hubUrl(o?.url);
  return repoId && REPO_ID.test(repoId) && kind && url ? { repoId, kind, url } : null;
}

function tag(v: unknown): TwinTag | null {
  const o = obj(v);
  const name = str(o?.name);
  const kind = o?.kind;
  if (!name || (kind !== "task" && kind !== "lib" && kind !== "tag")) return null;
  return { kind, name };
}

/** Validates a raw /api/twin body. */
export function parseTwinPayload(body: unknown): { twin: TwinView } | { reason: string } {
  const b = obj(body);
  if (!b) return { reason: "unavailable" };
  if (b.available !== true) return { reason: str(b.reason) ?? "unavailable" };
  const t = obj(b.twin);
  const p = obj(t?.person);
  const handle = str(p?.handle);
  const profileUrl = hubUrl(p?.profileUrl);
  if (!t || !p || !handle || !HANDLE.test(handle) || !profileUrl) return { reason: "unavailable" };
  const shared = obj(t.sharedLikes);
  const year = obj(t.year);
  const start = obj(t.startHere);
  const relation = obj(t.relation);
  const org = str(relation?.sharedOrg);
  const startRepo = repo(start);
  const view: TwinView = {
    handle,
    displayName: str(p.displayName) ?? handle,
    avatarUrl: avatar(p.avatarUrl),
    profileUrl,
    isPro: p.isPro === true,
    joinYear: num(p.joinYear),
    followers: num(p.followers),
    source: t.source === "wall" ? "wall" : "hub",
    basis: t.basis === "both" || t.basis === "likes" ? t.basis : "work",
    mutual: b.mutual === true,
    relation: { sharedOrg: org && HANDLE.test(org) ? org : null, youFollow: relation?.youFollow === true, followsYou: relation?.followsYou === true },
    sharedLikes: {
      count: Math.max(0, num(shared?.count) ?? 0),
      top: Array.isArray(shared?.top) ? (shared!.top as unknown[]).map(repo).filter((x): x is TwinRepo => !!x).slice(0, 3) : [],
    },
    sharedTags: Array.isArray(t.sharedTags) ? (t.sharedTags as unknown[]).map(tag).filter((x): x is TwinTag => !!x).slice(0, 3) : [],
    year: {
      repos: Math.max(0, num(year?.repos) ?? 0),
      reposCapped: year?.reposCapped === true,
      mainKind: KIND(year?.mainKind),
      likes: Math.max(0, num(year?.likes) ?? 0),
    },
    startHere: startRepo ? { ...startRepo, likes: Math.max(0, num(start?.likes) ?? 0) } : null,
  };
  // A twin needs evidence to show.
  if (view.sharedLikes.count === 0 && view.sharedTags.length === 0) return { reason: "unavailable" };
  return { twin: view };
}

/**
 * Fetches the Hub Twin once per story: the signed-in user's, or (test-only
 * preview mode) the previewed user's via `previewHandle`.
 */
export function useTwin(enabled: boolean, key: string, previewHandle?: string): TwinState {
  const [state, setState] = useState<TwinState>({ status: "loading" });
  useEffect(() => {
    if (!enabled) {
      setState({ status: "none", reason: "disabled" });
      return;
    }
    const ctrl = new AbortController();
    let alive = true;
    setState({ status: "loading" });
    // One computation takes up to ~28 s; a busy server (503) says when to ask again.
    const PATIENCE_MS = 150_000;
    const startedAt = Date.now();
    const timer = window.setTimeout(() => ctrl.abort(), PATIENCE_MS);
    let again = 0;
    const url = previewHandle ? `/api/twin?handle=${encodeURIComponent(previewHandle)}` : "/api/twin";
    const ask = async (): Promise<unknown> => {
      const r = await apiFetch(url, { cache: "no-store", signal: ctrl.signal });
      if (r.ok) return r.json();
      const pause = Math.min(60, Number(r.headers.get("retry-after")) || 20) * 1000 + Math.random() * 5000;
      if (r.status !== 503 || Date.now() - startedAt + pause > PATIENCE_MS) {
        return { available: false, reason: r.status === 401 ? "signed_out" : "unavailable" };
      }
      return new Promise((resolve, reject) => {
        again = window.setTimeout(() => ask().then(resolve, reject), pause);
      });
    };
    ask()
      .then((body) => {
        if (!alive) return;
        const parsed = parseTwinPayload(body);
        setState("twin" in parsed ? { status: "ready", twin: parsed.twin } : { status: "none", reason: parsed.reason });
      })
      .catch(() => {
        if (alive) setState({ status: "none", reason: "unavailable" });
      })
      .finally(() => window.clearTimeout(timer));
    return () => {
      alive = false;
      window.clearTimeout(timer);
      window.clearTimeout(again);
      ctrl.abort();
    };
  }, [enabled, key, previewHandle]);
  return state;
}
