"use client";

import gsap from "gsap";
import { useGSAP } from "@gsap/react";
import { useRef, useState } from "react";
import { huggyById } from "@/domain/huggy-catalog";
import type { RepoArtifact, RepoKind } from "@/domain/types";
import { CountUp } from "@/components/ui/motion";
import { HuggyImg } from "@/components/ui/primitives";
import { compactNumber } from "@/domain/share-card-model";
import { Extruded, IsoRepoUnit } from "../iso";
import { FitColumn, FitText, KIND_COLOR, KIND_LABEL, Kicker, ReceiptButton, ReceiptSheet, RepoGlyph, SlideShell, SoftBreak, repoUrl, shortDate, u, useBoxU, type ReceiptLine } from "../kit";
import type { SlideProps } from "./types";

gsap.registerPlugin(useGSAP);

const KINDS: RepoKind[] = ["model", "dataset", "space"];
const fmt = (n: number) => n.toLocaleString("en-US");

/** Most blocks a tower may have before one block starts to stand for several repos. */
const MAX_BLOCKS = 12;

/** Natural height of one block, as a share of its half width. */
const BLOCK: Record<RepoKind, number> = { model: 1.05, dataset: 0.7, space: 0.36 };

/** Repos per block: 1, 2, 5, 10, 20, 50… so the tallest tower stays countable. */
export function blockStep(max: number): number {
  for (let p = 1; ; p *= 10) for (const m of [1, 2, 5]) if (max / (m * p) <= MAX_BLOCKS) return m * p;
}

/**
 * The three towers, drawn for the exact room they get (u). Heights are linear:
 * one block is `step` repos, the last block of a tower is cut to what is left.
 */
function Towers({ counts, step, w, h, sel, onSelect, rim }: { counts: Record<RepoKind, number>; step: number; w: number; h: number; sel: RepoKind; onSelect: (k: RepoKind) => void; rim?: string }) {
  const S = 10; // drawing units per u: keeps the numbers readable
  const gap = 2.4;
  const col = (w - gap * 2) / 3;
  const most = Math.max(1, ...KINDS.map((k) => Math.ceil(counts[k] / step)));
  // Wide blocks when there are few of them, slimmer towers when they are tall,
  // so a cube still reads as a cube.
  const half = Math.min(col * 0.45, h * 0.3, Math.max(7.6, ((h - 12) / most) * 1.5));
  const room = h - half * 1.2 - 2;
  const natural: Record<RepoKind, number> = { model: half * BLOCK.model, dataset: half * BLOCK.dataset, space: half * BLOCK.space };
  const base = h - half * 0.6;
  return (
    <svg viewBox={`0 0 ${w * S} ${h * S}`} className="absolute inset-0 h-full w-full overflow-visible" role="img" aria-label={`${fmt(counts.model)} models, ${fmt(counts.dataset)} datasets, ${fmt(counts.space)} Spaces`}>
      {KINDS.map((k, i) => {
        const n = counts[k];
        const x = (col / 2 + i * (col + gap)) * S;
        const y0 = base * S;
        const W = half * S;
        const on = sel === k;
        const blocks = Math.ceil(n / step);
        const unit = Math.min(natural[k], room / most) * S;
        const tile = half * 1.12 * S;
        let y = y0;
        return (
          <g key={k} onClick={() => onSelect(k)} style={{ cursor: "pointer" }}>
            <rect x={x - (col / 2) * S} y={0} width={col * S} height={h * S} fill="transparent" />
            {/* The tile each tower stands on */}
            <path
              d={`M${x - tile},${y0} L${x},${y0 + tile * 0.5} L${x + tile},${y0} L${x},${y0 - tile * 0.5} Z`}
              fill={on ? KIND_COLOR[k].main : "currentColor"}
              fillOpacity={on ? 0.34 : 0.07}
              stroke={on ? KIND_COLOR[k].main : "currentColor"}
              strokeOpacity={on ? 0.9 : 0.24}
              strokeWidth={2.4}
              strokeLinejoin="round"
              strokeDasharray={n === 0 ? "9 9" : undefined}
            />
            <g className="js-tower">
              {Array.from({ length: blocks }, (_, b) => {
                const part = Math.max(0.22, Math.min(1, n / step - b));
                const uh = unit * part;
                const at = y;
                y -= uh;
                return <IsoRepoUnit key={b} className="js-unit" kind={k} x={x} y={at} w={W} h={uh} top={b === blocks - 1} rim={rim} i={b} />;
              })}
            </g>
          </g>
        );
      })}
    </svg>
  );
}

export function CreationsSlide({ report, chapter, palette, active }: SlideProps) {
  const ref = useRef<HTMLDivElement>(null);
  const stand = useRef<HTMLDivElement>(null);
  const room = useBoxU(stand);
  const a = report.analytics;
  const isOrg = report.subjectType === "organization";
  const total = a.created2026.total.value;
  const maintained = a.maintained2026.total.value;
  // Nothing new this year: the same scene is built from the repos kept alive.
  // With neither, it honestly says zero new repos.
  const fresh = total > 0 || maintained === 0;
  const source = fresh ? a.created2026 : a.maintained2026;
  const counts: Record<RepoKind, number> = { model: source.models.value, dataset: source.datasets.value, space: source.spaces.value };
  const lists: Record<RepoKind, RepoArtifact[]> = fresh
    ? { model: a.highlights.topModels, dataset: a.highlights.topDatasets, space: a.highlights.topSpaces }
    : {
        model: a.highlights.maintainedRepos.filter((r) => r.kind === "model"),
        dataset: a.highlights.maintainedRepos.filter((r) => r.kind === "dataset"),
        space: a.highlights.maintainedRepos.filter((r) => r.kind === "space"),
      };
  const biggest = KINDS.reduce((m, k) => (counts[k] > counts[m] ? k : m), "model" as RepoKind);
  const [sel, setSel] = useState<RepoKind>(biggest);
  const step = blockStep(Math.max(1, ...KINDS.map((k) => counts[k])));
  const huggy = huggyById(chapter.huggy);
  // A small year leaves room above the towers: the Huggy moves in and fills it.
  const need = 12.4 * (Math.max(...KINDS.map((k) => Math.ceil(counts[k] / step) * BLOCK[k])) + 1.2) + 3;
  const spare = room ? room.h - need : 0;
  const roomy = spare > 34;
  const [receipt, setReceipt] = useState(false);

  // Work inside organisations (credited through the activity feed). Optional data.
  const orgs = (a.social2026?.orgContributions ?? []).filter((o) => o && o.org && (o.repos ?? 0) > 0);
  const orgRepos = orgs.reduce((s, o) => s + (o.repos ?? 0), 0);
  const orgCreated = orgs.reduce((s, o) => s + (o.created ?? 0), 0);
  // The counts above are the subject's own namespace only, so they match the Hub
  // profile; org work is counted apart. Without orgWork2026, the feed's list is used.
  const ow = a.orgWork2026;
  const orgCount = ow ? (fresh ? ow.created : ow.created + ow.maintained) : fresh ? Math.min(total, orgCreated) : Math.min(maintained, orgRepos);
  const newOnly = Boolean(ow) && fresh;
  const orgList = orgs
    .map((o) => ({ org: o.org, n: newOnly ? (o.created ?? 0) : o.repos }))
    .filter((o) => o.n > 0)
    .sort((x, y) => y.n - x.n || x.org.localeCompare(y.org));
  const showOrgs = orgList.length > 0 && orgCount > 0;
  const orgShown = orgList.slice(0, 3);

  const kernels = a.kernels2026?.value ?? 0;
  const bigValue = fresh ? total : maintained;
  const bigU = Math.min(roomy ? 40 : 32, 56 / (Math.max(1, fmt(bigValue).length) * 0.58));
  const aside = [fresh && maintained > 0 ? `${fmt(maintained)} older ${maintained === 1 ? "one" : "ones"} kept alive` : "", kernels > 0 ? `${fmt(kernels)} ${kernels === 1 ? "kernel" : "kernels"}` : ""].filter(Boolean).join(" and ");

  const chipU = Math.min(9, 22 / (Math.max(...KINDS.map((k) => fmt(counts[k]).length)) * 0.56));

  const when = (r: RepoArtifact) => (fresh ? (r.createdAt ?? r.lastModified) : (r.lastModified ?? r.createdAt)) ?? "";
  // Newest first, not by likes: the next slide asks which one did best.
  const shown = lists[sel].slice(0, showOrgs ? 2 : 3).sort((x, y) => when(y).localeCompare(when(x)));
  const more = counts[sel] - shown.length;
  const receiptRepos = [...a.highlights.topModels, ...a.highlights.topDatasets, ...a.highlights.topSpaces, ...a.highlights.maintainedRepos, ...(a.highlights.orgRepos ?? [])];
  const receiptLines: ReceiptLine[] = receiptRepos.map((r) => ({
    label: r.name,
    meta: `${KIND_LABEL[r.kind].one} · ${r.activityType === "created_2026" ? "new" : "kept alive"} · ${shortDate(r.activityType === "created_2026" ? (r.createdAt ?? r.lastModified) : (r.lastModified ?? r.createdAt))}${r.viaOrg ? ` · in ${r.viaOrg}` : ""}`,
    // The Hub publishes no download counts for Spaces.
    value: r.kind === "space" ? `${compactNumber(r.likes)} ${r.likes === 1 ? "like" : "likes"}` : `${compactNumber(r.downloads)} dl`,
    icon: <RepoGlyph kind={r.kind} size={4} color={r.kind === "space" ? undefined : KIND_COLOR[r.kind].main} />,
    href: repoUrl(r),
  }));

  useGSAP(
    () => {
      if (!active) return;
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        const tl = gsap
          .timeline({ defaults: { ease: "power4.out" } })
          .from(".js-kicker", { x: -20, opacity: 0, duration: 0.6 })
          .from(".js-big", { yPercent: 40, opacity: 0, duration: 0.9 }, 0.1)
          .from(".js-cast", { x: "60%", rotate: 25, opacity: 0, duration: 1, ease: "back.out(1.6)" }, 0.25)
          .from(".js-chip", { y: 14, opacity: 0, stagger: 0.07, duration: 0.5 }, 0.45)
          .from(".js-list > *", { x: -16, opacity: 0, stagger: 0.06, duration: 0.45 }, 0.85);
        if (ref.current?.querySelector(".js-orgs")) tl.from(".js-orgs", { y: 16, opacity: 0, duration: 0.5 }, 0.8);
      });
      return () => mm.revert();
    },
    { scope: ref, dependencies: [active] },
  );

  // The towers mount once their room is known, then drop in block by block.
  useGSAP(
    () => {
      if (!active || !room) return;
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        gsap.utils.toArray<SVGGElement>(".js-tower").forEach((g, i) => {
          const units = g.querySelectorAll(".js-unit");
          if (units.length) gsap.from(units, { y: -70, opacity: 0, duration: 0.5, ease: "back.out(1.3)", stagger: 0.05, delay: 0.35 + i * 0.12 });
        });
      });
      return () => mm.revert();
    },
    { scope: ref, dependencies: [active, Boolean(room)] },
  );

  return (
    <SlideShell palette={palette}>
      <div ref={ref} className="relative h-full">
        <FitColumn fitKey={`${report.profile.handle}:${sel}`}>
          <Kicker>{isOrg ? "What they made" : "What you made"}</Kicker>

          {/* Number and label on the left, Huggy on the right: the number shrinks
              with its digit count so it never reaches the Huggy. */}
          <div className="relative mt-[calc(var(--u)*3)] flex items-start justify-between gap-[calc(var(--u)*2)]">
            <div className="min-w-0 flex-1">
              <div className="js-big display leading-[0.8]" style={{ color: palette.accent, fontSize: u(bigU) }}>
                <CountUp value={bigValue} active={active} delay={0.2} />
              </div>
              <p className="js-big display mt-[calc(var(--u)*2.6)] leading-[1]" style={{ fontSize: u(6.4) }}>
                {fresh ? (total === 1 ? "new repo" : "new repos") : maintained === 1 ? "repo kept alive" : "repos kept alive"}{" "}
                <span className="serif whitespace-nowrap font-normal" style={{ color: "var(--soft)" }}>
                  in 2026
                </span>
              </p>
              {aside && (
                <p className="js-big mt-[calc(var(--u)*1.4)] font-semibold leading-[1.25]" style={{ color: "var(--soft)", fontSize: u(3.4) }}>
                  plus {aside}
                </p>
              )}
            </div>
            {!roomy && <HuggyImg asset={huggy} className="js-cast -mr-[calc(var(--u)*2)] -mt-[calc(var(--u)*1)] w-[calc(var(--u)*30)] shrink-0" />}
          </div>

          <div ref={stand} className="relative mt-[calc(var(--u)*3)] min-h-[calc(var(--u)*34)] flex-1" style={{ color: palette.fg }} data-interactive>
            {roomy && <HuggyImg asset={huggy} className="js-cast absolute left-1/2 top-0" style={{ width: u(Math.min(64, spare + 4)), marginLeft: u(-Math.min(64, spare + 4) / 2) }} />}
            {room && <Towers counts={counts} step={step} w={room.w} h={room.h} sel={sel} onSelect={setSel} rim={palette.dark ? "rgba(255,255,255,0.34)" : undefined} />}
          </div>
          <div className="mt-[calc(var(--u)*1.6)] grid grid-cols-3 gap-[calc(var(--u)*2.4)]" data-interactive>
            {KINDS.map((k) => {
              const on = sel === k;
              return (
                <button
                  key={k}
                  type="button"
                  onClick={() => setSel(k)}
                  className="js-chip flex flex-col items-center rounded-[calc(var(--u)*3)] pb-[calc(var(--u)*1.8)] pt-[calc(var(--u)*2.2)] transition-[background] duration-300"
                  style={{
                    background: on ? `color-mix(in srgb, ${KIND_COLOR[k].main} ${palette.dark ? 34 : 16}%, ${palette.bg})` : "transparent",
                    boxShadow: `inset 0 0 0 ${on ? "calc(var(--u)*0.4)" : "1px"} ${on ? (palette.dark ? KIND_COLOR[k].light : KIND_COLOR[k].main) : "var(--line)"}`,
                  }}
                  aria-pressed={on}
                >
                  <span className="display leading-none" style={{ fontSize: u(chipU) }}>
                    {fmt(counts[k])}
                  </span>
                  <span className="mt-[calc(var(--u)*0.8)] font-semibold leading-none" style={{ fontSize: u(3.3) }}>
                    {counts[k] === 1 ? KIND_LABEL[k].one : KIND_LABEL[k].many}
                  </span>
                </button>
              );
            })}
          </div>
          {step > 1 && (
            <p className="js-chip mt-[calc(var(--u)*1.4)] text-center font-semibold leading-none" style={{ color: "var(--soft)", fontSize: u(2.9) }}>
              1 block = {fmt(step)} repos
            </p>
          )}

          {showOrgs && (
            <div className="js-orgs mt-[calc(var(--u)*2.6)] flex items-center gap-[calc(var(--u)*3)] rounded-[calc(var(--u)*3)] px-[calc(var(--u)*3)] py-[calc(var(--u)*2.4)]" style={{ boxShadow: "inset 0 0 0 1px var(--line)", background: "color-mix(in srgb, var(--fg) 6%, transparent)" }} data-interactive>
              <Extruded icon="organization" size={9} color="#9CA3AF" />
              <div className="min-w-0 flex-1">
                <p className="font-bold leading-[1.15]" style={{ fontSize: u(4.2) }}>
                  {ow ? "+ " : ""}
                  {fmt(orgCount)} {ow ? "more " : "of them "}inside {orgList.length === 1 ? "an org" : `${orgList.length} orgs`}
                </p>
                <p className="mt-[calc(var(--u)*0.8)] flex flex-wrap gap-x-[calc(var(--u)*2.4)] font-semibold leading-[1.3]" style={{ color: "var(--soft)", fontSize: u(3.2) }}>
                  {orgShown.map((o) => (
                    <a key={o.org} href={`https://huggingface.co/${o.org}`} target="_blank" rel="noreferrer" className="[overflow-wrap:anywhere] hover:underline">
                      <SoftBreak text={o.org} />
                      {orgList.length > 1 && (
                        <>
                          {" "}
                          <b style={{ color: "var(--fg)" }}>{o.n}</b>
                        </>
                      )}
                    </a>
                  ))}
                  {orgList.length > orgShown.length && <span>and {orgList.length - orgShown.length} more</span>}
                </p>
              </div>
            </div>
          )}

          <div className="js-list mt-[calc(var(--u)*3)]" data-interactive>
            {shown.length === 0 && (
              <p className="t-sm py-[calc(var(--u)*1.6)] font-semibold" style={{ color: "var(--soft)" }}>
                {total + maintained === 0 ? "A quiet year here: nothing new and nothing updated." : counts[sel] === 0 ? `No ${fresh ? "new " : ""}${KIND_LABEL[sel].many} this year.` : "Tap Receipt to see what is behind this number."}
              </p>
            )}
            {shown.map((r) => (
              <a
                key={`${r.kind}:${r.id}`}
                href={repoUrl(r)}
                target="_blank"
                rel="noreferrer"
                className="flex min-h-[calc(var(--u)*8)] items-center gap-[calc(var(--u)*2.4)] border-b py-[calc(var(--u)*1.1)]"
                style={{ borderColor: "var(--line)" }}
              >
                <RepoGlyph kind={r.kind} size={5} />
                <span className="min-w-0 flex-1">
                  <FitText text={r.name} max={4.2} min={3.1} lines={r.name.length > 70 ? 3 : r.name.length > 34 ? 2 : 1} className="font-bold leading-[1.15]" />
                </span>
                <span className="shrink-0 font-semibold tabular-nums" style={{ color: "var(--soft)", fontSize: u(3.1) }}>
                  {shortDate(when(r) || undefined)}
                </span>
              </a>
            ))}
            <div className="flex items-center justify-between gap-[calc(var(--u)*2)] pt-[calc(var(--u)*2)] font-semibold" style={{ color: "var(--soft)", fontSize: u(3.3) }}>
              <span>{shown.length > 0 && more > 0 ? `+ ${fmt(more)} more ${more === 1 ? KIND_LABEL[sel].one : KIND_LABEL[sel].many}` : ""}</span>
              {receiptLines.length > 0 && (
                <span className="shrink-0" style={{ color: "var(--fg)" }}>
                  <ReceiptButton onClick={() => setReceipt(true)}>Receipt</ReceiptButton>
                </span>
              )}
            </div>
          </div>
        </FitColumn>
        <ReceiptSheet
          open={receipt}
          onClose={() => setReceipt(false)}
          title={fresh ? "Shipped in 2026" : "Kept alive in 2026"}
          subtitle={KINDS.map((k) => `${fmt(counts[k])} ${counts[k] === 1 ? KIND_LABEL[k].one : KIND_LABEL[k].many}`).join(" · ")}
          lines={receiptLines}
          total={{ label: "Downloads, 30 days, repos listed", value: compactNumber(receiptRepos.reduce((s, r) => s + (r.kind === "space" ? 0 : r.downloads), 0)) }}
          footnote="Top repos per type. Tap a line to open it."
        />
      </div>
    </SlideShell>
  );
}
