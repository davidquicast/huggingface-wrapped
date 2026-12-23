"use client";

import gsap from "gsap";
import { useGSAP } from "@gsap/react";
import { useRef } from "react";
import { formatLanguageLabel, huggyById } from "@/domain/huggy-catalog";
import { HuggyImg } from "@/components/ui/primitives";
import { AiNote, FitColumn, FitText, Kicker, SlideShell, SoftBreak, humanTag, u, useBoxU } from "../kit";
import type { SlideProps } from "./types";

gsap.registerPlugin(useGSAP);

interface Row {
  label: string;
  count: number;
}

/**
 * "What your year was made of", as a nutrition-facts label: every task,
 * library and language with a bar sized by how many repos used it. The rows
 * grow when there are few of them; the Huggy takes the room that is left.
 */
export function StackSlide({ report, chapter, palette, active }: SlideProps) {
  const ref = useRef<HTMLDivElement>(null);
  const a = report.analytics;
  const isOrg = report.subjectType === "organization";
  const e = a.ecosystem;
  const hero = useRef<HTMLDivElement>(null);
  const room = useBoxU(hero);
  const huggy = huggyById(chapter.huggy);

  const tasks: Row[] = e.topTasks.filter((t) => t.tag !== "other").slice(0, 3).map((t) => ({ label: humanTag(t.tag), count: t.count }));
  const tools: Row[] = [
    ...e.topLibraries.map((l) => ({ label: l.name, count: l.count })),
    ...e.spaceSdks.map((s) => ({ label: `${humanTag(s.sdk)} Space`, count: s.count })),
  ]
    .sort((x, y) => y.count - x.count)
    .slice(0, 3);
  // Codes the platform has no name for ("AAK") mean nothing to a reader: they only count.
  const named = e.languages.map((l) => ({ label: formatLanguageLabel(l.code), code: l.code, count: l.count })).filter((l) => l.label.toLowerCase() !== l.code.trim().toLowerCase());
  const langs = named.slice(0, 5);
  const otherLangs = (e.languagesTotal ?? e.languages.length) - langs.length;
  const analyzed = e.reposAnalyzed;
  // Own repos (new + kept alive) are the total Creations and Persona show. Org
  // work comes on top, and says so when only its most popular repos were read.
  const repos = a.created2026.total.value + a.maintained2026.total.value;
  const inOrgs = analyzed?.inOrgs ?? 0;
  const orgWork = Math.max(inOrgs, a.orgWork2026 ? a.orgWork2026.created + a.orgWork2026.maintained : 0);
  const ownText = `${repos.toLocaleString("en-US")} ${repos === 1 ? "repo" : "repos"}`;
  const orgText = inOrgs === 0 ? "" : inOrgs < orgWork ? `top ${inOrgs} of ${orgWork.toLocaleString("en-US")} in orgs` : `${inOrgs} in orgs`;
  const max = Math.max(1, ...tasks.map((r) => r.count), ...tools.map((r) => r.count));

  const title = e.modalityFocus || "A bit of everything";
  // 1 = three or fewer rows, 0 = a full label.
  const lines = tasks.length + tools.length + (tasks.length ? 1 : 0) + (tools.length ? 1 : 0) + (langs.length ? 2 : 0);
  const air = Math.max(0, Math.min(1, (10 - lines) / 6));
  const rowU = 4.2 + air * 1.6;
  const padU = 1 + air * 1.1;

  useGSAP(
    () => {
      if (!active) return;
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        gsap
          .timeline({ defaults: { ease: "power4.out" } })
          .from(".js-kicker", { x: -20, opacity: 0, duration: 0.6 })
          .from(".js-title", { yPercent: 30, opacity: 0, duration: 0.9 }, 0.1)
          .from(".js-label", { y: 60, opacity: 0, duration: 0.9 }, 0.25)
          .from(".js-bar", { scaleX: 0, transformOrigin: "left", stagger: 0.08, duration: 0.9 }, 0.8)
          .from(".js-lang", { y: 8, opacity: 0, stagger: 0.04, duration: 0.4 }, 1.1)
          .from(".js-peek", { y: "35%", opacity: 0, duration: 0.8, ease: "back.out(1.6)" }, 0.6);
      });
      return () => mm.revert();
    },
    { scope: ref, dependencies: [active] },
  );

  const section = (name: string, rows: Row[]) =>
    rows.length === 0 ? null : (
      <div>
        <div className="flex items-baseline justify-between border-b-[calc(var(--u)*0.5)] border-[#0B0F19] pb-[calc(var(--u)*0.9)] leading-none">
          <span className="font-black" style={{ fontSize: u(rowU) }}>
            {name}
          </span>
          <span className="font-semibold text-[#4A4E5A]" style={{ fontSize: u(3.2) }}>
            repos
          </span>
        </div>
        {rows.map((r) => (
          <div key={r.label} className="relative flex w-full items-center justify-between gap-[calc(var(--u)*3)] border-b border-[#0B0F19]/20 leading-[1.2]" style={{ fontSize: u(rowU), paddingBlock: u(padU) }}>
            <span className="js-bar absolute inset-y-[12%] left-0 rounded-r-[calc(var(--u)*1)] bg-[#FFD21E]" style={{ width: `${Math.max(1.5, (r.count / max) * 100)}%`, opacity: 0.25 + 0.75 * (r.count / max) }} />
            <span className="relative min-w-0 pl-[calc(var(--u)*1.6)] font-semibold [overflow-wrap:anywhere]">
              <SoftBreak text={r.label} />
            </span>
            <span className="relative shrink-0 pr-[calc(var(--u)*1.2)] font-black tabular-nums">{r.count.toLocaleString("en-US")}</span>
          </div>
        ))}
      </div>
    );

  // The Huggy stands on the label: as big as the room above it allows.
  // Side by side with the title until there is room for both, one above the other.
  const besides = room ? room.h < 84 : true;
  const huggyU = room ? Math.max(26, Math.min(besides ? 42 : 60, besides ? 30 + (room.h - 34) * 0.7 : room.h - 32)) : 30;
  // "Other" is the Hub's catch-all task, not something a year was about.
  const note = report.narrative.craftObservation;
  const closing = e.topTasks[0]?.tag === "other" && /\bwas other\b/i.test(note) ? undefined : note;

  return (
    <SlideShell palette={palette}>
      <div ref={ref} className="relative h-full">
        <FitColumn fitKey={`${report.profile.handle}:${lines}`}>
          <Kicker>{isOrg ? "What their year was made of" : "What your year was made of"}</Kicker>

          <div ref={hero} className="relative mt-[calc(var(--u)*3)] min-h-[calc(var(--u)*30)] flex-1">
            <div style={{ width: besides ? u(86 - huggyU + 2) : "100%" }}>
              <FitText as="h3" text={title} max={besides ? 9.4 : 13} min={5.6} lines={3} className="js-title display leading-[0.97]" />
            </div>
            <HuggyImg asset={huggy} className="js-peek pointer-events-none absolute -bottom-[calc(var(--u)*2.5)] -right-[calc(var(--u)*2)] z-10" style={{ width: u(huggyU) }} />
          </div>

          <div className="js-label relative rounded-[calc(var(--u)*2.4)] bg-[#FFFDF4] px-[calc(var(--u)*4.5)] pb-[calc(var(--u)*3.6)] pt-[calc(var(--u)*4)] text-[#0B0F19]" style={{ boxShadow: "0 24px 40px -26px rgba(0,0,0,0.75)" }} data-interactive>
            <p className="display leading-none" style={{ fontSize: u(9.5) }}>
              Made of
            </p>
            <p className="mt-[calc(var(--u)*1.2)] flex justify-between gap-[calc(var(--u)*3)] border-b-[calc(var(--u)*1.4)] border-[#0B0F19] pb-[calc(var(--u)*1.4)] font-semibold leading-[1.2]" style={{ fontSize: u(3.4) }}>
              <span className="whitespace-nowrap">Serving size: one year</span>
              <span className="text-right">
                {(repos > 0 || !orgText) && <span className="block">{ownText}</span>}
                {orgText && <span className="block">{repos > 0 ? `+ ${orgText}` : orgText}</span>}
              </span>
            </p>
            <div className="mt-[calc(var(--u)*2.4)]" style={{ display: "grid", gap: u(2.4 + air) }}>
              {section("What it does", tasks)}
              {section("What it runs on", tools)}
              {langs.length > 0 && (
                <div>
                  <p className="border-b-[calc(var(--u)*0.5)] border-[#0B0F19] pb-[calc(var(--u)*0.9)] font-black leading-none" style={{ fontSize: u(rowU) }}>
                    What it speaks
                  </p>
                  <p className="mt-[calc(var(--u)*1.6)] flex flex-wrap gap-x-[calc(var(--u)*2.6)] gap-y-[calc(var(--u)*0.6)] leading-[1.3]" style={{ fontSize: u(3.6) }}>
                    {langs.map((l) => (
                      <span key={l.label} className="js-lang">
                        <b>{l.label}</b> <span className="tabular-nums text-[#4A4E5A]">{l.count}</span>
                      </span>
                    ))}
                    {otherLangs > 0 && <span className="js-lang text-[#4A4E5A]">and {otherLangs.toLocaleString("en-US")} more</span>}
                  </p>
                </div>
              )}
              {tasks.length + tools.length === 0 && langs.length === 0 && (
                <p className="font-semibold leading-[1.3]" style={{ fontSize: u(4) }}>
                  No tags on these repos, so the recipe stays a secret.
                </p>
              )}
            </div>
          </div>

          <AiNote text={closing} active={active} delay={1300} size="t-sm" className="mt-[calc(var(--u)*4)]" />
        </FitColumn>
      </div>
    </SlideShell>
  );
}
