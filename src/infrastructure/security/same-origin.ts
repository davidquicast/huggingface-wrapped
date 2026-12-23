import { resolvePublicOrigin } from "@/infrastructure/auth/oauth";

/**
 * CSRF guard for state-changing requests. Browsers send Sec-Fetch-Site on every
 * request; when it is missing (old browsers), the Origin header must match
 * this app. Requests with neither are refused: the app's own pages always send
 * one of the two.
 */
export function isSameOriginRequest(req: Request): boolean {
  const site = req.headers.get("sec-fetch-site");
  if (site) return site === "same-origin";
  const origin = req.headers.get("origin");
  if (!origin) return false;
  try {
    return new URL(origin).origin === new URL(resolvePublicOrigin(req)).origin;
  } catch {
    return false;
  }
}

/** JSON body required (a cross-site HTML form cannot send it without a CORS preflight). */
export function isJsonRequest(req: Request): boolean {
  return (req.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json");
}

/**
 * Guard for every state-changing route. Returns a 403 response to send, or null
 * when the request may proceed. `json`: the route reads a JSON body.
 */
export function csrfRejection(req: Request, opts: { json: boolean }): Response | null {
  if (!isSameOriginRequest(req) || (opts.json && !isJsonRequest(req))) {
    return Response.json({ error: "Forbidden" }, { status: 403, headers: { "Cache-Control": "no-store" } });
  }
  return null;
}
