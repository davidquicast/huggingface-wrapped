"use client";

import gsap from "gsap";
import { useGSAP } from "@gsap/react";
import { useMemo, useRef } from "react";
import { PERSONAS, huggyById, huggyFile, personaVibe } from "@/domain/huggy-catalog";
import { medalBackLayers, medalInk, medalLayers, memberSince } from "@/design/medal-svg";
import { FitColumn, FitText, SoftBreak } from "../fit";
import { Kicker, RepoGlyph, SlideShell, repoUrl } from "../kit";
import { personaEvidence } from "./persona-evidence";
import { HUG, INK } from "@/design/tokens";
import { Coin } from "./Coin";
import type { SlideProps } from "./types";

gsap.registerPlugin(useGSAP);

export function PersonaSlide({ report, chapter, palette, active }: SlideProps) {
  const ref = useRef<HTMLDivElement>(null);
  const n = report.narrative;
  const huggy = huggyById(chapter.huggy);
  const isOrg = report.subjectType === "organization";
  const powers = (n.superpowers ?? []).slice(0, 3);
  // Official name, same as the home page's cast shelf. The AI's nickname rides along as "your vibe".
  const foreign = PERSONAS.some((p) => p.name === n.archetypeTitle && p.id !== huggy.id);
  const vibe = foreign ? null : personaVibe(n.archetypeTitle, huggy);
  // A report written before the catalog changed may describe another persona: then say what unlocks this one.
  const subtitle = foreign ? `${huggy.unlock.replace(/\.$/, "")}.` : n.archetypeSubtitle;
  const why = useMemo(() => personaEvidence(report.profile, report.analytics, huggy.id), [report, huggy.id]);
  const monthly = report.analytics.temporal.monthly;
  const busiest = monthly.reduce((a, b) => (b.totalEvents > a.totalEvents ? b : a));
  const [front, back] = useMemo(() => {
    const months = monthly.map((m) => m.totalEvents);
    return [
      medalLayers({ uid: "coin-front", personaId: huggy.id, name: huggy.name, palette: huggy.palette, huggyHref: huggyFile(huggy), months }),
      medalBackLayers({ uid: "coin-back", palette: huggy.palette, handle: report.profile.handle, since: memberSince(report.subjectType, report.profile.createdAt), months }),
    ] as const;
  }, [huggy, report, monthly]);

  useGSAP(
    () => {
      if (!active) return;
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        const tl = gsap
          .timeline({ defaults: { ease: "power4.out" } })
          .from(".js-kicker", { x: -20, opacity: 0, duration: 0.6 })
          .from(".js-title", { yPercent: 40, opacity: 0, duration: 0.9 }, 0.7);
        if (!why) tl.from(".js-sub", { y: 12, opacity: 0, duration: 0.6 }, 1);
        tl.from(".js-hint", { opacity: 0, duration: 0.5 }, 1.8);
        if (vibe) tl.from(".js-vibe", { y: 10, opacity: 0, duration: 0.5 }, 1);
        if (powers.length) tl.from(".js-power", { y: 16, scale: 0.8, opacity: 0, stagger: 0.1, duration: 0.6, ease: "back.out(2)" }, 1.2);
        if (why) tl.from(".js-why", { y: 16, opacity: 0, duration: 0.6 }, 1.5);
      });
      return () => mm.revert();
    },
    { scope: ref, dependencies: [active] },
  );

  return (
    <SlideShell palette={palette}>
      <div ref={ref} className="h-full">
        <FitColumn fitKey={report.id}>
          <Kicker>{isOrg ? "Their 2026 persona" : "Your 2026 persona"}</Kicker>

          {/* The medal takes whatever height the words below leave. Size container: only cq units inside. */}
          <div className="relative mt-[calc(var(--u)*3)] min-h-[calc(var(--u)*56)] flex-1">
            <Coin front={front} back={back} palette={huggy.palette} active={active} label={(flipped) => `${huggy.name} medal. ${flipped ? `Unlocked by: ${huggy.unlock}. Show the front` : "Turn it over"}`}>
              {/* Two sizes only: the one that matters, and the rim's own. */}
              <span className="absolute inset-0 grid place-items-center text-center" style={{ padding: "0 16cqmin", color: medalInk(huggy.palette) }}>
                <span className="js-coin-text">
                  <span className="block font-bold" style={{ fontSize: "5.2cqmin", lineHeight: 1.1 }}>
                    Unlocked by
                  </span>
                  <span className="display block [text-wrap:balance]" style={{ fontSize: huggy.unlock.length > 24 ? "7.8cqmin" : "9cqmin", lineHeight: 1, marginTop: "1.8cqmin" }}>
                    {huggy.unlock}
                  </span>
                  {/* In the yellow of its stroke on the rim, so it needs no legend. */}
                  {busiest.totalEvents > 0 && (
                    <span className="inline-block rounded-full font-bold" style={{ fontSize: "5.2cqmin", lineHeight: 1, marginTop: "3cqmin", padding: "1.5cqmin 3.4cqmin 1.7cqmin", background: HUG, color: INK }}>
                      Peak: {busiest.monthName}
                    </span>
                  )}
                </span>
              </span>
            </Coin>
          </div>

          <p data-no-export className="js-hint t-xs mt-[calc(var(--u)*1.4)] text-center font-semibold" style={{ color: "var(--soft)" }}>
            Tap the medal to turn it over
          </p>
          <FitText as="h3" text={huggy.name} max={14} min={9} className="js-title display mt-[calc(var(--u)*2)] text-center" style={{ lineHeight: 0.95 }} />
          {vibe && (
            <p className="js-vibe serif mt-[calc(var(--u)*1)] text-center" style={{ fontSize: "calc(var(--u) * 6)", lineHeight: 1.05, color: "var(--soft)" }}>
              {vibe}
            </p>
          )}
          {/* "Why this persona" below already says it, with the numbers. */}
          {!why && <p className="js-sub t-sm mx-auto mt-[calc(var(--u)*1.6)] max-w-[92%] text-center font-semibold [text-wrap:balance]">{subtitle}</p>}

          {powers.length > 0 && (
            <div className="mt-[calc(var(--u)*3)] flex flex-wrap justify-center gap-[calc(var(--u)*1.6)]">
              {powers.map((pw) => (
                <span
                  key={pw}
                  className="js-power t-xs rounded-full px-[calc(var(--u)*3)] py-[calc(var(--u)*1.3)] text-center font-bold"
                  style={{ background: palette.surface, color: palette.fg }}
                >
                  {pw}
                </span>
              ))}
            </div>
          )}

          {why && (
            <div className="js-why mt-[calc(var(--u)*4)] rounded-[calc(var(--u)*3)] p-[calc(var(--u)*3.6)]" style={{ background: palette.surface }}>
              <p className="t-xs font-bold" style={{ color: palette.dark ? palette.accent : "var(--soft)" }}>
                Why this persona
              </p>
              <p className="t-sm mt-[calc(var(--u)*1)] font-semibold">
                <SoftBreak text={why.text} />
              </p>
              {why.repos.length > 0 && (
                <div className="mt-[calc(var(--u)*2)] flex flex-wrap gap-[calc(var(--u)*1.4)]" data-interactive>
                  {why.repos.slice(0, 2).map((r) => (
                    <a
                      key={`${r.kind}:${r.id}`}
                      href={repoUrl(r)}
                      target="_blank"
                      rel="noreferrer"
                      className="t-xs inline-flex min-w-0 max-w-full items-center gap-[calc(var(--u)*1.2)] rounded-[calc(var(--u)*1.8)] px-[calc(var(--u)*2)] py-[calc(var(--u)*1)] font-bold leading-tight"
                      style={{ background: "color-mix(in srgb, var(--fg) 9%, transparent)" }}
                    >
                      <RepoGlyph kind={r.kind} size={3.6} />
                      <span className="min-w-0">
                        <SoftBreak text={r.name} />
                      </span>
                    </a>
                  ))}
                </div>
              )}
            </div>
          )}
        </FitColumn>
      </div>
    </SlideShell>
  );
}
