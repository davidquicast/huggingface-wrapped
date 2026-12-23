/**
 * Share-card composer. Pure function → SVG string.
 * The exact same output is shown live in the browser (final slide, format
 * switcher) and rasterised on the server with resvg for the PNG export, so
 * what people preview is what they download.
 *
 * Every format carries the same information (identity, persona + Huggy,
 * superpowers, three numbers, hit of the year, 2027 prediction), laid out
 * specifically for its shape. Text is measured with the real font metrics
 * and fitted, never clipped or ellipsised.
 */
import type { ShareCardModel } from "@/domain/share-card-model";
import type { ShareCardFormat } from "@/domain/types";
import METRICS from "./font-metrics.json";
import type { GlyphKey } from "./glyphs";
import { hubIconSvg } from "./hub-icons";
import { huggyIdFromFile, medalMarkup } from "./medal-svg";
import { PALETTES, PRO, type Palette } from "./tokens";

export const CARD_SIZE: Record<ShareCardFormat, { w: number; h: number }> = {
  story: { w: 1080, h: 1920 },
  portrait: { w: 1080, h: 1350 },
  square: { w: 1080, h: 1080 },
};

export interface CardAssets {
  huggyHref: string;
  logoHref: string;
  avatarHref?: string | null;
}

type Face = "black" | "bold" | "semibold" | "regular" | "serif" | "mono";
const M = METRICS as unknown as Record<string, number[] | number>;

export function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Width of a string in px, from the bundled fonts' real advance widths. */
export function measure(t: string, size: number, face: Face): number {
  const table = M[face] as number[];
  const avg = M[`${face}_avg`] as number;
  let w = 0;
  for (const ch of t) {
    const c = ch.codePointAt(0)!;
    w += c >= 32 && c < 127 ? table[c - 32]! : avg * 1.1;
  }
  const tracking = face === "black" ? -0.03 : 0;
  return w * size * (1 + tracking);
}

/** Greedy wrap; breaks over-long tokens (repo names) on - _ . / if needed. */
export function wrap(t: string, maxW: number, size: number, face: Face, maxLines: number): string[] | null {
  const tokens = t.split(/\s+/).filter(Boolean).flatMap((w) => {
    const parts = measure(w, size, face) <= maxW ? [w] : w.split(/(?<=[-_./])/);
    return parts.map((part, i) => ({ part, glued: i > 0 }));
  });
  const lines: string[] = [];
  let cur = "";
  for (const { part, glued } of tokens) {
    const next = cur ? `${cur}${glued ? "" : " "}${part}` : part;
    if (measure(next, size, face) <= maxW) cur = next;
    else {
      if (cur) lines.push(cur);
      cur = part;
      if (measure(part, size, face) > maxW) return null;
    }
  }
  if (cur) lines.push(cur);
  return lines.length <= maxLines ? lines : null;
}

/** Breaks a token anywhere so it can never be wider than maxW (39-character handles, repo names without dashes). */
function hardBreak(t: string, maxW: number, size: number, face: Face): string[] {
  const out: string[] = [];
  let cur = "";
  for (const ch of t) {
    if (cur && measure(cur + ch, size, face) > maxW) {
      out.push(cur.trim());
      cur = "";
    }
    cur += ch;
  }
  return cur.trim() ? [...out, cur.trim()] : out;
}

/** Largest size in [min,max] where the text fits in maxLines. */
function fit(t: string, maxW: number, max: number, min: number, face: Face, maxLines: number) {
  for (let size = max; size >= min; size -= 1) {
    const lines = wrap(t, maxW, size, face, maxLines);
    if (lines) return { size, lines };
  }
  // Last resort: keep every character and take the lines it needs at the minimum size.
  return { size: min, lines: wrap(t, maxW, min, face, 99) ?? hardBreak(t, maxW, min, face) };
}

/**
 * The PNG is drawn with the bundled fonts only (Latin, Greek, Cyrillic). Emoji
 * are dropped, and a name written in another script gives way to `fallback`, so
 * the card never shows empty boxes and the preview matches the download.
 */
export function printable(t: string, fallback = ""): string {
  const clean = t
    .replace(/[\p{Extended_Pictographic}\p{Regional_Indicator}\p{Emoji_Modifier}\u200D\uFE0F\u20E3]/gu, (c) => (/[\d#*©®™]/.test(c) ? c : ""))
    .replace(/\s+/g, " ")
    .trim();
  if (!clean) return fallback;
  return /[^\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{Script=Common}\p{Script=Inherited}]/u.test(clean) ? fallback || clean : clean;
}

const ATTR: Record<Face, string> = {
  black: `font-family="Source Sans 3" font-weight="900" letter-spacing="-0.03em"`,
  bold: `font-family="Source Sans 3" font-weight="700"`,
  semibold: `font-family="Source Sans 3" font-weight="600"`,
  regular: `font-family="Source Sans 3" font-weight="400"`,
  serif: `font-family="Instrument Serif" font-style="italic" font-weight="400"`,
  mono: `font-family="IBM Plex Mono" font-weight="400" letter-spacing="0.12em"`,
};

function text(x: number, y: number, content: string, size: number, face: Face, fill: string, extra = ""): string {
  return `<text x="${r(x)}" y="${r(y)}" font-size="${r(size)}" ${ATTR[face]} fill="${fill}" ${extra}>${esc(content)}</text>`;
}
const r = (n: number) => Math.round(n * 10) / 10;

/** Multi-line text block; returns svg and the y of the last baseline. */
function lines(x: number, y: number, ls: string[], size: number, face: Face, fill: string, leading: number, cls = ""): { svg: string; last: number } {
  const svg = ls.map((l, i) => text(x, y + i * size * leading, l, size, face, fill, cls ? `class="${cls}"` : "")).join("");
  return { svg, last: y + (ls.length - 1) * size * leading };
}

// ── Pieces ───────────────────────────────────────────────────────────────

/** Smallest size for anything meant to be read: 2.8% of the card's width (footer: 2.4%). */
const READ = 31;

/** A block is placed by its top edge and says where it ends. */
interface Block {
  svg: string;
  bottom: number;
}

function defs(uid: string, withGrain: boolean): string {
  return `<defs>
  <linearGradient id="${uid}-pro" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="${PRO.ring[0]}"/><stop offset="0.5" stop-color="${PRO.ring[1]}"/><stop offset="1" stop-color="${PRO.ring[2]}"/>
  </linearGradient>
  <linearGradient id="${uid}-badge" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0" stop-color="${PRO.badge[0]}"/><stop offset="0.5" stop-color="${PRO.badge[1]}"/><stop offset="1" stop-color="${PRO.badge[2]}"/>
  </linearGradient>
  ${
    withGrain
      ? `<filter id="${uid}-grain" x="0" y="0" width="100%" height="100%">
    <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed="7" result="n"/>
    <feColorMatrix in="n" type="matrix" values="0 0 0 0 0.5  0 0 0 0 0.5  0 0 0 0 0.5  0 0 0 0.5 0"/>
  </filter>`
      : ""
  }
</defs>`;
}

function backdrop(p: Palette, uid: string, w: number, h: number): string {
  // Wrapping-paper pattern of Hub glyphs, tone on tone. No glows.
  // Official Hub icons, filled tone on tone, each layer at the Hub's own opacity.
  const cell = 92;
  const place = (key: GlyphKey, x: number, y: number, rot: number) =>
    `<g transform="rotate(${rot} ${x + 12} ${y + 12})">${hubIconSvg(key, x, y, 24, p.fg)}</g>`;
  const tile = [
    place("model", 10, 10, -8),
    place("like", 56, 22, 10),
    place("dataset", 22, 56, 6),
    place("space", 64, 64, -6),
  ].join("");
  return `<pattern id="${uid}-wrap" width="${cell}" height="${cell}" patternUnits="userSpaceOnUse">${tile}</pattern>
<rect width="${w}" height="${h}" fill="${p.bg}"/>
<rect width="${w}" height="${h}" fill="url(#${uid}-wrap)" opacity="${p.dark ? 0.07 : 0.08}"/>`;
}

function header(p: Palette, m: ShareCardModel, a: CardAssets, y: number, w: number): string {
  const logo = 62;
  const fs = 37;
  const x2 = 72 + logo + 16;
  const hf = "Hugging Face";
  const pill = m.yearLabel.charAt(0).toUpperCase() + m.yearLabel.slice(1);
  const pillW = measure(pill, READ, "bold") + 44;
  return `<g class="c-header">
  <image href="${esc(a.logoHref)}" x="72" y="${r(y - logo * 0.72)}" width="${logo}" height="${logo}"/>
  ${text(x2, y, hf, fs, "bold", p.fg)}
  ${text(x2 + measure(hf, fs, "bold") + 14, y + 1, "Wrapped", fs * 1.22, "serif", p.accentText)}
  ${text(x2, y + 31, "Unofficial, not made by Hugging Face", 22, "semibold", p.fg, 'opacity="0.7"')}
  <rect x="${r(w - 72 - pillW)}" y="${r(y - 38)}" width="${r(pillW)}" height="54" rx="27" fill="${p.accent}"/>
  ${text(w - 72 - pillW / 2, y, pill, READ, "bold", p.onAccent, 'text-anchor="middle"')}
</g>`;
}

/** The same badge as the persona slide (src/design/medal-svg.ts). */
function medal(m: ShareCardModel, a: CardAssets, uid: string, cx: number, cy: number, rad: number): string {
  const art = medalMarkup({
    uid: `${uid}-badge`,
    personaId: huggyIdFromFile(m.personaHuggyFile),
    name: m.personaTitle,
    palette: m.palette,
    months: m.months,
    huggyHref: a.huggyHref,
    huggyClass: "c-huggy",
  });
  return `<g transform="translate(${r(cx)} ${r(cy)}) scale(${r(rad) / 100})"><g class="c-medal" aria-hidden="true">${art}</g></g>`;
}

/**
 * Only images we produced (data: URIs from the server renderer) or Hub-hosted
 * avatars may be referenced from the card; anything else falls back to the initial.
 */
export function safeImageHref(href: string | null | undefined): string | null {
  if (!href) return null;
  if (/^data:image\/(png|jpeg|webp|gif|svg\+xml);base64,[A-Za-z0-9+/=]+$/.test(href)) return href;
  if (href.startsWith("/") && !href.startsWith("//")) return href;
  try {
    const u = new URL(href);
    return u.protocol === "https:" && (u.hostname === "huggingface.co" || u.hostname.endsWith(".huggingface.co")) ? u.toString() : null;
  } catch {
    return null;
  }
}

function avatar(p: Palette, m: ShareCardModel, a: CardAssets, uid: string, cx: number, cy: number, rad: number): string {
  const ring = m.isPro
    ? `<circle cx="${cx}" cy="${cy}" r="${r(rad + rad * 0.12)}" fill="none" stroke="url(#${uid}-pro)" stroke-width="${r(rad * 0.14)}"/>`
    : `<circle cx="${cx}" cy="${cy}" r="${r(rad + rad * 0.08)}" fill="none" stroke="${p.fg}" stroke-opacity="0.35" stroke-width="3"/>`;
  const initial = esc((m.displayName || m.handle).charAt(0).toUpperCase());
  const href = safeImageHref(a.avatarHref);
  const face = href
    ? `<image href="${esc(href)}" x="${cx - rad}" y="${cy - rad}" width="${rad * 2}" height="${rad * 2}" clip-path="url(#${uid}-avc)" preserveAspectRatio="xMidYMid slice"/>`
    : `<circle cx="${cx}" cy="${cy}" r="${rad}" fill="${p.accent}"/><text x="${cx}" y="${r(cy + rad * 0.36)}" font-size="${rad}" ${ATTR.black} fill="${p.onAccent}" text-anchor="middle">${initial}</text>`;
  return `<g class="c-avatar">
  <clipPath id="${uid}-avc"><circle cx="${cx}" cy="${cy}" r="${rad}"/></clipPath>
  <circle cx="${cx}" cy="${cy}" r="${rad}" fill="#ffffff"/>
  ${face}
  ${ring}
</g>`;
}

function proSticker(uid: string, x: number, y: number, h: number): string {
  const w = h * 1.9;
  return `<g class="c-pro" transform="translate(${r(x)} ${r(y)}) skewX(-12)">
  <rect x="0" y="0" width="${r(w)}" height="${r(h)}" rx="${r(h * 0.18)}" fill="url(#${uid}-badge)" stroke="${PRO.badgeBorder}" stroke-width="1.5"/>
  <text x="${r(w / 2)}" y="${r(h * 0.74)}" font-size="${r(h * 0.62)}" font-family="Source Sans 3" font-weight="900" fill="#000000" text-anchor="middle">PRO</text>
</g>`;
}

/** Avatar + name + handle (+PRO), left aligned. Long names take a second line, never an ellipsis. */
function identity(p: Palette, m: ShareCardModel, a: CardAssets, uid: string, x: number, y: number, maxW: number, s: number): Block {
  const rad = 50 * s;
  const tx = x + rad * 2.16 + 24 * s;
  const tw = maxW - (tx - x);
  const name = fit(printable(m.displayName, m.handle), tw, 46 * s, 34, "bold", 1);
  const nameLines = name.lines;
  const tag = `@${m.handle}`;
  const handle = fit(tag, tw - (m.isPro ? 78 : 0), READ + 1, READ, "regular", 1);
  const nh = name.size * 1.08;
  const hh = handle.size * 1.16;
  const textH = nameLines.length * nh + handle.lines.length * hh;
  const h = Math.max(rad * 2.2, textH);
  const top = y + (h - textH) / 2;
  const nameSvg = lines(tx, top + name.size * 0.86, nameLines, name.size, "bold", p.fg, 1.08);
  const hBase = top + nameLines.length * nh + handle.size * 0.86;
  const last = handle.lines.length - 1;
  const svg = `<g class="c-identity">
  ${avatar(p, m, a, uid, x + rad * 1.1, y + h / 2, rad)}
  ${nameSvg.svg}
  ${lines(tx, hBase, handle.lines, handle.size, "regular", p.fgSoft, 1.16).svg}
  ${m.isPro ? proSticker(uid, tx + measure(handle.lines[last]!, handle.size, "regular") + 18, hBase + last * hh - 26, 33) : ""}
</g>`;
  return { svg, bottom: y + h };
}

/** Whether name and handle each take one line at that width. */
function identityIsCompact(m: ShareCardModel, maxW: number, s: number): boolean {
  const tw = maxW - 132 * s;
  return measure(printable(m.displayName, m.handle), 34, "bold") <= tw && measure(`@${m.handle}`, READ, "regular") <= tw - (m.isPro ? 78 : 0);
}

/** "My 2026 persona", the official name, and the AI's nickname when there is one. */
function persona(p: Palette, m: ShareCardModel, x: number, y: number, maxW: number, max: number, min: number, maxLines: number): Block {
  const label = m.subjectType === "organization" ? "Our 2026 persona" : "My 2026 persona";
  // Words stay whole: "Fine-Tuner" gets a smaller size, not a line break.
  const widest = Math.max(...m.personaTitle.split(/\s+/).map((t) => measure(t, max, "black")));
  const top = Math.max(min, Math.floor(max * Math.min(1, maxW / widest)));
  const f = fit(m.personaTitle, maxW, top, min, "black", maxLines);
  const body = lines(x, y + READ + 8 + f.size * 0.84, f.lines, f.size, "black", p.fg, 0.92, "c-title-line");
  let bottom = body.last + f.size * 0.2;
  let vibe = "";
  const nick = m.personaVibe ? printable(m.personaVibe) : "";
  if (nick) {
    const v = fit(nick, maxW, 46, 34, "serif", 2);
    const vb = lines(x, bottom + v.size * 0.86, v.lines, v.size, "serif", p.fgSoft, 1.05, "c-vibe");
    vibe = vb.svg;
    bottom = vb.last + v.size * 0.24;
  }
  return { svg: `<g class="c-persona">${text(x, y + READ * 0.76, label, READ, "bold", p.accentText)}${body.svg}${vibe}</g>`, bottom };
}

/** Superpower stickers, flowing left to right and wrapping. */
function powers(p: Palette, m: ShareCardModel, x: number, y: number, maxW: number): Block {
  const list = m.superpowers.map((t) => printable(t)).filter(Boolean).slice(0, 3);
  if (!list.length) return { svg: "", bottom: y };
  const h = READ * 1.8;
  const pad = READ * 1.5;
  let cx = x;
  let cy = y;
  const out = list.map((label) => {
    const w = Math.min(maxW, measure(label, READ, "bold") + pad);
    if (cx > x && cx + w > x + maxW) {
      cx = x;
      cy += h + 14;
    }
    const svg = `<g class="c-sticker">
  <rect x="${r(cx)}" y="${r(cy)}" width="${r(w)}" height="${r(h)}" rx="${r(h / 2)}" fill="${p.surface}"/>
  ${text(cx + w / 2, cy + h * 0.68, label, READ, "bold", p.fg, 'text-anchor="middle"')}
</g>`;
    cx += w + 14;
    return svg;
  });
  return { svg: out.join(""), bottom: cy + h };
}

/** Size of the "+132" next to a number, and the gap before it. */
const EXTRA = 0.52;
const EXTRA_GAP = 0.14;

/** Up to three numbers separated by hairlines. */
function stats(p: Palette, m: ShareCardModel, x: number, y: number, w: number, valueMax: number): Block {
  if (!m.stats.length) return { svg: "", bottom: y };
  const col = w / m.stats.length;
  const pad = 26;
  const room = col - pad - 10;
  // The extra shrinks its own number only as much as needed; all three share one size.
  const vs = Math.min(
    ...m.stats.map((st) => {
      const share = st.extra ? measure(st.value, 1, "black") / (measure(st.value, 1, "black") + EXTRA_GAP + EXTRA * measure(st.extra, 1, "black")) : 1;
      return fit(st.value, room * share, valueMax, 40, "black", 1).size;
    }),
  );
  const labels = m.stats.map((st) => fit(st.label, room, READ + 2, READ - 1, "semibold", 1));
  const ls = Math.min(...labels.map((l) => l.size));
  const top = y + 24;
  const vBase = top + vs * 0.7;
  const lBase = vBase + ls * 1.25;
  const bottom = lBase + (Math.max(...labels.map((l) => l.lines.length)) - 1) * ls * 1.1 + ls * 0.3;
  const cells = m.stats
    .map((st, i) => {
      const cx = x + i * col + (i === 0 ? 0 : pad);
      const sep = i > 0 ? `<rect x="${r(x + i * col)}" y="${r(top)}" width="2" height="${r(bottom - top)}" fill="${p.fg}" fill-opacity="0.22"/>` : "";
      const extra = st.extra ? text(cx + measure(st.value, vs, "black") + vs * EXTRA_GAP, vBase, st.extra, vs * EXTRA, "black", i === 0 ? p.accent : p.fg) : "";
      return `<g class="c-stat">${sep}${text(cx, vBase, st.value, vs, "black", i === 0 ? p.accent : p.fg)}${extra}${lines(cx, lBase, labels[i]!.lines, ls, "semibold", p.fgSoft, 1.1).svg}</g>`;
    })
    .join("");
  return { svg: `<g class="c-stats"><rect x="${x}" y="${r(y)}" width="${w}" height="2" fill="${p.fg}" fill-opacity="0.22"/>${cells}</g>`, bottom };
}

/** Official Hub icon for the hit's repo type (Spaces use the Hub's full-colour mark). */
function hubIcon(kindLabel: string, x: number, y: number, size: number, dark: boolean): string {
  if (kindLabel === "Space") return hubIconSvg("spaceColor", x, y, size);
  if (kindLabel === "Model") return hubIconSvg("model", x, y, size, dark ? "#A5B4FC" : "#4F46E5");
  if (kindLabel === "Dataset") return hubIconSvg("dataset", x, y, size, dark ? "#FCA5A5" : "#DC2626");
  return "";
}

/** Hit of the year block. */
function hit(p: Palette, m: ShareCardModel, x: number, y: number, w: number, max: number, maxLines: number): Block {
  if (!m.hit) return { svg: "", bottom: y };
  const f = fit(m.hit.name, w, max, 34, "bold", maxLines);
  const body = lines(x, y + READ + 12 + f.size * 0.84, f.lines, f.size, "bold", p.fg, 1.04);
  const label = m.hit.fresh === false ? `${m.hit.kindLabel} kept alive` : `${m.hit.kindLabel} of the year`;
  return {
    svg: `<g class="c-hit">${hubIcon(m.hit.kindLabel, x, y - 4, 36, p.dark)}${text(x + 46, y + READ * 0.76, label, READ, "bold", p.accentText)}${body.svg}</g>`,
    bottom: body.last + f.size * 0.26,
  };
}

/** 2027 prediction in the editorial serif. */
function prediction(p: Palette, m: ShareCardModel, x: number, y: number, w: number, max: number, maxLines: number): Block {
  const line = printable(m.prediction);
  if (!line) return { svg: "", bottom: y };
  const f = fit(line, w, max, 34, "serif", maxLines);
  const body = lines(x, y + READ + 12 + f.size * 0.82, f.lines, f.size, "serif", p.fg, 1.06);
  return {
    svg: `<g class="c-pred">${text(x, y + READ * 0.76, "Huggy predicts for 2027", READ, "bold", p.accentText)}${body.svg}</g>`,
    bottom: body.last + f.size * 0.26,
  };
}

/** Where people get their own Wrapped (the public Space in the hf-wrapped org). */
export const WRAPPED_SHORT_URL = "hf.co/spaces/hf-wrapped/2026";

function footer(p: Palette, y: number, w: number): string {
  return `<g class="c-footer">
  <rect x="72" y="${r(y - 48)}" width="${w - 144}" height="2" fill="${p.fg}" fill-opacity="0.18"/>
  <text x="72" y="${r(y)}" font-size="27" ${ATTR.bold} fill="${p.fg}">Get yours<tspan dx="0.35em" ${ATTR.semibold} fill="${p.fgSoft}">→ ${esc(WRAPPED_SHORT_URL)}</tspan></text>
  ${text(w - 72, y, "#HFWrapped2026", 27, "bold", p.fg, 'text-anchor="end"')}
</g>`;
}

const grain = (uid: string, w: number, h: number) =>
  `<rect width="${w}" height="${h}" filter="url(#${uid}-grain)" opacity="0.06"/>`;

export function composeShareCardSvg(
  m: ShareCardModel,
  format: ShareCardFormat,
  assets: CardAssets,
  opts: { uid?: string; grain?: boolean } = {},
): string {
  const { w, h } = CARD_SIZE[format];
  const uid = opts.uid ?? "hfw";
  const p = PALETTES[m.palette];
  const x = 72;
  const inner = w - 144;
  const withGrain = opts.grain !== false;

  /**
   * Every section is measured, then the card is composed: the biggest medal and
   * type that fit are kept, and the space left over is shared between the
   * sections. Little data never leaves an empty band, a lot never collides.
   */
  type Section = (y: number) => Block;
  const compose = (sections: Section[], top: number, end: number, gap: number, maxGap: number): { svg: string; fits: boolean } => {
    const live = sections.map((fn) => ({ fn, h: fn(0).bottom })).filter((q) => q.h > 0);
    const used = live.reduce((n, q) => n + q.h, 0);
    const free = end - top - used;
    const slots = Math.max(1, live.length - 1);
    const g = Math.max(Math.min(gap, free / slots), Math.min(maxGap, free / slots));
    // What the gaps cannot take without falling apart goes above and below.
    let y = top + Math.max(0, (free - g * slots) / 2);
    const svg = live
      .map((q) => {
        const b = q.fn(y);
        y = b.bottom + g;
        return b.svg;
      })
      .join("\n");
    return { svg, fits: free >= gap * slots };
  };

  let body = "";
  let headY: number;
  let footY: number;
  if (format === "story") {
    headY = 122;
    footY = 1862;
    for (const k of [1, 0.95, 0.9, 0.85, 0.8, 0.75, 0.7, 0.65, 0.6]) {
      const rad = 296 * k;
      const c = compose(
        [
          (y) => ({ svg: medal(m, assets, uid, 540, y + rad, rad), bottom: y + rad * 2.05 }),
          (y) => identity(p, m, assets, uid, x, y, inner, 1.15),
          (y) => persona(p, m, x, y, inner, Math.round(150 * k), 72, 2),
          (y) => powers(p, m, x, y, inner),
          (y) => stats(p, m, x, y, inner, Math.round(118 * k)),
          (y) => hit(p, m, x, y, inner, 58, 2),
          (y) => prediction(p, m, x, y, inner, 56, 2),
        ],
        196,
        footY - 78,
        30,
        64,
      );
      body = c.svg;
      if (c.fits) break;
    }
  } else {
    const tall = format === "portrait";
    headY = tall ? 112 : 96;
    footY = tall ? 1296 : 1034;
    const steps = [1, 0.95, 0.9, 0.85, 0.8, 0.75, 0.7, 0.65];
    // If even the smallest medal leaves no room, the stickers give way (the numbers and names never do).
    for (const [k, stickers] of [...steps.map((v) => [v, true] as const), ...steps.map((v) => [v, false] as const)]) {
      const rad = (tall ? 228 : 190) * k;
      const colW = inner - rad * 2.06 - 36;
      const half = (inner - 48) / 2;
      const s = tall ? 1 : 0.86;
      // A long name or handle takes the full width above; a short one sits next to the medal.
      const beside = identityIsCompact(m, colW, s);
      const title = (y: number) => persona(p, m, x, y, colW, Math.round((tall ? 122 : 98) * k), 50, 3);
      const c = compose(
        [
          (y) => (beside ? { svg: "", bottom: y } : identity(p, m, assets, uid, x, y, inner, s)),
          (y) => {
            const left = (y0: number): Block => {
              if (!beside) return title(y0);
              const id = identity(p, m, assets, uid, x, y0, colW, s);
              const pe = title(id.bottom + (tall ? 40 : 26));
              return { svg: id.svg + pe.svg, bottom: pe.bottom };
            };
            const lh = left(0).bottom;
            const mh = rad * 2.05;
            const h = Math.max(lh, mh);
            return { svg: left(y + (h - lh) / 2).svg + medal(m, assets, uid, w - x - rad * 1.02, y + (h - mh) / 2 + rad, rad), bottom: y + h };
          },
          (y) => (stickers ? powers(p, m, x, y, inner) : { svg: "", bottom: y }),
          (y) => stats(p, m, x, y, inner, Math.round((tall ? 112 : 92) * k)),
          (y) => {
            if (!m.hit) return prediction(p, m, x, y, inner, tall ? 60 : 48, 3);
            const a = hit(p, m, x, y, half, tall ? 48 : 42, 3);
            const b = prediction(p, m, x + half + 48, y, half, tall ? 48 : 42, 4);
            return { svg: a.svg + b.svg, bottom: Math.max(a.bottom, b.bottom) };
          },
        ],
        headY + (tall ? 56 : 48),
        footY - 74,
        tall ? 32 : 20,
        tall ? 78 : 56,
      );
      body = c.svg;
      if (c.fits) break;
    }
  }

  const parts = [backdrop(p, uid, w, h), header(p, m, assets, headY, w), body, footer(p, footY, w)];
  if (withGrain) parts.push(grain(uid, w, h));

  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
${defs(uid, withGrain)}
${parts.join("\n")}
</svg>`;
}
