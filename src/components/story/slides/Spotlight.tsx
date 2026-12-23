"use client";
import { canGuessHit, hitMetricOf, rankHits } from "@/domain/hits";

import gsap from "gsap";
import { useGSAP } from "@gsap/react";
import { ArrowUpRight, Check, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Palette } from "@/design/tokens";
import type { HuggyAsset } from "@/domain/huggy-catalog";
import { huggyById } from "@/domain/huggy-catalog";
import { compactNumber } from "@/domain/share-card-model";
import type { RepoArtifact } from "@/domain/types";
import { CountUp, Tilt } from "@/components/ui/motion";
import { HuggyImg } from "@/components/ui/primitives";
import { AiNote, ConfettiBurst, FitColumn, FitText, GuessBar, HuggyFoot, KIND_COLOR, KIND_LABEL, Kicker, RepoGlyph, SlideShell, humanTag, repoUrl, shortDate, u, useBoxU, useGuess, verdictColors, VerdictTag, useHold } from "../kit";
import { IsoRepo } from "../iso";
import type { SlideProps } from "./types";

gsap.registerPlugin(useGSAP);

/** Time to read the question and the three options before the answer shows. */
const GUESS_MS = 15000;
/** How long the in-place results stay before the trading card. */
const RESULTS_MS = 3400;

/** A real clue per option (what it is, when it shipped), never the numbers being guessed. */
function clue(r: RepoArtifact): string {
  const what = r.pipelineTag && r.pipelineTag !== "other" ? humanTag(r.pipelineTag) : r.sdk ? `${humanTag(r.sdk)} app` : r.libraryName ?? null;
  const at = r.activityType === "created_2026" ? `launched ${shortDate(r.createdAt)}` : `updated ${shortDate(r.lastModified)}`;
  return [KIND_LABEL[r.kind].one, what, at.replace(/ /g, "\u00a0")].filter(Boolean).join(" · ");
}

/** The card's picture: the repo as an object and the Huggy, both sized for the window they get. */
function ArtWindow({ r, huggy, palette, date }: { r: RepoArtifact; huggy: HuggyAsset; palette: Palette; date: string }) {
  const box = useRef<HTMLDivElement>(null);
  const b = useBoxU(box);
  const h = b?.h ?? 40;
  const main = KIND_COLOR[r.kind].main;
  const hug = Math.min(58, h * 0.82);
  const iso = Math.min(38, Math.max(24, h * 0.48));
  return (
    <div
      ref={box}
      className="relative min-h-[calc(var(--u)*32)] flex-1 overflow-hidden rounded-[calc(var(--u)*2.6)]"
      style={{ background: `color-mix(in srgb, ${main} 26%, ${palette.bg})`, boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${main} 60%, transparent)` }}
    >
      <IsoRepo kind={r.kind} size={iso} rim="rgba(255,255,255,0.34)" className="absolute left-[calc(var(--u)*3)]" style={{ top: u(9 + Math.max(0, (h - 14 - iso) * 0.16)) }} />
      <HuggyImg asset={huggy} className="absolute -right-[calc(var(--u)*0.5)] bottom-0" style={{ width: u(hug) }} />
      <span className="absolute left-[calc(var(--u)*3)] top-[calc(var(--u)*3)] inline-flex items-center gap-[calc(var(--u)*1.4)] font-bold leading-none" style={{ fontSize: u(3.8) }}>
        <RepoGlyph kind={r.kind} size={5.4} />
        {KIND_LABEL[r.kind].one}
      </span>
      <span className="absolute right-[calc(var(--u)*3)] top-[calc(var(--u)*3)] font-bold leading-none" style={{ fontSize: u(3.4), lineHeight: 1.6 }}>
        {date}
      </span>
    </div>
  );
}

/** A model and a Space can share one name, so the id alone does not tell them apart. */
const keyOf = (r: RepoArtifact) => `${r.kind}:${r.id}`;

export function SpotlightSlide({ report, chapter, palette, active }: SlideProps) {
  const ref = useRef<HTMLDivElement>(null);
  const a = report.analytics;
  const isOrg = report.subjectType === "organization";
  const ranked = useMemo<RepoArtifact[]>(() => rankHits(a), [a]);
  // Shown in a neutral order so the layout doesn't give the answer away.
  const options = useMemo(() => ranked.slice().sort((x, y) => x.name.localeCompare(y.name)), [ranked]);
  const metric = hitMetricOf(a);
  const best = ranked[0]?.[metric] ?? 0;
  // A tie for first place makes every tied repo a right answer; if all tie there is nothing to guess.
  const canGuess = canGuessHit(a);
  const isRight = (id: string | null) => ranked.some((x) => keyOf(x) === id && x[metric] === best);
  const g = useGuess<string>(active, canGuess, GUESS_MS, isRight);
  const [i, setI] = useState(0);
  const r = ranked[i] ?? ranked[0];
  const huggy = huggyById(chapter.huggy);
  // guess → results (the same three rows, now with their numbers) → card.
  const [card, setCard] = useState(!canGuess);
  const results = g.phase === "reveal" && !card;
  useHold("guess-results", active && results);
  useEffect(() => {
    if (!active || !results) return;
    const t = window.setTimeout(() => setCard(true), RESULTS_MS);
    return () => window.clearTimeout(t);
  }, [active, results]);

  useGSAP(
    () => {
      if (!active) return;
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        if (g.phase === "guess") {
          gsap
            .timeline({ defaults: { ease: "power4.out" } })
            .from(".js-kicker", { x: -20, opacity: 0, duration: 0.6 })
            .from(".js-q", { yPercent: 40, opacity: 0, duration: 0.8, stagger: 0.08 }, 0.1)
            .from(".js-opt", { y: 40, opacity: 0, rotate: (k) => (k - 1) * 3, stagger: 0.09, duration: 0.7, ease: "back.out(1.6)" }, 0.35)
            .from(".js-peek", { y: "60%", opacity: 0, duration: 0.9, ease: "back.out(2)" }, 0.6);
        } else if (!card) {
          gsap
            .timeline({ defaults: { ease: "power3.out" } })
            .from(".js-verdict", { y: 16, opacity: 0, duration: 0.5 })
            .from(".js-fill", { scaleX: 0, transformOrigin: "left", duration: 0.9, stagger: 0.1, ease: "power2.out" }, 0.15)
            .from(".js-num", { opacity: 0, y: 6, stagger: 0.12, duration: 0.4 }, 0.5)
            .from(".js-badge", { scale: 0, opacity: 0, duration: 0.4, ease: "back.out(2.4)" }, 0.8);
        } else {
          gsap
            .timeline({ defaults: { ease: "power4.out" } })
            .from(".js-trophy", { rotateY: -60, y: 24, scale: 0.94, opacity: 0, duration: 0.8, transformPerspective: 900 })
            .from(".js-stat", { y: 10, opacity: 0, stagger: 0.05, duration: 0.4 }, 0.35)
            .from(".js-rank", { y: 10, opacity: 0, stagger: 0.05, duration: 0.4 }, 0.45)
            .from(".js-ainote", { y: 14, opacity: 0, duration: 0.4 }, 0.6);
        }
      });
      return () => mm.revert();
    },
    { scope: ref, dependencies: [active, g.phase, card] },
  );

  const swap = (n: number) => {
    if (n === i) return;
    gsap.fromTo(ref.current?.querySelector(".js-card-face") ?? null, { rotateY: n > i ? -90 : 90, opacity: 0.3 }, { rotateY: 0, opacity: 1, duration: 0.6, ease: "power3.out" });
    setI(n);
  };

  if (!r) return <SlideShell palette={palette}>{null}</SlideShell>;
  const isNew = r.activityType === "created_2026";
  const winner = ranked[0]!;
  const right = isRight(g.pick);
  const tone = verdictColors(palette.dark);

  const kicker = isNew ? isOrg ? "Their hit of the year" : "Your hit of the year" : isOrg ? "The one they kept coming back to" : "The one you kept coming back to";

  if (g.phase === "guess") {
    return (
      <SlideShell palette={palette}>
        <div ref={ref} className="relative h-full">
          <FitColumn fitKey={`${winner.id}:guess`}>
            {/* The other kickers say whether the winner is new, and so do the clues below. */}
            <Kicker>{isOrg ? "Their hit of the year" : "Your hit of the year"}</Kicker>
            <h3 className="display mt-[calc(var(--u)*3.4)] leading-[0.95]" style={{ fontSize: u(11) }}>
              <span className="js-q block">Which of these</span>
              <span className="js-q serif block font-normal" style={{ color: palette.accentText }}>
                {metric === "likes" ? "got the most likes?" : "got the most downloads?"}
              </span>
            </h3>
            <div className="js-q mt-[calc(var(--u)*4)]">
              <GuessBar ms={GUESS_MS} running={active} left={g.left} onSkip={g.skip} prompt="Tap your guess" />
            </div>

            <div className="mt-[calc(var(--u)*4)] flex flex-col gap-[calc(var(--u)*2.6)]" data-interactive role="group" aria-label="Guess the top repo">
              {options.map((x) => (
                <button
                  key={keyOf(x)}
                  type="button"
                  onClick={() => g.choose(keyOf(x))}
                  className="js-opt flex min-h-[calc(var(--u)*22)] items-center gap-[calc(var(--u)*3.4)] rounded-[calc(var(--u)*3.4)] px-[calc(var(--u)*3.4)] py-[calc(var(--u)*2.8)] text-left"
                  style={{ backgroundColor: palette.surface, boxShadow: `inset 0 0 0 1px ${palette.line}` }}
                >
                  <span
                    className="grid h-[calc(var(--u)*14)] w-[calc(var(--u)*14)] shrink-0 place-items-center rounded-[calc(var(--u)*2.8)]"
                    style={{ background: `color-mix(in srgb, ${KIND_COLOR[x.kind].main} 24%, transparent)`, boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${KIND_COLOR[x.kind].main} 70%, transparent)` }}
                  >
                    <IsoRepo kind={x.kind} size={11} rim="rgba(255,255,255,0.34)" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <FitText text={x.name} max={5.4} min={3.5} lines={x.name.length > 56 ? 3 : 2} className="font-bold leading-[1.12]" />
                    <span className="mt-[calc(var(--u)*1.1)] block font-semibold leading-[1.25]" style={{ color: "var(--soft)", fontSize: u(3.3) }}>
                      {clue(x)}
                    </span>
                  </span>
                </button>
              ))}
            </div>

            <HuggyFoot asset={huggy} className="js-peek">
              <p className="js-q">{metric === "likes" ? "Likes since launch. Only one came first." : "Downloads of the last 30 days. Only one came first."}</p>
            </HuggyFoot>
          </FitColumn>
        </div>
      </SlideShell>
    );
  }

  if (results) {
    const top = Math.max(1, ...ranked.map((x) => x[metric]));
    const verdict = g.guessed ? (right ? isOrg ? "You know their work." : "You know your work." : `${winner.name} won.`) : winner.name;
    return (
      <SlideShell palette={palette}>
        <div ref={ref} className="relative h-full">
          <FitColumn fitKey={`${winner.id}:results`}>
            <Kicker>{kicker}</Kicker>
            <h3 className="js-verdict mt-[calc(var(--u)*3.4)]" aria-live="polite">
              <span className="display block leading-[0.95]" style={{ fontSize: u(11), color: g.guessed ? (right ? tone.right : tone.wrong) : undefined }}>
                {g.guessed ? (right ? "Called it." : "Not this one.") : "And the winner is"}
              </span>
              <FitText text={verdict} max={11} min={5} lines={verdict.length > 60 ? 3 : 2} className="serif mt-[calc(var(--u)*0.6)] leading-[1.02]" style={{ color: palette.accentText }} />
            </h3>
            <ConfettiBurst fire={active && g.guessed && right} colors={[palette.accent, palette.fg, "#FFD21E", "#FF9D00"]} className="top-[22%]" />

            {/* Now in order, so first really is first. */}
            <div className="mt-[calc(var(--u)*5)] flex flex-col gap-[calc(var(--u)*2.6)]" data-interactive>
              {ranked.map((x, n) => {
                // Repos with the same number share the place.
                const won = x[metric] === best;
                const place = ranked.filter((y) => y[metric] > x[metric]).length + 1;
                const mine = keyOf(x) === g.pick;
                // After a guess: the right answer in green, a wrong pick in red. Without one, just the winner.
                const mark = won ? (g.guessed ? tone.right : palette.accent) : mine ? tone.wrong : null;
                return (
                  <div
                    key={keyOf(x)}
                    className="relative rounded-[calc(var(--u)*3.4)] p-[calc(var(--u)*3.4)]"
                    style={{ backgroundColor: palette.surface, boxShadow: mark ? `inset 0 0 0 calc(var(--u)*0.6) ${mark}` : `inset 0 0 0 1px ${palette.line}` }}
                  >
                    <div className="flex items-center gap-[calc(var(--u)*2.8)]">
                      <span className="display w-[calc(var(--u)*6)] shrink-0 text-center leading-none" style={{ fontSize: u(9), color: mark ?? "var(--soft)" }}>
                        {place}
                      </span>
                      <span className="min-w-0 flex-1">
                        <FitText text={x.name} max={5.2} min={3.5} lines={x.name.length > 56 ? 3 : 2} className="font-bold leading-[1.12]" />
                        <span className="js-num mt-[calc(var(--u)*0.8)] flex flex-wrap items-center gap-x-[calc(var(--u)*2)] gap-y-[calc(var(--u)*0.6)] font-semibold leading-[1.25]" style={{ color: "var(--soft)", fontSize: u(3.4) }}>
                          <span>
                            {x.kind === "space" ? "" : `${compactNumber(x.downloads)} ${x.downloads === 1 ? "download" : "downloads"} · `}
                            {compactNumber(x.likes)} {x.likes === 1 ? "like" : "likes"}
                          </span>
                          {g.guessed && (mine || won) && (
                            <span className="js-badge inline-flex" style={{ fontSize: u(3) }}>
                              <VerdictTag right={won} dark={palette.dark}>
                                {mine ? "Your pick" : "Right answer"}
                              </VerdictTag>
                            </span>
                          )}
                        </span>
                      </span>
                    </div>
                    <div className="mt-[calc(var(--u)*2.4)] h-[calc(var(--u)*1.6)] overflow-hidden rounded-full" style={{ background: `color-mix(in srgb, ${palette.fg} 12%, transparent)` }}>
                      <div className="js-fill h-full rounded-full" style={{ width: `${Math.max(3, (x[metric] / top) * 100)}%`, background: mark ?? `color-mix(in srgb, ${palette.fg} 50%, transparent)` }} />
                    </div>
                  </div>
                );
              })}
            </div>

            <p className="mt-[calc(var(--u)*2.6)] font-semibold leading-[1.3]" style={{ color: "var(--soft)", fontSize: u(3.2) }}>
              {metric === "likes" ? "Ranked by likes since launch." : "Ranked by downloads of the last 30 days."}
            </p>
            <HuggyFoot asset={huggy}>
              <button
                type="button"
                data-interactive
                data-no-export
                onClick={() => setCard(true)}
                className="whitespace-nowrap rounded-full px-[calc(var(--u)*4)] py-[calc(var(--u)*2.2)] font-bold leading-none"
                style={{ background: palette.accent, color: palette.onAccent, fontSize: u(3.8) }}
              >
                See the card
              </button>
            </HuggyFoot>
          </FitColumn>
        </div>
      </SlideShell>
    );
  }

  // Counted to the day the report was made; omitted when the Hub gives no creation date.
  const daysLive = r.createdAt ? Math.max(1, Math.round((Date.parse(a.asOfIso) - Date.parse(r.createdAt)) / 86_400_000)) : 0;
  const live = { v: daysLive, l: daysLive === 1 ? "day live" : "days live" };
  const likes = { v: r.likes, l: r.likes === 1 ? "like" : "likes" };
  // The Hub has no download counts for Spaces: never show "0 downloads" there.
  const stats: Array<{ v: number; l: string }> = [...(r.kind === "space" ? [] : [{ v: r.downloads, l: "downloads, 30 days" }]), ...(r.likes > 0 ? [likes] : []), ...(daysLive > 0 ? [live] : [])];
  // The line talks about one repo: drop it when that is not the one that won.
  const line = report.narrative.projectSpotlightNote;
  const names = [...a.highlights.topModels, ...a.highlights.topDatasets, ...a.highlights.topSpaces, ...a.highlights.maintainedRepos].map((x) => x.name);
  const note = line && r === winner && (line.includes(winner.name) || !names.some((x) => line.includes(x))) ? line : undefined;
  const tags = Array.from(new Set([r.pipelineTag && r.pipelineTag !== "other" && humanTag(r.pipelineTag), r.libraryName, r.sdk && humanTag(r.sdk)].filter((t): t is string => Boolean(t))));
  const date = isNew ? `Launched ${shortDate(r.createdAt)}` : `Updated ${shortDate(r.lastModified)}`;

  return (
    <SlideShell palette={palette}>
      <div ref={ref} className="relative h-full">
        <FitColumn fitKey={keyOf(r)}>
          <Kicker>{kicker}</Kicker>

          <div className="relative mt-[calc(var(--u)*3.6)] flex min-h-[calc(var(--u)*80)] flex-1 flex-col" data-interactive>
            <Tilt className="js-trophy flex flex-1 flex-col rounded-[calc(var(--u)*5)] [&>div]:flex [&>div]:h-auto [&>div]:flex-1 [&>div]:flex-col" max={8}>
              {/* Trading card: solid frame, art window that takes whatever room is left, stat strip */}
              <div className="js-card-face relative flex flex-1 flex-col rounded-[calc(var(--u)*5)] p-[calc(var(--u)*1.2)]" style={{ background: palette.accent, boxShadow: "0 24px 40px -26px rgba(0,0,0,.75)" }}>
                <div className="relative flex flex-1 flex-col overflow-hidden rounded-[calc(var(--u)*3.9)] p-[calc(var(--u)*3.6)]" style={{ background: palette.surface }}>
                  <ArtWindow r={r} huggy={huggy} palette={palette} date={date} />

                  <FitText as="h3" text={r.name} max={9.4} min={4.4} lines={r.name.length > 60 ? 3 : 2} className="display mt-[calc(var(--u)*3.4)] leading-[1]" />
                  {r.author !== report.profile.handle && (
                    <p className="mt-[calc(var(--u)*1)] font-semibold leading-[1.2] [overflow-wrap:anywhere]" style={{ color: "var(--soft)", fontSize: u(3.4) }}>
                      by {r.author}
                    </p>
                  )}

                  <div className="mt-[calc(var(--u)*3)] grid border-y py-[calc(var(--u)*2.4)]" style={{ borderColor: palette.line, gridTemplateColumns: `repeat(${stats.length}, auto)` }}>
                    {stats.map((st, n) => (
                      <div key={st.l} className="js-stat pr-[calc(var(--u)*1.6)]" style={{ borderLeft: n ? `1px solid ${palette.line}` : undefined, paddingLeft: n ? u(2.6) : 0 }}>
                        <p className="display leading-none" style={{ fontSize: u(8.6) }}>
                          <CountUp value={st.v} active={active} duration={1.1} format={(x) => compactNumber(Math.round(x))} />
                        </p>
                        <p className="mt-[calc(var(--u)*1)] font-semibold leading-[1.15]" style={{ color: "var(--soft)", fontSize: u(3.1) }}>
                          {st.l}
                        </p>
                      </div>
                    ))}
                  </div>

                  <div className="mt-[calc(var(--u)*2.8)] flex items-center justify-between gap-[calc(var(--u)*3)]">
                    <span className="min-w-0 font-semibold leading-[1.25] [overflow-wrap:anywhere]" style={{ color: "var(--soft)", fontSize: u(3.3) }}>
                      {tags.join(" · ")}
                    </span>
                    <a href={repoUrl(r)} target="_blank" rel="noreferrer" className="inline-flex shrink-0 items-center gap-[calc(var(--u)*0.8)] font-bold underline underline-offset-4" style={{ fontSize: u(3.4) }}>
                      Open on the Hub <ArrowUpRight size="1.1em" />
                    </a>
                  </div>
                </div>
              </div>
            </Tilt>
          </div>

          {ranked.length > 1 && (
            <div className="mt-[calc(var(--u)*3)] grid gap-[calc(var(--u)*1.8)]" style={{ gridTemplateColumns: `repeat(${ranked.length}, minmax(0, 1fr))` }} data-interactive role="tablist" aria-label="Top repos">
              {ranked.map((x, n) => {
                const on = n === i;
                return (
                  <button
                    key={keyOf(x)}
                    type="button"
                    role="tab"
                    aria-selected={on}
                    aria-label={`Number ${n + 1}: ${x.name}`}
                    onClick={() => swap(n)}
                    title={x.name}
                    className="js-rank flex min-w-0 items-center gap-[calc(var(--u)*1.8)] rounded-[calc(var(--u)*2.6)] px-[calc(var(--u)*2.2)] py-[calc(var(--u)*1.8)] text-left"
                    style={{ background: on ? palette.fg : palette.surface, color: on ? palette.bg : palette.fg, boxShadow: `inset 0 0 0 1px ${on ? palette.fg : palette.line}` }}
                  >
                    <span className="display leading-none" style={{ fontSize: u(7) }}>
                      {n + 1}
                    </span>
                    <span className="min-w-0 font-semibold leading-[1.2]" style={{ fontSize: u(3) }}>
                      <span className="block font-bold">{KIND_LABEL[x.kind].one}</span>
                      <span className="block" style={{ opacity: 0.75 }}>
                        {metric === "likes" ? `${compactNumber(x.likes)} ${x.likes === 1 ? "like" : "likes"}` : `${compactNumber(x.downloads)} dl`}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          <AiNote text={note} active={active} delay={900} size="t-sm" className="mt-[calc(var(--u)*3.4)]" />
        </FitColumn>
      </div>
    </SlideShell>
  );
}
