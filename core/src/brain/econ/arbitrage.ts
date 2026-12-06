// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
// Currency Exchange order books, triangles, Alva maker spreads, deterministic conversions, set
// assembly and the compounding ladder (trade/arbitrage.py, arbitrage_orderbook.py, arbitrage_recipes.py).
//
// Not ported: scan_cross_denomination_spreads. It compares poe2scout against poe.ninja prices, and
// this port uses no poe.ninja data (so it could never produce a result).
import { dataFile, json, rows } from '../db.ts';
import type { EconomyService, LeagueSnapshot, MarketEntry } from './economy.ts';
import { normalizeMarketSlug } from './economy.ts';
import type { ExchangeOffer, Trade2Client, TradeExchangeResponse } from './trade2.ts';
import { type Text, fmtFixed, fmtG, fmtSigned, fmtThousands, pyRound, t } from './util.ts';

export const DEFAULT_EXCHANGE_TRIANGLE_PAIRS: ReadonlyArray<readonly [string, string]> = [['divine', 'exalted'], ['divine', 'chaos'], ['chaos', 'exalted']];

export const SPLINTER_OR_SHARD_SLUGS: ReadonlySet<string> = new Set([
  'simulacrum-splinter', 'breach-splinter', 'petition-splinter', 'runic-splinter', 'artificers-shard', 'regal-shard',
  'chance-shard', 'transmutation-shard', 'raven-touched-shard', 'verisium',
]);

export const TIERED_RUNE_BASES: readonly string[] = [
  'desert', 'glacial', 'storm', 'iron', 'body', 'mind', 'rebirth', 'inspiration', 'stone', 'vision', 'robust', 'adept', 'resolve', 'ward', 'charging',
];

/** Verified 15,000-sample Reforging Bench catalyst weights (non-uniform). */
export const EMPIRICAL_CATALYST_REFORGE_WEIGHTS: Readonly<Record<string, number>> = {
  neural: 13.58, carapace: 13.26, flesh: 13.16, adaptive: 11.08, necrotic: 8.5, tuls: 8.4, eshs: 8.32, xophs: 8.04,
  'uul-netols': 6.9, sibilant: 5.7, reaver: 4.78, chayulas: 4.08, skittering: 2.7,
};

export type ArbitrageMechanism = 'order_book_spread' | 'triangular_cycle' | 'cross_denomination' | 'deterministic_conversion' | 'fragment_set_assembly';

export interface ArbitrageTrapWarning {
  kind: string;
  itemOrPair: string;
  naiveApparentSpreadPct: number | null;
  trueExecutableSpreadPct: number | null;
  explanation: Text;
}

export interface OrderBookQuote {
  pair: string;
  baseCurrency: string;
  quoteCurrency: string;
  bestBidQuotePerBase: number | null;
  bestAskQuotePerBase: number | null;
  bidStock: number;
  askStock: number;
  bidAccount: string | null;
  askAccount: string | null;
  crossedTakerProfitPct: number | null;
  makerSpreadPct: number | null;
  alvaVwapQuotePerBase: number | null;
  flags: string[];
}

export interface ArbitrageOpportunity {
  id: string;
  title: Text;
  mechanism: ArbitrageMechanism;
  executableInHideout: boolean;
  isDeterministic: boolean;
  inputs: string[];
  outputs: string[];
  inputCostExalted: number;
  outputValueExalted: number;
  grossProfitExalted: number;
  grossProfitDivine: number;
  roiPct: number;
  unitsTradedPerCycle: number;
  goldPerCycleEst: number;
  profitExPer10kGold: number;
  minLegVolumeDivine: number;
  minLegUnitsTraded: number;
  primaryDenomination: string;
  steps: Text[];
  riskNotes: Text[];
}

export interface ArbitrageScanReport {
  league: string;
  divineExalted: number;
  chaosExalted: number;
  chaosPerDivine: number;
  scoutDivineExalted: number | null;
  maxInvestmentDivine: number | null;
  maxGoldPerCycle: number | null;
  opportunities: ArbitrageOpportunity[];
  orderBooks: OrderBookQuote[];
  trapWarnings: ArbitrageTrapWarning[];
  executionRules: Text[];
}

export interface CompoundingRung {
  rungIndex: number;
  opportunityId: string;
  title: Text;
  mechanism: ArbitrageMechanism;
  isDeterministic: boolean;
  unitCostExalted: number;
  unitProfitExalted: number;
  unitGoldEst: number;
  cyclesExecuted: number;
  startingBankrollExalted: number;
  startingBankrollDivine: number;
  endingBankrollExalted: number;
  endingBankrollDivine: number;
  goldSpentOnRung: number;
  remainingGoldAfterRung: number;
  profitExPer10kGold: number;
  primaryDenomination: string;
  steps: Text[];
  rationale: Text;
}

export interface CompoundingLadderReport {
  league: string;
  divineExalted: number;
  chaosExalted: number;
  startingExalted: number;
  startingDivine: number;
  goldBudget: number;
  targetDivine: number;
  targetExalted: number;
  finalBankrollExalted: number;
  finalBankrollDivine: number;
  totalProfitExalted: number;
  totalProfitDivine: number;
  totalGoldSpent: number;
  remainingGold: number;
  targetReached: boolean;
  estimatedExtraGoldNeeded: number;
  rungs: CompoundingRung[];
  skippedHighCapitalOrGoldPlays: Text[];
  strategyNotes: Text[];
}

// ---------------------------------------------------------------------------------------------
// Gold fees and small helpers

export const positiveRate = (v: number | null | undefined): v is number => v !== null && v !== undefined && Number.isFinite(v) && v > 0;

function spreadPct(value: number, reference: number): number | null {
  const ratio = value / reference;
  const pct = (ratio - 1) * 100;
  return positiveRate(ratio) && Number.isFinite(pct) ? pyRound(pct, 2) : null;
}

function divineExaltedOf(snap: LeagueSnapshot): number {
  const r = snap.rates.divineExalted;
  if (!positiveRate(r)) throw new Error('divine_exalted must be finite and positive');
  return r;
}

const meetsVolumeFloor = (floor: number, ...vols: Array<number | null | undefined>): boolean =>
  vols.every(v => v !== null && v !== undefined && Number.isFinite(v) && v >= floor);

const titleCase = (s: string): string => s.replace(/[A-Za-z]+/g, w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase());

let feeCache: Map<string, number> | undefined;
/** Exact per-unit Alva Gold fees keyed by normalized slug (data/brain/alva_gold_fees.json). */
export function loadAlvaGoldFees(): Map<string, number> {
  if (feeCache) return feeCache;
  const out = new Map<string, number>();
  try {
    const raw = dataFile<{ fees_by_slug?: Record<string, unknown> }>('alva_gold_fees.json');
    for (const [k, v] of Object.entries(raw.fees_by_slug ?? {})) {
      const n = Math.trunc(Number(v));
      if (n > 0) out.set(normalizeMarketSlug(k), n);
    }
  } catch { /* missing file: fallback brackets only */ }
  feeCache = out;
  return out;
}

/**
 * Alva's Currency Exchange Gold fee per RECEIVED unit (PoE2 0.5.5): exact game fees from
 * alva_gold_fees.json, falling back to calibrated brackets for unlisted slugs.
 */
export function estimateAlvaGoldPerUnit(slug: string, unitExalted = 1): number {
  const norm = normalizeMarketSlug(slug);
  const exact = loadAlvaGoldFees().get(norm);
  if (exact !== undefined) return exact;
  if (SPLINTER_OR_SHARD_SLUGS.has(norm) || norm.endsWith('-splinter') || norm.endsWith('-shard')) return 3;
  if (unitExalted >= 25_000) return 2500;
  if (unitExalted >= 1_000) return 1000;
  if (unitExalted >= 150) return 500;
  if (unitExalted >= 15) return 250;
  return 120;
}

/** Gold fee for a swap leg, based strictly on the RECEIVED item and quantity. */
export function estimateLegGold(receivedSlug: string, receivedQuantity: number, receivedUnitExalted = 1): number {
  if (receivedQuantity <= 0) return 0;
  return Math.max(1, Math.ceil(receivedQuantity * estimateAlvaGoldPerUnit(receivedSlug, receivedUnitExalted)));
}

export function computeProfitPer10kGold(profitExalted: number, goldCost: number): number {
  if (goldCost <= 0) return 0;
  return pyRound((profitExalted / goldCost) * 10_000, 2);
}

export function unitExalted(currency: string, snap: LeagueSnapshot): number | null {
  const norm = currency.trim().toLowerCase();
  if (['exalted', 'ex', 'exalt', 'exalted-orb'].includes(norm)) return 1;
  if (['divine', 'div', 'divine-orb'].includes(norm)) return snap.rates.divineExalted;
  if (['chaos', 'c', 'chaos-orb'].includes(norm)) return snap.rates.chaosExalted;
  const cid = snap.aliasToId.get(normalizeMarketSlug(norm)) || norm;
  const e = snap.entriesById.get(cid);
  if (e && e.quote) return e.quote.exalted;
  return snap.rates.ratesInExalted[norm] ?? null;
}

export function resolveEntrySlug(itemName: string, snap: LeagueSnapshot): string | null {
  const norm = normalizeMarketSlug(itemName);
  if (snap.entriesById.has(norm)) return norm;
  return snap.aliasToId.get(norm) ?? null;
}

export function loadEmotionLadderSlugs(metadataPrefix: string): string[] {
  const numbered: Array<[number, string]> = [];
  for (const r of rows<{ id: string; name: string }>('SELECT id, name FROM base_items WHERE id LIKE ? AND is_live_poe2 = 1', `${metadataPrefix}%`)) {
    const suffix = r.id.slice(metadataPrefix.length);
    if (/^\d+$/.test(suffix)) numbered.push([Number(suffix), normalizeMarketSlug(r.name)]);
  }
  numbered.sort((a, b) => a[0] - b[0]);
  return numbered.map(([, s]) => s);
}

export function deduplicateTraps(traps: readonly ArbitrageTrapWarning[]): ArbitrageTrapWarning[] {
  const seen = new Set<string>();
  const out: ArbitrageTrapWarning[] = [];
  for (const w of traps) {
    const k = `${w.kind}\u0000${w.itemOrPair}`;
    if (!seen.has(k)) { seen.add(k); out.push(w); }
  }
  return out;
}

/** Alva Gold fee for selling an output (charged on the RECEIVED currency). */
function sellProceedsGold(outEx: number, divEx: number, chaosEx: number, preferred: string | null | undefined): number {
  if (outEx <= 0) return 0;
  const pref = (preferred ?? '').trim().toLowerCase();
  if (pref === 'divine' || (pref !== 'chaos' && pref !== 'exalted' && positiveRate(divEx) && outEx >= divEx)) return estimateLegGold('divine', outEx / divEx, divEx);
  if (pref === 'chaos' || (pref !== 'exalted' && positiveRate(chaosEx) && outEx >= chaosEx * 2)) return estimateLegGold('chaos', outEx / chaosEx, chaosEx);
  return estimateLegGold('exalted', outEx, 1);
}

function opp(p: Omit<ArbitrageOpportunity, 'minLegUnitsTraded'> & { minLegUnitsTraded?: number }): ArbitrageOpportunity {
  return { minLegUnitsTraded: 0, ...p };
}

const trap = (kind: string, itemOrPair: string, naive: number | null, trueSpread: number | null, explanation: Text): ArbitrageTrapWarning =>
  ({ kind, itemOrPair, naiveApparentSpreadPct: naive, trueExecutableSpreadPct: trueSpread, explanation });

// ---------------------------------------------------------------------------------------------
// Live order books (official trade2 exchange) and triangles

/** One trade2 exchange lookup (have -> want), online offers only. */
export type ExchangeLookup = (have: string, want: string) => Promise<TradeExchangeResponse>;

/** Online, stocked offers minus obvious misclick tags (e.g. 15 divine -> 1 exalted). */
export function selectCleanOffer(offers: readonly ExchangeOffer[], side: 'sell_base' | 'buy_base', alvaQuotePerBase: number | null, minStock: number): [ExchangeOffer | null, string[]] {
  const flags: string[] = [];
  const seen = new Set<string>();
  const valid: ExchangeOffer[] = [];
  for (const off of offers) {
    if (!off.online || off.stock < minStock || !positiveRate(off.haveAmount) || !positiveRate(off.wantAmount)) continue;
    const acct = off.accountName.trim().toLowerCase();
    if (seen.has(acct)) continue;
    const directed = off.wantAmount / off.haveAmount;
    const qpb = side === 'sell_base' ? directed : off.haveAmount / off.wantAmount;
    if (!positiveRate(directed) || !positiveRate(qpb)) continue;
    if (alvaQuotePerBase && !(0.08 * alvaQuotePerBase <= qpb && qpb <= 8 * alvaQuotePerBase)) { flags.push('misclick_outlier_filtered'); continue; }
    seen.add(acct);
    valid.push(off);
  }
  if (!valid.length) return [null, flags];
  if (side === 'sell_base') valid.sort((a, b) => b.wantAmount / b.haveAmount - a.wantAmount / a.haveAmount);
  else valid.sort((a, b) => a.haveAmount / a.wantAmount - b.haveAmount / b.wantAmount);
  return [valid[0], flags];
}

export async function scanLiveOrderBooksAndTriangles(
  exchange: ExchangeLookup,
  snap: LeagueSnapshot,
  o: { pairs?: ReadonlyArray<readonly [string, string]>; minStock?: number; minVolumeDivine?: number } = {},
): Promise<[OrderBookQuote[], ArbitrageOpportunity[], ArbitrageTrapWarning[]]> {
  const pairs = o.pairs ?? DEFAULT_EXCHANGE_TRIANGLE_PAIRS;
  const minStock = o.minStock ?? 2;
  const minVol = o.minVolumeDivine ?? 0;
  const divEx = divineExaltedOf(snap);
  const quotes: OrderBookQuote[] = [];
  const opps: ArbitrageOpportunity[] = [];
  const traps: ArbitrageTrapWarning[] = [];
  const directed = new Map<string, [number, number, string]>();
  const dkey = (a: string, b: string) => `${a}\u0000${b}`;
  const unitEx = new Map<string, number>();
  for (const c of new Set(pairs.flat())) {
    const u = unitExalted(c, snap);
    if (positiveRate(u)) unitEx.set(c, u);
  }
  for (const [baseC, quoteC] of pairs) {
    const baseU = unitEx.get(baseC);
    const quoteU = unitEx.get(quoteC);
    let alvaRef: number | null = baseU && quoteU ? baseU / quoteU : null;
    if (!positiveRate(alvaRef)) alvaRef = null;
    const sellResp = await exchange(baseC, quoteC);
    const buyResp = await exchange(quoteC, baseC);
    const flags = [baseC, quoteC].filter(c => !unitEx.has(c)).map(c => `unpriced_currency:${c}`);
    const [bidOffer, bidFlags] = selectCleanOffer(sellResp.offers, 'sell_base', alvaRef, minStock);
    const [askOffer, askFlags] = selectCleanOffer(buyResp.offers, 'buy_base', alvaRef, minStock);
    for (const f of [...bidFlags, ...askFlags]) if (!flags.includes(f)) flags.push(f);
    let bestBid: number | null = null, bidStock = 0, bidAcct: string | null = null;
    if (bidOffer) {
      bestBid = bidOffer.wantAmount / bidOffer.haveAmount;
      bidStock = bidOffer.stock;
      bidAcct = bidOffer.accountName;
      directed.set(dkey(baseC, quoteC), [bestBid, bidStock, bidAcct]);
    }
    let bestAsk: number | null = null, askStock = 0, askAcct: string | null = null;
    if (askOffer) {
      bestAsk = askOffer.haveAmount / askOffer.wantAmount;
      askStock = askOffer.stock;
      askAcct = askOffer.accountName;
      directed.set(dkey(quoteC, baseC), [askOffer.wantAmount / askOffer.haveAmount, askStock, askAcct]);
    }
    if (!sellResp.offers.length || !buyResp.offers.length) flags.push('one_or_both_sides_empty_on_public_stash_exchange');
    if (bidAcct && askAcct && bidAcct.toLowerCase() === askAcct.toLowerCase()) flags.push('same_account_two_sided_maker');
    let crossed: number | null = null, maker: number | null = null;
    if (bestBid !== null && bestAsk !== null) {
      crossed = spreadPct(bestBid, bestAsk);
      maker = spreadPct(bestAsk, bestBid);
      if (alvaRef && bestBid < 0.5 * alvaRef) {
        flags.push('shark_bid_trap');
        traps.push(trap('shark_or_misclick_book', `${baseC}/${quoteC}`, maker, crossed, t(
          `公開 trade2 兌換的 ${baseC}->${quoteC} 最佳買價只有 ${fmtG(bestBid)} ${quoteC}（帳號 '${bidAcct}'），艾爾瓦通貨交易所均價為 ${fmtFixed(alvaRef, 2)} ${quoteC}——不要賣給公開倉庫的鯊魚買單，改走艾爾瓦。`,
          `Public /api/trade2/exchange best bid for ${baseC}->${quoteC} is only ${fmtG(bestBid)} ${quoteC} (account '${bidAcct}') vs Alva Currency Exchange VWAP ${fmtFixed(alvaRef, 2)} ${quoteC} — never sell into public stash shark bids; route through Alva.`,
        )));
      }
      if (crossed !== null && crossed > 1.5 && alvaRef && baseU !== undefined && quoteU !== undefined) {
        const costEx = bestAsk * quoteU;
        const outEx = bestBid * quoteU;
        const prof = outEx - costEx;
        const gold = estimateLegGold(baseC, 1, baseU) + estimateLegGold(quoteC, bestBid, quoteU);
        const units = Math.ceil(bestAsk) + 1;
        const minLiq = Math.min(bidStock * quoteU, askStock * baseU) / divEx;
        if (positiveRate(costEx) && positiveRate(prof) && (minVol <= 0 || meetsVolumeFloor(minVol, minLiq))) {
          opps.push(opp({
            id: `book_cross:${baseC}_${quoteC}`,
            title: t(`交叉的即時兌換掛單簿：${quoteC} -> ${baseC} -> ${quoteC}`, `Crossed Live Exchange Book: ${quoteC} -> ${baseC} -> ${quoteC}`),
            mechanism: 'order_book_spread', executableInHideout: true, isDeterministic: true,
            inputs: [`${fmtG(bestAsk)}x ${quoteC}`], outputs: [`${fmtG(bestBid)}x ${quoteC}`],
            inputCostExalted: pyRound(costEx, 2), outputValueExalted: pyRound(outEx, 2), grossProfitExalted: pyRound(prof, 2), grossProfitDivine: pyRound(prof / divEx, 4),
            roiPct: crossed, unitsTradedPerCycle: units, goldPerCycleEst: gold, profitExPer10kGold: computeProfitPer10kGold(prof, gold),
            minLegVolumeDivine: pyRound(minLiq, 2), primaryDenomination: baseC,
            steps: [
              t(`向 ${askAcct} 以 ${fmtG(bestAsk)} ${quoteC} 買入 1 個 ${baseC}（庫存 ${askStock}）。`, `Buy 1 ${baseC} for ${fmtG(bestAsk)} ${quoteC} from ${askAcct} (stock ${askStock}).`),
              t(`以 ${fmtG(bestBid)} ${quoteC} 賣 1 個 ${baseC} 給 ${bidAcct}（庫存 ${bidStock}）。`, `Sell 1 ${baseC} for ${fmtG(bestBid)} ${quoteC} to ${bidAcct} (stock ${bidStock}).`),
            ],
            riskNotes: [t('公開倉庫兌換需要對方在線回應密語；密語前先確認庫存。', 'Public stash exchange whispers require online counterparty response; verify stock before whispering.')],
          }));
        }
      }
    }
    if (alvaRef && bestAsk !== null && bestAsk < alvaRef * 0.94 && baseU !== undefined && quoteU !== undefined) {
      const costEx = bestAsk * quoteU;
      const outEx = baseU;
      const prof = outEx - costEx;
      const gold = estimateLegGold(quoteC, alvaRef, quoteU);
      const minLiq = (askStock * baseU) / divEx;
      if (positiveRate(costEx) && prof > 1 && (minVol <= 0 || meetsVolumeFloor(minVol, minLiq))) {
        opps.push(opp({
          id: `stash_to_alva:${baseC}_${quoteC}`,
          title: t(`倉庫轉艾爾瓦折價：用 ${quoteC} 買 ${baseC} -> 在艾爾瓦賣出`, `Stash-to-Alva Discount: Buy ${baseC} in ${quoteC} -> Sell on Alva`),
          mechanism: 'order_book_spread', executableInHideout: true, isDeterministic: true,
          inputs: [`${fmtG(bestAsk)}x ${quoteC}`], outputs: [`${fmtFixed(alvaRef, 2)}x ${quoteC} (via Alva)`],
          inputCostExalted: pyRound(costEx, 2), outputValueExalted: pyRound(outEx, 2), grossProfitExalted: pyRound(prof, 2), grossProfitDivine: pyRound(prof / divEx, 4),
          roiPct: pyRound((outEx / costEx - 1) * 100, 2), unitsTradedPerCycle: Math.ceil(bestAsk) + 1, goldPerCycleEst: gold,
          profitExPer10kGold: computeProfitPer10kGold(prof, gold), minLegVolumeDivine: pyRound(minLiq, 2), primaryDenomination: quoteC,
          steps: [
            t(`在 trade2 兌換以 ${fmtG(bestAsk)} ${quoteC} 買 1 個 ${baseC}（${askAcct}，庫存 ${askStock}）。`, `Buy 1 ${baseC} for ${fmtG(bestAsk)} ${quoteC} on trade2/exchange (${askAcct}, stock ${askStock}).`),
            t(`在艾爾瓦的通貨交易所以約 ${fmtFixed(alvaRef, 2)} ${quoteC} 轉賣這 1 個 ${baseC}。`, `Flip 1 ${baseC} on Alva's Currency Exchange at ~${fmtFixed(alvaRef, 2)} ${quoteC}.`),
          ],
          riskNotes: [t('擴大規模前先確認賣家會在公開兌換上回覆。', 'Confirm seller replies on public trade2/exchange before scaling.')],
        }));
      }
    }
    quotes.push({
      pair: `${baseC}/${quoteC}`, baseCurrency: baseC, quoteCurrency: quoteC, bestBidQuotePerBase: bestBid, bestAskQuotePerBase: bestAsk,
      bidStock, askStock, bidAccount: bidAcct, askAccount: askAcct, crossedTakerProfitPct: crossed, makerSpreadPct: maker,
      alvaVwapQuotePerBase: alvaRef ? pyRound(alvaRef, 4) : null, flags,
    });
  }
  // 3-leg triangles anchored on the highest-denomination currency.
  const currencies = [...unitEx.keys()].map((c, i) => [c, i] as const)
    .sort((a, b) => unitEx.get(b[0])! - unitEx.get(a[0])! || a[1] - b[1]).map(([c]) => c);
  if (currencies.length >= 3) {
    const [c0, c1, c2] = currencies;
    for (const [a, b, c] of [[c0, c1, c2], [c0, c2, c1]]) {
      const l1 = directed.get(dkey(a, b)), l2 = directed.get(dkey(b, c)), l3 = directed.get(dkey(c, a));
      if (!l1 || !l2 || !l3) continue;
      const roi = spreadPct(l1[0] * l2[0] * l3[0], 1);
      if (roi === null) continue;
      const aU = unitEx.get(a)!, bU = unitEx.get(b)!, cU = unitEx.get(c)!;
      const amtB = l1[0];
      const amtC = amtB * l2[0];
      const amtA = amtC * l3[0];
      const gold = estimateLegGold(b, amtB, bU) + estimateLegGold(c, amtC, cU) + estimateLegGold(a, amtA, aU);
      const units = 1 + Math.ceil(amtB) + Math.ceil(amtC);
      const prof = (amtA - 1) * aU;
      if (roi > 1.5 && prof > 0) {
        const minLiq = Math.min((l1[1] * bU) / divEx, (l2[1] * cU) / divEx, (l3[1] * aU) / divEx);
        if (minVol > 0 && !meetsVolumeFloor(minVol, minLiq)) continue;
        opps.push(opp({
          id: `triangle:${a}_${b}_${c}`,
          title: t(`三角兌換循環：${a} -> ${b} -> ${c} -> ${a}`, `Triangular Exchange Cycle: ${a} -> ${b} -> ${c} -> ${a}`),
          mechanism: 'triangular_cycle', executableInHideout: true, isDeterministic: true,
          inputs: [`1x ${a}`], outputs: [`${fmtFixed(amtA, 4)}x ${a}`],
          inputCostExalted: pyRound(aU, 2), outputValueExalted: pyRound(amtA * aU, 2), grossProfitExalted: pyRound(prof, 2), grossProfitDivine: pyRound(prof / divEx, 4),
          roiPct: roi, unitsTradedPerCycle: units, goldPerCycleEst: gold, profitExPer10kGold: computeProfitPer10kGold(prof, gold),
          minLegVolumeDivine: pyRound(minLiq, 2), primaryDenomination: a,
          steps: [
            t(`第 1 步：1 ${a} 換 ${fmtFixed(amtB, 3)} ${b}（${l1[2]}）。`, `Leg 1: Trade 1 ${a} -> ${fmtFixed(amtB, 3)} ${b} (${l1[2]}).`),
            t(`第 2 步：${fmtFixed(amtB, 3)} ${b} 換 ${fmtFixed(amtC, 3)} ${c}（${l2[2]}）。`, `Leg 2: Trade ${fmtFixed(amtB, 3)} ${b} -> ${fmtFixed(amtC, 3)} ${c} (${l2[2]}).`),
            t(`第 3 步：${fmtFixed(amtC, 3)} ${c} 換 ${fmtFixed(amtA, 4)} ${a}（${l3[2]}）。`, `Leg 3: Trade ${fmtFixed(amtC, 3)} ${c} -> ${fmtFixed(amtA, 4)} ${a} (${l3[2]}).`),
          ],
          riskNotes: [t(`一輪循環移動 ${units} 個通貨單位（若走艾爾瓦約 ${fmtThousands(gold)} 金幣）。`, `Cycle moves ${units} currency units (~${fmtThousands(gold)} Gold if routed on Alva).`)],
        }));
      }
    }
  }
  return [quotes, opps, traps];
}

// ---------------------------------------------------------------------------------------------
// Alva limit-order market making

export function scanAlvaSpreadMaking(
  snap: LeagueSnapshot,
  o: { minVolumeDivine?: number; assumedMakerCapturePct?: number; includeLowCapital?: boolean } = {},
): [ArbitrageOpportunity[], ArbitrageTrapWarning[]] {
  const minVol = o.minVolumeDivine ?? 150;
  const capture = o.assumedMakerCapturePct ?? 6;
  const divEx = divineExaltedOf(snap);
  const cpd = snap.rates.chaosPerDivine;
  const opps: ArbitrageOpportunity[] = [];
  const traps: ArbitrageTrapWarning[] = [];
  const exGold = estimateLegGold('exalted', divEx, 1) + estimateLegGold('divine', 1, divEx);
  const exProfit = divEx * 0.02;
  const exPer10k = computeProfitPer10kGold(exProfit, exGold);
  traps.push(trap('gold_burn_trap', 'divine/exalted', 2, pyRound((exProfit / divEx) * 100, 2), t(
    `1 神聖石 <-> ${fmtFixed(divEx, 0)} 崇高石的來回會移動約 ${Math.round(divEx) + 1} 個通貨單位，每輪燒掉約 ${fmtThousands(exGold)} 金幣（2% 價差下每 1 萬金幣只賺約 ${fmtFixed(exPer10k, 1)} 崇高石）。改做神聖石 <-> 混沌石（${fmtFixed(cpd, 1)} 個單位），或 5–30 神聖石的祭祀預兆／深淵骨頭／精煉觸媒。`,
    `Flipping 1 Divine <-> ${fmtFixed(divEx, 0)} Exalted moves ~${Math.round(divEx) + 1} currency units and burns ~${fmtThousands(exGold)} Gold per round-trip (only ~${fmtFixed(exPer10k, 1)} Ex per 10k Gold at a 2% spread). Flip Divine <-> Chaos (${fmtFixed(cpd, 1)} units) or 5–30 Div Ritual Omens / Abyssal Bones / Refined Catalysts instead.`,
  )));
  const cands: MarketEntry[] = [];
  const micro: MarketEntry[] = [];
  for (const e of snap.entriesById.values()) {
    if (!e.quote || !meetsVolumeFloor(minVol, e.volumeDivine) || !['divine', 'chaos', 'exalted'].includes(e.maxVolumeCurrency ?? '') || ['divine', 'chaos', 'exalted'].includes(e.id)) continue;
    const valDiv = e.quote.divine || e.quote.exalted / divEx;
    if (valDiv >= 3 && valDiv <= 60 && (e.maxVolumeCurrency === 'divine' || e.maxVolumeCurrency === 'chaos')) cands.push(e);
    else if (o.includeLowCapital && valDiv >= 0.12 && valDiv < 3) micro.push(e);
  }
  const byVol = (a: MarketEntry, b: MarketEntry) => (b.volumeDivine ?? 0) - (a.volumeDivine ?? 0);
  cands.sort(byVol);
  micro.sort(byVol);
  for (const e of [...cands.slice(0, 4), ...micro.slice(0, 4)]) {
    const q = e.quote!;
    const valEx = q.exalted;
    const valDiv = q.divine || valEx / divEx;
    const rawMvc = e.maxVolumeCurrency || 'divine';
    const denom = valDiv < 1 && (rawMvc === 'divine' || rawMvc === 'exalted') ? 'chaos' : (rawMvc === 'divine' || rawMvc === 'chaos' ? rawMvc : 'chaos');
    const denomU = denom === 'divine' ? divEx : snap.rates.chaosExalted;
    if (!positiveRate(denomU)) continue;
    const denomQty = valEx / denomU;
    if (!positiveRate(denomQty)) continue;
    const buyEx = valEx * (1 - capture / 200);
    const sellEx = valEx * (1 + capture / 200);
    const prof = sellEx - buyEx;
    const gold = estimateLegGold(e.id, 1, valEx) + estimateLegGold(denom, sellEx / denomU, denomU);
    const bid = fmtFixed(buyEx / denomU, 2), ask = fmtFixed(sellEx / denomU, 2);
    opps.push(opp({
      id: `alva_mm:${e.id}`,
      title: t(`艾爾瓦限價單價差：${e.name} <-> ${titleCase(denom)}`, `Alva Limit-Order Spread Capture: ${e.name} <-> ${titleCase(denom)}`),
      mechanism: 'order_book_spread', executableInHideout: true, isDeterministic: true,
      inputs: [`~${bid}x ${denom} (limit bid)`], outputs: [`~${ask}x ${denom} (limit ask)`],
      inputCostExalted: pyRound(buyEx, 2), outputValueExalted: pyRound(sellEx, 2), grossProfitExalted: pyRound(prof, 2), grossProfitDivine: pyRound(prof / divEx, 4),
      roiPct: pyRound((prof / buyEx) * 100, 2), unitsTradedPerCycle: Math.ceil(denomQty) + 1, goldPerCycleEst: gold,
      profitExPer10kGold: computeProfitPer10kGold(prof, gold), minLegVolumeDivine: pyRound(e.volumeDivine ?? 0, 2), primaryDenomination: denom,
      steps: [
        t(`打開艾爾瓦通貨交易所：以約 ${bid} ${denom} 掛 1 個 ${e.name} 的限價買單（低於 ${fmtFixed(valDiv, 2)} 神聖石中間價）。`,
          `Open Alva Currency Exchange: post limit BUY for 1x ${e.name} at ~${bid} ${denom} (below ${fmtFixed(valDiv, 2)} Div mid).`),
        t(`成交後，以約 ${ask} ${denom} 掛 1 個 ${e.name} 的限價賣單（賺取約 ${fmtFixed(capture, 1)}% 的整數比例掛單價差）。`,
          `Once filled asynchronously, post limit SELL for 1x ${e.name} at ~${ask} ${denom} (capturing ~${fmtFixed(capture, 1)}% integer-ratio maker spread).`),
      ],
      riskNotes: [t(`7 日走勢 ${fmtSigned(e.change7dPct ?? 0, 1)}%；降溫中的物品庫存控制在 2–3 個以內，避免中間價漂移吃掉價差。`,
        `7d trend is ${fmtSigned(e.change7dPct ?? 0, 1)}%; size inventory <= 2–3 units on cooling items so mid-price drift does not eat maker spread.`)],
    }));
  }
  return [opps, traps];
}

// ---------------------------------------------------------------------------------------------
// Deterministic conversions (runes, emotions, catalysts, Kalguuran remnants)

interface RemnantData { rewards?: Array<{ refReward?: string; count?: number; gemLevel?: number }> }

export function scanKalguuranRemnantRecipes(snap: LeagueSnapshot, o: { minVolumeDivine?: number } = {}): ArbitrageOpportunity[] {
  const minVol = o.minVolumeDivine ?? 1;
  let rewards: RemnantData['rewards'];
  try { rewards = dataFile<RemnantData>('ee2/ee2_remnants.json').rewards; } catch { return []; }
  if (!Array.isArray(rewards) || !rewards.length) return [];
  const shapes = new Map<number, string[]>();
  const slotsBy = new Map<number, number>();
  for (const r of rows<{ recipe_id: string; inputs_json: string }>("SELECT recipe_id, inputs_json FROM runeforge_recipes WHERE category = 'kalguuran_remnant_recipe'")) {
    const parts = r.recipe_id.split(':').slice(1).join(':').split('|');
    if (parts.length !== 3) continue;
    const [glyph, minCnt, total] = parts;
    if (!/^\d+$/.test(minCnt) || !/^\d+$/.test(total)) continue;
    const slots = Number(total);
    const inp = json<{ rune_sequence_ids?: unknown[] }>(r.inputs_json, {});
    for (const ridx of inp.rune_sequence_ids ?? []) {
      if (typeof ridx !== 'number' || !Number.isInteger(ridx) || ridx < 0 || ridx >= rewards.length) continue;
      const prev = slotsBy.get(ridx);
      const spec = `${minCnt}x ${glyph}`;
      if (prev === undefined || slots < prev) { slotsBy.set(ridx, slots); shapes.set(ridx, [spec]); }
      else if (slots === prev && !shapes.get(ridx)!.includes(spec)) shapes.get(ridx)!.push(spec);
    }
  }
  const divEx = divineExaltedOf(snap);
  const ver = snap.entriesById.get('verisium');
  const liq = snap.entriesById.get('liquid-verisium');
  if (!(ver?.quote && liq?.quote)) return [];
  if (!meetsVolumeFloor(minVol, ver.volumeDivine, liq.volumeDivine)) return [];
  const verEx = ver.quote.exalted, liqEx = liq.quote.exalted;
  const best = new Map<string, ArbitrageOpportunity>();
  for (const [ridx, specs] of shapes) {
    const rw = rewards[ridx];
    if (!rw || typeof rw !== 'object') continue;
    const reward = String(rw.refReward ?? '').trim();
    const count = Math.trunc(Number(rw.count) || 1);
    const gemLvl = Math.trunc(Number(rw.gemLevel) || 0);
    const slots = slotsBy.get(ridx) ?? 4;
    if (!reward || slots > 7) continue;
    if (['Uncut Skill Gem', 'Uncut Support Gem', 'Uncut Spirit Gem', 'Thaumaturgic Flux'].includes(reward) && gemLvl < 19) continue;
    const slug = resolveEntrySlug(reward, snap);
    if (!slug) continue;
    const out = snap.entriesById.get(slug);
    if (!out?.quote) continue;
    const vol = out.volumeDivine ?? 0;
    const estUnits = (vol * divEx) / Math.max(0.1, out.quote.exalted);
    if (!meetsVolumeFloor(Math.max(2, minVol), out.volumeDivine) || estUnits < 5) continue;
    const outEx = count * out.quote.exalted;
    const verQty = slots * 250;
    const cost = verQty * verEx + 2 * liqEx;
    const prof = outEx - cost;
    if (outEx < divEx * 1.5 || prof <= divEx) continue;
    const gold = estimateLegGold('liquid-verisium', 2, liqEx) + sellProceedsGold(outEx, divEx, snap.rates.chaosExalted, 'divine');
    const specTxt = specs.join(' + ');
    const op = opp({
      id: `kalguuran_remnant:${slug}:${slots}slot`,
      title: t(`卡爾古蘭 ${slots} 格遺骸配方 -> ${count} 個 ${out.name}`, `Kalguuran ${slots}-Slot Remnant Recipe -> ${count}x ${out.name}`),
      mechanism: 'deterministic_conversion', executableInHideout: false, isDeterministic: true,
      inputs: [`${slots}-Slot Ezomyte Remnant (${specTxt})`, `~${verQty}x Verisium + ~2x Liquid Verisium (${fmtFixed(cost, 1)} Ex)`],
      outputs: [`${count}x ${out.name} (${fmtFixed(outEx / divEx, 2)} Div = ${fmtFixed(outEx, 1)} Ex)`],
      inputCostExalted: pyRound(cost, 2), outputValueExalted: pyRound(outEx, 2), grossProfitExalted: pyRound(prof, 2), grossProfitDivine: pyRound(prof / divEx, 4),
      roiPct: pyRound((outEx / cost - 1) * 100, 2), unitsTradedPerCycle: 2 + count, goldPerCycleEst: gold, profitExPer10kGold: computeProfitPer10kGold(prof, gold),
      minLegVolumeDivine: pyRound(Math.min(vol, ver.volumeDivine ?? 0, liq.volumeDivine ?? 0), 2), primaryDenomination: out.maxVolumeCurrency || 'divine',
      steps: [
        t(`在地圖中用液態維瑞西姆（約 ${fmtFixed(liqEx, 1)} 崇高石）重骰／選出 ${slots} 格的艾茲麥遺骸。`, `Roll/select a ${slots}-socket Ezomyte Remnant in maps using Liquid Verisium (~${fmtFixed(liqEx, 1)} Ex).`),
        t(`放入符文形狀（${specTxt}）並用維瑞西姆啟動，鎖定 ${count} 個 ${out.name}。`, `Slot Runeshapes (${specTxt}) and power with Verisium to lock ${count}x ${out.name}.`),
        t(`完成遺骸事件，在艾爾瓦賣出 ${count} 個 ${out.name}（${fmtFixed(vol, 1)} 神聖石量）。`, `Complete the Remnant encounter and sell ${count}x ${out.name} on Alva (${fmtFixed(vol, 1)} Div vol).`),
      ],
      riskNotes: [t('需要進入事件：符文形狀要在地圖中取得／放入，無法在艾爾瓦直接買。', 'Encounter-gated: Runeshapes are earned/slotted in-map rather than bought loose on Alva (executableInHideout=false).')],
    });
    const prev = best.get(slug);
    if (!prev || op.grossProfitExalted > prev.grossProfitExalted) best.set(slug, op);
  }
  return [...best.values()].sort((a, b) => b.grossProfitExalted - a.grossProfitExalted).slice(0, 3);
}

function reforgeOpp(
  id: string, title: Text, src: MarketEntry, dst: MarketEntry, n: number, costEx: number, outEx: number, roi: number, gold: number,
  divEx: number, denomFallback: string, outputs: string[], steps: Text[],
): ArbitrageOpportunity {
  const prof = outEx - costEx;
  return opp({
    id, title, mechanism: 'deterministic_conversion', executableInHideout: true, isDeterministic: true,
    inputs: [`${n}x ${src.name} (${fmtFixed(costEx, 1)} Ex)`], outputs,
    inputCostExalted: pyRound(costEx, 2), outputValueExalted: pyRound(outEx, 2), grossProfitExalted: pyRound(prof, 2), grossProfitDivine: pyRound(prof / divEx, 4),
    roiPct: pyRound(roi, 2), unitsTradedPerCycle: n + 1, goldPerCycleEst: gold, profitExPer10kGold: computeProfitPer10kGold(prof, gold),
    minLegVolumeDivine: pyRound(Math.min(src.volumeDivine ?? 0, dst.volumeDivine ?? 0), 2), primaryDenomination: dst.maxVolumeCurrency || denomFallback,
    steps, riskNotes: [],
  });
}

export function scanDeterministicConversions(
  snap: LeagueSnapshot,
  o: { minVolumeDivine?: number; minRoiPct?: number; includeEncounterGated?: boolean } = {},
): [ArbitrageOpportunity[], ArbitrageTrapWarning[]] {
  const minVol = o.minVolumeDivine ?? 0.2;
  const minRoi = o.minRoiPct ?? 8;
  const divEx = divineExaltedOf(snap);
  const chaosEx = snap.rates.chaosExalted;
  const E = (s: string) => snap.entriesById.get(s);
  const opps: ArbitrageOpportunity[] = [];
  const traps: ArbitrageTrapWarning[] = [];
  traps.push(trap('impossible_or_gated_recipe', '3x Greater Rune -> Perfect Rune', 5000, null, t(
    '重鑄台三換一只能把次級 -> 一般 -> 高階符文升級；3 個高階符文無法重鑄成完美符文。完美符文需要把高階符文鑲進拋棄式裝備，再用大師級符文覆蓋（100% 確定），最後用萃取石取出所有插槽。',
    'Reforging Bench 3-to-1 upgrades Lesser -> Normal -> Greater Runes ONLY; 3x Greater Runes CANNOT reforge into a Perfect Rune. Perfect Runes require socketing a Greater Rune into disposable gear, overwriting with a Masterwork Rune (100% deterministic), and extracting all sockets via Orb of Extraction.',
  )));
  const mw = E('masterwork-rune'), ext = E('orb-of-extraction'), art = E('artificers');
  if (mw?.quote && ext?.quote && art?.quote && meetsVolumeFloor(minVol, mw.volumeDivine, ext.volumeDivine, art.volumeDivine)) {
    const mwEx = mw.quote.exalted, extEx = ext.quote.exalted, artEx = art.quote.exalted;
    for (const rb of TIERED_RUNE_BASES) {
      const g = E(`greater-${rb}-rune`), p = E(`perfect-${rb}-rune`);
      if (!(g?.quote && p?.quote)) continue;
      const gVol = g.volumeDivine ?? 0, pVol = p.volumeDivine ?? 0;
      const gUnits = (gVol * divEx) / Math.max(0.1, g.quote.exalted);
      const pUnits = (pVol * divEx) / Math.max(0.1, p.quote.exalted);
      if (!meetsVolumeFloor(minVol, g.volumeDivine, p.volumeDivine) || pVol < 2) continue;
      const n = 2;
      const cost = n * g.quote.exalted + n * mwEx + extEx + n * artEx;
      const outEx = n * p.quote.exalted;
      const prof = outEx - cost;
      const roi = cost > 0 ? (outEx / cost - 1) * 100 : 0;
      if (roi < minRoi || prof <= 0) continue;
      const gold = estimateLegGold(g.id, n, g.quote.exalted) + estimateLegGold('masterwork-rune', n, mwEx) + estimateLegGold('orb-of-extraction', 1, extEx)
        + estimateLegGold('artificers', n, artEx) + sellProceedsGold(outEx, divEx, chaosEx, 'divine');
      const rawMin = Math.min(gVol, art.volumeDivine ?? 0, mw.volumeDivine ?? 0, ext.volumeDivine ?? 0, pVol);
      const estG = Math.round((gVol * divEx) / Math.max(1, g.quote.exalted));
      opps.push(opp({
        id: `perfect_rune_extract:${rb}:2sock`,
        title: t(`2 插槽大師級＋萃取：2 個 ${g.name} -> 2 個 ${p.name}`, `2-Socket Masterwork + Extraction: 2x ${g.name} -> 2x ${p.name}`),
        mechanism: 'deterministic_conversion', executableInHideout: true, isDeterministic: true,
        inputs: [`2x ${g.name} (${fmtFixed(2 * g.quote.exalted, 1)} Ex)`, `2x Masterwork Rune (${fmtFixed((2 * mwEx) / divEx, 2)} Div)`,
          `1x Orb of Extraction (${fmtFixed(extEx / divEx, 2)} Div)`, `1x Trash 2-Socket Armour/Weapon (~${fmtFixed(2 * artEx, 1)} Ex)`],
        outputs: [`2x ${p.name} (${fmtFixed(outEx / divEx, 2)} Div = ${fmtFixed(outEx, 1)} Ex)`],
        inputCostExalted: pyRound(cost, 2), outputValueExalted: pyRound(outEx, 2), grossProfitExalted: pyRound(prof, 2), grossProfitDivine: pyRound(prof / divEx, 4),
        roiPct: pyRound(roi, 2), unitsTradedPerCycle: n * 3 + 1 + n, goldPerCycleEst: gold, profitExPer10kGold: computeProfitPer10kGold(prof, gold),
        minLegVolumeDivine: pyRound(rawMin, 2), minLegUnitsTraded: pyRound(Math.min(gUnits, pUnits), 1), primaryDenomination: 'divine',
        steps: [
          t('拿任意可拋棄的 2 插槽武器或胸甲（或用 2 個工匠石打洞）。', "Take any disposable 2-socket Martial Weapon or Body Armour (or apply 2x Artificer's Orb)."),
          t(`鑲入 2 個 ${g.name}，再各用 1 個大師級符文覆蓋，確定升級為 ${p.name}。`, `Socket 2x ${g.name}, then overwrite each socket with 1x Masterwork Rune to deterministically upgrade to ${p.name}.`),
          t(`用 1 個萃取石摧毀底材並取回兩個 ${p.name}；以神聖石計價賣出（${fmtFixed(pVol, 1)} 神聖石量）。`, `Apply 1x Orb of Extraction to destroy the trash base and recover BOTH loose ${p.name}s; sell in Divine (${fmtFixed(pVol, 1)} Div vol).`),
        ],
        riskNotes: [t(`高階符文的成交量為 ${fmtFixed(gVol, 2)} 神聖石（約 ${estG} 個）；現貨變薄時改用限價買單。`, `Greater Rune exchange volume is ${fmtFixed(gVol, 2)} Div (~${estG} units); use limit buy orders if instant stock thins.`)],
      }));
    }
  }
  for (const rb of TIERED_RUNE_BASES) {
    for (const [srcSlug, dstSlug] of [[`lesser-${rb}-rune`, `${rb}-rune`], [`${rb}-rune`, `greater-${rb}-rune`]]) {
      const src = E(srcSlug), dst = E(dstSlug);
      if (src) {
        const sv = src.volumeDivine ?? 0;
        if (src.scoutExalted && src.scoutExalted > 100 && sv < 0.05) {
          traps.push(trap('illiquid_quote_trap', src.name, null, null, t(
            `${src.name} 在 poe2scout 顯示 ${fmtFixed(src.scoutExalted, 1)} 崇高石，但成交量只有 ${fmtFixed(sv, 2)} 神聖石——是單一掛單的離群值，不是流通市價。`,
            `${src.name} shows ${fmtFixed(src.scoutExalted, 1)} Ex on poe2scout with ${fmtFixed(sv, 2)} Div market volume — single-listing outlier, not a liquid market price.`,
          )));
        }
      }
      if (!(src?.quote && dst?.quote)) continue;
      if (!meetsVolumeFloor(minVol, src.volumeDivine, dst.volumeDivine)) continue;
      const cost = 3 * src.quote.exalted;
      const outEx = dst.quote.exalted;
      const roi = cost > 0 ? (outEx / cost - 1) * 100 : 0;
      if (roi >= minRoi && outEx - cost > 1) {
        const gold = estimateLegGold(srcSlug, 3, src.quote.exalted) + sellProceedsGold(outEx, divEx, chaosEx, dst.maxVolumeCurrency);
        opps.push(reforgeOpp(`reforge_rune:${srcSlug}`, t(`重鑄台三換一：3 個 ${src.name} -> 1 個 ${dst.name}`, `Reforging Bench 3-to-1: 3x ${src.name} -> 1x ${dst.name}`),
          src, dst, 3, cost, outEx, roi, gold, divEx, 'exalted', [`1x ${dst.name} (${fmtFixed(outEx, 1)} Ex)`], [
            t(`在艾爾瓦通貨交易所買 3 個 ${src.name}。`, `Buy 3x ${src.name} on Alva Currency Exchange.`),
            t(`在藏身處重鑄台三換一成 1 個 ${dst.name} 後賣出。`, `Combine 3-to-1 at the hideout Reforging Bench into 1x ${dst.name} and sell.`),
          ]));
      }
    }
  }
  traps.push(trap('impossible_or_gated_recipe', 'Potent Liquid Melancholy -> Potent Liquid Ferocity', 2689.7, null, t(
    '強效液態憂鬱／兇猛／輕蔑（EndgameDistilledEmotion1..3，掉落等級 65）是獨立的終局譫妄首領掉落，不屬於 DistilledEmotion1..10 的重鑄台三換一階梯（終點是濃縮液態孤立）。',
    'Potent Liquid Melancholy / Ferocity / Contempt (EndgameDistilledEmotion1..3, drop_level=65) are separate endgame Delirium boss drops and are NOT part of the 10-tier DistilledEmotion1..10 Reforging Bench 3-to-1 ladder (which terminates at Concentrated Liquid Isolation).',
  )));
  for (const [prefix, labelEn, labelZh] of [
    ['Metadata/Items/Currency/DistilledEmotion', 'Liquid Emotion', '液態情緒'],
    ['Metadata/Items/Currency/DistilledEmotionTimeLost', 'Ancient Liquid Emotion', '遠古液態情緒'],
  ]) {
    const ladder = loadEmotionLadderSlugs(prefix);
    for (let i = 0; i + 1 < ladder.length; i++) {
      const src = E(ladder[i]), dst = E(ladder[i + 1]);
      if (!(src?.quote && dst?.quote)) continue;
      if (!meetsVolumeFloor(minVol, src.volumeDivine, dst.volumeDivine)) continue;
      const cost = 3 * src.quote.exalted;
      const outEx = dst.quote.exalted;
      const roi = cost > 0 ? (outEx / cost - 1) * 100 : 0;
      if (roi >= minRoi && outEx - cost > 5) {
        const gold = estimateLegGold(ladder[i], 3, src.quote.exalted) + sellProceedsGold(outEx, divEx, chaosEx, dst.maxVolumeCurrency);
        const sv = src.volumeDivine ?? 0, dv = dst.volumeDivine ?? 0;
        opps.push(reforgeOpp(`reforge_emotion:${ladder[i]}->${ladder[i + 1]}`,
          t(`重鑄台${labelZh}：3 個 ${src.name} -> 1 個 ${dst.name}`, `Reforging Bench ${labelEn}: 3x ${src.name} -> 1x ${dst.name}`),
          src, dst, 3, cost, outEx, roi, gold, divEx, 'divine', [`1x ${dst.name} (${fmtFixed(outEx, 1)} Ex = ${fmtFixed(outEx / divEx, 2)} Div)`], [
            t(`在艾爾瓦買 3 個 ${src.name}（每個約 ${fmtFixed(src.quote.exalted, 1)} 崇高石，${fmtFixed(sv, 2)} 神聖石量）。`, `Buy 3x ${src.name} (~${fmtFixed(src.quote.exalted, 1)} Ex each, ${fmtFixed(sv, 2)} Div vol) on Alva.`),
            t(`在藏身處重鑄台三換一成 1 個 ${dst.name}。`, `Reforge 3-to-1 at the hideout Reforging Bench into 1x ${dst.name}.`),
            t(`以約 ${fmtFixed(outEx / divEx, 2)} 神聖石賣出 1 個 ${dst.name}（${fmtFixed(dv, 1)} 神聖石量）。`, `Sell 1x ${dst.name} for ~${fmtFixed(outEx / divEx, 2)} Div (${fmtFixed(dv, 1)} Div vol).`),
          ]));
      }
    }
    if (ladder.length >= 3) {
      const [s8, s9, s10] = ladder.slice(-3);
      const e8 = E(s8), e10 = E(s10);
      if (e8?.quote && e10?.quote && meetsVolumeFloor(Math.max(0.5, minVol), e8.volumeDivine) && meetsVolumeFloor(minVol, e10.volumeDivine)) {
        const cost = 9 * e8.quote.exalted;
        const outEx = e10.quote.exalted;
        const prof = outEx - cost;
        const roi = cost > 0 ? (outEx / cost - 1) * 100 : 0;
        if (roi >= minRoi * 2 && prof > 25) {
          const gold = estimateLegGold(s8, 9, e8.quote.exalted) + sellProceedsGold(outEx, divEx, chaosEx, e10.maxVolumeCurrency);
          const n9 = E(s9)?.name ?? s9;
          const op = reforgeOpp(`reforge_emotion_chain:${s8}->${s10}`,
            t(`兩段重鑄鏈：9 個 ${e8.name} -> 3 個 ${n9} -> 1 個 ${e10.name}`, `2-Step Reforge Chain: 9x ${e8.name} -> 3x ${n9} -> 1x ${e10.name}`),
            e8, e10, 9, cost, outEx, roi, gold, divEx, 'divine', [`1x ${e10.name} (${fmtFixed(outEx, 1)} Ex = ${fmtFixed(outEx / divEx, 2)} Div)`], [
              t(`在艾爾瓦買 9 個 ${e8.name}（每個約 ${fmtFixed(e8.quote.exalted, 1)} 崇高石）。`, `Buy 9x ${e8.name} on Alva (~${fmtFixed(e8.quote.exalted, 1)} Ex each).`),
              t(`在重鑄台把 9 個 ${e8.name} -> 3 個 ${n9} -> 1 個 ${e10.name}。`, `Reforge 9x ${e8.name} -> 3x ${n9} -> 1x ${e10.name} at the Reforging Bench.`),
              t(`在艾爾瓦賣出 1 個 ${e10.name}（約 ${fmtFixed(outEx / divEx, 2)} 神聖石）。`, `Sell 1x ${e10.name} on Alva (~${fmtFixed(outEx / divEx, 2)} Div).`),
            ]);
          op.unitsTradedPerCycle = 10;
          opps.push(op);
        }
      }
    }
  }
  for (const [prefix, minCatVol, minPoolVol] of [['refined-', Math.max(5, minVol), 1], ['', Math.max(0.5, minVol), 0.15]] as const) {
    const pool = new Map<string, [MarketEntry, number]>();
    for (const [key, w] of Object.entries(EMPIRICAL_CATALYST_REFORGE_WEIGHTS)) {
      const e = E(`${prefix}${key}-catalyst`);
      if (e?.quote && meetsVolumeFloor(Math.max(minVol, minPoolVol), e.volumeDivine)) pool.set(key, [e, w]);
    }
    if (pool.size < 8) continue;
    const ordered = [...pool.entries()].sort((a, b) => a[1][0].quote!.exalted - b[1][0].quote!.exalted);
    for (const [keyIn, [eIn]] of ordered.slice(0, 3)) {
      const qIn = eIn.quote!;
      const inVol = eIn.volumeDivine ?? 0;
      if (inVol < minCatVol) continue;
      const others = [...pool.entries()].filter(([k]) => k !== keyIn);
      const otherW = others.reduce((s, [, [, w]]) => s + w, 0);
      if (otherW <= 0) continue;
      const ev = others.reduce((s, [, [e, w]]) => s + e.quote!.exalted * (w / otherW), 0);
      const jackpot = others.filter(([, [e]]) => e.quote!.exalted > 3 * qIn.exalted).reduce((s, [, [, w]]) => s + w / otherW, 0);
      const cost = 3 * qIn.exalted;
      const prof = ev - cost;
      const roi = cost > 0 ? (ev / cost - 1) * 100 : 0;
      if (roi >= Math.max(25, minRoi) && prof > 15) {
        const gold = estimateLegGold(eIn.id, 3, qIn.exalted) + sellProceedsGold(ev, divEx, chaosEx, eIn.maxVolumeCurrency);
        const catEn = prefix ? 'Refined Catalyst' : 'Catalyst';
        const catZh = prefix ? '精煉觸媒' : '觸媒';
        opps.push(opp({
          id: `weighted_catalyst_ev:${eIn.id}`,
          title: t(`加權三換一觸媒期望值：3 個 ${eIn.name} -> 隨機${catZh}`, `Weighted 3-to-1 Catalyst EV: 3x ${eIn.name} -> Random ${catEn}`),
          mechanism: 'deterministic_conversion', executableInHideout: true, isDeterministic: false,
          inputs: [`3x ${eIn.name} (${fmtFixed(cost, 1)} Ex)`], outputs: [`1x Weighted Random Catalyst (EV ${fmtFixed(ev, 1)} Ex = ${fmtFixed(ev / divEx, 2)} Div)`],
          inputCostExalted: pyRound(cost, 2), outputValueExalted: pyRound(ev, 2), grossProfitExalted: pyRound(prof, 2), grossProfitDivine: pyRound(prof / divEx, 4),
          roiPct: pyRound(roi, 2), unitsTradedPerCycle: 4, goldPerCycleEst: gold, profitExPer10kGold: computeProfitPer10kGold(prof, gold),
          minLegVolumeDivine: pyRound(Math.min(...[...pool.values()].map(([e]) => e.volumeDivine ?? 0)), 2), primaryDenomination: eIn.maxVolumeCurrency || 'chaos',
          steps: [
            t(`大量收購 ${eIn.name}（每個約 ${fmtFixed(qIn.exalted, 1)} 崇高石，${fmtFixed(inVol, 1)} 神聖石量）。`, `Acquire ${eIn.name} in bulk (~${fmtFixed(qIn.exalted, 1)} Ex ea, ${fmtFixed(inVol, 1)} Div vol).`),
            t('在藏身處重鑄台三換一（保留嘶語／掠奪者；便宜的血肉／甲殼／神經再丟回去重鑄！）。', 'Reforge 3-to-1 at the hideout Reforging Bench (keep Sibilant/Reaver hits; re-feed cheap Flesh/Carapace/Neural misses!).'),
          ],
          riskNotes: [t(
            `使用實測的非均勻重鑄權重計算（嘶語 5.7%、掠奪者 4.8%、血肉／甲殼／神經各約 13.3%；中大獎率約 ${fmtFixed(jackpot * 100, 1)}%——至少重鑄 20–30 次以平滑變異）。`,
            `Computed using empirical non-uniform Reforging Bench weights (Sibilant 5.7%, Reaver 4.8%, Flesh/Carapace/Neural ~13.3% each; ~${fmtFixed(jackpot * 100, 1)}% jackpot rate — run >= 20–30 rolls to smooth variance).`,
          )],
        }));
      }
    }
  }
  if (o.includeEncounterGated ?? true) opps.push(...scanKalguuranRemnantRecipes(snap, { minVolumeDivine: minVol }));
  return [opps, traps];
}

// ---------------------------------------------------------------------------------------------
// Fragment and splinter sets

export function scanFragmentAndSplinterSets(snap: LeagueSnapshot, o: { minVolumeDivine?: number; minRoiPct?: number } = {}): [ArbitrageOpportunity[], ArbitrageTrapWarning[]] {
  const minVol = o.minVolumeDivine ?? 1;
  const minRoi = o.minRoiPct ?? 5;
  const divEx = divineExaltedOf(snap);
  const chaosEx = snap.rates.chaosExalted;
  const E = (s: string) => snap.entriesById.get(s);
  const opps: ArbitrageOpportunity[] = [];
  const traps: ArbitrageTrapWarning[] = [];
  const spark = E('origin-spark'), cradle = E('origin-cradle'), core = E('origin-core');
  if (spark?.quote && cradle?.quote && core?.quote && meetsVolumeFloor(minVol, spark.volumeDivine, cradle.volumeDivine, core.volumeDivine)) {
    const sEx = spark.quote.exalted, cEx = cradle.quote.exalted;
    const cost = sEx + cEx;
    const outEx = core.quote.exalted;
    const prof = outEx - cost;
    const roi = cost > 0 ? (outEx / cost - 1) * 100 : 0;
    if (roi >= minRoi && prof > 0) {
      const gold = estimateLegGold('origin-spark', 1, sEx) + estimateLegGold('origin-cradle', 1, cEx) + sellProceedsGold(outEx, divEx, chaosEx, 'divine');
      const sv = spark.volumeDivine ?? 0, cv = cradle.volumeDivine ?? 0, kv = core.volumeDivine ?? 0;
      opps.push(opp({
        id: 'set_assembly:origin_core',
        title: t('巔峰鑰匙組裝：起源火花＋起源搖籃 -> 起源核心', 'Pinnacle Key Assembly: Origin Spark + Origin Cradle -> Origin Core'),
        mechanism: 'fragment_set_assembly', executableInHideout: true, isDeterministic: true,
        inputs: [`1x Origin Spark (${fmtFixed(sEx / divEx, 2)} Div = ${fmtFixed(sEx, 1)} Ex)`, `1x Origin Cradle (${fmtFixed(cEx / divEx, 2)} Div = ${fmtFixed(cEx, 1)} Ex)`],
        outputs: [`1x Origin Core (${fmtFixed(outEx / divEx, 2)} Div = ${fmtFixed(outEx, 1)} Ex)`],
        inputCostExalted: pyRound(cost, 2), outputValueExalted: pyRound(outEx, 2), grossProfitExalted: pyRound(prof, 2), grossProfitDivine: pyRound(prof / divEx, 4),
        roiPct: pyRound(roi, 2), unitsTradedPerCycle: 3 + Math.ceil(cost / divEx), goldPerCycleEst: gold, profitExPer10kGold: computeProfitPer10kGold(prof, gold),
        minLegVolumeDivine: pyRound(Math.min(sv, cv, kv), 2), primaryDenomination: 'divine',
        steps: [
          t(`在艾爾瓦買 1 個起源火花（約 ${fmtFixed(sEx / divEx, 2)} 神聖石，${fmtFixed(sv, 1)} 神聖石量）與 1 個起源搖籃（約 ${fmtFixed(cEx / divEx, 2)} 神聖石，${fmtFixed(cv, 1)} 神聖石量）。`,
            `Buy 1x Origin Spark (~${fmtFixed(sEx / divEx, 2)} Div, ${fmtFixed(sv, 1)} Div vol) and 1x Origin Cradle (~${fmtFixed(cEx / divEx, 2)} Div, ${fmtFixed(cv, 1)} Div vol) on Alva.`),
          t('在先行者反應爐／起源之塔引擎把兩者合成可交易的起源核心（不需要擊殺首領）。', 'Combine them at the Precursor Reactor / Origin Tower Engine into a tradeable Origin Core (no boss kill required to forge).'),
          t(`在艾爾瓦以約 ${fmtFixed(outEx / divEx, 2)} 神聖石賣出 1 個起源核心（${fmtFixed(kv, 1)} 神聖石量）。`, `Sell 1x Origin Core on Alva for ~${fmtFixed(outEx / divEx, 2)} Div (${fmtFixed(kv, 1)} Div vol).`),
        ],
        riskNotes: [t('需要已解鎖輿圖上起源之塔的先行者反應爐才能合成。', 'Requires unlocked Atlas access to the Origin Tower Precursor Reactor to combine the two halves.')],
      }));
    }
  }
  const idToName = new Map(rows<{ id: string; name: string }>('SELECT id, name FROM base_items').map(r => [r.id, r.name]));
  const stackRows = rows<{ id: string; name: string; properties_json: string }>("SELECT id, name, properties_json FROM base_items WHERE is_live_poe2 = 1 AND properties_json LIKE '%full_stack_turns_into%'");
  for (const r of stackRows) {
    const srcName = r.name;
    const props = json<{ stack_size?: number; full_stack_turns_into?: string }>(r.properties_json, {});
    const stack = Math.trunc(Number(props.stack_size) || 0);
    const dstName = idToName.get(String(props.full_stack_turns_into ?? '')) ?? '';
    if (stack <= 0 || !dstName) continue;
    const srcSlug = resolveEntrySlug(srcName, snap);
    const dstSlug = resolveEntrySlug(dstName, snap);
    const src = srcSlug ? E(srcSlug) : undefined;
    const dst = dstSlug ? E(dstSlug) : undefined;
    if (srcSlug === 'breach-splinter') {
      const bs = E('breachstone');
      const naive = src?.quote && bs?.quote ? pyRound((bs.quote.exalted / (300 * src.quote.exalted) - 1) * 100, 2) : null;
      traps.push(trap('impossible_or_gated_recipe', '300x Breach Splinter -> Breachstone', naive, null, t(
        '在 PoE2 0.5.5，300 個裂痕碎片會合成「啟示之胎禮」，而不是直接變成裂痕石！要在創世之樹把啟示之胎禮培養成裂痕石，需要花費不可交易的蜂巢之血（另外 300 個碎片約需 9,000+ 金幣）。',
        "In PoE2 0.5.5, 300x Breach Splinters combine into a 'Revelatory Wombgift', NOT directly into a Breachstone! Maturing a Revelatory Wombgift into a Breachstone at The Genesis Tree requires spending non-tradeable Hiveblood (plus ~9,000+ Gold for 300 splinter units).",
      )));
      continue;
    }
    if (src && dst?.quote) {
      const rawSrc = (src.quote ? src.quote.exalted : null) || src.scoutExalted;
      const rawVol = src.volumeDivine ?? 0;
      if (rawSrc !== null && rawSrc * stack > dst.quote.exalted * 5 && rawVol < 0.05) {
        traps.push(trap('illiquid_quote_trap', `${stack}x ${srcName} -> ${dstName}`, null, null, t(
          `${srcName} 幾乎沒有兌換流動性（${fmtFixed(rawVol, 4)} 神聖石量），報價過時（${fmtFixed(rawSrc, 2)} 崇高石，對比 ${dstName} ${fmtFixed(dst.quote.exalted, 2)} 崇高石）。`,
          `${srcName} has near-zero exchange liquidity (${fmtFixed(rawVol, 4)} Div vol) with a stale quote (${fmtFixed(rawSrc, 2)} Ex vs ${dstName} ${fmtFixed(dst.quote.exalted, 2)} Ex).`,
        )));
      }
    }
    if (!(src?.quote && dst?.quote)) continue;
    const sv = src.volumeDivine ?? 0, dv = dst.volumeDivine ?? 0;
    if (!meetsVolumeFloor(minVol, src.volumeDivine, dst.volumeDivine)) continue;
    const cost = stack * src.quote.exalted;
    const outEx = dst.quote.exalted;
    const prof = outEx - cost;
    const roi = cost > 0 ? (outEx / cost - 1) * 100 : 0;
    if (roi >= minRoi && prof > 5) {
      const gold = estimateLegGold(src.id, stack, src.quote.exalted) + sellProceedsGold(outEx, divEx, chaosEx, dst.maxVolumeCurrency);
      opps.push(opp({
        id: `stack_combine:${src.id}`,
        title: t(`整疊組裝：${stack} 個 ${src.name} -> 1 個 ${dst.name}`, `Bulk Stack Assembly: ${stack}x ${src.name} -> 1x ${dst.name}`),
        mechanism: 'fragment_set_assembly', executableInHideout: true, isDeterministic: true,
        inputs: [`${stack}x ${src.name} (${fmtFixed(src.quote.exalted, 2)} Ex ea = ${fmtFixed(cost, 1)} Ex)`],
        outputs: [`1x ${dst.name} (${fmtFixed(outEx, 1)} Ex = ${fmtFixed(outEx / divEx, 2)} Div)`],
        inputCostExalted: pyRound(cost, 2), outputValueExalted: pyRound(outEx, 2), grossProfitExalted: pyRound(prof, 2), grossProfitDivine: pyRound(prof / divEx, 4),
        roiPct: pyRound(roi, 2), unitsTradedPerCycle: stack + 1, goldPerCycleEst: gold, profitExPer10kGold: computeProfitPer10kGold(prof, gold),
        minLegVolumeDivine: pyRound(Math.min(sv, dv), 2), primaryDenomination: dst.maxVolumeCurrency || 'divine',
        steps: [
          t(`在艾爾瓦以神聖石計價掛限價買單，收購 ${stack} 個 ${src.name}（共約 ${fmtFixed(cost / divEx, 2)} 神聖石）。`, `Post a Divine-denominated limit buy order on Alva for ${stack}x ${src.name} (~${fmtFixed(cost / divEx, 2)} Div total).`),
          t(`在背包把 ${stack} 個 ${src.name} 疊滿（若自動合成卡住就拆成 299+1 再疊回）以形成 1 個 ${dst.name}。`, `Stack ${stack}x ${src.name} in inventory (unstack/restack 299+1 if auto-combine pauses) to form 1x ${dst.name}.`),
          t(`在艾爾瓦以約 ${fmtFixed(outEx / divEx, 2)} 神聖石賣出 1 個 ${dst.name}（${fmtFixed(dv, 1)} 神聖石量）。`, `Sell 1x ${dst.name} on Alva for ~${fmtFixed(outEx / divEx, 2)} Div (${fmtFixed(dv, 1)} Div vol).`),
        ],
        riskNotes: [t(`搬動 ${stack} 個碎片，每組一個 ${dst.name} 約燒 ${fmtThousands(gold)} 金幣；用神聖石而非崇高石收購碎片，避免第二段高單位數的金幣費。`,
          `Moving ${stack} splinters burns ~${fmtThousands(gold)} Gold per assembled ${dst.name}; buy splinters in Divine rather than Exalted to avoid a second high-unit Gold leg.`)],
      }));
    }
  }
  return [opps, traps];
}

// ---------------------------------------------------------------------------------------------
// Compounding ladder

export function buildCompoundingLadder(
  opportunities: readonly ArbitrageOpportunity[],
  o: { startingExalted: number; goldBudget: number; targetDivine: number; divineExalted: number; chaosExalted: number; league: string; deterministicOnly?: boolean; maxRungs?: number },
): CompoundingLadderReport {
  if (!(o.startingExalted > 0)) throw new Error('starting_exalted must be > 0');
  if (!(o.goldBudget >= 0)) throw new Error('gold_budget must be >= 0');
  if (!(o.targetDivine > 0)) throw new Error('target_divine must be > 0');
  if (!positiveRate(o.divineExalted)) throw new Error('divine_exalted must be finite and positive');
  const divEx = o.divineExalted;
  const chaosEx = o.chaosExalted;
  const targetEx = o.targetDivine * divEx;
  const maxRungs = o.maxRungs ?? 10;
  const goldBudget = Math.trunc(o.goldBudget);
  const byId = new Map<string, ArbitrageOpportunity>();
  for (const op of opportunities) {
    if (!op.executableInHideout || op.grossProfitExalted <= 0) continue;
    if (o.deterministicOnly && !op.isDeterministic) continue;
    byId.set(op.id, op);
  }
  const all = [...byId.values()].sort((a, b) => a.inputCostExalted - b.inputCostExalted);
  const skipped: Text[] = [];
  const exGold = estimateLegGold('exalted', divEx, 1) + estimateLegGold('divine', 1, divEx);
  const burnPct = fmtFixed((exGold / Math.max(1, goldBudget)) * 100, 0);
  skipped.push(t(
    `已排除 1 神聖石 <-> ${fmtFixed(divEx, 0)} 崇高石的來回（每輪約 ${fmtThousands(exGold)} 金幣，一次來回就燒掉總金幣預算的 ${burnPct}%）。`,
    `Blocked 1 Divine <-> ${fmtFixed(divEx, 0)} Exalted churn (~${fmtThousands(exGold)} Gold/cycle burns ${burnPct}% of total Gold budget per round-trip).`,
  ));
  for (const un of all.filter(x => x.inputCostExalted > o.startingExalted * 2).sort((a, b) => b.inputCostExalted - a.inputCostExalted).slice(0, 3)) {
    skipped.push(t(
      `起始時延後「${un.title.zh}」：需要 ${fmtFixed(un.inputCostExalted, 0)} 崇高石（${fmtFixed(un.inputCostExalted / divEx, 2)} 神聖石）> 起始的 ${fmtFixed(o.startingExalted, 0)} 崇高石。`,
      `Deferred ${un.title.en} at t=0: requires ${fmtFixed(un.inputCostExalted, 0)} Ex (${fmtFixed(un.inputCostExalted / divEx, 2)} Div) > starting ${fmtFixed(o.startingExalted, 0)} Ex.`,
    ));
  }
  const maxCycles = (op: ArbitrageOpportunity): number => {
    const volEx = Math.max(op.minLegVolumeDivine * divEx, op.inputCostExalted * 4);
    return Math.max(3, Math.min(40, Math.ceil((volEx * 0.45) / Math.max(1, op.inputCostExalted))));
  };
  const minMult = (op: ArbitrageOpportunity): number => op.isDeterministic ? 1 : 1.35;
  const utility = (op: ArbitrageOpportunity, bank: number, remGold: number, remNeed: number): number => {
    if (bank + 1e-6 < minMult(op) * op.inputCostExalted) return -1;
    const req = Math.max(25, (remNeed / Math.max(1, remGold)) * 10_000);
    const liq = Math.min(1, Math.log10(Math.max(1.4, op.minLegVolumeDivine + 1)) / 1.3);
    const det = op.isDeterministic ? 1.15 : 0.9;
    const goldFactor = Math.min(2.5, (op.profitExPer10kGold / req) ** 1.35);
    const gf = Number.isNaN(goldFactor) ? 0.01 : goldFactor;
    return (op.grossProfitExalted * 0.55 + op.profitExPer10kGold * 0.45) * Math.max(0.3, liq) * det * Math.max(0.01, gf);
  };
  let cur = o.startingExalted;
  let remGold = goldBudget;
  const exhausted = new Set<string>();
  const rungs: CompoundingRung[] = [];
  const maxBy = (xs: ArbitrageOpportunity[], f: (x: ArbitrageOpportunity) => number) => Math.max(...xs.map(f));
  while (cur + 1e-6 < targetEx && remGold > 0 && rungs.length < maxRungs) {
    const need = targetEx - cur;
    const reqEff = (need / Math.max(1, remGold)) * 10_000;
    let affordable = all.filter(x => !exhausted.has(x.id) && x.inputCostExalted <= cur + 1e-6 && x.goldPerCycleEst <= remGold && utility(x, cur, remGold, need) > 0);
    if (!affordable.length || maxBy(affordable, x => x.profitExPer10kGold) < 0.35 * reqEff) {
      const allAff = all.filter(x => x.inputCostExalted <= cur + 1e-6 && x.goldPerCycleEst <= remGold && utility(x, cur, remGold, need) > 0);
      if (allAff.length && (!affordable.length || maxBy(allAff, x => x.profitExPer10kGold) > 2 * maxBy(affordable, x => x.profitExPer10kGold))) affordable = allAff;
    }
    if (!affordable.length) break;
    let chosen = affordable[0];
    let chosenU = utility(chosen, cur, remGold, need);
    for (const x of affordable.slice(1)) {
      const u = utility(x, cur, remGold, need);
      if (u > chosenU) { chosen = x; chosenU = u; }
    }
    const higher = all.filter(x => x.inputCostExalted * minMult(x) > cur + 1e-6 && x.inputCostExalted <= targetEx && x.goldPerCycleEst <= remGold
      && utility(x, Math.max(cur * 2, x.inputCostExalted * minMult(x) * 1.1), remGold, need) > chosenU * 1.2).map(x => x.inputCostExalted * minMult(x));
    const goal = higher.length ? Math.min(targetEx, ...higher) : targetEx;
    const toGoal = Math.max(1, Math.ceil((goal - cur) / chosen.grossProfitExalted));
    const goldCap = higher.length ? Math.max(chosen.goldPerCycleEst, Math.trunc(remGold * 0.4)) : remGold;
    const goldCycles = Math.max(1, Math.floor(goldCap / Math.max(1, chosen.goldPerCycleEst)));
    const cycles = Math.max(1, Math.min(toGoal, goldCycles, maxCycles(chosen)));
    const start = cur;
    const goldUsed = cycles * chosen.goldPerCycleEst;
    const gained = cycles * chosen.grossProfitExalted;
    cur = start + gained;
    remGold -= goldUsed;
    exhausted.add(chosen.id);
    const reached = cur >= targetEx;
    const noteEn = reached ? `reaches ${fmtFixed(o.targetDivine, 1)} Div goal!` : `unlocks next capital tier (~${fmtFixed(cur / divEx, 2)} Div bankroll).`;
    const noteZh = reached ? `達成 ${fmtFixed(o.targetDivine, 1)} 神聖石目標！` : `解鎖下一個資金層級（約 ${fmtFixed(cur / divEx, 2)} 神聖石本金）。`;
    rungs.push({
      rungIndex: rungs.length + 1, opportunityId: chosen.id, title: chosen.title, mechanism: chosen.mechanism, isDeterministic: chosen.isDeterministic,
      unitCostExalted: chosen.inputCostExalted, unitProfitExalted: chosen.grossProfitExalted, unitGoldEst: chosen.goldPerCycleEst, cyclesExecuted: cycles,
      startingBankrollExalted: pyRound(start, 2), startingBankrollDivine: pyRound(start / divEx, 4), endingBankrollExalted: pyRound(cur, 2), endingBankrollDivine: pyRound(cur / divEx, 4),
      goldSpentOnRung: goldUsed, remainingGoldAfterRung: remGold, profitExPer10kGold: chosen.profitExPer10kGold, primaryDenomination: chosen.primaryDenomination,
      steps: [...chosen.steps],
      rationale: t(
        `在 ${fmtFixed(start, 1)} 崇高石（${fmtFixed(start / divEx, 2)} 神聖石）時負擔得起，效率為每 1 萬金幣 ${fmtFixed(chosen.profitExPer10kGold, 1)} 崇高石；執行 ${cycles} 輪（+${fmtFixed(gained, 1)} 崇高石，-${fmtThousands(goldUsed)} 金幣），${noteZh}`,
        `Affordable at ${fmtFixed(start, 1)} Ex (${fmtFixed(start / divEx, 2)} Div) with ${fmtFixed(chosen.profitExPer10kGold, 1)} Ex / 10k Gold efficiency; ${cycles}x cycles (+${fmtFixed(gained, 1)} Ex, -${fmtThousands(goldUsed)} Gold) ${noteEn}`,
      ),
    });
  }
  const reached = cur + 1e-6 >= targetEx;
  let extraGold = 0;
  if (!reached && all.length) {
    const aff = all.filter(x => x.inputCostExalted <= cur);
    const bestEff = aff.length ? Math.max(...aff.map(x => x.profitExPer10kGold)) : 500;
    const shortfall = Math.max(0, targetEx - cur);
    extraGold = Math.max(0, Math.ceil((shortfall / Math.max(1, bestEff)) * 10_000) - remGold);
  }
  const spent = goldBudget - remGold;
  const notes: Text[] = [
    t(
      `把 ${fmtFixed(o.startingExalted, 0)} 崇高石（${fmtFixed(o.startingExalted / divEx, 2)} 神聖石）滾到 ${fmtFixed(cur, 0)} 崇高石（${fmtFixed(cur / divEx, 2)} 神聖石），共 ${rungs.length} 個藏身處階段，花費 ${fmtThousands(spent)} / ${fmtThousands(goldBudget)} 金幣（剩 ${fmtThousands(remGold)} 金幣）。`,
      `Compounded ${fmtFixed(o.startingExalted, 0)} Ex (${fmtFixed(o.startingExalted / divEx, 2)} Div) -> ${fmtFixed(cur, 0)} Ex (${fmtFixed(cur / divEx, 2)} Div) across ${rungs.length} hideout rung(s), spending ${fmtThousands(spent)} / ${fmtThousands(goldBudget)} Gold (${fmtThousands(remGold)} Gold remaining).`,
    ),
    t(
      `本金超過 1 神聖石與 6 神聖石時，把計價貨幣從崇高石 -> 混沌石（${fmtFixed(chaosEx, 1)} 崇高石）-> 神聖石（${fmtFixed(divEx, 1)} 崇高石），讓每輪金幣稅維持在約 6k–13k 以下。`,
      `Switch quote denomination from Exalted -> Chaos (${fmtFixed(chaosEx, 1)} Ex) -> Divine (${fmtFixed(divEx, 1)} Ex) as bankroll crosses 1 Div and 6 Div to keep Gold tax under ~6k–13k Gold per cycle.`,
    ),
  ];
  if (extraGold > 0) {
    notes.push(t(
      `在達到 ${fmtFixed(o.targetDivine, 1)} 神聖石前金幣就用完了：再刷約 ${fmtThousands(extraGold)} 金幣（約 1–2 張強化的 T15 換界石）來完成最後一階。`,
      `Gold budget exhausted before ${fmtFixed(o.targetDivine, 1)} Div: farm ~${fmtThousands(extraGold)} additional Gold (~1–2 juiced T15 Waystones) to finish the final rung.`,
    ));
  }
  return {
    league: o.league, divineExalted: pyRound(divEx, 4), chaosExalted: pyRound(chaosEx, 4), startingExalted: pyRound(o.startingExalted, 2),
    startingDivine: pyRound(o.startingExalted / divEx, 4), goldBudget, targetDivine: pyRound(o.targetDivine, 4), targetExalted: pyRound(targetEx, 2),
    finalBankrollExalted: pyRound(cur, 2), finalBankrollDivine: pyRound(cur / divEx, 4), totalProfitExalted: pyRound(cur - o.startingExalted, 2),
    totalProfitDivine: pyRound((cur - o.startingExalted) / divEx, 4), totalGoldSpent: spent, remainingGold: remGold, targetReached: reached,
    estimatedExtraGoldNeeded: extraGold, rungs, skippedHighCapitalOrGoldPlays: skipped, strategyNotes: notes,
  };
}

// ---------------------------------------------------------------------------------------------
// Scanner

export interface ArbitrageScanOptions {
  league?: string;
  minVolumeDivine?: number;
  minRoiPct?: number;
  maxInvestmentDivine?: number | null;
  maxGoldPerCycle?: number | null;
  includeLiveExchange?: boolean;
  exchangePairs?: ReadonlyArray<readonly [string, string]>;
  includeEncounterGated?: boolean;
  limit?: number;
  forceRefresh?: boolean;
}

export interface CompoundingLadderOptions {
  league?: string;
  minVolumeDivine?: number;
  deterministicOnly?: boolean;
  includeLiveExchange?: boolean;
  maxRungs?: number;
  forceRefresh?: boolean;
}

/** Executable Currency Exchange and conversion arbitrage scanner (patch 0.5.5). */
export class ArbitrageScanner {
  readonly economy: EconomyService;
  readonly trade2: Trade2Client | null;

  constructor(o: { economy: EconomyService; trade2?: Trade2Client | null }) {
    this.economy = o.economy;
    this.trade2 = o.trade2 ?? null;
  }

  private exchangeLookup(league: string): ExchangeLookup {
    const t2 = this.trade2;
    if (!t2) throw new Error('live exchange scan needs a Trade2Client');
    return (have, want) => t2.exchange(have, want, { league, statusOption: 'online' });
  }

  async scanLiveOrderBooksAndTriangles(o: { league?: string; pairs?: ReadonlyArray<readonly [string, string]>; minStock?: number; minVolumeDivine?: number; snap?: LeagueSnapshot } = {}) {
    const league = o.league ?? this.economy.defaultLeague;
    const snap = o.snap ?? await this.economy.ensureSnapshot(league);
    return scanLiveOrderBooksAndTriangles(this.exchangeLookup(league), snap, o);
  }

  async scan(o: ArbitrageScanOptions = {}): Promise<ArbitrageScanReport> {
    const league = o.league ?? this.economy.defaultLeague;
    const minVol = o.minVolumeDivine ?? 2;
    const minRoi = o.minRoiPct ?? 5;
    const maxInv = o.maxInvestmentDivine ?? null;
    const maxGold = o.maxGoldPerCycle ?? null;
    const pairs = o.exchangePairs ?? DEFAULT_EXCHANGE_TRIANGLE_PAIRS;
    const gated = o.includeEncounterGated ?? true;
    const snap = await this.economy.ensureSnapshot(league, o.forceRefresh ?? false);
    const rates = snap.rates;
    const divEx = divineExaltedOf(snap);
    const maxCost = maxInv !== null ? maxInv * divEx : null;
    const divEntry = snap.entriesById.get('divine');
    const scoutDiv = divEntry && positiveRate(divEntry.scoutExalted) ? divEntry.scoutExalted : rates.divineExalted;
    const all: ArbitrageOpportunity[] = [];
    const books: OrderBookQuote[] = [];
    const traps: ArbitrageTrapWarning[] = [];
    if ((o.includeLiveExchange ?? true) && pairs.length && this.trade2) {
      const [q, ops, tr] = await scanLiveOrderBooksAndTriangles(this.exchangeLookup(league), snap, { pairs, minVolumeDivine: minVol });
      books.push(...q); all.push(...ops); traps.push(...tr);
    }
    const lowCap = maxInv !== null && maxInv < 3;
    const [mm, mmT] = scanAlvaSpreadMaking(snap, { minVolumeDivine: lowCap ? Math.max(8, minVol) : Math.max(25, minVol), includeLowCapital: lowCap });
    all.push(...mm); traps.push(...mmT);
    const [conv, convT] = scanDeterministicConversions(snap, { minVolumeDivine: minVol, minRoiPct: minRoi, includeEncounterGated: gated });
    all.push(...conv); traps.push(...convT);
    const [frag, fragT] = scanFragmentAndSplinterSets(snap, { minVolumeDivine: minVol, minRoiPct: minRoi });
    all.push(...frag); traps.push(...fragT);
    const filtered = all.filter(x => x.roiPct >= minRoi && x.grossProfitExalted > 0 && (minVol <= 0 || x.minLegVolumeDivine >= minVol)
      && (gated || x.executableInHideout) && (maxCost === null || x.inputCostExalted <= maxCost + 1e-6) && (maxGold === null || x.goldPerCycleEst <= maxGold));
    const rank = (x: ArbitrageOpportunity): [number, number] => {
      const tier = x.executableInHideout && x.isDeterministic ? 2 : x.executableInHideout ? 1 : 0;
      const effVol = Math.max(x.minLegVolumeDivine, x.minLegUnitsTraded * 0.25);
      const liq = Math.min(1, Math.log10(Math.max(1.2, effVol + 1)) / 1.3);
      const bonus = Math.min(x.grossProfitExalted, x.profitExPer10kGold * 0.5);
      return [tier, pyRound((x.grossProfitExalted * 0.7 + bonus * 0.3) * Math.max(0.25, liq), 4)];
    };
    const ranked = filtered.map((x, i) => [x, rank(x), i] as const)
      .sort((a, b) => b[1][0] - a[1][0] || b[1][1] - a[1][1] || a[2] - b[2]).map(([x]) => x);
    const flipGold = estimateLegGold('exalted', divEx, 1) + estimateLegGold('divine', 1, divEx);
    const rules: Text[] = [
      t(
        `高價物品用神聖石或混沌石計價與成交（1 神聖石 = ${fmtFixed(divEx, 1)} 崇高石 = ${fmtFixed(rates.chaosPerDivine, 2)} 混沌石），不要用整疊崇高石：1 神聖石 <-> ${Math.round(divEx)} 崇高石的來回約燒 ${fmtThousands(flipGold)} 金幣，而 1–3 個單位的預兆／鑰匙／完美符文交易總共只要約 2,000–5,000 金幣。`,
        `Price and execute high-value flips in Divine or Chaos (1 Div = ${fmtFixed(divEx, 1)} Ex = ${fmtFixed(rates.chaosPerDivine, 2)} Chaos), NOT Exalted stacks: flipping 1 Div <-> ${Math.round(divEx)} Ex burns ~${fmtThousands(flipGold)} Gold per round-trip, whereas 1-to-3 unit Omen/Key/Perfect-Rune trades cost ~2,000–5,000 Gold total.`,
      ),
      t(
        '不要在沒對照艾爾瓦遊戲內通貨交易所的情況下吃公開 trade2 兌換的單：PoE2 99% 以上的通貨成交量在艾爾瓦，公開倉庫兌換掛單稀少，且充斥鯊魚價差（例如每神聖石買 100／賣 480 崇高石）與誤標價。',
        "Avoid public /api/trade2/exchange taker orders without comparing against Alva's in-game Currency Exchange: 99%+ of PoE2 currency volume sits on Alva, while public stash-tab exchange offers are thin and dominated by shark spreads (e.g. 100 Ex bid / 480 Ex ask per Divine) and misclick tags.",
      ),
      t(
        '用大師級符文升級高階符文時，把萃取石的成本攤到 2 插槽（或 3 插槽）的垃圾底材上：萃取石會一次取回所有鑲嵌的完美符文，並摧毀這件拋棄式物品。',
        'Amortize Orb of Extraction across 2-socket (or 3-socket) trash bases when upgrading Greater Runes with Masterwork Runes: Orb of Extraction retrieves ALL socketed Perfect Runes simultaneously while destroying the disposable host item.',
      ),
      t(
        '投入資金前，確認輸入與輸出兩端都有實際的 poe2scout 成交深度（≥ 2–5 神聖石）；沒有量的物品報價常是單一掛單的離群值（例如 414 崇高石的蛻變碎片）。',
        'Require real poe2scout market depth (>= 2–5 Div) on BOTH input and output legs before committing capital; zero-volume items fall back to single-listing outliers (e.g. 414 Ex Transmutation Shards).',
      ),
    ];
    return {
      league, divineExalted: pyRound(rates.divineExalted, 4), chaosExalted: pyRound(rates.chaosExalted, 4), chaosPerDivine: pyRound(rates.chaosPerDivine, 4),
      scoutDivineExalted: pyRound(scoutDiv, 4), maxInvestmentDivine: maxInv, maxGoldPerCycle: maxGold,
      opportunities: ranked.slice(0, Math.max(1, o.limit ?? 25)), orderBooks: books, trapWarnings: deduplicateTraps(traps), executionRules: rules,
    };
  }

  /** Chain affordable hideout plays from a small bankroll up to `targetDivine` within a Gold budget. */
  async buildCompoundingLadder(startingExalted: number, goldBudget: number, targetDivine: number, o: CompoundingLadderOptions = {}): Promise<CompoundingLadderReport> {
    if (!(startingExalted > 0)) throw new Error('starting_exalted must be > 0');
    if (!(goldBudget >= 0)) throw new Error('gold_budget must be >= 0');
    if (!(targetDivine > 0)) throw new Error('target_divine must be > 0');
    const league = o.league ?? this.economy.defaultLeague;
    const minVol = o.minVolumeDivine ?? 0.8;
    const snap = await this.economy.ensureSnapshot(league, o.forceRefresh ?? false);
    const divEx = divineExaltedOf(snap);
    const full = await this.scan({ league, minVolumeDivine: minVol, minRoiPct: 4, includeLiveExchange: o.includeLiveExchange ?? false, includeEncounterGated: false, limit: 200 });
    const [micro] = scanAlvaSpreadMaking(snap, { minVolumeDivine: Math.max(5, minVol), includeLowCapital: true });
    return buildCompoundingLadder([...full.opportunities, ...micro], {
      startingExalted, goldBudget, targetDivine, divineExalted: divEx, chaosExalted: snap.rates.chaosExalted, league,
      deterministicOnly: o.deterministicOnly, maxRungs: o.maxRungs,
    });
  }
}
