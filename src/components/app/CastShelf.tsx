"use client";

import gsap from "gsap";
import { useGSAP } from "@gsap/react";
import { useMemo, useRef, useState, type PointerEvent } from "react";
import { ALL_HUGGIES, type HuggyAsset } from "@/domain/huggy-catalog";
import { PALETTES } from "@/design/tokens";
import { onSeen } from "@/lib/perf/on-seen";
import { calmMotion } from "@/lib/perf/lite";
import { HuggyImg, cx, silhouette } from "@/components/ui/primitives";

gsap.registerPlugin(useGSAP);

type Filter = "persona" | "cast";

function CastTile({ h, index }: { h: HuggyAsset; index: number }) {
  const p = PALETTES[h.palette];
  const ref = useRef<HTMLButtonElement>(null);
  const [flipped, setFlipped] = useState(false);
  const hop = (e: PointerEvent) => {
    if (e.pointerType === "touch" || calmMotion()) return;
    const img = ref.current?.querySelector(".js-tile-huggy");
    if (img && !gsap.isTweening(img)) gsap.fromTo(img, { y: 0, rotate: 0 }, { y: -14, rotate: index % 2 ? 7 : -7, duration: 0.26, yoyo: true, repeat: 1, ease: "power2.out" });
  };
  // A flat flip (squeeze, swap, open): no permanent 3D layer for each tile.
  const flip = () => {
    const face = ref.current?.firstElementChild;
    if (!face || calmMotion()) return setFlipped((f) => !f);
    gsap.killTweensOf(face);
    gsap
      .timeline()
      .to(face, { scaleX: 0, duration: 0.16, ease: "power2.in", onComplete: () => setFlipped((f) => !f) })
      .to(face, { scaleX: 1, duration: 0.3, ease: "back.out(1.6)", clearProps: "transform" });
  };
  return (
    <button
      ref={ref}
      type="button"
      onPointerEnter={hop}
      onClick={flip}
      aria-pressed={flipped}
      aria-label={`${h.name}. ${h.unlock}`}
      className="js-tile group relative aspect-[3/4] w-full text-left"
    >
      <div className="absolute inset-0 overflow-hidden rounded-[22px]" style={flipped ? { background: p.accent, color: p.onAccent } : { background: p.bg, color: p.fg, boxShadow: `inset 0 0 0 1px ${p.line}` }}>
        {flipped ? (
          <div className="flex h-full flex-col justify-between p-4">
            <p className="label text-[10px]">How to unlock</p>
            <p className="text-[clamp(17px,1.5vw,22px)] font-black leading-[1.05] tracking-tight">{h.unlock}</p>
            <HuggyImg asset={h} className="ml-auto w-[42%]" style={silhouette(false)} alt="" />
          </div>
        ) : (
          <>
            <HuggyImg asset={h} className="js-tile-huggy absolute left-1/2 top-[8%] ml-[-39%] w-[78%]" style={silhouette(p.dark)} alt="" />
            <div className="absolute inset-x-0 bottom-0 p-[clamp(10px,1.4vw,16px)]">
              <p className="text-[clamp(15px,1.25vw,19px)] font-bold leading-tight">{h.name}</p>
              <p className="label mt-1 text-[10px] opacity-70">{h.role === "persona" ? "Persona" : "Story cast"}</p>
            </div>
          </>
        )}
      </div>
    </button>
  );
}

/** The full Huggy collection, as silhouettes: the drawings are for the story to reveal. Flip a tile to read what unlocks it. */
export function CastShelf() {
  const ref = useRef<HTMLDivElement>(null);
  const [filter, setFilter] = useState<Filter>("persona");
  const list = useMemo(() => ALL_HUGGIES.filter((h) => h.role === filter), [filter]);

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        const tiles = gsap.utils.toArray<HTMLElement>(".js-tile");
        gsap.set(tiles, { y: 50, opacity: 0, rotate: () => gsap.utils.random(-5, 5) });
        return onSeen([ref.current!], () => gsap.to(tiles, { y: 0, opacity: 1, rotate: 0, stagger: { amount: 0.6 }, duration: 0.7, ease: "back.out(1.5)", clearProps: "transform,opacity" }));
      });
      return () => mm.revert();
    },
    { scope: ref, dependencies: [filter], revertOnUpdate: true },
  );

  return (
    <div ref={ref}>
      <div className="mb-6 flex flex-wrap items-center gap-2" role="tablist" aria-label="Collection">
        {(
          [
            ["persona", `Personas · ${ALL_HUGGIES.filter((h) => h.role === "persona").length}`],
            ["cast", `Story cast · ${ALL_HUGGIES.filter((h) => h.role === "cast").length}`],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={filter === k}
            aria-pressed={filter === k}
            onClick={() => setFilter(k)}
            className={cx("ghost")}
          >
            {label}
          </button>
        ))}
        <span className="ml-auto text-sm opacity-60 max-sm:hidden">Tap a Huggy to see how to unlock it</span>
      </div>
      <div className="grid grid-cols-2 gap-[clamp(10px,1.4vw,18px)] sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 xl:grid-cols-7">
        {list.map((h, i) => (
          <CastTile key={h.id} h={h} index={i} />
        ))}
      </div>
    </div>
  );
}
