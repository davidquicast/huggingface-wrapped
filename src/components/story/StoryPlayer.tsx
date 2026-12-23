"use client";

import gsap from "gsap";
import { useGSAP } from "@gsap/react";
import { ChevronLeft, ChevronRight, Download, Hourglass, Maximize2, Minimize2, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent, type PointerEvent } from "react";
import { buildShareCardModel } from "@/domain/share-card-model";
import { composeAdaptiveChapters } from "@/domain/story-composer";
import type { ShareCardFormat, StoryChapterKind, WrappedReport } from "@/domain/types";
import { PALETTES } from "@/design/tokens";
import { getSoundscape } from "@/lib/audio/soundscape";
import { FinaleControls } from "./FinaleControls";
import { Interlude, transitionFor } from "./Interlude";
import { StoryContext, type StoryCtx } from "./kit";
import { useImmersive } from "./useImmersive";
import { CommunitySlide } from "./slides/Community";
import { CreationsSlide } from "./slides/Creations";
import { DiscoverySlide } from "./slides/Discovery";
import { FinaleSlide } from "./slides/Finale";
import { IntroSlide } from "./slides/Intro";
import { PapersSlide } from "./slides/Papers";
import { PersonaSlide } from "./slides/Persona";
import { RhythmSlide } from "./slides/Rhythm";
import { SpotlightSlide } from "./slides/Spotlight";
import { StackSlide } from "./slides/Stack";
import { AheadSlide } from "./slides/Ahead";
import { CrewSlide } from "./slides/Crew";
import { TwinSlide } from "./slides/Twin";
import { VoiceSlide } from "./slides/Voice";
import type { SlideProps } from "./slides/types";
import { useTwin } from "./twin";
import { calmMotion } from "@/lib/perf/lite";

gsap.registerPlugin(useGSAP);

/** Fallback screen time for a chapter (seconds). Real time comes from `slideSeconds`. */
export const SLIDE_SECONDS = 10;

/** Time each chapter needs to be taken in, before any line the model writes. */
const BASE_SECONDS: Record<StoryChapterKind, number> = {
  intro: 7,
  creations: 10,
  spotlight: 9,
  stack: 9,
  rhythm: 9,
  crew: 9,
  community: 9,
  voice: 10,
  papers: 9,
  discovery: 11,
  twin: 10,
  persona: 11,
  ahead: 11,
  finale: 0,
};

/** Which streamed line each chapter writes, and when it starts (s). */
const NOTE: Partial<Record<StoryChapterKind, { field: "openingHook" | "craftObservation" | "projectSpotlightNote" | "communityNote" | "rhythmNote"; at: number }>> = {
  intro: { field: "openingHook", at: 1.3 },
  stack: { field: "craftObservation", at: 1.6 },
  spotlight: { field: "projectSpotlightNote", at: 1.5 },
  community: { field: "communityNote", at: 1.6 },
  rhythm: { field: "rhythmNote", at: 1.7 },
};

/**
 * Screen time of a chapter = what it shows + the time to write and read its
 * line (the Typewriter streams ~36 chars/s; people read ~16 chars/s). The
 * progress segment fills over exactly this, so it tracks the slide's content.
 * Guess chapters hold the segment while the question is open (useGuess).
 */
export function slideSeconds(kind: StoryChapterKind, report: WrappedReport): number {
  const base = BASE_SECONDS[kind] ?? SLIDE_SECONDS;
  const note = NOTE[kind];
  const text = note ? (report.narrative[note.field] ?? "") : "";
  if (!text) return base;
  const write = text.length / 36;
  const read = Math.max(2.5, text.length / 16 - write);
  return Math.max(base, Math.round((note!.at + 0.65 + write + read) * 10) / 10);
}

const SLIDES: Record<StoryChapterKind, (p: SlideProps) => React.ReactNode> = {
  intro: IntroSlide,
  creations: CreationsSlide,
  spotlight: SpotlightSlide,
  stack: StackSlide,
  rhythm: RhythmSlide,
  community: CommunitySlide,
  papers: PapersSlide,
  discovery: DiscoverySlide,
  persona: PersonaSlide,
  finale: FinaleSlide,
  voice: VoiceSlide,
  crew: CrewSlide,
  twin: TwinSlide,
  ahead: AheadSlide,
};

const RATIO: Record<ShareCardFormat, number> = { story: 9 / 16, portrait: 4 / 5, square: 1 };

/** Stage box for the finale, so each card shape gets its true proportions. */
function useFinaleBox(format: ShareCardFormat, enabled: boolean, immersive: boolean) {
  const [box, setBox] = useState<{ w: number; h: number } | null>(null);
  useEffect(() => {
    if (!enabled) return setBox(null);
    const calc = () => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const top = immersive ? 16 : 64;
      const ratio = RATIO[format];
      const wide = vw >= 1024;
      const maxH = wide ? Math.min(vh - top - 28, 980) : vw < 640 ? vh - top - 24 : vh * 0.72;
      const maxW = wide ? vw - 340 - 200 : vw - 32;
      let h = maxH;
      let w = h * ratio;
      if (w > maxW) {
        w = maxW;
        h = w / ratio;
      }
      setBox({ w: Math.round(w), h: Math.round(h) });
    };
    calc();
    window.addEventListener("resize", calc);
    return () => window.removeEventListener("resize", calc);
  }, [format, enabled, immersive]);
  return box;
}

export function StoryPlayer({
  report,
  autoplay,
  soundOn,
  replayToken,
  startAtEnd = false,
  onOpenWall,
}: {
  report: WrappedReport;
  autoplay: boolean;
  soundOn: boolean;
  replayToken: number;
  /** Opens on the last slide (back from the wall). A replay still starts from the first. */
  startAtEnd?: boolean;
  onIndexChange?: (index: number, count: number) => void;
  /** Opens the community wall (finale). */
  onOpenWall?: () => void;
}) {
  // The chapter list comes from the same pure composer the server uses, so a
  // report cached by an older version still gets today's chapters.
  const composed = useMemo(() => {
    try {
      return composeAdaptiveChapters(report.profile, report.analytics, report.narrative);
    } catch {
      return report.chapters;
    }
  }, [report]);
  const hasTwin = composed.some((c) => c.kind === "twin");
  // Test-only previews ask for the previewed person's twin.
  const twin = useTwin(hasTwin, `${report.profile.handle}:${replayToken}`, report.preview ? report.profile.handle : undefined);
  const [index, setIndex] = useState(() => (startAtEnd ? composed.length - 1 : 0));
  // No twin → the chapter disappears, unless you are already on it or past it
  // (then it stays and shows its graceful variant, so nothing jumps under you).
  const twinAt = composed.findIndex((c) => c.kind === "twin");
  const chapters = useMemo(
    () => (twin.status === "none" && twinAt >= 0 && index < twinAt ? composed.filter((c) => c.kind !== "twin") : composed),
    // index only matters at the moment the twin resolves
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [composed, twin.status, twinAt],
  );
  const [interlude, setInterlude] = useState(false);
  const [held, setHeld] = useState(false);
  const [format, setFormat] = useState<ShareCardFormat>("story");
  const stageRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const immersive = useImmersive(rootRef);
  const fsHint = useFullscreenHint(immersive.on);
  const [holds, setHolds] = useState<ReadonlySet<string>>(() => new Set());
  const swipe = useRef<{ x: number; y: number; t: number } | null>(null);
  const fillRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const progressTween = useRef<gsap.core.Tween | null>(null);
  const holdTimer = useRef<number | null>(null);
  const suppressClick = useRef(false);

  const chapter = chapters[Math.min(index, chapters.length - 1)]!;
  const isFinale = chapter.kind === "finale";
  const cardPalette = useMemo(() => PALETTES[buildShareCardModel(report).palette], [report]);
  const palette = isFinale ? cardPalette : PALETTES[chapter.palette];
  const finaleBox = useFinaleBox(format, isFinale, immersive.on);
  const active = !interlude;
  const paused = held || holds.size > 0;
  const pausedRef = useRef(paused);
  const seconds = useMemo(() => slideSeconds(chapter.kind, report), [chapter.kind, report]);

  const hold = useCallback((reason: string, on: boolean) => {
    setHolds((prev) => {
      if (prev.has(reason) === on) return prev;
      const next = new Set(prev);
      if (on) next.add(reason);
      else next.delete(reason);
      return next;
    });
  }, []);
  const ctx = useMemo<StoryCtx>(() => ({ report, index, hold, twin }), [report, index, hold, twin]);
  const family = useMemo(() => transitionFor(report.profile.handle, index), [report.profile.handle, index]);

  const go = useCallback(
    (next: number) => {
      if (next < 0 || next >= chapters.length || next === index) return;
      const reduce = calmMotion();
      setIndex(next);
      setInterlude(next === index + 1 && !reduce);
      if (soundOn) getSoundscape().transition();
    },
    [chapters.length, index, soundOn],
  );

  const played = useRef(replayToken);
  useEffect(() => {
    if (played.current === replayToken) return;
    played.current = replayToken;
    setIndex(0);
    setInterlude(false);
  }, [replayToken]);

  useEffect(() => {
    getSoundscape().setScene(chapter.kind);
    document.body.style.setProperty("--bg", palette.deep);
    document.body.style.setProperty("--fg", "#FFFFFF");
  }, [chapter.kind, palette.deep]);

  useEffect(
    () => () => {
      document.body.style.removeProperty("--bg");
    },
    [],
  );

  // "Drumroll, please.": the roll swells under the scene and the persona lands on the cymbal, also when it is skipped.
  const rolled = useRef(false);
  useEffect(() => {
    if (chapter.kind !== "persona" || !soundOn) {
      rolled.current = false;
      return;
    }
    if (interlude) {
      rolled.current = true;
      return getSoundscape().drumroll(1.9, 2.55);
    }
    if (rolled.current) getSoundscape().reveal();
    rolled.current = false;
  }, [chapter.kind, interlude, soundOn]);

  // Backward / reduced-motion swaps: a quick cross-fade.
  useGSAP(
    () => {
      if (interlude) return;
      const el = stageRef.current?.querySelector<HTMLElement>("[data-current]");
      if (el) gsap.fromTo(el, { opacity: 0.4 }, { opacity: 1, duration: 0.4, ease: "power2.out" });
    },
    { dependencies: [index], scope: stageRef },
  );

  // Progress segments.
  useGSAP(
    () => {
      fillRefs.current.forEach((el, i) => {
        if (!el) return;
        if (i < index) gsap.set(el, { scaleX: 1 });
        else if (i > index) gsap.set(el, { scaleX: 0 });
      });
      const el = fillRefs.current[index];
      if (!el) return;
      progressTween.current?.kill();
      if (!active) {
        gsap.set(el, { scaleX: 0 });
        return;
      }
      // Same clock with or without autoplay: the segment always shows how much
      // of this chapter is left. Autoplay only adds the jump at the end.
      progressTween.current = gsap.fromTo(
        el,
        { scaleX: 0 },
        { scaleX: 1, duration: seconds, ease: "none", paused: pausedRef.current, onComplete: autoplay && !isFinale ? () => go(index + 1) : undefined },
      );
    },
    { dependencies: [index, autoplay, isFinale, active, seconds] },
  );

  useEffect(() => {
    pausedRef.current = paused;
    const t = progressTween.current;
    if (!t) return;
    if (paused) t.pause();
    else t.resume();
  }, [paused, autoplay, index, active]);

  // Native-app feel while the story is open: no pull-to-refresh / rubber band.
  useEffect(() => {
    document.documentElement.classList.add("story-on");
    return () => document.documentElement.classList.remove("story-on");
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "f" || e.key === "F") {
        e.preventDefault();
        void immersive.toggle();
      } else if (e.key === "Escape" && immersive.on) {
        void immersive.exit();
      } else if (e.key === "ArrowRight") {
        if (interlude) setInterlude(false);
        else go(index + 1);
      } else if (e.key === "ArrowLeft") go(index - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, index, interlude, immersive]);

  const onStageClick = (e: MouseEvent<HTMLDivElement>) => {
    if (suppressClick.current) {
      suppressClick.current = false;
      return;
    }
    const target = e.target as HTMLElement;
    const stage = stageRef.current;
    // React also sends here the clicks of dialogs drawn elsewhere in the page: those are not taps on the story.
    if (!stage || !e.currentTarget.contains(target) || target.closest("[data-interactive], [role=dialog], a, button")) return;
    const rect = stage.getBoundingClientRect();
    // The strips beside the slide count as its edges on phones (larger screens have arrows there).
    if (!stage.contains(target) && (window.innerWidth >= 640 || e.clientY < rect.top || e.clientY > rect.bottom)) return;
    const x = ((e.clientX - rect.left) / rect.width) * 100;
    if (x < 28 && index > 0) go(index - 1);
    else if (interlude) setInterlude(false);
    else if (x >= 28 && !isFinale) go(index + 1);
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "mouse") swipe.current = { x: e.clientX, y: e.clientY, t: performance.now() };
    if ((e.target as HTMLElement).closest("[data-interactive], a, button")) return;
    holdTimer.current = window.setTimeout(() => {
      setHeld(true);
      suppressClick.current = true;
    }, 380);
  };
  const endHold = () => {
    if (holdTimer.current) window.clearTimeout(holdTimer.current);
    holdTimer.current = null;
    setHeld(false);
  };
  /**
   * Horizontal swipe = next/previous; swipe down leaves immersive mode.
   * Returns true when the gesture was a swipe.
   */
  const swipeEnd = (x: number, y: number, target: EventTarget | null): boolean => {
    const s0 = swipe.current;
    swipe.current = null;
    if (!s0 || (target as HTMLElement | null)?.closest?.("[role=dialog]")) return false;
    const dx = x - s0.x;
    const dy = y - s0.y;
    if (performance.now() - s0.t > 700) return false;
    if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.3) {
      if (interlude) setInterlude(false);
      else if (dx < 0) go(index + 1);
      else go(index - 1);
      return true;
    }
    if (immersive.on && dy > 90 && Math.abs(dy) > Math.abs(dx) * 1.5) {
      void immersive.exit();
      return true;
    }
    return false;
  };
  const onPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    // A mouse drag still fires a click afterwards; swallow it.
    if (e.pointerType === "mouse" && swipeEnd(e.clientX, e.clientY, e.target)) suppressClick.current = true;
    endHold();
  };
  // Touch swipes use touch events: they are not cancelled when the browser
  // claims a vertical pan, and a moved finger never produces a click.
  const onTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    const t = e.touches[0];
    if (t && e.touches.length === 1) swipe.current = { x: t.clientX, y: t.clientY, t: performance.now() };
  };
  const onTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    const t = e.changedTouches[0];
    if (t && swipeEnd(t.clientX, t.clientY, e.target)) endHold();
  };

  const [saving, setSaving] = useState<"busy" | "failed" | null>(null);
  /** Saves the slide on screen as a story image (9:16). */
  const saveSlide = async () => {
    const slide = stageRef.current?.querySelector<HTMLElement>("[data-current]");
    if (!slide || saving === "busy") return;
    setSaving("busy");
    hold("saving", true);
    try {
      const { slideToPng } = await import("@/lib/slide-image");
      const url = URL.createObjectURL(await slideToPng({ slide, handle: report.profile.handle, background: palette.bg, ink: palette.fg }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `hf-wrapped-2026-${report.profile.handle}-${chapter.kind}.png`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setSaving(null);
    } catch {
      setSaving("failed");
      window.setTimeout(() => setSaving((s) => (s === "failed" ? null : s)), 3500);
    } finally {
      hold("saving", false);
    }
  };

  const Slide = SLIDES[chapter.kind];
  const progressColor = palette.dark ? "#FFFFFF" : "#0B0F19";

  return (
    <StoryContext.Provider value={ctx}>
    <div
      ref={rootRef}
      onPointerDownCapture={() => {
        suppressClick.current = false; // a new touch, also beside the slide: the last hold no longer counts
      }}
      onClick={onStageClick}
      className={`player relative flex h-full w-full flex-col items-center justify-center-safe gap-5 lg:flex-row lg:gap-12${immersive.on ? " player--immersive overflow-y-auto" : ""}`}
      style={{ "--player-bg": palette.deep, "--slide-bg": palette.bg } as React.CSSProperties}
    >
      {/* The world around the card follows the chapter */}
      {/* Plain colour, no animated background: the GPU stays idle between the slides' own animations. */}
      <div className="player-world fixed inset-0 -z-10" style={{ background: palette.deep, transition: "background .9s" }} />

      <div className="flex items-center gap-4 sm:gap-6">
        <button type="button" className="ghost ghost--icon max-sm:hidden" onClick={() => go(index - 1)} disabled={index === 0} aria-label="Previous chapter" style={{ opacity: index === 0 ? 0.3 : 1 }}>
          <ChevronLeft size={20} />
        </button>

        <div
          ref={stageRef}
          className="stage"
          style={
            isFinale && finaleBox
              ? { width: finaleBox.w, height: finaleBox.h, aspectRatio: "auto", transition: "width .7s cubic-bezier(.2,.8,.2,1), height .7s cubic-bezier(.2,.8,.2,1)", background: palette.bg }
              : { background: palette.bg }
          }
          onPointerDown={onPointerDown}
          onPointerUp={onPointerUp}
          onTouchStart={onTouchStart}
          onTouchEnd={onTouchEnd}
          onPointerLeave={endHold}
          onPointerCancel={endHold}
          role="region"
          aria-roledescription="story"
          aria-label={`Hugging Face Wrapped 2026, chapter ${index + 1} of ${chapters.length}`}
        >
          <div key={`${index}-${replayToken}-${isFinale ? format : ""}`} data-current data-chapter={chapter.kind} className="absolute inset-0">
            <Slide report={report} chapter={chapter} palette={palette} active={active} soundOn={soundOn} format={format} />
          </div>

          {interlude && (
            <Interlude
              key={`i-${index}-${replayToken}`}
              report={report}
              chapter={chapter}
              number={index}
              family={family}
              seen={chapters.slice(0, index)}
              onDone={() => setInterlude(false)}
            />
          )}

          {/* Stage tools: fullscreen (F). Sits under the progress bar, right. */}
          {!isFinale && (
          <div className="slide pointer-events-none z-[45]" style={{ "--tool-fg": progressColor } as React.CSSProperties}>
            <div className="absolute right-[calc(var(--u)*3.6)] top-[calc(var(--u)*6.2)] flex gap-[calc(var(--u)*1.6)]" data-interactive>
              {!interlude && (
                <button type="button" className="stage-tool pointer-events-auto" onClick={() => void saveSlide()} disabled={saving === "busy"} aria-busy={saving === "busy"} aria-label="Save this slide as an image" title="Save this slide as an image">
                  {saving === "busy" ? <Hourglass size="46%" /> : <Download size="46%" />}
                </button>
              )}
              <button
                type="button"
                className="stage-tool pointer-events-auto"
                onClick={() => {
                  fsHint.dismiss();
                  void immersive.toggle();
                }}
                aria-label={immersive.on ? "Exit fullscreen (F)" : "Fullscreen (F)"}
                aria-pressed={immersive.on}
                title={immersive.on ? "Exit fullscreen (F)" : "Fullscreen (F)"}
              >
                {immersive.on ? <Minimize2 size="46%" /> : <Maximize2 size="46%" />}
              </button>
            </div>
            {saving === "failed" && (
              <p role="status" className="t-sm absolute right-[calc(var(--u)*3.6)] top-[calc(var(--u)*16.4)] rounded-full bg-white px-[calc(var(--u)*3.4)] py-[calc(var(--u)*1.8)] font-bold text-ink">
                Could not save this slide. Try again.
              </p>
            )}
            {fsHint.show && index === 0 && !interlude && (
              <div
                className="fs-hint pointer-events-auto absolute right-[calc(var(--u)*3.6)] top-[calc(var(--u)*16.4)]"
                role="note"
                data-interactive
                onClick={(e) => e.stopPropagation()}
                onPointerDown={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  className="fs-hint__go"
                  onClick={() => {
                    fsHint.dismiss();
                    void immersive.enter();
                  }}
                >
                  <Maximize2 size="1.1em" strokeWidth={2.4} />
                  <span>
                    <strong>Go fullscreen</strong>
                    <span className="fs-hint__sub">Best way to watch your Wrapped</span>
                  </span>
                </button>
                <button type="button" className="fs-hint__x" onClick={fsHint.dismiss} aria-label="Dismiss">
                  <X size="1em" strokeWidth={2.4} />
                </button>
              </div>
            )}
          </div>
          )}

          {!isFinale && (
            <div className="pointer-events-none absolute inset-x-0 top-0 z-40 flex gap-[1.2cqw] px-[4cqw] pt-[3.4cqw]" aria-hidden>
              {chapters.map((c, i) => (
                <span key={c.id} className="relative h-[0.8cqw] min-h-[3px] flex-1 overflow-hidden rounded-full" style={{ background: `color-mix(in srgb, ${progressColor} 22%, transparent)` }}>
                  <span
                    ref={(el) => {
                      fillRefs.current[i] = el;
                    }}
                    className="absolute inset-0 origin-left rounded-full"
                    style={{ background: progressColor, transform: "scaleX(0)" }}
                  />
                </span>
              ))}
            </div>
          )}
          {held && autoplay && (
            <span className="label pointer-events-none absolute left-1/2 top-[8cqw] z-40 -translate-x-1/2 rounded-full bg-white px-3 py-1.5 text-[10px] text-ink">Paused</span>
          )}
          <span className="sr-only" aria-live="polite">{`Chapter ${index + 1} of ${chapters.length}`}</span>
        </div>

        {!isFinale ? (
          <button type="button" className="ghost ghost--icon max-sm:hidden" onClick={() => (interlude ? setInterlude(false) : go(index + 1))} aria-label="Next chapter">
            <ChevronRight size={20} />
          </button>
        ) : (
          <button type="button" className="ghost ghost--icon max-sm:hidden" onClick={() => void immersive.toggle()} aria-pressed={immersive.on} aria-label={immersive.on ? "Exit fullscreen (F)" : "Fullscreen (F)"} title={immersive.on ? "Exit fullscreen (F)" : "Fullscreen (F)"}>
            {immersive.on ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
          </button>
        )}
      </div>

      {isFinale && (
        <>
          <FinaleControls report={report} format={format} onFormat={setFormat} soundOn={soundOn}
            onOpenWall={
              onOpenWall &&
              (() => {
                if (immersive.on) void immersive.exit();
                onOpenWall();
              })
            }
          />
          {immersive.on && (
            <button type="button" className="ghost mb-6 sm:hidden" onClick={() => void immersive.exit()}>
              <Minimize2 size={16} /> Exit fullscreen
            </button>
          )}
        </>
      )}
    </div>
    </StoryContext.Provider>
  );
}

const FS_HINT_KEY = "hfw26_fs_hint";

/**
 * Invites the viewer to go fullscreen once: shown shortly after the story
 * starts, hidden after a few seconds, never again once dismissed or used.
 */
function useFullscreenHint(immersiveOn: boolean) {
  const [show, setShow] = useState(false);
  const dismiss = useCallback(() => {
    setShow(false);
    try {
      window.localStorage.setItem(FS_HINT_KEY, "1");
    } catch {
      /* storage unavailable: the hint simply comes back next time */
    }
  }, []);
  useEffect(() => {
    let seen = false;
    try {
      seen = window.localStorage.getItem(FS_HINT_KEY) === "1";
    } catch {
      /* ignore */
    }
    if (seen) return;
    const on = window.setTimeout(() => setShow(true), 1400);
    const off = window.setTimeout(() => setShow(false), 1400 + 9000);
    return () => {
      window.clearTimeout(on);
      window.clearTimeout(off);
    };
  }, []);
  useEffect(() => {
    if (immersiveOn) dismiss();
  }, [immersiveOn, dismiss]);
  return { show, dismiss };
}
