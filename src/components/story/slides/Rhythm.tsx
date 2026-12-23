"use client";

import gsap from "gsap";
import { useGSAP } from "@gsap/react";
import { useRef, useState } from "react";
import { huggyById } from "@/domain/huggy-catalog";
import type { MonthlyCadence } from "@/domain/types";
import { HuggyImg } from "@/components/ui/primitives";
import { AiNote, ConfettiBurst, FitColumn, FitText, GuessBar, HuggyFoot, Kicker, SlideShell, u, useGuess, verdictColors, VerdictTag } from "../kit";
import type { SlideProps } from "./types";

gsap.registerPlugin(useGSAP);

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** How much happened in a month and its two biggest things, in words. */
function told(m: MonthlyCadence, limit = 2): string {
  const all = ([
    [m.modelsCreated, "new model", "new models"],
    [m.datasetsCreated, "new dataset", "new datasets"],
    [m.spacesCreated, "new Space", "new Spaces"],
    [m.reposMaintained, "older repo updated", "older repos updated"],
    [m.orgWork ?? 0, "repo in orgs", "repos in orgs"],
    [m.likesGiven, "like", "likes"],
    [m.otherActions ?? 0, "other action", "other actions"],
  ] as const)
    .filter(([n]) => n > 0)
    .sort((x, y) => Number(x[1] === "other action") - Number(y[1] === "other action") || y[0] - x[0]);
  const shown = all.slice(0, limit);
  const list = shown.map(([n, one, many]) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`).join(", ");
  const total = `${m.totalEvents.toLocaleString("en-US")} ${m.totalEvents === 1 ? "thing" : "things"}`;
  if (!list) return total;
  // "Including" only when something is left out.
  return shown.reduce((sum, [n]) => sum + n, 0) === m.totalEvents ? `${total}: ${list}` : `${total}, including ${list}`;
}

const hourLabel = (h: number) => `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? "am" : "pm"}`;

/** Time to read the question, look at the months and pick one. */
const GUESS_MS = 15000;

export function RhythmSlide({ report, chapter, palette, active }: SlideProps) {
  const isOrg = report.subjectType === "organization";
  const Your = isOrg ? "Their" : "Your";
  const ref = useRef<HTMLDivElement>(null);
  const t = report.analytics.temporal;
  const busiest = t.monthly.reduce((m, x, i, arr) => (x.totalEvents > arr[m]!.totalEvents ? i : m), 0);
  /** Month being read; null = the busiest one, which is always the only yellow bar. */
  const [look, setLook] = useState<number | null>(null);
  const maxMonth = Math.max(1, ...t.monthly.map((m) => m.totalEvents));
  const maxHour = Math.max(1, ...t.hourHistogram);
  const maxDay = Math.max(1, ...t.weekdayHistogram);
  const topDay = t.weekdayHistogram.reduce((m, x, i, arr) => (x > arr[m]! ? i : m), 0);
  const huggy = huggyById(chapter.huggy);
  const activeMonths = t.monthly.filter((m) => m.totalEvents > 0).length;
  const g = useGuess<number>(active, activeMonths >= 2, GUESS_MS, (m) => m === busiest);
  const asking = g.phase === "guess";
  const right = g.pick === busiest;
  const best = t.monthly[busiest]!;
  const read = t.monthly[look ?? busiest]!;
  const hasHours = t.peakLocalHour !== null && t.peakLocalHour !== undefined && t.hourHistogram.some((v) => v > 0);
  const hasDays = t.weekdayHistogram.some((v) => v > 0);
  // The month is already the headline: a closing line that only repeats it adds nothing.
  const note = report.narrative.rhythmNote;
  const closing = note && !(note.includes(best.monthName) && note.length < 60) ? note : undefined;

  useGSAP(
    () => {
      if (!active) return;
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        if (asking) {
          gsap
            .timeline({ defaults: { ease: "power4.out" } })
            .from(".js-kicker", { x: -20, opacity: 0, duration: 0.6 })
            .from(".js-q", { y: 20, opacity: 0, duration: 0.7, stagger: 0.08 }, 0.1)
            .from(".js-tile", { y: 16, opacity: 0, duration: 0.45, stagger: 0.03 }, 0.35)
            .from(".js-clock-huggy", { y: "35%", opacity: 0, duration: 0.8, ease: "back.out(1.6)" }, 0.5);
        } else {
          gsap
            .timeline({ defaults: { ease: "power4.out" } })
            .from(".js-month", { y: 24, opacity: 0, duration: 0.7, stagger: 0.08 })
            .from(".js-clock-huggy", { y: 24, opacity: 0, duration: 0.7, ease: "back.out(1.6)" }, 0.1)
            .from(".js-bar", { scaleY: 0, transformOrigin: "bottom", stagger: 0.035, duration: 0.7 }, 0.2)
            .from(".js-panel", { y: 18, opacity: 0, stagger: 0.1, duration: 0.6 }, 0.6);
        }
      });
      return () => mm.revert();
    },
    { scope: ref, dependencies: [active, asking] },
  );

  if (asking) {
    return (
      <SlideShell palette={palette}>
        <div ref={ref} className="relative h-full">
          <FitColumn fitKey="guess">
            <Kicker>When it all happened</Kicker>
            <h3 className="display mt-[calc(var(--u)*3.4)] leading-[0.95]" style={{ fontSize: u(11) }}>
              <span className="js-q block">Which month was</span>
              <span className="js-q serif block font-normal" style={{ color: palette.accentText }}>
                {isOrg ? "their busiest?" : "your busiest?"}
              </span>
            </h3>
            <div className="js-q mt-[calc(var(--u)*4)]">
              <GuessBar ms={GUESS_MS} running={active} left={g.left} onSkip={g.skip} prompt="Tap a month" />
            </div>
            <div className="mt-[calc(var(--u)*4)] grid grid-cols-3 gap-[calc(var(--u)*2.2)]" data-interactive role="group" aria-label="Guess the busiest month">
              {t.monthly.map((m, i) => (
                <button
                  key={m.shortName}
                  type="button"
                  onClick={() => g.choose(i)}
                  aria-label={`Guess ${m.monthName}`}
                  className="js-tile display grid h-[calc(var(--u)*16.6)] place-items-center rounded-[calc(var(--u)*2.8)] leading-none hover:bg-[color-mix(in_srgb,var(--fg)_14%,var(--surface))]"
                  style={{ backgroundColor: palette.surface, boxShadow: `inset 0 0 0 1px ${palette.line}`, fontSize: u(6.6) }}
                >
                  {m.shortName}
                </button>
              ))}
            </div>
            <HuggyFoot asset={huggy} className="js-clock-huggy">
              <p className="js-q">New repos, updates, likes and everything else {isOrg ? "they" : "you"} did in public.</p>
            </HuggyFoot>
          </FitColumn>
        </div>
      </SlideShell>
    );
  }

  const tone = verdictColors(palette.dark);
  const intro = activeMonths === 1 ? "It all happened in" : `${Your} busiest month was`;
  const things = (n: number) => `${n.toLocaleString("en-US")} ${n === 1 ? "thing" : "things"}`;

  return (
    <SlideShell palette={palette}>
      <div ref={ref} className="relative h-full">
        <FitColumn fitKey={`${busiest}:${g.pick}`}>
          <Kicker>When it all happened</Kicker>

          <div className="relative mt-[calc(var(--u)*3)] flex items-center gap-[calc(var(--u)*2)]">
            <div className="min-w-0 flex-1">
              {g.guessed && (
                <p className="js-month mb-[calc(var(--u)*2)]" style={{ fontSize: u(3.8) }}>
                  <VerdictTag right={right} dark={palette.dark}>
                    {right ? "You got it" : `You said ${t.monthly[g.pick!]!.monthName}`}
                  </VerdictTag>
                </p>
              )}
              <p className="js-month font-semibold leading-[1.2]" style={{ color: "var(--soft)", fontSize: u(4.4) }}>
                {intro}
              </p>
              <FitText text={best.monthName} max={19} min={11} className="js-month serif mt-[calc(var(--u)*0.6)] leading-[0.95]" style={{ color: g.guessed ? tone.right : palette.accentText }} />
              <p className="js-month mt-[calc(var(--u)*1.6)] font-semibold leading-[1.3]" style={{ fontSize: u(3.8) }}>
                {told(best)}
              </p>
            </div>
            <HuggyImg asset={huggy} className="js-clock-huggy -mr-[calc(var(--u)*3)] w-[calc(var(--u)*36)] shrink-0" />
          </div>
          <ConfettiBurst fire={active && g.guessed && right} colors={[palette.accent, palette.fg, "#FFD21E", "#FF9D00"]} className="left-[30%] top-[16%]" />

          {/* The year, one bar per month. The busiest stands out: yellow, or green once guessed. A wrong guess is red. */}
          <div className="mt-[calc(var(--u)*4)] flex min-h-[calc(var(--u)*36)] flex-1 flex-col" data-interactive>
            <div className="flex flex-1 gap-[calc(var(--u)*1.2)]">
              {t.monthly.map((m, i) => {
                const top = i === busiest;
                const on = look === i && !top;
                const mine = g.pick === i && !right;
                const mark = top ? (g.guessed ? tone.right : palette.accent) : mine ? tone.wrong : null;
                return (
                  <button
                    key={m.shortName}
                    type="button"
                    onClick={() => setLook(look === i || top ? null : i)}
                    aria-label={`${m.monthName}: ${things(m.totalEvents)}`}
                    aria-pressed={on}
                    className="relative flex-1"
                  >
                    <span className="absolute inset-x-0 bottom-0 top-[calc(var(--u)*5)] flex flex-col justify-end">
                      {(top || on || mine) && (
                        <span className="mb-[calc(var(--u)*1)] w-full whitespace-nowrap text-center font-bold leading-none tabular-nums" style={{ color: mark ?? palette.fg, fontSize: u(m.totalEvents > 9999 ? 2.8 : 3.4) }}>
                          {m.totalEvents > 9999 ? `${Math.round(m.totalEvents / 1000)}K` : m.totalEvents}
                        </span>
                      )}
                      <span
                        className="js-bar block w-full shrink-0 rounded-t-[calc(var(--u)*1.2)] rounded-b-[calc(var(--u)*0.4)]"
                        style={{
                          height: m.totalEvents ? `${Math.max(3, (m.totalEvents / maxMonth) * 88)}%` : u(0.5),
                          backgroundColor: mark ?? `color-mix(in srgb, ${palette.fg} ${on ? 80 : 30}%, ${palette.bg})`,
                        }}
                      />
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="mt-[calc(var(--u)*1.6)] flex gap-[calc(var(--u)*1.2)] leading-none">
              {t.monthly.map((m, i) => (
                <span key={m.shortName} className="flex flex-1 justify-center font-bold" style={{ color: i === busiest ? (g.guessed ? tone.right : palette.accent) : i === g.pick ? tone.wrong : i === look ? palette.fg : "var(--soft)", fontSize: u(3.1) }}>
                  {m.shortName.slice(0, 3)}
                </span>
              ))}
            </div>
            {(look !== null || (g.guessed && !right)) && (
              <p className="mt-[calc(var(--u)*2.2)] font-semibold leading-[1.3]" style={{ fontSize: u(3.6), color: "var(--soft)" }} aria-live="polite">
                {(() => {
                  const m = look !== null ? read : t.monthly[g.pick!]!;
                  return `${m.monthName}, ${m.totalEvents ? told(m) : "a quiet month"}`;
                })()}
              </p>
            )}
          </div>

          {/* The day and the week */}
          {(hasHours || hasDays) && (
            <div className="mt-[calc(var(--u)*4)] grid gap-[calc(var(--u)*2.6)]" style={{ gridTemplateColumns: hasHours && hasDays ? "1fr 1fr" : "1fr" }}>
              {hasHours && (
                <div className="js-panel flex flex-col rounded-[calc(var(--u)*3.4)] p-[calc(var(--u)*3)]" style={{ background: palette.surface, boxShadow: `inset 0 0 0 1px ${palette.line}` }}>
                  <p className="font-semibold leading-none" style={{ color: "var(--soft)", fontSize: u(3.3) }}>
                    Time of day
                  </p>
                  <svg viewBox="0 0 216 178" className="mx-auto mt-[calc(var(--u)*1.4)] block w-full" style={{ maxWidth: u(44) }} role="img" aria-label={`Most active around ${hourLabel(t.peakLocalHour!)}`}>
                    {t.hourHistogram.map((v, h) => {
                      const ang = (h / 24) * Math.PI * 2 - Math.PI / 2;
                      const peak = h === t.peakLocalHour;
                      const r0 = 41;
                      const r1 = r0 + 3 + (v / maxHour) * 19;
                      return (
                        <line
                          key={h}
                          x1={108 + Math.cos(ang) * r0}
                          y1={86 + Math.sin(ang) * r0}
                          x2={108 + Math.cos(ang) * r1}
                          y2={86 + Math.sin(ang) * r1}
                          stroke={peak ? palette.accent : palette.fg}
                          strokeOpacity={peak ? 1 : v > 0 ? 0.6 : 0.2}
                          strokeWidth={peak ? 8 : 6}
                          strokeLinecap="round"
                        />
                      );
                    })}
                    <text x={108} y={94} textAnchor="middle" fontFamily="Source Sans 3" fontWeight={900} fontSize={23} letterSpacing={-0.6} fill={palette.accent}>
                      {hourLabel(t.peakLocalHour!)}
                    </text>
                    {(
                      [
                        [108, 13, "12 am", "middle"],
                        [180, 92, "6 am", "start"],
                        [108, 168, "12 pm", "middle"],
                        [36, 92, "6 pm", "end"],
                      ] as const
                    ).map(([x, y, l, anchor]) => (
                      <text key={l} x={x} y={y} textAnchor={anchor} fontFamily="Source Sans 3" fontWeight={600} fontSize={17} fill={palette.fgSoft}>
                        {l}
                      </text>
                    ))}
                  </svg>
                  {t.chronotype && (
                    <p className="mt-auto pt-[calc(var(--u)*2)] text-center font-bold leading-none" style={{ fontSize: u(4) }}>
                      {t.chronotype.title}
                      <span className="mt-[calc(var(--u)*1.2)] block font-semibold" style={{ color: "var(--soft)", fontSize: u(3.1) }}>
                        busiest {t.chronotype.windowLabel.replace(/\s*[\u2012-\u2015]\s*/, " to ")}
                      </span>
                    </p>
                  )}
                </div>
              )}
              {hasDays && (
                <div className="js-panel flex flex-col rounded-[calc(var(--u)*3.4)] p-[calc(var(--u)*3)]" style={{ background: palette.surface, boxShadow: `inset 0 0 0 1px ${palette.line}` }}>
                  <p className="font-semibold leading-none" style={{ color: "var(--soft)", fontSize: u(3.3) }}>
                    Day of the week
                  </p>
                  <div className="relative mt-[calc(var(--u)*2.4)] min-h-[calc(var(--u)*22)] flex-1">
                    <div className="absolute inset-0 flex items-end gap-[calc(var(--u)*1.2)]">
                    {t.weekdayHistogram.map((v, d) => (
                      <span
                        key={d}
                        className="block flex-1 rounded-[calc(var(--u)*1)]"
                        style={{ height: `${Math.max(4, (v / maxDay) * 100)}%`, background: d === topDay ? palette.accent : `color-mix(in srgb, ${palette.fg} ${v ? 34 : 16}%, ${palette.surface})` }}
                      />
                    ))}
                    </div>
                  </div>
                  <div className="mt-[calc(var(--u)*1.4)] flex gap-[calc(var(--u)*1.2)] leading-none" aria-hidden>
                    {DAYS.map((d, i) => (
                      <span key={d} className="flex-1 text-center font-bold" style={{ fontSize: u(3.2), color: i === topDay ? palette.accent : "var(--soft)" }}>
                        {d.slice(0, 1)}
                      </span>
                    ))}
                  </div>
                  <p className="pt-[calc(var(--u)*2.4)] text-center font-bold leading-none" style={{ fontSize: u(4) }}>
                    {DAYS[topDay]}
                    <span className="mt-[calc(var(--u)*1.2)] block font-semibold" style={{ color: "var(--soft)", fontSize: u(3.1) }}>
                      {t.weekendSharePct !== null ? `${Math.round(t.weekendSharePct)}% on weekends` : "top day"}
                    </span>
                  </p>
                </div>
              )}
            </div>
          )}

          <AiNote text={closing} active={active} delay={1300} size="t-sm" className="mt-[calc(var(--u)*3.4)]" />
        </FitColumn>
      </div>
    </SlideShell>
  );
}
