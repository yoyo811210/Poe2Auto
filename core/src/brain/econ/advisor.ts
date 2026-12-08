// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
// High-level price-check ladder, upgrade search and dump-tab triage (trade/advisor.py).
import { json, rows } from '../db.ts';
import type { ZhNames } from '../../zhNames.ts';
import type { CurrencyQuote, EconomyService } from './economy.ts';
import type { Ee2Bundle } from './ee2.ts';
import { ee2 } from './ee2.ts';
import {
  extractStackSize, extractUnrevealedDesecratedSides, parseClipboardItem, resolveSlotOrCategory, resolveTradeCategory, splitMultiItemClipboardDump,
} from './itemParser.ts';
import { type TabletModClassifier, buildPriceCheckPlan } from './pricePlan.ts';
import { DISCRETE_EXACT_MIN_RE, buildNaturalTradeQuery } from './statMatcher.ts';
import type { StatConstraintInput, TradeSearchBody } from './statMatcher.ts';
import type { PriceCheckResult, Trade2Client } from './trade2.ts';
import type { ItemRarity, ParsedItem } from './types.ts';
import { type Text, fmtFixed, pyRound, t } from './util.ts';

export type DumpTriageBucket = 'sell_instant' | 'craft_finish_ev' | 'high_variance_id_or_unveil' | 'salvage_or_vendor';
export const DUMP_TRIAGE_BUCKETS: readonly DumpTriageBucket[] = ['sell_instant', 'craft_finish_ev', 'high_variance_id_or_unveil', 'salvage_or_vendor'];

export interface DumpTriageEntry {
  index: number;
  itemLabel: string;
  itemClass: string | null;
  rarity: ItemRarity;
  baseType: string;
  bucket: DumpTriageBucket;
  stackSize: number;
  unitExalted: number | null;
  estimatedTotalExalted: number | null;
  estimatedTotalDivine: number | null;
  securableMinExalted: number | null;
  priceSource: string;
  openPrefixes: number;
  openSuffixes: number;
  recommendedNextStep: Text;
  rationale: Text;
  tradeUrl: string | null;
  fixerWarnings: Text[];
}

export interface DumpTriageReport {
  league: string;
  totalItems: number;
  totalEstimatedExalted: number;
  totalEstimatedDivine: number | null;
  countsByBucket: Record<DumpTriageBucket, number>;
  entries: DumpTriageEntry[];
  summaryNotes: Text[];
}

/** Crafting state needed by the triage (open affix slots, strong mods, bone family). */
export interface CraftProbe {
  openPrefixes: number;
  openSuffixes: number;
  strongMods: number;
  hasDesecrated: boolean;
  boneFamily: string | null;
}

/**
 * Optional hook into the crafting ModPoolEngine (owned by another module). Return null when the
 * item cannot be resolved; the built-in heuristic (base_items affix caps + parsed affix sides) is
 * used when no hook is given.
 */
export type CraftStateProbe = (item: ParsedItem) => CraftProbe | null;

export function quoteToPriceCheck(q: CurrencyQuote, league: string): PriceCheckResult {
  const ex = pyRound(q.exalted, 4);
  const div = q.divine !== null ? pyRound(q.divine, 4) : null;
  return {
    valuedAt: new Date().toISOString(), league, queryId: `economy:${q.source}:${q.id}`, tradeUrl: null, totalMatches: 1,
    estimatedExalted: ex, estimatedDivine: div, recommendedMarketValueExalted: ex, priceBasis: `economy:${q.source}`, securableMedianGoldFee: null,
    distribution: {
      countTotal: 1, countDeduplicated: 1, countSecurable: 1, countWhisper: 0, minExalted: ex, p25Exalted: ex, medianExalted: ex, p75Exalted: ex,
      securableMinExalted: ex, securableMedianExalted: ex, securableMedianGoldFee: null,
    },
    listings: [], fixerWarnings: [], queryStrategy: null, matchedFilters: [], droppedFilters: [], relaxationSteps: 0,
    minExalted: ex, p10Exalted: ex, medianExalted: ex, iqrMeanExalted: ex, minDivine: div, p10Divine: div, medianDivine: div, iqrMeanDivine: div,
    securableListings: [], whisperListings: [],
  };
}

/**
 * Bulk-exchange items (currency, omens, essences, runes/soul cores, uncut gems) and uncorrupted
 * base uniques (unidentified, roll tolerance <= 0, or fixed-roll) are priced from poe2scout.
 */
export function shouldRouteToEconomy(item: ParsedItem, rollTolerance: number): boolean {
  if (item.rarity === 'currency') {
    return !(item.areaLevel !== null || item.itemClass === 'Trial Coins' || item.itemClass === 'Inscribed Ultimatum');
  }
  if (item.rarity === 'unique' && !item.corrupted && !item.sanctified && !item.runeSockets && item.name) {
    if (!item.identified || rollTolerance <= 0) return true;
    const variable = item.mods.some(m => m.domain !== 'rune' && m.rollRanges.some(r => r.min !== r.max));
    if (!variable && item.mods.some(m => m.rollRanges.length)) return true;
  }
  return false;
}

interface BaseRow { id: string; name: string; item_class: string; max_prefixes: number; max_suffixes: number }
interface BoneRow { name: string; target_classes_json: string }

let boneCache: BoneRow[] | undefined;
function boneFamilyFor(base: BaseRow): string | null {
  boneCache ??= rows<BoneRow>("SELECT name, target_classes_json FROM crafting_levers WHERE category = 'bone' AND is_active_drop_in_patch = 1");
  for (const lv of boneCache) {
    const classes = json<string[]>(lv.target_classes_json, []);
    const hit = !classes.length || classes.some(c => c === base.item_class
      || (c === 'Weapon' && base.item_class !== 'TrapTool' && base.id.startsWith('Metadata/Items/Weapons/')));
    if (hit) {
      const parts = lv.name.split(' ');
      if (parts.length >= 2) return parts[parts.length - 1];
    }
  }
  return null;
}

/** Heuristic stand-in for ModPoolEngine.parse_state_from_item. */
export function heuristicCraftProbe(item: ParsedItem): CraftProbe | null {
  const base = rows<BaseRow>('SELECT id, name, item_class, max_prefixes, max_suffixes FROM base_items WHERE name = ? ORDER BY is_live_poe2 DESC LIMIT 1', item.baseType)[0];
  if (!base) return null;
  const affixMods = item.mods.filter(m => ['explicit', 'fractured', 'desecrated', 'crafted'].includes(m.domain));
  const prefixes = affixMods.filter(m => m.affixSide === 'prefix').length;
  const suffixes = affixMods.filter(m => m.affixSide === 'suffix').length;
  const unknown = affixMods.length - prefixes - suffixes;
  // Without Ctrl+Alt+C headers sides are unknown: count them against the total capacity.
  let openP = Math.max(0, base.max_prefixes - prefixes);
  let openS = Math.max(0, base.max_suffixes - suffixes);
  if (unknown > 0) {
    const open = Math.max(0, openP + openS - unknown);
    openP = Math.min(openP, open);
    openS = Math.max(0, open - openP);
  }
  const strong = affixMods.filter(m => (m.displayTier !== null && m.displayTier <= 2) || m.domain === 'fractured' || DISCRETE_EXACT_MIN_RE.test(m.rawText)).length;
  return {
    openPrefixes: openP, openSuffixes: openS, strongMods: strong,
    hasDesecrated: affixMods.some(m => m.domain === 'desecrated'), boneFamily: boneFamilyFor(base),
  };
}

export interface TradeAdvisorOptions {
  economy: EconomyService;
  trade2: Trade2Client;
  bundle?: Ee2Bundle;
  zhNames?: ZhNames;
  craftProbe?: CraftStateProbe;
  tabletClassifier?: TabletModClassifier;
}

export interface PriceCheckItemOptions { league?: string; rollTolerance?: number; securableOnly?: boolean }

export type CandidateFilters = TradeSearchBody | StatConstraintInput | { weightedStats: Record<string, number> | Array<[string, number]>; trade2WeightedFilter?: TradeSearchBody | null; equipmentSlot?: string | null };

export interface FindCandidatesOptions {
  league?: string;
  slotOrCategory?: string | null;
  statFiltersOrWeights?: CandidateFilters | null;
  maxPriceExalted?: number | null;
  minSpirit?: number | null;
  securableOnly?: boolean;
  limit?: number;
}

export interface TriageOptions {
  league?: string;
  minSellExalted?: number;
  rollTolerance?: number;
  securableOnly?: boolean;
  liveTrade?: boolean;
}

const titleCase = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

export class TradeAdvisor {
  readonly economy: EconomyService;
  readonly trade2: Trade2Client;
  readonly bundle: Ee2Bundle;
  readonly zhNames: ZhNames | undefined;
  readonly craftProbe: CraftStateProbe;
  readonly tabletClassifier: TabletModClassifier | undefined;

  constructor(o: TradeAdvisorOptions) {
    this.economy = o.economy;
    this.trade2 = o.trade2;
    this.bundle = o.bundle ?? ee2();
    this.zhNames = o.zhNames;
    this.craftProbe = o.craftProbe ?? heuristicCraftProbe;
    this.tabletClassifier = o.tabletClassifier;
  }

  parse(raw: string): ParsedItem {
    return parseClipboardItem(raw, { bundle: this.bundle, zhNames: this.zhNames });
  }

  private async divineRate(league: string): Promise<number | null> {
    try {
      const r = await this.economy.getReferenceRates(league);
      return r.divineExalted > 0 ? r.divineExalted : null;
    } catch { return null; }
  }

  private executeTrade2(payload: unknown, league: string, securableOnly: boolean, limit: number): Promise<PriceCheckResult> {
    return this.trade2.priceCheck(payload as Record<string, unknown>, {
      league, statusOption: securableOnly ? 'securable' : 'available', securableOnly, maxFetch: Math.max(limit, 15), limit,
    });
  }

  /**
   * Price-check a Ctrl+C / Ctrl+Alt+C item (English or Chinese). Bulk items and base uniques go to
   * poe2scout; everything else walks the trade2 relaxation ladder until >= 3 usable comparables.
   */
  async priceCheckItem(rawText: string, o: PriceCheckItemOptions = {}): Promise<PriceCheckResult> {
    const league = o.league ?? this.economy.defaultLeague;
    const rollTolerance = o.rollTolerance ?? 0.9;
    const securableOnly = o.securableOnly ?? true;
    const item = this.parse(rawText);
    if (shouldRouteToEconomy(item, rollTolerance)) {
      const lookup = item.name || item.baseType;
      const q = await this.economy.getPrice(lookup, league);
      if (q) {
        const res = quoteToPriceCheck(q, league);
        res.queryStrategy = 'economy';
        res.matchedFilters = [lookup];
        return res;
      }
    }
    const plan = buildPriceCheckPlan(item, { status: securableOnly ? 'securable' : 'available', rollTolerance, bundle: this.bundle, tabletClassifier: this.tabletClassifier });
    let best: PriceCheckResult | null = null;
    let bestIdx = 0;
    let bestRank: [number, number, number] = [-1, -1, 0];
    const minComparables = 3;
    const gt = (a: [number, number, number], b: [number, number, number]) => a[0] !== b[0] ? a[0] > b[0] : a[1] !== b[1] ? a[1] > b[1] : a[2] > b[2];
    for (let idx = 0; idx < plan.steps.length; idx++) {
      const res = await this.executeTrade2(plan.steps[idx].payload, league, securableOnly, 15);
      const d = res.distribution;
      const usable = securableOnly ? d.countSecurable : Math.max(d.countDeduplicated, d.countSecurable);
      const rank: [number, number, number] = [usable, res.totalMatches, -idx];
      if (best === null || gt(rank, bestRank)) { best = res; bestIdx = idx; bestRank = rank; }
      if (usable >= minComparables || (usable >= 1 && res.totalMatches >= minComparables) || (!securableOnly && d.countTotal >= minComparables)) break;
    }
    if (!best) throw new Error('price check plan produced no steps');
    const win = plan.steps[bestIdx];
    best.queryStrategy = win.strategy;
    best.matchedFilters = [...win.matchedFilters];
    best.droppedFilters = [...win.droppedFilters];
    best.relaxationSteps = bestIdx;
    for (const w of plan.extraWarnings) if (!best.fixerWarnings.some(x => x.en === w.en)) best.fixerWarnings.push(w);
    return best;
  }

  /** Search trade2 for upgrades from natural-language constraints or stat weights. */
  async findTradeCandidates(o: FindCandidatesOptions = {}): Promise<PriceCheckResult> {
    const league = o.league ?? this.economy.defaultLeague;
    const securableOnly = o.securableOnly ?? true;
    const status = securableOnly ? 'securable' : 'available';
    const f = o.statFiltersOrWeights ?? null;
    let payload: unknown;
    const rec = f && typeof f === 'object' && !Array.isArray(f) ? f as Record<string, unknown> : null;
    if (rec && rec.query && typeof rec.query === 'object') payload = { ...rec };
    else if (rec && 'weightedStats' in rec) {
      const w = rec as { weightedStats: Record<string, number> | Array<[string, number]>; trade2WeightedFilter?: TradeSearchBody | null; equipmentSlot?: string | null };
      const cat = resolveSlotOrCategory(o.slotOrCategory || w.equipmentSlot || null);
      if (w.trade2WeightedFilter && 'query' in w.trade2WeightedFilter) payload = { ...w.trade2WeightedFilter };
      else payload = buildNaturalTradeQuery({ category: cat, weightedStats: w.weightedStats, minSpiritProp: o.minSpirit ?? null, maxPriceExalted: o.maxPriceExalted ?? null, status, bundle: this.bundle });
    } else {
      payload = buildNaturalTradeQuery({ category: o.slotOrCategory ?? null, statConstraints: f as StatConstraintInput | null, minSpiritProp: o.minSpirit ?? null, maxPriceExalted: o.maxPriceExalted ?? null, status, bundle: this.bundle });
    }
    return this.executeTrade2(payload, league, securableOnly, o.limit ?? 10);
  }

  formatTriageLabel(item: ParsedItem, stack: number): string {
    if (!item.identified) {
      const tier = item.unidentifiedTier ? ` (Tier ${item.unidentifiedTier})` : '';
      const ilvl = item.itemLevel ? ` [ilvl ${item.itemLevel}]` : '';
      return `Unidentified${tier} ${titleCase(item.rarity)} ${item.baseType}${ilvl}`;
    }
    if (item.rarity === 'gem') {
      const parts: string[] = [];
      if (item.gemLevel) parts.push(`Lv${item.gemLevel}`);
      if (item.gemSockets) parts.push(`${item.gemSockets}S`);
      if (item.quality) parts.push(`${item.quality}%Q`);
      if (item.corrupted) parts.push('Corrupted');
      return `${item.name || item.baseType}${parts.length ? ` (${parts.join(', ')})` : ''}`;
    }
    if (stack > 1) return `${stack}x ${item.name || item.baseType}`;
    if (item.name && item.name !== item.baseType) return `${item.name} (${item.baseType})`;
    return item.baseType;
  }

  /** Batch price-check and bucket a dump tab of mixed Ctrl+C items. */
  async triageClipboardDump(items: string[] | string, o: TriageOptions = {}): Promise<DumpTriageReport> {
    const league = o.league ?? this.economy.defaultLeague;
    const minSell = o.minSellExalted ?? 5;
    const rollTolerance = o.rollTolerance ?? 0.9;
    const securableOnly = o.securableOnly ?? true;
    const live = o.liveTrade ?? true;
    const raws = splitMultiItemClipboardDump(items);
    const divRate = live ? await this.divineRate(league) : null;
    const entries: DumpTriageEntry[] = [];
    const counts: Record<DumpTriageBucket, number> = { sell_instant: 0, craft_finish_ev: 0, high_variance_id_or_unveil: 0, salvage_or_vendor: 0 };
    let totalEx = 0;
    for (let idx = 0; idx < raws.length; idx++) {
      const raw = raws[idx];
      const item = this.parse(raw);
      const [stack] = extractStackSize(raw);
      const label = this.formatTriageLabel(item, stack);
      const tradeCat = resolveTradeCategory(item, this.bundle);
      let openP = 0, openS = 0, strong = 0;
      let hasDesecrated = item.mods.some(m => m.domain === 'desecrated');
      let bone: string | null = null;
      const craftable = item.identified && ['normal', 'magic', 'rare'].includes(item.rarity) && tradeCat !== null
        && !['map', 'gem', 'currency', 'flask', 'card', 'sanctum'].some(p => tradeCat.startsWith(p));
      if (craftable) {
        try {
          const st = this.craftProbe(item);
          if (st) { openP = st.openPrefixes; openS = st.openSuffixes; strong = st.strongMods; hasDesecrated = st.hasDesecrated; bone = st.boneFamily; }
        } catch { /* unresolvable base: keep defaults */ }
      }
      let unit: number | null = null;
      let secMin: number | null = null;
      let source = live ? 'unpriced_scarce' : 'heuristic_offline';
      let tradeUrl: string | null = null;
      let warnings: Text[] = [];
      if (live && shouldRouteToEconomy(item, rollTolerance)) {
        let q: CurrencyQuote | null = null;
        try { q = await this.economy.getPrice(item.name || item.baseType, league); } catch { q = null; }
        if (q) { unit = pyRound(q.exalted, 4); secMin = unit; source = `economy:${q.source}`; }
      }
      if (unit === null && live) {
        const pc = await this.priceCheckItem(raw, { league, rollTolerance, securableOnly });
        tradeUrl = pc.tradeUrl;
        warnings = [...pc.fixerWarnings];
        unit = pc.recommendedMarketValueExalted || pc.distribution.securableMedianExalted || pc.estimatedExalted || null;
        if (unit === 0) unit = null;
        secMin = pc.distribution.securableMinExalted;
        if (unit !== null) source = (pc.queryId ?? '').startsWith('economy:') ? 'economy' : 'trade2';
      }
      const estEx = unit !== null ? pyRound(unit * stack, 4) : null;
      const estDiv = estEx !== null && divRate && divRate > 0 ? pyRound(estEx / divRate, 4) : null;
      if (estEx !== null) totalEx += estEx;
      const tagEn = estEx !== null ? `~${fmtFixed(estEx, 1)} Ex` : 'unpriced';
      const tagZh = estEx !== null ? `約 ${fmtFixed(estEx, 1)} 崇高石` : '未定價';
      const structuralSell = estEx === null && (
        (item.waystoneTier ?? 0) >= 16 || ((item.gemLevel ?? 0) >= 20 && (item.gemSockets ?? 0) >= 5) || (item.fractured && strong >= 1) || strong >= 3);
      let bucket: DumpTriageBucket;
      let next: Text;
      let why: Text;
      if (item.veiledDesecrated) {
        bucket = 'high_variance_id_or_unveil';
        const [dp, ds] = extractUnrevealedDesecratedSides(raw);
        const side = dp && !ds ? 'Prefix' : ds && !dp ? 'Suffix' : 'Affix';
        const sideZh = side === 'Prefix' ? '前綴' : side === 'Suffix' ? '後綴' : '詞綴';
        next = t(
          `在靈魂之井揭露褻瀆${sideZh}（三選一；若現有詞綴是 T1/T2，揭露前先啟用深淵回響之兆），然後重新估價。`,
          `Unveil Desecrated ${side} at the Well of Souls (3-choice selection; activate Omen of Abyssal Echoes before unveiling if existing mods are T1/T2), then re-price.`,
        );
        why = t(
          `未揭露的褻瀆${sideZh}在現有 ${item.mods.length} 條詞綴之上藏有一次深淵三選一（${tagZh}）。`,
          `Unrevealed Desecrated ${side} hides a 3-choice Abyssal unveil on top of ${item.mods.length} existing modifiers (${tagEn}).`,
        );
      } else if (!item.identified && ((item.unidentifiedTier ?? 0) >= 3 || ((item.rarity === 'rare' || item.rarity === 'unique') && (item.itemLevel ?? 0) >= 81))) {
        bucket = 'high_variance_id_or_unveil';
        const infoEn = item.unidentifiedTier ? `Tier ${item.unidentifiedTier} culls low-rank affix tiers on ID` : 'High-ilvl unidentified base';
        const infoZh = item.unidentifiedTier ? `第 ${item.unidentifiedTier} 階在鑑定時會剔除低階詞綴` : '高物品等級的未鑑定底材';
        next = t(
          `在交易市集以未鑑定狀態掛賣（${tagZh}）換取穩定收益，或用知識卷軸鑑定，賭 ${item.baseType} 出 T1 詞綴。`,
          `List un-ID'd on trade2 (${tagEn}) for guaranteed bulk return, or Scroll of Wisdom ID to gamble T1 rolls on ${item.baseType}.`,
        );
        why = t(`${infoZh}（物品等級 ${item.itemLevel ?? '?'}）；鑑定與直接出售之間變異很大。`, `${infoEn} (ilvl ${item.itemLevel ?? '?'}); high variance between ID vs bulk sale.`);
      } else if (craftable && item.rarity === 'rare' && !item.corrupted && !item.mirrored && !item.sanctified && openP + openS >= 1
        && (item.fractured || strong >= 3 || (strong >= 2 && estEx !== null && estEx >= Math.max(25, minSell * 3)))) {
        bucket = 'craft_finish_ev';
        const openEn = `${openP}P/${openS}S open`;
        const openZh = `空 ${openP} 前綴／${openS} 後綴`;
        if (!hasDesecrated && bone) {
          const omenEn = openP > 0 && openS === 0 ? 'Omen of Sinistral Necromancy' : openS > 0 && openP === 0 ? 'Omen of Dextral Necromancy' : 'directional Necromancy / Boss Omen';
          const omenZh = openP > 0 && openS === 0 ? '左旋死靈之兆' : openS > 0 && openP === 0 ? '右旋死靈之兆' : '方向性死靈／首領預兆';
          next = t(
            `出售前先補完（${openZh}）：用保存／古代${bone}褻瀆（＋${omenZh}）取得靈魂之井三選一，或用高階崇高石直接加詞綴。`,
            `Finish (${openEn}) before selling: Desecrate with Preserved/Ancient ${bone} (+ ${omenEn}) for a 3-choice Well of Souls unveil, or slam with Greater Exalted Orb.`,
          );
        } else {
          next = t(
            `出售前先補完（${openZh}）：用高階／完美崇高石補空位（若要鎖定一側，搭配左旋／右旋崇高之兆）。`,
            `Finish (${openEn}) before selling: slam open slot with Greater/Perfect Exalted Orb (+ Sinistral/Dextral Exaltation Omen if isolating side).`,
          );
        }
        why = t(
          `未汙染的稀有 ${item.baseType}，有 ${strong} 條強勢／破裂詞綴且${openZh}（現況 ${tagZh}；補完空位可拿到成品溢價）。`,
          `Uncorrupted Rare ${item.baseType} with ${strong} strong/fractured affix(es) and ${openEn} (${tagEn} as-is; finishing open slot captures full finished-item premium).`,
        );
      } else if (tradeCat === 'map.waystone' && (estEx === null || estEx < Math.max(minSell, 8)) && (item.waystoneTier ?? 0) <= 15) {
        bucket = 'salvage_or_vendor';
        const revEn = item.waystoneRevives === 0 ? ' (0 revives — 1 death bricks map!)' : '';
        const revZh = item.waystoneRevives === 0 ? '（0 次復活——死一次換界石就沒了！）' : '';
        next = t(
          `在藏身處重鑄台以三換一重鑄成 T16 換界石（或在角色夠安全時直接跑${revZh}）；不要個別掛賣。`,
          `Reforge 3-to-1 at the hideout Reforging Bench into a Tier 16 Waystone (or run if build-safe${revEn}); skip individual trade listing.`,
        );
        why = t(
          `T${item.waystoneTier ?? '?'} 換界石（${tagZh}）不值得個別管理倉庫與買家金幣費，除非是 T16 或高譫妄。`,
          `T${item.waystoneTier ?? '?'} Waystone (${tagEn}) is not worth individual stash-tab management / buyer Gold fee unless T16 or high-Delirious.`,
        );
      } else if ((estEx !== null && estEx >= minSell) || structuralSell) {
        bucket = 'sell_instant';
        if (item.rarity === 'currency' && unit !== null && estEx !== null) {
          const cheapCat = item.baseType.includes('Catalyst') && unit < 12;
          next = t(
            `在艾爾瓦的通貨交易所賣出 ${stack} 個 ${item.baseType}（每個約 ${fmtFixed(unit, 1)} 崇高石＝共 ${fmtFixed(estEx, 1)} 崇高石）${cheapCat ? '（若是便宜的血肉／甲殼／神經觸媒，也可在重鑄台三換一）' : ''}。`,
            `Sell ${stack}x ${item.baseType} on Alva's Currency Exchange (~${fmtFixed(unit, 1)} Ex/ea = ${fmtFixed(estEx, 1)} Ex total)${cheapCat ? ' (or 3-to-1 at Reforging Bench if cheap Flesh/Carapace/Neural Catalyst)' : ''}.`,
          );
          why = t(
            `流通的可堆疊通貨，價值 ${fmtFixed(estEx, 1)} 崇高石（${stack} 個 × ${fmtFixed(unit, 1)} 崇高石）。`,
            `Liquid Alva exchange stackable worth ${fmtFixed(estEx, 1)} Ex (${stack}x @ ${fmtFixed(unit, 1)} Ex).`,
          );
        } else if (estEx !== null) {
          const ref = secMin !== null && secMin >= minSell ? secMin : estEx;
          const divEn = divRate && divRate > 0 ? ` (${fmtFixed(ref / divRate, 2)} Div)` : '';
          const divZh = divRate && divRate > 0 ? `（${fmtFixed(ref / divRate, 2)} 神聖石）` : '';
          next = t(`在交易市集以約 ${fmtFixed(ref, 1)} 崇高石${divZh}掛賣。`, `List on trade2 at ~${fmtFixed(ref, 1)} Ex${divEn}.`);
          why = t(
            `可直接出售（約 ${fmtFixed(estEx, 1)} 崇高石 ≥ 門檻 ${fmtFixed(minSell, 1)} 崇高石）。`,
            `Ready-to-sell item (~${fmtFixed(estEx, 1)} Ex >= ${fmtFixed(minSell, 1)} Ex threshold).`,
          );
        } else {
          next = t('掛賣前先在交易市集即時估價。', 'Price-check live on trade2 before listing.');
          why = t('高階底材／詞綴組合；請開啟即時交易查詢取得一口價參考。', 'High-tier base/affix profile; run with live trade for buyout comps.');
        }
      } else {
        bucket = 'salvage_or_vendor';
        if (item.rarity === 'unique') next = t('在商人處分解換取機會碎片（必要時先拆出插槽／品質）。', 'Disenchant at vendor for Chance Shards (salvage sockets/quality first if needed).');
        else if (item.runeSockets > 0 || item.quality > 0) next = t('在拆解台拆解，換取工匠碎片／品質通貨。', "Salvage at the Salvage Bench for Artificer's Shards / quality currency.");
        else next = t('賣給商人換金幣／富豪碎片；低於掛賣門檻。', 'Vendor for Gold / Regal Shards; below listing threshold.');
        why = t(`估計價值（${tagZh}）低於 ${fmtFixed(minSell, 1)} 崇高石的掛賣門檻。`, `Estimated value (${tagEn}) is below ${fmtFixed(minSell, 1)} Ex listing threshold.`);
      }
      counts[bucket] += 1;
      entries.push({
        index: idx, itemLabel: label, itemClass: item.itemClass, rarity: item.rarity, baseType: item.baseType, bucket, stackSize: stack,
        unitExalted: unit !== null ? pyRound(unit, 4) : null, estimatedTotalExalted: estEx, estimatedTotalDivine: estDiv, securableMinExalted: secMin,
        priceSource: source, openPrefixes: openP, openSuffixes: openS, recommendedNextStep: next, rationale: why, tradeUrl, fixerWarnings: warnings,
      });
    }
    const totalDiv = divRate && divRate > 0 ? pyRound(totalEx / divRate, 4) : null;
    const notes: Text[] = [
      t(
        `已分類 ${entries.length} 件物品，總值約 ${fmtFixed(totalEx, 1)} 崇高石${totalDiv !== null ? `（${fmtFixed(totalDiv, 2)} 神聖石）` : ''}：立即出售 ${counts.sell_instant}、補完再賣 ${counts.craft_finish_ev}、鑑定／揭露 ${counts.high_variance_id_or_unveil}、拆解或賣商人 ${counts.salvage_or_vendor}。`,
        `Triaged ${entries.length} items worth ~${fmtFixed(totalEx, 1)} Ex${totalDiv !== null ? ` (${fmtFixed(totalDiv, 2)} Div)` : ''}: ${counts.sell_instant} sell_instant, ${counts.craft_finish_ev} craft_finish_ev, ${counts.high_variance_id_or_unveil} high_variance_id_or_unveil, ${counts.salvage_or_vendor} salvage_or_vendor.`,
      ),
      t(
        '可堆疊物（魂核、觸媒、符文、預兆）放在艾爾瓦的通貨交易所，裝備／寶石／石板直接在交易市集掛賣。',
        "List stackables (Soul Cores, Catalysts, Runes, Omens) on Alva's Currency Exchange and gear/gems/tablets directly on trade2.",
      ),
    ];
    return {
      league, totalItems: entries.length, totalEstimatedExalted: pyRound(totalEx, 2), totalEstimatedDivine: totalDiv,
      countsByBucket: counts, entries, summaryNotes: notes,
    };
  }
}
