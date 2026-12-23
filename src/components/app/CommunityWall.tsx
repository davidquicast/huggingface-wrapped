"use client";

/* eslint-disable @next/next/no-img-element -- share cards are proxied PNGs from the dataset */
import { ChevronLeft, ChevronRight, ExternalLink, Lock, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { HUGGIES, PERSONAS } from "@/domain/huggy-catalog";
import { PALETTES } from "@/design/tokens";
import type { GalleryItem } from "@/lib/client-api";
import { HuggyImg, Key, cx, silhouette } from "@/components/ui/primitives";

/** An empty spot on the wall: a stand-in card with a Huggy still to be revealed. */
function GhostCard({ i }: { i: number }) {
  const keys = ["ultramarine", "bubblegum", "mint", "tangerine", "lilac", "lemon"] as const;
  const p = PALETTES[keys[i % keys.length]!];
  const h = PERSONAS[(i * 5) % PERSONAS.length]!;
  return (
    <div className="relative h-full w-full overflow-hidden rounded-[18px]" style={{ background: p.bg }}>
      <HuggyImg asset={h} className="absolute left-1/2 top-[18%] w-[70%] -translate-x-1/2" style={silhouette(p.dark)} />
      <div className="absolute inset-x-[10%] bottom-[12%] space-y-2">
        <div className="h-3 w-2/3 rounded bg-white/70" />
        <div className="h-6 w-full rounded bg-white/90" />
        <div className="flex gap-2 pt-1">
          <div className="h-8 flex-1 rounded bg-white/25" />
          <div className="h-8 flex-1 rounded bg-white/25" />
          <div className="h-8 flex-1 rounded bg-white/25" />
        </div>
      </div>
    </div>
  );
}

type WallCard = { key: string; item?: GalleryItem; ghost?: number };

/** Cards per row. Fixed, so the wall costs the same with 10 or 10,000 members. */
const PER_ROW = 12;

function Row({ cards, onOpen, locked }: { cards: WallCard[]; onOpen: (key: string) => void; locked: boolean }) {
  return (
    <div className="relative left-1/2 flex w-max -translate-x-1/2">
      {cards.map((c) => (
        <button
          type="button"
          key={c.key}
          disabled={locked || !c.item}
          onClick={() => onOpen(c.key)}
          aria-label={c.item ? `Open @${c.item.username}'s card` : "Empty spot on the wall"}
          className={cx(
            "relative mx-[clamp(6px,1vw,14px)] aspect-[4/5] w-[clamp(150px,17vw,250px)] shrink-0 rounded-[18px] transition-transform duration-300 ease-[cubic-bezier(.2,.8,.2,1)]",
            c.item && !locked && "hover:z-10 hover:[transform:translateY(-14px)_scale(1.06)_rotate(-1.5deg)]",
          )}
          style={{ boxShadow: "0 14px 24px -16px rgba(0,0,0,0.9), 0 0 0 1px rgba(255,255,255,0.08)" }}
        >
          {c.item ? (
            <>
              <img src={c.item.thumbUrl} alt="" loading="lazy" decoding="async" className="h-full w-full rounded-[18px] object-cover" />
              <span className="label absolute bottom-2 left-2 max-w-[calc(100%-16px)] truncate rounded-md bg-black/75 px-2 py-1 text-[10px] text-white">
                @{c.item.username}
                {c.item.isYou ? " · you" : ""}
              </span>
            </>
          ) : (
            <div className="h-full w-full opacity-45">
              <GhostCard i={c.ghost ?? 0} />
            </div>
          )}
        </button>
      ))}
    </div>
  );
}

/**
 * The community wall: two tilted rows that slide in opposite directions as the
 * page scrolls. The motion belongs to the reader's scroll, so a wall left open
 * on screen draws nothing. Hover lifts a card; click opens it.
 */
export function CommunityWall({
  items,
  total,
  signedIn,
  onSignIn,
  onOpenAll,
}: {
  items: GalleryItem[] | null;
  /** Cards on the whole wall (items holds only the first few). */
  total: number;
  signedIn: boolean;
  onSignIn: () => void;
  onOpenAll?: () => void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const real = useMemo(() => (items ?? []).slice().sort((a, b) => Number(b.isYou) - Number(a.isYou)), [items]);
  const locked = !signedIn;

  const rows = useMemo(() => {
    // Every card appears once, dealt from the middle outwards; empty spots fill the rest.
    const deal = (row: number): WallCard[] => {
      const mine = locked ? [] : real.filter((_, i) => i % 2 === row).slice(0, PER_ROW);
      const spots: WallCard[] = Array.from({ length: PER_ROW }, (_, i) => ({ key: `spot-${row}-${i}`, ghost: i + row * 3 }));
      const mid = PER_ROW / 2;
      mine.forEach((item, i) => {
        const at = i % 2 ? mid - (i + 1) / 2 : mid + i / 2;
        spots[at] = { key: `${item.kind}:${item.username}`, item };
      });
      return spots;
    };
    return [deal(0), deal(1)];
  }, [locked, real]);

  const openIdx = open ? real.findIndex((r) => `${r.kind}:${r.username}` === open) : -1;
  const openItem = openIdx >= 0 ? real[openIdx] : null;

  return (
    <div className="relative">
      <div className="relative overflow-hidden py-14">
        <div style={{ transform: "rotate(-3deg)" }} className="space-y-[clamp(12px,2vw,24px)]">
          <div className="wall-row wall-row--a">
            <Row cards={rows[0]!} onOpen={setOpen} locked={locked} />
          </div>
          <div className="wall-row wall-row--b">
            <Row cards={rows[1]!} onOpen={setOpen} locked={locked} />
          </div>
        </div>
        {/* Edges fade with a painted gradient (a mask would be recomputed on every scroll frame). */}
        <div className="pointer-events-none absolute inset-y-0 left-0 w-[10%]" style={{ background: "linear-gradient(90deg, #0B0F19, transparent)" }} />
        <div className="pointer-events-none absolute inset-y-0 right-0 w-[10%]" style={{ background: "linear-gradient(270deg, #0B0F19, transparent)" }} />
      </div>

      {locked && (
        <div className="absolute inset-0 grid place-items-center">
          <div className="flex flex-col items-center gap-4 rounded-3xl border border-white/10 bg-[#0B0F19]/90 px-8 py-7 text-center">
            <span className="grid h-11 w-11 place-items-center rounded-full bg-hug text-ink">
              <Lock size={18} strokeWidth={2.5} />
            </span>
            <p className="max-w-[260px] text-[17px] font-semibold leading-snug">Sign in to walk the wall and leave your own card on it.</p>
            <Key small onClick={onSignIn}>
              Sign in with Hugging Face
            </Key>
          </div>
        </div>
      )}

      {!locked && real.length > 0 && onOpenAll && (
        <div className="mt-2 flex justify-center">
          <button type="button" className="ghost" onClick={onOpenAll}>
            See all {total.toLocaleString("en-US")} {total === 1 ? "card" : "cards"}
          </button>
        </div>
      )}

      {openItem && (
        <Lightbox
          item={openItem}
          onClose={() => setOpen(null)}
          onPrev={() => {
            const r = real[(openIdx - 1 + real.length) % real.length]!;
            setOpen(`${r.kind}:${r.username}`);
          }}
          onNext={() => {
            const r = real[(openIdx + 1) % real.length]!;
            setOpen(`${r.kind}:${r.username}`);
          }}
        />
      )}
    </div>
  );
}

export function Lightbox({
  item,
  onClose,
  onPrev,
  onNext,
}: {
  item: GalleryItem;
  onClose: () => void;
  onPrev: () => void;
  onNext: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft") onPrev();
      if (e.key === "ArrowRight") onNext();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onPrev, onNext]);
  const profile = `https://huggingface.co/${item.username}`;
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
      className="m-auto max-h-none max-w-none bg-transparent p-0 text-white backdrop:bg-black/90"
      aria-label={`@${item.username}'s Wrapped card`}
    >
      <div className="flex h-[100dvh] w-[100vw] items-center justify-center gap-3 px-3 sm:gap-6">
        <button type="button" className="ghost ghost--icon shrink-0 max-sm:absolute max-sm:bottom-6 max-sm:left-[calc(50%-52px)]" onClick={onPrev} aria-label="Previous card">
          <ChevronLeft size={18} />
        </button>
        <figure className="flex max-h-full flex-col items-center gap-4 py-6">
          <img
            src={item.imageUrl}
            alt={`@${item.username}'s Hugging Face Wrapped 2026 card`}
            className="max-h-[78dvh] w-auto max-w-[min(560px,80vw)] max-sm:max-h-[66dvh] max-sm:max-w-[90vw] rounded-2xl shadow-2xl"
          />
          <figcaption className="flex max-w-[90vw] items-center gap-3">
            <span className="min-w-0 truncate text-lg font-bold">@{item.username}</span>
            <a href={profile} target="_blank" rel="noreferrer" className="ghost">
              Profile <ExternalLink size={14} />
            </a>
          </figcaption>
        </figure>
        <button type="button" className="ghost ghost--icon shrink-0 max-sm:absolute max-sm:bottom-6 max-sm:right-[calc(50%-52px)]" onClick={onNext} aria-label="Next card">
          <ChevronRight size={18} />
        </button>
        <button type="button" className="ghost ghost--icon absolute right-4 top-4" onClick={onClose} aria-label="Close">
          <X size={18} />
        </button>
      </div>
    </dialog>
  );
}

export const WALL_HUGGY = HUGGIES.museumCurator;
