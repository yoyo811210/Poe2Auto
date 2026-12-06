// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
// Network contract. This module never talks to the network itself: every request goes through an
// injected Http function (wired by the app to its rate limiter and User-Agent). Responses are cached
// in memory with poe2brain's TTL rules (http.get_cached_json, allow_stale_on_error).

export type HttpBucket = 'scout' | 'trade-search' | 'trade-fetch' | 'trade-exchange' | 'trade-data';

export interface HttpRequest {
  url: string;
  method?: 'GET' | 'POST';
  /** JSON body for POST (trade2 search / exchange). */
  body?: unknown;
  /** Rate-limit bucket the request belongs to. */
  bucket: HttpBucket;
}

/** Resolves with the parsed JSON body; rejects on network / HTTP errors (status >= 400). */
export type Http = (req: HttpRequest) => Promise<unknown>;

export const POE2SCOUT_API_BASE_URL = 'https://api.poe2scout.com';

/** Official trade2 servers: international and Taiwan (same API shape). */
export type Realm = 'intl' | 'tw';
export const TRADE_HOSTS: Readonly<Record<Realm, string>> = {
  intl: 'https://www.pathofexile.com',
  tw: 'https://pathofexile.tw',
};

export const DEFAULT_LEAGUE = 'Forbidden Rites';
export const DEFAULT_ECONOMY_TTL_SECONDS = 900;
export const STATIC_DATA_TTL_SECONDS = 4 * 3600;

/** English / Chinese SC, HC, SSF and HCSSF shorthands -> the league name used by the APIs (config.normalize_league_name). */
export function normalizeLeagueName(league: string | null | undefined, base = DEFAULT_LEAGUE): string {
  const raw = (league || base).trim();
  if (!raw) return base;
  const low = raw.toLowerCase().replace(/\s+/g, ' ');
  const b = base.toLowerCase();
  if (['sc', 'softcore', b, '普通', '赛季', '賽季', '当前赛季', '當前賽季', '禁忌秘仪', '禁忌秘儀'].includes(low)) return base;
  if (['hc', 'hardcore', `hc ${b}`, `hardcore ${b}`, '专家', '專家', '专家服', '專家服', '专家模式', '專家模式'].includes(low)) return `HC ${base}`;
  if (['ssf', `ssf ${b}`, '独狼', '獨狼', '独狼服', '自力', '自力模式'].includes(low)) return `SSF ${base}`;
  if (['hcssf', 'hc ssf', `hc ssf ${b}`, `hcssf ${b}`, '专家独狼', '專家獨狼', '专家自力', '專家自力'].includes(low)) return `HC SSF ${base}`;
  if (['standard', '永久', '永久服', '標準', '标准'].includes(low)) return 'Standard';
  if (['hardcore standard', 'hc standard', '永久专家', '永久專家'].includes(low)) return 'Hardcore';
  return raw;
}

interface CacheEntry { at: number; value: unknown }

/** In-memory JSON cache: fresh within ttl; on fetch error a stale entry is served instead. */
export class TtlCache {
  private entries = new Map<string, CacheEntry>();
  private inflight = new Map<string, Promise<unknown>>();
  now: () => number;
  constructor(now: () => number = () => Date.now() / 1000) {
    this.now = now;
  }

  async get(http: Http, req: HttpRequest, ttlSeconds: number, forceRefresh = false): Promise<unknown> {
    const key = `${req.method ?? 'GET'} ${req.url} ${req.body === undefined ? '' : JSON.stringify(req.body)}`;
    const hit = this.entries.get(key);
    if (!forceRefresh && hit && this.now() - hit.at <= ttlSeconds) return hit.value;
    const pending = this.inflight.get(key);
    if (pending) return pending;
    const p = (async () => {
      try {
        const value = await http(req);
        this.entries.set(key, { at: this.now(), value });
        return value;
      } catch (err) {
        if (hit) return hit.value;
        throw err;
      } finally {
        this.inflight.delete(key);
      }
    })();
    this.inflight.set(key, p);
    return p;
  }

  clear(): void {
    this.entries.clear();
  }
}

/** URL with query parameters (undefined values dropped). */
export function withParams(url: string, params?: Record<string, string | number | undefined>): string {
  if (!params) return url;
  const qs = Object.entries(params).filter(([, v]) => v !== undefined).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`).join('&');
  return qs ? `${url}${url.includes('?') ? '&' : '?'}${qs}` : url;
}
