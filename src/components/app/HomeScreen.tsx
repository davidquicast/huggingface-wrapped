"use client";

/* eslint-disable @next/next/no-img-element -- HF org avatars */
import gsap from "gsap";
import { useGSAP } from "@gsap/react";
import { useEffect, useRef, useState } from "react";
import { HUGGIES } from "@/domain/huggy-catalog";
import type { GalleryItem, MeInfo, SessionUser } from "@/lib/client-api";
import { onSeen } from "@/lib/perf/on-seen";
import { Typewriter } from "@/components/ui/motion";
import { HfLogo, HuggyImg } from "@/components/ui/primitives";
import { CastShelf } from "./CastShelf";
import { CommunityWall } from "./CommunityWall";
import { GiftHero } from "./GiftHero";
import { PreviewPanel } from "./PreviewPanel";

gsap.registerPlugin(useGSAP);

/** Examples of the kind of line a Wrapped writes (made-up numbers, labelled as examples). */
const DEMO_LINES = [
  "You shipped 14 repos and still found time to like 212 others. Generous and busy.",
  "Most of your year happened between 11 pm and 4 am. We see you, night owl.",
  "June was your month: 41 moments on the Hub, and 9 of them were launches.",
  "Your work spoke eight languages this year. That is a lot of tokenizers to keep happy.",
];

/** Writes each example once, starting when it is first seen, then rests on the last one. */
function LiveWriter() {
  const ref = useRef<HTMLDivElement>(null);
  const [i, setI] = useState(0);
  const [seen, setSeen] = useState(false);
  const next = useRef<number | null>(null);
  useEffect(() => {
    const io = new IntersectionObserver(([e]) => {
      if (!e?.isIntersecting) return;
      setSeen(true);
      io.disconnect();
    }, { threshold: 0.4 });
    if (ref.current) io.observe(ref.current);
    return () => {
      io.disconnect();
      if (next.current) window.clearTimeout(next.current);
    };
  }, []);
  const onDone = () => {
    if (i < DEMO_LINES.length - 1) next.current = window.setTimeout(() => setI((x) => x + 1), 2600);
  };
  return (
    <div ref={ref} className="relative overflow-hidden rounded-[26px] border border-white/10 bg-[#0d1220] p-[clamp(18px,2.4vw,30px)]">
      <div className="mb-5 flex items-center gap-3">
        <span className="h-2.5 w-2.5 rounded-full bg-hug" />
        <span className="label text-[10.5px] text-white/70">Example · Huggy is writing</span>
        <span className="ml-auto flex gap-1.5">
          {DEMO_LINES.map((line, k) => (
            <button
              key={line}
              type="button"
              aria-label={`Example ${k + 1}`}
              aria-pressed={k === i}
              onClick={() => {
                if (next.current) window.clearTimeout(next.current);
                setI(k);
              }}
              className="py-2"
            >
              <span className="block h-1 w-5 rounded-full transition-colors" style={{ background: k === i ? "#FFD21E" : "rgba(255,255,255,0.22)" }} />
            </button>
          ))}
        </span>
      </div>
      <p className="min-h-[4.9em] pr-[clamp(70px,8vw,110px)] text-[clamp(20px,2.1vw,30px)] font-semibold leading-[1.22] tracking-tight">
        <Typewriter key={i} text={DEMO_LINES[i]!} active={seen} onDone={onDone} />
      </p>
      <HuggyImg asset={HUGGIES.quillWriter} className="pointer-events-none absolute -bottom-6 -right-4 w-[clamp(90px,10vw,140px)] rotate-6" />
    </div>
  );
}

export const DISCUSSIONS_URL = "https://huggingface.co/spaces/hf-wrapped/2026/discussions";
const ISSUES_URL = "https://github.com/davidquicast/huggingface-wrapped/issues";

function GitHubMark({ size }: { size: number }) {
  return (
    <svg viewBox="0 0 16 16" width={size} height={size} fill="currentColor" aria-hidden>
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8" />
    </svg>
  );
}

export function HomeScreen({
  user,
  me,
  gallery,
  wallTotal,
  authError,
  onSignIn,
  onUnwrapMine,
  onUnwrapOrg,
  onPreview,
  onOpenGallery,
  onPrivacy,
}: {
  user: SessionUser | null;
  me: MeInfo | null;
  gallery: GalleryItem[] | null;
  wallTotal: number;
  authError: string | null;
  onSignIn: () => void;
  onUnwrapMine: () => void;
  onUnwrapOrg: (handle: string) => void;
  /** Present only when the server enables the test-only preview mode. */
  onPreview?: (kind: "user" | "organization", handle: string) => void;
  onOpenGallery: () => void;
  onPrivacy: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        const els = gsap.utils.toArray<HTMLElement>(".js-reveal");
        gsap.set(els, { y: 60, opacity: 0 });
        return onSeen(els, (el) => gsap.to(el, { y: 0, opacity: 1, duration: 1, ease: "power3.out", clearProps: "transform,opacity" }));
      });
      return () => mm.revert();
    },
    { scope: ref },
  );

  return (
    <div ref={ref} className="relative">
      <GiftHero
        user={user}
        me={me}
        authError={authError}
        onSignIn={onSignIn}
        onUnwrapMine={onUnwrapMine}
        onUnwrapOrg={onUnwrapOrg}
        onTerms={onPrivacy}
      />

      {onPreview && <PreviewPanel onPreview={onPreview} />}

      {/* ── Community wall ───────────────────────────────────────────── */}
      <section className="relative overflow-hidden border-t border-white/[0.06] py-[clamp(56px,8vw,110px)]">
        <div className="js-reveal mx-auto flex max-w-[1440px] flex-wrap items-end justify-between gap-6 px-[var(--gutter)]">
          <div>
            <p className="label mb-3 text-white/50">The community wall</p>
            <h2 className="display text-[clamp(40px,5.4vw,84px)]">
              Everyone who unwrapped, <span className="serif text-hug">in one place.</span>
            </h2>
          </div>
          <p className="max-w-[34ch] text-[17px] leading-snug text-white/65">
            Finish your Wrapped and your card joins the wall. Click any card to look closer.
          </p>
        </div>
        <div className="js-reveal mt-6">
          <CommunityWall items={gallery} total={wallTotal} signedIn={Boolean(user)} onSignIn={onSignIn} onOpenAll={onOpenGallery} />
        </div>
      </section>

      {/* ── Live writing ─────────────────────────────────────────────── */}
      <section className="relative border-t border-white/[0.06] py-[clamp(56px,8vw,110px)]">
        <div className="mx-auto grid max-w-[1440px] items-center gap-10 px-[var(--gutter)] lg:grid-cols-2">
          <div className="js-reveal">
            <p className="label mb-3 text-white/50">Written for you, live</p>
            <h2 className="display text-[clamp(40px,5vw,78px)]">
              Your numbers, <span className="serif text-hug">in Huggy&apos;s words.</span>
            </h2>
            <p className="mt-5 max-w-[42ch] text-[17px] leading-snug text-white/65">
              Every figure comes straight from your public activity on the Hub. Then an open model adds the voice: a nickname, a friendly roast and a wild guess about your 2027.
            </p>
          </div>
          <div className="js-reveal">
            <LiveWriter />
          </div>
        </div>
      </section>

      {/* ── Cast ─────────────────────────────────────────────────────── */}
      <section className="relative border-t border-white/[0.06] py-[clamp(56px,8vw,110px)]">
        <div className="mx-auto max-w-[1440px] px-[var(--gutter)]">
          <div className="js-reveal mb-8 flex flex-wrap items-end justify-between gap-6">
            <div>
              <p className="label mb-3 text-white/50">Meet the cast</p>
              <h2 className="display text-[clamp(40px,5vw,78px)]">
                Which Huggy <span className="serif text-hug">are you?</span>
              </h2>
            </div>
            <p className="max-w-[36ch] text-[17px] leading-snug text-white/65">
              Your year decides who shows up in your story. Your persona is the one that matches what you built most.
            </p>
          </div>
          <CastShelf />
        </div>
      </section>

      <footer className="border-t border-white/[0.06] px-[var(--gutter)] py-8">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-4 text-sm text-white/50">
          <span className="max-w-[60ch]">
            <b className="text-white/80">This is a personal project for the community. It is not affiliated with, sponsored or endorsed by Hugging Face.</b> Made with your public activity on the Hub. Times are in your time zone.
          </span>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px]">
              Something wrong, or an idea?
              <a href={DISCUSSIONS_URL} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 py-1 text-white/75 underline underline-offset-4 hover:text-white">
                <HfLogo size={15} /> Discussions
              </a>
              or
              <a href={ISSUES_URL} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 py-1 text-white/75 underline underline-offset-4 hover:text-white">
                <GitHubMark size={14} /> GitHub issues
              </a>
            </span>
            <button type="button" onClick={onPrivacy} className="py-1 underline underline-offset-4 hover:text-white">
              Privacy and your data
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
