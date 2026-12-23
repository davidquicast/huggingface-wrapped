"use client";

import gsap from "gsap";
import { useGSAP } from "@gsap/react";
import { useMemo, useRef, useState } from "react";
import { huggyById } from "@/domain/huggy-catalog";
import type { RepoKind } from "@/domain/types";
import { CountUp } from "@/components/ui/motion";
import { FitColumn, FitText, SoftBreak } from "../fit";
import { AiNote, HubGlyph, KIND_COLOR, KIND_LABEL, Kicker, ReceiptButton, ReceiptSheet, RepoGlyph, SlideShell, megaFontSize, repoUrl, shortDate, type ReceiptLine } from "../kit";
import { HuggyFill } from "./fill";
import type { SlideProps } from "./types";

gsap.registerPlugin(useGSAP);

const HEART = "#FF5C7A";

interface Row {
  key: string;
  label: string;
  href: string;
  n: number;
  kind?: RepoKind;
}

export function CommunitySlide({ report, chapter, palette, active }: SlideProps) {
  const ref = useRef<HTMLDivElement>(null);
  const a = report.analytics;
  const likes = a.engagement.likesGiven2026.value ?? 0;
  const byType = a.ecosystem.likesGivenByType;
  const huggy = huggyById(chapter.huggy);
  const isOrg = report.subjectType === "organization";
  const received = a.engagement.likesOn2026Repos.value;
  const note = report.narrative.communityNote;
  const total = isOrg ? received : likes;

  // People: who they backed. Organizations: which 2026 launches got the love.
  const rows = useMemo<Row[]>(() => {
    if (!isOrg) return a.ecosystem.topCreatorsLiked.slice(0, 5).map((c) => ({ key: c.author, label: `@${c.author}`, href: `https://huggingface.co/${c.author}`, n: c.count }));
    return [...a.highlights.topModels, ...a.highlights.topDatasets, ...a.highlights.topSpaces]
      .filter((r) => r.likes > 0)
      .sort((x, y) => y.likes - x.likes)
      .slice(0, 5)
      .map((r) => ({ key: `${r.kind}:${r.id}`, label: r.name, href: repoUrl(r), n: r.likes, kind: r.kind }));
  }, [a, isOrg]);
  const max = Math.max(1, ...rows.map((r) => r.n));
  // A short list leaves room to show the like itself.
  const latest = !isOrg && rows.length <= 2 ? a.highlights.recentLikesGiven.find((l) => l.repoType !== "unknown") : undefined;
  const latestKind: RepoKind = latest && latest.repoType !== "unknown" ? latest.repoType : "model";

  const segs = (["model", "dataset", "space"] as RepoKind[])
    .map((k) => ({ k, n: byType[k] }))
    .filter((s) => s.n > 0);
  const segTotal = Math.max(1, segs.reduce((s, x) => s + x.n, 0));
  const [receipt, setReceipt] = useState(false);
  const social = a.social2026;
  const receiptLines: ReceiptLine[] = [
    ...a.highlights.recentLikesGiven.map((l) => {
      // Kernels and other new repo types: no icon to claim and no address to guess.
      if (l.repoType === "unknown") return { label: l.repoId.split("/").pop() ?? l.repoId, meta: `@${l.repoAuthor} · ${shortDate(l.createdAt)}`, value: "1 ♥" };
      const kind = l.repoType;
      return {
        label: l.repoId.split("/").pop() ?? l.repoId,
        meta: `@${l.repoAuthor} · ${shortDate(l.createdAt)}`,
        value: "1 ♥",
        icon: <RepoGlyph kind={kind} size={4} color={kind === "space" ? undefined : KIND_COLOR[kind].main} />,
        href: repoUrl({ id: l.repoId, kind }),
      };
    }),
  ];
  const receiptSub = [
    `${likes.toLocaleString("en-US")} ${likes === 1 ? "like" : "likes"}`,
    social && social.upvotesGiven.paper > 0 ? `${social.upvotesGiven.paper} paper ${social.upvotesGiven.paper === 1 ? "upvote" : "upvotes"}` : "",
    social && social.postsWritten > 0 ? `${social.postsWritten} ${social.postsWritten === 1 ? "post" : "posts"}` : "",
  ]
    .filter(Boolean)
    .join(" · ");

  useGSAP(
    () => {
      if (!active) return;
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        const tl = gsap
          .timeline({ defaults: { ease: "power4.out" } })
          .from(".js-kicker", { x: -20, opacity: 0, duration: 0.6 })
          .from(".js-big", { yPercent: 40, opacity: 0, duration: 1 }, 0.1)
          .from(".js-thrower", { x: "40%", rotate: 20, opacity: 0, duration: 1, ease: "back.out(1.6)" }, 0.6);
        const has = (q: string) => !!ref.current?.querySelector(q);
        if (has(".js-row")) tl.from(".js-row", { x: -30, opacity: 0, stagger: 0.09, duration: 0.6 }, 0.4).from(".js-bar", { scaleX: 0, transformOrigin: "left", stagger: 0.09, duration: 0.9 }, 0.55);
        if (has(".js-seg")) tl.from(".js-seg", { scaleX: 0, transformOrigin: "left", stagger: 0.12, duration: 0.7 }, 1.0);
      });
      return () => mm.revert();
    },
    { scope: ref, dependencies: [active] },
  );

  return (
    <SlideShell palette={palette}>
      <div ref={ref} className="relative h-full">
        <FitColumn fitKey={report.id}>
          <Kicker>{isOrg ? "The love they got back" : "The love you gave away"}</Kicker>
          {isOrg ? (
            <div className="mt-[calc(var(--u)*4)]">
              <p className="js-big display leading-[0.8]" style={{ color: palette.accent, fontSize: megaFontSize(total, 84) }}>
                <CountUp value={total} active={active} />
              </p>
              {/* Org likes are today's total on repos launched in 2026, not likes dated 2026. */}
              <p className="js-big display mt-[calc(var(--u)*4.4)] leading-none" style={{ fontSize: "calc(var(--u) * 5.4)" }}>
                {total === 1 ? "like" : "likes"}{" "}
                <span className="serif font-normal" style={{ color: "var(--soft)" }}>
                  on repos launched in 2026
                </span>
              </p>
            </div>
          ) : (
            <div className="mt-[calc(var(--u)*4)] flex items-end gap-[calc(var(--u)*3)]">
              <span className="js-big display leading-[0.8]" style={{ color: palette.accent, fontSize: megaFontSize(total, 50) }}>
                <CountUp value={total} active={active} />
              </span>
              <p className="js-big display t-md shrink-0 pb-[calc(var(--u)*0.6)] leading-[0.98]">
                {total === 1 ? "like" : "likes"} given
                <span className="serif block font-normal" style={{ color: "var(--soft)" }}>
                  in 2026
                </span>
              </p>
            </div>
          )}

          {rows.length > 0 && (
            <div className="mt-[calc(var(--u)*6)]" data-interactive>
              <div className="mb-[calc(var(--u)*2)] flex min-h-[calc(var(--u)*6)] items-center justify-between gap-[calc(var(--u)*2)]">
                <p className="t-sm font-bold" style={{ color: "var(--soft)" }}>
                  {isOrg ? "The launches people loved most" : rows.length === 1 ? "The builder you backed" : "The builders you backed most"}
                </p>
                {!isOrg && receiptLines.length > 0 && <ReceiptButton onClick={() => setReceipt(true)}>Receipt</ReceiptButton>}
              </div>
              <ol className="flex flex-col gap-[calc(var(--u)*1.4)]">
                {rows.map((r, i) => (
                  <li key={r.key}>
                    {/* The bar behind each name is its share of the top one. */}
                    <a
                      href={r.href}
                      target="_blank"
                      rel="noreferrer"
                      className="js-row relative flex items-center gap-[calc(var(--u)*2.4)] overflow-hidden rounded-[calc(var(--u)*2.4)] px-[calc(var(--u)*3)]"
                      style={{ minHeight: `calc(var(--u) * ${rows.length <= 2 ? 14 : isOrg ? 11 : 9.6})`, background: "color-mix(in srgb, var(--fg) 6%, transparent)" }}
                    >
                      <span
                        className="js-bar absolute inset-y-0 left-0 rounded-[calc(var(--u)*2.4)]"
                        style={{ width: `${Math.max(4, (r.n / max) * 100)}%`, background: i === 0 ? `color-mix(in srgb, ${palette.accent} 34%, transparent)` : `color-mix(in srgb, ${HEART} 26%, transparent)` }}
                        aria-hidden
                      />
                      {r.kind && (
                        <span className="relative">
                          <RepoGlyph kind={r.kind} size={4.6} />
                        </span>
                      )}
                      <span className="relative min-w-0 flex-1 py-[calc(var(--u)*1.2)]">
                        <FitText text={r.label} max={rows.length <= 2 ? 6 : 4.4} min={3} lines={r.label.length > 24 ? 2 : 1} className="font-bold" style={{ lineHeight: 1.15 }} />
                      </span>
                      <span className="display t-md relative flex shrink-0 items-center gap-[calc(var(--u)*1.2)] leading-none tabular-nums" aria-label={`${r.n} ${r.n === 1 ? "like" : "likes"}`}>
                        {r.n.toLocaleString("en-US")}
                        <HubGlyph icon="like" size={4.2} color={i === 0 ? palette.accent : HEART} />
                      </span>
                    </a>
                  </li>
                ))}
              </ol>
            </div>
          )}

          {latest && (
            <a
              href={repoUrl({ id: latest.repoId, kind: latestKind })}
              target="_blank"
              rel="noreferrer"
              className="js-row mt-[calc(var(--u)*5)] block"
              data-interactive
            >
              <span className="t-sm block font-bold" style={{ color: "var(--soft)" }}>
                {likes === 1 ? `It went to this ${latestKind === "space" ? "Space" : latestKind}` : "Your latest one"}, {shortDate(latest.createdAt)}
              </span>
              <span className="mt-[calc(var(--u)*1.4)] flex items-start gap-[calc(var(--u)*2)]">
                <RepoGlyph kind={latestKind} size={7} />
                <span className="display min-w-0 flex-1" style={{ fontSize: `calc(var(--u) * ${latest.repoId.length > 48 ? 5 : 6.6})`, lineHeight: 1.05, overflowWrap: "anywhere" }}>
                  <SoftBreak text={latest.repoId} />
                </span>
              </span>
            </a>
          )}

          {segs.length > 0 && !isOrg && likes > 1 && (
            <div className="mt-[calc(var(--u)*5)]" data-interactive>
              <p className="t-sm mb-[calc(var(--u)*1.8)] font-bold" style={{ color: "var(--soft)" }}>
                What you liked
              </p>
              <div className="flex h-[calc(var(--u)*3.4)] w-full gap-[calc(var(--u)*0.8)] overflow-hidden rounded-full">
                {segs.map((x) => (
                  <span key={x.k} className="js-seg h-full min-w-[calc(var(--u)*1.4)]" style={{ flexGrow: x.n / segTotal, flexBasis: 0, background: KIND_COLOR[x.k].main }} />
                ))}
              </div>
              <div className="t-xs mt-[calc(var(--u)*2)] flex flex-wrap gap-x-[calc(var(--u)*4)] gap-y-[calc(var(--u)*1)] font-semibold">
                {segs.map((x) => (
                  <span key={x.k} className="flex items-center gap-[calc(var(--u)*1.2)]">
                    <RepoGlyph kind={x.k} size={3.8} />
                    {x.n.toLocaleString("en-US")} {x.n === 1 ? KIND_LABEL[x.k].one : KIND_LABEL[x.k].many}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* The closing line and the Huggy share what is left of the slide. */}
          <div className="mt-[calc(var(--u)*4)] flex min-h-[calc(var(--u)*24)] flex-1 items-stretch gap-[calc(var(--u)*3)]">
            {note ? (
              <>
                <AiNote text={note} active={active} delay={1600} className="min-w-0 flex-1 self-end pb-[calc(var(--u)*1)]" />
                <div className="flex shrink-0" style={{ width: `calc(var(--u) * ${note.length > 100 ? 26 : rows.length <= 2 ? 40 : 34})` }}>
                  <HuggyFill asset={huggy} className="js-thrower" min={24} max={50} />
                </div>
              </>
            ) : (
              <HuggyFill asset={huggy} className="js-thrower" min={24} max={72} align="center" />
            )}
          </div>
        </FitColumn>
        <ReceiptSheet
          open={receipt}
          onClose={() => setReceipt(false)}
          title="Your latest likes"
          subtitle={receiptSub}
          lines={receiptLines}
          total={{ label: "Likes given · 2026", value: likes.toLocaleString("en-US") }}
          footnote="Most recent first · tap a line to open it"
        />
      </div>
    </SlideShell>
  );
}
