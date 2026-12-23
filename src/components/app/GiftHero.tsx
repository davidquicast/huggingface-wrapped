"use client";

/* eslint-disable @next/next/no-img-element -- HF avatars */
import gsap from "gsap";
import { useGSAP } from "@gsap/react";
import { SplitText } from "gsap/SplitText";
import { Building2, Check, TriangleAlert, User } from "lucide-react";
import { useMemo, useRef, useState, type FormEvent } from "react";
import { PALETTES } from "@/design/tokens";
import type { MeInfo, SessionUser } from "@/lib/client-api";
import { Aura } from "@/components/ui/Aura";
import { Avatar, HfLogo, Key, cx } from "@/components/ui/primitives";

gsap.registerPlugin(useGSAP, SplitText);

const HANDLE_RX = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/;
const INK = "#0B0F19";
const PAPER = { ...PALETTES.lemon, bg: "#FFD21E", fg: INK, accent: INK, dark: false };

type Target = { kind: "me" } | { kind: "org"; handle: string; name?: string; avatarUrl?: string };

/** Satin ribbon band (vertical or horizontal), ink with two hairline pinstripes. */
function Band({ dir, className, style }: { dir: "v" | "h"; className?: string; style?: React.CSSProperties }) {
  const v = dir === "v";
  return (
    <div
      className={cx("js-band absolute", className)}
      style={{
        background: `linear-gradient(${v ? "90deg" : "180deg"}, #05070d 0%, #1b2233 38%, #262f45 50%, #1b2233 62%, #05070d 100%)`,
        boxShadow: "0 0 0 1px rgba(0,0,0,0.25), 0 10px 30px -10px rgba(0,0,0,0.45)",
        ...style,
      }}
      aria-hidden
    >
      <span
        className="absolute"
        style={
          v
            ? { inset: "0 18%", borderLeft: "1px solid rgba(255,210,30,0.55)", borderRight: "1px solid rgba(255,210,30,0.55)" }
            : { inset: "18% 0", borderTop: "1px solid rgba(255,210,30,0.55)", borderBottom: "1px solid rgba(255,210,30,0.55)" }
        }
      />
    </div>
  );
}

/** The bow, drawn flat with satin shading. */
function Bow({ className, style }: { className?: string; style?: React.CSSProperties }) {
  return (
    <svg viewBox="0 0 220 150" className={cx("js-bow absolute", className)} style={style} aria-hidden>
      <defs>
        <linearGradient id="bow-satin" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#2a3349" />
          <stop offset="0.5" stopColor="#141a29" />
          <stop offset="1" stopColor="#05070d" />
        </linearGradient>
      </defs>
      {/* tails */}
      <path d="M104 78 L64 146 L82 138 L92 150 L114 82Z" fill="url(#bow-satin)" />
      <path d="M116 78 L156 146 L138 138 L128 150 L106 82Z" fill="url(#bow-satin)" />
      {/* loops */}
      <path d="M108 72 C70 20, 8 18, 14 62 C18 100, 70 96, 108 78Z" fill="url(#bow-satin)" />
      <path d="M112 72 C150 20, 212 18, 206 62 C202 100, 150 96, 112 78Z" fill="url(#bow-satin)" />
      {/* inner folds */}
      <path d="M100 74 C76 52, 40 44, 34 60" fill="none" stroke="#FFD21E" strokeOpacity="0.55" strokeWidth="1.6" />
      <path d="M120 74 C144 52, 180 44, 186 60" fill="none" stroke="#FFD21E" strokeOpacity="0.55" strokeWidth="1.6" />
      {/* knot */}
      <rect x="94" y="58" width="32" height="32" rx="10" fill="#1b2233" stroke="#05070d" strokeWidth="2" />
      <path d="M100 66 h20" stroke="#FFD21E" strokeOpacity="0.5" strokeWidth="1.4" />
    </svg>
  );
}

/** The gift tag: who this year is for. Swings on hover. */
function GiftTag({ user, me, target, compact }: { user: SessionUser | null; me: MeInfo | null; target: Target; compact?: boolean }) {
  const to =
    target.kind === "org"
      ? { name: target.name || target.handle, handle: target.handle, avatar: target.avatarUrl, pro: false }
      : user
        ? { name: user.displayName, handle: user.username, avatar: user.avatarUrl, pro: Boolean(me?.isPro) }
        : null;
  return (
    <div
      className="js-tag group relative w-full select-none"
      style={{ filter: "drop-shadow(0 18px 24px rgba(11,15,25,0.28))" }}
    >
      <div
        className={cx("relative flex flex-col bg-[#FFFDF4] text-ink", compact ? "gap-2.5 py-3.5 pl-11 pr-4" : "gap-4 py-6 pl-14 pr-6")}
        style={{
          clipPath: `polygon(${compact ? 26 : 34}px 0, 100% 0, 100% 100%, ${compact ? 26 : 34}px 100%, 0 70%, 0 30%)`,
          borderRadius: 14,
        }}
      >
        {/* eyelet */}
        <span className={cx("absolute top-1/2 -translate-y-1/2 rounded-full bg-[#FFD21E] shadow-[inset_0_0_0_3px_#0B0F19]", compact ? "left-[12px] h-3 w-3" : "left-[22px] h-4 w-4")} />
        <div>
          <p className="label flex justify-between text-[10px] text-ink/50">
            <span>To</span>
            {compact && <span className="flex items-center gap-1.5">From your public data</span>}
          </p>
          {to ? (
            <div className="mt-2 flex items-center gap-3">
              {target.kind === "org" ? (
                to.avatar ? (
                  <img src={to.avatar} alt="" className="h-11 w-11 rounded-lg bg-white object-cover ring-1 ring-ink/10" referrerPolicy="no-referrer" />
                ) : (
                  <span className="grid h-11 w-11 place-items-center rounded-lg bg-ink text-lg font-black text-hug">{to.handle[0]?.toUpperCase()}</span>
                )
              ) : (
                <Avatar src={to.avatar} name={to.name} size={44} isPro={to.pro} />
              )}
              <div className="min-w-0">
                <p className="truncate text-[19px] font-black leading-tight tracking-tight">{to.name}</p>
                <p className="truncate font-mono text-[12.5px] text-ink/60">@{to.handle}</p>
              </div>
            </div>
          ) : (
            <p className="serif mt-1 text-[34px] leading-none">you</p>
          )}
        </div>
        <div className={cx("border-t border-dashed border-ink/25", compact && "hidden")} />
        <div className={cx("flex items-center justify-between gap-3", compact && "hidden")}>
          <div>
            <p className="label text-[10px] text-ink/50">From</p>
            <p className="mt-1.5 text-[15px] font-bold">Your public data</p>
          </div>
          <p className="serif text-right text-[22px] leading-none text-ink/80">
            2026
            <span className="block font-mono text-[9.5px] not-italic tracking-[0.14em] text-ink/45">WRAPPED</span>
          </p>
        </div>
      </div>
    </div>
  );
}

export function GiftHero({
  user,
  me,
  authError,
  onSignIn,
  onUnwrapMine,
  onUnwrapOrg,
  onTerms,
}: {
  user: SessionUser | null;
  me: MeInfo | null;
  authError: string | null;
  onSignIn: () => void;
  onUnwrapMine: () => void;
  onUnwrapOrg: (handle: string) => void;
  onTerms: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<"me" | "org">("me");
  const [orgHandle, setOrgHandle] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);

  const orgs = useMemo(() => me?.orgs ?? [], [me]);
  const typedClean = typed.trim().replace(/^@/, "");
  const chosenOrg = orgHandle ?? (HANDLE_RX.test(typedClean) ? typedClean : null);
  const orgInfo = orgs.find((o) => o.name === chosenOrg);
  const target: Target =
    mode === "org" && chosenOrg ? { kind: "org", handle: chosenOrg, name: orgInfo?.fullname, avatarUrl: orgInfo?.avatarUrl } : { kind: "me" };

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        const split = SplitText.create(".js-headline", { type: "lines,words", mask: "lines" });
        gsap
          .timeline({ defaults: { ease: "power4.out" } })
          .from(".js-panel", { scale: 0.96, opacity: 0, duration: 0.8, ease: "power3.out" })
          .from(".js-band", { scaleX: (i) => (i === 0 ? 1 : 0), scaleY: (i) => (i === 0 ? 0 : 1), transformOrigin: "50% 50%", duration: 1, stagger: 0.12 }, 0.35)
          .from(".js-bow", { scale: 0, rotate: -60, transformOrigin: "50% 55%", duration: 1, ease: "back.out(1.8)" }, 0.8)
          .from(".js-string", { opacity: 0, duration: 0.6 }, 1.0)
          .from(".js-tag-wrap", { y: -60, rotate: -30, opacity: 0, duration: 1.2, ease: "elastic.out(1, 0.55)" }, 1.0)
          .from(split.words, { yPercent: 110, stagger: 0.045, duration: 1 }, 0.45)
          .from(".js-rise", { y: 22, opacity: 0, stagger: 0.07, duration: 0.8 }, 0.75);
      });
      return () => mm.revert();
    },
    { scope: ref },
  );

  /** Untie the bow, pull the ribbons, send the tag flying, then go. */
  const unwrap = (then: () => void) => {
    if (leaving) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return then();
    setLeaving(true);
    gsap
      .timeline({ defaults: { ease: "power3.in" }, onComplete: then })
      .to(".js-bow", { scale: 1.25, rotate: 25, duration: 0.18, ease: "power2.out" })
      .to(".js-bow", { scale: 0, rotate: 140, opacity: 0, duration: 0.35 })
      .to(".js-band", { scaleX: (i) => (i === 0 ? 1 : 0), scaleY: (i) => (i === 0 ? 0 : 1), duration: 0.45, stagger: 0.05 }, "<0.05")
      .to(".js-string", { opacity: 0, duration: 0.2 }, "<")
      .to(".js-tag-wrap", { x: 160, y: -260, rotate: 50, opacity: 0, duration: 0.55 }, "<")
      .to(".js-content", { y: -30, opacity: 0, duration: 0.4 }, "<0.1")
      .to(".js-panel", { scaleY: 0.02, opacity: 0, duration: 0.45, ease: "power4.in" }, "<0.15");
  };

  const go = () => {
    if (!user) return onSignIn();
    if (mode === "me") return unwrap(onUnwrapMine);
    if (!chosenOrg) {
      setError(typed ? "That doesn't look like a Hugging Face handle." : "Pick one of your organizations or type a handle.");
      return;
    }
    setError(null);
    unwrap(() => onUnwrapOrg(chosenOrg));
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    go();
  };

  const cta = !user ? "Sign in with Hugging Face" : mode === "me" ? "Unwrap my 2026" : chosenOrg ? `Unwrap @${chosenOrg}` : "Unwrap an organization";

  return (
    <section ref={ref} className="relative px-[var(--gutter)] pb-[clamp(16px,2vw,28px)]">
      <div
        className="js-panel relative isolate mx-auto flex lg:min-h-[calc(100svh-var(--topbar-h)-clamp(16px,2vw,28px))] max-w-[1600px] overflow-hidden rounded-[clamp(22px,2.4vw,40px)] text-ink"
        style={{ background: PAPER.bg }}
      >
        <Aura palette={PAPER} ink={INK} accent={INK} quiet={0.055} cell={64} className="-z-10" />

        {/* Ribbons */}
        <Band dir="v" className="top-0 bottom-0 hidden w-[clamp(36px,3vw,52px)] lg:block" style={{ left: "68%" }} />
        <Band dir="h" className="left-0 right-0 h-[clamp(30px,3vw,52px)]" style={{ bottom: "clamp(56px,9%,96px)" }} />
        <Bow
          className="z-10 w-[clamp(120px,11vw,190px)] max-lg:right-[8%]"
          style={{ bottom: "calc(clamp(56px,9%,96px) - clamp(34px,3.2vw,58px))", left: "calc(68% + clamp(18px,1.5vw,26px))", translate: "-50% 0" }}
        />

        {/* Tag (desktop: hangs in the right column) */}
        <div className="js-tag-wrap pointer-events-auto absolute right-[clamp(24px,4vw,72px)] top-[14%] hidden w-[min(25%,380px)] origin-left lg:block" style={{ rotate: "-7deg" }}>
          <div className="transition-transform duration-700 ease-[cubic-bezier(.3,1.6,.5,1)] hover:rotate-[5deg]" style={{ transformOrigin: "22px 50%" }}>
            <GiftTag user={user} me={me} target={target} />
          </div>
        </div>
        <svg className="pointer-events-none absolute inset-0 hidden h-full w-full lg:block" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
          <path d="M72.6 29 C 76 52, 66 64, 69.6 86" fill="none" stroke={INK} strokeWidth="1.4" vectorEffect="non-scaling-stroke" className="js-string" />
        </svg>

        {/* Content */}
        <div className="js-content relative flex w-full flex-col justify-center px-[clamp(20px,4.4vw,80px)] pb-[clamp(110px,15%,150px)] pt-[clamp(24px,4vw,56px)] lg:w-[64%]">
          <p role="note" className="js-rise flex w-fit items-center gap-2 rounded-xl bg-ink px-2.5 py-1.5 text-[11.5px] font-semibold leading-[1.35] text-white sm:px-3 sm:text-[12.5px]">
            <TriangleAlert size={15} strokeWidth={2.6} className="shrink-0 text-hug" aria-hidden />
            This is a personal project for the community. It is not affiliated with, sponsored or endorsed by Hugging Face.
          </p>
          <h1 className="js-headline display mt-5 text-[clamp(40px,5vw,86px)]">
            <span className="lg:whitespace-nowrap">Your year on the Hub,</span>{" "}
            <span className="serif block text-[1.08em] leading-[0.95]">unwrapped.</span>
          </h1>
          <p className="js-rise mt-4 max-w-[40ch] text-[clamp(17px,1.35vw,21px)] font-semibold leading-snug text-ink/70">
            What you built, what you loved and who you became on Hugging Face this year. A short story told by Huggy, and a card to keep.
          </p>

          {/* Mobile tag */}
          <div className="js-rise mt-5 w-[min(100%,330px)] -rotate-2 lg:hidden">
            <GiftTag user={user} me={me} target={target} compact />
          </div>

          {authError && (
            <p role="alert" className="js-rise mt-5 max-w-md rounded-xl bg-ink px-4 py-3 text-[15px] text-white">
              Sign-in didn&apos;t finish ({authError}). Please try again.
            </p>
          )}

          <form onSubmit={submit} className="js-rise mt-7 max-w-[640px]">
            {user && (
              <fieldset>
                <legend className="label mb-3 text-[10.5px] text-ink/55">Whose 2026?</legend>
                <div className="inline-flex rounded-full bg-ink/[0.08] p-1" role="radiogroup">
                  {(
                    [
                      ["me", "Mine", <User key="u" size={15} strokeWidth={2.5} />],
                      ["org", "An organization", <Building2 key="b" size={15} strokeWidth={2.5} />],
                    ] as const
                  ).map(([k, label, icon]) => (
                    <button
                      key={k}
                      type="button"
                      role="radio"
                      aria-checked={mode === k}
                      onClick={() => {
                        setMode(k);
                        setError(null);
                      }}
                      className={cx(
                        "relative flex h-10 items-center gap-2 rounded-full px-4 text-[15px] font-bold transition-colors duration-300",
                        mode === k ? "bg-ink text-white" : "text-ink/70 hover:text-ink",
                      )}
                    >
                      {icon}
                      {label}
                    </button>
                  ))}
                </div>

                <div
                  className="grid transition-[grid-template-rows,opacity,margin] duration-500 ease-[cubic-bezier(.2,.9,.25,1)]"
                  style={{ gridTemplateRows: mode === "org" ? "1fr" : "0fr", opacity: mode === "org" ? 1 : 0, marginTop: mode === "org" ? 14 : 0 }}
                >
                  <div className="min-h-0 overflow-hidden">
                    {orgs.length > 0 && (
                      <div className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1 pb-2" style={{ maskImage: "linear-gradient(90deg,#000 88%,transparent)", WebkitMaskImage: "linear-gradient(90deg,#000 88%,transparent)" }}>
                        {orgs.slice(0, 16).map((o) => {
                          const on = orgHandle === o.name;
                          return (
                            <button
                              key={o.name}
                              type="button"
                              onClick={() => {
                                setOrgHandle(on ? null : o.name);
                                setTyped("");
                                setError(null);
                              }}
                              aria-pressed={on}
                              className={cx(
                                "flex h-11 shrink-0 items-center gap-2 rounded-full pl-1.5 pr-4 text-[14.5px] font-bold transition-all duration-300",
                                on ? "bg-ink text-white" : "bg-white/70 text-ink hover:bg-white",
                              )}
                              title={o.fullname}
                            >
                              {o.avatarUrl ? (
                                <img src={o.avatarUrl} alt="" className="h-8 w-8 rounded-full bg-white object-cover" referrerPolicy="no-referrer" />
                              ) : (
                                <span className="grid h-8 w-8 place-items-center rounded-full bg-ink/10 text-xs font-black">{o.name[0]}</span>
                              )}
                              {o.name}
                              {on && <Check size={15} strokeWidth={3} />}
                            </button>
                          );
                        })}
                      </div>
                    )}
                    <label className="mt-1 flex h-12 max-w-[420px] items-center rounded-full bg-white/70 pl-5 pr-2 transition-colors focus-within:bg-white">
                      <span className="font-bold text-ink/40">@</span>
                      <input
                        value={typed}
                        onChange={(e) => {
                          setTyped(e.target.value);
                          setOrgHandle(null);
                          setError(null);
                        }}
                        placeholder={orgs.length ? "or any other organization" : "huggingface"}
                        aria-label="Organization handle"
                        className="h-full min-w-0 flex-1 bg-transparent px-1 text-[16px] font-semibold outline-none placeholder:text-ink/35"
                      />
                    </label>
                  </div>
                </div>
              </fieldset>
            )}

            <div className={cx("flex flex-wrap items-center gap-x-6 gap-y-3", user && "mt-6")}>
              <Key dark type="submit" icon={!user ? <HfLogo size={22} /> : undefined} disabled={leaving}>
                {cta}
              </Key>
            </div>
            {error && <p className="mt-3 text-[15px] font-bold text-[#B42318]">{error}</p>}
            <p className="mt-4 max-w-[52ch] text-[13.5px] leading-snug text-ink/60">
              By unwrapping, you agree that the share card and the Hugging Face username it belongs to join the
              community wall, where anyone signed in can see them.{" "}
              <button type="button" onClick={onTerms} className="font-bold text-ink underline decoration-ink/30 underline-offset-[3px] hover:decoration-ink">
                Terms and privacy
              </button>
            </p>
          </form>
        </div>
      </div>
    </section>
  );
}
