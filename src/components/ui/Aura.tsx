"use client";

import { useEffect, useRef, type CSSProperties } from "react";
import { GLYPHS, glyphAt } from "@/design/glyphs";
import type { Palette } from "@/design/tokens";
import { calmMotion } from "@/lib/perf/lite";
import { cx } from "./primitives";

/** The pattern repeats every PERIOD_COLS x PERIOD_ROWS cells. */
const PERIOD_COLS = 8;
const PERIOD_ROWS = 4;
const GLYPH_SIZE = 15;
const WAKE_RADIUS = 170;

type IconPaths = Record<keyof typeof GLYPHS, { k: number; layers: Array<{ p: Path2D; o: number; rule: CanvasFillRule }> }>;

let iconCache: IconPaths | null = null;
function icons(): IconPaths {
  iconCache ??= Object.fromEntries(
    Object.entries(GLYPHS).map(([k, ic]) => [
      k,
      {
        k: 24 / ic.vb,
        layers: ic.layers.map((l) => ({
          p: new Path2D(l.d),
          o: l.o,
          rule: ("evenodd" in l && l.evenodd ? "evenodd" : "nonzero") as CanvasFillRule,
        })),
      },
    ]),
  ) as IconPaths;
  return iconCache;
}

const mod = (a: number, n: number) => ((a % n) + n) % n;

function drawGlyph(
  ctx: CanvasRenderingContext2D,
  dpr: number,
  x: number,
  y: number,
  col: number,
  row: number,
  wake: number,
  alpha: number,
  color: string,
) {
  const g = glyphAt(mod(col, PERIOD_COLS), mod(row, PERIOD_ROWS));
  const s = (GLYPH_SIZE / 24) * (1 + wake * 0.75);
  const rot = ((mod(col * 7 + row * 3, 5) - 2) * 0.12) + wake * 0.6;
  const icon = icons()[g];
  ctx.fillStyle = color;
  ctx.setTransform(dpr * s * Math.cos(rot), dpr * s * Math.sin(rot), -dpr * s * Math.sin(rot), dpr * s * Math.cos(rot), dpr * x, dpr * y);
  ctx.translate(-12, -12);
  ctx.scale(icon.k, icon.k);
  for (const l of icon.layers) {
    ctx.globalAlpha = Math.min(1, alpha * (0.45 + l.o * 0.9));
    ctx.fill(l.p, l.rule);
  }
}

/**
 * "Wrapping paper": a quiet grid of Hub glyphs. Glyphs near a moving pointer
 * wake up (grow, turn, take the accent colour) and fall asleep again.
 *
 * The paper is drawn ONCE and never moves, so at rest it costs nothing. Only
 * the few glyphs near the pointer are drawn, at most 30 times a second, and
 * that loop stops as soon as they are asleep. No wake with reduced motion, on
 * touch screens or inside the story stage.
 */
export function Aura({
  palette,
  className,
  interactive = true,
  cell = 58,
  ink,
  accent,
  quiet = 0.11,
}: {
  palette: Palette;
  className?: string;
  interactive?: boolean;
  /** Grid spacing in px. */
  cell?: number;
  /** Glyph colour (defaults to the palette foreground). */
  ink?: string;
  /** Colour glyphs take near the pointer. */
  accent?: string;
  /** Resting opacity of the glyphs. */
  quiet?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const paperRef = useRef<HTMLCanvasElement>(null);
  const wakeRef = useRef<HTMLCanvasElement>(null);
  const base = ink ?? palette.fg;
  const hot = accent ?? palette.accent;

  useEffect(() => {
    const host = ref.current;
    const paper = paperRef.current;
    const wakeCanvas = wakeRef.current;
    if (!host || !paper || !wakeCanvas) return;
    const pctx = paper.getContext("2d");
    const wctx = wakeCanvas.getContext("2d");
    if (!pctx || !wctx) return;

    const calm = calmMotion() || Boolean(host.closest(".stage"));
    const canHover = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
    const wakeOn = () => interactive && canHover && !calm;
    let dpr = 1;
    let w = 0;
    let h = 0;

    const paint = () => {
      const r = host.getBoundingClientRect();
      w = r.width;
      h = r.height;
      if (w < 1 || h < 1) return;
      // Faint decoration: it does not need retina density.
      dpr = Math.min(window.devicePixelRatio || 1, calm ? 1 : 1.25);
      const pw = w;
      const ph = h;
      paper.width = Math.ceil(pw * dpr);
      paper.height = Math.ceil(ph * dpr);
      paper.style.width = `${pw}px`;
      paper.style.height = `${ph}px`;
      pctx.setTransform(1, 0, 0, 1, 0, 0);
      pctx.clearRect(0, 0, paper.width, paper.height);
      const cols = Math.ceil(pw / cell) + 2;
      const rows = Math.ceil(ph / cell) + 2;
      for (let j = -1; j < rows; j++) {
        for (let i = -1; i < cols; i++) {
          const x = i * cell + (mod(j, 2) ? cell / 2 : 0);
          const y = j * cell + cell / 2;
          drawGlyph(pctx, dpr, x, y, i, j, 0, quiet, base);
        }
      }
      pctx.globalAlpha = 1;
      const awake = wakeOn();
      wakeCanvas.width = awake ? Math.ceil(w * dpr) : 0;
      wakeCanvas.height = awake ? Math.ceil(h * dpr) : 0;
    };

    let lastW = -1;
    let lastH = -1;
    const ro = new ResizeObserver(() => {
      const r = host.getBoundingClientRect();
      if (Math.abs(r.width - lastW) < 1 && Math.abs(r.height - lastH) < 1) return;
      lastW = r.width;
      lastH = r.height;
      paint();
    });
    ro.observe(host);

    // Pointer wake-up: drawn only while the pointer moves near glyphs.
    const pointer = { x: -9999, y: -9999, tx: -9999, ty: -9999 };
    const wake = new Map<string, number>();
    let raf = 0;
    let lastFrame = 0;

    const frame = (now: number) => {
      raf = 0;
      if (now - lastFrame < 32) {
        raf = requestAnimationFrame(frame);
        return;
      }
      lastFrame = now;
      pointer.x += (pointer.tx - pointer.x) * 0.3;
      pointer.y += (pointer.ty - pointer.y) * 0.3;
      wctx.setTransform(1, 0, 0, 1, 0, 0);
      wctx.clearRect(0, 0, wakeCanvas.width, wakeCanvas.height);
      // Only the cells around the pointer can be awake.
      const reach = WAKE_RADIUS + cell;
      const j0 = Math.floor((pointer.y - reach) / cell);
      const j1 = Math.ceil((pointer.y + reach) / cell);
      const i0 = Math.floor((pointer.x - reach) / cell) - 1;
      const i1 = Math.ceil((pointer.x + reach) / cell);
      const seen = new Set<string>();
      for (let j = j0; j <= j1; j++) {
        for (let i = i0; i <= i1; i++) {
          const x = i * cell + (mod(j, 2) ? cell / 2 : 0);
          const y = j * cell + cell / 2;
          const key = `${i},${j}`;
          seen.add(key);
          const d = Math.hypot(x - pointer.x, y - pointer.y);
          const target = d < WAKE_RADIUS ? 1 - d / WAKE_RADIUS : 0;
          const prev = wake.get(key) ?? 0;
          const v = prev + (target - prev) * (target > prev ? 0.3 : 0.08);
          if (v > 0.01) wake.set(key, v);
          else wake.delete(key);
        }
      }
      for (const key of wake.keys()) if (!seen.has(key)) wake.delete(key);
      for (const [key, v] of wake) {
        const [i, j] = key.split(",").map(Number) as [number, number];
        const x = i * cell + (mod(j, 2) ? cell / 2 : 0);
        const y = j * cell + cell / 2;
        drawGlyph(wctx, dpr, x, y, i, j, v, quiet + v * 0.75, v > 0.15 ? hot : base);
      }
      wctx.globalAlpha = 1;
      const settled = Math.abs(pointer.tx - pointer.x) < 0.5 && Math.abs(pointer.ty - pointer.y) < 0.5;
      // Keep drawing while the pointer moves or glyphs are still falling asleep.
      if (!settled || wake.size > 0) raf = requestAnimationFrame(frame);
    };
    const kick = () => {
      if (!raf && document.visibilityState === "visible") raf = requestAnimationFrame(frame);
    };
    const onMove = (e: PointerEvent) => {
      const r = host.getBoundingClientRect();
      pointer.tx = e.clientX - r.left;
      pointer.ty = e.clientY - r.top;
      if (pointer.x < -9000) {
        pointer.x = pointer.tx;
        pointer.y = pointer.ty;
      }
      kick();
    };
    const onLeave = () => {
      pointer.tx = -9999;
      pointer.ty = -9999;
      kick();
    };
    if (wakeOn()) {
      window.addEventListener("pointermove", onMove, { passive: true });
      document.addEventListener("pointerleave", onLeave);
    }

    return () => {
      if (raf) cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerleave", onLeave);
    };
  }, [base, hot, quiet, cell, interactive]);

  return (
    <div ref={ref} className={cx("aura grain", className)} style={{ "--a-bg": palette.bg } as CSSProperties} aria-hidden>
      <canvas ref={paperRef} className="aura__paper" />
      <canvas ref={wakeRef} className="aura__canvas" />
    </div>
  );
}
