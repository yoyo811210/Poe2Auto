// Trade site: league list (the only request made from here; public, no login) and links.
// We never call the search API: links are opened in the user's browser.
import { app, net } from 'electron';
import { TRADE_HOSTS } from '../../core/src/trade.ts';
import { gggUserAgent } from './userAgent.ts';
import type { TradeLeague, TradeServer } from '../../shared/types.ts';

export { tradeUrl } from '../../core/src/trade.ts';

const FALLBACK: Record<TradeServer, TradeLeague[]> = {
  intl: [{ id: 'Standard', text: 'Standard' }],
  tw: [{ id: '標準模式', text: '標準模式' }],
};

const CACHE_MS = 6 * 60 * 60 * 1000;
const cache = new Map<TradeServer, { at: number; leagues: TradeLeague[] }>();

export function isTradeServer(v: unknown): v is TradeServer {
  return v === 'intl' || v === 'tw';
}

/** PoE2 leagues, newest first (the site lists the current league first, then its hardcore twin). */
export async function tradeLeagues(server: TradeServer): Promise<TradeLeague[]> {
  const hit = cache.get(server);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.leagues;
  try {
    const res = await net.fetch(`${TRADE_HOSTS[server]}/api/trade2/data/leagues`, {
      headers: { 'User-Agent': gggUserAgent(), Accept: 'application/json' },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = await res.json() as { result?: Array<{ id?: unknown; text?: unknown; realm?: unknown }> };
    const leagues = (body.result ?? [])
      .filter(l => typeof l.id === 'string' && (l.realm === undefined || l.realm === 'poe2'))
      .map(l => ({ id: String(l.id), text: typeof l.text === 'string' ? l.text : String(l.id) }));
    if (!leagues.length) throw new Error('empty league list');
    cache.set(server, { at: Date.now(), leagues });
    return leagues;
  } catch (err) {
    console.warn(`trade leagues (${server}) unavailable:`, err);
    return hit?.leagues ?? FALLBACK[server];
  }
}


// Trade mod texts in Chinese, keyed by the stat id (ids are the same on both servers).
let zhStats: { at: number; map: Map<string, string> } | undefined;
export async function tradeStatsZh(): Promise<Map<string, string>> {
  if (zhStats && Date.now() - zhStats.at < CACHE_MS) return zhStats.map;
  try {
    const res = await net.fetch(`${TRADE_HOSTS.tw}/api/trade2/data/stats`, {
      headers: { 'User-Agent': gggUserAgent(), Accept: 'application/json' },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = await res.json() as { result?: Array<{ entries?: Array<{ id?: unknown; text?: unknown }> }> };
    const map = new Map<string, string>();
    for (const g of body.result ?? []) for (const e of g.entries ?? []) {
      if (typeof e.id === 'string' && typeof e.text === 'string' && !map.has(e.id)) map.set(e.id, e.text);
    }
    if (map.size < 500) throw new Error('stat list looks incomplete');
    zhStats = { at: Date.now(), map };
    return map;
  } catch (err) {
    console.warn('trade stats (tw) unavailable:', err);
    return zhStats?.map ?? new Map();
  }
}
