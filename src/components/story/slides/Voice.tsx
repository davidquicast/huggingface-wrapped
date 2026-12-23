"use client";

import gsap from "gsap";
import { useGSAP } from "@gsap/react";
import { ArrowUpRight } from "lucide-react";
import { useRef } from "react";
import type { HubIconKey } from "@/design/hub-icons";
import { huggyById } from "@/domain/huggy-catalog";
import { CountUp } from "@/components/ui/motion";
import { FitColumn, FitText, SoftBreak } from "../fit";
import { Extruded } from "../iso";
import { HubGlyph, Kicker, SlideShell, shortDate } from "../kit";
import { HuggyFill, linesAt } from "./fill";
import type { SlideProps } from "./types";

gsap.registerPlugin(useGSAP);

interface Tile {
  icon: HubIconKey;
  value: number;
  label: string;
  meta?: string;
}

/**
 * Your voice on the Hub: what you wrote (articles, posts) and what you
 * amplified (upvotes by target, collections). Every block is optional and
 * only drawn when the data exists.
 */
export function VoiceSlide({ report, chapter, palette, active }: SlideProps) {
  const ref = useRef<HTMLDivElement>(null);
  const a = report.analytics;
  const so = a.social2026;
  const isOrg = report.subjectType === "organization";
  const huggy = huggyById(chapter.huggy);

  const articles = (so?.articles ?? []).filter((x) => x && x.title).slice().sort((x, y) => (y.publishedAt ?? "").localeCompare(x.publishedAt ?? ""));
  const posts = so?.postsWritten ?? 0;
  const up = { paper: so?.upvotesGiven?.paper ?? 0, article: so?.upvotesGiven?.article ?? 0, collection: so?.upvotesGiven?.collection ?? 0 };
  const upvotes = up.paper + up.article + up.collection;
  const curated = a.collections2026?.value ?? 0;
  const collections = curated > 0 ? curated : (so?.collectionsTouched ?? 0);
  const wrote = articles.length + posts;

  const tiles: Tile[] = ([
    articles.length > 0 && { icon: "article" as const, value: articles.length, label: articles.length === 1 ? "article" : "articles" },
    posts > 0 && {
      icon: "post" as const,
      value: posts,
      // An org's feed lists posts written by its members (from their own accounts).
      label: isOrg ? (posts === 1 ? "post by a member" : "posts by members") : posts === 1 ? "post" : "posts",
      meta: so?.totalPostsAllTime && so.totalPostsAllTime > posts ? `${so.totalPostsAllTime.toLocaleString("en-US")} all-time` : undefined,
    },
    upvotes > 0 && { icon: "upvote" as const, value: upvotes, label: upvotes === 1 ? "upvote" : "upvotes" },
    collections > 0 && { icon: "collection" as const, value: collections, label: collections === 1 ? "collection" : "collections", meta: "updated" },
  ] as Array<Tile | false>).filter((t): t is Tile => !!t);

  const targets = (
    [
      { k: "paper" as const, n: up.paper, label: up.paper === 1 ? "paper" : "papers", color: "#F97316" },
      { k: "article" as const, n: up.article, label: up.article === 1 ? "article" : "articles", color: "#3B82F6" },
      { k: "collection" as const, n: up.collection, label: up.collection === 1 ? "collection" : "collections", color: "#9CA3AF" },
    ] satisfies Array<{ k: HubIconKey; n: number; label: string; color: string }>
  ).filter((t) => t.n > 0);

  const who = isOrg ? report.profile.displayName || `@${report.profile.handle}` : "You";
  // Titles are always shown whole: as many articles as fit, then how many more there are.
  const compact = articles.length >= 2 && tiles.length >= 3;
  const room = 110 - (tiles.length ? (compact ? 31 : 38) : 0) - (targets.length ? 19 : 0) - (isOrg ? Math.max(0, linesAt(who, 86, 13, "black") - 1) * 12 : 0);
  const big = articles.length === 1;
  const shown: typeof articles = [];
  let used = 11;
  for (const ar of articles) {
    const h = big ? 0 : linesAt(ar.title, 70, 3.5) * 4.3 + 10.4;
    if (shown.length >= 4 || used + h > room) break;
    used += h;
    shown.push(ar);
  }
  if (!shown.length && articles[0]) shown.push(articles[0]);
  const more = articles.length - shown.length;

  const verb = wrote > 0 ? "spoke up." : upvotes > 0 ? "amplified others." : "kept collecting.";

  const closing =
    wrote > 0 ? "Open source is code and the conversation around it." : upvotes > 0 ? "Every upvote helps someone else find good work." : "A good collection helps someone else find good work.";

  useGSAP(
    () => {
      if (!active) return;
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        const tl = gsap.timeline({ defaults: { ease: "power4.out" } });
        tl.from(".js-kicker", { x: -20, opacity: 0, duration: 0.6 })
          .from(".js-big", { yPercent: 40, opacity: 0, duration: 0.9 }, 0.1)
          .from(".js-tile", { y: 40, opacity: 0, rotate: (i) => (i % 2 ? 6 : -6), stagger: 0.09, duration: 0.8, ease: "back.out(1.6)" }, 0.3);
        if (ref.current?.querySelector(".js-article")) tl.from(".js-article", { x: -24, opacity: 0, stagger: 0.1, duration: 0.6 }, 0.8);
        if (ref.current?.querySelector(".js-seg")) tl.from(".js-seg", { scaleX: 0, transformOrigin: "left", stagger: 0.12, duration: 0.7 }, 1.0);
        tl.from(".js-voice-huggy", { y: "40%", opacity: 0, duration: 0.9, ease: "back.out(1.6)" }, 0.7);
      });
      return () => mm.revert();
    },
    { scope: ref, dependencies: [active] },
  );

  return (
    <SlideShell palette={palette}>
      <div ref={ref} className="relative h-full">
        <FitColumn fitKey={report.id}>
          <Kicker>{isOrg ? "Out loud on the Hub" : "Your voice on the Hub"}</Kicker>
          <h3 className="js-big display t-xl mt-[calc(var(--u)*3)] leading-[0.92]">
            {isOrg ? <FitText text={who} max={13} min={8} lines={2} style={{ lineHeight: 0.95 }} /> : `${who} `}
            <span className="serif font-normal" style={{ color: palette.accentText }}>
              {verb}
            </span>
          </h3>

          {/* 3D official icons, one per kind of voice */}
          {tiles.length > 0 && (
            <div className="mt-[calc(var(--u)*4)] grid shrink-0 gap-[calc(var(--u)*2)]" style={{ gridTemplateColumns: `repeat(${tiles.length}, minmax(0, 1fr))` }}>
              {tiles.map((t) => {
                const col = (86 - (tiles.length - 1) * 2) / tiles.length;
                const chars = t.value.toLocaleString("en-US").length;
                return (
                  <div
                    key={t.icon}
                    className={`js-tile flex items-center rounded-[calc(var(--u)*3)] ${tiles.length <= 2 ? "gap-[calc(var(--u)*3)] px-[calc(var(--u)*4)] py-[calc(var(--u)*4)] text-left" : `flex-col px-[calc(var(--u)*1)] text-center ${compact ? "py-[calc(var(--u)*2)]" : "pb-[calc(var(--u)*2.4)] pt-[calc(var(--u)*3)]"}`}`}
                    style={{ background: palette.surface, boxShadow: `inset 0 0 0 1px ${palette.line}` }}
                  >
                    <Extruded icon={t.icon} size={tiles.length === 1 ? 20 : compact ? 9 : tiles.length >= 4 ? 10 : 12} />
                    <div className="min-w-0">
                      <p className={`display leading-none ${tiles.length > 2 ? (compact ? "mt-[calc(var(--u)*1)]" : "mt-[calc(var(--u)*1.8)]") : ""}`} style={{ fontSize: `calc(var(--u) * ${Math.min(tiles.length === 1 ? 18 : 9, (col - (tiles.length === 1 ? 34 : tiles.length === 2 ? 23 : 5)) / (chars * 0.55))})` }}>
                        <CountUp value={t.value} active={active} delay={0.3} />
                      </p>
                      <p className={`${tiles.length === 1 ? "t-body" : "t-xs"} mt-[calc(var(--u)*0.8)] font-semibold leading-tight`}>{t.label}</p>
                      {t.meta && (
                        <p className="mt-[calc(var(--u)*0.4)] font-semibold leading-tight" style={{ color: "var(--soft)", fontSize: "calc(var(--u) * 2.8)" }}>
                          {t.meta}
                        </p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Upvotes by target */}
          {targets.length > 0 && (
            <div className="mt-[calc(var(--u)*4.5)] shrink-0">
              <p className="t-sm mb-[calc(var(--u)*1.8)] font-bold" style={{ color: "var(--soft)" }}>
                {isOrg ? "What they upvoted" : "What you upvoted"}
              </p>
              <div className="flex h-[calc(var(--u)*3.2)] w-full gap-[calc(var(--u)*0.8)] overflow-hidden rounded-full">
                {targets.map((t) => (
                  <span key={t.k} className="js-seg h-full min-w-[calc(var(--u)*1.4)]" style={{ flexGrow: t.n / upvotes, flexBasis: 0, background: t.color }} />
                ))}
              </div>
              <div className="t-xs mt-[calc(var(--u)*1.8)] flex flex-wrap gap-x-[calc(var(--u)*4)] gap-y-[calc(var(--u)*1)] font-semibold">
                {targets.map((t) => (
                  <span key={t.k} className="flex items-center gap-[calc(var(--u)*1.2)]">
                    <HubGlyph icon={t.k} size={3.6} color={t.color} />
                    {t.n.toLocaleString("en-US")} {t.label}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Articles: whole titles and links, newest first */}
          {shown.length > 0 && (
            <div className="mt-[calc(var(--u)*4.5)] shrink-0" data-interactive>
              <p className="t-sm mb-[calc(var(--u)*1.8)] flex justify-between font-bold" style={{ color: "var(--soft)" }}>
                <span>{articles.length === 1 ? "The article" : more > 0 ? "Latest articles" : "The articles"}</span>
                {more > 0 && <span className="js-article">+ {more.toLocaleString("en-US")} more</span>}
              </p>
              <div className="flex flex-col gap-[calc(var(--u)*1.4)]">
                {shown.map((ar) => (
                  <a
                    key={ar.slug || ar.link}
                    href={/^https:\/\/huggingface\.co\//.test(ar.link ?? "") ? ar.link : "https://huggingface.co/blog"}
                    target="_blank"
                    rel="noreferrer"
                    className="js-article group flex items-start gap-[calc(var(--u)*2.2)] rounded-[calc(var(--u)*2.4)] px-[calc(var(--u)*2.4)] py-[calc(var(--u)*2)] transition-colors"
                    style={{ background: palette.surface, boxShadow: `inset 0 0 0 1px ${palette.line}` }}
                  >
                    <span className="mt-[calc(var(--u)*0.4)]">
                      <HubGlyph icon="article" size={big ? 6 : 4.4} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-bold" style={{ fontSize: `calc(var(--u) * ${big ? 4.8 : 3.5})`, lineHeight: 1.22, overflowWrap: "anywhere" }}>
                        <SoftBreak text={ar.title} />
                      </span>
                      <span className="t-xs mt-[calc(var(--u)*0.8)] flex items-center gap-[calc(var(--u)*1.2)]" style={{ color: "var(--soft)" }}>
                        {shortDate(ar.publishedAt)}
                        {(ar.upvotes ?? 0) > 0 && (
                          <>
                            <span className="opacity-50">·</span>
                            <HubGlyph icon="upvote" size={2.8} />
                            {ar.upvotes.toLocaleString("en-US")}
                          </>
                        )}
                      </span>
                    </span>
                    <ArrowUpRight className="shrink-0 opacity-50 transition-opacity group-hover:opacity-100" size="1.1em" />
                  </a>
                ))}
              </div>
            </div>
          )}

          {/* The closing line and the Huggy share what is left. */}
          {articles.length > 0 || targets.length > 0 ? (
            <div className="mt-[calc(var(--u)*3)] flex min-h-[calc(var(--u)*20)] flex-1 items-stretch gap-[calc(var(--u)*3)]">
              <p className={`${used > 30 ? "t-sm" : "t-body"} min-w-0 flex-1 self-end pb-[calc(var(--u)*1)] font-semibold [text-wrap:balance]`} style={{ color: "var(--soft)" }}>
                {closing}
              </p>
              <div className="flex shrink-0" style={{ width: `calc(var(--u) * ${articles.length ? 34 : 50})` }}>
                <HuggyFill asset={huggy} className="js-voice-huggy" min={20} max={50} />
              </div>
            </div>
          ) : (
            <>
              <div className="mt-[calc(var(--u)*6)] flex min-h-0 flex-1">
                <HuggyFill asset={huggy} className="js-voice-huggy" min={30} max={80} align="center" />
              </div>
              <p className="t-body mt-[calc(var(--u)*3)] text-center font-semibold [text-wrap:balance]" style={{ color: "var(--soft)" }}>
                {closing}
              </p>
            </>
          )}
        </FitColumn>
      </div>
    </SlideShell>
  );
}
