// Official trade site API (anonymous, same endpoints the site's own page uses): search, then
// fetch 10 listings at a time. We respect the site's published rate limits (X-Rate-Limit-Ip)
// and Retry-After, and never retry around them: when a wait would be long we tell the user.
// Nothing about the user or their build is sent, only the item query.
import { app, net } from 'electron';
import { UserError } from '../../core/src/index.ts';
import { TRADE_HOSTS } from '../../core/src/trade.ts';
import { gggUserAgent } from './userAgent.ts';
import { parseRateRules, syncRateState, waitNeeded, type Bucket, type Rule } from './rateLimit.ts';
export { parseRateRules, syncRateState, waitNeeded };
import type { TradeListing, TradeServer } from '../../shared/types.ts';
import bundledArt from '../../shared/art-map.json';
import bundledZh from '../../shared/zh-names.json';

type Lang = 'zh' | 'en';
const L = (lang: Lang, zh: string, en: string) => (lang === 'en' ? en : zh);

// ---------------------------------------------------------------------------
// Rate limiting
// ---------------------------------------------------------------------------
type Policy = 'search' | 'fetch' | 'exchange' | 'data';

const DEFAULT_RULES: Record<Policy, Rule[]> = {
  search: [{ hits: 5, period: 10 }, { hits: 15, period: 60 }, { hits: 30, period: 300 }],
  fetch: [{ hits: 12, period: 4 }, { hits: 16, period: 12 }, { hits: 50, period: 300 }],
  // Until the server's own X-Rate-Limit-Ip header arrives (it replaces these).
  exchange: [{ hits: 5, period: 15 }, { hits: 10, period: 90 }, { hits: 30, period: 300 }],
  data: [{ hits: 5, period: 10 }],
};
const MAX_WAIT_MS = 20_000;


const buckets = new Map<string, Bucket>();

function bucket(server: TradeServer, policy: Policy): Bucket {
  const key = `${server}:${policy}`;
  let b = buckets.get(key);
  if (!b) buckets.set(key, b = { rules: DEFAULT_RULES[policy], history: [], blockedUntil: 0 });
  return b;
}



const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));



async function limited(server: TradeServer, policy: Policy, lang: Lang, doFetch: () => Promise<Response>): Promise<Response> {
  const b = bucket(server, policy);
  const prev = b.chain ?? Promise.resolve();
  let release!: () => void;
  b.chain = new Promise<void>(r => { release = r; });
  try {
    await prev;
    const wait = waitNeeded(b, Date.now());
    if (wait > MAX_WAIT_MS) {
      throw new UserError(L(lang, `市集查詢太頻繁，請 ${Math.ceil(wait / 1000)} 秒後再試。`,
        `Too many trade searches; try again in ${Math.ceil(wait / 1000)} s.`));
    }
    if (wait > 0) await sleep(wait);
    b.history.push(Date.now());
    b.history = b.history.filter(t => Date.now() - t < 3_600_000);
  } finally {
    release();
  }
  const res = await doFetch();
  const rules = parseRateRules(res.headers.get('x-rate-limit-ip'));
  if (rules) b.rules = rules;
  syncRateState(b, res.headers.get('x-rate-limit-ip-state'), Date.now());
  if (res.status === 429) {
    const secs = Number(res.headers.get('retry-after')) || 60;
    b.blockedUntil = Date.now() + secs * 1000;
    throw new UserError(L(lang, `市集暫時限制查詢（查太頻繁，官方要求稍等）。請等 ${secs} 秒再按搜尋，這段時間先不要重複查詢。`, `The trade site is limiting our requests (too many in a short time). Wait ${secs} s before searching again and avoid repeating the query meanwhile.`));
  }
  return res;
}

function headers(json: boolean): Record<string, string> {
  const h: Record<string, string> = { 'User-Agent': gggUserAgent(), Accept: 'application/json' };
  if (json) h['Content-Type'] = 'application/json';
  return h;
}

async function readJson(res: Response, lang: Lang): Promise<any> {
  const text = await res.text();
  let body: any;
  try { body = JSON.parse(text); } catch {
    // Cloudflare challenge pages and maintenance pages are HTML.
    throw new UserError(L(lang, `市集暫時無法使用（HTTP ${res.status}），請稍後再試，或用「在市集開啟」。`,
      `The trade site is unavailable (HTTP ${res.status}); try later or use "Open on trade site".`));
  }
  if (!res.ok || body?.error) {
    const msg = body?.error?.message ?? `HTTP ${res.status}`;
    throw new UserError(L(lang, `市集回應錯誤：${msg}`, `Trade site error: ${msg}`));
  }
  return body;
}

// ---------------------------------------------------------------------------
// Search + fetch
// ---------------------------------------------------------------------------
/**
 * One request to the official trade API for the ported price tools (search / fetch / exchange /
 * static data), through the same rate limiter and GGG User-Agent. Only trade-site URLs are allowed.
 */
export async function gggJson(server: TradeServer, policy: Policy, req: { url: string; method?: 'GET' | 'POST'; body?: unknown }, lang: Lang): Promise<any> {
  const host = TRADE_HOSTS[server];
  if (!req.url.startsWith(host + '/api/trade2/')) throw new Error('not a trade API URL');
  const res = await limited(server, policy, lang, () => net.fetch(req.url, {
    method: req.method ?? 'GET', headers: headers(req.method === 'POST'),
    body: req.method === 'POST' ? JSON.stringify(req.body ?? {}) : undefined, signal: AbortSignal.timeout(15_000),
  }));
  return await readJson(res, lang);
}

export interface SearchResponse { id: string; total: number; result: string[] }

export async function apiSearch(server: TradeServer, league: string, body: unknown, lang: Lang): Promise<SearchResponse> {
  const url = `${TRADE_HOSTS[server]}/api/trade2/search/poe2/${encodeURIComponent(league)}`;
  const res = await limited(server, 'search', lang, () => net.fetch(url, {
    method: 'POST', headers: headers(true), body: JSON.stringify(body), signal: AbortSignal.timeout(15_000),
  }));
  const r = await readJson(res, lang);
  return { id: String(r.id ?? ''), total: Number(r.total) || 0, result: Array.isArray(r.result) ? r.result.map(String) : [] };
}

export async function apiFetch(server: TradeServer, searchId: string, ids: string[], lang: Lang): Promise<any[]> {
  const clean = ids.filter(id => /^[0-9a-f]{20,80}$/i.test(id)).slice(0, 10);
  if (!clean.length) return [];
  const url = `${TRADE_HOSTS[server]}/api/trade2/fetch/${clean.join(',')}?query=${encodeURIComponent(searchId)}&realm=poe2`;
  const res = await limited(server, 'fetch', lang, () => net.fetch(url, { headers: headers(false), signal: AbortSignal.timeout(15_000) }));
  const r = await readJson(res, lang);
  return Array.isArray(r.result) ? r.result.filter(Boolean) : [];
}

// ---------------------------------------------------------------------------
// Query shaping
// ---------------------------------------------------------------------------
export type PriceCurrency = 'exalted' | 'divine' | 'chaos' | 'exalted_divine' | 'any';

/** Wraps the engine's inner query for the API: price cap and sort order. */
export function searchBody(inner: any, kind: 'weighted' | 'unique', priceMax?: number, currency: PriceCurrency = 'any'): any {
  const query = structuredClone(inner ?? {});
  // A currency on its own also filters: only listings priced in that currency.
  const price: Record<string, unknown> = {};
  if (priceMax && priceMax > 0) price.max = priceMax;
  if (currency !== 'any') price.option = currency;
  if (Object.keys(price).length) {
    query.filters ??= {};
    query.filters.trade_filters ??= { filters: {} };
    query.filters.trade_filters.filters ??= {};
    query.filters.trade_filters.filters.price = price;
  }
  return { query, sort: kind === 'weighted' ? { 'statgroup.0': 'desc' } : { price: 'asc' } };
}

export const COUNT_MODS = 20;

/**
 * Weighted searches need a logged-in trade account ("Query is too complex"), so the app's own
 * search asks for items with at least `min` of the most valuable mods instead, sorted by the
 * single most valuable one; PoB then scores every listing. Opening the site keeps the weights.
 */
export function anonymousBody(body: any, min: number): any {
  const out = structuredClone(body);
  const stats: any[] = out.query?.stats ?? [];
  const i = stats.findIndex(g => g?.type === 'weight');
  if (i < 0) return out;
  const seen = new Set<string>();
  const top = [...(stats[i].filters ?? [])]
    .filter(f => typeof f?.id === 'string')
    .sort((a, b) => (b.value?.weight ?? 0) - (a.value?.weight ?? 0))
    .filter(f => !seen.has(f.id) && seen.add(f.id))
    .slice(0, COUNT_MODS);
  if (!top.length) return out;
  stats[i] = { type: 'count', value: { min: Math.min(min, top.length) }, filters: top.map(f => ({ id: f.id })) };
  out.sort = { [`stat.${top[0].id}`]: 'desc' };
  return out;
}

// ---------------------------------------------------------------------------
// Chinese names (Taiwan server): English <-> Chinese for bases, uniques and gems.
// ---------------------------------------------------------------------------
interface ZhLookup { bases: Record<string, string>; uniques: Record<string, string>; gems: Record<string, string> }
let zhIndex: { src: ZhLookup; enBase: Map<string, string>; enUnique: Map<string, string> } | undefined;

export function zhNames(current: unknown): ZhLookup {
  const m = current as ZhLookup | null;
  return m && m.bases && m.uniques && m.gems ? m : bundledZh as unknown as ZhLookup;
}

function zhReverse(current: unknown) {
  const src = zhNames(current);
  if (zhIndex?.src === src) return zhIndex;
  const flip = (r: Record<string, string>) => {
    const m = new Map<string, string>();
    for (const [en, zh] of Object.entries(r)) if (!m.has(zh)) m.set(zh, en);
    return m;
  };
  return zhIndex = { src, enBase: flip(src.bases), enUnique: flip(src.uniques) };
}

// ---------------------------------------------------------------------------
// Listing normalisation
// ---------------------------------------------------------------------------
type Sized = [string, number, number];
interface ArtLookup { bases: Record<string, Sized>; uniques: Record<string, Sized> }
let reverse: { art: ArtLookup; bases: Map<string, string>; uniques: Map<string, string> } | undefined;

function reverseArt(art: ArtLookup) {
  if (reverse?.art === art) return reverse;
  const build = (rec: Record<string, Sized>) => {
    const m = new Map<string, string>();
    for (const [name, s] of Object.entries(rec)) {
      const key = s[0].toLowerCase();
      if (!name.startsWith('[') && !m.has(key)) m.set(key, name);
    }
    return m;
  };
  return reverse = { art, bases: build(art.bases ?? {}), uniques: build(art.uniques ?? {}) };
}

/** web.poecdn.com/gen/image/<base64 json>/... -> "2DItems/..." art path. */
export function iconArtPath(icon: unknown): string | undefined {
  if (typeof icon !== 'string') return undefined;
  const m = icon.match(/\/gen\/image\/([^/]+)\//);
  if (!m) return undefined;
  try {
    const json = JSON.parse(Buffer.from(m[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
    const f = Array.isArray(json) ? json.find(x => x && typeof x === 'object' && typeof x.f === 'string')?.f : undefined;
    if (typeof f !== 'string' || !/^2DItems\/[\w/ -]+$/.test(f.replace(/\.(dds|png|webp)$/i, ''))) return undefined;
    return f.replace(/\.(dds|png|webp)$/i, '');
  } catch { return undefined; }
}

/** "[Strength|Str] and [Dexterity]" -> "Str and Dexterity". */
export function stripMarkup(s: string): string {
  return s.replace(/\[([^\]|]*)\|([^\]]*)\]/g, '$2').replace(/\[([^\]]*)\]/g, '$1');
}

const RARITY: Record<string, string> = { Normal: 'NORMAL', Magic: 'MAGIC', Rare: 'RARE', Unique: 'UNIQUE' };
const FRAME_RARITY = ['NORMAL', 'MAGIC', 'RARE', 'UNIQUE'];

type ModKind = 'enchant' | 'rune' | 'implicit' | 'explicit';
const MOD_SOURCES: Array<[string, ModKind, string]> = [
  ['enchantMods', 'enchant', 'enchant'],
  ['runeMods', 'rune', 'rune'],
  ['implicitMods', 'implicit', 'implicit'],
  ['fracturedMods', 'explicit', 'fractured'],
  ['explicitMods', 'explicit', 'explicit'],
  ['desecratedMods', 'explicit', 'desecrated'],
];

function modList(item: any, field: string, hashKey: string): Array<{ text: string; id?: string }> {
  const list = Array.isArray(item[field]) ? item[field] : [];
  const hashes: any[] = Array.isArray(item.extended?.hashes?.[hashKey]) ? item.extended.hashes[hashKey] : [];
  return list.map((m: any, i: number) => {
    const text = typeof m === 'string' ? m : String(m?.description ?? m?.text ?? '');
    const hash = (typeof m === 'object' && m ? m.hash : undefined) ?? hashes[i]?.[0];
    const id = typeof hash === 'string' ? hash.replace(/^stat\./, '') : undefined;
    return { text, id };
  }).filter((m: { text: string }) => m.text);
}

function firstNumber(v: unknown): number | undefined {
  const m = String(v ?? '').match(/-?\d+(\.\d+)?/);
  return m ? Number(m[0]) : undefined;
}

/** Item fields the engine needs (trade_evaluate) plus everything the UI shows. */
export interface NormalisedListing { listing: TradeListing; engineItem: Record<string, unknown> }

export function normaliseListing(raw: any, server: TradeServer, artMap: unknown, zh?: unknown): NormalisedListing | undefined {
  const item = raw?.item;
  if (!item || typeof raw.id !== 'string') return undefined;
  const art = ((artMap as ArtLookup | null)?.bases ? artMap : bundledArt) as unknown as ArtLookup;
  const rev = reverseArt(art);
  const artPath = iconArtPath(item.icon);
  const rarity = RARITY[item.rarity] ?? FRAME_RARITY[item.frameType] ?? 'RARE';

  // English base / unique name: the international site already has them; the Taiwan site is in
  // Chinese, so we go through the picture (each base / unique has its own art).
  let base: string | undefined = server === 'intl' ? item.baseType || item.typeLine : undefined;
  let name: string | undefined = server === 'intl' ? item.name || undefined : undefined;
  if (server === 'tw') {
    const names = zhReverse(zh);
    const key = artPath?.toLowerCase() ?? '';
    base = names.enBase.get(String(item.baseType ?? '')) ?? rev.bases.get(key);
    if (rarity === 'UNIQUE') name = names.enUnique.get(String(item.name ?? '')) ?? rev.uniques.get(key);
  }

  const props: string[] = [];
  let quality: number | undefined;
  for (const p of Array.isArray(item.properties) ? item.properties : []) {
    const pname = stripMarkup(String(p?.name ?? ''));
    const val = Array.isArray(p?.values) && p.values[0] ? String(p.values[0][0]) : '';
    if (/quality|品質/i.test(pname)) quality = firstNumber(val);
    if (pname && val) props.push(`${pname.replace(/\{\d\}/g, '').trim()}: ${val}`);
    else if (pname && !/\{\d\}/.test(pname)) props.push(pname);
  }
  let levelReq: number | undefined;
  for (const r of Array.isArray(item.requirements) ? item.requirements : []) {
    if (r?.type === 62 || /^level$|^等級$/i.test(String(r?.name ?? ''))) levelReq = firstNumber(r?.values?.[0]?.[0]);
  }

  const mods: TradeListing['mods'] = [];
  const engineMods: Record<ModKind, Array<{ text: string; id?: string }>> = { enchant: [], rune: [], implicit: [], explicit: [] };
  for (const [field, kind, hashKey] of MOD_SOURCES) {
    for (const m of modList(item, field, hashKey)) {
      engineMods[kind].push(m);
      for (const line of stripMarkup(m.text).split('\n')) {
        mods.push({ kind: hashKey === 'fractured' || hashKey === 'desecrated' ? hashKey : kind, text: line });
      }
    }
  }

  const price = raw.listing?.price;
  const listing: TradeListing = {
    id: raw.id,
    name: item.name ? stripMarkup(String(item.name)) : undefined,
    typeLine: stripMarkup(String(item.typeLine ?? item.baseType ?? '')),
    base,
    rarity,
    art: artPath ? { path: artPath, w: Number(item.w) || 2, h: Number(item.h) || 2 } : undefined,
    price: price && typeof price.amount === 'number' ? { amount: price.amount, currency: String(price.currency ?? '') } : undefined,
    seller: typeof raw.listing?.account?.lastCharacterName === 'string' ? raw.listing.account.lastCharacterName
      : typeof raw.listing?.account?.name === 'string' ? raw.listing.account.name : undefined,
    online: !!raw.listing?.account?.online,
    whisper: typeof raw.listing?.whisper === 'string' ? raw.listing.whisper : undefined,
    indexed: typeof raw.listing?.indexed === 'string' ? raw.listing.indexed : undefined,
    ilvl: Number(item.ilvl) || undefined,
    levelReq,
    quality,
    props,
    mods,
    corrupted: !!item.corrupted,
    mirrored: !!item.mirrored,
  };
  const engineItem = {
    rarity, name, base, ilvl: listing.ilvl, quality, levelReq,
    sockets: Array.isArray(item.sockets) ? item.sockets.length : 0,
    mods: engineMods, corrupted: listing.corrupted, mirrored: listing.mirrored,
  };
  return { listing, engineItem };
}
