"use client";

import gsap from "gsap";
import { useGSAP } from "@gsap/react";
import { useMemo, useRef } from "react";
import { HUGGIES } from "@/domain/huggy-catalog";
import { rankHits } from "@/domain/hits";
import { Typewriter } from "@/components/ui/motion";
import { FitColumn, FitText } from "../fit";
import { Kicker, SlideShell, humanTag } from "../kit";
import { HuggyFill, sizeFor } from "./fill";
import type { SlideProps } from "./types";

gsap.registerPlugin(useGSAP);

/**
 * "Your 2027": the year's closing line, said out loud, plus what this account
 * carries into next year. Every row comes from the account's own 2026 data;
 * nothing about 2027 is predicted as a fact.
 */
export function AheadSlide({ report, palette, active }: SlideProps) {
  const ref = useRef<HTMLDivElement>(null);
  const a = report.analytics;
  const isOrg = report.subjectType === "organization";
  const motto = report.narrative.closingMotto;

  const carry = useMemo(() => {
    const rows: { label: string; value: string }[] = [];
    const hit = rankHits(a, 1)[0];
    if (hit) rows.push({ label: isOrg ? "The hit to build on" : "Your hit to build on", value: hit.name });
    // Only a task that really dominated the year is "home turf" (older reports: the top one).
    const task = a.ecosystem.homeTurf === undefined ? a.ecosystem.topTasks[0]?.tag : a.ecosystem.homeTurf;
    const lib = a.ecosystem.topLibraries[0]?.name;
    if (task && task !== "other") rows.push({ label: "Home turf", value: humanTag(task) });
    else if (lib) rows.push({ label: "Go-to library", value: lib });
    const months = a.temporal.activeMonthsCount;
    if (months > 0) {
      const peak = a.temporal.busiestMonth?.monthName;
      rows.push({ label: "Rhythm", value: `${months} active ${months === 1 ? "month" : "months"}${peak ? `, peak in ${peak}` : ""}` });
    }
    const exact = a.ecosystem.creatorsLikedTotal;
    const builders = exact ?? a.ecosystem.topCreatorsLiked.length;
    if (!isOrg && builders > 0) rows.push({ label: "Builders liked", value: `${builders.toLocaleString("en-US")}${exact === undefined && builders >= 9 ? "+" : ""}` });
    return rows.slice(0, 3);
  }, [a, isOrg]);

  useGSAP(
    () => {
      if (!active) return;
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        gsap
          .timeline({ defaults: { ease: "power4.out" } })
          .from(".js-kicker", { x: -20, opacity: 0, duration: 0.6 })
          .from(".js-year", { yPercent: 50, opacity: 0, duration: 1 }, 0.1)
          .from(".js-digit", { yPercent: 60, opacity: 0, stagger: 0.09, duration: 0.9, ease: "back.out(1.4)" }, 0.25)
          .from(".js-oracle", { y: 40, scale: 0.85, opacity: 0, duration: 1.1, ease: "back.out(1.5)" }, 0.6);
        if (ref.current?.querySelector(".js-ticket")) gsap.from(".js-ticket", { y: 40, rotate: -3, opacity: 0, duration: 0.9, ease: "back.out(1.4)", delay: 2.2 });
      });
      return () => mm.revert();
    },
    { scope: ref, dependencies: [active] },
  );

  return (
    <SlideShell palette={palette}>
      <div ref={ref} className="relative h-full">
        <FitColumn fitKey={report.id}>
          <Kicker>Looking ahead</Kicker>
          {/* The year itself is the picture: four solid digits across the stage, the Oracle in front. */}
          <h3 className="mt-[calc(var(--u)*3)]" aria-label={`${isOrg ? "Their" : "Your"} 2027`}>
            <span className="js-year serif block leading-none" style={{ fontSize: "calc(var(--u) * 13)" }} aria-hidden>
              {isOrg ? "Their" : "Your"}
            </span>
            <span className="display mt-[calc(var(--u)*-1)] flex justify-between" style={{ fontSize: "calc(var(--u) * 40)", lineHeight: 0.76, letterSpacing: 0, color: palette.accent }} aria-hidden>
              {["2", "0", "2", "7"].map((d, i) => (
                <span key={i} className="js-digit block">
                  {d}
                </span>
              ))}
            </span>
          </h3>

          <div className="relative -mt-[calc(var(--u)*6)] flex min-h-[calc(var(--u)*34)] flex-1">
            <HuggyFill asset={HUGGIES.crystalOracle} className="js-oracle" min={34} max={carry.length ? 66 : 88} align="center" />
          </div>

          {motto && (
            <p className="serif mt-[calc(var(--u)*2)] text-center [text-wrap:balance]" style={{ fontSize: `calc(var(--u) * ${sizeFor(motto, 80, 27, 10, 5.4, "serif", 1.06)})`, lineHeight: 1.06 }}>
              <Typewriter text={motto} active={active} delay={1200} />
            </p>
          )}

          {carry.length > 0 && (
            /* A luggage tag for next year: what this account takes along. */
            <div className="js-ticket mt-[calc(var(--u)*5)] rounded-[calc(var(--u)*3.4)] px-[calc(var(--u)*4)] py-[calc(var(--u)*3)]" style={{ background: palette.fg, color: palette.bg }}>
              <p className="t-xs flex items-center justify-between font-bold">
                <span>{isOrg ? "What they carry into 2027" : "What you carry into 2027"}</span>
                <span className="block h-[calc(var(--u)*2.6)] w-[calc(var(--u)*2.6)] rounded-full" style={{ background: palette.bg }} aria-hidden />
              </p>
              <ul className="mt-[calc(var(--u)*1.6)]">
                {carry.map((r) => (
                  <li key={r.label} className="grid grid-cols-[calc(var(--u)*27)_minmax(0,1fr)] items-center gap-[calc(var(--u)*2)] py-[calc(var(--u)*1.5)]" style={{ borderTop: "calc(var(--u) * 0.3) dashed color-mix(in srgb, currentColor 30%, transparent)" }}>
                    <span className="t-xs font-semibold opacity-75">{r.label}</span>
                    <FitText text={r.value} max={4.8} min={3.1} lines={r.value.length > 44 ? 3 : r.value.length > 36 ? 2 : 1} className="font-bold" style={{ lineHeight: 1.12, whiteSpace: r.value.length > 36 ? undefined : "nowrap" }} />
                  </li>
                ))}
              </ul>
            </div>
          )}
        </FitColumn>
      </div>
    </SlideShell>
  );
}
