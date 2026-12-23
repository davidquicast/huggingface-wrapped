"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";

type FsDoc = Document & {
  webkitFullscreenElement?: Element | null;
  webkitFullscreenEnabled?: boolean;
  webkitExitFullscreen?: () => Promise<void> | void;
};
type FsEl = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void };

function fsElement(): Element | null {
  const d = document as FsDoc;
  return d.fullscreenElement ?? d.webkitFullscreenElement ?? null;
}

/** True when this browser can put an element in real fullscreen (not iPhone Safari). */
export function nativeFullscreenAvailable(): boolean {
  if (typeof document === "undefined") return false;
  const d = document as FsDoc;
  return Boolean(d.fullscreenEnabled || d.webkitFullscreenEnabled);
}

/**
 * Immersive story mode. Always switches the player to a fixed, edge-to-edge
 * layout (CSS), and also asks for real fullscreen where the Fullscreen API
 * exists (with the webkit prefix as a fallback). On iPhone Safari, where
 * elements can't go fullscreen, the CSS mode alone is the graceful fallback.
 * Leaving native fullscreen (Esc, system gesture) leaves immersive mode too.
 */
export function useImmersive(target: RefObject<HTMLElement | null>) {
  const [on, setOn] = useState(false);
  const [native, setNative] = useState(false);
  const usedNative = useRef(false);

  useEffect(() => setNative(nativeFullscreenAvailable()), []);

  const enter = useCallback(async () => {
    setOn(true);
    const el = target.current as FsEl | null;
    if (!el || !nativeFullscreenAvailable() || fsElement()) return;
    try {
      if (el.requestFullscreen) await el.requestFullscreen({ navigationUI: "hide" });
      else await el.webkitRequestFullscreen?.();
      usedNative.current = true;
    } catch {
      usedNative.current = false; // CSS immersive mode still applies
    }
  }, [target]);

  const exit = useCallback(async () => {
    setOn(false);
    const d = document as FsDoc;
    if (fsElement()) {
      try {
        if (d.exitFullscreen) await d.exitFullscreen();
        else await d.webkitExitFullscreen?.();
      } catch {
        /* already out */
      }
    }
    usedNative.current = false;
  }, []);

  const toggle = useCallback(() => (on ? exit() : enter()), [on, enter, exit]);

  useEffect(() => {
    const onChange = () => {
      if (!fsElement() && usedNative.current) {
        usedNative.current = false;
        setOn(false);
      }
    };
    document.addEventListener("fullscreenchange", onChange);
    document.addEventListener("webkitfullscreenchange", onChange);
    return () => {
      document.removeEventListener("fullscreenchange", onChange);
      document.removeEventListener("webkitfullscreenchange", onChange);
    };
  }, []);

  // Leaving the story (unmount) always restores the page.
  useEffect(
    () => () => {
      if (fsElement()) void (document as FsDoc).exitFullscreen?.().catch(() => undefined);
    },
    [],
  );

  return { on, native, enter, exit, toggle };
}
