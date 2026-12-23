import type { PaletteKey } from "@/domain/types";

/**
 * Colour worlds. Each chapter (and each share card) lives in one of them.
 * Six are deep jewel tones; "ink" is the light paper
 * world, used to break the rhythm. Huggy yellow is the constant accent, the
 * way it is across huggingface.co.
 */
export interface Palette {
  key: PaletteKey;
  name: string;
  /** Base background. */
  bg: string;
  /** Slightly lifted surface for panels. */
  surface: string;
  fg: string;
  /** Secondary text, >= 4.5:1 on bg. */
  fgSoft: string;
  /** Hairlines and quiet strokes. */
  line: string;
  accent: string;
  /** `accent` for text: >= 4.5:1 on bg. */
  accentText: string;
  accent2: string;
  /** Text on top of `accent`. */
  onAccent: string;
  /** The two lights that drift behind the content. */
  glowA: string;
  glowB: string;
  /** Darker tone used around the story stage. */
  deep: string;
  dark: boolean;
}

export const INK = "#0B0F19"; // huggingface.co dark
export const HUG = "#FFD21E";
export const HUG_ORANGE = "#FF9D00";

export const PALETTES: Record<PaletteKey, Palette> = {
  lemon: {
    key: "lemon",
    name: "Gold",
    bg: "#161104",
    surface: "#241C07",
    fg: "#FFF8E2",
    fgSoft: "#E6D9AE",
    line: "rgba(255,210,30,0.22)",
    accent: HUG,
    accentText: HUG,
    accent2: HUG_ORANGE,
    onAccent: INK,
    glowA: "#FFB800",
    glowB: "#FF6A00",
    deep: "#0C0902",
    dark: true,
  },
  ultramarine: {
    key: "ultramarine",
    name: "Cobalt",
    bg: "#070B2C",
    surface: "#0F1647",
    fg: "#FFFFFF",
    fgSoft: "#C7D0FF",
    line: "rgba(160,176,255,0.22)",
    accent: HUG,
    accentText: HUG,
    accent2: "#6E8BFF",
    onAccent: INK,
    glowA: "#2D46FF",
    glowB: "#8A4DFF",
    deep: "#03051A",
    dark: true,
  },
  bubblegum: {
    key: "bubblegum",
    name: "Rose",
    bg: "#1F0518",
    surface: "#33092A",
    fg: "#FFFFFF",
    fgSoft: "#FFCCE6",
    line: "rgba(255,120,190,0.22)",
    accent: HUG,
    accentText: HUG,
    accent2: "#FF5CAD",
    onAccent: INK,
    glowA: "#FF2A8A",
    glowB: "#FF8A3D",
    deep: "#10020C",
    dark: true,
  },
  mint: {
    key: "mint",
    name: "Jade",
    bg: "#03190F",
    surface: "#082A1C",
    fg: "#FFFFFF",
    fgSoft: "#BDF3DC",
    line: "rgba(80,230,170,0.22)",
    accent: HUG,
    accentText: HUG,
    accent2: "#2EE6A6",
    onAccent: INK,
    glowA: "#0FC98A",
    glowB: "#1F7BFF",
    deep: "#010D07",
    dark: true,
  },
  tangerine: {
    key: "tangerine",
    name: "Ember",
    bg: "#1E0A02",
    surface: "#321306",
    fg: "#FFFFFF",
    fgSoft: "#FFD7BC",
    line: "rgba(255,150,80,0.24)",
    accent: HUG,
    accentText: HUG,
    accent2: "#FF7A1A",
    onAccent: INK,
    glowA: "#FF5300",
    glowB: "#FFB800",
    deep: "#0F0401",
    dark: true,
  },
  lilac: {
    key: "lilac",
    name: "Violet",
    bg: "#110A2C",
    surface: "#1C1245",
    fg: "#FFFFFF",
    fgSoft: "#DAD0FF",
    line: "rgba(180,160,255,0.22)",
    accent: HUG,
    accentText: HUG,
    accent2: "#A98BFF",
    onAccent: INK,
    glowA: "#7442FF",
    glowB: "#FF4FA3",
    deep: "#070418",
    dark: true,
  },
  ink: {
    key: "ink",
    name: "Paper",
    bg: "#F4EFE4",
    surface: "#FFFFFF",
    fg: INK,
    fgSoft: "#4A4E5A",
    line: "rgba(11,15,25,0.14)",
    accent: HUG_ORANGE,
    accentText: "#A85200",
    accent2: "#3B47F5",
    onAccent: INK,
    glowA: "#FFD21E",
    glowB: "#FF9DCB",
    deep: "#1A170F",
    dark: false,
  },
};

/**
 * Font families. Names are the fonts' internal family names, so the same
 * string resolves in the browser (@font-face in globals.css) and in resvg.
 */
export const FONT = {
  sans: "'Source Sans 3'",
  serif: "'Instrument Serif'",
  mono: "'IBM Plex Mono'",
} as const;

/** Official Hugging Face PRO colours (badge + avatar ring). */
export const PRO = {
  badge: ["#F9A8D4", "#BBF7D0", "#FEF08A"] as const,
  badgeBorder: "#E5E7EB",
  ring: ["#FF0789", "#21DE75", "#FF8D00"] as const,
};
