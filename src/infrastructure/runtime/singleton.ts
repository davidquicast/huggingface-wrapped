/**
 * One instance per process. Route handlers and instrumentation.ts are bundled
 * separately, so a plain module-level Map can exist twice; state that must be
 * shared (queues, limits, revoked sessions) lives on globalThis instead.
 */
export function singleton<T>(name: string, init: () => T): T {
  const store = globalThis as unknown as Record<symbol, T | undefined>;
  const key = Symbol.for(`hfw26:${name}`);
  return (store[key] ??= init());
}
