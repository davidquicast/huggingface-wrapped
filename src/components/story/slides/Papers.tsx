"use client";

import gsap from "gsap";
import { useGSAP } from "@gsap/react";
import { ArrowUpRight } from "lucide-react";
import { useRef } from "react";
import { huggyById } from "@/domain/huggy-catalog";
import { CountUp } from "@/components/ui/motion";
import { FitColumn, SoftBreak } from "../fit";
import { Extruded } from "../iso";
import { HubGlyph, Kicker, megaFontSize, SlideShell, shortDate } from "../kit";
import { HuggyFill, linesAt } from "./fill";
import type { SlideProps } from "./types";

gsap.registerPlugin(useGSAP);

export function PapersSlide({ report, chapter, palette, active }: SlideProps) {
  const ref = useRef<HTMLDivElement>(null);
  const a = report.analytics;
  const isOrg = report.subjectType === "organization";
  // Authored first, then the organization's own.
  const RANK = { authored: 0, org: 1, submitted: 2, linked_repo: 3 } as const;
  // Submitting or linking a paper is not writing it: only these two count.
  const ranked = a.highlights.papers
    .filter((p) => p && p.title && (p.relation === "authored" || p.relation === "org"))
    .slice()
    .sort((x, y) => (RANK[x.relation] ?? 4) - (RANK[y.relation] ?? 4) || (y.upvotes ?? 0) - (x.upvotes ?? 0));
  const count = a.papers2026.value;
  const allAuthored = !isOrg && ranked.length > 0 && ranked.every((p) => p.relation === "authored");
  // Whole titles, always: as many papers as fit, set larger when there are few.
  const size = ranked.length === 1 ? 6.4 : ranked.length === 2 ? 5 : ranked.length === 3 ? 4.4 : 3.8;
  const papers: typeof ranked = [];
  let used = 0;
  for (const p of ranked) {
    const h = linesAt(p.title, 78, size) * size * 1.22 + 15;
    if (papers.length >= 5 || (papers.length > 0 && used + h > 86)) break;
    used += h;
    papers.push(p);
  }
  const more = count - papers.length;
  const relationLabel = (p: (typeof ranked)[number]) =>
    p.relation === "authored"
      ? "Authored"
      : p.relation === "org"
        ? p.submittedBy
          ? `Submitted by ${p.submittedBy}`
          : `From @${report.profile.handle}`
        : p.relation === "submitted"
          ? "You submitted it"
          : "Linked from your repo";
  const huggy = huggyById(chapter.huggy);

  useGSAP(
    () => {
      if (!active) return;
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        const tl = gsap
          .timeline({ defaults: { ease: "power4.out" } })
          .from(".js-kicker", { x: -20, opacity: 0, duration: 0.6 })
          .from(".js-big", { yPercent: 40, opacity: 0, duration: 1 }, 0.1)
          .from(".js-sheet", { y: 80, rotate: (i) => (i % 2 ? 8 : -8), opacity: 0, stagger: 0.12, duration: 0.9, ease: "back.out(1.4)" }, 0.4)
          .from(".js-scholar", { y: "40%", opacity: 0, duration: 0.9 }, 0.6);
        if (ref.current?.querySelector(".js-paper3d")) tl.from(".js-paper3d", { y: -30, rotate: 18, opacity: 0, duration: 1, ease: "back.out(1.8)" }, 0.25);
      });
      return () => mm.revert();
    },
    { scope: ref, dependencies: [active] },
  );

  return (
    <SlideShell palette={palette}>
      <div ref={ref} className="relative h-full">
        <FitColumn fitKey={report.id}>
          <Kicker>{isOrg ? "The research they shared" : "You wrote it down, too"}</Kicker>
          <div className={`relative mt-[calc(var(--u)*4)] flex items-end gap-[calc(var(--u)*3)] ${count < 10 ? "pr-[calc(var(--u)*20)]" : ""}`}>
            <span className="js-big display leading-[0.8]" style={{ color: palette.accent, fontSize: megaFontSize(count, count >= 10 ? 46 : 30) }}>
              <CountUp value={count} active={active} />
            </span>
            <p className="js-big display t-md pb-[calc(var(--u)*0.6)] leading-[0.98]">
              {count === 1 ? "paper" : "papers"}
              <span className="serif block font-normal [text-wrap:balance]" style={{ color: "var(--soft)" }}>
                {allAuthored ? (count === 1 ? "with your name on it" : "with your name on them") : "on the Hub in 2026"}
              </span>
            </p>
            {/* Two digits or more take the room of the drawing. */}
            {count < 10 && <Extruded icon="paper" size={17} className="js-paper3d absolute right-0 top-0" />}
          </div>

          <ul className="mt-[calc(var(--u)*6)] flex flex-col gap-[calc(var(--u)*2)]" data-interactive>
            {papers.map((p, i) => (
              <li key={p.id} className="js-sheet">
                {/* The most upvoted one is printed on white, like the top sheet of the pile. */}
                <a
                  href={p.link}
                  target="_blank"
                  rel="noreferrer"
                  className="group block rounded-[calc(var(--u)*3)] px-[calc(var(--u)*3.6)] py-[calc(var(--u)*3)]"
                  style={{ background: i === 0 ? palette.fg : palette.surface, color: i === 0 ? palette.bg : palette.fg, boxShadow: `inset 0 0 0 1px ${palette.line}` }}
                >
                  <span className="block font-bold" style={{ fontSize: `calc(var(--u) * ${size})`, lineHeight: 1.22, overflowWrap: "anywhere" }}>
                    <SoftBreak text={p.title} />
                  </span>
                  <span className="t-xs mt-[calc(var(--u)*1.4)] flex flex-wrap items-center gap-x-[calc(var(--u)*1.4)] font-semibold opacity-80">
                    <span>{relationLabel(p)}</span>
                    <span className="opacity-50">·</span>
                    <span>{shortDate(p.publishedAt)}</span>
                    {p.upvotes > 0 && (
                      <>
                        <span className="opacity-50">·</span>
                        <span className="inline-flex items-center gap-[calc(var(--u)*0.8)]">
                          <HubGlyph icon="upvote" size={3} color={i === 0 ? "currentColor" : "#F97316"} />
                          {p.upvotes.toLocaleString("en-US")}
                        </span>
                      </>
                    )}
                    <ArrowUpRight className="ml-auto opacity-60 transition-opacity group-hover:opacity-100" size="1.2em" />
                  </span>
                </a>
              </li>
            ))}
          </ul>
          {more > 0 && papers.length > 0 && (
            <p className="js-sheet t-sm mt-[calc(var(--u)*2.4)] font-bold" style={{ color: "var(--soft)" }}>
              + {more.toLocaleString("en-US")} more
            </p>
          )}
          <div className="mt-[calc(var(--u)*3)] flex min-h-[calc(var(--u)*24)] flex-1">
            <HuggyFill asset={huggy} className="js-scholar" min={24} max={68} align={papers.length <= 2 ? "center" : "right"} />
          </div>
        </FitColumn>
      </div>
    </SlideShell>
  );
}
