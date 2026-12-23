"use client";

import { useState } from "react";

/**
 * Test-only panel: open the Wrapped of any public user or organization without
 * signing in as them. Rendered only when the server enables preview mode
 * (WRAPPED_PREVIEW=true, see src/infrastructure/security/preview-mode.ts).
 * Previews are never published to the community wall and have no Hub Twin.
 */
export function PreviewPanel({ onPreview }: { onPreview: (kind: "user" | "organization", handle: string) => void }) {
  const [kind, setKind] = useState<"user" | "organization">("user");
  const [handle, setHandle] = useState("");
  const clean = handle.trim().replace(/^@/, "");
  const valid = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/.test(clean);

  return (
    <section className="border-t border-white/[0.06] bg-[#0d1220]" aria-label="Test mode">
      <form
        className="mx-auto flex max-w-[1440px] flex-wrap items-center gap-3 px-[var(--gutter)] py-5"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid) onPreview(kind, clean);
        }}
      >
        <span className="label rounded-full border border-[#FFD21E]/40 px-2.5 py-1 text-[10.5px] text-[#FFD21E]">Test mode</span>
        <p className="mr-auto text-[14px] text-white/60">Preview anyone&apos;s Wrapped. Not published to the wall.</p>
        <div className="flex overflow-hidden rounded-full border border-white/15 text-[13px] font-semibold" role="radiogroup" aria-label="Account type">
          {(["user", "organization"] as const).map((k) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={kind === k}
              onClick={() => setKind(k)}
              className={`px-3.5 py-2 transition-colors ${kind === k ? "bg-white text-[#0B0F19]" : "text-white/70 hover:text-white"}`}
            >
              {k === "user" ? "User" : "Org"}
            </button>
          ))}
        </div>
        <input
          value={handle}
          onChange={(e) => setHandle(e.target.value)}
          placeholder={kind === "user" ? "username" : "organization"}
          aria-label="Handle"
          spellCheck={false}
          autoCapitalize="off"
          className="w-[min(240px,60vw)] rounded-full border border-white/15 bg-transparent px-4 py-2 font-mono text-[14px] text-white placeholder:text-white/35 focus:border-white/40 focus:outline-none"
        />
        <button
          type="submit"
          disabled={!valid}
          className="rounded-full bg-[#FFD21E] px-4 py-2 text-[14px] font-bold text-[#0B0F19] transition-opacity disabled:opacity-40"
        >
          Preview
        </button>
      </form>
    </section>
  );
}
