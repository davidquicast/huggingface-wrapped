"use client";

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { FINISH_EVENT } from "@/lib/perf/finish";
import { calmMotion } from "@/lib/perf/lite";
import { cx } from "./primitives";

const reduced = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Streams text the way a language model does: token-sized chunks with an
 * uneven rhythm, a short "thinking" pause first, and a caret while writing.
 */
export function Typewriter({
  text,
  active = true,
  delay = 0,
  speed = 1,
  className,
  style,
  onDone,
  thinking = true,
  pen,
}: {
  text: string;
  active?: boolean;
  delay?: number;
  /** 1 = ~45 chars/s */
  speed?: number;
  className?: string;
  style?: CSSProperties;
  onDone?: () => void;
  thinking?: boolean;
  /** Replaces the block caret: rides the end of the text while it is written and stays as a sign-off. */
  pen?: ReactNode;
}) {
  const [n, setN] = useState(0);
  const [phase, setPhase] = useState<"idle" | "think" | "write" | "done">("idle");
  const done = useRef(onDone);
  done.current = onDone;

  useEffect(() => {
    if (!active) {
      setN(0);
      setPhase("idle");
      return;
    }
    if (reduced()) {
      setN(text.length);
      setPhase("done");
      done.current?.();
      return;
    }
    let i = 0;
    let t: number;
    const step = () => {
      const chunk = 1 + Math.floor(Math.random() * 4);
      i = Math.min(text.length, i + chunk);
      setN(i);
      if (i >= text.length) {
        setPhase("done");
        done.current?.();
        return;
      }
      const ch = text[i - 1];
      const pause = ch === "." || ch === "," ? 140 : 0;
      t = window.setTimeout(step, (35 + Math.random() * 55 + pause) / speed);
    };
    setN(0);
    // Without the "thinking" dots, nothing shows (not even the caret) until writing starts.
    setPhase(thinking ? "think" : "idle");
    t = window.setTimeout(
      () => {
        setPhase("write");
        step();
      },
      delay + (thinking ? 650 : 0),
    );
    // Saving the slide as an image: the whole line at once.
    const finish = () => {
      window.clearTimeout(t);
      setN(text.length);
      setPhase("done");
      done.current?.();
    };
    window.addEventListener(FINISH_EVENT, finish);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener(FINISH_EVENT, finish);
    };
  }, [text, active, delay, speed, thinking]);

  return (
    <span className={className} style={style} aria-label={text} data-phase={phase}>
      <span aria-hidden>
        {phase === "think" ? (
          <>
            {pen}
            <span className={cx("inline-flex gap-[0.18em] align-middle opacity-70", pen ? "pl-[1.9em]" : undefined)}>
              {[0, 1, 2].map((k) => (
                <span
                  key={k}
                  className="inline-block h-[0.32em] w-[0.32em] rounded-full bg-current"
                  style={{ animation: `blink 0.9s ${k * 0.15}s infinite` }}
                />
              ))}
            </span>
          </>
        ) : (
          <>
            {text.slice(0, n)}
            {pen ? phase !== "idle" && pen : phase === "write" && <span className="caret" />}
            <span style={{ visibility: "hidden" }}>{text.slice(n)}</span>
          </>
        )}
      </span>
    </span>
  );
}

/** Counts up to a number once `active` turns on. */
export function CountUp({
  value,
  active = true,
  duration = 1.6,
  delay = 0,
  format = (n: number) => Math.round(n).toLocaleString("en-US"),
  className,
}: {
  value: number;
  active?: boolean;
  duration?: number;
  delay?: number;
  format?: (n: number) => string;
  className?: string;
}) {
  const [v, setV] = useState(0);
  useEffect(() => {
    if (!active) {
      setV(0);
      return;
    }
    if (reduced()) {
      setV(value);
      return;
    }
    let raf = 0;
    const start = performance.now() + delay * 1000;
    const tick = (now: number) => {
      const p = Math.min(1, Math.max(0, (now - start) / (duration * 1000)));
      const e = 1 - Math.pow(1 - p, 4);
      setV(value * e);
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    const finish = () => {
      cancelAnimationFrame(raf);
      setV(value);
    };
    window.addEventListener(FINISH_EVENT, finish);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener(FINISH_EVENT, finish);
    };
  }, [value, active, duration, delay]);
  return <span className={cx("tnum", className)}>{format(v)}</span>;
}

/** 3D tilt that follows the pointer, with a sheen. At rest it is a plain box: no 3D layer is kept per card. */
export function Tilt({
  children,
  className,
  max = 12,
  sheen = true,
  style,
}: {
  children: ReactNode;
  className?: string;
  max?: number;
  sheen?: boolean;
  style?: CSSProperties;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const onMove = (e: React.PointerEvent) => {
    const el = ref.current;
    if (!el || e.pointerType === "touch" || calmMotion()) return;
    const r = el.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width;
    const py = (e.clientY - r.top) / r.height;
    el.style.transform = `perspective(900px) rotateX(${((0.5 - py) * max).toFixed(2)}deg) rotateY(${((px - 0.5) * max).toFixed(2)}deg)`;
    el.style.setProperty("--sx", `${px * 100}%`);
    el.style.setProperty("--sy", `${py * 100}%`);
    el.style.setProperty("--so", "1");
  };
  const onLeave = () => {
    const el = ref.current;
    if (!el) return;
    el.style.transform = "";
    el.style.setProperty("--so", "0");
  };
  return (
    <div style={style} className={className}>
      <div
        ref={ref}
        onPointerMove={onMove}
        onPointerLeave={onLeave}
        className="relative h-full w-full"
        style={{
          transition: "transform 0.4s cubic-bezier(.2,.8,.2,1)",
        }}
      >
        {children}
        {sheen && (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 rounded-[inherit]"
            style={{
              // Plain opacity, no blend mode: one blend layer per card is expensive.
              opacity: "calc(var(--so, 0) * 0.55)",
              transition: "opacity 0.4s",
              background:
                "radial-gradient(circle at var(--sx,50%) var(--sy,50%), rgba(255,255,255,0.55), transparent 45%), linear-gradient(115deg, transparent 20%, rgba(255,0,137,0.25) 35%, rgba(33,222,117,0.25) 50%, rgba(255,141,0,0.25) 65%, transparent 80%)",
              borderRadius: "inherit",
            }}
          />
        )}
      </div>
    </div>
  );
}
