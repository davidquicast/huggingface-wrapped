import { HUB_ICONS, type HubIconKey } from "./hub-icons";

/**
 * The "wrapping paper" motif: the Hub's own icons (model, dataset, Space,
 * like, paper, post, collection, article), exactly as huggingface.co draws
 * them. Used as the living pattern behind every screen and on the share cards.
 */
export const GLYPH_KEYS = ["model", "dataset", "space", "like", "paper", "post", "collection", "article"] as const satisfies readonly HubIconKey[];
export type GlyphKey = (typeof GLYPH_KEYS)[number];
export const GLYPHS = Object.fromEntries(GLYPH_KEYS.map((k) => [k, HUB_ICONS[k]])) as { [K in GlyphKey]: (typeof HUB_ICONS)[K] };

/** Deterministic glyph for a grid cell (stable across renders and server/client). */
export function glyphAt(col: number, row: number): GlyphKey {
  const h = Math.imul(col * 73856093 ^ row * 19349663, 2654435761) >>> 0;
  return GLYPH_KEYS[h % GLYPH_KEYS.length]!;
}
