"use client";

import { LayoutGrid, LogOut, Pause, Play, RotateCcw, Shield, Shuffle } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { MeInfo, SessionUser } from "@/lib/client-api";
import { calmMotion } from "@/lib/perf/lite";
import { Avatar, HfLogo, ProBadge, cx } from "@/components/ui/primitives";

export type AppView = "home" | "story" | "gallery";

function Tool({
  label,
  onClick,
  pressed,
  children,
  wide,
  ...rest
}: {
  label: string;
  onClick: () => void;
  pressed?: boolean;
  children: ReactNode;
  wide?: boolean;
  "data-sound-toggle"?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-pressed={pressed}
      title={label}
      {...rest}
      className={cx("ghost", !wide && "ghost--icon", wide && "max-md:w-10 max-md:justify-center max-md:px-0")}
    >
      {children}
      {wide && <span className="max-md:hidden">{label}</span>}
    </button>
  );
}

const EQ_REST = [0.25, 0.45, 0.32, 0.38];

/**
 * Equaliser: flat when muted; with music on it steps on every eighth note
 * (about three small repaints a second instead of an endless 60 fps animation).
 */
function Equalizer({ on }: { on: boolean }) {
  const [bars, setBars] = useState(EQ_REST);
  useEffect(() => {
    if (!on) {
      setBars(EQ_REST);
      return;
    }
    const step = () => {
      if (document.visibilityState === "visible") setBars(EQ_REST.map(() => 0.3 + Math.random() * 0.7));
    };
    step();
    if (calmMotion()) return;
    const t = window.setInterval(step, 357);
    return () => window.clearInterval(t);
  }, [on]);
  return (
    <span className="flex h-4 items-end gap-[2px]" aria-hidden>
      {bars.map((h, i) => (
        <span key={i} className="w-[3px] rounded-full bg-current" style={{ height: `${h * 100}%` }} />
      ))}
    </span>
  );
}

export function TopBar({
  view,
  user,
  me,
  soundOn,
  autoplay,
  onHome,
  onGallery,
  onToggleSound,
  onToggleAutoplay,
  onReplay,
  onSwitch,
  onPrivacy,
  onSignOut,
}: {
  view: AppView;
  user: SessionUser | null;
  me: MeInfo | null;
  soundOn: boolean;
  autoplay: boolean;
  onHome: () => void;
  onGallery: () => void;
  onToggleSound: () => void;
  onToggleAutoplay: () => void;
  onReplay: () => void;
  onSwitch: () => void;
  onPrivacy: () => void;
  onSignOut: () => void;
}) {
  const [menu, setMenu] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 24);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  // Mark the page when it runs inside the Hugging Face Space page (see globals.css).
  useEffect(() => {
    let framed = false;
    try {
      framed = window.self !== window.top;
    } catch {
      framed = true;
    }
    const anc = (window.location as Location & { ancestorOrigins?: DOMStringList }).ancestorOrigins;
    const parent = anc && anc.length ? anc[anc.length - 1] : document.referrer;
    const byHub = framed && /^https:\/\/huggingface\.co(\/|$)/.test(parent ?? "");
    if (byHub) document.documentElement.dataset.hubFrame = "";
  }, []);
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const close = (e: PointerEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenu(false);
    };
    window.addEventListener("pointerdown", close);
    return () => window.removeEventListener("pointerdown", close);
  }, [menu]);

  return (
    <header
      className="app-topbar sticky top-0 z-40 flex h-[var(--topbar-h)] items-center justify-between gap-3 px-[var(--gutter)] transition-[background,box-shadow] duration-500"
      style={{
        color: "var(--fg)",
        // Solid, no backdrop blur: it would be recomputed every frame over the moving background.
        background: scrolled ? "color-mix(in srgb, var(--bg) 94%, transparent)" : "transparent",
        boxShadow: scrolled ? "0 1px 0 rgba(255,255,255,0.06)" : "none",
      }}
    >
      <button
        type="button"
        onClick={onHome}
        className="group flex shrink-0 items-center gap-2.5 rounded-full"
        aria-label="Hugging Face Wrapped 2026, home"
      >
        <span className="transition-transform duration-500 group-hover:rotate-[-12deg] group-hover:scale-110">
          <HfLogo size={30} />
        </span>
        <span className="text-[17px] font-bold tracking-tight max-sm:hidden">Hugging Face</span>
        <span className="h-5 w-px bg-[var(--line)] max-sm:hidden" />
        <span className="serif text-[21px] leading-none">Wrapped</span>
        <span className="label rounded-md bg-hug px-1.5 py-[3px] text-[10px] text-ink max-[400px]:hidden">2026</span>
      </button>

      <nav className="flex shrink-0 items-center gap-1 min-[380px]:gap-1.5 sm:gap-2" aria-label="Controls">
        {view === "story" && (
          <>
            <Tool label={autoplay ? "Pause" : "Auto-play"} onClick={onToggleAutoplay} pressed={autoplay} wide>
              {autoplay ? <Pause size={15} strokeWidth={2.5} /> : <Play size={15} strokeWidth={2.5} />}
            </Tool>
            <span className="max-sm:hidden">
              <Tool label="Replay" onClick={onReplay}>
                <RotateCcw size={15} strokeWidth={2.5} />
              </Tool>
            </span>
            <Tool label="Switch Wrapped" onClick={onSwitch} wide>
              <Shuffle size={15} strokeWidth={2.5} />
            </Tool>
          </>
        )}
        {view !== "story" && user && (
          <Tool label="Community wall" onClick={onGallery} pressed={view === "gallery"} wide>
            <LayoutGrid size={15} strokeWidth={2.5} />
          </Tool>
        )}

        <Tool label={soundOn ? "Turn music off" : "Turn music on"} onClick={onToggleSound} pressed={soundOn} data-sound-toggle>
          <Equalizer on={soundOn} />
        </Tool>

        {!user && (
          <Tool label="Terms & privacy" onClick={onPrivacy}>
            <Shield size={15} strokeWidth={2.5} />
          </Tool>
        )}

        {user && (
          <div ref={menuRef} className="relative ml-1">
            <button
              type="button"
              onClick={() => setMenu((m) => !m)}
              aria-expanded={menu}
              aria-label="Account"
              className="rounded-full transition-transform hover:scale-105"
            >
              <Avatar src={user.avatarUrl} name={user.displayName} size={38} isPro={me?.isPro} />
            </button>
            {menu && (
              <div
                className="absolute right-0 top-full mt-2 w-64 overflow-hidden rounded-2xl border border-[var(--line)] p-1.5 shadow-2xl"
                style={{ background: "color-mix(in srgb, var(--bg) 94%, var(--fg))" }}
              >
                <div className="flex items-center gap-3 px-3 py-3">
                  <Avatar src={user.avatarUrl} name={user.displayName} size={36} isPro={me?.isPro} />
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 truncate font-bold">
                      <span className="truncate">{user.displayName}</span>
                      {me?.isPro && <ProBadge />}
                    </p>
                    <p className="truncate text-sm opacity-60">@{user.username}</p>
                  </div>
                </div>
                <div className="my-1 h-px bg-[var(--line)]" />
                {[
                  { label: "Terms & privacy", icon: <Shield size={15} />, run: onPrivacy },
                  { label: "Sign out", icon: <LogOut size={15} />, run: onSignOut },
                ].map((it) => (
                  <button
                    key={it.label}
                    type="button"
                    onClick={() => {
                      setMenu(false);
                      it.run();
                    }}
                    className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-[15px] font-semibold hover:bg-[color-mix(in_srgb,var(--fg)_8%,transparent)]"
                  >
                    {it.icon}
                    {it.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </nav>
    </header>
  );
}
