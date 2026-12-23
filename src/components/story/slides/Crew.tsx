"use client";

import gsap from "gsap";
import { useGSAP } from "@gsap/react";
import { useMemo, useRef } from "react";
import { huggyById } from "@/domain/huggy-catalog";
import { CountUp } from "@/components/ui/motion";
import { Extruded } from "../iso";
import { FitColumn, FitText, HuggyFoot, Kicker, SlideShell, u } from "../kit";
import type { SlideProps } from "./types";

gsap.registerPlugin(useGSAP);

/** Organizations: the members who did the work this year (public activity feed). */
export function CrewSlide({ report, chapter, palette, active }: SlideProps) {
  const ref = useRef<HTMLDivElement>(null);
  const people = useMemo(() => (report.analytics.social2026?.contributors ?? []).filter((c) => c && c.user && (c.actions ?? 0) > 0), [report]);
  const shipped = Math.max(people.length, report.analytics.social2026?.contributorsTotal ?? 0);
  // Everyone when the whole crew fits, otherwise the first six and a count of the rest.
  const top = people.slice(0, shipped <= 8 ? 8 : 6);
  const rest = shipped - top.length;
  const max = Math.max(1, ...top.map((c) => c.actions));
  const members = report.profile.orgMembersCount;
  const huggy = huggyById(chapter.huggy);
  const fmt = (n: number) => n.toLocaleString("en-US");
  // Fewer people, bigger rows.
  const nameU = top.length <= 2 ? 7 : top.length <= 4 ? 5.4 : 4.4;
  const padU = top.length <= 2 ? 3.2 : top.length <= 4 ? 2.2 : 1.35;
  const bigU = Math.min(32, 50 / (fmt(shipped).length * 0.58));

  useGSAP(
    () => {
      if (!active) return;
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        gsap
          .timeline({ defaults: { ease: "power4.out" } })
          .from(".js-kicker", { x: -20, opacity: 0, duration: 0.6 })
          .from(".js-big", { yPercent: 40, opacity: 0, duration: 1 }, 0.1)
          .from(".js-org3d", { y: -40, rotate: -20, opacity: 0, duration: 1, ease: "back.out(1.8)" }, 0.2)
          .from(".js-row", { x: -24, opacity: 0, stagger: 0.08, duration: 0.6 }, 0.45)
          .from(".js-bar", { scaleX: 0, transformOrigin: "left", stagger: 0.08, duration: 0.8 }, 0.6)
          .from(".js-crew-huggy", { y: "30%", opacity: 0, duration: 0.8, ease: "back.out(1.6)" }, 0.6);
      });
      return () => mm.revert();
    },
    { scope: ref, dependencies: [active] },
  );

  return (
    <SlideShell palette={palette}>
      <div ref={ref} className="relative h-full">
        <FitColumn fitKey={report.profile.handle}>
          <div className="pr-[calc(var(--u)*6)]">
            <Kicker>The people behind it</Kicker>
          </div>
          <div className="relative mt-[calc(var(--u)*3)] flex items-start justify-between gap-[calc(var(--u)*3)]">
            <div className="min-w-0 flex-1">
              <span className="js-big display block leading-[0.8]" style={{ color: palette.accent, fontSize: u(bigU) }}>
                <CountUp value={shipped} active={active} />
              </span>
              <p className="js-big display mt-[calc(var(--u)*2.6)] leading-[1]" style={{ fontSize: u(6.4) }}>
                {shipped === 1 ? "person" : "people"} seen shipping{" "}
                <span className="serif whitespace-nowrap font-normal" style={{ color: "var(--soft)" }}>
                  in 2026
                </span>
              </p>
              {members != null && members >= shipped && members > 1 && (
                <p className="js-big mt-[calc(var(--u)*1.4)] font-semibold leading-[1.25]" style={{ color: "var(--soft)", fontSize: u(3.6) }}>
                  out of {fmt(members)} members
                </p>
              )}
            </div>
            <Extruded icon="organization" size={25} className="js-org3d mt-[calc(var(--u)*2)] shrink-0" />
          </div>

          <ol className="mt-[calc(var(--u)*4.4)]" data-interactive>
            {top.map((c, i) => (
              <li key={c.user} className="border-b first:border-t" style={{ borderColor: "var(--line)" }}>
                <a href={`https://huggingface.co/${encodeURIComponent(c.user)}`} target="_blank" rel="noreferrer" className="js-row flex items-center gap-[calc(var(--u)*2.4)]" style={{ paddingBlock: u(padU) }}>
                  <span className="display shrink-0 leading-none" style={{ color: i === 0 ? palette.accent : "var(--soft)", fontSize: u(nameU * 1.35), width: u(nameU * 1.2) }}>
                    {i + 1}
                  </span>
                  <span className="min-w-0 flex-1">
                    <FitText text={`@${c.user}`} max={nameU} min={3.4} lines={c.user.length > 26 ? 2 : 1} className="font-bold leading-[1.2]" />
                    <span className="mt-[calc(var(--u)*0.9)] block h-[calc(var(--u)*1.4)] w-full overflow-hidden rounded-full" style={{ background: `color-mix(in srgb, ${palette.fg} 12%, ${palette.bg})` }}>
                      <span className="js-bar block h-full rounded-full" style={{ width: `${Math.max(4, (c.actions / max) * 100)}%`, background: i === 0 ? palette.accent : `color-mix(in srgb, ${palette.fg} 65%, ${palette.bg})` }} />
                    </span>
                  </span>
                  <span className="display shrink-0 text-right leading-none tabular-nums" style={{ fontSize: u(nameU * 1.2), minWidth: u(9) }} aria-label={`${c.actions} ${c.actions === 1 ? "repo" : "repos"}`}>
                    {fmt(c.actions)}
                  </span>
                </a>
              </li>
            ))}
          </ol>
          {rest > 0 && (
            <p className="js-row mt-[calc(var(--u)*2.2)] font-bold leading-none" style={{ fontSize: u(3.8) }}>
              + {fmt(rest)} more {rest === 1 ? "person" : "people"}
            </p>
          )}

          <HuggyFoot asset={huggy} max={64} className="js-crew-huggy">
            Repos each person worked on in 2026, from the public activity feed. Private work never shows up here.
          </HuggyFoot>
        </FitColumn>
      </div>
    </SlideShell>
  );
}
