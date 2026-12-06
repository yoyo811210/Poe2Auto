// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
// Entry points mirroring the public trade tools (mcp/trade_tools.py), without the MCP/CLI wrapping.
import type { ZhNames } from '../../zhNames.ts';
import { type CraftStateProbe, type DumpTriageReport, TradeAdvisor } from './advisor.ts';
import { ArbitrageScanner } from './arbitrage.ts';
import type { ArbitrageScanReport, CompoundingLadderReport } from './arbitrage.ts';
import type { BossEvResult } from './bosses.ts';
import { type CurrencyQuote, EconomyService, type MarketOpportunity, type ReferenceRates } from './economy.ts';
import type { Ee2Bundle } from './ee2.ts';
import { ee2 } from './ee2.ts';
import { FARMING_FOCUSES, LEAGUE_STAGES, recommendFarmingStrategies } from './farming.ts';
import type { FarmingFocus, FarmingBuildStats, FarmingResult, LeagueStage } from './farming.ts';
import type { Http, Realm } from './http.ts';
import { parseClipboardItem, parsedItemToPob2Text } from './itemParser.ts';
import type { TabletModClassifier } from './pricePlan.ts';
import type { StatConstraintInput } from './statMatcher.ts';
import { Trade2Client } from './trade2.ts';
import type { PriceCheckResult } from './trade2.ts';
import type { ParsedItem } from './types.ts';
import { pyRound } from './util.ts';
import { requireTextForSocketQuery } from './zh.ts';

const BUDGET_RE = /^\s*([+-]?[0-9]+(?:\.[0-9]+)?)\s*(d|div|divine|divines|ex|exalt|exalted|exalteds)?\s*$/i;

/** Parse a currency budget ('500', '500ex', '5d', '5div') into [amount, unit]; null when empty. */
export function parseUnifiedBudget(raw: string | number | null | undefined, defaultUnit: 'ex' | 'div' = 'ex'): [number, 'ex' | 'div'] | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw <= 0) throw new Error(`Budget must be a finite positive number, got ${raw}.`);
    return [raw, defaultUnit];
  }
  const cleaned = raw.trim();
  if (!cleaned) return null;
  const m = BUDGET_RE.exec(cleaned);
  if (!m) throw new Error(`Unsupported budget format '${raw}' (expected e.g. '500', '500ex', '5d', or '5div').`);
  const val = Number(m[1]);
  if (!Number.isFinite(val) || val <= 0) throw new Error(`Budget must be positive, got '${raw}'.`);
  if (!m[2]) return [val, defaultUnit];
  return [val, m[2].toLowerCase().startsWith('d') ? 'div' : 'ex'];
}

export interface EconToolsOptions {
  /** Every request goes through this function (rate limiting + User-Agent are the caller's job). */
  http: Http;
  /** Trade server: intl = www.pathofexile.com, tw = pathofexile.tw. */
  realm?: Realm;
  defaultLeague?: string;
  ttlSeconds?: number;
  now?: () => number;
  bundle?: Ee2Bundle;
  zhNames?: ZhNames;
  craftProbe?: CraftStateProbe;
  tabletClassifier?: TabletModClassifier;
}

export type CurrencyPriceResult =
  | ({ kind: 'rates' } & ReferenceRates)
  | ({ kind: 'quote' } & CurrencyQuote & { referenceRates: { exalted: 1; chaosExalted: number; divineExalted: number } });

export interface MarketScanResult {
  league: string;
  category: string | null;
  minVolumeDivine: number;
  divineExalted: number;
  chaosExalted: number;
  count: number;
  opportunities: MarketOpportunity[];
}

export interface ScanArbitrageInput {
  budget?: string | number | null;
  gold?: number | null;
  minVolumeDivine?: number;
  minRoiPct?: number;
  maxInvestmentDivine?: number | null;
  maxGoldPerCycle?: number | null;
  startingExalted?: number | null;
  goldBudget?: number | null;
  targetDivine?: number | null;
  liveBooks?: boolean;
  includeEncounterGated?: boolean;
  limit?: number;
  forceRefresh?: boolean;
  league?: string;
}

export type ScanArbitrageResult = ({ kind: 'scan' } & ArbitrageScanReport) | ({ kind: 'ladder' } & CompoundingLadderReport);

/** Public economy / trade API: one object per realm, sharing caches between calls. */
export class EconTools {
  readonly economy: EconomyService;
  readonly trade2: Trade2Client;
  readonly advisor: TradeAdvisor;
  readonly arbitrage: ArbitrageScanner;
  readonly bundle: Ee2Bundle;
  readonly zhNames: ZhNames | undefined;
  readonly realm: Realm;

  constructor(o: EconToolsOptions) {
    this.realm = o.realm ?? 'intl';
    this.bundle = o.bundle ?? ee2();
    this.zhNames = o.zhNames;
    this.economy = new EconomyService({ http: o.http, ttlSeconds: o.ttlSeconds, now: o.now, defaultLeague: o.defaultLeague });
    this.trade2 = new Trade2Client({ http: o.http, realm: this.realm, economy: this.economy, now: o.now, defaultLeague: o.defaultLeague });
    this.advisor = new TradeAdvisor({ economy: this.economy, trade2: this.trade2, bundle: this.bundle, zhNames: o.zhNames, craftProbe: o.craftProbe, tabletClassifier: o.tabletClassifier });
    this.arbitrage = new ArbitrageScanner({ economy: this.economy, trade2: this.trade2 });
  }

  /** poe2_currency_price: quote in exalted (=1), chaos and divine; query "rates" returns the reference rates. */
  async currencyPrice(query: string, o: { league?: string; category?: string | null } = {}): Promise<CurrencyPriceResult> {
    requireTextForSocketQuery(query);
    const league = o.league ?? this.economy.defaultLeague;
    const rates = await this.economy.getReferenceRates(league);
    if (['rates', 'reference', 'all'].includes(query.trim().toLowerCase())) return { kind: 'rates', ...rates };
    let quote = await this.economy.getPrice(query, league, { category: o.category ?? null });
    if (!quote) {
      const matches = await this.economy.searchPrices(query, league, { category: o.category ?? null, limit: 5 });
      if (!matches.length) throw new Error(`No market quote found for '${query}' in '${league}'.`);
      quote = matches[0];
    }
    return { kind: 'quote', ...quote, referenceRates: { exalted: 1, chaosExalted: rates.chaosExalted, divineExalted: rates.divineExalted } };
  }

  /** poe2_market_scan: liquid movers and chanceable uniques. */
  async marketScan(o: { category?: string | null; minVolumeDivine?: number; league?: string; limit?: number } = {}): Promise<MarketScanResult> {
    const league = o.league ?? this.economy.defaultLeague;
    const minVol = o.minVolumeDivine ?? 5;
    const rates = await this.economy.getReferenceRates(league);
    const opps = await this.economy.scanMarketOpportunities(league, { category: o.category ?? null, minVolumeDivine: minVol, limit: o.limit ?? 20 });
    return { league, category: o.category ?? null, minVolumeDivine: minVol, divineExalted: rates.divineExalted, chaosExalted: rates.chaosExalted, count: opps.length, opportunities: opps };
  }

  /** poe2_boss_ev: pinnacle boss / trial entry cost vs chase drops. */
  bossEv(o: { league?: string; encounter?: string | null; forceRefresh?: boolean } = {}): Promise<BossEvResult> {
    return this.economy.compareBossEv(o.league ?? null, { encounter: o.encounter ?? null, forceRefresh: o.forceRefresh });
  }

  /** poe2_farming_strategy. `budget` accepts 500 / '500ex' / '5d'. Build stats come from the caller's PoB run. */
  async farmingStrategy(o: { stage?: string; budget?: string | number | null; focus?: string; buildStats?: FarmingBuildStats | null; slotName?: string | null; league?: string; forceRefresh?: boolean } = {}): Promise<FarmingResult> {
    const stage = (o.stage ?? 'early').trim().toLowerCase();
    if (!(LEAGUE_STAGES as readonly string[]).includes(stage)) throw new Error(`Unsupported stage '${o.stage}'; expected day1|early|mid|endgame.`);
    const focus = (o.focus ?? 'balanced').trim().toLowerCase();
    if (!(FARMING_FOCUSES as readonly string[]).includes(focus)) throw new Error(`Unsupported focus '${o.focus}'; expected balanced|steady|jackpot|speed.`);
    const league = o.league ?? this.economy.defaultLeague;
    let budgetEx: number | null = null;
    const parsed = parseUnifiedBudget(o.budget ?? null);
    if (parsed) {
      const [amt, unit] = parsed;
      if (unit === 'div') {
        const rates = await this.economy.getReferenceRates(league, o.forceRefresh);
        if (rates.divineExalted <= 0) throw new Error(`Divine Orb rate is unavailable for '${league}'.`);
        budgetEx = amt * rates.divineExalted;
      } else budgetEx = amt;
    }
    return recommendFarmingStrategies(this.economy, {
      league, stage: stage as LeagueStage, budgetExalted: budgetEx, focus: focus as FarmingFocus, buildStats: o.buildStats ?? null,
      slotName: o.slotName ?? null, forceRefresh: o.forceRefresh,
    });
  }

  /** poe2_scan_arbitrage: arbitrage scan, or the compounding Gold ladder when any ladder field is given. */
  async scanArbitrage(o: ScanArbitrageInput = {}): Promise<ScanArbitrageResult> {
    const league = o.league ?? this.economy.defaultLeague;
    const minVol = o.minVolumeDivine ?? 2;
    const parsed = parseUnifiedBudget(o.budget ?? null);
    const divRate = async () => { const r = await this.economy.getReferenceRates(league); return r.divineExalted > 0 ? r.divineExalted : 450; };
    const isLadder = o.startingExalted != null || o.goldBudget != null || o.targetDivine != null;
    if (isLadder) {
      let start = o.startingExalted ?? null;
      if (start === null && parsed) start = parsed[1] === 'div' ? parsed[0] * await divRate() : parsed[0];
      if (start === null) start = 250;
      const gold = o.goldBudget ?? o.gold ?? 80_000;
      const ladder = await this.arbitrage.buildCompoundingLadder(start, gold, o.targetDivine ?? 50, {
        league, minVolumeDivine: Math.min(minVol, 0.8), includeLiveExchange: false, forceRefresh: o.forceRefresh,
      });
      return { kind: 'ladder', ...ladder };
    }
    let maxInv = o.maxInvestmentDivine ?? null;
    if (maxInv === null && parsed) maxInv = parsed[1] === 'div' ? parsed[0] : pyRound(parsed[0] / await divRate(), 4);
    const report = await this.arbitrage.scan({
      league, minVolumeDivine: minVol, minRoiPct: o.minRoiPct ?? 5, maxInvestmentDivine: maxInv, maxGoldPerCycle: o.maxGoldPerCycle ?? o.gold ?? null,
      includeLiveExchange: o.liveBooks ?? true, includeEncounterGated: o.includeEncounterGated ?? true, limit: o.limit ?? 25, forceRefresh: o.forceRefresh,
    });
    return { kind: 'scan', ...report };
  }

  /** poe2_parse_item: ParsedItem plus PoB2-ready item text. English or Chinese clipboard. */
  parseItem(itemText: string): ParsedItem & { pobItemText: string } {
    const parsed = parseClipboardItem(itemText, { bundle: this.bundle, zhNames: this.zhNames });
    return { ...parsed, pobItemText: parsedItemToPob2Text(parsed) };
  }

  /** poe2_price_check. */
  priceCheck(itemText: string, o: { securableOnly?: boolean; league?: string; rollTolerance?: number } = {}): Promise<PriceCheckResult> {
    requireTextForSocketQuery(itemText);
    return this.advisor.priceCheckItem(itemText, { league: o.league, rollTolerance: o.rollTolerance ?? 0.9, securableOnly: o.securableOnly ?? true });
  }

  /** Trade-only half of poe2_find_upgrades (the PoB-ranked half belongs to the app's PoB layer). */
  async findUpgrades(o: { equipSlot: string; maxExalted?: number | null; minSpirit?: number; securableOnly?: boolean; statFilters?: StatConstraintInput | null; limit?: number; league?: string }): Promise<PriceCheckResult & { mode: 'trade_only'; equipmentSlot: string }> {
    const res = await this.advisor.findTradeCandidates({
      league: o.league, slotOrCategory: o.equipSlot, statFiltersOrWeights: o.statFilters && (Array.isArray(o.statFilters) ? o.statFilters.length : true) ? o.statFilters : null,
      maxPriceExalted: o.maxExalted === undefined ? 50 : o.maxExalted, minSpirit: o.minSpirit && o.minSpirit > 0 ? o.minSpirit : null,
      securableOnly: o.securableOnly ?? true, limit: o.limit ?? 10,
    });
    return { ...res, mode: 'trade_only', equipmentSlot: o.equipSlot };
  }

  /** poe2_triage_dump: bucket a multi-item Ctrl+C dump into sell / craft / unveil / salvage. */
  triageDump(items: string[] | string, o: { minExalted?: number; rollTolerance?: number; securableOnly?: boolean; liveTrade?: boolean; league?: string } = {}): Promise<DumpTriageReport> {
    return this.advisor.triageClipboardDump(items, {
      league: o.league, minSellExalted: o.minExalted ?? 5, rollTolerance: o.rollTolerance ?? 0.9, securableOnly: o.securableOnly ?? true, liveTrade: o.liveTrade ?? true,
    });
  }
}
