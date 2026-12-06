// Trade site rate limits: the published rules (X-Rate-Limit-Ip), the server's own state header
// and Retry-After. Kept free of Electron so it can be tested on its own.
export type Rule = { hits: number; period: number };
// `chain` serialises requests per bucket, so two at once can't both see a free slot.
export interface Bucket { rules: Rule[]; history: number[]; blockedUntil: number; chain?: Promise<void> }

/** "5:10:60,15:60:300" -> rules (hits per period seconds; the third number is the penalty). */
export function parseRateRules(header: string | null): Rule[] | undefined {
  if (!header) return undefined;
  const rules = header.split(',').map(part => part.split(':').map(Number))
    .filter(p => p.length >= 2 && p[0] > 0 && p[1] > 0).map(([hits, period]) => ({ hits, period }));
  return rules.length ? rules : undefined;
}

/** Milliseconds to wait before the next request stays inside every rule (one hit kept spare). */
export function waitNeeded(b: Bucket, now: number): number {
  let wait = Math.max(0, b.blockedUntil - now);
  for (const r of b.rules) {
    const windowMs = r.period * 1000;
    const recent = b.history.filter(t => now - t < windowMs).sort((x, y) => x - y);
    const allowed = Math.max(1, r.hits - 1);
    if (recent.length >= allowed) wait = Math.max(wait, recent[recent.length - allowed] + windowMs - now + 50);
  }
  return wait;
}

/**
 * The server's own count of our recent requests ("X-Rate-Limit-Ip-State": hits:period:blocked):
 * after an app restart our history is empty but the server's isn't, so missing hits are filled in.
 */
export function syncRateState(b: Bucket, header: string | null, now: number): void {
  if (!header) return;
  for (const part of header.split(',')) {
    const [hits, period, blocked] = part.split(':').map(Number);
    if (!(period > 0)) continue;
    if (blocked > 0) b.blockedUntil = Math.max(b.blockedUntil, now + blocked * 1000);
    const recent = b.history.filter(t => now - t < period * 1000).length;
    for (let i = recent; i < hits; i++) b.history.push(now);
  }
}
