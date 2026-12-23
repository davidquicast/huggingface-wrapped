"use client";

import gsap from "gsap";
import { useGSAP } from "@gsap/react";
import { useMemo, useRef, type CSSProperties } from "react";
import { HUGGIES, formatLanguageLabel, huggyById, personaVibe, selectPersonaHuggy, type HuggyAsset } from "@/domain/huggy-catalog";
import { canGuessHit, rankHits } from "@/domain/hits";
import type { StoryChapter, WrappedReport } from "@/domain/types";
import { HUG, INK, PALETTES, type Palette } from "@/design/tokens";
import { Typewriter } from "@/components/ui/motion";
import { HuggyImg } from "@/components/ui/primitives";
import { chapterTitle, FitText, Topo, middleCut, useTerrain } from "./kit";
import { hashString, seededShuffle } from "./topo";
import { calmMotion } from "@/lib/perf/lite";

gsap.registerPlugin(useGSAP);

/** Longest any transition may last. Each family ends a little earlier. */
export const INTERLUDE_MS = 3600;

/**
 * Six transition families. The order is shuffled per person (seeded by the
 * handle) and walked chapter by chapter, so two people get different
 * sequences, the same person always gets the same one, and two transitions
 * in a row are never the same family.
 */
export const TRANSITIONS = ["iris", "wipe", "deck", "contour", "counter", "pass"] as const;
/** When a scene starts to leave (s): everything is in by 2, the rest is time to read. A tap skips it. */
const EXIT_AT = 4;

/** When each family brings its headline in (s); the subtitle starts typing after it. */
const HEADLINE_AT: Record<(typeof TRANSITIONS)[number], number> = { iris: 0.45, wipe: 0.7, deck: 1.35, contour: 0.7, counter: 1.2, pass: 1.0 };
export type TransitionFamily = (typeof TRANSITIONS)[number];

export function transitionFor(handle: string, chapterIndex: number): TransitionFamily {
  const order = seededShuffle(TRANSITIONS, hashString(`transitions:${handle.toLowerCase()}`));
  return order[(Math.max(0, chapterIndex - 1) + order.length) % order.length]!;
}

interface Script {
  headline: string;
  accent: string;
  line?: string;
  huggy: HuggyAsset;
  silhouette?: boolean;
  /** The person's own words/names: repos, tags, months, builders. */
  reel: string[];
  /**
   * The number the odometer rolls to. `plain`: print it as is (e.g. a year), no
   * thousands separator. `atLeast`: the report only keeps the top ones, so say "8+".
   */
  stat?: { value: number; label: string; plain?: boolean; atLeast?: boolean };
}

export function scriptFor(report: WrappedReport, chapter: StoryChapter): Script {
  const a = report.analytics;
  const n = report.narrative;
  const h = huggyById(chapter.huggy);
  const all = [...a.highlights.topModels, ...a.highlights.topDatasets, ...a.highlights.topSpaces];
  const repos = [...all, ...a.highlights.maintainedRepos].map((r) => r.name);
  const made = a.created2026.total.value || a.maintained2026.total.value;
  switch (chapter.kind) {
    case "creations":
      if (made === 0) return { headline: "A quiet year", accent: "for new repos.", huggy: h, reel: [], stat: { value: 0, label: "new repos in 2026" } };
      return {
        headline: "First, the things",
        accent: report.subjectType === "organization" ? "they made." : "you made.",
        line: made === 1 ? "Just the one, and it counts." : `${made.toLocaleString("en-US")} of them, to be exact.`,
        huggy: h,
        reel: repos,
        stat: { value: made, label: `${a.created2026.total.value ? (made === 1 ? "new repo" : "new repos") : made === 1 ? "repo kept alive" : "repos kept alive"} in 2026` },
      };
    case "spotlight": {
      const n = rankHits(a).length;
      const base = { headline: "One of them", accent: "stood out.", huggy: h };
      // The next slide asks which one: nothing here may name a repo or give its numbers.
      if (canGuessHit(a)) return { ...base, line: "Guess which one.", reel: ["No peeking", `${n} contenders`, "One winner"], stat: { value: n, label: "contenders, one winner" } };
      return { ...base, reel: repos };
    }
    case "stack": {
      const langs = a.ecosystem.languagesTotal ?? a.ecosystem.languages.length;
      const t = a.ecosystem.topTasks[0];
      return {
        headline: "What was it all",
        accent: "made of?",
        line: a.ecosystem.modalityFocus ? `Spoiler: a lot of ${a.ecosystem.modalityFocus.toLowerCase()}.` : undefined,
        huggy: h,
        reel: [...a.ecosystem.topTasks.map((x) => x.tag), ...a.ecosystem.topLibraries.map((l) => l.name), ...a.ecosystem.languages.map((l) => formatLanguageLabel(l.code))],
        stat: langs > 1 ? { value: langs, label: report.subjectType === "organization" ? "languages their repos speak" : "languages your repos speak", atLeast: a.ecosystem.languagesTotal === undefined && langs >= 8 } : t ? { value: t.count, label: `${t.count === 1 ? "repo" : "repos"} doing ${t.tag.replace(/-/g, " ")}` } : undefined,
      };
    }
    case "rhythm":
      return {
        headline: "Now,",
        accent: "when did it happen?",
        line: a.temporal.chronotype ? `Busiest from ${a.temporal.chronotype.windowLabel.replace(/\s*[\u2012-\u2015]\s*/, " to ")}.` : undefined,
        huggy: h,
        // The next slide asks for the month: only words that cannot be the answer.
        reel: ["Mornings", "Afternoons", "Evenings", "Late nights", "Weekdays", "Weekends"],
        stat: a.temporal.busiestMonth ? { value: a.temporal.busiestMonth.count, label: `${a.temporal.busiestMonth.count === 1 ? "thing" : "things"} that happened in ${report.subjectType === "organization" ? "their" : "your"} busiest month` } : undefined,
      };
    case "community": {
      const isOrg = report.subjectType === "organization";
      const likes = isOrg ? a.engagement.likesOn2026Repos.value : (a.engagement.likesGiven2026.value ?? 0);
      return {
        headline: isOrg ? "People noticed." : "You didn't just build.",
        accent: isOrg ? "They cheered." : "You cheered.",
        line: n.playfulNote,
        huggy: h,
        reel: a.ecosystem.topCreatorsLiked.map((c) => `@${c.author}`),
        stat: { value: likes, label: isOrg ? "likes on new repos" : "likes handed out" },
      };
    }
    case "papers":
      return {
        headline: report.subjectType === "organization" ? "They also" : "You also",
        accent: "wrote it down.",
        huggy: h,
        reel: a.highlights.papers.map((p) => p.title),
        stat: { value: a.papers2026.value, label: a.papers2026.value === 1 ? "paper on the Hub" : "papers on the Hub" },
      };
    case "discovery":
      return { headline: "Huggy found", accent: "something.", line: "Reading between your commits…", huggy: HUGGIES.explorer, reel: repos };
    case "persona":
      return {
        headline: "So who were you",
        accent: "in 2026?",
        line: "Drumroll, please.",
        huggy: h,
        silhouette: true,
        reel: n.superpowers ?? [],
        stat: { value: a.temporal.activeMonthsCount, label: a.temporal.activeMonthsCount === 1 ? "active month to judge from" : "active months to judge from" },
      };
    case "ahead":
      return {
        headline: "And next?",
        accent: "Hello, 2027.",
        line: "One last look ahead.",
        huggy: h,
        // The prediction itself belongs to the next slide.
        reel: ["A clean page", "New ideas", "Old habits", "2027"],
      };
    case "finale": {
      const persona = selectPersonaHuggy(report.profile, a);
      const vibe = personaVibe(n.archetypeTitle, persona);
      return { headline: report.subjectType === "organization" ? "Their whole year," : "Your whole year,", accent: "on one card.", huggy: HUGGIES.partyPopper, reel: [persona.name, ...(vibe ? [vibe] : []), `@${report.profile.handle}`, "#HFWrapped2026"], stat: { value: 2026, label: "a year of building, wrapped", plain: true } };
    }
    case "voice": {
      const so = a.social2026;
      const articles = so?.articles?.length ?? 0;
      const posts = so?.postsWritten ?? 0;
      const up = so?.upvotesGiven;
      const upvotes = up ? (up.paper ?? 0) + (up.article ?? 0) + (up.collection ?? 0) : 0;
      const wrote = articles + posts;
      const isOrg = report.subjectType === "organization";
      return {
        headline: isOrg ? "They didn't stay quiet." : "You didn't stay quiet.",
        accent: isOrg ? "They spoke up." : "You spoke up.",
        line: wrote > 0 ? [articles ? `${articles} ${articles === 1 ? "article" : "articles"}` : "", posts ? `${posts} ${posts === 1 ? "post" : "posts"}` : ""].filter(Boolean).join(", ") + "." : upvotes > 0 ? (isOrg ? "And they upvoted what deserved it." : "And you upvoted what deserved it.") : undefined,
        huggy: h,
        reel: [...(so?.articles ?? []).map((x) => x.title), "#posts", "#upvotes", "#collections"],
        stat: wrote > 0 ? { value: wrote, label: isOrg ? (wrote === 1 ? "piece written for the Hub" : "pieces written for the Hub") : wrote === 1 ? "thing you wrote for the Hub" : "things you wrote for the Hub" } : upvotes > 0 ? { value: upvotes, label: "upvotes handed out" } : undefined,
      };
    }
    case "crew": {
      const shipped = a.social2026?.contributorsTotal ?? a.social2026?.contributors.length ?? 0;
      return {
        headline: "It takes",
        accent: "a crew.",
        line: `${shipped} ${shipped === 1 ? "person" : "people"} seen shipping for @${report.profile.handle}.`,
        huggy: h,
        reel: (a.social2026?.contributors ?? []).map((c) => `@${c.user}`),
        stat: { value: shipped, label: shipped === 1 ? "person seen shipping in 2026" : "people seen shipping in 2026" },
      };
    }
    case "twin":
      return {
        headline: "Somewhere on the Hub,",
        accent: "someone like you.",
        line: "Same taste, same tools. Huggy went looking.",
        huggy: h,
        reel: [...a.ecosystem.topTasks.map((x) => x.tag), ...a.ecosystem.topLibraries.map((l) => l.name)],
      };
    default:
      return { headline: "", accent: "", huggy: h, reel: [] };
  }
}

const U = (n: number) => `calc(var(--u) * ${n})`;

function Headline({ s, p, label, className, style, align = "left", at = 0.45 }: { s: Script; p: Palette; label: string; className?: string; style?: CSSProperties; align?: "left" | "center"; at?: number }) {
  return (
    <div className={`js-icontent absolute ${className ?? ""}`} style={{ textAlign: align, ...style }}>
      <span className="js-num t-label block" style={{ color: p.accent, fontSize: U(3.2) }}>
        {label}
      </span>
      <h2 className="display mt-[calc(var(--u)*2.4)] leading-[0.95]" style={{ fontSize: U(11.5) }}>
        <span className="block overflow-hidden pb-[0.06em]">
          <FitText text={s.headline} max={11.5} min={8} lines={2} className="js-ih" />
        </span>
        <span className="block overflow-hidden pb-[0.1em]">
          <FitText text={s.accent} max={11.5} min={8} lines={2} className="js-ih serif font-normal" style={{ color: p.accent }} />
        </span>
      </h2>
      {s.line && (
        <p className="mt-[calc(var(--u)*3)] font-semibold leading-[1.35]" style={{ color: p.fgSoft, overflowWrap: "anywhere", textWrap: "balance", fontSize: U(Math.max(3.4, 4.8 * Math.min(1, Math.sqrt(64 / s.line.length)))) }}>
          <Typewriter text={s.line} delay={Math.round((at + 0.75) * 1000)} thinking={false} speed={1.5} />
        </p>
      )}
    </div>
  );
}

function Hug({ s, p, className, style }: { s: Script; p: Palette; className?: string; style?: CSSProperties }) {
  return (
    <div className={`js-ihuggy absolute ${className ?? ""}`} style={style}>
      <HuggyImg asset={s.huggy} className="w-full" style={s.silhouette ? (p.dark ? { filter: "brightness(0) invert(1)", opacity: 0.2 } : { filter: "brightness(0)", opacity: 0.88 }) : undefined} priority />
      {s.silhouette && (
        <span className="display absolute inset-0 grid place-items-center text-white" style={{ fontSize: U(16) }}>
          ?
        </span>
      )}
    </div>
  );
}

/**
 * A chapter as a playing card: band in the chapter's identity colour (its
 * palette's second accent), year, title. Same look wherever the chapter shows
 * up again, so the deck reads as "the chapters behind you".
 */
function ChapterFace({ chapter, isOrg, huggy, silhouette }: { chapter: StoryChapter; isOrg: boolean; huggy?: HuggyAsset; silhouette?: boolean }) {
  const q = PALETTES[chapter.palette];
  return (
    <div
      className="absolute inset-0 flex flex-col overflow-hidden rounded-[calc(var(--u)*4)] [backface-visibility:hidden]"
      style={{ background: q.bg, color: q.fg, boxShadow: `inset 0 0 0 1px ${q.line}, 0 22px 40px -22px rgba(0,0,0,.75)` }}
    >
      <div className="relative flex h-[46%] flex-col justify-between p-[calc(var(--u)*4)]" style={{ background: q.accent2, color: q.dark ? q.bg : "#FFFFFF" }}>
        <span className="font-bold leading-none" style={{ fontSize: U(3.2) }}>
          Hugging Face Wrapped
        </span>
        <span className="display leading-[0.8]" style={{ fontSize: U(17) }}>
          2026
        </span>
      </div>
      <div className="relative flex flex-1 flex-col justify-between p-[calc(var(--u)*4)]">
        <span className="display leading-[0.95]" style={{ fontSize: U(6.4) }}>
          {chapterTitle(chapter.kind, isOrg)}
        </span>
        {huggy && (
          <div className="absolute bottom-[calc(var(--u)*1)] right-[calc(var(--u)*1)] w-[56%]">
            <HuggyImg asset={huggy} className="w-full" style={silhouette ? (q.dark ? { filter: "brightness(0) invert(1)", opacity: 0.25 } : { filter: "brightness(0)", opacity: 0.85 }) : undefined} />
          </div>
        )}
      </div>
    </div>
  );
}

/** The back of every card in the deck: Hub yellow, the logo, the year. */
function CardBack() {
  return (
    <div
      className="absolute inset-0 flex flex-col items-center justify-between rounded-[calc(var(--u)*4)] p-[calc(var(--u)*4)] [backface-visibility:hidden]"
      style={{ background: HUG, color: INK, boxShadow: `inset 0 0 0 calc(var(--u) * 1.4) ${HUG}, inset 0 0 0 calc(var(--u) * 1.8) ${INK}, 0 22px 40px -22px rgba(0,0,0,.75)` }}
    >
      <span className="font-bold leading-none" style={{ fontSize: U(3.4) }}>Hugging Face</span>
      {/* eslint-disable-next-line @next/next/no-img-element -- static brand mark */}
      <img src="/images/huggies/hf-logo.png" alt="" className="w-[46%] select-none" draggable={false} />
      <span className="font-bold leading-none" style={{ fontSize: U(3.4) }}>Wrapped 2026</span>
    </div>
  );
}

/** Digits rolling like a mechanical counter. Non-digits stay put. */
function Odometer({ text, sizeU }: { text: string; sizeU: number }) {
  return (
    <span className="display inline-flex leading-none tnum" style={{ fontSize: U(sizeU), height: "1em" }} aria-label={text}>
      {text.split("").map((ch, i) =>
        /\d/.test(ch) ? (
          <span key={i} className="relative inline-block h-[1em] overflow-hidden">
            <span className="js-odo block" data-d={ch}>
              {Array.from({ length: 20 }, (_, k) => (
                <span key={k} className="block h-[1em] leading-none">
                  {k % 10}
                </span>
              ))}
            </span>
          </span>
        ) : (
          <span key={i} className="inline-block leading-none">
            {ch}
          </span>
        ),
      )}
    </span>
  );
}

function odoText(v: number): string {
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  if (v >= 100_000) return `${Math.round(v / 1000)}K`;
  return v.toLocaleString("en-US");
}

/**
 * The short animated scene between two chapters, in the next chapter's
 * colours, starring the person's own repos/tags/months and their Huggy.
 * Tap or → skips it (handled by the player).
 */
export function Interlude({
  report,
  chapter,
  number,
  family = "iris",
  seen = [],
  onDone,
}: {
  report: WrappedReport;
  chapter: StoryChapter;
  number: number;
  family?: TransitionFamily;
  /** Chapters already watched, oldest first. The last one paints the cover. */
  seen?: StoryChapter[];
  onDone: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const p = PALETTES[chapter.palette];
  const prev = seen.length ? PALETTES[seen[seen.length - 1]!.palette] : p;
  // The deck: the chapters you've seen, most recent last, each in its own colours.
  const deck = seen.slice(-4).map((c) => ({ c, n: seen.indexOf(c) }));
  const s = useMemo(() => scriptFor(report, chapter), [report, chapter]);
  const terrain = useTerrain();
  const reel = useMemo(() => {
    const base = Array.from(new Set(s.reel.filter(Boolean))).slice(0, 10);
    return base.length ? base : [`@${report.profile.handle}`, "2026"];
  }, [s.reel, report.profile.handle]);
  const statText = s.stat ? (s.stat.plain ? String(s.stat.value) : `${odoText(s.stat.value)}${s.stat.atLeast ? "+" : ""}`) : "2026";

  useGSAP(
    () => {
      const reduce = calmMotion();
      if (reduce) {
        const t = window.setTimeout(onDone, 1900);
        return () => window.clearTimeout(t);
      }
      const tl = gsap.timeline({ defaults: { ease: "power4.out" }, onComplete: onDone });
      const exitAt = EXIT_AT;
      const exit = () => {
        tl.to(".js-icontent, .js-deco", { opacity: 0, y: "-3%", duration: 0.4, ease: "power2.in" }, exitAt);
        if (ref.current?.querySelector(".js-ihuggy")) tl.to(".js-ihuggy", { opacity: 0, scale: 0.85, duration: 0.4, ease: "power2.in" }, exitAt);
      };
      const headlineIn = (at: number) => {
        tl.from(".js-num", { opacity: 0, x: -12, duration: 0.5 }, at).from(".js-ih", { yPercent: 110, duration: 0.8, stagger: 0.1 }, at + 0.05);
      };

      switch (family) {
        case "iris": {
          tl.fromTo(".js-bg", { clipPath: "circle(0% at 50% 55%)" }, { clipPath: "circle(150% at 50% 55%)", duration: 0.75, ease: "power3.inOut" });
          tl.from(".js-reel-row", { xPercent: (i) => (i % 2 ? 30 : -30), opacity: 0, duration: 1.2, stagger: 0.08 }, 0.3);
          gsap.to(".js-reel-row", { xPercent: (i) => (i % 2 ? -12 : 12), duration: EXIT_AT + 0.6, ease: "none" });
          headlineIn(0.45);
          tl.fromTo(".js-ihuggy", { x: "-140%", y: "40%", rotate: -40, scale: 0.5 }, { x: "0%", y: "0%", rotate: 0, scale: 1, duration: 1.1, ease: "back.out(1.4)" }, 0.45);
          break;
        }
        case "wipe": {
          tl.fromTo(".js-band", { xPercent: (i) => (i % 2 ? 101 : -101) }, { xPercent: 0, duration: 0.6, stagger: 0.06, ease: "power3.inOut" }, 0);
          gsap.fromTo(".js-band-text", { xPercent: (i) => (i % 2 ? 8 : -28) }, { xPercent: (i) => (i % 2 ? -28 : 8), duration: EXIT_AT + 0.6, ease: "none" });
          tl.fromTo(".js-ih", { clipPath: "inset(0 100% 0 0)" }, { clipPath: "inset(0 0% 0 0)", duration: 0.7, stagger: 0.12, ease: "power3.inOut" }, 0.7);
          tl.from(".js-num", { opacity: 0, duration: 0.4 }, 0.65);
          tl.from(".js-ihuggy", { yPercent: 110, rotate: 12, duration: 0.9, ease: "back.out(1.5)" }, 0.9);
          break;
        }
        case "deck": {
          tl.fromTo(".js-bg", { clipPath: "inset(50% 0 50% 0)" }, { clipPath: "inset(0% 0 0% 0)", duration: 0.55, ease: "power3.inOut" });
          // Seen chapters land first (oldest at the back), then the new card arrives face down and flips.
          tl.from(".js-card", { y: "150%", rotate: (i) => -18 + i * 6, duration: 0.8, stagger: 0.07, ease: "power3.out" }, 0.15);
          tl.from(".js-hero-card", { y: "150%", rotate: 14, duration: 0.8, ease: "power3.out" }, 0.15 + deck.length * 0.07);
          tl.to(".js-hero-flip", { rotateY: 180, duration: 0.75, ease: "back.out(1.2)" }, 1.05);
          tl.to(".js-card", { x: (i) => `${-6 - (deck.length - 1 - i) * 2}%`, y: "4%", scale: 0.94, duration: 0.6, ease: "power2.out" }, 1.1);
          headlineIn(1.35);
          break;
        }
        case "contour": {
          tl.fromTo(".js-bg", { clipPath: "inset(100% 0 0 0)" }, { clipPath: "inset(0% 0 0 0)", duration: 0.6, ease: "power3.inOut" });
          tl.fromTo(".js-deco .js-topo-line", { strokeDasharray: 1, strokeDashoffset: 1 }, { strokeDashoffset: 0, duration: 1.6, stagger: 0.06, ease: "power2.inOut" }, 0.25);
          headlineIn(0.7);
          tl.from(".js-ihuggy", { y: "30%", opacity: 0, duration: 0.9, ease: "back.out(1.6)" }, 1.0);
          tl.from(".js-pin", { scale: 0, duration: 0.5, ease: "back.out(2.5)" }, 1.5);
          break;
        }
        case "counter": {
          tl.fromTo(".js-bg", { clipPath: "inset(0 0 100% 0)" }, { clipPath: "inset(0 0 0% 0)", duration: 0.55, ease: "power3.inOut" });
          const cols = gsap.utils.toArray<HTMLElement>(".js-odo");
          cols.forEach((el, i) => {
            const d = Number(el.dataset.d ?? 0);
            tl.fromTo(el, { yPercent: 0 }, { yPercent: (-(10 + d) / 20) * 100, duration: 1.3 + (cols.length - i) * 0.12, ease: "power3.out" }, 0.3);
          });
          tl.from(".js-odo-label", { opacity: 0, y: 8, duration: 0.5 }, 1.2);
          headlineIn(1.2);
          tl.from(".js-ihuggy", { scale: 0, rotate: -30, duration: 0.7, ease: "back.out(2)" }, 1.5);
          break;
        }
        case "pass": {
          const st = { x: -20 };
          const bg = ref.current?.querySelector<HTMLElement>(".js-bg");
          tl.to(
            st,
            {
              x: 135,
              duration: 1.25,
              ease: "power1.inOut",
              onUpdate: () => {
                if (bg) bg.style.clipPath = `polygon(0 0, ${st.x}% 0, ${st.x - 18}% 100%, 0 100%)`;
              },
            },
            0,
          );
          tl.fromTo(".js-ihuggy", { x: "-190%", rotate: -12 }, { x: "0%", rotate: 0, duration: 1.25, ease: "power1.inOut" }, 0);
          tl.to(".js-ihuggy", { y: "-10%", duration: 0.16, yoyo: true, repeat: 7, ease: "sine.inOut" }, 0);
          tl.from(".js-chip", { scale: 0, opacity: 0, duration: 0.45, stagger: 0.07, ease: "back.out(2.2)" }, 0.35);
          headlineIn(1.0);
          break;
        }
      }
      exit();
      tl.to({}, { duration: 0.01 }, EXIT_AT + 0.45);
    },
    { scope: ref },
  );

  // Initial clip of the new colour = the first frame of each family's reveal, so
  // nothing (not even one frame) shows before the timeline takes over.
  const startClip: Record<TransitionFamily, string | undefined> = {
    iris: "circle(0% at 50% 55%)",
    wipe: undefined,
    deck: "inset(50% 0 50% 0)",
    contour: "inset(100% 0 0 0)",
    counter: "inset(0 0 100% 0)",
    pass: "polygon(0 0, -20% 0, -38% 100%, 0 100%)",
  };
  const bgStyle: CSSProperties = { background: p.bg, clipPath: startClip[family] };

  return (
    <div ref={ref} className="slide z-30 overflow-hidden" style={{ color: p.fg, background: prev.bg }} aria-hidden data-interlude={family}>
      {/* Cover: the colour of the chapter you just left. Opaque from the first
          painted frame, so the next slide never shows before its interlude. */}
      <div className="absolute inset-0" style={{ background: prev.bg }} />
      {family === "wipe" ? (
        <div className="js-bg absolute inset-0 flex flex-col">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="js-band relative flex-1 overflow-hidden" style={{ background: i % 2 ? p.surface : p.bg }}>
              <div className="js-band-text display absolute inset-y-0 left-0 flex items-center gap-[calc(var(--u)*5)] whitespace-nowrap" style={{ fontSize: U(12), opacity: 0.1 }}>
                {[0, 1, 2].map((k) => (
                  <span key={k} className={k % 2 ? "serif font-normal" : ""}>
                    {reel[(i + k) % reel.length]}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="js-bg absolute inset-0" style={bgStyle} />
      )}

      {family === "iris" && (
        <div className="js-deco absolute inset-0 flex -rotate-[8deg] scale-125 flex-col justify-center gap-[calc(var(--u)*3)] opacity-[0.12]">
          {[0, 1, 2, 3, 4, 5, 6].map((row) => (
            <div key={row} className="js-reel-row display flex gap-[calc(var(--u)*5)] whitespace-nowrap" style={{ fontSize: U(11) }}>
              {Array.from({ length: 4 }).map((_, k) => (
                <span key={k} className={k % 2 ? "serif font-normal" : ""}>
                  {reel[(row * 3 + k) % reel.length]}
                </span>
              ))}
            </div>
          ))}
        </div>
      )}

      {family === "contour" && (
        <div className="js-deco absolute inset-0">
          <Topo seed={`interlude:${report.profile.handle}:${number}`} heights={terrain} ink={p.fg} opacity={0.3} drift={false} draw />
          <div className="js-pin absolute bottom-[calc(var(--u)*66)] left-[calc(var(--u)*8)] flex items-center gap-[calc(var(--u)*1.6)]">
            <span className="block h-[calc(var(--u)*2.4)] w-[calc(var(--u)*2.4)] rotate-45" style={{ background: p.accent }} />
            <span className="font-bold leading-none" style={{ color: p.fgSoft, fontSize: U(3.8) }}>
              {reel.find((w) => w.length <= 32) ?? middleCut(reel[0]!, 32)}
            </span>
          </div>
        </div>
      )}

      {family === "deck" && (
        <div className="js-deco absolute inset-x-0 top-[calc(var(--u)*15)] h-[calc(var(--u)*80)]" style={{ perspective: "1200px" }}>
          {/* Chapters already seen, fanned behind: each keeps its own colours and title. */}
          {deck.map(({ c }, i) => {
            const back = deck.length - i; // 1 = most recent
            return (
              <div
                key={c.id}
                className="js-card absolute left-1/2 top-0 h-full w-[calc(var(--u)*52)]"
                style={{ marginLeft: U(-26), transform: `translateX(${-back * 11}%) rotate(${-back * 5}deg)`, zIndex: 10 - back }}
              >
                <ChapterFace chapter={c} isOrg={report.subjectType === "organization"} />
              </div>
            );
          })}
          {/* The new chapter arrives face down and flips. */}
          <div className="js-hero-card absolute left-1/2 top-0 h-full w-[calc(var(--u)*52)]" style={{ marginLeft: U(-26), transform: "translateX(8%) rotate(3deg)", zIndex: 20 }}>
            <div className="js-hero-flip relative h-full w-full" style={{ transformStyle: "preserve-3d" }}>
              <CardBack />
              <div className="absolute inset-0 [backface-visibility:hidden] [transform:rotateY(180deg)]">
                <ChapterFace chapter={chapter} isOrg={report.subjectType === "organization"} huggy={s.huggy} silhouette={s.silhouette} />
              </div>
            </div>
          </div>
        </div>
      )}

      {family === "pass" && (
        <div className="js-deco absolute inset-x-[calc(var(--u)*7)] top-[calc(var(--u)*22)] flex flex-wrap gap-[calc(var(--u)*2)]">
          {reel.slice(0, 5).map((w, i) => (
            <span
              key={w}
              className="js-chip t-sm rounded-full px-[calc(var(--u)*3)] py-[calc(var(--u)*1.4)] max-w-full font-semibold [overflow-wrap:anywhere]"
              style={{ background: i === 0 ? p.accent : p.surface, color: i === 0 ? p.onAccent : p.fg, boxShadow: `inset 0 0 0 1px ${p.line}` }}
            >
              {middleCut(w, 64)}
            </span>
          ))}
        </div>
      )}

      {family === "counter" && (
        <div className="js-deco absolute inset-x-[calc(var(--u)*8)] top-[calc(var(--u)*22)]">
          <Odometer text={statText} sizeU={Math.min(34, 80 / Math.max(1, statText.length * 0.56))} />
          <p className="js-odo-label mt-[calc(var(--u)*3)] font-bold leading-[1.2]" style={{ color: p.fgSoft, fontSize: U(4.6) }}>
            {s.stat?.label ?? "a whole year on the Hub"}
          </p>
        </div>
      )}

      {/* Headline + Huggy, placed per family */}
      {family === "iris" && (
        <>
          <Headline s={s} p={p} label={chapterTitle(chapter.kind, report.subjectType === "organization")} at={HEADLINE_AT[family]} className="inset-x-[calc(var(--u)*8)] top-[30%]" />
          <Hug s={s} p={p} className="bottom-[calc(var(--u)*5)] right-[calc(var(--u)*5)] w-[calc(var(--u)*52)]" />
        </>
      )}
      {family === "wipe" && (
        <>
          <div className="js-icontent absolute inset-x-0 top-[30%] h-[calc(var(--u)*64)]" style={{ background: p.bg }} />
          <Headline s={s} p={p} label={chapterTitle(chapter.kind, report.subjectType === "organization")} at={HEADLINE_AT[family]} className="inset-x-[calc(var(--u)*8)] top-[calc(30%+var(--u)*6)]" />
          <Hug s={s} p={p} className="bottom-0 right-[calc(var(--u)*4)] w-[calc(var(--u)*50)]" />
        </>
      )}
      {family === "deck" && <Headline s={s} p={p} label={chapterTitle(chapter.kind, report.subjectType === "organization")} at={HEADLINE_AT[family]} className="inset-x-[calc(var(--u)*8)] bottom-[calc(var(--u)*12)]" align="center" />}
      {family === "contour" && (
        <>
          <Headline s={s} p={p} label={chapterTitle(chapter.kind, report.subjectType === "organization")} at={HEADLINE_AT[family]} className="inset-x-[calc(var(--u)*8)] top-[calc(var(--u)*24)]" />
          <Hug s={s} p={p} className="bottom-[calc(var(--u)*5)] right-[calc(var(--u)*5)] w-[calc(var(--u)*54)]" />
        </>
      )}
      {family === "counter" && (
        <>
          <Headline s={s} p={p} label={chapterTitle(chapter.kind, report.subjectType === "organization")} at={HEADLINE_AT[family]} className="inset-x-[calc(var(--u)*8)] top-[calc(var(--u)*72)]" />
          <Hug s={s} p={p} className="bottom-[calc(var(--u)*5)] right-[calc(var(--u)*5)] w-[calc(var(--u)*46)]" />
        </>
      )}
      {family === "pass" && (
        <>
          <Headline s={s} p={p} label={chapterTitle(chapter.kind, report.subjectType === "organization")} at={HEADLINE_AT[family]} className="inset-x-[calc(var(--u)*8)] top-[calc(var(--u)*76)]" />
          <Hug s={s} p={p} className="bottom-[calc(var(--u)*5)] right-[calc(var(--u)*5)] w-[calc(var(--u)*46)]" />
        </>
      )}
    </div>
  );
}
