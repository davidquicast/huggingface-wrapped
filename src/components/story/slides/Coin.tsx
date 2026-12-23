"use client";

import gsap from "gsap";
import { useGSAP } from "@gsap/react";
import { useRef, useState } from "react";
import { MEDAL_VIEWBOX, medalEdge, type MedalLayers } from "@/design/medal-svg";
import type { PaletteKey } from "@/domain/types";
import { calmMotion } from "@/lib/perf/lite";

gsap.registerPlugin(useGSAP);

/**
 * The persona coin, a real solid seen in perspective. Straight on it is the
 * plain drawing; the depth only shows while it leans or turns.
 *
 * Built to stay smooth: each face is three flat layers the GPU only has to
 * move (field, rim, Huggy, at different depths), and the edge is one small
 * canvas behind them, projected with the same perspective. Everything is
 * written once per frame from `pose`; at rest nothing runs.
 * Sizes in cqmin: shares of the coin's own box.
 */
const HALF = 4.6;
const SUNK = 2.6;
const RADIUS = (99 * 0.99 * 100) / 202;
const PERSPECTIVE = 1000;
const FACETS = 72;
/** The canvas is larger than the coin: the near side grows as it leans. */
const ROOM = 1.24;

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const RING = Array.from({ length: FACETS + 1 }, (_, i) => [Math.cos((i / FACETS) * Math.PI * 2), Math.sin((i / FACETS) * Math.PI * 2)] as const);

interface Pose {
  ry: number;
  rx: number;
  s: number;
  /** Where the streak of light is, in % of its own width. */
  light: number;
}

function drawEdge(canvas: HTMLCanvasElement, size: number, pose: Pose, palette: PaletteKey) {
  const g = canvas.getContext("2d");
  if (!g) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const px = Math.round(size * ROOM * dpr);
  if (canvas.width !== px) canvas.width = canvas.height = px;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, px, px);
  g.setTransform(dpr, 0, 0, dpr, px / 2, px / 2);
  const c = medalEdge(palette);
  const lip = channels(c.lip);
  const rim = channels(c.rim);
  const [ca, sa] = [Math.cos((pose.ry * Math.PI) / 180), Math.sin((pose.ry * Math.PI) / 180)];
  const [cb, sb] = [Math.cos((pose.rx * Math.PI) / 180), Math.sin((pose.rx * Math.PI) / 180)];
  const half = (HALF * size) / 100;
  // The same chain as the CSS: scale, rotateX, rotateY, back by half, perspective.
  const turn = (x: number, y: number, z: number) => {
    const y1 = y * cb - z * sb;
    const z1 = y * sb + z * cb;
    return [x * ca + z1 * sa, y1, z1 * ca - x * sa] as const;
  };
  const rad = ((RADIUS * size) / 100) * pose.s;
  const deep = half * pose.s;
  const at = (i: number, z: number) => {
    const [x, y, w] = turn(RING[i]![0] * rad, RING[i]![1] * rad, z * deep);
    const f = PERSPECTIVE / (PERSPECTIVE - w + half);
    return [x * f, y * f] as const;
  };
  const quad = (i: number, from: number, to: number, z: number) => {
    const next = i + 1;
    const p = [at(i, -z), at(next, -z), at(next, z), at(i, z)] as const;
    const mix = (a: readonly [number, number], b: readonly [number, number], t: number) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t] as const;
    const q = [mix(p[0], p[1], from), mix(p[0], p[1], to), mix(p[3], p[2], to), mix(p[3], p[2], from)];
    g.beginPath();
    q.forEach(([x, y], k) => (k ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.closePath();
    g.fill();
  };
  for (let i = 0; i < FACETS; i++) {
    const t = ((i + 0.5) / FACETS) * Math.PI * 2;
    const n = turn(Math.cos(t), Math.sin(t), 0);
    // Facing the eye, which sits on the axis at the perspective distance.
    if (n[2] * (PERSPECTIVE + half) - rad <= 0) continue;
    // Lit from the upper left, wherever the coin points.
    const lit = Math.round(18 + 41 * (1 + (-n[0] * 0.64 - n[1] * 0.77))) / 100;
    g.fillStyle = `rgb(${rim.map((v, k) => Math.round(v + (lip[k]! - v) * lit)).join(",")})`;
    quad(i, -0.04, 1.04, 1);
    g.fillStyle = c.side;
    quad(i, 0.3, 0.68, 0.84);
  }
}

const STREAK =
  "linear-gradient(90deg, transparent, rgba(255,255,255,0.4) 22%, rgba(255,255,255,0.4) 62%, transparent 62.5%, transparent 74%, rgba(255,255,255,0.26) 74.5%, rgba(255,255,255,0.26) 86%, transparent)";

/** A flat streak of light, clipped to the face. Hidden at rest. */
const Sheen = () => (
  <span
    data-no-export
    aria-hidden
    className="js-sheen invisible pointer-events-none absolute overflow-hidden rounded-full [backface-visibility:hidden]"
    style={{ left: "1.6%", top: "1.6%", width: "96.8%", height: "96.8%", transform: `translateZ(${HALF + 0.3}cqmin)` }}
  >
    <span className="absolute -top-[20%] left-0 h-[140%] w-[46%]" style={{ background: STREAK, willChange: "transform" }} />
  </span>
);

const Layer = ({ svg, z, children }: { svg: string; z: number; children?: React.ReactNode }) => (
  <span className="absolute inset-0 [backface-visibility:hidden]" style={{ transform: `translateZ(${z}cqmin)`, willChange: "transform" }}>
    <svg viewBox={MEDAL_VIEWBOX} className="absolute inset-0 h-full w-full" style={{ overflow: "visible" }} aria-hidden dangerouslySetInnerHTML={{ __html: svg }} />
    {children}
  </span>
);

export function Coin({ front, back, palette, active, label, children }: { front: MedalLayers; back: Omit<MedalLayers, "huggy">; palette: PaletteKey; active: boolean; label: (flipped: boolean) => string; children: React.ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  const coin = useRef<HTMLButtonElement>(null);
  const edge = useRef<HTMLCanvasElement>(null);
  const pose = useRef<Pose>({ ry: 0, rx: 0, s: 1, light: -160 });
  /** Measured once when a movement starts, never per frame. */
  const box = useRef<{ x: number; y: number; w: number; h: number; size: number; sheens: HTMLElement[] } | null>(null);
  const turning = useRef(false);
  const [flipped, setFlipped] = useState(false);

  const wake = () => {
    if (box.current || !root.current || !coin.current || !edge.current) return;
    const r = root.current.getBoundingClientRect();
    const sheens = [...root.current.querySelectorAll<HTMLElement>(".js-sheen")];
    box.current = { x: r.x, y: r.y, w: r.width, h: r.height, size: coin.current.offsetWidth, sheens };
    for (const el of [edge.current, ...sheens]) el.style.visibility = "visible";
  };
  const paint = () => {
    const b = box.current;
    if (!b || !coin.current || !edge.current) return;
    const p = pose.current;
    coin.current.style.transform = `rotateY(${p.ry.toFixed(2)}deg) rotateX(${p.rx.toFixed(2)}deg) scale(${p.s.toFixed(4)})`;
    for (const el of b.sheens) (el.firstElementChild as HTMLElement).style.transform = `translateX(${p.light.toFixed(1)}%) rotate(18deg)`;
    drawEdge(edge.current, b.size, p, palette);
  };
  /** Straight on again: the edge and the light go away and nothing is left running. */
  const settle = (ry: number) => {
    gsap.killTweensOf(pose.current);
    Object.assign(pose.current, { ry, rx: 0, s: 1, light: -160 });
    if (coin.current) coin.current.style.transform = `rotateY(${ry}deg)`;
    for (const el of [edge.current, ...(box.current?.sheens ?? [])]) if (el) el.style.visibility = "hidden";
    box.current = null;
    turning.current = false;
  };

  useGSAP(
    () => {
      if (!active || calmMotion()) return;
      const p = pose.current;
      const facing = p.ry;
      turning.current = true;
      wake();
      gsap
        .timeline({ delay: 0.1, onUpdate: paint, onComplete: () => settle(facing) })
        .fromTo(p, { ry: facing + 720, s: 0.3 }, { ry: facing, s: 1, duration: 1.8, ease: "power3.out" }, 0)
        .fromTo(p, { light: -160 }, { light: 300, duration: 1.1, ease: "power2.inOut" }, 0.8);
      paint();
      return () => settle(facing);
    },
    { scope: root, dependencies: [active] },
  );

  /** Follows the pointer: the coin leans, its side shows and the light slides across. */
  const lean = (e: React.PointerEvent) => {
    if (e.pointerType === "touch" || turning.current || calmMotion()) return;
    wake();
    const b = box.current;
    if (!b) return;
    const x = (e.clientX - b.x) / b.w - 0.5;
    const y = (e.clientY - b.y) / b.h - 0.5;
    gsap.to(pose.current, { ry: (flipped ? 180 : 0) + x * 68, rx: -y * 48, light: 70 + x * 230, duration: 0.5, ease: "power3.out", overwrite: true, onUpdate: paint });
  };
  const leave = () => {
    if (turning.current || !box.current) return;
    const ry = flipped ? 180 : 0;
    gsap.to(pose.current, { ry, rx: 0, light: 300, duration: 0.7, ease: "power3.out", overwrite: true, onUpdate: paint, onComplete: () => settle(ry) });
  };
  /** A tap turns the coin over: the back says how it was earned. */
  const flip = () => {
    if (turning.current) return;
    const ry = flipped ? 0 : 180;
    setFlipped(!flipped);
    if (calmMotion()) return settle(ry);
    const p = pose.current;
    gsap.killTweensOf(p);
    wake();
    turning.current = true;
    gsap
      .timeline({ onUpdate: paint, onComplete: () => settle(ry) })
      .to(p, { ry, duration: 1.25, ease: "power2.inOut" }, 0)
      .to(p, { rx: 16, s: 1.04, duration: 0.6, ease: "sine.out" }, 0)
      .to(p, { rx: 0, s: 1, duration: 0.65, ease: "sine.inOut" }, 0.6)
      // The light catches the face that leaves, then sweeps the one that arrives.
      .fromTo(p, { light: -160 }, { light: 300, duration: 0.6, ease: "power1.in" }, 0)
      .fromTo(p, { light: -160 }, { light: 300, duration: 0.6, ease: "power1.out", immediateRender: false }, 0.65);
  };

  return (
    <div ref={root} className="absolute inset-0" onPointerMove={lean} onPointerLeave={leave}>
      {/* Size container: only cq units inside. */}
      <div className="absolute inset-0 grid place-items-center" style={{ containerType: "size" }}>
        <canvas ref={edge} data-no-export aria-hidden className="invisible pointer-events-none absolute" style={{ width: `${ROOM * 100}cqmin`, height: `${ROOM * 100}cqmin`, left: `calc(50cqw - ${ROOM * 50}cqmin)`, top: `calc(50cqh - ${ROOM * 50}cqmin)` }} />
        <div className="absolute inset-0 grid place-items-center" style={{ perspective: `${PERSPECTIVE}px` }}>
          {/* Pushed back by half its thickness, so the face at rest sits at z = 0 and stays sharp. */}
          <div className="[transform-style:preserve-3d]" style={{ transform: `translateZ(${-HALF}cqmin)` }}>
            <button ref={coin} type="button" data-interactive className="js-coin relative block cursor-pointer [transform-style:preserve-3d]" style={{ width: "100cqmin", height: "100cqmin", willChange: "transform" }} onClick={flip} aria-pressed={flipped} aria-label={label(flipped)}>
              <span data-no-export={flipped || undefined} className="absolute inset-0 [transform-style:preserve-3d]">
                <Layer svg={front.field} z={HALF - SUNK} />
                <Layer svg={front.rim} z={HALF} />
                <Layer svg={front.huggy} z={HALF + 0.1} />
                <Sheen />
              </span>
              <span data-no-export={!flipped || undefined} className="absolute inset-0 [transform-style:preserve-3d]" style={{ transform: "rotateY(180deg)" }} aria-hidden>
                <Layer svg={back.field} z={HALF - SUNK}>
                  {children}
                </Layer>
                <Layer svg={back.rim} z={HALF} />
                <Sheen />
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
