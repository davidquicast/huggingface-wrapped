const OVERRIDES: Record<string, string> = {
  zh: "Chinese",
  "zh-hans": "Simplified Chinese",
  "zh-hant": "Traditional Chinese",
  code: "Code",
  multilingual: "Multilingual",
};

let displayNames: Intl.DisplayNames | null = null;
function getDisplayNames(): Intl.DisplayNames | null {
  if (displayNames) return displayNames;
  try {
    displayNames = new Intl.DisplayNames(["en"], { type: "language", fallback: "none" });
  } catch {
    displayNames = null;
  }
  return displayNames;
}

/** Turns a Hub language tag (`en`, `es`, `pt-br`, `jv`) into a readable English name. */
export function formatLanguageLabel(code: string): string {
  const lower = code.trim().toLowerCase();
  if (!lower) return code;
  if (OVERRIDES[lower]) return OVERRIDES[lower]!;
  const dn = getDisplayNames();
  if (dn) {
    try {
      const name = dn.of(lower);
      if (name && name.toLowerCase() !== lower) return name;
    } catch {
      // invalid BCP-47 tag, fall through
    }
  }
  return lower.length <= 3 ? lower.toUpperCase() : lower.charAt(0).toUpperCase() + lower.slice(1);
}

/** True when the code has a readable name ("AAI" has none and means nothing to a reader). */
export function hasLanguageName(code: string): boolean {
  return formatLanguageLabel(code).toLowerCase() !== code.trim().toLowerCase();
}

/** One code per language: "eng" and "en" are the same one ("spa" -> "es"). Unknown codes stay as they are. */
export function canonicalLanguage(code: string): string {
  const lower = code.trim().toLowerCase().replace(/_/g, "-");
  if (!/^[a-z]{3}$/.test(lower)) return lower;
  try {
    return Intl.getCanonicalLocales(lower)[0]?.toLowerCase() ?? lower;
  } catch {
    return lower;
  }
}
