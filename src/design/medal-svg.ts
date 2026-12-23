/**
 * The persona medal: one drawing, used as is by the persona slide and by the
 * share card (browser preview and server PNG), so the medal people see is the
 * medal they download.
 *
 * A solid coin in flat, matte colour, drawn straight from the front: one deep
 * rim colour per colour world and a soft opaque field of the same hue with
 * the Hub's icons, so the Huggy and its props stand out. The rim carries the
 * persona's name and the edition in letters of one size, the same on every
 * medal. Between them runs the person's year, a stroke per month (`yearRing`).
 * No thickness is ever drawn: on the slide it is real geometry (components/
 * story/slides/Persona.tsx), built from the same layers.
 * The back (only on the slide, where the medal turns) says how to read it and
 * carries the owner's side of the medal.
 */
import BADGE_FIT from "@/domain/huggy-badge-fit.json";
import type { PaletteKey, SubjectType } from "@/domain/types";
import METRICS from "./font-metrics.json";
import { hubIconSvg } from "./hub-icons";
import { HUG } from "./tokens";

const FIELD = 74.6;

interface Coin {
  rim: string;
  /** Lit edge of the rim. */
  lip: string;
  /** Shaded parts: the step down to the field, the grooves of the edge, the ink. */
  side: string;
  field: string;
}

/** Picked by hand: deep rims that sit on the dark slides, and a soft field of the same hue. */
const COIN: Record<PaletteKey, Coin> = {
  lemon: { rim: "#7A5200", lip: "#B09048", side: "#432D00", field: "#F1DC9F" },
  ultramarine: { rim: "#22338F", lip: "#6977BF", side: "#131C4F", field: "#BFCBFA" },
  bubblegum: { rim: "#8C2459", lip: "#BA6A92", side: "#4D1431", field: "#F3BFD8" },
  mint: { rim: "#0B5B44", lip: "#589882", side: "#063225", field: "#B5E3CD" },
  tangerine: { rim: "#96380F", lip: "#C17A54", side: "#521F08", field: "#F6CBA9" },
  lilac: { rim: "#4A3199", lip: "#8773C5", side: "#291B54", field: "#D2C4FA" },
  ink: { rim: "#242A3A", lip: "#757B89", side: "#141720", field: "#D9DEEA" },
};
const LETTERS = "#FFFFFF";

const f = (n: number) => String(Math.round(n * 100) / 100);
const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
/** Lower rim of the back: a fact from the public profile, never made up. */
export function memberSince(subjectType: SubjectType, createdAt?: string): string {
  if (subjectType === "organization") return "Hub organization";
  const year = /^20\d\d/.exec(createdAt ?? "")?.[0];
  return year ? `On the Hub since ${year}` : "Hub member";
}

/** Lower rim of the front, the same for everyone. */
export const MEDAL_LEGEND = "Wrapped 2026";

/** One letter size for every word on every medal. */
const LETTER = { size: 11.6, track: 1.8, middle: 85.4 } as const;
const CAP = 0.33;

type Side = "top" | "bottom";
const radius = (side: Side, size: number) => LETTER.middle + (side === "top" ? -1 : 1) * size * CAP;

/** Width of the words at size 1, without tracking. */
const advance = (words: string) => {
  const adv = METRICS.black as readonly number[];
  return [...words].reduce((n, ch) => n + (adv[ch.charCodeAt(0) - 32] ?? METRICS.black_avg), 0);
};

/** The one size, except for handles too long for the rim (up to 39 characters). */
const sizeOf = (words: string) => Math.min(LETTER.size, (250 - words.length * LETTER.track) / advance(words));

/** Half the angle the words take on the rim, in degrees. */
function halfAngle(words: string, side: Side): number {
  const size = sizeOf(words);
  return (((advance(words) * size + words.length * LETTER.track) / radius(side, size)) * 90) / Math.PI;
}

/** Curved words in the middle of the rim. */
function lettering(uid: string, words: string, side: Side, color: string): string {
  const size = sizeOf(words);
  const r = f(radius(side, size));
  const id = `${uid}-arc-${side}`;
  return `<path id="${id}" d="M-${r} 0A${r} ${r} 0 0 ${side === "top" ? 1 : 0} ${r} 0" fill="none"/><text font-family="Source Sans 3" font-weight="900" font-size="${f(size)}" letter-spacing="${LETTER.track}" fill="${color}" text-anchor="middle"><textPath href="#${id}" startOffset="50%">${xml(words)}</textPath></text>`;
}

export type MonthState = "quiet" | "active" | "busiest";

/** January first. Only the busiest month (the first one, on a tie) stands out. */
export function monthStates(months: readonly number[]): MonthState[] {
  const all = Array.from({ length: 12 }, (_, i) => months[i] ?? 0);
  const max = Math.max(...all);
  const peak = all.indexOf(max);
  return all.map((n, i) => (n <= 0 ? "quiet" : i === peak ? "busiest" : "active"));
}

/**
 * The year around the rim, clockwise from the top: January to June on the right,
 * July to December on the left. One stroke per month, all the same size: white
 * when something happened, faint when nothing public did, the busiest in yellow.
 */
function yearRing(months: readonly number[], top: string, bottom: string): string {
  const R = 86.2;
  const width = 4.6;
  const from = halfAngle(top, "top") + 5;
  const step = (180 - halfAngle(bottom, "bottom") - 5 - from) / 6;
  // Round ends stick out half the width.
  const half = Math.max(0.05, step / 2 - ((width / 2 + 1.5) / R) * (180 / Math.PI));
  const at = (deg: number) => `${f(R * Math.sin((deg * Math.PI) / 180))} ${f(-R * Math.cos((deg * Math.PI) / 180))}`;
  return monthStates(months)
    .map((state, m) => {
      const mid = m < 6 ? from + (m + 0.5) * step : 360 - from - (11.5 - m) * step;
      return `<path d="M${at(mid - half)}A${R} ${R} 0 0 1 ${at(mid + half)}" fill="none" stroke="${state === "busiest" ? HUG : LETTERS}" stroke-opacity="${state === "quiet" ? 0.35 : 1}" stroke-width="${width}" stroke-linecap="round"/>`;
    })
    .join("");
}

/** The Hub's icons in even, staggered rows, whole ones only. */
function icons(color: string): string {
  const keys = ["model", "like", "dataset", "space"] as const;
  const size = 10;
  let out = "";
  for (let row = -3; row <= 3; row++) {
    for (let col = -4; col <= 4; col++) {
      const x = (col + (row % 2 ? 0.5 : 0)) * 23;
      const y = row * 20;
      if (Math.hypot(x, y) < FIELD - 8) out += hubIconSvg(keys[(col + row * 2 + 40) % 4]!, x - size / 2, y - size / 2, size, color);
    }
  }
  return out;
}

export interface MedalOptions {
  /** Prefix for the ids inside the SVG (unique per page). */
  uid: string;
  personaId: string;
  /** Official persona name, along the upper rim. */
  name: string;
  palette: PaletteKey;
  huggyHref: string;
  /** Public activity per month, January first. */
  months: readonly number[];
  /** Wraps the drawing so it can be animated. */
  huggyClass?: string;
}

/** How the drawing sits in the medal, as shares of its diameter (scripts/huggy-badge-fit.py). */
export function badgeFit(id: string): { w: number; x: number; y: number } {
  return (BADGE_FIT as Record<string, { w: number; x: number; y: number }>)[id] ?? { w: 0.5, x: 0, y: 0 };
}

/** Persona id from its drawing's public path ("" when the drawing is not installed). */
export const huggyIdFromFile = (file: string) => /\/([a-z0-9-]+)\.webp$/.exec(file)?.[1] ?? "";

/** Drawing space: radius 100 and a hair of air. */
export const MEDAL_VIEWBOX = "-101 -101 202 202";

/** The fit keeps a drawing inside 0.73 of the radius; a little air to the rim. */
const HUGGY_SCALE = 0.975;

/** The three layers of a face, bottom to top. The slide sets them at different depths. */
export interface MedalLayers {
  field: string;
  /** Rim with its words and the year; hollow, so the field shows through. */
  rim: string;
  huggy: string;
}

/** The field runs on under the rim, so no gap opens when the coin leans. */
function fieldLayer(palette: PaletteKey, plain: boolean): string {
  const c = COIN[palette];
  return `<circle r="${FIELD + 8}" fill="${c.side}"/><circle r="${FIELD - 1.4}" fill="${c.field}"/>${plain ? "" : `<g opacity="0.13">${icons(c.side)}</g>`}`;
}

function rimLayer(uid: string, palette: PaletteKey, top: string, bottom: string, months: readonly number[]): string {
  const c = COIN[palette];
  const ring = (from: number, to: number, color: string) => `<circle r="${f((from + to) / 2)}" fill="none" stroke="${color}" stroke-width="${f(to - from)}"/>`;
  return `${ring(FIELD, 99, c.rim)}${ring(96.6, 99, c.lip)}${ring(FIELD, FIELD + 1.4, c.lip)}
${yearRing(months, top, bottom)}
${lettering(uid, top, "top", LETTERS)}${lettering(uid, bottom, "bottom", LETTERS)}`;
}
const place = (inner: string) => `<g transform="scale(0.99)">\n${inner}\n</g>`;

export function medalLayers(o: MedalOptions): MedalLayers {
  const fit = badgeFit(o.personaId);
  const w = fit.w * 200 * HUGGY_SCALE;
  const x = fit.x * 200 * HUGGY_SCALE - w / 2;
  const y = fit.y * 200 * HUGGY_SCALE - w / 2;
  return {
    field: place(fieldLayer(o.palette, false)),
    rim: place(rimLayer(o.uid, o.palette, o.name.toUpperCase(), MEDAL_LEGEND.toUpperCase(), o.months)),
    huggy: place(`<image${o.huggyClass ? ` class="${o.huggyClass}"` : ""} href="${xml(o.huggyHref)}" x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(w)}"/>`),
  };
}

/** The medal from the front as SVG markup, centred on 0,0 with radius 100. */
export function medalMarkup(o: MedalOptions): string {
  const l = medalLayers(o);
  return `<g>${l.field}${l.rim}${l.huggy}</g>`;
}

/** The back of the medal, with an empty field for the slide's own text. Handles keep their case. */
export function medalBackLayers(o: { uid: string; palette: PaletteKey; handle: string; since: string; months: readonly number[] }): Omit<MedalLayers, "huggy"> {
  return { field: place(fieldLayer(o.palette, true)), rim: place(rimLayer(o.uid, o.palette, `@${o.handle}`, o.since.toUpperCase(), o.months)) };
}

/** Colours for the coin's real edge. */
export const medalEdge = (palette: PaletteKey) => COIN[palette];

/** Ink for text set on the field. */
export const medalInk = (palette: PaletteKey) => COIN[palette].side;

/** Stand-alone medal, scaled to its box. */
export function composeMedalSvg(o: MedalOptions): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${MEDAL_VIEWBOX}">${medalMarkup(o)}</svg>`;
}
