"use client";

import type { CSSProperties } from "react";
import { HUB_ICONS, type HubIcon, type HubIconKey } from "@/design/hub-icons";
import type { RepoKind } from "@/domain/types";

/**
 * 3D versions of the official huggingface.co icons (src/design/hub-icons.ts).
 * Faces keep the Hub's own shapes and tints. Flat shading only (solid tones, no
 * gradients, no glow), so the objects stay crisp on any background.
 */

/** Mixes two #RRGGBB colours: t = 0 → a, t = 1 → b. */
export function mixHex(a: string, b: string, t: number): string {
  const p = (h: string) => {
    const x = h.replace("#", "");
    const n = parseInt(x.length === 3 ? x.replace(/./g, (c) => c + c) : x.slice(0, 6), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  };
  const [r1, g1, b1] = p(a);
  const [r2, g2, b2] = p(b);
  const m = (x: number, y: number) => Math.round(x + (y - x) * Math.max(0, Math.min(1, t)));
  return `#${[m(r1!, r2!), m(g1!, g2!), m(b1!, b2!)].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

/** Hub tints per repo type (indigo-500 / red-500 / blue-500). */
export const REPO_TINT: Record<RepoKind, string> = { model: "#6366F1", dataset: "#EF4444", space: "#3B82F6" };

/**
 * Solid tones for the 3D repo objects. One light, upper left, for every object:
 * top brightest, left side mid, right side darkest.
 */
export const ISO_TONES = {
  model: { top: mixHex("#FFFFFF", "#6366F1", 0.34), left: mixHex("#FFFFFF", "#6366F1", 0.78), right: mixHex("#6366F1", "#1E1B4B", 0.28), edge: mixHex("#FFFFFF", "#6366F1", 0.2), seam: mixHex("#6366F1", "#1E1B4B", 0.55) },
  dataset: { top: mixHex("#FFFFFF", "#EF4444", 0.34), side: mixHex("#FFFFFF", "#EF4444", 0.8), shade: mixHex("#EF4444", "#450A0A", 0.24), ring: mixHex("#EF4444", "#450A0A", 0.12), edge: mixHex("#FFFFFF", "#EF4444", 0.2), seam: mixHex("#EF4444", "#450A0A", 0.55) },
  space: { left: "#4B5263", right: "#262B37", face: "#0B0F19", edge: "#8B93A7" },
} as const;

/* ── Spaces tile geometry ─────────────────────────────────────────────── */

const SPACE: HubIcon = HUB_ICONS.spaceColor;
/** Outer contour of the black frame (first sub-path of the Hub's frame layer). */
const SPACE_OUTLINE = (() => {
  const frame = SPACE.layers.find((l) => l.fill === "#000000")!.d;
  return frame.slice(0, frame.indexOf("Z") + 1);
})();

/** SVG matrix laying a 32-unit icon flat on the isometric ground, centred on (x, y). s = px per icon unit. */
function isoMatrix(x: number, y: number, s: number): string {
  return `matrix(${s} ${s / 2} ${-s} ${s / 2} ${x} ${y - 16 * s})`;
}

const n2 = (v: number) => Math.round(v * 100) / 100;

/**
 * Half of the front rim of a rounded square lying on the isometric ground:
 * from its side extreme to the front corner, for a unit square of half
 * diagonal 1. `side` = -1 left, 1 right. The front corner is rounded by `r`
 * and the side one by `rSide` (fractions of the side), sampled finely enough
 * to look like curves.
 */
function rimPoints(side: -1 | 1, r = 0.1, rSide = r): Array<[number, number]> {
  // Square [0,1]² → iso: X = a - b, Y = (a + b - 1) / 2. Front corner = (1, 1).
  const iso = (a: number, b: number): [number, number] => [(a - b) * (side === 1 ? 1 : -1), (a + b - 1) / 2];
  const pts: Array<[number, number]> = [];
  for (let i = 0; i <= 5; i++) {
    const t = -Math.PI / 4 + (i / 5) * (Math.PI / 4);
    pts.push(iso(1 - rSide + rSide * Math.cos(t), rSide + rSide * Math.sin(t)));
  }
  for (let i = 0; i <= 5; i++) {
    const t = (i / 5) * (Math.PI / 4);
    pts.push(iso(1 - r + r * Math.cos(t), 1 - r + r * Math.sin(t)));
  }
  return pts;
}
// The Spaces mark has its big round lobe on the right corner.
const RIM = { left: rimPoints(-1), right: rimPoints(1, 0.1, 0.27) };

/** Side wall of a rounded tile: the rim, and the same rim h lower. */
function wall(pts: Array<[number, number]>, x: number, t: number, w: number, h: number): string {
  const p = pts.map(([a, b]) => [n2(x + a * w), n2(t + b * w)] as const);
  return `M${p.map(([a, b]) => `${a},${b}`).join("L")}L${p
    .slice()
    .reverse()
    .map(([a, b]) => `${a},${n2(b + h)}`)
    .join("L")}Z`;
}

/**
 * One repo as a 3D object, for isometric scenes (Creations towers).
 * (x, y) = centre of the object's bottom face; w = half width; h = height.
 * Three or four flat paths per object: crisp at any size and cheap to paint.
 */
export function IsoRepoUnit({
  kind,
  x,
  y,
  w,
  h,
  top = true,
  rim,
  className,
  i,
}: {
  kind: RepoKind;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Draw the full top face (only the highest unit of a stack shows it). */
  top?: boolean;
  /** Hairline around the Spaces tile so the black frame reads on dark grounds. */
  rim?: string;
  className?: string;
  i?: number;
}) {
  const t = y - h;
  if (kind === "model") {
    const c = ISO_TONES.model;
    const d = w * 0.5;
    const face = { strokeLinejoin: "round" as const, strokeWidth: n2(w * 0.05) };
    return (
      <g className={className} data-i={i}>
        <path d={`M${x - w},${t} L${x},${t + d} L${x},${y + d} L${x - w},${y} Z`} fill={c.left} stroke={c.left} {...face} />
        <path d={`M${x + w},${t} L${x},${t + d} L${x},${y + d} L${x + w},${y} Z`} fill={c.right} stroke={c.right} {...face} />
        {top && <path d={`M${x},${t - d} L${x + w},${t} L${x},${t + d} L${x - w},${t} Z`} fill={c.top} stroke={c.top} {...face} />}
        {/* front rim: lit on the top cube, a dark seam between stacked ones */}
        <path d={`M${x - w},${t} L${x},${t + d} L${x + w},${t}`} fill="none" stroke={top ? c.edge : c.seam} strokeOpacity={top ? 0.9 : 0.6} strokeWidth={n2(w * 0.04)} strokeLinejoin="round" strokeLinecap="round" />
      </g>
    );
  }
  if (kind === "dataset") {
    const c = ISO_TONES.dataset;
    // Same 2:1 projection as the cube: a circle on the ground is an ellipse half as tall as wide.
    const rx = n2(w * 0.86);
    const ry = n2(rx * 0.5);
    const sx = n2(rx * 0.34);
    const sy = n2(ry * Math.sqrt(1 - 0.34 ** 2));
    return (
      <g className={className} data-i={i}>
        <path d={`M${x - rx},${t} L${x - rx},${y} A${rx},${ry} 0 0 0 ${x + rx},${y} L${x + rx},${t} A${rx},${ry} 0 0 1 ${x - rx},${t} Z`} fill={c.side} />
        <path d={`M${x + sx},${t + sy} L${x + sx},${y + sy} A${rx},${ry} 0 0 0 ${x + rx},${y} L${x + rx},${t} A${rx},${ry} 0 0 1 ${x + sx},${t + sy} Z`} fill={c.shade} />
        <ellipse cx={x} cy={t} rx={rx} ry={ry} fill={top ? c.top : c.ring} />
        <path d={`M${x - rx},${t} A${rx},${ry} 0 0 0 ${x + rx},${t}`} fill="none" stroke={top ? c.edge : c.seam} strokeOpacity={top ? 0.9 : 0.6} strokeWidth={n2(w * 0.04)} strokeLinecap="round" />
      </g>
    );
  }
  // Spaces: the official full-colour tile, laid flat, with real side walls.
  const c = ISO_TONES.space;
  const s = w / 24; // the frame spans 24 icon units, corner to corner
  return (
    <g className={className} data-i={i}>
      <path d={wall(RIM.left, x, t, w, h)} fill={c.left} />
      <path d={wall(RIM.right, x, t, w, h)} fill={c.right} />
      {top && (
        <g transform={isoMatrix(x, t, s)}>
          {SPACE.layers.map((l, k) => (
            <path key={k} d={l.d} fill={l.fill === "#000000" ? c.face : l.fill} fillRule={l.evenodd ? "evenodd" : undefined} />
          ))}
          {rim && <path d={SPACE_OUTLINE} fill="none" stroke={rim} strokeWidth={0.4} />}
        </g>
      )}
      <path
        d={`M${[...RIM.left, ...RIM.right.slice().reverse()].map(([a, b]) => `${n2(x + a * w)},${n2(t + b * w)}`).join("L")}`}
        fill="none"
        stroke={c.edge}
        strokeOpacity={top ? 0.9 : 0.6}
        strokeWidth={n2(w * 0.03)}
        strokeLinejoin="round"
      />
    </g>
  );
}

/** A single 3D repo object in its own little SVG (u-sized). */
export function IsoRepo({ kind, size = 10, rim, className, style }: { kind: RepoKind; size?: number; rim?: string; className?: string; style?: CSSProperties }) {
  const h = kind === "space" ? 9 : kind === "dataset" ? 24 : 30;
  return (
    <svg viewBox="-36 -48 72 72" className={className} style={{ width: `calc(var(--u) * ${size})`, height: `calc(var(--u) * ${size})`, flexShrink: 0, overflow: "visible", ...style }} aria-hidden>
      <IsoRepoUnit kind={kind} x={0} y={kind === "space" ? 2 : 6} w={30} h={h} rim={rim} />
    </svg>
  );
}

/* ── Extruded upright glyphs ──────────────────────────────────────────── */

/**
 * Any official icon as a solid object: the face is the Hub's own path, and its
 * silhouette is extruded back and down like die-cut acrylic. Used for the
 * community/voice side (articles, posts, upvotes, collections, papers, orgs).
 */
export function Extruded({
  icon,
  size = 10,
  color,
  depth = 0.14,
  base = "#FFFFFF",
  className,
  style,
}: {
  icon: HubIconKey;
  /** Width in u. */
  size?: number;
  /** Overrides the Hub tint (keep the default unless the tint is unreadable). */
  color?: string;
  /** Extrusion depth as a fraction of the icon box. */
  depth?: number;
  /** What the layer opacities are mixed with (white on the Hub). */
  base?: string;
  className?: string;
  style?: CSSProperties;
}) {
  const ic: HubIcon = HUB_ICONS[icon];
  const tint = color ?? ic.tint;
  const vb = ic.vb;
  const dz = vb * depth;
  const steps = 10;
  const side = mixHex(tint, "#0B0F19", 0.42);
  const back = mixHex(tint, "#0B0F19", 0.62);
  const pad = vb * 0.04;
  return (
    <svg
      viewBox={`${-pad} ${-pad} ${vb + dz * 0.7 + pad * 2} ${vb + dz + pad * 2}`}
      className={className}
      style={{ width: `calc(var(--u) * ${size})`, height: "auto", flexShrink: 0, overflow: "visible", ...style }}
      aria-hidden
    >
      {Array.from({ length: steps }, (_, k) => {
        const f = (steps - k) / steps;
        return (
          <g key={k} transform={`translate(${dz * 0.7 * f} ${dz * f})`}>
            {ic.layers.map((l, j) => (
              <path key={j} d={l.d} fill={k === 0 ? back : side} fillRule={l.evenodd ? "evenodd" : undefined} />
            ))}
          </g>
        );
      })}
      {ic.layers.map((l, j) => (
        <path
          key={j}
          d={l.d}
          fill={l.fill ? (l.fill === "#000000" ? "#0B0F19" : l.fill) : mixHex(base, tint, Math.min(1, 0.2 + l.o))}
          fillRule={l.evenodd ? "evenodd" : undefined}
        />
      ))}
    </svg>
  );
}
