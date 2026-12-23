"use client";

import { Fragment, useCallback, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ElementType, type ReactNode, type RefObject } from "react";
import { cx } from "@/components/ui/primitives";

/**
 * Fitting tools for the fixed 9:16 stage. Everything on a slide is sized in
 * --u, so once something fits it fits at every screen size; these helpers
 * decide the size from the real content (names, counts, lines) instead of a
 * guess. They measure once per content change, never per frame.
 */

/** Pieces of a Hub name that may be split across lines: after - _ . / and at camelCase humps. */
export function softPieces(text: string): string[] {
  return text
    .split(/([^-_./\s]*[-_./]+)/)
    .filter(Boolean)
    .flatMap((p) => (p.length > 12 ? p.replace(/([a-z])([A-Z])/g, "$1\u0000$2").split("\u0000") : [p]));
}

/** A name that breaks where a person would break it, never in the middle of a word when avoidable. */
export function SoftBreak({ text }: { text: string }) {
  return (
    <>
      {softPieces(text).map((p, i) => (
        <Fragment key={i}>
          {i > 0 && <wbr />}
          {p}
        </Fragment>
      ))}
    </>
  );
}

/** Keeps both ends of a name that is too long to show (the tail often holds the version). */
export function middleCut(text: string, max: number): string {
  const chars = Array.from(text);
  if (chars.length <= max) return text;
  const head = Math.ceil((max - 1) * 0.62);
  return `${chars.slice(0, head).join("")}…${chars.slice(chars.length - (max - 1 - head)).join("")}`;
}

/** Pixels per --u at an element. */
function unitPx(el: HTMLElement): number {
  const probe = document.createElement("span");
  probe.style.cssText = "position:absolute;visibility:hidden;width:calc(var(--u) * 100);height:0;padding:0;border:0";
  el.appendChild(probe);
  const w = probe.offsetWidth / 100;
  probe.remove();
  return w || 1;
}

interface Fit {
  size: number;
  /** Words are longer than a line even at the smallest size: allow breaks anywhere. */
  hard: boolean;
  /** Text actually shown (middle-cut only when nothing else fits). */
  shown: string;
}

/**
 * Text that picks its own size: the largest one between `min` and `max` (in u)
 * that fits the width in at most `lines` lines. Names break at separators.
 */
export function FitText({
  text,
  max,
  min,
  lines = 1,
  as: Tag = "span",
  className,
  style,
  title,
}: {
  text: string;
  max: number;
  min: number;
  lines?: number;
  as?: ElementType;
  className?: string;
  style?: CSSProperties;
  title?: string;
}) {
  const ref = useRef<HTMLElement>(null);
  const [fit, setFit] = useState<Fit>({ size: max, hard: false, shown: text });

  const measure = useCallback(() => {
    const el = ref.current;
    if (!el?.parentElement || !el.clientWidth) return;
    const c = document.createElement("span");
    c.className = el.className;
    c.style.cssText = `${el.style.cssText};position:absolute;visibility:hidden;display:block;transform:none;opacity:1;width:${el.clientWidth - 1}px;height:auto;max-height:none;overflow-wrap:normal`;
    c.setAttribute("aria-hidden", "true");
    const fill = (t: string) => {
      c.textContent = "";
      softPieces(t).forEach((p, i) => {
        if (i) c.appendChild(document.createElement("wbr"));
        c.appendChild(document.createTextNode(p));
      });
    };
    fill(text);
    el.parentElement.appendChild(c);
    const lineCount = () => {
      const cs = getComputedStyle(c);
      const lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.2;
      return Math.round(c.offsetHeight / lh);
    };
    const ok = (size: number) => {
      c.style.fontSize = `calc(var(--u) * ${size})`;
      return c.scrollWidth <= c.clientWidth + 1 && lineCount() <= lines;
    };
    let next: Fit;
    if (ok(max)) next = { size: max, hard: false, shown: text };
    else if (ok(min)) {
      let lo = min;
      let hi = max;
      for (let i = 0; i < 6; i++) {
        const mid = (lo + hi) / 2;
        if (ok(mid)) lo = mid;
        else hi = mid;
      }
      next = { size: Math.floor(lo * 100) / 100, hard: false, shown: text };
    } else {
      c.style.overflowWrap = "anywhere";
      let shown = text;
      ok(min);
      if (lineCount() > lines) {
        // Longest middle-cut version that fits.
        let lo = 6;
        let hi = Array.from(text).length;
        while (hi - lo > 1) {
          const mid = (lo + hi) >> 1;
          fill(middleCut(text, mid));
          if (lineCount() <= lines) lo = mid;
          else hi = mid;
        }
        shown = middleCut(text, lo);
      }
      next = { size: min, hard: true, shown };
    }
    c.remove();
    setFit((p) => (p.size === next.size && p.hard === next.hard && p.shown === next.shown ? p : next));
  }, [text, max, min, lines]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    measure();
    // Only the width in u matters: a plain window resize keeps the ratio, so it costs nothing.
    let ratio = 0;
    const ro = new ResizeObserver(() => {
      const r = Math.round((el.clientWidth / unitPx(el)) * 4);
      if (r === ratio) return;
      ratio = r;
      measure();
    });
    ro.observe(el);
    let live = true;
    void document.fonts?.ready.then(() => live && measure());
    return () => {
      live = false;
      ro.disconnect();
    };
  }, [measure]);

  return (
    <Tag
      ref={ref}
      className={cx("block", className)}
      title={title ?? (fit.shown !== text ? text : undefined)}
      style={{ ...style, fontSize: `calc(var(--u) * ${fit.size})`, overflowWrap: fit.hard ? "anywhere" : "normal" }}
    >
      <SoftBreak text={fit.shown} />
    </Tag>
  );
}

/** Size of an element in u, so a drawing can be composed for the room it really has. */
export function useBoxU(ref: RefObject<HTMLElement | null>): { w: number; h: number } | null {
  const [box, setBox] = useState<{ w: number; h: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => {
      const px = unitPx(el);
      const w = Math.round((el.clientWidth / px) * 2) / 2;
      const h = Math.round((el.clientHeight / px) * 2) / 2;
      setBox((p) => (p && p.w === w && p.h === h ? p : { w, h }));
    };
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return box;
}

/**
 * Full-height column that never overflows: flexible parts give way first, and
 * if the content is still taller than the stage the whole column is set in a
 * smaller unit (everything keeps its proportions). `fitKey` = what the content
 * depends on.
 */
export function FitColumn({ children, className, fitKey = "", min = 0.72 }: { children: ReactNode; className?: string; fitKey?: string; min?: number }) {
  const outer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [k, setK] = useState(1);
  const key = useMemo(() => fitKey, [fitKey]);
  useLayoutEffect(() => {
    const o = outer.current;
    const n = inner.current;
    if (!o || !n) return;
    let cur = 1;
    const apply = (v: number) => {
      cur = v;
      n.style.setProperty("--u", v === 1 ? "var(--u0)" : `calc(var(--u0) * ${v})`);
    };
    const fit = () => {
      for (let i = 0; i < 5 && cur > min && n.offsetHeight > o.clientHeight + 1; i++) {
        apply(Math.max(min, Math.round(cur * Math.max(0.9, Math.min(0.985, o.clientHeight / n.offsetHeight)) * 1000) / 1000));
      }
      setK(cur);
    };
    const restart = () => {
      apply(1);
      fit();
    };
    // Names pick their size right after the first layout, so measure again
    // before the first paint and once the fonts are in. Later changes only shrink.
    restart();
    const raf = requestAnimationFrame(restart);
    let live = true;
    void document.fonts?.ready.then(() => live && restart());
    const ro = new ResizeObserver(fit);
    ro.observe(n);
    return () => {
      live = false;
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [key, min]);
  return (
    <div ref={outer} className="relative h-full" style={{ "--u0": "var(--u)" } as CSSProperties}>
      <div ref={inner} className={cx("relative flex min-h-full flex-col", className)} style={{ "--u": k === 1 ? "var(--u0)" : `calc(var(--u0) * ${k})` } as CSSProperties}>
        {children}
      </div>
    </div>
  );
}
