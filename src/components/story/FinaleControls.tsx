"use client";

import { ArrowRight, Check, ClipboardCopy, Download, Eye, Image as ImageIcon, RotateCw, Share2, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ShareCardFormat, WrappedReport } from "@/domain/types";
import { api } from "@/lib/client-api";
import { getSoundscape } from "@/lib/audio/soundscape";
import { HUGGIES } from "@/domain/huggy-catalog";
import { HuggyImg, Spinner, cx } from "@/components/ui/primitives";

const FORMATS: Array<{ key: ShareCardFormat; label: string; hint: string; ratio: [number, number] }> = [
  { key: "story", label: "Story", hint: "9:16", ratio: [9, 16] },
  { key: "portrait", label: "Post", hint: "4:5", ratio: [4, 5] },
  { key: "square", label: "Square", hint: "1:1", ratio: [1, 1] },
];

/** What ties every shared card together, wherever it is posted. */
const HASHTAG = "#HFWrapped2026";

export function FinaleControls({
  report,
  format,
  onFormat,
  soundOn,
  onOpenWall,
}: {
  report: WrappedReport;
  format: ShareCardFormat;
  onFormat: (f: ShareCardFormat) => void;
  soundOn: boolean;
  /** Opens the community wall inside the app. */
  onOpenWall?: () => void;
}) {
  const [toast, setToast] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [preview, setPreview] = useState(false);
  const wall = useWallStatus(report);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const caption = `${report.narrative.shareCaption.replace(/#HFWrapped2026/gi, "").trim()} ${HASHTAG}`;
  const canShare = typeof navigator !== "undefined" && "share" in navigator;
  const canCopyImage = typeof window !== "undefined" && "ClipboardItem" in window;
  const isOrg = report.subjectType === "organization";

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 2600);
    return () => window.clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    const d = dialogRef.current;
    if (!d) return;
    if (preview && !d.open) d.showModal();
    if (!preview && d.open) d.close();
  }, [preview]);

  const done = (msg: string) => {
    setToast(msg);
    if (soundOn) getSoundscape().tap();
  };

  const fileName = `hf-wrapped-2026-${report.profile.handle}-${format}.png`;
  const fetchPng = () => api.cardBlob(report, format);

  const download = async () => {
    setBusy("download");
    try {
      const url = URL.createObjectURL(await fetchPng());
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
      done("Downloading");
    } catch {
      setToast("Could not render the image. Try again.");
    } finally {
      setBusy(null);
    }
  };

  // The preview shows the exact PNG; fetched with the session, shown as a blob.
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!preview) return;
    let url: string | null = null;
    let alive = true;
    fetchPng()
      .then((b) => {
        if (!alive) return;
        url = URL.createObjectURL(b);
        setPreviewUrl(url);
      })
      .catch(() => alive && setToast("Could not render the image. Try again."));
    return () => {
      alive = false;
      if (url) URL.revokeObjectURL(url);
      setPreviewUrl(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preview, format, report.id]);

  const share = async () => {
    setBusy("share");
    try {
      const blob = await fetchPng();
      const file = new File([blob], fileName, { type: "image/png" });
      const data: ShareData = { files: [file], text: caption, title: "My Hugging Face Wrapped 2026" };
      if (navigator.canShare?.(data)) await navigator.share(data);
      else await navigator.share({ text: caption, title: "My Hugging Face Wrapped 2026" });
      done("Shared");
    } catch (e) {
      if ((e as Error).name !== "AbortError") setToast("Sharing isn't available here. Download the image instead.");
    } finally {
      setBusy(null);
    }
  };

  const copyImage = async () => {
    setBusy("copy");
    try {
      await navigator.clipboard.write([new ClipboardItem({ "image/png": fetchPng() })]);
      done("Image copied");
    } catch {
      setToast("Your browser blocked copying images. Download it instead.");
    } finally {
      setBusy(null);
    }
  };

  const copyText = async (text: string, said: string) => {
    try {
      await navigator.clipboard.writeText(text);
      done(said);
    } catch {
      setToast(text);
    }
  };

  return (
    <aside className="flex w-full max-w-[440px] flex-col gap-5 px-4 pb-6 text-white lg:w-[340px] lg:px-0 lg:pb-0" aria-label="Share your card">
      <div>
        <p className="label text-[12px] text-white/65">The finale</p>
        <h2 className="display mt-2 text-[clamp(34px,3.2vw,48px)]">
          Take it <span className="serif text-hug">with you</span>
        </h2>
      </div>

      <div role="radiogroup" aria-label="Card shape">
        <p className="mb-2.5 text-[14px] font-semibold text-white/70">Pick a shape</p>
        <div className="flex items-end gap-2.5">
          {FORMATS.map((f) => {
            const on = format === f.key;
            const hgt = 50;
            return (
              <button
                key={f.key}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => {
                  onFormat(f.key);
                  if (soundOn) getSoundscape().tap();
                }}
                className="group flex flex-1 flex-col items-center gap-1.5 rounded-2xl px-2 pb-2.5 pt-3.5 transition-colors"
                style={{ background: on ? "rgba(255,255,255,0.1)" : "transparent", boxShadow: `inset 0 0 0 1px ${on ? "rgba(255,210,30,0.8)" : "rgba(255,255,255,0.12)"}` }}
              >
                <span
                  aria-hidden
                  className="block rounded-[6px] transition-all duration-500"
                  style={{
                    height: hgt * (f.ratio[1] >= f.ratio[0] ? 1 : f.ratio[1] / f.ratio[0]),
                    width: hgt * (f.ratio[0] / f.ratio[1]),
                    background: on ? "linear-gradient(160deg,#FFD21E,#FF9D00)" : "rgba(255,255,255,0.14)",
                    transform: on ? "translateY(-3px)" : "none",
                  }}
                />
                <span className="text-[14px] font-bold">{f.label}</span>
                <span className="font-mono text-[12.5px] opacity-70">{f.hint}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex flex-col gap-2.5">
        <button type="button" className="key w-full justify-between" onClick={download} disabled={busy === "download"}>
          <span className="key-roll">
            <span>Download image</span>
            <span aria-hidden>Download image</span>
          </span>
          <span className="key-orb" aria-hidden>
            <span className="key-orb-in"><Download size={17} strokeWidth={2.5} /></span>
            <span className="key-orb-in key-orb-in--next"><Download size={17} strokeWidth={2.5} /></span>
          </span>
        </button>
        {/* Share and copy depend on the browser: an odd last button takes the whole row. */}
        <div className="grid grid-cols-2 gap-2 [&>:last-child:nth-child(odd)]:col-span-2">
          {canShare && (
            <button type="button" className="ghost justify-center" onClick={share} disabled={busy === "share"}>
              {busy === "share" ? <Spinner /> : <Share2 size={15} />} Share
            </button>
          )}
          {canCopyImage && (
            <button type="button" className="ghost justify-center" onClick={copyImage} disabled={busy === "copy"}>
              {busy === "copy" ? <Spinner /> : <ImageIcon size={15} />} Copy image
            </button>
          )}
          <button type="button" className="ghost justify-center" onClick={() => copyText(caption, "Caption copied")}>
            <ClipboardCopy size={15} /> Copy caption
          </button>
          <button type="button" className="ghost justify-center" onClick={() => setPreview(true)}>
            <Eye size={15} /> See the file
          </button>
        </div>
        <p className="mt-1 text-[14.5px] leading-snug text-white/75">
          Posting it somewhere? Add{" "}
          <button
            type="button"
            className="font-bold text-hug underline decoration-hug/40 underline-offset-4 transition-colors hover:decoration-hug"
            onClick={() => copyText(HASHTAG, "Hashtag copied")}
            aria-label={`Copy ${HASHTAG}`}
          >
            {HASHTAG}
          </button>{" "}
          so we can all find it.
        </p>
      </div>

      {report.preview ? (
        <p className="rounded-2xl border border-[#FFD21E]/30 bg-[#FFD21E]/[0.06] p-4 text-[14px] text-white/75">
          <span className="mr-2 font-bold text-[#FFD21E]">Test mode</span>
          Preview only. This card was not added to the community wall.
        </p>
      ) : (
        <WallPanel status={wall.status} isOrg={isOrg} onOpen={onOpenWall} onRetry={wall.retry} />
      )}

      <p role="status" aria-live="polite" className={cx("min-h-5 text-sm font-semibold text-hug transition-opacity", toast ? "opacity-100" : "opacity-0")}>
        {toast}
      </p>

      <dialog
        ref={dialogRef}
        onClose={() => setPreview(false)}
        onClick={(e) => e.target === dialogRef.current && setPreview(false)}
        className="m-auto max-h-[94dvh] max-w-[94vw] rounded-[26px] border border-white/10 bg-[#111727] p-3 text-white backdrop:bg-black/75"
      >
        <div className="flex items-center justify-between gap-4 px-2 pb-3 pt-1">
          <p className="font-semibold">The exact image you&apos;ll download</p>
          <button type="button" className="ghost ghost--icon" onClick={() => setPreview(false)} aria-label="Close preview">
            <X size={16} />
          </button>
        </div>
        {preview && !previewUrl && (
          <div className="grid h-[min(60dvh,480px)] w-[min(80vw,300px)] place-items-center" role="status" aria-label="Rendering the image">
            <Spinner />
          </div>
        )}
        {preview && previewUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={previewUrl} alt="Rendered share card" className="mx-auto max-h-[calc(94dvh-84px)] w-auto max-w-full rounded-2xl object-contain" />
        )}
      </dialog>
    </aside>
  );
}

type WallStatus = "syncing" | "added" | "failed" | "members_only";

/**
 * Where the card stands on the community wall. Only the server knows whether
 * the card of *this* run is published (`gallerySynced`): an older card of the
 * same account may still be on the wall, so its presence proves nothing. When
 * the report is not synced we ask the server once more (a cached report
 * re-uploads its card), and failure is said plainly, with a retry.
 */
function useWallStatus(report: WrappedReport) {
  const [status, setStatus] = useState<WallStatus>(report.gallerySynced ? "added" : "syncing");
  const tries = useRef(0);

  const sync = useCallback(async () => {
    tries.current += 1;
    setStatus("syncing");
    try {
      const r = await api.generate(
        report.subjectType === "organization"
          ? { mode: "organization", organizationHandle: report.profile.handle }
          : { mode: "individual" },
      );
      setStatus(r.gallerySynced ? "added" : "failed");
    } catch {
      setStatus("failed");
    }
  }, [report.subjectType, report.profile.handle]);

  useEffect(() => {
    if (report.preview) return; // test-only previews are never published
    if (report.wallBlocked) return setStatus("members_only");
    if (report.gallerySynced) setStatus("added");
    else if (tries.current === 0) void sync();
    else setStatus("failed");
  }, [report.gallerySynced, report.id, report.preview, report.wallBlocked, sync]);

  return { status, retry: sync };
}

function WallPanel({ status, isOrg, onOpen, onRetry }: { status: WallStatus; isOrg: boolean; onOpen?: () => void; onRetry: () => void }) {
  const card = isOrg ? "This card" : "Your card";
  const line =
    status === "members_only"
      ? "Only public members of this organization can put its card on the community wall."
      : status === "added"
      ? `${card} is on the community wall.`
      : status === "failed"
        ? `We couldn't add ${isOrg ? "this card" : "your card"} to the community wall yet.`
        : `${card} is being added to the community wall.`;
  const dot = status === "added" ? "#22C55E" : status === "failed" ? "#F97316" : status === "members_only" ? "#94A3B8" : "#FFD21E";
  return (
    <section className="overflow-hidden rounded-2xl border border-white/12 bg-white/[0.04]" aria-label="Community wall">
      <div className="flex items-center gap-3 p-4 text-[14.5px]">
        <span className="relative shrink-0">
          <HuggyImg asset={HUGGIES.shareMessenger} className="h-11 w-11" />
          <span className="absolute -bottom-0.5 -right-0.5 grid h-[18px] w-[18px] place-items-center rounded-full ring-2 ring-[#0B0F19]" style={{ background: dot }} aria-hidden>
            {status === "added" ? <Check size={11} strokeWidth={3.5} className="text-ink" /> : status === "members_only" ? <span className="text-[11px] font-black leading-none text-ink">i</span> : status === "failed" ? <span className="text-[11px] font-black leading-none text-ink">!</span> : <Spinner className="h-2.5 w-2.5 text-ink" />}
          </span>
        </span>
        <p className="flex-1 text-white/85" role="status" aria-live="polite">
          {line}
          {status === "failed" && <span className="mt-0.5 block text-[13px] text-white/55">The image is fine; the wall didn&apos;t answer. Try again in a moment.</span>}
        </p>
      </div>
      <div className="flex border-t border-white/10">
        {status === "failed" && (
          <button type="button" className="flex flex-1 items-center justify-center gap-2 border-r border-white/10 px-4 py-3 text-[14px] font-semibold text-white/85 transition-colors hover:bg-white/[0.06]" onClick={onRetry}>
            <RotateCw size={15} /> Try again
          </button>
        )}
        {onOpen && (
          <button
            type="button"
            className="group flex flex-1 items-center justify-between gap-2 px-4 py-3 text-[14px] font-bold text-hug transition-colors hover:bg-white/[0.06]"
            onClick={onOpen}
          >
            {status === "added" ? `See ${isOrg ? "it" : "yours"} on the wall` : "Open the wall"}
            <ArrowRight size={16} className="transition-transform group-hover:translate-x-1" />
          </button>
        )}
      </div>
    </section>
  );
}
