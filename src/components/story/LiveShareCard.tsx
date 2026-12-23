"use client";

import gsap from "gsap";
import { useGSAP } from "@gsap/react";
import { useMemo, useRef } from "react";
import { buildShareCardModel } from "@/domain/share-card-model";
import type { ShareCardFormat, WrappedReport } from "@/domain/types";
import { composeShareCardSvg } from "@/design/share-card-svg";
import { getSoundscape } from "@/lib/audio/soundscape";

gsap.registerPlugin(useGSAP);

/**
 * The live, animated version of the exact share card that gets exported.
 * Same SVG composer as the server renderer → preview == download.
 * Fills its parent; the stage around it morphs between the three shapes.
 */
export function LiveShareCard({
  report,
  format,
  active,
  soundOn,
}: {
  report: WrappedReport;
  format: ShareCardFormat;
  active: boolean;
  soundOn: boolean;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const model = useMemo(() => buildShareCardModel(report), [report]);
  const svg = useMemo(
    () =>
      composeShareCardSvg(
        model,
        format,
        { huggyHref: model.personaHuggyFile, logoHref: "/images/huggies/hf-logo.png", avatarHref: model.avatarUrl ?? null },
        { uid: `live-${format}`, grain: false },
      ),
    [model, format],
  );

  useGSAP(
    () => {
      const root = boxRef.current;
      if (!root || !active) return;
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        const q = (s: string) => root.querySelectorAll(s);
        const tl = gsap
          .timeline({ defaults: { ease: "power3.out" } })
          .from(q(".c-medal"), { scale: 0.4, opacity: 0, transformOrigin: "50% 50%", duration: 0.9, ease: "back.out(1.5)" }, 0.1)
          .from(q(".c-header, .c-identity"), { y: -24, opacity: 0, stagger: 0.08, duration: 0.6 }, 0.25)
          .from(q(".c-title-line"), { y: 50, opacity: 0, stagger: 0.1, duration: 0.7 }, 0.45)
          .from(q(".c-footer"), { opacity: 0, y: 20, duration: 0.6 }, 1.2)
          .add(() => {
            if (soundOn) getSoundscape().finale();
          }, 0.2);
        // Sections the account may not have (each tween needs a target). Then the card rests:
        // moving anything inside it repaints the whole SVG on every frame.
        for (const [sel, at, vars] of [
          [".c-sticker", 0.7, { scale: 0, transformOrigin: "50% 50%", stagger: 0.08, duration: 0.5, ease: "back.out(2.4)" }],
          [".c-stat", 0.85, { y: 30, opacity: 0, stagger: 0.08, duration: 0.6 }],
          [".c-hit, .c-pred", 1.05, { opacity: 0, y: 20, stagger: 0.08, duration: 0.6 }],
        ] as const) if (q(sel).length) tl.from(q(sel), { ...vars }, at);
      });
      return () => mm.revert();
    },
    { dependencies: [active, format], scope: boxRef, revertOnUpdate: true },
  );

  return (
    <div
      ref={boxRef}
      className="h-full w-full [&>svg]:block [&>svg]:h-full [&>svg]:w-full"
      role="img"
      aria-label={`Your share card, ${format} format: ${model.personaTitle}`}
      // The composer escapes every user-provided string; see design/share-card-svg.ts
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}
