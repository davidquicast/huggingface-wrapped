const HUB = "https://huggingface.co";

/** People who never set a picture have a site-relative one ("/avatars/…svg"). Only Hub hosts are kept. */
export function absoluteAvatar(url: string | undefined): string | undefined {
  if (!url) return undefined;
  const abs = url.startsWith("/") ? `${HUB}${url}` : url;
  try {
    const u = new URL(abs);
    return u.protocol === "https:" && (u.hostname === "huggingface.co" || u.hostname.endsWith(".huggingface.co")) ? u.toString() : undefined;
  } catch {
    return undefined;
  }
}
