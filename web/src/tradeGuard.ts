// Market tab guards (UI only, #333 / spec §3.5). Pure helpers so they can be tested with fake
// responses. They never touch the official API themselves and never repeat a search on their own.
// The real throttling stays in desktop/src/tradeApi.ts.

/** Same search within this window counts as one press. */
export const MERGE_MS = 1000;
/** After a search finishes the button stays off for this long (UI cooldown only). */
export const COOLDOWN_MS = 2000;
/** A rate-limit wait up to this long is shown as a countdown and then continues once. */
export const AUTO_WAIT_S = 10;

/**
 * Wraps a search runner: while one is running, or the same key was started less than MERGE_MS ago,
 * further calls get the same promise instead of sending another request.
 */
export function createCoalescer(now: () => number = Date.now, mergeMs = MERGE_MS) {
  let inflight: Promise<unknown> | undefined;
  let lastKey: string | undefined;
  let lastAt = -Infinity;
  let lastPromise: Promise<unknown> | undefined;
  return function coalesce<T>(key: string, run: () => Promise<T>): Promise<T> {
    if (inflight) return inflight as Promise<T>;
    if (key === lastKey && lastPromise && now() - lastAt < mergeMs) return lastPromise as Promise<T>;
    const p = run();
    lastKey = key; lastAt = now(); lastPromise = p;
    inflight = p;
    const clear = () => { if (inflight === p) inflight = undefined; };
    p.then(clear, clear);
    return p;
  };
}

/** Whole seconds left until `until` (0 when over). */
export const secondsLeft = (until: number, nowMs: number): number => Math.max(0, Math.ceil((until - nowMs) / 1000));

/**
 * If an error message from the trade API is a rate-limit notice, how many seconds to wait.
 * Matches the Chinese and English texts of tradeApi.ts (own wait guard and HTTP 429).
 */
export function rateLimitWait(message: string | undefined): number | undefined {
  if (!message) return undefined;
  if (!/太頻繁|限制查詢|Too many trade searches|limiting our requests/i.test(message)) return undefined;
  const m = message.match(/(\d+)\s*(?:秒|s\b)/);
  return m ? Number(m[1]) : 60;
}

export type AdvancedKey = 'server' | 'league' | 'focus' | 'levelCap';

/** Which settings inside "Advanced" differ from the defaults (shown in the collapsed header). */
export function advancedChanges(
  s: { server: string; league: string; focus: string; levelCap: boolean },
  defaultServer: string,
): AdvancedKey[] {
  const out: AdvancedKey[] = [];
  if (s.server !== defaultServer) out.push('server');
  if (s.league) out.push('league');
  if (s.focus !== 'balanced') out.push('focus');
  if (!s.levelCap) out.push('levelCap');
  return out;
}
