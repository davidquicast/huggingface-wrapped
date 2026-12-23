import fs from "node:fs";
import path from "node:path";
import { renderAsync } from "@resvg/resvg-js";
import sharp from "sharp";
import { buildShareCardModel } from "@/domain/share-card-model";
import type { ShareCardFormat, WrappedReport } from "@/domain/types";
import { CARD_SIZE, composeShareCardSvg } from "@/design/share-card-svg";
import { imageGate } from "@/infrastructure/runtime/gate";

const PUBLIC_DIR = path.join(process.cwd(), "public");

const FONT_FILES = [
  "SourceSans3-Regular.ttf",
  "SourceSans3-SemiBold.ttf",
  "SourceSans3-Bold.ttf",
  "SourceSans3-Black.ttf",
  "InstrumentSerif-Italic.ttf",
  "IBMPlexMono-Regular.ttf",
].map((f) => path.join(PUBLIC_DIR, "fonts", f));

export function getDimensionsForFormat(format: ShareCardFormat) {
  const { w, h } = CARD_SIZE[format];
  return { width: w, height: h };
}

const dataUriCache = new Map<string, string>();

/** Reads a /public PNG and returns a resized data URI (cached per process). */
async function publicImageDataUri(publicPath: string, size: number): Promise<string> {
  const key = `${publicPath}@${size}`;
  const hit = dataUriCache.get(key);
  if (hit) return hit;
  const safe = path.normalize(publicPath).replace(/^(\.\.[/\\])+/, "");
  const full = path.join(PUBLIC_DIR, safe);
  if (!full.startsWith(PUBLIC_DIR)) throw new Error("Invalid asset path");
  const raw = fs.readFileSync(/*turbopackIgnore: true*/ full);
  const png = await sharp(raw).resize(size, size, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
  const uri = `data:image/png;base64,${png.toString("base64")}`;
  dataUriCache.set(key, uri);
  return uri;
}

const AVATAR_HOSTS = new Set(["cdn-avatars.huggingface.co", "huggingface.co"]);
const AVATAR_MAX_BYTES = 3_000_000;

/** Reads a body up to `max` bytes; null when it is larger. */
async function readCapped(res: Response, max: number): Promise<Buffer | null> {
  if (Number(res.headers.get("content-length") ?? 0) > max) return null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = res.body?.getReader();
  for (let part = await reader?.read(); part && !part.done; part = await reader!.read()) {
    size += part.value.length;
    if (size > max) {
      await reader!.cancel();
      return null;
    }
    chunks.push(part.value);
  }
  return Buffer.concat(chunks);
}

/** The avatar as a small PNG data URI. Only Hub hosts are fetched, also after a redirect. */
export async function fetchAvatarAsDataUri(avatarUrl: string | undefined): Promise<string | null> {
  if (!avatarUrl) return null;
  const signal = AbortSignal.timeout(4500);
  try {
    let url = new URL(avatarUrl, "https://huggingface.co");
    for (let hop = 0; hop < 3; hop++) {
      if (url.protocol !== "https:" || !AVATAR_HOSTS.has(url.hostname) || url.port) return null;
      const res = await fetch(url, { signal, redirect: "manual" });
      const location = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
      if (location) {
        await res.body?.cancel();
        url = new URL(location, url);
        continue;
      }
      if (!res.ok) return null;
      const raw = await readCapped(res, AVATAR_MAX_BYTES);
      if (!raw) return null;
      const png = await sharp(raw, { limitInputPixels: 40_000_000 }).resize(240, 240, { fit: "cover" }).png().toBuffer();
      return `data:image/png;base64,${png.toString("base64")}`;
    }
    return null;
  } catch {
    return null;
  }
}

export async function buildShareCardSvg(params: {
  report: WrappedReport;
  format: ShareCardFormat;
}): Promise<string> {
  const model = buildShareCardModel(params.report);
  const [huggyHref, logoHref, avatarHref] = await Promise.all([
    publicImageDataUri(model.personaHuggyFile, 800),
    publicImageDataUri("/images/huggies/hf-logo.png", 128),
    fetchAvatarAsDataUri(model.avatarUrl),
  ]);
  return composeShareCardSvg(model, params.format, { huggyHref, logoHref, avatarHref });
}

/** Rasterises off the main thread (about a second of CPU), at most two at a time. */
export async function renderShareCardPng(svg: string): Promise<Buffer> {
  const image = await imageGate().run(() =>
    renderAsync(svg, {
      font: {
        fontFiles: FONT_FILES,
        loadSystemFonts: false,
        defaultFontFamily: "Source Sans 3",
      },
      fitTo: { mode: "original" },
      imageRendering: 0,
      shapeRendering: 2,
      textRendering: 2,
    }),
  );
  return Buffer.from(image.asPng());
}

export async function generateShareCardAssets(params: {
  report: WrappedReport;
  format: ShareCardFormat;
}): Promise<{ svg: string; png: Buffer }> {
  const svg = await buildShareCardSvg(params);
  const png = await renderShareCardPng(svg);
  return { svg, png };
}
