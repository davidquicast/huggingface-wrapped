"use client";

import type { CSSProperties } from "react";
import type { HuggyAsset } from "@/domain/huggy-catalog";
import { HuggyImg, cx } from "@/components/ui/primitives";
import { measure, wrap } from "@/design/share-card-svg";
import { softPieces } from "../fit";
import { u } from "../kit";

/**
 * A Huggy that takes the room the slide has left (between `min` and `max` u):
 * small when there is a lot to show, big when there is little. The box is a
 * size container, so only cq units are used inside it.
 */
export function HuggyFill({
  asset,
  min = 22,
  max = 60,
  align = "right",
  className,
  style,
}: {
  asset: HuggyAsset;
  min?: number;
  max?: number;
  align?: "left" | "center" | "right";
  /** Class of the image (animation hook). */
  className?: string;
  /** Style of the image. */
  style?: CSSProperties;
}) {
  return (
    <div className="flex min-h-0 w-full flex-1 items-end" style={{ minHeight: u(min), justifyContent: align === "right" ? "flex-end" : align === "center" ? "center" : "flex-start" }}>
      <div className={cx("grid h-full w-full place-items-center")} style={{ containerType: "size", maxHeight: u(max), maxWidth: u(max) }}>
        <HuggyImg asset={asset} className={className} style={{ width: "100cqmin", height: "100cqmin", objectFit: "contain", ...style }} />
      </div>
    </div>
  );
}

/** How many lines a text takes at `size` u in `width` u, from the real font metrics. */
export function linesAt(text: string, width: number, size: number, face: "bold" | "black" | "serif" = "bold"): number {
  const k = 20;
  return wrap(text, width * k * 0.985, size * k, face, 99)?.length ?? Math.ceil(measure(text, size * k, face) / (width * k * 0.9));
}

/** The largest size (u) whose lines fit a `width` x `height` box, set at `leading`. */
export function sizeFor(text: string, width: number, height: number, max: number, min: number, face: "bold" | "black" | "serif", leading: number): number {
  for (let s = max; s > min; s -= 0.2) if (linesAt(text, width, s, face) * s * leading <= height) return Math.round(s * 10) / 10;
  return min;
}

/** Invisible break points inside long Hub names, for text that is typed out as one string. */
export const breakable = (text: string) =>
  text
    .split(" ")
    .map((w) => (w.length > 14 ? idPieces(w).join("\u200B") : w))
    .join(" ");

/** A Hub name cut only where a person would: never inside a version number ("Qwen3.6"). */
const idPieces = (id: string) =>
  softPieces(id).reduce<string[]>((out, p) => {
    const last = out[out.length - 1];
    if (last && /\d\.$/.test(last) && /^\d/.test(p)) out[out.length - 1] = last + p;
    else out.push(p);
    return out;
  }, []);

/** The widest piece that cannot be broken, so a size can be capped before a word is cut in two. */
export const wideFit = (text: string, width: number, face: "bold" | "black" | "serif") =>
  (width * 0.985) / Math.max(...text.split(" ").flatMap((w) => (w.length > 14 ? idPieces(w) : [w])).map((p) => measure(p, 100, face) / 100), 1);
