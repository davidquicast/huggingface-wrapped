import { ServerBusyError } from "@/infrastructure/runtime/gate";

/** 503 + Retry-After for work refused at capacity (null for any other error). The app retries by itself (client-api.ts). */
export function busyResponse(err: unknown): Response | null {
  if (!(err instanceof ServerBusyError)) return null;
  return Response.json(
    { error: err.message, code: "busy", retryAfterSec: err.retryAfterSec },
    { status: 503, headers: { "Retry-After": String(err.retryAfterSec), "Cache-Control": "no-store" } },
  );
}
