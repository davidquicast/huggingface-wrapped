/**
 * Optional token for PUBLIC Hub reads, only to get the authenticated rate
 * limit (anonymous: 500 requests / 5 min per IP, shared by every visitor of
 * the Space; authenticated: much higher).
 *
 * HF_PUBLIC_READ_TOKEN MUST be a fine-grained token with no permission selected,
 * or belong to an empty account. A broader token can see private repos, and
 * activity feeds / like lists carry no "private" flag, so
 * a token of anyone with private access could leak private repo names into a
 * Wrapped. Listings are still filtered on `private` as a second guard.
 * Never the dataset write token (HF_TOKEN).
 */
export function hubReadHeaders(base: Record<string, string>): Record<string, string> {
  const t = process.env.HF_PUBLIC_READ_TOKEN?.trim();
  return t ? { ...base, Authorization: `Bearer ${t}` } : base;
}
