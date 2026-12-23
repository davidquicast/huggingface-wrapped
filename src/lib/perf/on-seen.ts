/**
 * Calls `fn` once for each element when it first scrolls into view. Native
 * observer on purpose: gsap's ScrollTrigger keeps a frame loop running for as
 * long as the page is open, even when nothing moves.
 */
export function onSeen(els: Iterable<Element>, fn: (el: Element) => void, rootMargin = "0px 0px -12% 0px"): () => void {
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        io.unobserve(e.target);
        fn(e.target);
      }
    },
    { rootMargin },
  );
  for (const el of els) io.observe(el);
  return () => io.disconnect();
}
