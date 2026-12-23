"use client";

/* eslint-disable @next/next/no-img-element -- images are proxied PNGs from the dataset */
import gsap from "gsap";
import { useGSAP } from "@gsap/react";
import { ArrowLeft, Search } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { HUGGIES } from "@/domain/huggy-catalog";
import { PALETTES } from "@/design/tokens";
import { api, type GalleryItem } from "@/lib/client-api";
import { Aura } from "@/components/ui/Aura";
import { Tilt } from "@/components/ui/motion";
import { HuggyImg, Spinner } from "@/components/ui/primitives";
import { Lightbox } from "./CommunityWall";

gsap.registerPlugin(useGSAP);

/** Cards asked from the server per step. */
const PAGE = 40;

type Filter = "all" | "user" | "organization";
interface Wall {
  items: GalleryItem[];
  total: number;
  next: number | null;
}

const keyOf = (i: { kind: string; username: string }) => `${i.kind}:${i.username.toLowerCase()}`;

/** The whole wall, loaded a page at a time; filter and search run on the server. */
export function GalleryScreen({
  focus = null,
  back,
}: {
  /** A card to put first and mark (opened from a story's finale). */
  focus?: { username: string; kind: "user" | "organization" } | null;
  /** The way back to the Wrapped that is still open. */
  back?: { label: string; go: () => void };
}) {
  const isFocus = (i: GalleryItem) => !!focus && keyOf(i) === keyOf(focus);
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [wall, setWall] = useState<Wall | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [openIdx, setOpenIdx] = useState<number | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const moreRef = useRef<HTMLDivElement>(null);
  const [moreFailed, setMoreFailed] = useState(false);
  const loadingMore = useRef(false);
  /** Filter and search on screen: a page that arrives for older ones is dropped. */
  const latest = useRef("all|");
  const q = query.trim();

  // First page. A new filter or search replaces it; a late answer to an old one is dropped.
  useEffect(() => {
    let live = true;
    const t = window.setTimeout(
      async () => {
        const kind = filter === "all" ? undefined : filter;
        try {
          const page = await api.gallery({ limit: PAGE, kind, q });
          let items = page.items;
          if (focus && !q && (!kind || kind === focus.kind)) {
            const mine = items.find(isFocus) ?? (await api.gallery({ limit: PAGE, kind: focus.kind, q: focus.username }).then((r) => r.items.find(isFocus)).catch(() => undefined));
            if (mine) items = [mine, ...items.filter((i) => !isFocus(i))];
          }
          if (!live) return;
          setWall({ items, total: page.total, next: page.nextOffset });
          setError(null);
          setMoreFailed(false);
        } catch (e) {
          if (live) setError((e as Error).message);
        }
      },
      q ? 250 : 0,
    );
    return () => {
      live = false;
      window.clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter, q, focus, attempt]);

  // Next page: near the end of the scroll, or past the last loaded card in the viewer.
  const loadMore = useCallback(async () => {
    const offset = wall?.next;
    if (offset == null || loadingMore.current) return;
    loadingMore.current = true;
    setMoreFailed(false);
    const isCurrent = () => latest.current === `${filter}|${q}`;
    try {
      const r = await api.gallery({ limit: PAGE, offset, kind: filter === "all" ? undefined : filter, q });
      if (!isCurrent()) return;
      setWall((w) => {
        if (!w) return w;
        const have = new Set(w.items.map(keyOf)); // new cards shift the pages: never repeat one
        return { items: [...w.items, ...r.items.filter((i) => !have.has(keyOf(i)))], total: r.total, next: r.nextOffset };
      });
    } catch {
      if (isCurrent()) setMoreFailed(true);
    } finally {
      loadingMore.current = false;
    }
  }, [wall, filter, q]);

  useEffect(() => {
    latest.current = `${filter}|${q}`;
  }, [filter, q]);

  useEffect(() => {
    const el = moreRef.current;
    if (!el || wall?.next == null || moreFailed) return;
    const io = new IntersectionObserver(([e]) => e?.isIntersecting && void loadMore(), { rootMargin: "600px" });
    io.observe(el);
    return () => io.disconnect();
  }, [wall, moreFailed, loadMore]);

  const list = wall?.items ?? [];
  const loaded = wall !== null;

  useGSAP(
    () => {
      if (!loaded) return;
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        gsap.from(gsap.utils.toArray<HTMLElement>(".js-card").slice(0, 15), { y: 50, opacity: 0, rotate: () => gsap.utils.random(-5, 5), stagger: 0.05, duration: 0.8, ease: "back.out(1.4)", clearProps: "transform,opacity" });
      });
      return () => mm.revert();
    },
    { scope: ref, dependencies: [loaded, filter], revertOnUpdate: true },
  );

  return (
    <div ref={ref} className="relative isolate min-h-[calc(100dvh-var(--topbar-h))]">
      <Aura palette={PALETTES.lilac} className="-z-10 fixed" />
      <div className="mx-auto max-w-[1440px] px-[var(--gutter)] py-10">
        {back && (
          <button type="button" className="ghost sticky top-[calc(var(--topbar-h)+8px)] z-30 mb-6 max-w-full !bg-[#1c1436]" onClick={back.go}>
            <ArrowLeft size={16} strokeWidth={2.5} className="shrink-0" /> <span className="truncate">{back.label}</span>
          </button>
        )}
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div>
            <p className="label mb-3 text-white/55">The community wall</p>
            <h1 className="display text-[clamp(44px,6vw,96px)]">
              {wall ? wall.total.toLocaleString("en-US") : "…"} <span className="serif text-hug">{q ? "found" : "unwrapped"}</span>
            </h1>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {(["all", "user", "organization"] as const).map((f) => (
              <button key={f} type="button" className="ghost" aria-pressed={filter === f} onClick={() => setFilter(f)}>
                {f === "all" ? "Everyone" : f === "user" ? "People" : "Organizations"}
              </button>
            ))}
            <label className="flex h-10 items-center gap-2 rounded-full border border-white/15 bg-[#1c1436] px-4 focus-within:border-hug">
              <Search size={15} className="opacity-60" />
              <span className="sr-only">Search by username</span>
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Find someone"
                className="w-36 bg-transparent text-[15px] !outline-none placeholder:text-white/35"
              />
            </label>
          </div>
        </div>

        {error && (
          <div role="alert" className="mt-10 flex flex-wrap items-center gap-4 text-lg">
            {error}
            <button type="button" className="ghost" onClick={() => setAttempt((n) => n + 1)}>
              Try again
            </button>
          </div>
        )}
        {!wall && !error && (
          <p className="mt-16 flex items-center gap-3 text-lg">
            <Spinner /> Loading the wall
          </p>
        )}
        {wall && !error && list.length === 0 && (
          <div className="mt-16 flex flex-col items-center gap-4 text-center">
            <HuggyImg asset={HUGGIES.explorer} className="w-40" />
            <p className="text-xl font-semibold">{q ? "Nobody here by that name yet." : "No cards here yet. Yours could be the first."}</p>
          </div>
        )}

        <div className="mt-10 grid grid-cols-2 gap-[clamp(12px,1.6vw,22px)] sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {list.map((it, i) => (
            <button key={`${it.kind}:${it.username}`} type="button" className="js-card wall-cell group text-left" onClick={() => setOpenIdx(i)}>
              <Tilt className={`aspect-[4/5] rounded-[18px]${isFocus(it) ? " outline outline-2 outline-offset-4 outline-hug" : ""}`} max={14}>
                <img
                  src={it.thumbUrl}
                  alt={`@${it.username}'s card`}
                  loading="lazy"
                  decoding="async"
                  className="h-full w-full rounded-[18px] object-cover ring-1 ring-white/10"
                />
              </Tilt>
              <p className="mt-2.5 flex items-center gap-2 text-[15px] font-semibold">
                <span className="truncate" title={it.username}>@{it.username}</span>
                {it.isYou && <span className="label rounded bg-hug px-1.5 py-0.5 text-[9px] text-ink">You</span>}
                {isFocus(it) && !it.isYou && <span className="label rounded bg-hug px-1.5 py-0.5 text-[9px] text-ink">Just unwrapped</span>}
                {it.kind === "organization" && <span className="label text-[9px] text-white/50">Org</span>}
              </p>
            </button>
          ))}
        </div>
        <div ref={moreRef} className="mt-8 flex min-h-10 items-center justify-center gap-4">
          {wall?.next != null &&
            (moreFailed ? (
              <>
                <span role="alert">The next cards did not load.</span>
                <button type="button" className="ghost" onClick={() => void loadMore()}>
                  Try again
                </button>
              </>
            ) : (
              <Spinner />
            ))}
        </div>
      </div>
      {openIdx !== null && list[openIdx] && (
        <Lightbox
          item={list[openIdx]!}
          onClose={() => setOpenIdx(null)}
          onPrev={() => setOpenIdx((i) => ((i ?? 0) - 1 + list.length) % list.length)}
          onNext={() => {
            const next = openIdx + 1;
            if (next >= list.length - 5) void loadMore();
            if (next < list.length) setOpenIdx(next);
            else if (wall?.next == null) setOpenIdx(0);
          }}
        />
      )}
    </div>
  );
}
