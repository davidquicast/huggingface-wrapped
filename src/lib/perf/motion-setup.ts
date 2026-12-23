import gsap from "gsap";

/**
 * One place for the animation engine's limits. 60 frames per second is plenty
 * for these scenes; without a cap a 144 or 240 Hz laptop screen would make the
 * GPU do two to four times the work for no visible gain. After a stall the
 * clock is smoothed, so a busy moment never turns into a burst of catch-up work.
 */
if (typeof window !== "undefined") {
  gsap.ticker.fps(60);
  gsap.ticker.lagSmoothing(500, 33);
  // Stop asking for frames one second after the last animation ends.
  gsap.config({ autoSleep: 60 });
}

export {};
