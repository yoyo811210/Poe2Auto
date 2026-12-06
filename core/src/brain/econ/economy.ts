// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
// League price snapshot and EconomyService (trade/economy.py, trade/economy_sources.py).
// Price source: poe2scout only (https://api.poe2scout.com). poe2brain also merged poe.ninja exchange /
// stash payloads and a GitHub market snapshot; those are not ported. Fields poe.ninja used to supply
// are derived from poe2scout instead:
//   - change7dPct: from the item's PriceLogs (oldest vs newest), like poe2brain's scout parsers.
//   - volumeDivine: latest PriceLog Quantity x price / divine — a listing-depth proxy, not traded volume.
//   - maxVolumeCurrency: inferred from price (>= 1 divine -> divine, >= 2 chaos -> chaos, else exalted).
//   - ninjaExalted is always null, so poe.ninja-only checks (shard/rune/essence troll filters,
//     cross-source spreads) never fire.
import type { Http } from './http.ts';
import { DEFAULT_ECONOMY_TTL_SECONDS, DEFAULT_LEAGUE, POE2SCOUT_API_BASE_URL, TtlCache, normalizeLeagueName, withParams } from './http.ts';
import { type BossEvResult, calculateBossEv } from './bosses.ts';
import { asArray, asRecord, fmtFixed, fmtSigned, pyRound, seqRatio, str, type Text, t } from './util.ts';
import { translateZhQuery } from './zh.ts';

export const POE2SCOUT_UNIQUE_CATEGORIES: readonly string[] = ['accessory', 'armour', 'flask', 'jewel', 'map', 'weapon', 'sanctum'];

export const CRAFTING_CATEGORIES: ReadonlySet<string> = new Set(['currency', 'essences', 'ritual', 'abyss', 'verisium', 'breach', 'ultimatum', 'soulcores', 'runes', 'vaal', 'delirium']);

export const REQUIRED_CRAFTING_SLUGS: readonly string[] = [
  'exalted', 'greater-exalted-orb', 'perfect-exalted-orb', 'chaos', 'greater-chaos-orb', 'perfect-chaos-orb', 'regal', 'greater-regal-orb',
  'perfect-regal-orb', 'transmute', 'greater-orb-of-transmutation', 'perfect-orb-of-transmutation', 'aug', 'greater-orb-of-augmentation',
  'perfect-orb-of-augmentation', 'alch', 'annul', 'chance', 'divine', 'vaal', 'fracturing-orb', 'artificers', 'mirror', 'hinekoras-lock',
  'omen-of-whittling', 'omen-of-light', 'omen-of-abyssal-echoes', 'omen-of-sinistral-exaltation', 'omen-of-dextral-exaltation',
  'omen-of-greater-exaltation', 'omen-of-sinistral-erasure', 'omen-of-dextral-erasure', 'omen-of-sinistral-annulment',
  'omen-of-dextral-annulment', 'omen-of-greater-annulment', 'omen-of-sinistral-crystallisation', 'omen-of-dextral-crystallisation',
  'omen-of-sinistral-coronation', 'omen-of-dextral-coronation', 'omen-of-sanctification', 'omen-of-corruption', 'omen-of-chance',
  'gnawed-jawbone', 'preserved-jawbone', 'ancient-jawbone', 'gnawed-rib', 'preserved-rib', 'ancient-rib', 'gnawed-collarbone',
  'preserved-collarbone', 'ancient-collarbone', 'omen-of-homogenising-exaltation', 'omen-of-homogenising-coronation', 'recombinator',
];

export const DIRECT_SLUG_ALIASES: Readonly<Record<string, string>> = {
  'ex': 'exalted', 'exalt': 'exalted', 'exalted-orb': 'exalted', 'exalted_basic': 'exalted', 'exalt_basic': 'exalted',
  'exalted_greater': 'greater-exalted-orb', 'exalt_greater': 'greater-exalted-orb', 'exalted_perfect': 'perfect-exalted-orb',
  'exalt_perfect': 'perfect-exalted-orb', 'div': 'divine', 'divine-orb': 'divine', 'c': 'chaos', 'chaos-orb': 'chaos', 'chaos_basic': 'chaos',
  'chaos_greater': 'greater-chaos-orb', 'chaos_perfect': 'perfect-chaos-orb', 'regal-orb': 'regal', 'regal_basic': 'regal',
  'regal_greater': 'greater-regal-orb', 'regal_perfect': 'perfect-regal-orb', 'alch': 'alch', 'alchemy': 'alch', 'orb-of-alchemy': 'alch',
  'aug': 'aug', 'augment': 'aug', 'augmentation': 'aug', 'orb-of-augmentation': 'aug', 'aug_basic': 'aug', 'aug_greater': 'greater-orb-of-augmentation',
  'aug_perfect': 'perfect-orb-of-augmentation', 'transmute': 'transmute', 'transmutation': 'transmute', 'orb-of-transmutation': 'transmute',
  'transmute_basic': 'transmute', 'transmute_greater': 'greater-orb-of-transmutation', 'transmute_perfect': 'perfect-orb-of-transmutation',
  'annul': 'annul', 'annulment': 'annul', 'orb-of-annulment': 'annul', 'chance': 'chance', 'orb-of-chance': 'chance', 'vaal-orb': 'vaal',
  'artificer': 'artificers', 'artificers-orb': 'artificers', 'fracture': 'fracturing-orb', 'fracturing': 'fracturing-orb',
  'mirror-of-kalandra': 'mirror', 'gcp': 'gcp', 'gemcutters-prism': 'gcp', 'bauble': 'bauble', 'glassblowers-bauble': 'bauble',
  'scrap': 'scrap', 'armourers-scrap': 'scrap', 'whetstone': 'whetstone', 'blacksmiths-whetstone': 'whetstone', 'etcher': 'etcher',
  'arcanists-etcher': 'etcher', 'scroll-of-wisdom': 'wisdom',
};

export interface CurrencyQuote {
  id: string;
  name: string;
  category: string;
  league: string;
  exalted: number;
  chaos: number | null;
  divine: number | null;
  volumePrimary: number | null;
  change7dPct: number | null;
  source: string;
}
export interface UniqueMarketQuote extends CurrencyQuote { baseType: string | null; isChanceable: boolean; quantity: number | null }
export interface ReferenceRates {
  league: string;
  baseCurrency: 'exalted';
  exalted: 1;
  chaosExalted: number;
  divineExalted: number;
  chaosPerDivine: number;
  /** Exalted value per unit for every crafting / fragment slug (plus DIRECT_SLUG_ALIASES). */
  ratesInExalted: Record<string, number>;
}
export interface LeagueEconomySummary { id: string; shortName: string | null; isCurrent: boolean; baseCurrency: string; divineExalted: number | null; chaosExalted: number | null; chaosPerDivine: number | null }
export interface PriceHistoryPoint { timestamp: string; priceExalted: number; quantity: number | null }
export interface MarketOpportunity {
  id: string; name: string; category: string; kind: 'high_volume_mover' | 'cross_source_spread' | 'chanceable_unique' | 'high_value_meta';
  exalted: number; divine: number | null; volumeDivine: number | null; maxVolumeCurrency: string | null; change7dPct: number | null;
  spreadPct: number | null; scoutExalted: number | null; ninjaExalted: number | null; isChanceable: boolean | null; baseType: string | null; rationale: Text;
}

export interface MarketEntry {
  id: string;
  name: string;
  category: string;
  league: string;
  itemId: number | null;
  baseType: string | null;
  scoutExalted: number | null;
  /** Always null in this port (no poe.ninja). */
  ninjaExalted: number | null;
  volumeDivine: number | null;
  maxVolumeCurrency: string | null;
  change7dPct: number | null;
  quote: CurrencyQuote | null;
}
export interface LeagueSnapshot { fetchedAt: number; rates: ReferenceRates; entriesById: Map<string, MarketEntry>; aliasToId: Map<string, string> }

const APOSTROPHE_RE = /['’`]/g;
const NON_ALNUM_RE = /[^a-z0-9]+/g;

export function isPlaceholderItemName(name: string | null | undefined): boolean {
  if (!name) return true;
  const c = name.trim();
  if (!c) return true;
  const up = c.toUpperCase();
  return ['INCOMPLETE', 'UNKNOWN', 'NULL'].includes(up) || up.startsWith('INCOMPLETE ') || c.startsWith('[DNT]');
}

export function normalizeMarketSlug(raw: string): string {
  return raw.trim().toLowerCase().replace(APOSTROPHE_RE, '').replace(NON_ALNUM_RE, '-').replace(/^-+|-+$/g, '');
}

export function candidateAliasSlugs(query: string): string[] {
  const rawLower = query.trim().toLowerCase();
  const slug = normalizeMarketSlug(query);
  const cands: string[] = [];
  for (const tok of [rawLower, slug, rawLower.replace(/-/g, '_')]) {
    const mapped = DIRECT_SLUG_ALIASES[tok];
    if (mapped && !cands.includes(mapped)) cands.push(mapped);
  }
  if (slug && !cands.includes(slug)) cands.push(slug);
  const parts = rawLower.replace(APOSTROPHE_RE, '').split(/[-_\s]+/).filter(Boolean);
  if (parts.length >= 2) {
    const head = parts[0];
    if (head === 'omen' && parts[1] !== 'of') cands.push(`omen-of-${parts.slice(1).join('-')}`);
    else if (head === 'essence') {
      if (['lesser', 'greater', 'perfect'].includes(parts[1]) && parts.length >= 3) {
        const rest = parts.slice(2).join('-');
        cands.push(`${parts[1]}-essence-of-${rest}`, `${parts[1]}-essence-of-the-${rest}`);
      } else {
        const rest = parts.slice(1).join('-');
        cands.push(`essence-of-${rest}`, `essence-of-the-${rest}`);
      }
    } else if (head === 'bone' && parts.length === 3) {
      const [, a, b] = parts;
      const tiers = ['gnawed', 'preserved', 'ancient', 'altered'];
      if (tiers.includes(b)) cands.push(`${b}-${a}`);
      else if (tiers.includes(a)) cands.push(`${a}-${b}`);
    } else if (head === 'alloy') cands.push(`${parts.slice(1).join('-')}-alloy`);
    else if ((head === 'jeweller' || head === 'jewellers') && ['lesser', 'greater', 'perfect'].includes(parts[1])) cands.push(`${parts[1]}-jewellers-orb`);
  }
  if (slug.endsWith('-orb') && !cands.includes(slug.slice(0, -4))) cands.push(slug.slice(0, -4));
  if (slug.startsWith('orb-of-') && !cands.includes(slug.slice(7))) cands.push(slug.slice(7));
  return [...new Set(cands.filter(Boolean))];
}

export const isReliquaryKeyItem = (name: string, category = '', detailsId?: string | null): boolean =>
  category === 'vaultkeys' || name.toLowerCase().includes('reliquary key:') || !!(detailsId && detailsId.includes('reliquary-key'));

export const queryWantsReliquary = (slug: string): boolean => ['reliquary', 'zarokh', 'vaultkey'].some(tok => slug.includes(tok));

const positive = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);

export function normalizeCategoryFilter(category: string | null | undefined): string | null {
  if (category === null || category === undefined) return null;
  const n = category.trim().toLowerCase();
  if (!n) return null;
  if (n === 'omen' || n === 'omens') return 'ritual';
  if (n === 'essence') return 'essences';
  if (n === 'rune') return 'runes';
  if (['bone', 'bones', 'desecrated'].includes(n)) return 'abyss';
  if (['soulcore', 'soulcores', 'soul-cores', 'soul_cores'].includes(n)) return 'ultimatum';
  if (['uncut', 'uncutgem', 'uncut-gems'].includes(n)) return 'uncutgems';
  if (['lineage', 'lineagesupport', 'lineage-supports'].includes(n)) return 'lineagesupportgems';
  if (['tablet', 'tablets', 'precursortablet', 'precursor-tablets'].includes(n)) return 'precursortablets';
  return n;
}

export function matchesCategory(entryCat: string, catFilter: string | null): boolean {
  if (catFilter === null) return true;
  if (catFilter === 'unique' || catFilter === 'uniques') return POE2SCOUT_UNIQUE_CATEGORIES.includes(entryCat);
  if (catFilter === 'ultimatum' || catFilter === 'soulcores') return entryCat === 'ultimatum' || entryCat === 'soulcores';
  return entryCat === catFilter;
}

export function compute7dChangeFromLogs(logs: unknown): number | null {
  const prices: Array<[string, number]> = [];
  for (const it of asArray(logs)) {
    const r = asRecord(it);
    const p = positive(r.Price);
    if (p !== null) prices.push([str(r.Time), p]);
  }
  if (prices.length < 2) return null;
  prices.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const oldest = prices[0][1];
  const newest = prices[prices.length - 1][1];
  if (oldest <= 0) return null;
  return pyRound(((newest - oldest) / oldest) * 100, 2);
}

/** Latest PriceLog quantity (listings) — the poe2scout stand-in for poe.ninja volume. */
function latestLogQuantity(logs: unknown): number | null {
  let best: [string, number] | null = null;
  for (const it of asArray(logs)) {
    const r = asRecord(it);
    const q = typeof r.Quantity === 'number' && Number.isFinite(r.Quantity) ? r.Quantity : null;
    if (q === null) continue;
    const tm = str(r.Time);
    if (!best || tm > best[0]) best = [tm, q];
  }
  return best ? best[1] : null;
}

function buildQuote(o: { itemId: string; name: string; category: string; league: string; exalted: number; rates: ReferenceRates; volumePrimary: number | null; change7dPct: number | null; source: string }): CurrencyQuote {
  const chaos = o.rates.ratesInExalted.chaos;
  const divine = o.rates.ratesInExalted.divine;
  return {
    id: o.itemId, name: o.name, category: o.category, league: o.league, exalted: o.exalted,
    chaos: chaos ? o.exalted / chaos : null, divine: divine ? o.exalted / divine : null,
    volumePrimary: o.volumePrimary, change7dPct: o.change7dPct, source: o.source,
  };
}

export function parseScoutLeagues(raw: unknown): LeagueEconomySummary[] {
  return asArray(raw).map(rowRaw => {
    const row = asRecord(rowRaw);
    const divEx = positive(row.DivinePrice);
    const cpd = positive(row.ChaosDivinePrice);
    return {
      id: str(row.Value), shortName: typeof row.ShortName === 'string' ? row.ShortName : null, isCurrent: !!row.IsCurrent,
      baseCurrency: str(row.BaseCurrencyApiId) || 'exalted', divineExalted: divEx, chaosExalted: divEx && cpd ? divEx / cpd : null, chaosPerDivine: cpd,
    };
  });
}

/** poe2scout /ReferenceCurrencies + /Items -> league snapshot (economy_sources._build_league_snapshot, scout-only). */
export function buildLeagueSnapshot(o: { league: string; fetchedAt: number; scoutRefs: unknown; scoutItems: unknown }): LeagueSnapshot {
  const refMap: Record<string, number> = { exalted: 1 };
  for (const rRaw of asArray(o.scoutRefs)) {
    const r = asRecord(rRaw);
    const apiId = str(r.ApiId).trim().toLowerCase();
    const rel = positive(r.RelativePrice);
    if (apiId && rel !== null) refMap[apiId] = rel;
  }
  refMap.exalted = 1;
  const quotedDivine = refMap.divine ?? null;
  const quotedChaos = refMap.chaos ?? null;
  const divineEx = quotedDivine || 450;
  const chaosEx = quotedChaos || Math.max(1, divineEx / 12.5);
  const rates: ReferenceRates = {
    league: o.league, baseCurrency: 'exalted', exalted: 1, chaosExalted: chaosEx, divineExalted: divineEx,
    chaosPerDivine: chaosEx > 0 ? divineEx / chaosEx : 12.5, ratesInExalted: { ...refMap },
  };
  const entries = new Map<string, MarketEntry>();
  const aliases = new Map<string, string>();
  const registerAlias = (alias: unknown, target: string) => {
    if (typeof alias !== 'string' || !alias) return;
    const norm = normalizeMarketSlug(alias);
    if (norm && !aliases.has(norm)) aliases.set(norm, target);
    const low = alias.trim().toLowerCase();
    if (low && !aliases.has(low)) aliases.set(low, target);
  };
  const logsById = new Map<string, unknown>();
  for (const rowRaw of asArray(o.scoutItems)) {
    const row = asRecord(rowRaw);
    const apiIdRaw = row.ApiId;
    const category = (str(row.CategoryApiId) || 'currency').trim().toLowerCase();
    const nameVal = str(row.Name || row.Text || apiIdRaw).trim();
    const textVal = str(row.Text).trim();
    if (!nameVal || isPlaceholderItemName(nameVal) || isPlaceholderItemName(textVal)) continue;
    const baseType = str(row.Type).trim() || null;
    const scoutItemId = typeof row.ItemId === 'number' && Number.isInteger(row.ItemId) ? row.ItemId : null;
    let rawPrice = positive(row.CurrentPrice);
    let cid: string;
    if (isReliquaryKeyItem(nameVal, category)) cid = normalizeMarketSlug(nameVal) || `vaultkey-${str(apiIdRaw || scoutItemId || 'key').trim().toLowerCase()}`;
    else if (apiIdRaw) cid = str(apiIdRaw).trim().toLowerCase();
    else {
      const baseSlug = normalizeMarketSlug(nameVal);
      if (!baseSlug) continue;
      const existing = entries.get(baseSlug);
      if (!existing) cid = baseSlug;
      else if (existing.baseType === baseType) {
        if (existing.scoutExalted === null && rawPrice !== null) {
          existing.scoutExalted = rawPrice;
          if (scoutItemId !== null) existing.itemId = scoutItemId;
          logsById.set(baseSlug, row.PriceLogs);
        }
        continue;
      } else cid = normalizeMarketSlug(`${nameVal}-${baseType || scoutItemId || 'alt'}`);
    }
    if (cid === 'exalted') rawPrice = 1;
    entries.set(cid, {
      id: cid, name: nameVal, category, league: o.league, itemId: scoutItemId, baseType, scoutExalted: rawPrice, ninjaExalted: null,
      volumeDivine: null, maxVolumeCurrency: null, change7dPct: compute7dChangeFromLogs(row.PriceLogs), quote: null,
    });
    logsById.set(cid, row.PriceLogs);
    registerAlias(cid, cid);
    registerAlias(nameVal, cid);
    registerAlias(row.Text, cid);
    if (baseType) registerAlias(`${nameVal} ${baseType}`, cid);
    if (scoutItemId !== null) aliases.set(String(scoutItemId), cid);
  }
  for (const [slug, name, val] of [['exalted', 'Exalted Orb', 1], ['chaos', 'Chaos Orb', quotedChaos], ['divine', 'Divine Orb', quotedDivine]] as Array<[string, string, number | null]>) {
    if (!entries.has(slug)) {
      entries.set(slug, { id: slug, name, category: 'currency', league: o.league, itemId: null, baseType: null, scoutExalted: val, ninjaExalted: null, volumeDivine: null, maxVolumeCurrency: null, change7dPct: null, quote: null });
      registerAlias(slug, slug);
      registerAlias(name, slug);
    }
  }
  const pick = (cid: string, e: MarketEntry): number | null => (cid === 'exalted' ? 1 : e.scoutExalted !== null && e.scoutExalted > 0 ? e.scoutExalted : null);
  const div = entries.get('divine');
  if (div) { const v = pick('divine', div); if (v !== null && v > 0) { rates.divineExalted = v; rates.ratesInExalted.divine = v; } }
  const ch = entries.get('chaos');
  if (ch) { const v = pick('chaos', ch); if (v !== null && v > 0) { rates.chaosExalted = v; rates.ratesInExalted.chaos = v; } }
  if (rates.chaosExalted > 0) rates.chaosPerDivine = rates.divineExalted / rates.chaosExalted;
  for (const [cid, e] of entries) {
    const chosen = pick(cid, e);
    if (chosen !== null && chosen > 0) {
      // Listing-depth proxy for poe.ninja's traded volume (see header).
      const qty = latestLogQuantity(logsById.get(cid));
      if (qty !== null && rates.divineExalted > 0) e.volumeDivine = pyRound((qty * chosen) / rates.divineExalted, 4);
      e.maxVolumeCurrency = chosen >= rates.divineExalted ? 'divine' : chosen >= 2 * rates.chaosExalted ? 'chaos' : 'exalted';
      e.quote = buildQuote({ itemId: cid, name: e.name, category: e.category, league: o.league, exalted: chosen, rates, volumePrimary: e.volumeDivine, change7dPct: e.change7dPct, source: 'poe2scout' });
      if (CRAFTING_CATEGORIES.has(e.category) || e.category === 'fragments') rates.ratesInExalted[cid] = chosen;
    }
  }
  rates.ratesInExalted.exalted = 1;
  for (const [alias, target] of Object.entries(DIRECT_SLUG_ALIASES)) {
    if (entries.has(target) && !aliases.has(alias)) aliases.set(alias, target);
    if (target in rates.ratesInExalted && !(alias in rates.ratesInExalted)) rates.ratesInExalted[alias] = rates.ratesInExalted[target];
  }
  return { fetchedAt: o.fetchedAt, rates, entriesById: entries, aliasToId: aliases };
}

function parseScoutCurrenciesByCategory(raw: unknown, o: { category: string; league: string; rates: ReferenceRates; snap: LeagueSnapshot }): CurrencyQuote[] {
  const items = asArray(asRecord(raw).Items);
  const out: CurrencyQuote[] = [];
  const seen = new Set<string>();
  for (const rowRaw of items) {
    const row = asRecord(rowRaw);
    const text = str(row.Text);
    if (isPlaceholderItemName(text)) continue;
    const apiId = str(row.ApiId) || normalizeMarketSlug(text);
    if (!apiId) continue;
    const merged = o.snap.entriesById.get(apiId);
    if (merged) {
      if (merged.quote && !seen.has(merged.id)) { out.push(merged.quote); seen.add(merged.id); }
      continue;
    }
    const price = apiId === 'exalted' ? 1 : positive(row.CurrentPrice);
    if (price === null) continue;
    out.push(buildQuote({ itemId: apiId, name: text || apiId, category: (str(row.CategoryApiId) || o.category).toLowerCase(), league: o.league, exalted: price, rates: o.rates, volumePrimary: null, change7dPct: compute7dChangeFromLogs(row.PriceLogs), source: 'poe2scout' }));
    seen.add(apiId);
  }
  const catFilter = normalizeCategoryFilter(o.category);
  for (const e of o.snap.entriesById.values()) {
    if (seen.has(e.id) || !e.quote || !matchesCategory(e.category, catFilter)) continue;
    out.push(e.quote);
    seen.add(e.id);
  }
  return out;
}

function parseScoutUniquesByCategory(raw: unknown, o: { category: string; league: string; rates: ReferenceRates }): UniqueMarketQuote[] {
  const out: UniqueMarketQuote[] = [];
  for (const rowRaw of asArray(asRecord(raw).Items)) {
    const row = asRecord(rowRaw);
    const price = positive(row.CurrentPrice);
    if (price === null) continue;
    const name = str(row.Name || row.Text).trim();
    if (isPlaceholderItemName(name)) continue;
    const qty = row.CurrentQuantity;
    out.push({
      id: normalizeMarketSlug(name), name, category: (str(row.CategoryApiId) || o.category).toLowerCase(), league: o.league, exalted: price,
      chaos: o.rates.chaosExalted > 0 ? price / o.rates.chaosExalted : null, divine: o.rates.divineExalted > 0 ? price / o.rates.divineExalted : null,
      volumePrimary: null, change7dPct: compute7dChangeFromLogs(row.PriceLogs), source: 'poe2scout', baseType: str(row.Type).trim() || null,
      isChanceable: !!row.IsChanceable, quantity: typeof qty === 'number' && Number.isFinite(qty) ? Math.trunc(qty) : null,
    });
  }
  return out;
}

export function parseScoutItemHistory(raw: unknown): PriceHistoryPoint[] {
  const rows = Array.isArray(raw) ? raw : asArray(asRecord(raw).PriceHistory);
  const out: PriceHistoryPoint[] = [];
  for (const eRaw of rows) {
    const e = asRecord(eRaw);
    const price = positive(e.Price);
    if (price === null) continue;
    out.push({ timestamp: str(e.Time), priceExalted: price, quantity: typeof e.Quantity === 'number' ? e.Quantity : null });
  }
  return out;
}

export interface EconomyServiceOptions {
  http: Http;
  baseUrl?: string;
  ttlSeconds?: number;
  /** Seconds since epoch; injectable for tests. */
  now?: () => number;
  defaultLeague?: string;
}

/** poe2scout-backed price lookups with an in-memory TTL cache (900 s by default, stale served on error). */
export class EconomyService {
  readonly http: Http;
  readonly baseUrl: string;
  readonly ttlSeconds: number;
  readonly defaultLeague: string;
  private now: () => number;
  private cache: TtlCache;
  private snapshots = new Map<string, LeagueSnapshot>();
  private building = new Map<string, Promise<LeagueSnapshot>>();

  constructor(o: EconomyServiceOptions) {
    this.http = o.http;
    this.baseUrl = (o.baseUrl ?? POE2SCOUT_API_BASE_URL).replace(/\/+$/, '');
    this.ttlSeconds = o.ttlSeconds ?? DEFAULT_ECONOMY_TTL_SECONDS;
    this.now = o.now ?? (() => Date.now() / 1000);
    this.cache = new TtlCache(this.now);
    this.defaultLeague = o.defaultLeague ?? DEFAULT_LEAGUE;
  }

  league(league?: string | null): string {
    return normalizeLeagueName(league, this.defaultLeague);
  }

  private scoutGet(path: string, params?: Record<string, string | number>, forceRefresh = false): Promise<unknown> {
    const url = withParams(`${this.baseUrl}${path.startsWith('/') ? path : `/${path}`}`, params);
    return this.cache.get(this.http, { url, method: 'GET', bucket: 'scout' }, this.ttlSeconds, forceRefresh);
  }

  async listLeagues(forceRefresh = false): Promise<LeagueEconomySummary[]> {
    return parseScoutLeagues(await this.scoutGet('/poe2/Leagues', undefined, forceRefresh));
  }

  async ensureSnapshot(leagueIn?: string | null, forceRefresh = false): Promise<LeagueSnapshot> {
    const league = this.league(leagueIn);
    const cached = this.snapshots.get(league);
    if (!forceRefresh && cached && this.now() - cached.fetchedAt <= this.ttlSeconds) return cached;
    const pending = this.building.get(league);
    if (pending) return pending;
    const p = (async () => {
      const enc = encodeURIComponent(league);
      let refs: unknown = [];
      let items: unknown = [];
      try {
        refs = await this.scoutGet(`/poe2/Leagues/${enc}/ReferenceCurrencies`, undefined, forceRefresh);
        items = await this.scoutGet(`/poe2/Leagues/${enc}/Items`, undefined, forceRefresh);
      } catch (err) {
        if (cached) return cached;
        throw err;
      }
      const snap = buildLeagueSnapshot({ league, fetchedAt: this.now(), scoutRefs: Array.isArray(refs) ? refs : [], scoutItems: Array.isArray(items) ? items : [] });
      this.snapshots.set(league, snap);
      return snap;
    })();
    this.building.set(league, p);
    try { return await p; } finally { this.building.delete(league); }
  }

  async getReferenceRates(league?: string | null, forceRefresh = false): Promise<ReferenceRates> {
    return (await this.ensureSnapshot(league, forceRefresh)).rates;
  }

  async convertToExalted(amount: number, currency: string, league?: string | null): Promise<number | null> {
    if (amount < 0) return null;
    if (amount === 0) return 0;
    if (['exalted', 'ex', 'exalt', 'exalted-orb'].includes(currency.trim().toLowerCase())) return amount;
    const rates = await this.getReferenceRates(league);
    for (const c of candidateAliasSlugs(currency)) {
      const unit = rates.ratesInExalted[c];
      if (unit !== undefined && unit > 0) return amount * unit;
    }
    const q = await this.getPrice(currency, league);
    return q && q.exalted > 0 ? amount * q.exalted : null;
  }

  /** Best quote for a name / slug / Chinese name (exact alias first, then fuzzy search). */
  async getPrice(queryOrId: string, league?: string | null, o: { category?: string | null; forceRefresh?: boolean } = {}): Promise<CurrencyQuote | null> {
    const q = translateZhQuery(queryOrId.trim());
    if (!q) return null;
    const snap = await this.ensureSnapshot(league, o.forceRefresh);
    const catFilter = normalizeCategoryFilter(o.category);
    let matchedUnpricedUnique = false;
    for (const c of candidateAliasSlugs(q)) {
      const cid = snap.aliasToId.get(c) ?? (snap.entriesById.has(c) ? c : null);
      if (cid) {
        const e = snap.entriesById.get(cid);
        if (e && matchesCategory(e.category, catFilter)) {
          if (e.quote) return e.quote;
          if (POE2SCOUT_UNIQUE_CATEGORIES.includes(e.category)) { matchedUnpricedUnique = true; break; }
          return null;
        }
      }
    }
    const m = await this.searchPrices(q, league, { category: o.category, limit: 1, minScore: matchedUnpricedUnique ? 0.99 : 0.78 });
    return m[0] ?? null;
  }

  async searchPrices(query: string, league?: string | null, o: { category?: string | null; limit?: number; forceRefresh?: boolean; minScore?: number } = {}): Promise<CurrencyQuote[]> {
    const querySlug = normalizeMarketSlug(translateZhQuery(query));
    if (!querySlug) return [];
    const limit = o.limit ?? 10;
    const minScore = o.minScore ?? 0;
    const snap = await this.ensureSnapshot(league, o.forceRefresh);
    const catFilter = normalizeCategoryFilter(o.category);
    const qTokens = querySlug.split('-').filter(Boolean);
    const wantsReliquary = queryWantsReliquary(querySlug);
    let exactNonVault = snap.entriesById.get(querySlug) ?? null;
    if (exactNonVault?.category === 'vaultkeys') exactNonVault = null;
    const scored: Array<[number, number, CurrencyQuote]> = [];
    for (const e of snap.entriesById.values()) {
      if (!e.quote || !matchesCategory(e.category, catFilter)) continue;
      if (!wantsReliquary && exactNonVault && isReliquaryKeyItem(e.name, e.category)) continue;
      const nameSlug = normalizeMarketSlug(e.name);
      const fullSlug = e.baseType ? normalizeMarketSlug(`${e.name} ${e.baseType}`) : nameSlug;
      const idSlug = normalizeMarketSlug(e.id);
      let score = 0;
      if ([idSlug, nameSlug, fullSlug].includes(querySlug)) score = 1;
      else if (nameSlug.startsWith(querySlug) || idSlug.startsWith(querySlug)) score = 0.93 - Math.min(0.1, (nameSlug.length - querySlug.length) * 0.003);
      else {
        const hay = new Set([...fullSlug.split('-'), ...idSlug.split('-')]);
        if (qTokens.length && qTokens.every(qt => hay.has(qt))) score = 0.88 - Math.min(0.12, Math.max(0, hay.size - qTokens.length) * 0.02);
        else if (fullSlug.includes(querySlug) || idSlug.includes(querySlug)) score = 0.8;
        else {
          const ratio = Math.max(seqRatio(querySlug, nameSlug), seqRatio(querySlug, idSlug));
          if (ratio >= 0.74) score = ratio * 0.78;
        }
      }
      if (score > 0) scored.push([score, e.volumeDivine ?? 0, e.quote]);
    }
    const sortRows = () => scored.sort((a, b) => b[0] - a[0] || b[1] - a[1] || b[2].exalted - a[2].exalted);
    sortRows();
    const hasExact = scored.some(r => r[0] >= 0.99);
    if (!hasExact && !wantsReliquary) {
      let probe: string[] = [];
      if (catFilter && POE2SCOUT_UNIQUE_CATEGORIES.includes(catFilter)) probe = [catFilter];
      else if (exactNonVault && POE2SCOUT_UNIQUE_CATEGORIES.includes(exactNonVault.category)) probe = [exactNonVault.category];
      else if ((catFilter === null || catFilter === 'unique' || catFilter === 'uniques') && (!scored.length || scored.every(r => r[2].id.includes('reliquary-key')))) probe = ['jewel'];
      for (const ucat of probe) {
        let uqs: UniqueMarketQuote[];
        try { uqs = await this.getUniquesByCategory(ucat, league, { page: 1, perPage: 250 }); } catch { continue; }
        for (const uq of uqs) {
          const uqSlug = normalizeMarketSlug(uq.name);
          if (querySlug === uqSlug || querySlug === normalizeMarketSlug(`${uq.name} ${uq.baseType ?? ''}`)) scored.push([1, uq.quantity ?? 0, uq]);
          else if (uqSlug.includes(querySlug)) scored.push([0.85, uq.quantity ?? 0, uq]);
        }
        sortRows();
      }
    }
    return scored.filter(r => r[0] >= minScore).map(r => r[2]).slice(0, Math.max(1, limit));
  }

  async getCurrenciesByCategory(category: string, league?: string | null, o: { page?: number; perPage?: number; forceRefresh?: boolean } = {}): Promise<CurrencyQuote[]> {
    const lg = this.league(league);
    const snap = await this.ensureSnapshot(lg, o.forceRefresh);
    const raw = await this.scoutGet(`/poe2/Leagues/${encodeURIComponent(lg)}/Currencies/ByCategory`, { category: category.trim().toLowerCase(), page: o.page ?? 1, perPage: o.perPage ?? 250, referenceCurrency: 'exalted' }, o.forceRefresh);
    return parseScoutCurrenciesByCategory(raw, { category, league: lg, rates: snap.rates, snap });
  }

  async getUniquesByCategory(category: string, league?: string | null, o: { page?: number; perPage?: number; forceRefresh?: boolean } = {}): Promise<UniqueMarketQuote[]> {
    const lg = this.league(league);
    const rates = await this.getReferenceRates(lg, o.forceRefresh);
    const raw = await this.scoutGet(`/poe2/Leagues/${encodeURIComponent(lg)}/Uniques/ByCategory`, { category: category.trim().toLowerCase(), page: o.page ?? 1, perPage: o.perPage ?? 250 }, o.forceRefresh);
    return parseScoutUniquesByCategory(raw, { category, league: lg, rates });
  }

  async getItemHistory(itemIdOrQuery: number | string, league?: string | null, o: { logCount?: number; forceRefresh?: boolean } = {}): Promise<PriceHistoryPoint[]> {
    const lg = this.league(league);
    const id = await this.resolveScoutItemId(itemIdOrQuery, lg);
    return parseScoutItemHistory(await this.scoutGet(`/poe2/Leagues/${encodeURIComponent(lg)}/Items/${id}/History`, { logCount: o.logCount ?? 168 }, o.forceRefresh));
  }

  async getPairHistory(one: number | string, two: number | string, league?: string | null, o: { limit?: number; forceRefresh?: boolean } = {}): Promise<Array<Record<string, unknown>>> {
    const lg = this.league(league);
    const limit = o.limit ?? 168;
    const idOne = await this.resolveScoutCurrencyItemId(one, lg);
    const idTwo = await this.resolveScoutCurrencyItemId(two, lg);
    const raw = await this.scoutGet(`/poe2/Leagues/${encodeURIComponent(lg)}/Currencies/Pairs/${idOne}/${idTwo}/History`, { limit }, o.forceRefresh);
    const rows = asArray(asRecord(raw).History).filter(x => x && typeof x === 'object').map(x => ({ ...(x as Record<string, unknown>) }));
    if (rows.length) return rows;
    const h1 = await this.getItemHistory(one, lg, { logCount: limit, forceRefresh: o.forceRefresh });
    if (['exalted', 'ex', 'exalted-orb'].includes(String(two).trim().toLowerCase())) {
      return h1.slice(0, limit).map(p => ({ timestamp: p.timestamp, relative_price: p.priceExalted, quantity: p.quantity, source: 'poe2scout_item_history' }));
    }
    const h2 = await this.getItemHistory(two, lg, { logCount: limit, forceRefresh: o.forceRefresh });
    const byHour = new Map(h2.filter(p => p.priceExalted > 0).map(p => [String(p.timestamp).slice(0, 13), p.priceExalted]));
    const out: Array<Record<string, unknown>> = [];
    for (const p of h1) {
      const d = byHour.get(String(p.timestamp).slice(0, 13));
      if (d && d > 0) out.push({ timestamp: p.timestamp, relative_price: pyRound(p.priceExalted / d, 6), quantity: p.quantity, source: 'poe2scout_item_history' });
    }
    return out.slice(0, limit);
  }

  /** Liquid 7d movers and chanceable / meta uniques (cross-source spreads need poe.ninja and never appear). */
  async scanMarketOpportunities(league?: string | null, o: { category?: string | null; minVolumeDivine?: number; limit?: number; forceRefresh?: boolean } = {}): Promise<MarketOpportunity[]> {
    const snap = await this.ensureSnapshot(league, o.forceRefresh);
    const rates = snap.rates;
    const minVol = o.minVolumeDivine ?? 5;
    const catFilter = normalizeCategoryFilter(o.category);
    const opps: MarketOpportunity[] = [];
    const base = { spreadPct: null, ninjaExalted: null, isChanceable: null, baseType: null, maxVolumeCurrency: null, volumeDivine: null };
    for (const e of snap.entriesById.values()) {
      if (!e.quote || !matchesCategory(e.category, catFilter)) continue;
      const vol = e.volumeDivine ?? 0;
      const chg = e.change7dPct;
      if (vol >= minVol && chg !== null && Math.abs(chg) >= 10) {
        const via = e.maxVolumeCurrency || 'exchange';
        opps.push({
          ...base, id: e.id, name: e.name, category: e.category, kind: 'high_volume_mover', exalted: e.quote.exalted, divine: e.quote.divine,
          volumeDivine: vol, maxVolumeCurrency: e.maxVolumeCurrency, change7dPct: chg, scoutExalted: e.scoutExalted,
          rationale: t(`流動性高的通貨${chg > 0 ? '正在飆漲' : '正在降溫'}（7 日 ${fmtSigned(chg)}%，約 ${fmtFixed(vol)} 神聖石的掛單深度，以 ${via} 計價）。`,
            `Liquid exchange ${chg > 0 ? 'surging' : 'cooling'} (${fmtSigned(chg)}% 7d, ${fmtFixed(vol)} Divine volume via ${via}).`),
        });
      }
    }
    let uCats: string[] = [];
    if (catFilter === null || catFilter === 'unique' || catFilter === 'uniques') uCats = ['accessory', 'flask', 'jewel'];
    else if (POE2SCOUT_UNIQUE_CATEGORIES.includes(catFilter)) uCats = [catFilter];
    for (const ucat of uCats) {
      let uniques: UniqueMarketQuote[];
      try { uniques = await this.getUniquesByCategory(ucat, league, { page: 1, perPage: 60 }); } catch { continue; }
      for (const uq of uniques) {
        const qty = uq.quantity ?? 0;
        const divVal = uq.divine || uq.exalted / rates.divineExalted;
        if (qty < 5 || divVal < 1) continue;
        const bt = uq.baseType || 'base';
        if (uq.isChanceable && divVal >= 2) {
          opps.push({
            ...base, id: uq.id, name: uq.name, category: uq.category, kind: 'chanceable_unique', exalted: uq.exalted, divine: uq.divine,
            change7dPct: uq.change7dPct, scoutExalted: uq.exalted, isChanceable: true, baseType: uq.baseType,
            rationale: t(`可用機會石轉出的高價傳奇，底材 ${bt}（${fmtFixed(divVal)} 神聖石，${qty} 筆在售）。`, `High-value chanceable unique on ${bt} (${fmtFixed(divVal)} Divine, ${qty} active listings).`),
          });
        } else if (divVal >= 15) {
          opps.push({
            ...base, id: uq.id, name: uq.name, category: uq.category, kind: 'high_value_meta', exalted: uq.exalted, divine: uq.divine,
            change7dPct: uq.change7dPct, scoutExalted: uq.exalted, isChanceable: uq.isChanceable, baseType: uq.baseType,
            rationale: t(`流通的熱門追求傳奇（${fmtFixed(divVal)} 神聖石，${qty} 筆在售）。`, `Liquid meta chase unique (${fmtFixed(divVal)} Divine, ${qty} active listings).`),
          });
        }
      }
    }
    const key = (x: MarketOpportunity): [number, number, number] => [x.kind === 'chanceable_unique' ? 1 : 0, x.volumeDivine || (x.divine ?? 0), Math.abs(x.change7dPct || x.spreadPct || 0)];
    opps.sort((a, b) => { const ka = key(a), kb = key(b); return kb[0] - ka[0] || kb[1] - ka[1] || kb[2] - ka[2]; });
    return opps.slice(0, Math.max(1, o.limit ?? 25));
  }

  async compareBossEv(league?: string | null, o: { encounter?: string | null; forceRefresh?: boolean } = {}): Promise<BossEvResult> {
    const lg = this.league(league);
    const rates = await this.getReferenceRates(lg, o.forceRefresh);
    return calculateBossEv(lg, { divineExalted: rates.divineExalted || 450, getPrice: n => this.getPrice(n, lg), encounter: o.encounter });
  }

  /** Priced items, liquidity and 7d momentum aggregated over snapshot categories (used by farming). */
  async getCategoryMarketSummary(categories: string[], league?: string | null, o: { tokenFilter?: string[]; entryTokens?: string[]; minVolumeDivine?: number; topN?: number; forceRefresh?: boolean } = {}): Promise<CategoryMarketSummary> {
    const snap = await this.ensureSnapshot(league, o.forceRefresh);
    return categoryMarketSummary(snap, categories, o);
  }

  private async resolveScoutCurrencyItemId(q: number | string, league: string): Promise<number> {
    if (typeof q === 'number') return q;
    const text = String(q).trim();
    if (/^\d+$/.test(text)) return parseInt(text, 10);
    const snap = await this.ensureSnapshot(league);
    let apiId: string | null = null;
    for (const c of candidateAliasSlugs(text)) {
      const cid = snap.aliasToId.get(c) ?? (snap.entriesById.has(c) ? c : null);
      if (cid) { apiId = cid; break; }
    }
    if (apiId) {
      try {
        const raw = asRecord(await this.scoutGet(`/poe2/Leagues/${encodeURIComponent(league)}/Currencies/${encodeURIComponent(apiId)}`));
        if (typeof raw.CurrencyItemId === 'number' && Number.isInteger(raw.CurrencyItemId)) return raw.CurrencyItemId;
      } catch { /* fall through */ }
    }
    return this.resolveScoutItemId(q, league);
  }

  private async resolveScoutItemId(q: number | string, league: string): Promise<number> {
    if (typeof q === 'number') return q;
    const text = String(q).trim();
    if (/^\d+$/.test(text)) return parseInt(text, 10);
    const snap = await this.ensureSnapshot(league);
    for (const c of candidateAliasSlugs(text)) {
      const cid = snap.aliasToId.get(c) ?? (snap.entriesById.has(c) ? c : null);
      const e = cid ? snap.entriesById.get(cid) : undefined;
      if (e && e.itemId !== null) return e.itemId;
    }
    const norm = normalizeMarketSlug(text);
    for (const e of snap.entriesById.values()) if (e.itemId !== null && normalizeMarketSlug(e.name) === norm) return e.itemId;
    throw new Error(`Could not resolve poe2scout ItemId for '${q}' in '${league}'`);
  }
}

export interface CategoryMarketRow { id: string; name: string; category: string; exalted: number; divine: number; volumeDivine: number | null; change7dPct?: number | null }
export interface CategoryMarketSummary {
  categories: string[];
  pricedCount: number;
  liquidCount: number;
  totalVolumeDivine: number;
  volumeWeightedChange7dPct: number | null;
  medianLiquidDivine: number;
  p90LiquidDivine: number;
  topLiquidItems: CategoryMarketRow[];
  entryTickets: CategoryMarketRow[];
}

export function categoryMarketSummary(snap: LeagueSnapshot, categories: string[], o: { tokenFilter?: string[]; entryTokens?: string[]; minVolumeDivine?: number; topN?: number } = {}): CategoryMarketSummary {
  const divEx = Math.max(1, snap.rates.divineExalted || 450);
  const catSet = new Set(categories.filter(c => c && c.trim()).map(c => c.trim().toLowerCase()));
  const toks = (o.tokenFilter ?? []).filter(x => x && x.trim()).map(x => x.trim().toLowerCase());
  const entToks = (o.entryTokens ?? []).filter(x => x && x.trim()).map(x => x.trim().toLowerCase());
  const minVol = o.minVolumeDivine ?? 0.25;
  const matched: MarketEntry[] = [];
  const entryRows: CategoryMarketRow[] = [];
  const seen = new Set<string>();
  for (const e of snap.entriesById.values()) {
    if (!e.quote || e.quote.exalted <= 0) continue;
    const nameLow = e.name.toLowerCase();
    if (nameLow.includes('reliquary key') || e.category === 'vaultkeys') continue;
    if (entToks.length && entToks.some(et => nameLow.includes(et)) && !seen.has(e.id)) {
      seen.add(e.id);
      entryRows.push({ id: e.id, name: e.name, category: e.category, exalted: pyRound(e.quote.exalted, 2), divine: pyRound(e.quote.exalted / divEx, 3), volumeDivine: e.volumeDivine !== null ? pyRound(e.volumeDivine, 2) : null });
    }
    if (!catSet.has(e.category)) continue;
    if (toks.length && !toks.some(tk => nameLow.includes(tk))) continue;
    matched.push(e);
  }
  const liquid = matched.filter(e => e.volumeDivine !== null && e.volumeDivine >= minVol);
  const pool = liquid.length ? liquid : [...matched];
  const totalVol = matched.reduce((s, e) => s + (e.volumeDivine ?? 0), 0);
  let num = 0, den = 0;
  for (const e of matched) {
    if (e.change7dPct !== null && Math.abs(e.change7dPct) <= 300) {
      const w = Math.max(0.1, e.volumeDivine ?? 0.1);
      num += e.change7dPct * w;
      den += w;
    }
  }
  const divVals = pool.filter(e => e.quote).map(e => e.quote!.exalted / divEx).sort((a, b) => a - b);
  const median = divVals.length ? pyRound(divVals[Math.floor(divVals.length / 2)], 3) : 0;
  const p90Idx = divVals.length ? Math.min(divVals.length - 1, Math.trunc(divVals.length * 0.9)) : 0;
  const p90 = divVals.length ? pyRound(divVals[p90Idx], 3) : 0;
  pool.sort((a, b) => (b.quote?.exalted ?? 0) - (a.quote?.exalted ?? 0) || (b.volumeDivine ?? 0) - (a.volumeDivine ?? 0));
  const top = pool.slice(0, Math.max(1, o.topN ?? 5)).filter(e => e.quote).map(e => ({
    id: e.id, name: e.name, category: e.category, exalted: pyRound(e.quote!.exalted, 2), divine: pyRound(e.quote!.exalted / divEx, 3),
    volumeDivine: e.volumeDivine !== null ? pyRound(e.volumeDivine, 2) : null, change7dPct: e.change7dPct,
  }));
  entryRows.sort((a, b) => (b.volumeDivine ?? 0) - (a.volumeDivine ?? 0) || b.exalted - a.exalted);
  return {
    categories: [...catSet].sort(), pricedCount: matched.length, liquidCount: liquid.length, totalVolumeDivine: pyRound(totalVol, 2),
    volumeWeightedChange7dPct: den > 0 ? pyRound(num / den, 2) : null, medianLiquidDivine: median, p90LiquidDivine: p90,
    topLiquidItems: top, entryTickets: entryRows.slice(0, 5),
  };
}
