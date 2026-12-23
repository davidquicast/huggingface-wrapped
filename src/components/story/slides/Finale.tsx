"use client";

import { LiveShareCard } from "../LiveShareCard";
import type { SlideProps } from "./types";

export function FinaleSlide({ report, palette, active, soundOn, format }: SlideProps) {
  return (
    <div className="slide" style={{ background: palette.bg }}>
      <LiveShareCard report={report} format={format} active={active} soundOn={soundOn} />
    </div>
  );
}
