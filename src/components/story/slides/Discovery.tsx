"use client";

import gsap from "gsap";
import { useGSAP } from "@gsap/react";
import { ArrowRight } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { huggyById } from "@/domain/huggy-catalog";
import { Typewriter } from "@/components/ui/motion";
import { INK } from "@/design/tokens";
import { Kicker, SlideShell } from "../kit";
import { HuggyFill, breakable, linesAt, sizeFor, wideFit } from "./fill";
import type { SlideProps } from "./types";

gsap.registerPlugin(useGSAP);

/**
 * Each finding is printed on its own paper and keeps it while the stack
 * cycles, so a colour always means the same finding (the dots below match).
 */
const PAPERS = ["#FFFFFF", "#FFF1BF", "#FFE0EC", "#DDF4E8", "#E2E7FF"] as const;
const paperFor = (i: number) => PAPERS[i % PAPERS.length]!;

export function DiscoverySlide({ report, chapter, palette, active }: SlideProps) {
  const ref = useRef<HTMLDivElement>(null);
  const n = report.narrative;
  const cards = useMemo(() => {
    const seen = new Set<string>();
    return [n.hiddenDiscovery, ...report.analytics.unexpectedDiscoveries, n.playfulNote]
      .filter((x): x is string => Boolean(x && x.trim()))
      .filter((x) => {
        const k = x.toLowerCase().slice(0, 40);
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      })
      .slice(0, 5)
      .map((text) => {
        // Big type for a short finding, smaller for a long one; the paper then takes its height.
        const size = sizeFor(text, 70, 64, Math.max(5.4, Math.min(11.5, wideFit(text, 70, "black"))), 5.4, "black", 1.04);
        return { text: breakable(text), size, h: linesAt(text, 70, size, "black") * size * 1.04 };
      });
  }, [n, report.analytics.unexpectedDiscoveries]);
  const paperH = Math.max(62, Math.min(94, Math.max(...cards.map((c) => c.h)) + 30));
  const many = cards.length > 1;
  const [top, setTop] = useState(0);
  // Only the first finding types itself out. Once the reader moves on, every
  // card is shown complete (it was already readable under the stack).
  const [moved, setMoved] = useState(false);
  const goTo = (i: number) => {
    setMoved(true);
    setTop(i);
  };
  const huggy = huggyById(chapter.huggy);

  useGSAP(
    () => {
      if (!active) return;
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        gsap
          .timeline({ defaults: { ease: "power4.out" } })
          .from(".js-kicker", { x: -20, opacity: 0, duration: 0.6 })
          .from(".js-headline", { yPercent: 40, opacity: 0, duration: 0.9 }, 0.1)
          .from(".js-card", { y: 120, rotate: (i) => (i - 1) * 10, opacity: 0, stagger: 0.1, duration: 1, ease: "back.out(1.3)" }, 0.3)
          .from(".js-explorer", { y: "50%", opacity: 0, duration: 1, ease: "back.out(1.6)" }, 0.6);
      });
      return () => mm.revert();
    },
    { scope: ref, dependencies: [active] },
  );

  const next = () => {
    if (!many) return;
    const el = ref.current?.querySelector<HTMLElement>(`[data-card="${top}"]`);
    setMoved(true);
    if (!el) return setTop((t) => (t + 1) % cards.length);
    gsap.to(el, {
      x: "120%",
      rotate: 18,
      duration: 0.45,
      ease: "power2.in",
      onComplete: () => {
        gsap.set(el, { clearProps: "x,rotate" });
        setTop((t) => (t + 1) % cards.length);
      },
    });
  };

  const followMouse = (e: React.PointerEvent) => {
    const r = e.currentTarget.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width - 0.5;
    gsap.to(".js-explorer", { x: `${px * 40}%`, rotate: px * 14, duration: 0.8, ease: "power3.out", overwrite: "auto" });
  };

  return (
    <SlideShell palette={palette} aura="dust">
      <div ref={ref} className="relative flex h-full flex-col" onPointerMove={followMouse}>
        <Kicker>Something you might have missed</Kicker>
        <h3 className="js-headline display t-xl mt-[calc(var(--u)*3)]">
          Huggy <span className="serif font-normal">noticed…</span>
        </h3>

        <div className="relative mt-[calc(var(--u)*8)] shrink-0" style={{ height: `calc(var(--u) * ${paperH})` }} data-interactive>
          {cards.map((c, i) => {
            const depth = (i - top + cards.length) % cards.length;
            const isTop = depth === 0;
            return (
              <button
                key={i}
                type="button"
                data-card={i}
                onClick={next}
                aria-label={isTop ? `${c.text.replace(/\u200B/g, "")}${many ? " Show the next one" : ""}` : undefined}
                aria-hidden={!isTop}
                tabIndex={isTop ? 0 : -1}
                className="js-card absolute inset-x-0 top-0 flex h-full flex-col rounded-[calc(var(--u)*5)] px-[calc(var(--u)*7)] py-[calc(var(--u)*6)] text-left"
                style={{
                  background: paperFor(i),
                  color: INK,
                  zIndex: cards.length - depth,
                  transform: `translateY(calc(var(--u) * ${depth * -2.4})) rotate(${depth === 0 ? -1.2 : depth % 2 ? 2.2 : -2.8}deg) scale(${1 - depth * 0.035})`,
                  transition: "transform .5s cubic-bezier(.2,.8,.2,1)",
                  boxShadow: "0 1px 0 rgba(11,15,25,.08), 0 18px 32px -22px rgba(11,15,25,.45), inset 0 0 0 1px rgba(11,15,25,.08)",
                }}
              >
                <span className="t-xs flex items-center gap-[calc(var(--u)*1.6)] font-bold" style={{ color: "#4A4E5A" }}>
                  <span className="inline-block h-[calc(var(--u)*2.4)] w-[calc(var(--u)*2.4)] rounded-full" style={{ background: palette.dark ? "#FF9D00" : palette.accent }} />
                  {many ? `Finding ${i + 1} of ${cards.length}` : "One finding"}
                </span>
                <span className="display my-auto block" style={{ fontSize: `calc(var(--u) * ${c.size})`, lineHeight: 1.04, overflowWrap: "anywhere" }}>
                  {isTop && i === 0 && !moved ? <Typewriter text={c.text} active={active} delay={900} /> : c.text}
                </span>
                {many && (
                  <span data-no-export className="t-xs flex items-center justify-between font-bold" style={{ color: "#4A4E5A" }}>
                    <span>Tap for the next one</span>
                    <ArrowRight size="1.3em" />
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {many && (
          <div className="mt-[calc(var(--u)*2)] flex shrink-0 justify-center" data-interactive>
            {cards.map((_, i) => (
              <button key={i} type="button" onClick={() => goTo(i)} aria-label={`Finding ${i + 1}`} aria-current={i === top} className="grid h-[calc(var(--u)*7)] place-items-center px-[calc(var(--u)*0.9)]">
                <span
                  className="block h-[calc(var(--u)*2.4)] rounded-full"
                  style={{
                    width: i === top ? "calc(var(--u)*8)" : "calc(var(--u)*2.4)",
                    background: paperFor(i),
                    boxShadow: `inset 0 0 0 calc(var(--u) * ${i === top ? 0.5 : 0.3}) ${i === top ? (palette.dark ? "#FFFFFF" : INK) : "rgba(11,15,25,.28)"}`,
                  }}
                />
              </button>
            ))}
          </div>
        )}
        <HuggyFill asset={huggy} className="js-explorer" min={24} max={62} align="center" />
      </div>
    </SlideShell>
  );
}
