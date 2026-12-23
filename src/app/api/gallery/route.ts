import { NextResponse } from "next/server";
import { readServerSession } from "@/infrastructure/auth/session";
import { signMediaToken } from "@/infrastructure/auth/media-token";
import { listGalleryEntries } from "@/infrastructure/dataset/gallery-client";

const MAX_PAGE = 300;

/**
 * Community wall: everyone who generated a Wrapped and still has a card, newest
 * first. The caller's own card opens the first page. Query: `limit` (max 300),
 * `offset`, `kind` (user | organization), `q` (part of a username).
 * `total` counts all matches; `nextOffset` is null on the last page.
 */
export async function GET(req: Request) {
  const s = await readServerSession();
  if (!s) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

  const p = new URL(req.url).searchParams;
  const int = (name: string, fallback: number, max: number) => {
    const n = Number(p.get(name) ?? fallback);
    return Number.isInteger(n) && n >= 0 ? Math.min(n, max) : fallback;
  };
  const limit = Math.max(1, int("limit", MAX_PAGE, MAX_PAGE));
  const offset = int("offset", 0, Number.MAX_SAFE_INTEGER);
  const kind = p.get("kind");
  const q = (p.get("q") ?? "").trim().replace(/^@/, "").toLowerCase().slice(0, 64);

  let entries;
  try {
    entries = await listGalleryEntries();
  } catch (err) {
    console.error("[gallery] Wall unavailable:", (err as Error).name);
    return NextResponse.json({ error: "The community wall is not answering. Please try again in a moment." }, { status: 503, headers: { "Retry-After": "15" } });
  }

  const me = s.session.username.toLowerCase();
  const isYou = (e: (typeof entries)[number]) => e.kind === "user" && e.username.toLowerCase() === me;
  const matches = entries.filter((e) => (kind !== "user" && kind !== "organization" ? true : e.kind === kind) && (!q || e.username.toLowerCase().includes(q)));
  const mine = matches.findIndex(isYou);
  if (mine > 0) matches.unshift(...matches.splice(mine, 1));
  const page = matches.slice(offset, offset + limit);

  return NextResponse.json(
    {
      items: page.map((e) => ({ username: e.username, kind: e.kind, ...imageUrls(e.kind, e.username, e.version), isYou: isYou(e) })),
      total: matches.length,
      nextOffset: offset + page.length < matches.length ? offset + page.length : null,
    },
    { headers: { "Cache-Control": "private, max-age=30" } },
  );
}

function imageUrls(kind: string, username: string, version: string) {
  const base = `/api/gallery/${kind}/${encodeURIComponent(username)}?v=${version}&t=${signMediaToken(kind, username)}`;
  return { imageUrl: base, thumbUrl: `${base}&w=480` };
}
