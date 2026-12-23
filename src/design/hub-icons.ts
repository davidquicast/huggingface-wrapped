/**
 * The Hugging Face Hub's own icons, copied path-for-path from huggingface.co
 * (profile page). Do not redraw them: if the Hub changes an icon, copy it again.
 *
 * Each icon is a list of filled layers; `o` is the layer's opacity, exactly as
 * the Hub ships it (the Hub tints the whole icon with one colour and lets the
 * opacities do the shading). `fill` is only set when the Hub hard-codes colours.
 */
export interface IconLayer {
  d: string;
  o: number;
  evenodd?: boolean;
  fill?: string;
}
export interface HubIcon {
  vb: number;
  /** Tailwind colour the Hub uses for this icon (hover/heading tint). */
  tint: string;
  layers: IconLayer[];
}

export const HUB_ICONS = {
  /** Models: isometric cube (indigo-500 on hover). viewBox 24. */
  model: {
    vb: 24,
    tint: "#6366F1",
    layers: [
      { d: "M20.23 7.24L12 12L3.77 7.24a1.98 1.98 0 0 1 .7-.71L11 2.76c.62-.35 1.38-.35 2 0l6.53 3.77c.29.173.531.418.7.71z", o: 0.25 },
      { d: "M12 12v9.5a2.09 2.09 0 0 1-.91-.21L4.5 17.48a2.003 2.003 0 0 1-1-1.73v-7.5a2.06 2.06 0 0 1 .27-1.01L12 12z", o: 0.5 },
      { d: "M20.5 8.25v7.5a2.003 2.003 0 0 1-1 1.73l-6.62 3.82c-.275.13-.576.198-.88.2V12l8.23-4.76c.175.308.268.656.27 1.01z", o: 1 },
    ],
  },
  /** Datasets: stacked database cylinder (red-500 on hover). viewBox 25. */
  dataset: {
    vb: 25,
    tint: "#EF4444",
    layers: [
      { d: "M5 5a7.5 2 0 1 0 15 0a7.5 2 0 1 0 -15 0", o: 0.25 },
      { d: "M12.5 15C16.6421 15 20 14.1046 20 13V20C20 21.1046 16.6421 22 12.5 22C8.35786 22 5 21.1046 5 20V13C5 14.1046 8.35786 15 12.5 15Z", o: 0.5 },
      { d: "M12.5 7C16.6421 7 20 6.10457 20 5V11.5C20 12.6046 16.6421 13.5 12.5 13.5C8.35786 13.5 5 12.6046 5 11.5V5C5 6.10457 8.35786 7 12.5 7Z", o: 0.5 },
      { d: "M5.23628 12C5.08204 12.1598 5 12.8273 5 13C5 14.1046 8.35786 15 12.5 15C16.6421 15 20 14.1046 20 13C20 12.8273 19.918 12.1598 19.7637 12C18.9311 12.8626 15.9947 13.5 12.5 13.5C9.0053 13.5 6.06886 12.8626 5.23628 12Z", o: 1 },
    ],
  },
  /** Spaces, monochrome (main nav, blue-500 on hover). viewBox 25. */
  space: {
    vb: 25,
    tint: "#3B82F6",
    layers: [
      { d: "M6.016 14.674v4.31h4.31v-4.31h-4.31ZM14.674 14.674v4.31h4.31v-4.31h-4.31ZM6.016 6.016v4.31h4.31v-4.31h-4.31Z", o: 0.5 },
      {
        d: "M3 4.914C3 3.857 3.857 3 4.914 3h6.514c.884 0 1.628.6 1.848 1.414a5.171 5.171 0 0 1 7.31 7.31c.815.22 1.414.964 1.414 1.848v6.514A1.914 1.914 0 0 1 20.086 22H4.914A1.914 1.914 0 0 1 3 20.086V4.914Zm3.016 1.102v4.31h4.31v-4.31h-4.31Zm0 12.968v-4.31h4.31v4.31h-4.31Zm8.658 0v-4.31h4.31v4.31h-4.31Zm0-10.813a2.155 2.155 0 1 1 4.31 0 2.155 2.155 0 0 1-4.31 0Z",
        o: 0.75,
        evenodd: true,
      },
      { d: "M16.829 6.016a2.155 2.155 0 1 0 0 4.31 2.155 2.155 0 0 0 0-4.31Z", o: 0.25 },
    ],
  },
  /**
   * Spaces, full colour: the icon on the "spaces" heading of every profile.
   * Blue / pink / purple tiles, yellow dot, black frame. viewBox 32.
   */
  spaceColor: {
    vb: 32,
    tint: "#3B82F6",
    layers: [
      { d: "M7.80914 18.7462V24.1907H13.2536V18.7462H7.80914Z", o: 1, fill: "#FF3270" },
      { d: "M18.7458 18.7462V24.1907H24.1903V18.7462H18.7458Z", o: 1, fill: "#861FFF" },
      { d: "M7.80914 7.80982V13.2543H13.2536V7.80982H7.80914Z", o: 1, fill: "#097EFF" },
      {
        d: "M4 6.41775C4 5.08246 5.08246 4 6.41775 4H14.6457C15.7626 4 16.7026 4.75724 16.9802 5.78629C18.1505 4.67902 19.7302 4 21.4685 4C25.0758 4 28.0003 6.92436 28.0003 10.5317C28.0003 12.27 27.3212 13.8497 26.2139 15.02C27.243 15.2977 28.0003 16.2376 28.0003 17.3545V25.5824C28.0003 26.9177 26.9177 28.0003 25.5824 28.0003H17.0635H14.9367H6.41775C5.08246 28.0003 4 26.9177 4 25.5824V15.1587V14.9367V6.41775ZM7.80952 7.80952V13.254H13.254V7.80952H7.80952ZM7.80952 24.1907V18.7462H13.254V24.1907H7.80952ZM18.7462 24.1907V18.7462H24.1907V24.1907H18.7462ZM18.7462 10.5317C18.7462 9.0283 19.9651 7.80952 21.4685 7.80952C22.9719 7.80952 24.1907 9.0283 24.1907 10.5317C24.1907 12.0352 22.9719 13.254 21.4685 13.254C19.9651 13.254 18.7462 12.0352 18.7462 10.5317Z",
        o: 1,
        evenodd: true,
        fill: "#000000",
      },
      { d: "M21.4681 7.80982C19.9647 7.80982 18.7458 9.02861 18.7458 10.5321C18.7458 12.0355 19.9647 13.2543 21.4681 13.2543C22.9715 13.2543 24.1903 12.0355 24.1903 10.5321C24.1903 9.02861 22.9715 7.80982 21.4681 7.80982Z", o: 1, fill: "#FFD702" },
    ],
  },
  /** Posts: speech bubble (yellow-500 on the profile heading). viewBox 12. */
  post: {
    vb: 12,
    tint: "#EAB308",
    layers: [
      { d: "M3.73 2.4A4.25 4.25 0 1 1 6 10.26H2.17l-.13-.02a.43.43 0 0 1-.3-.43l.01-.06a.43.43 0 0 1 .12-.22l.84-.84A4.26 4.26 0 0 1 3.73 2.4Z", o: 1, evenodd: true },
    ],
  },
  /** Articles: page with text lines (blue-500 on the profile heading). viewBox 15. */
  article: {
    vb: 15,
    tint: "#3B82F6",
    layers: [
      {
        d: "M3.417 12.75c-.32 0-.596-.114-.824-.342a1.126 1.126 0 0 1-.343-.825V3.417c0-.321.114-.597.343-.824.23-.228.503-.343.824-.343h8.166c.321 0 .596.114.825.343.228.229.342.503.342.824v8.166c0 .32-.114.596-.342.825a1.12 1.12 0 0 1-.825.342zm1.166-2.333h4.084V9.25H4.583v1.167m0-2.334h5.834V6.917H4.583v1.166m0-2.333h5.834V4.583H4.583V5.75",
        o: 1,
      },
    ],
  },
  /** Collections: one wide tile over two small ones (gray-400). viewBox 12×13. */
  collection: {
    vb: 13,
    tint: "#9CA3AF",
    layers: [
      { d: "M3.168 2.499h5.664a1.168 1.168 0 0 1 1.168 1.168v1.428a1.168 1.168 0 0 1-1.168 1.168H3.168A1.168 1.168 0 0 1 2 5.095V3.667a1.168 1.168 0 0 1 1.168-1.168Z", o: 0.4 },
      { d: "M7.387 6.733h1.445a1.168 1.168 0 0 1 1.168 1.168v1.428a1.168 1.168 0 0 1-1.168 1.168H7.387a1.168 1.168 0 0 1-1.168-1.168V7.901a1.168 1.168 0 0 1 1.168-1.168Z", o: 0.7 },
      { d: "M3.168 6.734h1.445a1.168 1.168 0 0 1 1.168 1.168v1.428a1.168 1.168 0 0 1-1.168 1.168H3.168A1.168 1.168 0 0 1 2 9.33V7.902a1.168 1.168 0 0 1 1.168-1.168Z", o: 0.5 },
    ],
  },
  /** Papers: page with a folded corner (Daily Papers). viewBox 12. */
  paper: {
    vb: 12,
    tint: "#9CA3AF",
    layers: [
      {
        d: "M8.007 1.814a1.176 1.176 0 0 0-.732-.266H3.088c-.64 0-1.153.512-1.153 1.152v6.803c0 .64.513 1.152 1.153 1.152h5.54c.632 0 1.144-.511 1.144-1.152V3.816c0-.338-.137-.658-.412-.887L8.007 1.814Zm-1.875 1.81c0 .695.55 1.253 1.244 1.253h.983a.567.567 0 0 1 .553.585v4.041c0 .165-.119.302-.283.302h-5.55c-.156 0-.275-.137-.275-.302V2.7a.284.284 0 0 1 .284-.301h2.468a.574.574 0 0 1 .434.19.567.567 0 0 1 .142.395v.64Z",
        o: 0.8,
        evenodd: true,
      },
      {
        d: "M6.132 3.624c0 .695.55 1.253 1.244 1.253h.97a.567.567 0 0 1 .566.585v4.041c0 .165-.119.302-.283.302h-5.55c-.156 0-.275-.137-.275-.302V2.7a.284.284 0 0 1 .284-.301h2.468a.567.567 0 0 1 .576.585v.64Z",
        o: 0.2,
        evenodd: true,
      },
    ],
  },
  /** Organizations: house with a person. viewBox 24. */
  organization: {
    vb: 24,
    tint: "#9CA3AF",
    layers: [
      { d: "M12 18a3.5 3.5 0 1 1 3.5-3.5A3.504 3.504 0 0 1 12 18z", o: 0.5 },
      { d: "M14.64 16.772a3.452 3.452 0 0 1-5.28 0A4.988 4.988 0 0 0 7 21a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1a4.988 4.988 0 0 0-2.36-4.228z", o: 1 },
      { d: "M21 12a.996.996 0 0 1-.664-.252L12 4.338l-8.336 7.41a1 1 0 0 1-1.328-1.496l9-8a.999.999 0 0 1 1.328 0l9 8A1 1 0 0 1 21 12z", o: 0.5 },
      { d: "M12 4.338l-8 7.111V21a1 1 0 0 0 1 1h3a1 1 0 0 1-1-1a4.988 4.988 0 0 1 2.36-4.228A3.469 3.469 0 0 1 8.5 14.5a3.5 3.5 0 0 1 7 0a3.469 3.469 0 0 1-.86 2.272A4.988 4.988 0 0 1 17 21a1 1 0 0 1-1 1h3a1 1 0 0 0 1-1v-9.551z", o: 0.25 },
    ],
  },
  /** Likes: the heart on every repo card (red-500 when liked). viewBox 32. */
  like: {
    vb: 32,
    tint: "#EF4444",
    layers: [
      { d: "M22.5,4c-2,0-3.9,0.8-5.3,2.2L16,7.4l-1.1-1.1C12,3.3,7.2,3.3,4.3,6.2c0,0-0.1,0.1-0.1,0.1c-3,3-3,7.8,0,10.8L16,29l11.8-11.9c3-3,3-7.8,0-10.8C26.4,4.8,24.5,4,22.5,4z", o: 1 },
    ],
  },
  /** Upvotes: the rounded triangle on papers and posts (orange-500). viewBox 12. */
  upvote: {
    vb: 12,
    tint: "#F97316",
    layers: [{ d: "M5.19 2.67a.94.94 0 0 1 1.62 0l3.31 5.72a.94.94 0 0 1-.82 1.4H2.7a.94.94 0 0 1-.82-1.4l3.31-5.7v-.02Z", o: 1 }],
  },
  /** Downloads: arrow into a tray (gray-400). viewBox 32. */
  download: {
    vb: 32,
    tint: "#9CA3AF",
    layers: [{ d: "M26 24v4H6v-4H4v4a2 2 0 0 0 2 2h20a2 2 0 0 0 2-2v-4zm0-10l-1.41-1.41L17 20.17V2h-2v18.17l-7.59-7.58L6 14l10 10l10-10z", o: 1 }],
  },
} as const satisfies Record<string, HubIcon>;

export type HubIconKey = keyof typeof HUB_ICONS;

/** SVG markup for an icon placed at (x, y) with the given pixel size. */
export function hubIconSvg(key: HubIconKey, x: number, y: number, size: number, color?: string): string {
  const ic: HubIcon = HUB_ICONS[key];
  const k = Math.round((size / ic.vb) * 1000) / 1000;
  const fill = color ?? ic.tint;
  return `<g transform="translate(${Math.round(x * 10) / 10} ${Math.round(y * 10) / 10}) scale(${k})">${ic.layers
    .map(
      (l) =>
        `<path d="${l.d}" fill="${l.fill ?? fill}"${l.o < 1 ? ` fill-opacity="${l.o}"` : ""}${l.evenodd ? ' fill-rule="evenodd"' : ""}/>`,
    )
    .join("")}</g>`;
}
