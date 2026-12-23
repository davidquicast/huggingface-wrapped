"use client";

/* eslint-disable @next/next/no-img-element -- Hub avatars (validated Hub hosts only) */
import gsap from "gsap";
import { useGSAP } from "@gsap/react";
import { ArrowUpRight } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { HUGGIES } from "@/domain/huggy-catalog";
import { HuggyImg } from "@/components/ui/primitives";
import { compactNumber } from "@/domain/share-card-model";
import { FitColumn, FitText, SoftBreak, useBoxU } from "../fit";
import { IsoRepo } from "../iso";
import { HubGlyph, KIND_LABEL, Kicker, SlideShell, humanTag, useHold, useStory } from "../kit";
import type { TwinTag, TwinView } from "../twin";
import { HuggyFill } from "./fill";
import type { SlideProps } from "./types";

gsap.registerPlugin(useGSAP);

const HOLD_MS = 900;
const AUTO_REVEAL_MS = 9000;

// Libraries keep their real names (transformers, diffusers); tasks and tags read as words.
const tagLabel = (t: TwinTag) => (t.kind === "lib" ? t.name : humanTag(t.name).toLowerCase());
const listJoin = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const shortRepo = (id: string) => id.split("/")[1] ?? id;

/** How the two already cross paths, in one line. */
function pathsCrossed({ relation: r }: TwinView): ReactNode {
  const follow = r.youFollow && r.followsYou ? "you follow each other now" : r.youFollow ? "you already follow them" : r.followsYou ? "they already follow you" : null;
  if (!r.sharedOrg) return follow ? <b>{follow[0]!.toUpperCase() + follow.slice(1)}</b> : null;
  return <>You&apos;re both in <b><SoftBreak text={r.sharedOrg} /></b>{follow ? ` and ${follow}` : ""}</>;
}

function Fact({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <li className="js-fact flex items-start gap-[calc(var(--u)*2.6)] py-[calc(var(--u)*1.3)]">
      <span className="grid h-[calc(var(--u)*7.4)] w-[calc(var(--u)*7.4)] shrink-0 place-items-center rounded-[calc(var(--u)*2)]" style={{ background: "color-mix(in srgb, var(--fg) 8%, transparent)" }}>
        {icon}
      </span>
      <span className="t-sm min-w-0 flex-1 pt-[calc(var(--u)*1)] leading-snug">{children}</span>
    </li>
  );
}

export function TwinSlide({ palette, active }: SlideProps) {
  const { twin } = useStory();
  if (twin.status === "ready") return <TwinReveal twin={twin.twin} palette={palette} active={active} />;
  return <TwinPending palette={palette} active={active} loading={twin.status === "loading"} reason={twin.status === "none" ? twin.reason : null} />;
}

/** Still looking, or no twin (only shown when you were already on this chapter). */
function TwinPending({ palette, active, loading, reason }: { palette: SlideProps["palette"]; active: boolean; loading: boolean; reason: string | null }) {
  const ref = useRef<HTMLDivElement>(null);
  useGSAP(
    () => {
      if (!active) return;
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        gsap.from(".js-p", { y: 20, opacity: 0, stagger: 0.1, duration: 0.8, ease: "power4.out" });
      });
      return () => mm.revert();
    },
    { scope: ref, dependencies: [active, loading] },
  );
  const copy = loading
    ? { h: "Looking for", a: "your twin…", p: "Comparing the repos you liked and made in 2026 with people across the Hub. A few seconds." }
    : reason === "no_match"
      ? { h: "No clear twin", a: "this year.", p: "Nobody's 2026 overlapped enough with yours to call it a match. We'd rather show nothing than a guess." }
      : reason === "no_wrapped"
        ? { h: "Your twin", a: "needs your Wrapped first.", p: "Replay your story in a moment and we'll look again." }
        : { h: "Your twin", a: "is out of reach.", p: "The Hub didn't answer in time. Replay the story later to try again." };
  return (
    <SlideShell palette={palette}>
      <div ref={ref} className="relative flex h-full flex-col">
        <Kicker>Your Hub twin</Kicker>
        <h3 className="js-p display t-xl mt-[calc(var(--u)*3)] leading-[0.95]">
          {copy.h} <span className="serif block font-normal" style={{ color: palette.accentText }}>{copy.a}</span>
        </h3>
        <p className="js-p t-body mt-[calc(var(--u)*4)] font-semibold" style={{ color: "var(--soft)" }} aria-live="polite">
          {copy.p}
        </p>
        <div className="mt-[calc(var(--u)*4)] flex min-h-0 flex-1">
          <HuggyFill asset={loading ? HIDDEN_HUGGY : HUGGIES.hubTwin} align="center" max={84} style={loading ? { filter: "brightness(0)", opacity: palette.dark ? 0.55 : 0.8 } : undefined} />
        </div>
      </div>
    </SlideShell>
  );
}

/** While the twin is unknown: the outline of the official logo (an undrawn id resolves to it). */
const HIDDEN_HUGGY = { ...HUGGIES.hubTwin, id: "hf-logo" };

/** The twin Huggy, only when the facts leave it enough room to be a picture. */
function SpareHuggy() {
  const ref = useRef<HTMLDivElement>(null);
  const box = useBoxU(ref);
  return (
    <div ref={ref} className="relative min-h-0 flex-1">
      {box && box.h >= 24 && (
        <div className="absolute inset-0 flex">
          <HuggyFill asset={HUGGIES.hubTwin} align="center" min={0} max={60} />
        </div>
      )}
    </div>
  );
}

function TwinReveal({ twin: t, palette, active }: { twin: TwinView; palette: SlideProps["palette"]; active: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [revealed, setRevealed] = useState(false);
  const [holding, setHolding] = useState(false);
  const [avatarOk, setAvatarOk] = useState(true);
  const holdStart = useRef(0);
  const holdTimer = useRef<number | null>(null);
  // While sealed the story waits (autoplay pauses); it opens by itself after a while.
  useHold("twin-sealed", active && !revealed);

  const reveal = useCallback(() => {
    if (holdTimer.current) window.clearTimeout(holdTimer.current);
    holdTimer.current = null;
    setHolding(false);
    setRevealed(true);
  }, []);

  useEffect(() => {
    if (!active || revealed) return;
    const tm = window.setTimeout(reveal, AUTO_REVEAL_MS);
    return () => window.clearTimeout(tm);
  }, [active, revealed, reveal]);
  useEffect(() => () => {
    if (holdTimer.current) window.clearTimeout(holdTimer.current);
  }, []);

  const down = (e: React.PointerEvent) => {
    e.stopPropagation();
    holdStart.current = performance.now();
    setHolding(true);
    holdTimer.current = window.setTimeout(reveal, HOLD_MS);
  };
  const up = (e: React.PointerEvent) => {
    e.stopPropagation();
    if (revealed) return;
    // A quick tap reveals too; letting go half-way cancels the hold.
    if (performance.now() - holdStart.current < 260) reveal();
    else {
      if (holdTimer.current) window.clearTimeout(holdTimer.current);
      setHolding(false);
    }
  };

  useGSAP(
    () => {
      if (!active) return;
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        if (!revealed) {
          gsap
            .timeline({ defaults: { ease: "power4.out" } })
            .from(".js-kicker", { x: -20, opacity: 0, duration: 0.6 })
            .from(".js-sealed-h", { yPercent: 40, opacity: 0, duration: 0.9 }, 0.1)
            .from(".js-envelope", { y: 60, rotate: -6, opacity: 0, duration: 1, ease: "back.out(1.5)" }, 0.3)
            .from(".js-hold", { scale: 0.6, opacity: 0, duration: 0.6, ease: "back.out(2)" }, 0.8);
        } else {
          gsap
            .timeline({ defaults: { ease: "power4.out" } })
            .from(".js-portrait", { rotateY: -180, scale: 0.6, duration: 1.1, ease: "back.out(1.4)", transformPerspective: 800 })
            .from(".js-name", { yPercent: 40, opacity: 0, duration: 0.8 }, 0.2)
            .from(".js-fact", { x: -20, opacity: 0, stagger: 0.08, duration: 0.55 }, 0.5)
            .from(".js-gift", { y: 30, opacity: 0, duration: 0.7, ease: "back.out(1.6)" }, 0.9)
            .from(".js-foot", { opacity: 0, duration: 0.6 }, 1.1);
        }
      });
      return () => mm.revert();
    },
    { scope: ref, dependencies: [active, revealed] },
  );

  // Very long names: fewer examples, all readable, instead of many in small print.
  const upTo = <T,>(xs: T[], len: (x: T) => number, budget: number) => xs.filter((_, i) => i === 0 || xs.slice(0, i + 1).reduce((n, x) => n + len(x), 0) <= budget);
  const likedChips = upTo(t.sharedLikes.top, (x) => shortRepo(x.repoId).length, 90);
  const tags = upTo(t.sharedTags, (x) => tagLabel(x).length, 60);

  const crossed = pathsCrossed(t);

  return (
    <SlideShell palette={palette}>
      <div ref={ref} className="relative h-full">
        <FitColumn fitKey={`${t.handle}:${revealed}`}>
        <Kicker>Your Hub twin</Kicker>

        {!revealed ? (
          <>
            <h3 className="js-sealed-h display t-xl mt-[calc(var(--u)*3)] leading-[0.95]">
              Someone out there <span className="serif block font-normal" style={{ color: palette.accentText }}>had your 2026.</span>
            </h3>
            <p className="js-sealed-h t-sm mt-[calc(var(--u)*3)] font-semibold" style={{ color: "var(--soft)" }}>
              A real person on the Hub who liked the same niche repos and built the same kind of things. And you two don&apos;t follow each other yet.
            </p>
            <div className="flex flex-1 items-center justify-center py-[calc(var(--u)*4)]">
              <div
                className="js-envelope relative flex h-[calc(var(--u)*62)] w-[calc(var(--u)*54)] flex-col items-center justify-center overflow-hidden rounded-[calc(var(--u)*5)]"
                style={{ background: palette.surface, boxShadow: `inset 0 0 0 1px ${palette.line}, 0 18px 32px -24px rgba(0,0,0,.6)` }}
              >
                <span className="t-xs absolute left-[calc(var(--u)*4)] top-[calc(var(--u)*3.4)] font-bold" style={{ color: "var(--soft)" }}>
                  Twin · 2026
                </span>
                <HuggyImg asset={HIDDEN_HUGGY} className="w-[78%]" style={{ filter: "brightness(0)", opacity: palette.dark ? 0.6 : 0.85 }} priority />
                <span className="display absolute inset-0 grid place-items-center" style={{ fontSize: "calc(var(--u) * 20)", color: palette.dark ? "#FFFFFF" : palette.fg }}>
                  ?
                </span>
              </div>
            </div>
            <div className="flex shrink-0 flex-col items-center pt-[calc(var(--u)*2.4)]" data-interactive>
              <button
                type="button"
                className="js-hold relative grid h-[calc(var(--u)*17)] w-[calc(var(--u)*17)] place-items-center rounded-full touch-none select-none"
                style={{ background: palette.accent, color: palette.onAccent }}
                onPointerDown={down}
                onPointerUp={up}
                onPointerLeave={() => {
                  if (holdTimer.current) window.clearTimeout(holdTimer.current);
                  setHolding(false);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    reveal();
                  }
                }}
                onClick={(e) => e.stopPropagation()}
                aria-label="Reveal your Hub twin"
              >
                <svg viewBox="0 0 40 40" className="absolute inset-[-12%] h-[124%] w-[124%] -rotate-90" aria-hidden>
                  <circle cx="20" cy="20" r="18.5" fill="none" stroke="currentColor" strokeOpacity={0.18} strokeWidth="1.6" style={{ color: "var(--fg)" }} />
                  <circle
                    cx="20"
                    cy="20"
                    r="18.5"
                    fill="none"
                    stroke="var(--fg)"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                    pathLength={1}
                    strokeDasharray="1"
                    style={{
                      strokeDashoffset: holding ? 0 : 1,
                      opacity: holding ? 1 : 0,
                      transition: holding ? `stroke-dashoffset ${HOLD_MS}ms linear` : "stroke-dashoffset .25s ease-out, opacity .25s",
                    }}
                  />
                </svg>
                <HubGlyph icon="like" size={7} color="currentColor" />
              </button>
              <p className="t-sm mt-[calc(var(--u)*4)] font-bold" style={{ color: "var(--soft)" }}>
                Hold (or tap) to meet your twin
              </p>
            </div>
          </>
        ) : (
          <>
            <div className="mt-[calc(var(--u)*4)] flex items-center gap-[calc(var(--u)*4)]">
              <a
                href={t.profileUrl}
                target="_blank"
                rel="noreferrer"
                className="js-portrait relative grid h-[calc(var(--u)*28)] w-[calc(var(--u)*28)] shrink-0 place-items-center overflow-hidden rounded-full"
                style={{ background: palette.accent, boxShadow: `0 0 0 calc(var(--u)*0.8) ${palette.accent}` }}
                data-interactive
                aria-label={`Open @${t.handle} on Hugging Face`}
              >
                {t.avatarUrl && avatarOk ? (
                  <img src={t.avatarUrl} alt="" referrerPolicy="no-referrer" className="h-full w-full object-cover" onError={() => setAvatarOk(false)} />
                ) : (
                  <HuggyImg asset={HUGGIES.hubTwin} className="w-[86%]" priority />
                )}
              </a>
              <div className="js-name min-w-0 flex-1">
                <FitText text={t.displayName} max={10} min={4.4} lines={t.displayName.length > 36 ? 3 : 2} className="display" style={{ lineHeight: 1 }} />
                <p className="mt-[calc(var(--u)*1)] flex items-center gap-[calc(var(--u)*1.6)] font-semibold" style={{ color: "var(--soft)" }}>
                  <span className="min-w-0"><FitText text={`@${t.handle}`} max={4.2} min={3} lines={2} style={{ lineHeight: 1.15 }} /></span>
                  {t.isPro && (
                    <span className="rounded-full px-[calc(var(--u)*1.4)] py-[calc(var(--u)*0.3)] t-xs font-bold" style={{ background: palette.accent, color: palette.onAccent }}>
                      PRO
                    </span>
                  )}
                </p>
                <a
                  href={t.profileUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="t-xs mt-[calc(var(--u)*2)] inline-flex items-center gap-[calc(var(--u)*1)] rounded-full px-[calc(var(--u)*2.4)] py-[calc(var(--u)*1)] font-bold"
                  style={{ boxShadow: "inset 0 0 0 1px var(--line)" }}
                  data-interactive
                  data-no-export
                >
                  See their profile <ArrowUpRight size="1.1em" />
                </a>
              </div>
            </div>

            <p className="t-sm mt-[calc(var(--u)*5)] font-bold" style={{ color: "var(--soft)" }}>
              {t.mutual ? "You're their twin too. Here's why" : "Why you two"}
            </p>
            <ul className="mt-[calc(var(--u)*1)]">
              {t.sharedLikes.count > 0 && (
                <Fact icon={<HubGlyph icon="like" size={4.2} color="#F43F5E" />}>
                  You both liked <b>{t.sharedLikes.count === 1 ? "the same repo" : `${t.sharedLikes.count.toLocaleString("en-US")} of the same repos`}</b> this year
                  {t.sharedLikes.top.length > 0 && (
                    <span className="mt-[calc(var(--u)*1.2)] flex flex-wrap gap-[calc(var(--u)*1.2)]" data-interactive>
                      {likedChips.map((r) => (
                        <a
                          key={r.repoId}
                          href={r.url}
                          target="_blank"
                          rel="noreferrer"
                          title={r.repoId}
                          className="t-xs max-w-full rounded-[calc(var(--u)*1.6)] px-[calc(var(--u)*1.8)] py-[calc(var(--u)*0.7)] font-bold leading-tight"
                          style={{ background: "color-mix(in srgb, var(--fg) 9%, transparent)" }}
                        >
                          <SoftBreak text={shortRepo(r.repoId)} />
                        </a>
                      ))}
                    </span>
                  )}
                </Fact>
              )}
              {t.sharedTags.length > 0 && (
                <Fact icon={<HubGlyph icon="collection" size={4.4} color={palette.fg} />}>
                  You both build around <b>{listJoin(tags.map(tagLabel))}</b>
                </Fact>
              )}
              {(t.year.repos > 0 || t.year.likes > 0) && (
                <Fact icon={t.year.mainKind ? <IsoRepo kind={t.year.mainKind} size={6.4} /> : <HubGlyph icon="model" size={4.4} />}>
                  Their 2026:{" "}
                  {t.year.repos > 0 && (
                    <b>
                      {t.year.repos.toLocaleString("en-US")}
                      {t.year.reposCapped ? "+" : ""} new {t.year.repos === 1 && !t.year.reposCapped ? "repo" : "repos"}
                      {t.year.mainKind ? `, mostly ${KIND_LABEL[t.year.mainKind].many.toLowerCase()}` : ""}
                    </b>
                  )}
                  {t.year.repos > 0 && t.year.likes > 0 ? " · " : ""}
                  {t.year.likes > 0 && (
                    <>
                      {compactNumber(t.year.likes)} {t.year.likes === 1 ? "like" : "likes"} given
                    </>
                  )}
                </Fact>
              )}
              {crossed && <Fact icon={<HubGlyph icon="organization" size={4.4} />}>{crossed}</Fact>}
              {t.joinYear && !crossed && (
                <Fact icon={<span className="t-xs font-mono font-bold">{String(t.joinYear).slice(2)}</span>}>
                  On the Hub since <b>{t.joinYear}</b>
                </Fact>
              )}
            </ul>

            {t.startHere && (
              <a
                href={t.startHere.url}
                target="_blank"
                rel="noreferrer"
                className="js-gift group mt-[calc(var(--u)*3)] flex items-center gap-[calc(var(--u)*3)] rounded-[calc(var(--u)*3)] p-[calc(var(--u)*3)]"
                style={{ background: palette.fg, color: palette.bg }}
                data-interactive
              >
                <IsoRepo kind={t.startHere.kind} size={12} />
                <span className="min-w-0 flex-1">
                  <span className="t-xs block font-semibold opacity-75">Their most-liked 2026 repo</span>
                  <span className="t-sm mt-[calc(var(--u)*0.6)] block font-bold" style={{ lineHeight: 1.15, overflowWrap: "anywhere" }}><SoftBreak text={shortRepo(t.startHere.repoId)} /></span>
                </span>
                <span className="t-sm flex shrink-0 items-center gap-[calc(var(--u)*0.8)] font-bold tabular-nums">{compactNumber(t.startHere.likes)} <HubGlyph icon="like" size={3.6} color="currentColor" /></span>
                <ArrowUpRight className="shrink-0 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" size="1.3em" />
              </a>
            )}

            <div className="mt-[calc(var(--u)*3)] flex min-h-0 flex-1">
              <SpareHuggy />
            </div>
            <p className="js-foot t-xs" style={{ color: "var(--soft)" }}>
              Matched on public Hub activity in 2026: repos you both liked (niche ones count more) and what you both built. People who already follow each other are left out.
            </p>
          </>
        )}
        </FitColumn>
      </div>
    </SlideShell>
  );
}
