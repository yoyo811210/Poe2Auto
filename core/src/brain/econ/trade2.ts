// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
// Official PoE2 trade2 API client (trade/trade2_client.py): search / fetch / exchange / data, listing
// parsing and the fixer-resistant price distribution. Works against the international or Taiwan realm
// (same API shape). All requests go through the injected Http; no cookies / POESESSID are used.
import type { AffixSide, ItemRarity, ModDomain, ParsedItem, ParsedMod, StatRollRange, TradeListing } from './types.ts';
import { isInstantBuyout } from './types.ts';
import type { EconomyService } from './economy.ts';
import type { TradeSearchBody } from './statMatcher.ts';
import { type Http, type Realm, DEFAULT_LEAGUE, STATIC_DATA_TTL_SECONDS, TRADE_HOSTS, TtlCache, normalizeLeagueName } from './http.ts';
import { BASE_SKILL_LINES, extractGrantedSkillLines, extractSocketedRuneNames, stripWikiMarkup } from './itemParser.ts';
import { type Text, asArray, asRecord, fmtFixed, iqrMean, pyRound, quantile, str, t } from './util.ts';

export const TRADE2_MAX_FETCH_BATCH = 10;
export const STATIC_DATA_ENDPOINTS: readonly string[] = ['leagues', 'stats', 'items', 'static', 'filters'];
export const VALID_STATUS_OPTIONS: readonly string[] = ['available', 'securable', 'onlineleague', 'online', 'any'];
const NUMBER_RE = /[+-]?\d+(?:\.\d+)?/g;
const JEWELRY_KEYWORDS = ['amulet', 'ring', 'belt'];

/** Web URL of a search (what the user opens in the browser). */
export function buildTradeUrl(league: string, queryId: string, realm: Realm = 'intl'): string {
  return `${TRADE_HOSTS[realm]}/trade2/search/poe2/${encodeURIComponent(league)}/${queryId}`;
}

export function extractRuneSockets(itemObj: Record<string, unknown>): number {
  let n = 0;
  for (const s of asArray(itemObj.sockets)) {
    if (s && typeof s === 'object') {
      const type = (str((s as Record<string, unknown>).type) || 'rune').trim().toLowerCase();
      if (type === 'rune' || type === 'augment') n++;
    }
  }
  return n;
}

export interface TradeSearchResponse { id: string; complexity: number | null; result: string[]; total: number; inexact: boolean; league: string; tradeUrl: string }
export interface ExchangeOffer { listingId: string; accountName: string; online: boolean; haveCurrency: string; haveAmount: number; wantCurrency: string; wantAmount: number; stock: number; havePerWant: number }
export interface TradeExchangeResponse { id: string; league: string; total: number; offers: ExchangeOffer[] }
export interface PriceDistribution {
  countTotal: number; countDeduplicated: number; countSecurable: number; countWhisper: number; minExalted: number | null; p25Exalted: number | null;
  medianExalted: number | null; p75Exalted: number | null; securableMinExalted: number | null; securableMedianExalted: number | null; securableMedianGoldFee: number | null;
}
export type PriceBasis = 'securable_median' | 'securable_single' | 'whisper_iqr_mean' | 'none' | `economy:${string}`;
export interface PriceCheckResult {
  valuedAt: string;
  league: string;
  queryId: string | null;
  tradeUrl: string | null;
  totalMatches: number;
  estimatedExalted: number | null;
  estimatedDivine: number | null;
  recommendedMarketValueExalted: number | null;
  priceBasis: PriceBasis;
  securableMedianGoldFee: number | null;
  distribution: PriceDistribution;
  listings: TradeListing[];
  fixerWarnings: Text[];
  queryStrategy: string | null;
  matchedFilters: string[];
  droppedFilters: string[];
  relaxationSteps: number;
  minExalted: number | null; p10Exalted: number | null; medianExalted: number | null; iqrMeanExalted: number | null;
  minDivine: number | null; p10Divine: number | null; medianDivine: number | null; iqrMeanDivine: number | null;
  securableListings: TradeListing[];
  whisperListings: TradeListing[];
}

const safeFloat = (v: unknown): number | null => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string') { const n = Number(v.trim().replace(/%/g, '').replace(/\+/g, '')); return v.trim() !== '' && Number.isFinite(n) ? n : null; }
  return null;
};

function resolveModDomain(entry: Record<string, unknown>, def: ModDomain): ModDomain {
  const flags = asRecord(entry.flags);
  if (flags.desecrated) return 'desecrated';
  if (flags.fractured) return 'fractured';
  const d = str(entry.domain).trim().toLowerCase();
  if (d === 'desecrated') return 'desecrated';
  if (d === 'fractured') return 'fractured';
  if (d === 'rune' || d === 'augment') return 'rune';
  if (d === 'implicit') return 'implicit';
  if (d === 'enchant') return 'enchant';
  if (d === 'crafted' || d === 'bench') return 'crafted';
  if (d === 'corrupted') return 'corrupted';
  if (d === 'skill') return 'skill';
  return def;
}

const numbersIn = (s: string): number[] => (s.match(NUMBER_RE) ?? []).map(Number);
const mod = (p: Partial<ParsedMod> & Pick<ParsedMod, 'rawText' | 'domain'>): ParsedMod => ({
  affixSide: null, affixName: null, displayTier: null, values: [], rollRanges: [], tags: [], unscalable: false, bonded: false, tradeStatIds: [], ...p,
});

/** Structured mods of a trade2/fetch item (domain from `flags` / `domain`, rolls from `mods[0].magnitudes`). */
export function parseStructuredMods(itemObj: Record<string, unknown>): ParsedMod[] {
  const sections: Array<[string, ModDomain]> = [['enchantMods', 'enchant'], ['runeMods', 'rune'], ['implicitMods', 'implicit'], ['fracturedMods', 'fractured'], ['explicitMods', 'explicit'], ['desecratedMods', 'desecrated'], ['craftedMods', 'crafted']];
  const seen = new Set<string>();
  const out: ParsedMod[] = [];
  for (const [field, def] of sections) {
    const list = itemObj[field];
    if (!Array.isArray(list)) continue;
    for (const entry of list) {
      if (typeof entry === 'string') {
        const clean = stripWikiMarkup(entry).trim();
        if (!clean) continue;
        const k = `${def}\u0000${clean}\u0000`;
        if (seen.has(k)) continue;
        seen.add(k);
        out.push(mod({ rawText: clean, domain: def, values: numbersIn(clean), bonded: clean.toLowerCase().startsWith('bonded:') }));
        continue;
      }
      if (!entry || typeof entry !== 'object') continue;
      const e = entry as Record<string, unknown>;
      const clean = stripWikiMarkup(str(e.description).trim()).trim();
      if (!clean) continue;
      const dom = resolveModDomain(e, def);
      const rawHash = str(e.hash).trim();
      const statId = rawHash.startsWith('stat.') ? rawHash.slice(5) : rawHash;
      const k = `${dom}\u0000${clean}\u0000${statId}`;
      if (seen.has(k)) continue;
      seen.add(k);
      let affixName: string | null = null, tierCode: string | null = null, side: AffixSide | null = null, reqLevel: number | null = null;
      const ranges: StatRollRange[] = [];
      const sub = asArray(e.mods)[0];
      if (sub && typeof sub === 'object') {
        const s = sub as Record<string, unknown>;
        if (s.name) affixName = stripWikiMarkup(str(s.name)).trim() || null;
        if (s.tier) {
          tierCode = str(s.tier).trim();
          if (tierCode.toUpperCase().startsWith('P')) side = 'prefix';
          else if (tierCode.toUpperCase().startsWith('S')) side = 'suffix';
        }
        if (typeof s.level === 'number') reqLevel = Math.trunc(s.level);
        for (const m of asArray(s.magnitudes)) {
          const mm = asRecord(m);
          const lo = safeFloat(mm.min), hi = safeFloat(mm.max);
          if (lo !== null && hi !== null) ranges.push({ min: Math.min(lo, hi), max: Math.max(lo, hi) });
        }
      }
      if (side === null) side = dom === 'implicit' ? 'implicit' : dom === 'enchant' ? 'enchant' : dom === 'rune' ? 'socketable' : null;
      out.push(mod({ rawText: clean, domain: dom, affixSide: side, affixName, tierCode, requiredLevel: reqLevel, values: numbersIn(clean), rollRanges: ranges, bonded: clean.toLowerCase().startsWith('bonded:'), tradeStatIds: statId ? [statId] : [] }));
    }
  }
  return out;
}

function firstPropNumber(prop: Record<string, unknown>): number | null {
  const vals = asArray(prop.values);
  if (!vals.length) return null;
  const first = vals[0];
  const raw = Array.isArray(first) && first.length ? first[0] : first;
  if (typeof raw === 'number') return raw;
  if (typeof raw === 'string') { const m = /[+-]?\d+(?:\.\d+)?/.exec(raw); if (m) return Number(m[0]); }
  return null;
}

function parseRequirements(raw: unknown): ParsedItem['requirements'] {
  const r = { level: 0, strength: 0, dexterity: 0, intelligence: 0 };
  for (const reqRaw of asArray(raw)) {
    const req = asRecord(reqRaw);
    const name = stripWikiMarkup(str(req.name)).trim().toLowerCase();
    const num = firstPropNumber(req);
    if (num === null) continue;
    const v = Math.trunc(num);
    if (name.includes('level')) r.level = v;
    else if (name === 'str' || name === 'strength') r.strength = v;
    else if (name === 'dex' || name === 'dexterity') r.dexterity = v;
    else if (name === 'int' || name === 'intelligence') r.intelligence = v;
  }
  return r;
}

function parseProperties(raw: unknown): Record<string, number | string> {
  const out: Record<string, number | string> = {};
  asArray(raw).forEach((pRaw, idx) => {
    if (!pRaw || typeof pRaw !== 'object') return;
    const p = pRaw as Record<string, unknown>;
    const name = stripWikiMarkup(str(p.name)).trim();
    const low = name.toLowerCase();
    if (idx === 0 && Array.isArray(p.values) && p.values.length === 0 && name) { out.itemClass = name; return; }
    const num = firstPropNumber(p);
    if (num === null) return;
    if (low.startsWith('quality')) {
      out.quality = Math.trunc(Math.abs(num));
      const cm = /\(([^)]+)\)/.exec(name);
      if (cm) out.catalystType = cm[1].trim();
    } else if (low === 'spirit') out.spirit = Math.trunc(num);
    else if (low === 'armour') out.armour = Math.trunc(num);
    else if (low.includes('evasion')) out.evasion = Math.trunc(num);
    else if (low.includes('energy shield')) out.energyShield = Math.trunc(num);
    else if (low.includes('ward')) out.ward = Math.trunc(num);
    else if (low.includes('block')) out.blockChance = num;
    else if (low.includes('attacks per second')) out.aps = num;
    else if (low.includes('critical')) out.crit = num;
    else if (low.includes('reload time')) out.reloadTime = num;
    else if (low === 'level') out.gemLevel = Math.trunc(num);
  });
  return out;
}

const numOrNull = (v: number | string | undefined): number | null => (typeof v === 'number' ? v : null);

/** trade2/fetch `item` -> ParsedItem. */
export function parseFetchItem(itemObj: Record<string, unknown>): ParsedItem {
  const rawName = stripWikiMarkup(str(itemObj.name)).trim() || null;
  const baseType = stripWikiMarkup(str(itemObj.baseType || itemObj.typeLine)).trim() || 'Unknown Base';
  const rr = (str(itemObj.rarity) || 'Rare').trim().toLowerCase();
  const rarity: ItemRarity = ['normal', 'magic', 'rare', 'unique', 'gem', 'currency', 'quest'].includes(rr) ? rr as ItemRarity : rr === 'uniquefoil' ? 'unique' : 'rare';
  const props = parseProperties(itemObj.properties);
  const ext = asRecord(itemObj.extended);
  const mods = parseStructuredMods(itemObj);
  const skillLines = extractGrantedSkillLines(itemObj);
  for (const l of skillLines) mods.push(mod({ rawText: l, domain: 'skill', affixSide: 'skill' }));
  return {
    rawText: '', itemClass: typeof props.itemClass === 'string' ? props.itemClass : null, rarity, name: rawName, baseType,
    itemLevel: typeof itemObj.ilvl === 'number' ? Math.trunc(itemObj.ilvl) : null, areaLevel: null, identified: itemObj.identified === undefined ? true : !!itemObj.identified,
    unidentifiedTier: null, quality: numOrNull(props.quality) ?? 0, catalystType: typeof props.catalystType === 'string' ? props.catalystType : null,
    spirit: numOrNull(props.spirit), armour: numOrNull(props.armour), evasion: numOrNull(props.evasion), energyShield: numOrNull(props.energyShield),
    ward: numOrNull(props.ward), blockChance: numOrNull(props.blockChance), physicalDps: safeFloat(ext.pdps), elementalDps: safeFloat(ext.edps),
    totalDps: safeFloat(ext.dps), attacksPerSecond: numOrNull(props.aps), criticalHitChance: numOrNull(props.crit), reloadTime: numOrNull(props.reloadTime),
    runeSockets: extractRuneSockets(itemObj), socketedRunes: [], gemLevel: numOrNull(props.gemLevel), gemSockets: null, spiritReservation: null,
    waystoneTier: null, waystoneRevives: null, waystoneDropChancePct: null, requirements: parseRequirements(itemObj.requirements),
    corrupted: !!itemObj.corrupted, twiceCorrupted: !!itemObj.doubleCorrupted, sanctified: !!itemObj.sanctified, fractured: !!itemObj.fractured,
    mirrored: !!(itemObj.duplicated || itemObj.mirrored), veiledDesecrated: !!itemObj.veiled,
    grantedSkills: skillLines.map(l => l.split(':').slice(1).join(':').trim()), mods, note: itemObj.note ? str(itemObj.note) : null,
    sourceLang: 'en', untranslatedLines: [],
  };
}

/** PoB2 Item.lua text from a parsed trade2/fetch item. */
export function formatParsedItemForPob2(parsed: ParsedItem, itemObj?: Record<string, unknown>): string {
  const lines = [`Rarity: ${parsed.rarity.toUpperCase()}`];
  if (parsed.name) lines.push(parsed.name);
  lines.push(parsed.baseType);
  const jewelry = JEWELRY_KEYWORDS.some(k => parsed.baseType.toLowerCase().includes(k));
  if (parsed.quality > 0 && parsed.catalystType === null && !jewelry) lines.push(`Quality: ${parsed.quality}`);
  let sock = parsed.runeSockets;
  let runes: string[] = [];
  if (itemObj) [sock, runes] = extractSocketedRuneNames(itemObj, parsed.runeSockets);
  if (sock > 0) {
    lines.push(`Sockets: ${new Array(sock).fill('S').join(' ')}`);
    for (const r of runes) lines.push(`Rune: ${r}`);
  }
  if (parsed.requirements.level > 0) lines.push(`LevelReq: ${parsed.requirements.level}`);
  if (parsed.itemLevel !== null) lines.push(`Item Level: ${parsed.itemLevel}`);
  const implicitDomains = new Set<ModDomain>(['enchant', 'rune', 'implicit', 'skill']);
  const implicits = parsed.mods.filter(m => implicitDomains.has(m.domain) && !BASE_SKILL_LINES.has(m.rawText));
  const explicits = parsed.mods.filter(m => !implicitDomains.has(m.domain));
  lines.push(`Implicits: ${implicits.length}`);
  for (const m of implicits) lines.push(`${m.domain === 'enchant' || m.domain === 'rune' ? `{${m.domain}}` : ''}${m.rawText}`);
  for (const m of explicits) {
    if (m.domain === 'fractured') lines.push(`{fractured}${m.rawText}`);
    else if (m.domain === 'desecrated') lines.push(`{desecrated}${m.rawText}`);
    else if (m.domain === 'crafted') lines.push(`{crafted}${m.rawText}`);
    else lines.push(m.rawText);
  }
  if (parsed.sanctified) lines.push('Sanctified');
  if (parsed.corrupted) lines.push('Corrupted');
  return lines.join('\n');
}

export const formatModLineDisplay = (m: ParsedMod): string => (m.domain === 'explicit' ? m.rawText : `${m.rawText} (${m.domain})`);

/** Keep each account's cheapest listing per sale channel; returns extra-listing counts per account. */
export function deduplicateListingsByAccount(listings: TradeListing[]): [TradeListing[], Map<string, number>] {
  const ordered = [...listings].sort((a, b) => a.priceExalted - b.priceExalted || (isInstantBuyout(a) ? 0 : 1) - (isInstantBuyout(b) ? 0 : 1));
  const kept: TradeListing[] = [];
  const seen = new Set<string>();
  const display = new Map<string, string>();
  const extra = new Map<string, number>();
  for (const l of ordered) {
    const raw = l.accountName.trim() || `anon:${l.listingId}`;
    const norm = raw.toLowerCase();
    const key = `${norm}\u0000${isInstantBuyout(l)}`;
    if (!display.has(norm)) display.set(norm, raw);
    if (!seen.has(key)) { seen.add(key); kept.push(l); }
    else extra.set(norm, (extra.get(norm) ?? 0) + 1);
  }
  const out = new Map<string, number>();
  for (const [norm, n] of extra) if (n > 0) out.set(display.get(norm)!, n);
  return [kept, out];
}

/** Fixer-resistant price distribution: instant buyout (securable, gold fee) vs whisper, account dedupe, lowball flags. */
export function summarizePriceCheck(listings: TradeListing[], o: { league?: string; queryId?: string | null; tradeUrl?: string | null; totalMatches?: number | null; divineExalted?: number | null; realm?: Realm } = {}): PriceCheckResult {
  const league = o.league ?? DEFAULT_LEAGUE;
  const url = o.tradeUrl || (o.queryId ? buildTradeUrl(league, o.queryId, o.realm) : null);
  const valid = listings.filter(l => l.priceExalted > 0);
  const [deduped, extraBy] = deduplicateListingsByAccount(valid);
  const securable = deduped.filter(isInstantBuyout);
  const whispers = deduped.filter(l => !isInstantBuyout(l));
  const warnings: Text[] = [];
  for (const [acct, n] of [...extraBy].sort((a, b) => b[1] - a[1])) {
    if (n >= 2) warnings.push(t(`已合併帳號「${acct}」的 ${n} 筆重複掛單（可能是洗價的倉庫牆）。`, `Collapsed ${n} duplicate listings from account '${acct}' (possible stash-wall price-fixing).`));
  }
  // deduped is sorted by price, so these lists are sorted too.
  const dp = deduped.map(l => l.priceExalted);
  const sp = securable.map(l => l.priceExalted);
  const wp = whispers.map(l => l.priceExalted);
  const minEx = quantile(dp, 0), p10 = quantile(dp, 0.1), p25 = quantile(dp, 0.25), med = quantile(dp, 0.5), p75 = quantile(dp, 0.75);
  const secMin = quantile(sp, 0), secMed = quantile(sp, 0.5);
  // poe2brain does not sort fees before taking the median; kept as-is.
  const fees = securable.filter(l => l.fee !== null && l.fee >= 0).map(l => l.fee as number);
  const feeRaw = quantile(fees, 0.5);
  const medFee = feeRaw !== null ? pyRound(feeRaw) : null;
  let forEstimate = [...dp];
  if (secMin !== null && sp.length >= 1 && wp.length) {
    const lowballs = wp.filter(p => p < 0.5 * secMin);
    if (lowballs.length) {
      const lo = fmtFixed(Math.min(...lowballs), 2), fl = fmtFixed(secMin, 2);
      warnings.push(t(`${lowballs.length} 筆私訊交易掛單（最低 ${lo} 崇高石）比即時購買底價（${fl} 崇高石）低 50% 以上——多半是不回應的洗價單。`,
        `${lowballs.length} in-person whisper listing(s) (min ${lo} ex) sit >50% below Instant Buyout floor (${fl} ex) — likely unresponsive price-fixers.`));
      const nonLow = deduped.filter(l => isInstantBuyout(l) || l.priceExalted >= 0.5 * secMin).map(l => l.priceExalted);
      if (nonLow.length) forEstimate = nonLow;
    }
  } else if (med !== null && dp.length >= 5) {
    const lows = dp.filter(p => p < 0.25 * med);
    if (lows.length && lows.length <= Math.floor(dp.length / 3)) {
      const m = fmtFixed(med, 2);
      const tail = wp.length
        ? t('壓價前請先確認是否真能即時購買。', 'verify buyout availability before underpricing.')
        : t('可能已被搶購或標錯價；壓價前請以中位數為準。', 'likely sniped or mispriced; anchor to median before underpricing.');
      warnings.push(t(`偵測到 ${lows.length} 筆極低價離群掛單（低於中位數 ${m} 崇高石的 25%）——${tail.zh}`, `${lows.length} extreme low outlier listing(s) (<25% of median ${m} ex) detected — ${tail.en}`));
      const trimmed = dp.filter(p => p >= 0.25 * med);
      if (trimmed.length) forEstimate = trimmed;
    }
  }
  const iqr = iqrMean(forEstimate);
  let rec: number | null, basis: PriceBasis;
  if (sp.length >= 2 && secMed !== null) { rec = secMed; basis = 'securable_median'; }
  else if (sp.length === 1 && secMin !== null) { rec = secMin; basis = 'securable_single'; }
  else if (iqr !== null) { rec = iqr; basis = 'whisper_iqr_mean'; }
  else { rec = null; basis = 'none'; }
  const div = o.divineExalted ?? null;
  const toDiv = (v: number | null) => (v === null || div === null || div <= 0 ? null : pyRound(v / div, 4));
  return {
    valuedAt: new Date().toISOString(), league, queryId: o.queryId ?? null, tradeUrl: url, totalMatches: o.totalMatches ?? valid.length,
    estimatedExalted: iqr, estimatedDivine: toDiv(iqr), recommendedMarketValueExalted: rec, priceBasis: basis, securableMedianGoldFee: medFee,
    distribution: {
      countTotal: valid.length, countDeduplicated: deduped.length, countSecurable: securable.length, countWhisper: whispers.length, minExalted: minEx,
      p25Exalted: p25, medianExalted: med, p75Exalted: p75, securableMinExalted: secMin, securableMedianExalted: secMed, securableMedianGoldFee: medFee,
    },
    listings: deduped, fixerWarnings: warnings, queryStrategy: null, matchedFilters: [], droppedFilters: [], relaxationSteps: 0,
    minExalted: minEx, p10Exalted: p10, medianExalted: med, iqrMeanExalted: iqr, minDivine: toDiv(minEx), p10Divine: toDiv(p10), medianDivine: toDiv(med),
    iqrMeanDivine: toDiv(iqr), securableListings: securable, whisperListings: whispers,
  };
}

function dedupeIds(ids: string[], maxItems?: number | null): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of ids) {
    const tok = String(raw).trim();
    if (!tok || seen.has(tok)) continue;
    seen.add(tok);
    out.push(tok);
    if (maxItems != null && out.length >= maxItems) break;
  }
  return out;
}

export function parseExchangeResponse(respRaw: unknown, league: string): TradeExchangeResponse {
  const resp = asRecord(respRaw);
  const raw = resp.result;
  const entries = Array.isArray(raw) ? raw : raw && typeof raw === 'object' ? Object.values(raw) : [];
  const offers: ExchangeOffer[] = [];
  for (const eRaw of entries) {
    const e = asRecord(eRaw);
    const listing = e.listing;
    if (!listing || typeof listing !== 'object') continue;
    const l = listing as Record<string, unknown>;
    const acct = asRecord(l.account);
    const name = str(acct.name) || 'unknown';
    const online = acct.online !== undefined && acct.online !== null && acct.online !== false;
    for (const offRaw of asArray(l.offers)) {
      const off = asRecord(offRaw);
      const ex = asRecord(off.exchange), it = asRecord(off.item);
      const hc = str(ex.currency), wc = str(it.currency);
      const ha = safeFloat(ex.amount), wa = safeFloat(it.amount);
      if (!hc || !wc || !ha || !wa || wa <= 0) continue;
      offers.push({ listingId: str(e.id || it.id), accountName: name, online, haveCurrency: hc, haveAmount: ha, wantCurrency: wc, wantAmount: wa, stock: typeof it.stock === 'number' ? Math.trunc(it.stock) : 0, havePerWant: pyRound(ha / wa, 6) });
    }
  }
  return { id: str(resp.id), league, total: Math.trunc(Number(resp.total) || 0), offers };
}

export interface SearchOptions { league?: string | null; statusOption?: string | null; securableOnly?: boolean | null; sort?: Record<string, string> | null }

export interface Trade2ClientOptions {
  http: Http;
  realm?: Realm;
  /** Converts listing prices to exalted; without it only exalted-priced listings can be valued. */
  economy?: EconomyService | null;
  staticTtlSeconds?: number;
  now?: () => number;
  defaultLeague?: string;
}

export type SearchQueryInput = TradeSearchBody | Record<string, unknown> | null | undefined;

/** Official trade2 client for one realm (intl or tw). */
export class Trade2Client {
  readonly http: Http;
  readonly realm: Realm;
  readonly baseUrl: string;
  readonly economy: EconomyService | null;
  readonly staticTtlSeconds: number;
  readonly defaultLeague: string;
  private cache: TtlCache;

  constructor(o: Trade2ClientOptions) {
    this.http = o.http;
    this.realm = o.realm ?? 'intl';
    this.baseUrl = `${TRADE_HOSTS[this.realm]}/api/trade2`;
    this.economy = o.economy ?? null;
    this.staticTtlSeconds = o.staticTtlSeconds ?? STATIC_DATA_TTL_SECONDS;
    this.cache = new TtlCache(o.now);
    this.defaultLeague = o.defaultLeague ?? DEFAULT_LEAGUE;
  }

  /** /api/trade2/data/{leagues,stats,items,static,filters}, cached 4 h (stale served on error). */
  async getStaticData(endpoint: string, forceRefresh = false): Promise<Array<Record<string, unknown>>> {
    const key = endpoint.trim().toLowerCase();
    if (!STATIC_DATA_ENDPOINTS.includes(key)) throw new Error(`Unknown trade2 static data endpoint '${endpoint}'; expected one of ${[...STATIC_DATA_ENDPOINTS].sort().join(', ')}`);
    const raw = await this.cache.get(this.http, { url: `${this.baseUrl}/data/${key}`, method: 'GET', bucket: 'trade-data' }, this.staticTtlSeconds, forceRefresh);
    return asArray(asRecord(raw).result).filter(x => x && typeof x === 'object').map(x => ({ ...(x as Record<string, unknown>) }));
  }

  prepareSearchBody(query: SearchQueryInput, o: { statusOption?: string | null; securableOnly?: boolean | null; sort?: Record<string, string> | null } = {}): { query: Record<string, unknown>; sort: Record<string, string> } {
    const so = o.securableOnly ?? null;
    let status: string;
    if (so === true) status = 'securable';
    else if (o.statusOption != null) status = o.statusOption;
    else if (so === false) status = 'available';
    else status = 'securable';
    if (!VALID_STATUS_OPTIONS.includes(status)) throw new Error(`Invalid trade2 status.option '${status}'; expected one of ${[...VALID_STATUS_OPTIONS].sort().join(', ')}`);
    const raw: Record<string, unknown> = query ? { ...(query as Record<string, unknown>) } : {};
    let inner: Record<string, unknown>;
    let sort: Record<string, string>;
    if (raw.query && typeof raw.query === 'object') {
      inner = JSON.parse(JSON.stringify(raw.query)) as Record<string, unknown>;
      sort = o.sort ? { ...o.sort } : { ...((raw.sort as Record<string, string> | undefined) ?? { price: 'asc' }) };
    } else {
      inner = JSON.parse(JSON.stringify(raw)) as Record<string, unknown>;
      sort = o.sort ? { ...o.sort } : { price: 'asc' };
    }
    const cur = inner.status;
    if (so === true || o.statusOption != null || !('status' in inner)) inner.status = { option: status };
    else if (so === false && (cur === 'securable' || (cur && typeof cur === 'object' && (cur as Record<string, unknown>).option === 'securable' && Object.keys(cur).length === 1))) inner.status = { option: 'available' };
    else if (typeof cur === 'string') inner.status = { option: cur };
    if (!('stats' in inner)) inner.stats = [{ type: 'and', filters: [] }];
    return { query: inner, sort };
  }

  async search(query: SearchQueryInput, o: SearchOptions = {}): Promise<TradeSearchResponse> {
    const body = this.prepareSearchBody(query, o);
    const league = normalizeLeagueName(o.league, this.defaultLeague);
    const resp = asRecord(await this.http({ url: `${this.baseUrl}/search/poe2/${encodeURIComponent(league)}`, method: 'POST', body, bucket: 'trade-search' }));
    const qid = str(resp.id);
    return {
      id: qid, complexity: typeof resp.complexity === 'number' ? resp.complexity : null, result: asArray(resp.result).filter(Boolean).map(String),
      total: Math.trunc(Number(resp.total) || 0), inexact: !!resp.inexact, league, tradeUrl: buildTradeUrl(league, qid, this.realm),
    };
  }

  /** GET /fetch/{ids}?query=...&realm=poe2 in batches of 10. */
  async fetch(itemIds: string[], o: { queryId?: string | null; maxItems?: number | null; realm?: string } = {}): Promise<Array<Record<string, unknown>>> {
    const ids = dedupeIds(itemIds, o.maxItems);
    const out: Array<Record<string, unknown>> = [];
    for (let i = 0; i < ids.length; i += TRADE2_MAX_FETCH_BATCH) {
      const batch = ids.slice(i, i + TRADE2_MAX_FETCH_BATCH);
      let url = `${this.baseUrl}/fetch/${batch.join(',')}?realm=${encodeURIComponent(o.realm ?? 'poe2')}`;
      if (o.queryId) url += `&query=${encodeURIComponent(o.queryId)}`;
      const resp = asRecord(await this.http({ url, method: 'GET', bucket: 'trade-fetch' }));
      for (const row of asArray(resp.result)) if (row && typeof row === 'object') out.push({ ...(row as Record<string, unknown>) });
    }
    return out;
  }

  /** Bulk currency exchange order book (POST /exchange/poe2/{league}). */
  async exchange(have: string | string[], want: string | string[], o: { league?: string | null; statusOption?: string; minimum?: number | null } = {}): Promise<TradeExchangeResponse> {
    const q: Record<string, unknown> = { status: { option: o.statusOption ?? 'online' }, have: typeof have === 'string' ? [have] : [...have], want: typeof want === 'string' ? [want] : [...want] };
    if (o.minimum != null && o.minimum > 0) q.minimum = Math.trunc(o.minimum);
    const league = normalizeLeagueName(o.league, this.defaultLeague);
    const resp = await this.http({ url: `${this.baseUrl}/exchange/poe2/${encodeURIComponent(league)}`, method: 'POST', body: { engine: 'new', query: q, sort: { have: 'asc' } }, bucket: 'trade-exchange' });
    return parseExchangeResponse(resp, league);
  }

  private async currencyRates(league: string): Promise<[Record<string, number>, number | null]> {
    if (!this.economy) return [{ exalted: 1 }, null];
    try {
      const r = await this.economy.getReferenceRates(league);
      return [r.ratesInExalted, r.ratesInExalted.divine ?? null];
    } catch {
      return [{ exalted: 1 }, null];
    }
  }

  async parseListing(rawEntry: Record<string, unknown>, o: { league?: string; currencyRates?: Record<string, number> } = {}): Promise<TradeListing | null> {
    const listing = rawEntry.listing, itemObj = rawEntry.item;
    if (!listing || typeof listing !== 'object' || !itemObj || typeof itemObj !== 'object') return null;
    const l = listing as Record<string, unknown>;
    const item = itemObj as Record<string, unknown>;
    const price = l.price;
    if (!price || typeof price !== 'object') return null;
    const p = price as Record<string, unknown>;
    const amount = safeFloat(p.amount);
    const currency = str(p.currency).trim().toLowerCase();
    if (amount === null || amount <= 0 || !currency) return null;
    const league = o.league ?? this.defaultLeague;
    const rates = o.currencyRates ?? (await this.currencyRates(league))[0];
    let unit: number | null = rates[currency] ?? null;
    if (unit === null && 'divine' in rates && this.economy) {
      try { unit = await this.economy.convertToExalted(1, currency, league); } catch { return null; }
    }
    if (unit === null || unit <= 0) return null;
    const feeRaw = l.fee;
    const fee = typeof feeRaw === 'number' ? Math.trunc(feeRaw) : null;
    const whisper = l.whisper ? str(l.whisper) : null;
    const acct = asRecord(l.account);
    const parsed = parseFetchItem(item);
    return {
      listingId: str(rawEntry.id || item.id), itemName: parsed.name, baseType: parsed.baseType, itemLevel: parsed.itemLevel,
      requiredLevel: parsed.requirements.level || null, corrupted: parsed.corrupted, priceAmount: amount, priceCurrency: currency,
      priceExalted: pyRound(amount * unit, 4), saleType: fee !== null ? 'securable' : whisper ? 'whisper' : 'unknown', fee, whisper,
      accountName: str(acct.name) || 'unknown', online: acct.online !== undefined && acct.online !== null && acct.online !== false,
      indexedAt: l.indexed ? str(l.indexed) : null, pobItemText: formatParsedItemForPob2(parsed, item), modLines: parsed.mods.map(formatModLineDisplay),
    };
  }

  async parseListings(rawEntries: Array<Record<string, unknown>>, o: { league?: string; currencyRates?: Record<string, number> } = {}): Promise<TradeListing[]> {
    const rates = o.currencyRates ?? (await this.currencyRates(o.league ?? this.defaultLeague))[0];
    const out: TradeListing[] = [];
    for (const e of rawEntries) {
      const p = await this.parseListing(e, { league: o.league, currencyRates: rates });
      if (p) out.push(p);
    }
    return out;
  }

  private async pricedMatches(raw: Array<Record<string, unknown>>, o: { league: string; rates: Record<string, number>; query: SearchQueryInput; statusOption?: string | null; securableOnly?: boolean | null }): Promise<TradeListing[]> {
    const submitted = this.prepareSearchBody(o.query, { statusOption: o.statusOption, securableOnly: o.securableOnly }).query;
    const buyouts = asRecord(submitted.status).option === 'securable';
    const price = asRecord(asRecord(asRecord(asRecord(submitted.filters).trade_filters).filters).price);
    const maxEx = price.option === undefined || price.option === null || price.option === 'exalted' ? (typeof price.max === 'number' ? price.max : null) : null;
    const listings = await this.parseListings(raw, { league: o.league, currencyRates: o.rates });
    return listings.filter(l => (!buyouts || isInstantBuyout(l)) && (maxEx === null || l.priceExalted <= maxEx));
  }

  /** search -> fetch (up to maxFetch, default 20) -> priced listings -> summarizePriceCheck. */
  async priceCheck(query: SearchQueryInput, o: SearchOptions & { maxFetch?: number; limit?: number | null } = {}): Promise<PriceCheckResult> {
    const fetchCap = o.limit != null ? Math.max(o.limit, 10) : o.maxFetch ?? 20;
    const league = normalizeLeagueName(o.league, this.defaultLeague);
    const sr = await this.search(query, { ...o, league });
    if (!sr.result.length) return summarizePriceCheck([], { league, queryId: sr.id, tradeUrl: sr.tradeUrl, totalMatches: sr.total, realm: this.realm });
    const [rates, divEx] = await this.currencyRates(league);
    const raw = await this.fetch(sr.result, { queryId: sr.id, maxItems: fetchCap });
    const listings = await this.pricedMatches(raw, { league, rates, query, statusOption: o.statusOption, securableOnly: o.securableOnly });
    return summarizePriceCheck(listings, { league, queryId: sr.id, tradeUrl: sr.tradeUrl, totalMatches: sr.total, divineExalted: divEx, realm: this.realm });
  }
}
