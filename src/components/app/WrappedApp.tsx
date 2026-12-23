"use client";

import gsap from "gsap";
import { useGSAP } from "@gsap/react";
import { X } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import type { WrappedReport } from "@/domain/types";
import { api, startSignIn, type GalleryItem, type MeInfo, type SessionUser } from "@/lib/client-api";
import { getSoundscape } from "@/lib/audio/soundscape";
import { HUGGIES } from "@/domain/huggy-catalog";
import { clearSessionToken, takeReturning, takeSessionToken } from "@/lib/session-token";
import { PALETTES } from "@/design/tokens";
import "@/lib/perf/motion-setup";
import { Aura } from "@/components/ui/Aura";
import { Typewriter } from "@/components/ui/motion";
import { HuggyImg, Key } from "@/components/ui/primitives";
import { StoryPlayer } from "@/components/story/StoryPlayer";
import { GalleryScreen } from "./GalleryScreen";
import { DISCUSSIONS_URL, HomeScreen } from "./HomeScreen";
import { TopBar, type AppView } from "./TopBar";

gsap.registerPlugin(useGSAP);

type Request =
  | { mode: "individual" }
  | { mode: "organization"; handle: string }
  /** Test-only preview of any public user or org (server-gated, see preview-mode.ts). */
  | { mode: "preview"; kind: "user" | "organization"; handle: string };


/** Answers to the silent question that only mean "show the button". */
const NOBODY_THERE = new Set(["login_required", "consent_required", "interaction_required", "account_selection_required"]);

export function WrappedApp({
  initialAuthError,
  previewEnabled = false,
}: {
  initialAuthError: string | null;
  previewEnabled?: boolean;
}) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [authError, setAuthError] = useState<string | null>(initialAuthError && NOBODY_THERE.has(initialAuthError) ? null : initialAuthError);
  /** Asking Hugging Face who is signed in, on the way to its page and back. */
  const [resuming, setResuming] = useState(false);

  // A sign-in that just finished, or a browser that signed in before (see session-token.ts).
  useEffect(() => {
    if (!takeSessionToken()) {
      if (!takeReturning()) return;
      setResuming(true);
      startSignIn(true).catch(() => setResuming(false));
      return;
    }
    api
      .session()
      .then((s) => (s.authenticated && s.user ? setUser(s.user) : clearSessionToken()))
      .catch(() => undefined);
  }, []);
  // The browser's Back button can bring a frozen page back, session included: start that visit again.
  useEffect(() => {
    const onShow = (e: PageTransitionEvent) => e.persisted && window.location.reload();
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, []);
  const [me, setMe] = useState<MeInfo | null>(null);
  const [view, setView] = useState<AppView>("home");
  const [request, setRequest] = useState<Request | null>(null);
  const [report, setReport] = useState<WrappedReport | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [gallery, setGallery] = useState<GalleryItem[] | null>(null);
  const [wallTotal, setWallTotal] = useState(0);
  /** Set while the server is at capacity: when this Wrapped is tried again (epoch ms). */
  const [retryAt, setRetryAt] = useState<number | null>(null);
  /** Only the latest request may fill the story. */
  const runId = useRef(0);
  /** What the person wants; the browser may still be waiting for a first tap to allow it. */
  const [soundOn, setSoundOn] = useState(true);
  const [autoplay, setAutoplay] = useState(false);
  const [replayToken, setReplayToken] = useState(0);
  /** The loading checklist has played to the end (the story waits for it). */
  const [loadShown, setLoadShown] = useState(false);
  /** The story opens on its last slide: the person comes back to it from the wall. */
  const [atFinale, setAtFinale] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  /** The card to bring to the front when the wall is opened from a finale. */
  const [wallFocus, setWallFocus] = useState<{ username: string; kind: "user" | "organization" } | null>(null);

  useEffect(() => {
    if (!user) return;
    api.me().then(setMe).catch(() => undefined);
  }, [user]);

  // The home page shows a few cards; the full wall loads its own pages.
  useEffect(() => {
    if (!user || view !== "home") return;
    api
      .gallery({ limit: 24 })
      .then((g) => {
        setGallery(g.items);
        setWallTotal(g.total);
      })
      .catch(() => setGallery([]));
  }, [user, view]);


  // Home and gallery live on Hub-dark; the story sets its own colour world.
  useEffect(() => {
    if (view !== "story") {
      document.body.style.setProperty("--bg", "#0B0F19");
      document.body.style.setProperty("--fg", "#FFFFFF");
      document.body.style.setProperty("--line", "rgba(255,255,255,0.12)");
    }
  }, [view]);

  // Music from the moment the app opens. Browsers can hold sound back until the
  // person touches the page: then it starts on that first tap, click or key.
  useEffect(() => {
    if (musicMuted()) {
      setSoundOn(false);
      return;
    }
    const sound = getSoundscape();
    sound.setScene("home");
    const events = ["pointerup", "touchend", "click", "keydown"] as const;
    const off = () => events.forEach((e) => window.removeEventListener(e, onGesture, true));
    const onGesture = (e: Event) => {
      if (musicMuted()) return off();
      // The music button decides by itself (toggleSound).
      if ((e.target as Element | null)?.closest?.("[data-sound-toggle]")) return;
      void sound.start().then((ok) => ok && off());
    };
    events.forEach((e) => window.addEventListener(e, onGesture, true));
    void sound.start().then((ok) => ok && off());
    return off;
  }, []);

  const run = useCallback(async (req: Request, forceRefresh = false) => {
    getSoundscape().setScene("loading");
    if (!musicMuted()) void getSoundscape().start();
    const id = ++runId.current;
    const onWait = (s: number) => id === runId.current && setRetryAt(Date.now() + s * 1000);
    setRequest(req);
    setRetryAt(null);
    setReport(null);
    setLoadShown(false);
    setAtFinale(false);
    setLoadError(null);
    setView("story");
    window.scrollTo({ top: 0 });
    try {
      const r =
        req.mode === "preview"
          ? await api.preview({ kind: req.kind, handle: req.handle, forceRefresh })
          : await api.generate(
              req.mode === "organization"
                ? { mode: "organization", organizationHandle: req.handle, forceRefresh }
                : { mode: "individual", forceRefresh },
              onWait,
            );
      if (id !== runId.current) return;
      setReport(r);
      setReplayToken((t) => t + 1);
    } catch (e) {
      if (id === runId.current) setLoadError((e as Error).message);
    }
  }, []);

  const signIn = () => {
    setAuthError(null);
    startSignIn().catch((e: Error) => setAuthError(e.message));
  };

  const signOut = async () => {
    await api.logout();
    getSoundscape().setScene("home");
    setUser(null);
    setMe(null);
    setReport(null);
    setView("home");
  };

  const toggleSound = async () => {
    const s = getSoundscape();
    // Shown as on but still held back by the browser: this tap is what lets it start.
    if (soundOn && s.isPlaying) {
      s.stop();
      setSoundOn(false);
      rememberMusicMuted(true);
    } else {
      rememberMusicMuted(false);
      setSoundOn(true);
      await s.start();
    }
  };

  /** Back to the home arrangement when the story is left. */
  const leaveStory = () => getSoundscape().setScene("home");

  const goHome = () => {
    if (view === "story") leaveStory();
    runId.current++; // a Wrapped still loading is no longer wanted
    setView("home");
    setAutoplay(false);
  };

  if (resuming) {
    return (
      <main id="main-content" className="grid min-h-dvh place-items-center text-[18px] font-semibold" role="status">
        Signing you in…
      </main>
    );
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <TopBar
        view={view}
        user={user}
        me={me}
        soundOn={soundOn}
        autoplay={autoplay}
        onHome={goHome}
        onGallery={() => {
          setWallFocus(null);
          if (view === "story") leaveStory();
          setView("gallery");
        }}
        onToggleSound={toggleSound}
        onToggleAutoplay={() => setAutoplay((a) => !a)}
        onReplay={() => {
          if (request) setReplayToken((t) => t + 1);
        }}
        onSwitch={goHome}
        onPrivacy={() => setPrivacyOpen(true)}
        onSignOut={signOut}
      />

      <main id="main-content" className="flex-1">
        {view === "home" && (
          <HomeScreen
            user={user}
            me={me}
            gallery={gallery}
            wallTotal={wallTotal}
            authError={authError}
            onSignIn={signIn}
            onUnwrapMine={() => run({ mode: "individual" })}
            onUnwrapOrg={(handle) => run({ mode: "organization", handle })}
            onPreview={previewEnabled ? (kind, handle) => run({ mode: "preview", kind, handle }) : undefined}
            onOpenGallery={() => setView("gallery")}
            onPrivacy={() => setPrivacyOpen(true)}
          />
        )}
        {view === "gallery" && user && (
          <GalleryScreen
            focus={wallFocus}
            back={
              report && loadShown
                ? {
                    label: request?.mode === "individual" ? "Back to your Wrapped" : `Back to @${report.profile.handle}'s Wrapped`,
                    go: () => {
                      setAtFinale(true);
                      setView("story");
                      window.scrollTo({ top: 0 });
                    },
                  }
                : undefined
            }
          />
        )}
        {view === "story" && (
          // Phones: everything starts right under the bar, over the slide's own colour (no bands).
          <div
            className="flex min-h-[calc(100dvh-var(--topbar-h))] items-center justify-center max-sm:items-start max-sm:bg-[var(--slide-bg)]"
            style={{ "--slide-bg": PALETTES.lemon.bg } as CSSProperties}
          >
            {report && loadShown ? (
              <StoryPlayer
                report={report}
                autoplay={autoplay}
                soundOn={soundOn}
                replayToken={replayToken}
                startAtEnd={atFinale}
                onOpenWall={() => {
                  setWallFocus({ username: report.profile.handle, kind: report.subjectType === "organization" ? "organization" : "user" });
                  setAutoplay(false);
                  leaveStory();
                  setView("gallery");
                  window.scrollTo({ top: 0 });
                }}
              />
            ) : (
              <LoadingStage
                ready={Boolean(report)}
                retryAt={report ? null : retryAt}
                onFinished={() => setLoadShown(true)}
                error={loadError}
                subject={request && request.mode !== "individual" ? `@${request.handle}` : null}
                onRetry={() => request && run(request)}
                onBack={goHome}
              />
            )}
          </div>
        )}
      </main>

      <PrivacyDialog open={privacyOpen} onClose={() => setPrivacyOpen(false)} />
    </div>
  );
}


const STEPS = [
  "Reading your public profile",
  "Collecting everything you shipped in 2026",
  "Counting the likes you handed out",
  "Mapping the hours you were most active",
  "Choosing your Huggy",
  "Writing your story",
];

function LoadingStage({
  ready,
  retryAt,
  onFinished,
  error,
  subject,
  onRetry,
  onBack,
}: {
  /** The report is in: play the remaining checks quickly, then hand over. */
  ready: boolean;
  /** The server is full: when the next try happens. */
  retryAt: number | null;
  onFinished: () => void;
  error: string | null;
  subject: string | null;
  onRetry: () => void;
  onBack: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState(0);

  const finished = useRef(onFinished);
  finished.current = onFinished;

  // While waiting: one check every ~2.3 s, holding on the last one.
  useEffect(() => {
    document.body.style.setProperty("--bg", PALETTES.lemon.deep);
    if (error || ready) return;
    const t = window.setInterval(() => setStep((s) => Math.min(STEPS.length - 1, s + 1)), 2300);
    return () => window.clearInterval(t);
  }, [error, ready]);

  // Ready: tick every remaining check (fast), show them all done, then go.
  useEffect(() => {
    if (!ready || error) return;
    if (step < STEPS.length) {
      const t = window.setTimeout(() => setStep((s) => s + 1), 260);
      return () => window.clearTimeout(t);
    }
    const t = window.setTimeout(() => finished.current(), 650);
    return () => window.clearTimeout(t);
  }, [ready, error, step]);

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        gsap.from(".js-load-huggy", { y: 80, scale: 0.7, duration: 1.2, ease: "elastic.out(1, 0.6)" });
        gsap.to(".js-load-huggy", { y: -10, rotate: 3, duration: 1.4, yoyo: true, repeat: 11, ease: "sine.inOut", delay: 1.2 });
      });
      return () => mm.revert();
    },
    { scope: ref, dependencies: [error] },
  );

  return (
    <div ref={ref} className="stage">
      <Aura palette={PALETTES.lemon} />
      <div className="slide flex flex-col items-center justify-center u-pad text-center">
        {error ? (
          <HuggyImg asset={HUGGIES.explorer} className="js-load-huggy w-[calc(var(--u)*62)]" priority />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element -- a local drawing, already at its size
          <img src="/images/huggies/hub-search.webp" alt="" width={650} height={463} draggable={false} className="huggy js-load-huggy h-auto w-[calc(var(--u)*66)]" />
        )}
        {error ? (
          <div role="alert" className="mt-[calc(var(--u)*4)]">
            <p className="display t-lg">That didn&apos;t work</p>
            <p className="t-body mt-[calc(var(--u)*2)] opacity-80">{error}</p>
            <div className="mt-[calc(var(--u)*6)] flex justify-center gap-3">
              <Key small onClick={onRetry}>Try again</Key>
              <button type="button" className="ghost" onClick={onBack}>
                Back
              </button>
            </div>
          </div>
        ) : (
          <>
            <p className="display t-lg mt-[calc(var(--u)*4)]">
              {subject ? <>Wrapping <span className="serif text-hug">{subject}</span></> : <>Wrapping <span className="serif text-hug">your year</span></>}
            </p>
            <ol className="mt-[calc(var(--u)*6)] w-full space-y-[calc(var(--u)*2.2)] text-left font-mono" aria-live="polite">
              {STEPS.map((s, i) => (
                <li
                  key={s}
                  className="t-sm flex items-center gap-[calc(var(--u)*2.5)] transition-opacity duration-500"
                  style={{ opacity: i > step ? 0.18 : i === step ? 1 : 0.55 }}
                >
                  <span
                    className="grid h-[calc(var(--u)*4.4)] w-[calc(var(--u)*4.4)] shrink-0 place-items-center rounded-full text-[calc(var(--u)*2.6)]"
                    style={{ background: i < step ? "#FFD21E" : "transparent", color: "#0B0F19", boxShadow: i < step ? "none" : "inset 0 0 0 1px rgba(255,255,255,0.35)" }}
                  >
                    {i < step ? "✓" : ""}
                  </span>
                  {i === step ? <Typewriter text={s} thinking={false} /> : s}
                </li>
              ))}
            </ol>
            {retryAt && <QueueNote until={retryAt} />}
          </>
        )}
      </div>
    </div>
  );
}

/** Said plainly when many people unwrap at once. */
function QueueNote({ until }: { until: number }) {
  const [left, setLeft] = useState(() => Math.max(0, Math.ceil((until - Date.now()) / 1000)));
  useEffect(() => {
    const tick = () => setLeft(Math.max(0, Math.ceil((until - Date.now()) / 1000)));
    tick();
    const t = window.setInterval(tick, 1000);
    return () => window.clearInterval(t);
  }, [until]);
  return (
    <p role="status" className="t-sm mt-[calc(var(--u)*5)] w-full rounded-[calc(var(--u)*3)] bg-white/10 px-[calc(var(--u)*4)] py-[calc(var(--u)*3)] text-left font-semibold">
      {left > 0 ? `Lots of people are unwrapping right now. Your turn in about ${left} s, keep this page open.` : "Your turn. Reading the Hub again."}
    </p>
  );
}

function PrivacyDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
      className="m-auto w-[min(640px,92vw)] rounded-[28px] border border-white/10 bg-[#111727] p-0 text-white shadow-2xl backdrop:bg-black/80"
      aria-labelledby="privacy-title"
    >
      <div className="max-h-[85dvh] overflow-y-auto p-6 sm:p-9">
        <div className="flex items-start justify-between gap-4">
          <h2 id="privacy-title" className="display text-[44px]">
            Terms <span className="serif text-hug">&amp; privacy</span>
          </h2>
          <button type="button" className="ghost ghost--icon shrink-0" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>
        <div className="mt-6 space-y-4 text-[16.5px] leading-relaxed text-white/80">
          <p>
            <b className="text-white">Who makes this.</b> This is a personal project for the community. It is not affiliated with, sponsored or
            endorsed by Hugging Face. The Hugging Face name, logo and Huggy belong to Hugging Face.
          </p>
          <p>
            <b className="text-white">What we read.</b> Signing in only tells us who you are. Your Wrapped is built from public
            information on the Hub: your public models, datasets and Spaces, your public likes, papers and profile. Private
            repos are never read. Organization Wrapped only uses the organization&apos;s public repos.
          </p>
          <p>
            <b className="text-white">Who can see it.</b> Only you can open your personal Wrapped. Anyone signed in can open an
            organization&apos;s Wrapped, because it only uses public data.
          </p>
          <p>
            <b className="text-white">The AI part.</b> An open language model writes a few playful lines: your nickname, the opening, a roast
            and a guess about 2027. It never writes figures: every number and date is computed from the Hub.
          </p>
          <p>
            <b className="text-white">The community wall.</b> Every Wrapped you unwrap, yours or an organization&apos;s, adds
            its share card (the image) to the community wall with the Hugging Face username it belongs to. Anyone signed in
            can see the wall. If you don&apos;t want that, please don&apos;t unwrap. Changed your mind? Ask for its removal in the{" "}
            <a href={DISCUSSIONS_URL} target="_blank" rel="noreferrer" className="font-semibold text-white underline underline-offset-4">
              Space discussions
            </a>
            , from the account on the card (or from a member of the organization), and the card and its saved summary will be
            deleted. Unwrapping again adds a new one.
          </p>
          <p>
            <b className="text-white">What we keep.</b> The card, and a summary of the public numbers behind it: counts,
            months and hours of activity, top topics, persona and unlocked Huggies, plus the public organizations you belong
            to, the lines the AI wrote for you and who your Hub Twin is, so your Wrapped stays the same when you come back.
            It lives in the app&apos;s own dataset, which is not public. We never store your password, email or access tokens
            there.
          </p>
        </div>
      </div>
    </dialog>
  );
}

const MUTED_KEY = "hfw26_music_muted";

/** True when the person turned the music off in this visit. Every new visit starts with music. */
function musicMuted(): boolean {
  try {
    return window.sessionStorage.getItem(MUTED_KEY) === "1";
  } catch {
    return false;
  }
}

function rememberMusicMuted(muted: boolean): void {
  try {
    if (muted) window.sessionStorage.setItem(MUTED_KEY, "1");
    else window.sessionStorage.removeItem(MUTED_KEY);
  } catch {
    /* storage unavailable: the default (music on) applies next time */
  }
}
