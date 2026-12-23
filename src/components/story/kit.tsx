"use client";

import gsap from "gsap";
import { getSoundscape } from "@/lib/audio/soundscape";
import { Check, X } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { Palette } from "@/design/tokens";
import type { RepoKind, StoryChapterKind, WrappedReport } from "@/domain/types";
import { HUB_ICONS, type HubIcon, type HubIconKey } from "@/design/hub-icons";
import { Aura } from "@/components/ui/Aura";
import { Typewriter } from "@/components/ui/motion";
import { HfLogo, HuggyImg, cx } from "@/components/ui/primitives";
import type { HuggyAsset } from "@/domain/huggy-catalog";
import { SoftBreak, useBoxU } from "./fit";
import { buildTopo, hashString } from "./topo";
import type { TwinState } from "./twin";

export { FitColumn, FitText, SoftBreak, middleCut, useBoxU } from "./fit";

/* ── Story context ────────────────────────────────────────────────────── */

export interface StoryCtx {
  report: WrappedReport | null;
  /** Chapter index on screen. */
  index: number;
  /** Ask the player to pause/resume autoplay (e.g. while a sheet is open). */
  hold: (reason: string, on: boolean) => void;
  /** The Hub Twin, fetched by the player (personal Wrapped only). */
  twin: TwinState;
}

export const StoryContext = createContext<StoryCtx>({ report: null, index: 0, hold: () => undefined, twin: { status: "none", reason: "disabled" } });
export const useStory = () => useContext(StoryContext);

/** Pauses the story's autoplay while `on` is true. */
export function useHold(reason: string, on: boolean) {
  const { hold } = useStory();
  useEffect(() => {
    hold(reason, on);
    return () => hold(reason, false);
  }, [hold, reason, on]);
}

/** Short title of each chapter, used wherever past chapters are shown (deck interlude). */
export const CHAPTER_TITLE: Record<StoryChapterKind, string> = {
  intro: "The gift",
  creations: "What you made",
  spotlight: "The standout",
  stack: "What it was made of",
  rhythm: "When it happened",
  crew: "The crew",
  community: "The love",
  voice: "Your voice",
  papers: "On paper",
  discovery: "Huggy noticed",
  twin: "Your Hub twin",
  persona: "Who you were",
  ahead: "Your 2027",
  finale: "Your card",
};

/** The same titles when the story is about an organization, not the reader. */
const ORG_TITLE: Partial<Record<StoryChapterKind, string>> = {
  creations: "What they made",
  voice: "Their voice",
  persona: "Who they were",
  ahead: "Their 2027",
  finale: "Their card",
};

export const chapterTitle = (kind: StoryChapterKind, isOrg: boolean) => (isOrg && ORG_TITLE[kind]) || CHAPTER_TITLE[kind];

/* ── Generative backdrop ──────────────────────────────────────────────── */

/**
 * Topographic map of the person's year: hills are months, height is how much
 * happened. Thin lines in the palette's own ink, every 4th line heavier like
 * an index contour on a survey map. Seeded, so it is the same on every visit.
 */
export function Topo({
  seed,
  heights,
  ink,
  opacity = 0.11,
  drift = true,
  className,
  draw,
}: {
  seed: string;
  heights: number[];
  ink: string;
  opacity?: number;
  drift?: boolean;
  className?: string;
  /** Adds pathLength=1 so the lines can be drawn with stroke-dashoffset. */
  draw?: boolean;
}) {
  const map = useMemo(() => buildTopo(hashString(seed), heights), [seed, heights]);
  return (
    <svg
      viewBox={`0 0 ${map.w} ${map.h.toFixed(2)}`}
      preserveAspectRatio="xMidYMid slice"
      className={cx("topo pointer-events-none absolute inset-0 h-full w-full", drift && "topo--drift", className)}
      aria-hidden
    >
      {map.levels.map((d, i) => (
        <path
          key={i}
          className="js-topo-line"
          d={d}
          fill="none"
          stroke={ink}
          strokeOpacity={i % 4 === 3 ? opacity * 2.1 : opacity}
          strokeWidth={i % 4 === 3 ? 1.4 : 0.8}
          vectorEffect="non-scaling-stroke"
          strokeLinejoin="round"
          strokeLinecap="round"
          pathLength={draw ? 1 : undefined}
        />
      ))}
    </svg>
  );
}

/** Monthly activity, the terrain every map is built from. */
export function useTerrain(): number[] {
  const { report } = useStory();
  return useMemo(() => report?.analytics.temporal.monthly.map((m) => m.totalEvents) ?? [], [report]);
}

/** u-based length: u(5) → 5% of the 9:16 box width. */
export const u = (n: number) => `calc(var(--u) * ${n})`;

/** Fits a single line of display text to a width budget (in u). */
export function fitU(text: string, maxWidthU: number, maxU: number, minU: number, ratio = 0.5): number {
  const s = maxWidthU / Math.max(1, text.length * ratio);
  return Math.max(minU, Math.min(maxU, s));
}

export function SlideShell({
  palette,
  children,
  aura = "dust",
  backdrop = "topo",
  className,
  style,
}: {
  palette: Palette;
  children: ReactNode;
  /** @deprecated use `backdrop`; "none" still turns the backdrop off. */
  aura?: "dust" | "stars" | "confetti" | "none";
  /** topo = generative contour map of the year; glyphs = Hub wrapping paper. */
  backdrop?: "topo" | "glyphs" | "none";
  className?: string;
  style?: CSSProperties;
}) {
  const { report, index } = useStory();
  const terrain = useTerrain();
  const bd = aura === "none" ? "none" : backdrop;
  return (
    <div
      className={cx("slide overflow-hidden", className)}
      style={
        {
          background: palette.bg,
          "--fg": palette.fg,
          "--soft": palette.fgSoft,
          "--line": palette.line,
          "--accent": palette.accent,
          "--accent2": palette.accent2,
          "--surface": palette.surface,
          // Repo glyphs: the light Hub tints fade away on paper, the full ones on dark.
          "--k-model": palette.dark ? KIND_COLOR.model.light : KIND_COLOR.model.main,
          "--k-dataset": palette.dark ? KIND_COLOR.dataset.light : KIND_COLOR.dataset.main,
          "--k-space": palette.dark ? KIND_COLOR.space.light : KIND_COLOR.space.main,
          color: palette.fg,
          ...style,
        } as CSSProperties
      }
    >
      {bd === "glyphs" && <Aura palette={palette} />}
      {bd === "topo" && (
        <>
          <Topo seed={`${report?.profile.handle ?? "hf"}:${index}:${palette.key}`} heights={terrain} ink={palette.fg} opacity={palette.dark ? 0.1 : 0.13} />
          <div className="grain absolute inset-0" aria-hidden />
        </>
      )}
      <div className="slide-body absolute inset-0 flex flex-col">
        {children}
      </div>
    </div>
  );
}

export function Kicker({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <p className={cx("t-label js-kicker flex items-center gap-[calc(var(--u)*2)]", className)} style={{ color: "var(--soft)" }}>
      <span className="inline-block h-[calc(var(--u)*0.5)] w-[calc(var(--u)*5)] shrink-0 rounded-full" style={{ background: "var(--accent)" }} />
      {children}
    </p>
  );
}

/** Size (u) and the length that size is meant for, per text class. */
const NOTE_FIT: Record<string, { u: number; chars: number }> = {
  "t-md": { u: 6.4, chars: 110 },
  "t-body": { u: 4.6, chars: 150 },
  "t-sm": { u: 3.8, chars: 180 },
};

/**
 * A line the model writes in front of you. No byline: the writer Huggy is the
 * pen itself, it rides the end of the text as it streams in, then stays as
 * the sign-off.
 */
export function AiNote({
  text,
  active,
  delay = 0,
  className,
  size = "t-body",
}: {
  text?: string;
  active: boolean;
  delay?: number;
  className?: string;
  size?: string;
}) {
  if (!text) return null;
  // Long lines step down in size so a note keeps to about four lines.
  const f = NOTE_FIT[size];
  const sizeU = f ? Math.max(3.2, f.u * Math.min(1, Math.sqrt(f.chars / text.length))) : null;
  return (
    <div className={cx("js-ainote relative", className)}>
      <p className={cx(size, "quill font-semibold")} style={{ color: "var(--fg)", overflowWrap: "anywhere", textWrap: "pretty", ...(sizeU ? { fontSize: u(sizeU), lineHeight: 1.32 } : null) }}>
        <Typewriter
          text={text}
          active={active}
          delay={delay}
          pen={
            <span className="quill-pen quill-pen--logo" aria-hidden>
              <span className="quill-logo"><HfLogo size={64} /></span>
            </span>
          }
        />
      </p>
    </div>
  );
}

/**
 * Bottom of a slide: a short caption on the left and the Huggy on the right,
 * who grows into whatever room the content above has left. Goes inside a
 * FitColumn, as its flexible part.
 */
export function HuggyFoot({ asset, children, min = 28, max = 56, className }: { asset: HuggyAsset; children?: ReactNode; min?: number; max?: number; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const room = useBoxU(box);
  const size = room ? Math.max(min, Math.min(max, room.h + 4)) : min;
  return (
    <div ref={box} className="relative flex-1" style={{ minHeight: u(min - 3) }}>
      <div className="absolute bottom-0 left-0 font-semibold leading-[1.35]" style={{ color: "var(--soft)", fontSize: u(3.4), width: u(Math.max(26, 86 - size)) }}>
        {children}
      </div>
      <HuggyImg asset={asset} className={cx("absolute", className)} style={{ width: u(size), right: u(-3), bottom: u(-4.4) }} />
    </div>
  );
}

/** Hub colours for each repo type (indigo / red / blue, as on huggingface.co). */
export const KIND_COLOR: Record<RepoKind, { main: string; light: string; dark: string }> = {
  model: { main: "#6366F1", light: "#A5B4FC", dark: "#3730A3" },
  dataset: { main: "#EF4444", light: "#FCA5A5", dark: "#991B1B" },
  space: { main: "#3B82F6", light: "#93C5FD", dark: "#1E40AF" },
};

/** Any official huggingface.co icon (see src/design/hub-icons.ts). */
export function HubGlyph({ icon, size = 5, color }: { icon: HubIconKey; size?: number; color?: string }) {
  const ic: HubIcon = HUB_ICONS[icon];
  const s = u(size);
  return (
    <svg viewBox={`0 0 ${ic.vb} ${ic.vb}`} style={{ width: s, height: s, flexShrink: 0, color: color ?? ic.tint }} aria-hidden>
      {ic.layers.map((l, i) => (
        <path key={i} d={l.d} fill={l.fill ?? "currentColor"} fillOpacity={l.o} fillRule={l.evenodd ? "evenodd" : undefined} />
      ))}
    </svg>
  );
}

/**
 * The official icon for a repo type. Spaces use the Hub's full-colour mark
 * (as on every profile's "spaces" heading) unless a colour is forced.
 */
export function RepoGlyph({ kind, size = 5, color }: { kind: RepoKind; size?: number; color?: string | false }) {
  if (kind === "space" && color === undefined) return <HubGlyph icon="spaceColor" size={size} />;
  // A little firmer than the Hub's own layer opacities, which are made for white pages.
  const ic = HUB_ICONS[kind];
  const fill = color === false ? "currentColor" : (color ?? `var(--k-${kind}, ${KIND_COLOR[kind].light})`);
  return (
    <svg viewBox={`0 0 ${ic.vb} ${ic.vb}`} style={{ width: u(size), height: u(size), flexShrink: 0, color: fill }} aria-hidden>
      {ic.layers.map((l: HubIcon["layers"][number], i: number) => (
        <path key={i} d={l.d} fill="currentColor" fillOpacity={0.35 + 0.65 * l.o} fillRule={l.evenodd ? "evenodd" : undefined} />
      ))}
    </svg>
  );
}

export const KIND_LABEL: Record<RepoKind, { one: string; many: string }> = {
  model: { one: "Model", many: "Models" },
  dataset: { one: "Dataset", many: "Datasets" },
  space: { one: "Space", many: "Spaces" },
};

export function shortDate(iso?: string): string {
  if (!iso) return "";
  // Hub dates are UTC calendar dates (papers are midnight UTC): never shift them.
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

export function repoUrl(r: { id: string; kind: RepoKind }): string {
  const prefix = r.kind === "dataset" ? "datasets/" : r.kind === "space" ? "spaces/" : "";
  return `https://huggingface.co/${prefix}${r.id}`;
}

export const humanTag = (t: string) => t.replace(/-/g, " ").replace(/\b\w/, (c) => c.toUpperCase());

/* ── Guess before reveal ──────────────────────────────────────────────── */

export type GuessPhase = "guess" | "reveal";

/**
 * Pick-then-reveal state. Reveals on the first pick, on "Show me", or by
 * itself after `autoMs`. While the question is open the chapter's progress
 * segment waits (hold), so the slide never leaves before the answer.
 */
export function useGuess<T>(active: boolean, enabled: boolean, autoMs: number, isRight: (pick: T) => boolean) {
  const judge = useRef(isRight);
  judge.current = isRight;
  const [pick, setPick] = useState<T | null>(null);
  const [phase, setPhase] = useState<GuessPhase>(enabled ? "guess" : "reveal");
  const [left, setLeft] = useState(Math.ceil(autoMs / 1000));
  useHold("guess", active && phase === "guess");
  useEffect(() => {
    if (!enabled) setPhase("reveal");
  }, [enabled]);
  useEffect(() => {
    if (!active || phase === "reveal") return;
    const end = Date.now() + autoMs;
    setLeft(Math.ceil(autoMs / 1000));
    const tick = window.setInterval(() => setLeft(Math.max(0, Math.ceil((end - Date.now()) / 1000))), 250);
    const t = window.setTimeout(() => setPhase("reveal"), autoMs);
    return () => {
      window.clearTimeout(t);
      window.clearInterval(tick);
    };
  }, [active, phase, autoMs]);
  const choose = useCallback((v: T) => {
    setPick((p) => p ?? v);
    setPhase("reveal");
    // Silent unless the music is on.
    if (judge.current(v)) getSoundscape().correct();
    else getSoundscape().wrong();
  }, []);
  const skip = useCallback(() => setPhase("reveal"), []);
  return { pick, phase, choose, skip, left, guessed: pick !== null };
}

/** Green is right and red is wrong, on every slide and next to a tick or a cross. */
export const verdictColors = (dark: boolean) => (dark ? { right: "#3DDC84", wrong: "#FF6B6B", ink: "#0B0F19" } : { right: "#0B7A43", wrong: "#C2281D", ink: "#FFFFFF" });

/** A tick or a cross with a few words, in the verdict's colour. */
export function VerdictTag({ right, dark, children, className }: { right: boolean; dark: boolean; children: React.ReactNode; className?: string }) {
  const v = verdictColors(dark);
  return (
    <span className={`inline-flex items-center gap-[0.4em] whitespace-nowrap rounded-full px-[0.8em] py-[0.35em] font-bold leading-none ${className ?? ""}`} style={{ background: right ? v.right : v.wrong, color: v.ink }}>
      {right ? <Check size="1.05em" strokeWidth={3.4} /> : <X size="1.05em" strokeWidth={3.4} />}
      {children}
    </span>
  );
}

/**
 * The guess's instructions, said once and plainly: what to do, how long you
 * have, and a way out. The bar drains with the time left.
 */
export function GuessBar({ ms, running, left, onSkip, prompt }: { ms: number; running: boolean; left: number; onSkip: () => void; prompt: string }) {
  return (
    <div data-interactive>
      <div className="flex items-center justify-between gap-[calc(var(--u)*2)]">
        <p className="t-sm flex items-center gap-[calc(var(--u)*1.6)] font-bold">
          <span className="relative grid h-[calc(var(--u)*6)] w-[calc(var(--u)*6)] shrink-0 place-items-center rounded-full font-mono tabular-nums" style={{ background: "var(--accent)", color: "#0B0F19", fontSize: "calc(var(--u)*3.2)" }} aria-label={`${left} seconds left`}>
            {left}
          </span>
          {prompt}
        </p>
        <button type="button" onClick={onSkip} className="t-xs shrink-0 rounded-full px-[calc(var(--u)*2.4)] py-[calc(var(--u)*1.2)] font-bold" style={{ boxShadow: "inset 0 0 0 1px var(--line)", color: "var(--soft)" }}>
          Show me
        </button>
      </div>
      <div className="mt-[calc(var(--u)*1.8)]">
        <GuessTimer ms={ms} running={running} />
      </div>
    </div>
  );
}

/** Thin countdown line shown while the guess is open. */
export function GuessTimer({ ms, running }: { ms: number; running: boolean }) {
  return (
    <span className="relative block h-[calc(var(--u)*0.6)] w-full overflow-hidden rounded-full" style={{ background: "color-mix(in srgb, var(--fg) 14%, transparent)" }} aria-hidden>
      <span
        className="absolute inset-0 origin-left rounded-full"
        style={{ background: "var(--accent)", animation: running ? `guess-timer ${ms}ms linear forwards` : undefined, transform: running ? undefined : "scaleX(0)" }}
      />
    </span>
  );
}

/* ── Receipt bottom sheet ─────────────────────────────────────────────── */

export interface ReceiptLine {
  label: string;
  meta?: string;
  value: string;
  icon?: ReactNode;
  href?: string;
}

/**
 * A till receipt that slides up over the slide: monospaced line items,
 * dashed rules, torn edge and a barcode made from the person's handle.
 * Holds autoplay while open.
 */
export function ReceiptSheet({
  open,
  onClose,
  title,
  subtitle,
  lines,
  total,
  footnote,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  lines: ReceiptLine[];
  total?: { label: string; value: string };
  footnote?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const { report } = useStory();
  const handle = report?.profile.handle ?? "huggingface";
  useHold("receipt", open);
  const bars = useMemo(() => {
    const h = hashString(handle + title);
    return Array.from({ length: 46 }, (_, i) => 1 + ((h >>> (i % 29)) & 3) + (i % 7 === 0 ? 1 : 0));
  }, [handle, title]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (open) {
      gsap.fromTo(el, { yPercent: 105 }, { yPercent: 0, duration: reduce ? 0 : 0.6, ease: "power4.out" });
      gsap.fromTo(el.querySelectorAll(".js-rline"), { opacity: 0, y: 6 }, { opacity: 1, y: 0, stagger: 0.04, duration: reduce ? 0 : 0.35, delay: reduce ? 0 : 0.25 });
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, onClose]);

  if (!open) return null;
  const date = new Date(report?.analytics.asOfIso ?? Date.now()).toLocaleDateString("en-US", { month: "short", day: "2-digit", year: "numeric" });
  return (
    <div className="sheet-cover absolute z-50" data-interactive role="dialog" aria-modal="true" aria-label={title}>
      <button type="button" className="absolute inset-0 bg-[#0B0F19]/55" onClick={onClose} aria-label="Close receipt" />
      <div ref={ref} className="receipt absolute inset-x-[calc(var(--u)*5)] bottom-0 max-h-[82%] overflow-y-auto overscroll-contain no-scrollbar">
        <div className="px-[calc(var(--u)*6)] pb-[calc(var(--u)*7)] pt-[calc(var(--u)*7)]">
          <div className="flex items-start justify-between">
            <div>
              <p className="t-label opacity-60">Hugging Face · Wrapped 2026</p>
              <p className="display mt-[calc(var(--u)*1.6)] leading-none" style={{ fontSize: u(8) }}>
                {title}
              </p>
              {subtitle && <p className="t-xs mt-[calc(var(--u)*1.2)] font-mono opacity-70">{subtitle}</p>}
            </div>
            <button type="button" onClick={onClose} className="grid h-[calc(var(--u)*8)] w-[calc(var(--u)*8)] shrink-0 place-items-center rounded-full border border-current/20" aria-label="Close">
              <X size="45%" />
            </button>
          </div>
          <p className="t-xs mt-[calc(var(--u)*3)] flex justify-between font-mono opacity-60">
            <span>@{handle}</span>
            <span>{date}</span>
          </p>
          <hr className="receipt-rule" />
          <ul className="font-mono">
            {lines.map((l, i) => {
              const inner = (
                <>
                  <span className="flex min-w-0 items-center gap-[calc(var(--u)*1.6)]">
                    {l.icon}
                    <span className="min-w-0">
                      <span className="block font-semibold leading-[1.2] [overflow-wrap:anywhere]"><SoftBreak text={l.label} /></span>
                      {l.meta && <span className="block leading-[1.3] opacity-65 [overflow-wrap:anywhere]" style={{ fontSize: u(2.8) }}>{l.meta}</span>}
                    </span>
                  </span>
                  <span className="receipt-dots" aria-hidden />
                  <span className="shrink-0 font-semibold tabular-nums">{l.value}</span>
                </>
              );
              return (
                <li key={`${l.label}-${i}`} className="js-rline t-xs">
                  {l.href ? (
                    <a href={l.href} target="_blank" rel="noreferrer" className="receipt-line hover:bg-[#0B0F19]/[0.06]">
                      {inner}
                    </a>
                  ) : (
                    <span className="receipt-line">{inner}</span>
                  )}
                </li>
              );
            })}
          </ul>
          {total && (
            <>
              <hr className="receipt-rule" />
              <p className="t-sm flex justify-between font-mono font-semibold">
                <span>{total.label}</span>
                <span className="tabular-nums">{total.value}</span>
              </p>
            </>
          )}
          <hr className="receipt-rule" />
          <div className="mt-[calc(var(--u)*3)] flex h-[calc(var(--u)*9)] items-stretch justify-center gap-[calc(var(--u)*0.5)]" aria-hidden>
            {bars.map((w, i) => (
              <span key={i} className="bg-[#0B0F19]" style={{ width: `calc(var(--u) * ${w * 0.32})` }} />
            ))}
          </div>
          <p className="t-label mt-[calc(var(--u)*2)] text-center opacity-60" style={{ fontSize: u(2.8), letterSpacing: "0.04em" }}>
            {footnote ?? "Thank you for building in the open"}
          </p>
        </div>
      </div>
    </div>
  );
}

/** Small "receipt" trigger used on list cards. */
export function ReceiptButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      data-no-export
      onClick={onClick}
      className="t-xs inline-flex items-center gap-[calc(var(--u)*1.4)] rounded-full px-[calc(var(--u)*2.6)] py-[calc(var(--u)*1.2)] font-semibold transition-colors hover:bg-[color-mix(in_srgb,var(--fg)_12%,transparent)]"
      style={{ boxShadow: "inset 0 0 0 1px var(--line)" }}
    >
      <svg viewBox="0 0 16 16" style={{ width: "1.1em", height: "1.1em" }} aria-hidden>
        <path d="M3 1.5h10v13l-1.7-1.2-1.6 1.2-1.7-1.2L6.3 14.5l-1.6-1.2L3 14.5z" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
        <path d="M5.5 5h5M5.5 7.5h5M5.5 10h3" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
      </svg>
      {children}
    </button>
  );
}

/**
 * One short confetti burst (about 1.4 s, then gone): a few dozen small flat
 * pieces moved with transforms only. Used to celebrate a right guess.
 */
export function ConfettiBurst({ fire, colors, className }: { fire: boolean; colors: string[]; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [done, setDone] = useState(false);
  const pieces = useMemo(
    () =>
      Array.from({ length: 28 }, (_, i) => ({
        x: ((i * 37) % 100) - 50,
        rot: (i * 53) % 360,
        w: 1 + ((i * 7) % 3) * 0.5,
        c: colors[i % colors.length]!,
        round: i % 4 === 0,
      })),
    [colors],
  );
  useEffect(() => {
    if (!fire || done || !ref.current) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const els = ref.current.querySelectorAll<HTMLElement>(".js-confetti");
    const tl = gsap.timeline({ onComplete: () => setDone(true) });
    els.forEach((el, i) => {
      const p = pieces[i]!;
      tl.fromTo(
        el,
        { x: 0, y: 0, rotate: 0, opacity: 1, scale: 0.4 },
        {
          keyframes: [
            { x: `${p.x * 0.9}cqw`, y: `${-28 - ((i * 13) % 22)}cqw`, scale: 1, rotate: p.rot, duration: 0.55, ease: "power2.out" },
            { y: `${8 + ((i * 11) % 30)}cqw`, rotate: p.rot + 220, opacity: 0, duration: 0.85, ease: "power1.in" },
          ],
        },
        i * 0.008,
      );
    });
    return () => {
      tl.kill();
    };
  }, [fire, done, pieces]);
  if (!fire || done) return null;
  return (
    <div ref={ref} className={cx("pointer-events-none absolute left-1/2 top-1/2 z-20 h-0 w-0", className)} aria-hidden>
      {pieces.map((p, i) => (
        <span
          key={i}
          className="js-confetti absolute block"
          style={{ width: `calc(var(--u) * ${p.w * 1.6})`, height: `calc(var(--u) * ${p.round ? p.w * 1.6 : p.w * 0.8})`, background: p.c, borderRadius: p.round ? "50%" : "1px", opacity: 0 }}
        />
      ))}
    </div>
  );
}

/**
 * Font size for a hero number that sits next to its label: shrinks with the
 * digit count so 1 to 1,000,000 never overflows the fixed stage. `room` is the
 * width (in --u) the number may take.
 */
export function megaFontSize(value: number, room = 52): string {
  const chars = Math.max(1, Math.round(value).toLocaleString("en-US").length);
  return `calc(var(--u) * ${Math.min(34, room / (chars * 0.6)).toFixed(2)})`;
}
