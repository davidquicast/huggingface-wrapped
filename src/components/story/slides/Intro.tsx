"use client";

import gsap from "gsap";
import { useGSAP } from "@gsap/react";
import { useRef } from "react";
import { HUGGIES } from "@/domain/huggy-catalog";
import { Avatar, HuggyImg, ProBadge } from "@/components/ui/primitives";
import { AiNote, FitText, SlideShell, u } from "../kit";
import type { SlideProps } from "./types";

gsap.registerPlugin(useGSAP);

export function IntroSlide({ report, palette, active }: SlideProps) {
  const ref = useRef<HTMLDivElement>(null);
  const p = report.profile;
  const a = report.analytics;

  useGSAP(
    () => {
      if (!active) return;
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        gsap
          .timeline({ defaults: { ease: "power4.out" } })
          .from(".js-who", { y: -20, opacity: 0, duration: 0.8 })
          .from(".js-digit", { yPercent: 110, rotate: 8, stagger: 0.09, duration: 1.1 }, 0.1)
          .from(".js-gift", { y: "60%", scale: 0.5, rotate: -20, duration: 1.4, ease: "elastic.out(1, 0.55)" }, 0.4)
          .from(".js-ainote", { y: 20, opacity: 0, duration: 0.7 }, 1.0);
        // A few bobs, then it rests (no endless motion on the stage).
        gsap.to(".js-gift-inner", { y: "-3%", rotate: 3, duration: 2.4, yoyo: true, repeat: 5, ease: "sine.inOut", delay: 1.8 });
      });
      return () => mm.revert();
    },
    { scope: ref, dependencies: [active] },
  );

  const hopDigit = (e: React.PointerEvent<HTMLSpanElement>) => {
    gsap.fromTo(e.currentTarget, { y: 0 }, { y: "-12%", rotate: gsap.utils.random(-10, 10), duration: 0.22, yoyo: true, repeat: 1, ease: "power2.out" });
  };

  const pop = () => {
    const host = ref.current;
    if (!host) return;
    gsap.fromTo(".js-gift-inner", { scale: 0.86 }, { scale: 1, duration: 0.9, ease: "elastic.out(1.2, 0.35)" });
    const colors = [palette.accent, palette.accent2, palette.glowA, palette.glowB, "#fff"];
    for (let i = 0; i < 40; i++) {
      const s = document.createElement("span");
      s.style.cssText = `position:absolute;left:50%;top:55%;width:calc(var(--u)*${(1.4 + Math.random() * 1.6).toFixed(2)});height:calc(var(--u)*0.8);border-radius:2px;background:${colors[i % colors.length]};pointer-events:none;z-index:20`;
      host.appendChild(s);
      const ang = Math.random() * Math.PI * 2;
      const d = 80 + Math.random() * 180;
      gsap.to(s, { x: Math.cos(ang) * d, y: Math.sin(ang) * d - 60, rotate: Math.random() * 720, opacity: 0, duration: 1.3, ease: "power3.out", onComplete: () => s.remove() });
    }
  };

  return (
    <SlideShell palette={palette} backdrop="glyphs">
      <div ref={ref} className="relative flex h-full flex-col">
        <div className="js-who flex items-center gap-[calc(var(--u)*3)]">
          <Avatar src={p.avatarUrl} name={p.displayName} size={u(13)} isPro={p.isPro} />
          <div className="min-w-0 flex-1 pr-[calc(var(--u)*7)]">
            <FitText text={p.displayName} max={6.4} min={3.6} lines={p.displayName.length > 40 ? 3 : p.displayName.length > 22 ? 2 : 1} className="font-bold leading-[1.1]" />
            <div className="mt-[calc(var(--u)*1)] flex items-center gap-[calc(var(--u)*2.4)]">
              <p className="min-w-0 font-semibold leading-[1.2] [overflow-wrap:anywhere]" style={{ color: "var(--soft)", fontSize: u(3.8) }}>
                @{p.handle}
              </p>
              {p.isPro && <ProBadge className="shrink-0" style={{ height: u(4.6), paddingInline: u(1.8), fontSize: u(3), borderRadius: u(1) }} />}
            </div>
          </div>
        </div>

        <div className="relative mt-[calc(var(--u)*6)] flex-1">
          <p className="t-label" style={{ color: "var(--soft)" }}>
            Unofficial Hugging Face Wrapped {a.isInterim ? "· so far" : ""}
          </p>
          <div className="display mt-[calc(var(--u)*1)] flex overflow-hidden leading-[0.82]" style={{ fontSize: u(37) }} aria-label="2026">
            {"2026".split("").map((d, i) => (
              <span key={i} className="js-digit inline-block cursor-default" onPointerEnter={hopDigit} style={{ color: i === 3 ? palette.accent : palette.fg }}>
                {d}
              </span>
            ))}
          </div>
          <p className="serif t-lg -mt-[calc(var(--u)*1)]" style={{ color: palette.accentText }}>
            unwrapped.
          </p>

          {/* The artwork has wide transparent margins (the figure fills about half
              of it), so it is drawn large and only the figure itself is clickable:
              taps on the empty margins still move the story on. */}
          <div className="js-gift pointer-events-none absolute bottom-[calc(var(--u)*-20)] right-[calc(var(--u)*-24)]" style={{ width: u((report.narrative.openingHook ?? "").length > 130 ? 96 : 110) }}>
            <div className="js-gift-inner relative">
              <HuggyImg asset={HUGGIES.giftUnwrap} className="w-full" priority />
              <button
                type="button"
                data-interactive
                onClick={pop}
                aria-label="Pop the gift"
                className="pointer-events-auto absolute left-[26%] top-[20%] h-[58%] w-[50%] cursor-pointer rounded-[30%]"
              />
            </div>
          </div>
        </div>

        <AiNote text={report.narrative.openingHook} active={active} delay={1300} className="relative z-10" size="t-md" />
      </div>
    </SlideShell>
  );
}
