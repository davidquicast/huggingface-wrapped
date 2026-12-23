import gsap from "gsap";
import { FINISH_EVENT } from "@/lib/perf/finish";
import { WRAPPED_SHORT_URL } from "@/design/share-card-svg";

/**
 * Saves the slide on screen as a 1080 x 1920 story image.
 *
 * The browser draws it: the slide's own DOM, with the page's styles, fonts and
 * pictures embedded, goes into one SVG that is painted on a canvas. Nothing is
 * sent anywhere and what is saved is exactly what is on screen.
 */
const W = 1080;
const H = 1920;
/** Strip kept free under the slide for the link. */
const FOOT = 60;

const read = (blob: Blob) =>
  new Promise<string>((ok, no) => {
    const r = new FileReader();
    r.onload = () => ok(r.result as string);
    r.onerror = () => no(r.error);
    r.readAsDataURL(blob);
  });

const embedded = new Map<string, Promise<string>>();
function embed(url: string): Promise<string> {
  if (url.startsWith("data:")) return Promise.resolve(url);
  const abs = new URL(url, document.baseURI).href;
  let p = embedded.get(abs);
  if (!p) {
    p = abs.startsWith(window.location.origin)
      ? fetch(abs).then((r) => {
          if (!r.ok) throw new Error(`${r.status} ${abs}`);
          return r.blob().then(read);
        })
      : viaCanvas(abs);
    embedded.set(abs, p);
    p.catch(() => embedded.delete(abs));
  }
  return p;
}

/** Hub avatars: the page may show them but not fetch them, so they are copied through an image. */
async function viaCanvas(url: string): Promise<string> {
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.src = url;
  await img.decode();
  const c = document.createElement("canvas");
  const k = Math.min(1, 400 / Math.max(img.naturalWidth, img.naturalHeight));
  c.width = Math.max(1, Math.round(img.naturalWidth * k));
  c.height = Math.max(1, Math.round(img.naturalHeight * k));
  c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL("image/png");
}

/** The page's rules as they apply now: media queries are resolved, because inside the image they would see another screen. */
function rulesOf(list: CSSRuleList): string {
  let css = "";
  for (const rule of list) {
    if (rule instanceof CSSMediaRule) {
      if (window.matchMedia(rule.conditionText).matches) css += rulesOf(rule.cssRules);
    } else if (rule instanceof CSSLayerBlockRule) css += `@layer ${rule.name}{${rulesOf(rule.cssRules)}}`;
    else if (rule instanceof CSSSupportsRule) css += CSS.supports(rule.conditionText) ? rulesOf(rule.cssRules) : "";
    else if (!(rule instanceof CSSKeyframesRule)) css += rule.cssText;
  }
  return css;
}

let styles: Promise<string> | null = null;
function pageStyles(): Promise<string> {
  styles ??= (async () => {
    let css = "";
    for (const sheet of document.styleSheets) {
      try {
        css += rulesOf(sheet.cssRules);
      } catch {
        /* a browser extension's sheet: not ours */
      }
    }
    const files = [...new Set([...css.matchAll(/url\("?(\/[^")]+\.ttf)"?\)/g)].map((m) => m[1]!))];
    const data = await Promise.all(files.map(embed));
    files.forEach((f, i) => {
      css = css.replaceAll(`url("${f}")`, `url("${data[i]}")`).replaceAll(`url(${f})`, `url("${data[i]}")`);
    });
    return css;
  })();
  styles.catch(() => (styles = null));
  return styles;
}

const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

/** Jumps every entrance on the slide to its end, so nothing is saved half way in. */
async function finishAnimations(root: Element): Promise<void> {
  window.dispatchEvent(new Event(FINISH_EVENT));
  for (const a of gsap.globalTimeline.getChildren(false, true, true)) {
    const tweens = a instanceof gsap.core.Timeline ? a.getChildren(true, true, false) : [a];
    const els = tweens.flatMap((t) => (t as gsap.core.Tween).targets?.<unknown>() ?? []).filter((t): t is Element => t instanceof Element);
    if (a.repeat() !== -1 && els.every((e) => root.contains(e))) a.totalProgress(1);
  }
  for (const el of [root, ...root.querySelectorAll("*")])
    for (const a of el.getAnimations?.() ?? []) if (a.effect?.getComputedTiming().endTime !== Infinity) a.finish();
  await frame();
  await frame();
  await new Promise((r) => window.setTimeout(r, 80));
}

/** Keeps where CSS animations and transitions left each element; the copy does not run them. */
function bake(from: Element, to: Element): void {
  const a = [from, ...from.querySelectorAll("*")];
  const b = [to, ...to.querySelectorAll("*")];
  a.forEach((el, i) => {
    const copy = b[i] as HTMLElement | SVGElement | undefined;
    if (!copy) return;
    if (el.getAnimations?.().length) {
      const s = getComputedStyle(el);
      for (const k of ["opacity", "transform", "stroke-dashoffset", "background-color"]) copy.style.setProperty(k, s.getPropertyValue(k));
    }
    if (el instanceof HTMLCanvasElement) {
      if (!el.width || !el.height) return copy.remove();
      const img = document.createElement("img");
      img.src = el.toDataURL();
      img.className = el.className;
      img.setAttribute("style", "width:100%;height:100%;max-width:none;object-fit:cover");
      copy.replaceWith(img);
    }
  });
}

const line = (css: string, html: string) => `<div style="position:absolute;left:72px;right:72px;display:flex;align-items:center;justify-content:space-between;line-height:1;white-space:nowrap;${css}">${html}</div>`;

export async function slideToPng({ slide, handle, background, ink }: { slide: HTMLElement; handle: string; background: string; ink: string }): Promise<Blob> {
  await document.fonts.ready;
  await finishAnimations(slide);

  const { offsetWidth: w, offsetHeight: h } = slide;
  const base = getComputedStyle(slide);
  const copy = slide.cloneNode(true) as HTMLElement;
  bake(slide, copy);
  copy.querySelectorAll("script, .sr-only").forEach((e) => e.remove());
  // Buttons and "tap here" hints mean nothing in a picture. They keep their room, so nothing moves.
  copy.querySelectorAll<HTMLElement>("[data-no-export]").forEach((e) => e.style.setProperty("visibility", "hidden", "important"));

  // The backdrop fills the whole image; the slide sits on it without an edge.
  const body = copy.firstElementChild as HTMLElement | null;
  const backdrop = document.createElement("div");
  backdrop.setAttribute("style", `position:absolute;inset:0;background:${background}`);
  body?.querySelectorAll(":scope > .topo, :scope > .grain, :scope > .aura").forEach((e) => backdrop.append(e));
  if (body) body.style.background = "none";

  await Promise.all(
    [...copy.querySelectorAll("img"), ...backdrop.querySelectorAll("img")].map(async (img) => {
      img.removeAttribute("loading");
      img.removeAttribute("srcset");
      const src = await embed(img.getAttribute("src") ?? "").catch(() => null);
      if (src) img.src = src;
      else img.style.visibility = "hidden";
    }),
  );
  await Promise.all(
    [...copy.querySelectorAll("image")].map(async (img) => {
      const href = img.getAttribute("href");
      if (href) img.setAttribute("href", await embed(href));
    }),
  );
  const [css, logo] = await Promise.all([pageStyles(), embed("/images/huggies/hf-logo.png")]);

  const k = Math.min(W / w, (H - FOOT) / h);
  const stage = document.createElement("div");
  stage.setAttribute(
    "style",
    `position:absolute;left:${(W - w * k) / 2}px;top:${(H - FOOT - h * k) / 2}px;width:${w}px;height:${h}px;container-type:size;transform:scale(${k});transform-origin:0 0`,
  );
  stage.append(copy);

  const name = document.createElement("span");
  name.textContent = `@${handle}`;
  const root = document.createElement("div");
  root.setAttribute(
    "style",
    `position:relative;width:${W}px;height:${H}px;overflow:hidden;color:${ink};font-family:${base.fontFamily.replace(/"/g, "'")};font-size:${base.fontSize};line-height:${base.lineHeight};-webkit-font-smoothing:antialiased`,
  );
  const top = document.createElement("div");
  top.innerHTML =
    line(
      "top:46px;font-size:30px;font-weight:700",
      `<span style="display:flex;align-items:center;gap:12px"><img src="${logo}" style="width:42px;height:42px" />Hugging Face <i style="font:italic 400 37px 'Instrument Serif'">Wrapped 2026</i> (unofficial)</span>${name.outerHTML}`,
    ) + line("bottom:34px;font-size:28px;font-weight:700", `<span>Get yours <span style="font-weight:600;opacity:.8">→ ${WRAPPED_SHORT_URL}</span></span><span style="opacity:.8">#HFWrapped2026</span>`);
  root.append(backdrop, stage, top);

  const style = document.createElement("style");
  style.textContent = `${css}\n*,*::before,*::after{animation:none!important;transition:none!important}`;
  const xhtml = new XMLSerializer().serializeToString(root);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${new XMLSerializer().serializeToString(style)}<foreignObject width="${W}" height="${H}">${xhtml}</foreignObject></svg>`;

  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await img.decode();
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext("2d")!;
  g.fillStyle = background;
  g.fillRect(0, 0, W, H);
  g.drawImage(img, 0, 0);
  if (/^((?!chrome|android).)*safari/i.test(navigator.userAgent)) {
    // Safari paints embedded fonts and pictures only from the second time on.
    await new Promise((r) => window.setTimeout(r, 250));
    g.fillRect(0, 0, W, H);
    g.drawImage(img, 0, 0);
  }
  // Not toBlob: browsers leave it for idle time, which can take seconds while the slide is moving.
  const bin = atob(canvas.toDataURL("image/png").split(",")[1]!);
  return new Blob([Uint8Array.from(bin, (ch) => ch.charCodeAt(0))], { type: "image/png" });
}
