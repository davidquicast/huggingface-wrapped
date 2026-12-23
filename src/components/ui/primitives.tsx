"use client";

/* eslint-disable @next/next/no-img-element -- local assets + HF avatars, already sized */
import { ArrowRight } from "lucide-react";
import { useState } from "react";
import type { ButtonHTMLAttributes, CSSProperties, ReactNode } from "react";
import { huggyById, huggyFile, type HuggyAsset } from "@/domain/huggy-catalog";

export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export function ProBadge({ className, style }: { className?: string; style?: CSSProperties }) {
  return (
    <span className={cx("pro-badge", className)} style={style} aria-label="PRO member">
      <span>PRO</span>
    </span>
  );
}

/** Avatar with the official animated PRO ring (or a quiet hairline ring). */
export function Avatar({
  src,
  name,
  size,
  isPro,
  className,
}: {
  src?: string;
  name: string;
  size: number | string;
  isPro?: boolean;
  className?: string;
}) {
  // A picture that fails to load falls back to the initial.
  const [broken, setBroken] = useState<string | null>(null);
  const dim = typeof size === "number" ? `${size}px` : size;
  return (
    <span
      className={cx("relative inline-grid shrink-0 place-items-center rounded-full", isPro && "pro-ring", className)}
      style={{
        width: dim,
        height: dim,
        padding: isPro ? `calc(${dim} * 0.06)` : 0,
        background: isPro ? undefined : "transparent",
        boxShadow: isPro ? undefined : "0 0 0 1px var(--line)",
      }}
    >
      {src && broken !== src ? (
        <img
          src={src}
          alt=""
          className="h-full w-full rounded-full object-cover"
          style={{ background: "#fff" }}
          referrerPolicy="no-referrer"
          draggable={false}
          onError={() => setBroken(src)}
        />
      ) : (
        <span
          className="grid h-full w-full place-items-center rounded-full bg-hug font-black text-ink"
          style={{ fontSize: `calc(${dim} * 0.42)` }}
          aria-hidden
        >
          {name.charAt(0).toUpperCase()}
        </span>
      )}
    </span>
  );
}

export function HuggyImg({
  id,
  asset,
  className,
  style,
  alt = "",
  priority,
}: {
  id?: string;
  asset?: HuggyAsset;
  className?: string;
  style?: CSSProperties;
  alt?: string;
  priority?: boolean;
}) {
  const a = asset ?? huggyById(id ?? "explorer");
  return (
    <img
      src={huggyFile(a)}
      alt={alt}
      className={cx("huggy", className)}
      style={style}
      draggable={false}
      loading={priority ? "eager" : "lazy"}
      decoding="async"
    />
  );
}

/** A Huggy as a plain shape, to keep who it is a surprise: dark on light colours, pale on dark ones. */
export function silhouette(onDark: boolean): CSSProperties {
  return onDark ? { filter: "brightness(0) invert(1)", opacity: 0.22 } : { filter: "brightness(0)", opacity: 0.85 };
}

export function HfLogo({ size = 32 }: { size?: number }) {
  return <img src="/images/huggies/hf-logo.png" alt="" width={size} height={size} draggable={false} />;
}

/**
 * Primary action. Magnetic (follows the pointer a little), a label that rolls
 * on hover, a light sweep, an arrow orb that leans in and a real press.
 */
export function Key({
  children,
  dark,
  small,
  icon,
  className,
  onPointerMove,
  onPointerLeave,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { dark?: boolean; small?: boolean; icon?: ReactNode }) {
  return (
    <button
      type="button"
      className={cx("key", dark && "key--dark", small && "key--sm", className)}
      onPointerMove={(e) => {
        const el = e.currentTarget;
        if (e.pointerType !== "touch") {
          const r = el.getBoundingClientRect();
          el.style.setProperty("--kx", `${((e.clientX - r.left) / r.width - 0.5) * 10}px`);
          el.style.setProperty("--ky", `${((e.clientY - r.top) / r.height - 0.5) * 8}px`);
          el.style.setProperty("--gx", `${((e.clientX - r.left) / r.width) * 100}%`);
        }
        onPointerMove?.(e);
      }}
      onPointerLeave={(e) => {
        e.currentTarget.style.setProperty("--kx", "0px");
        e.currentTarget.style.setProperty("--ky", "0px");
        onPointerLeave?.(e);
      }}
      {...rest}
    >
      <span className="key-roll">
        <span>{children}</span>
        <span aria-hidden>{children}</span>
      </span>
      <span className="key-orb" aria-hidden>
        <span className="key-orb-in">{icon ?? <ArrowRight size={small ? 16 : 18} strokeWidth={2.5} />}</span>
        <span className="key-orb-in key-orb-in--next">{icon ?? <ArrowRight size={small ? 16 : 18} strokeWidth={2.5} />}</span>
      </span>
    </button>
  );
}

export function Spinner({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cx("inline-block h-[1em] w-[1em] animate-spin rounded-full border-2 border-current border-r-transparent", className)}
    />
  );
}
