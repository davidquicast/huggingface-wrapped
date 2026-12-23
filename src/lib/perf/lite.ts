/**
 * Motion policy: the same experience on every device. Scene transitions and
 * entrance animations always run; only the person's own "reduce motion"
 * setting (operating system / browser) calms them.
 *
 * There is deliberately no hardware or frame-rate detection any more: it made
 * the story look different from one device to the next. Instead the story
 * keeps the GPU idle between animations (no animated background, no endless
 * motion, no blur or blend layers over moving content).
 */
export function calmMotion(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
