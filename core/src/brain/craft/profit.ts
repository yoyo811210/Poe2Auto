// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
// Crafting profit / ROI / tail-risk scanner (profit.py + profit_pricing.py). Live Trade2 /
// economy lookups are not done here: pass `marketQuote` to price base and exit items from the
// economy module, otherwise each recipe's reference benchmark price is used.
import { CraftError, WEIGHTS_INFO, actionLabelBi, bi, nameBi, pct, round } from './text.ts';
import { normKey } from './catalog.ts';
import { CraftingPlanner, DEFAULT_LEAGUE, percentile, sharedPoolEngine } from './planner.ts';
import { PriceBook, getReferenceCraftingPrices } from './prices.ts';
import { Rng } from './rng.ts';
import { CraftingState, makeMod, modFromEntry, withFractured } from './types.ts';
import { defaultCuratedRecipes } from './profitSpecs.ts';
import type { ModPoolEngine } from './pool.ts';
import type { PriceInput } from './prices.ts';
import type { Bi, WeightsInfo } from './text.ts';
import type { BudgetTier, CraftRecipeSpec, MarketQuerySpec } from './profitSpecs.ts';
import type { AffixSide, CraftingMod, ModEntry } from './types.ts';

export const TIER_ORDER_CHAINS: ReadonlyArray<readonly string[]> = [
  ['Orb of Transmutation', 'Greater Orb of Transmutation', 'Perfect Orb of Transmutation'],
  ['Orb of Augmentation', 'Greater Orb of Augmentation', 'Perfect Orb of Augmentation'],
  ['Regal Orb', 'Greater Regal Orb', 'Perfect Regal Orb'],
  ['Exalted Orb', 'Greater Exalted Orb', 'Perfect Exalted Orb'],
  ['Chaos Orb', 'Greater Chaos Orb', 'Perfect Chaos Orb'],
];

export function classifyBudgetTier(costDivine: number): BudgetTier {
  if (costDivine < 5) return 'low';
  if (costDivine < 40) return 'mid';
  return 'high';
}

export interface MarketQuoteSummary {
  source: 'live_trade2_securable' | 'economy_service' | 'reference_benchmark' | 'caller_quote';
  selectedPriceEx: number;
  securableMinEx: number | null;
  securableP10Ex: number | null;
  securableMedianEx: number | null;
  overallMinEx: number | null;
  totalActiveListings: number;
  securableCountFetched: number;
  tradeUrl: string | null;
  fixerWarnings: Bi[];
}

/** What a caller-supplied market lookup returns for a base or exit item. */
export interface MarketQuoteInput {
  priceEx: number;
  /** Active listings (liquidity); defaults to the spec's fallback liquidity count. */
  listings?: number;
  source?: MarketQuoteSummary['source'];
  tradeUrl?: string | null;
}

export type MarketQuoteFn = (spec: MarketQuerySpec, isExit: boolean) => MarketQuoteInput | null | undefined;

export interface RecipeExecutionStep {
  stepIndex: number;
  stageKind: string;
  action: string;
  actionText: Bi;
  /** poe2brain's English playbook instruction. */
  instruction: string;
  stepUnitCostEx: number;
  stepHitProbability: number;
  expectedStageCostEx: number;
  onMiss: string;
}

export interface CraftProfitEvaluation {
  rank: number;
  recipeId: string;
  name: string;
  budgetTier: BudgetTier;
  effectiveBudgetTier: BudgetTier;
  archetype: string;
  baseType: string;
  baseTypeText: Bi;
  ilvl: number;
  league: string;
  divineRateEx: number;
  unitBaseCostEx: number;
  expectedBasesUsed: number;
  baseCostEx: number;
  expectedCraftCostEx: number;
  expectedCostExalted: number;
  expectedCostDivine: number;
  p50Ex: number;
  p80Ex: number;
  p95Ex: number;
  p80DrawdownEx: number;
  p80OverrunEx: number;
  p80ProfitEx: number;
  exitPriceEx: number;
  exitPriceDivine: number;
  expectedProfitEx: number;
  profitDivine: number;
  expectedRoiPct: number;
  successProbabilityPerBase: number;
  breakevenHitRate: number;
  riskAdjustedScoreEx: number;
  competitionLevel: 'low' | 'medium' | 'high';
  nicheScore: number;
  marginTier: 'high_margin' | 'solid' | 'thin' | 'negative';
  baseMarketQuote: MarketQuoteSummary;
  exitMarketQuote: MarketQuoteSummary;
  plannerNaiveCostEx: number | null;
  executionSteps: RecipeExecutionStep[];
  warnings: Bi[];
}

export interface CraftProfitScanReport {
  league: string;
  divineRateEx: number;
  chaosRateEx: number;
  priceSource: string;
  liveTradeQueriesUsed: number;
  totalRecipesEvaluated: number;
  profitableCount: number;
  topOverall: CraftProfitEvaluation[];
  topByTier: Record<BudgetTier, CraftProfitEvaluation[]>;
  evaluations: CraftProfitEvaluation[];
  priceAnomaliesSanitized: string[];
  weights: WeightsInfo;
  timingMs: number;
}

/**
 * `{currency_key: exalted}` map: reference 0.5.5 prices overlaid with caller prices
 * (build_sanitized_crafting_prices without the network part; quotes are expected to be
 * liquidity-sanitised by the economy module already).
 */
export function buildSanitizedCraftingPrices(overrides?: Readonly<Record<string, number>> | null): {
  prices: Record<string, number>; divineEx: number; chaosEx: number; source: string; anomalies: string[];
} {
  const prices: Record<string, number> = {};
  for (const [k, v] of Object.entries(getReferenceCraftingPrices())) if (v > 0) prices[k] = v;
  let divineEx = prices['Divine Orb'] ?? 1;
  let chaosEx = prices['Chaos Orb'] ?? 1;
  let source = 'fallback_reference_0.5.5';
  if (overrides && Object.keys(overrides).length) {
    for (const [k, v] of Object.entries(overrides)) {
      if (v == null || !(Number(v) > 0)) {
        throw new CraftError(bi(`Invalid non-positive crafting price override for '${k}': ${v}`, `通貨價格「${k}」無效（必須為正數）：${v}`));
      }
      prices[k] = Number(v);
    }
    if ('Divine Orb' in overrides) divineEx = Number(overrides['Divine Orb']);
    if ('Chaos Orb' in overrides) chaosEx = Number(overrides['Chaos Orb']);
    source = 'custom_overrides';
  }
  return { prices, divineEx, chaosEx, source, anomalies: [] };
}

export function lookupCraftingInputPrice(engine: ModPoolEngine, pb: PriceBook, itemName: string, raw: Readonly<Record<string, number>>): number {
  const direct = raw[itemName] || raw[normKey(itemName)] || raw[itemName.toLowerCase().replace(/ /g, '-')];
  if (direct != null && direct > 0) return direct;
  try {
    const p = pb.priceOf(engine.resolveLever(itemName), true);
    if (p !== null && p > 0) return p;
  } catch (err) {
    if (!(err instanceof CraftError)) throw err;
  }
  throw new CraftError(bi(`Missing positive market quote for crafting input '${itemName}'`, `製作材料「${nameBi(itemName).zh}」缺少有效市價`));
}

function referenceQuote(spec: MarketQuerySpec): MarketQuoteSummary {
  const p = round(spec.fallbackPriceEx, 2);
  return {
    source: 'reference_benchmark', selectedPriceEx: p, securableMinEx: p, securableP10Ex: p, securableMedianEx: p, overallMinEx: p,
    totalActiveListings: spec.fallbackLiquidityCount, securableCountFetched: 0, tradeUrl: null, fixerWarnings: [],
  };
}

/** Caller market quote when given (economy module), else the recipe's reference benchmark. */
export function resolveMarketQuote(spec: MarketQuerySpec, isExit: boolean, quoteFn?: MarketQuoteFn | null): MarketQuoteSummary {
  const q = quoteFn?.(spec, isExit);
  if (q && Number.isFinite(q.priceEx) && q.priceEx > 0) {
    const p = round(q.priceEx, 2);
    const listings = q.listings ?? spec.fallbackLiquidityCount;
    const fixer: Bi[] = [];
    if (q.source === 'live_trade2_securable' && listings === 0) {
      fixer.push(bi(
        '0 active Instant Buyout (securable) listings matched on live trade2; using conservative fallback benchmark and applying illiquidity penalty.',
        '交易網站上沒有符合條件的「立即購買」刊登；改用保守參考價並套用流動性懲罰。',
      ));
    }
    return {
      source: q.source ?? 'caller_quote', selectedPriceEx: p, securableMinEx: p, securableP10Ex: p, securableMedianEx: p, overallMinEx: p,
      totalActiveListings: listings, securableCountFetched: 1, tradeUrl: q.tradeUrl ?? null, fixerWarnings: fixer,
    };
  }
  return referenceQuote(spec);
}

export function scoreRecipeEvaluation(a: {
  recipe: CraftRecipeSpec; resolvedBaseName: string; league: string; divineRateEx: number; baseQuote: MarketQuoteSummary;
  exitQuote: MarketQuoteSummary; expectedBasesUsed: number; expectedCraftCostEx: number; p50Ex: number; p80Ex: number; p95Ex: number;
  successProbPerBase: number; executionSteps: RecipeExecutionStep[]; plannerNaiveCostEx: number | null; simWarnings: Bi[];
}): CraftProfitEvaluation {
  const div = a.divineRateEx;
  const unit = a.baseQuote.selectedPriceEx;
  const baseTot = round(unit * a.expectedBasesUsed, 2);
  const craft = round(a.expectedCraftCostEx, 2);
  const totEx = round(baseTot + craft, 2);
  const totDiv = round(totEx / div, 3);
  const exitEx = round(a.exitQuote.selectedPriceEx, 2);
  const exitDiv = round(exitEx / div, 3);
  const profit = round(exitEx - baseTot - craft, 2);
  const profitDiv = round(profit / div, 3);
  const roi = totEx > 0 ? round((profit / totEx) * 100, 2) : 0;
  const p80 = round(a.p80Ex, 2);
  const overrun = round(Math.max(0, p80 - totEx), 2);
  const p80Profit = round(exitEx - p80, 2);
  const breakeven = round((totEx * a.successProbPerBase) / Math.max(exitEx, 1e-6), 6);
  const active = a.exitQuote.totalActiveListings;
  const liq = a.exitQuote.source === 'live_trade2_securable' && active === 0 ? 0.1 : Math.min(1, Math.log1p(Math.max(1, active)) / Math.log1p(12));
  const rawRisk = profit - 0.2 * overrun;
  const risk = round(rawRisk > 0 ? rawRisk * liq : rawRisk, 2);
  let comp: CraftProfitEvaluation['competitionLevel'];
  let compMult: number;
  if (active <= 5) {
    comp = 'low';
    compMult = active >= 1 ? 1.35 : 0.35;
  } else if (active <= 25) {
    comp = 'medium';
    compMult = 1;
  } else {
    comp = 'high';
    compMult = 0.7;
  }
  const margin: CraftProfitEvaluation['marginTier'] = profit <= 0 ? 'negative' : roi >= 60 ? 'high_margin' : roi >= 20 ? 'solid' : 'thin';
  const niche = round(profit > 0 ? Math.max(0, roi * compMult * liq) : 0, 2);
  const warnings: Bi[] = [...a.simWarnings, ...a.exitQuote.fixerWarnings];
  if (a.recipe.notes) warnings.push(bi(`Playbook: ${a.recipe.notes}`, `攻略：${a.recipe.notes}`));
  return {
    rank: 0, recipeId: a.recipe.recipeId, name: a.recipe.name, budgetTier: a.recipe.budgetTier, effectiveBudgetTier: classifyBudgetTier(totDiv),
    archetype: a.recipe.archetype, baseType: a.resolvedBaseName, baseTypeText: nameBi(a.resolvedBaseName), ilvl: a.recipe.ilvl, league: a.league,
    divineRateEx: round(div, 2), unitBaseCostEx: round(unit, 2), expectedBasesUsed: round(a.expectedBasesUsed, 3), baseCostEx: baseTot,
    expectedCraftCostEx: craft, expectedCostExalted: totEx, expectedCostDivine: totDiv, p50Ex: round(a.p50Ex, 2), p80Ex: p80,
    p95Ex: round(a.p95Ex, 2), p80DrawdownEx: p80, p80OverrunEx: overrun, p80ProfitEx: p80Profit, exitPriceEx: exitEx, exitPriceDivine: exitDiv,
    expectedProfitEx: profit, profitDivine: profitDiv, expectedRoiPct: roi, successProbabilityPerBase: round(a.successProbPerBase, 6),
    breakevenHitRate: breakeven, riskAdjustedScoreEx: risk, competitionLevel: comp, nicheScore: niche, marginTier: margin,
    baseMarketQuote: a.baseQuote, exitMarketQuote: a.exitQuote,
    plannerNaiveCostEx: a.plannerNaiveCostEx !== null ? round(a.plannerNaiveCostEx, 2) : null, executionSteps: a.executionSteps, warnings,
  };
}

type Compiled =
  | { kind: 'magic_any'; c1: number }
  | { kind: 'magic_target'; c1: number; p1: number; useAug: boolean; c2: number; pOpen: number; p2: number }
  | { kind: 'fixed' | 'pad'; cost: number }
  | { kind: 'fracture'; cost: number; p: number }
  | { kind: 'swap'; cost: number; p: number; collat: number }
  | { kind: 'desecrate'; cost: number; p: number; resetCost: number }
  | { kind: 'chance'; cost: number; p: number };

interface SimResult {
  bases: number; craft: number; p50: number; p80: number; p95: number; pBase: number; steps: RecipeExecutionStep[];
  naive: number | null; warnings: Bi[];
}

const filler = (id: string, side: AffixSide, tier: number, text: string): CraftingMod =>
  makeMod({ modId: id, modType: id, familyId: id, families: [id], affixSide: side, displayTier: tier, requiredLevel: 1, statText: text });

export interface EvaluateRecipeOptions {
  league?: string;
  /** Currency prices in exalted (name -> price); defaults to the reference table. */
  prices?: Readonly<Record<string, number>> | null;
  divineRateEx?: number | null;
  marketQuote?: MarketQuoteFn | null;
  nSims?: number;
  seed?: number;
  includePlannerDiagnostic?: boolean;
}

export interface ScanOptions {
  recipes?: readonly CraftRecipeSpec[] | null;
  league?: string;
  budgetTier?: BudgetTier | null;
  maxBudgetDivine?: number | null;
  /** Live currency prices in exalted; a function is sampled on the reference keys. */
  prices?: PriceInput | null;
  marketQuote?: MarketQuoteFn | null;
  nSims?: number;
  seed?: number;
  includePlannerDiagnostic?: boolean;
}

/** PoE2 Patch 0.5.5 crafting profit, ROI, tail-risk and liquidity scanner. */
export class CraftProfitScanner {
  engine: ModPoolEngine;
  planner: CraftingPlanner;

  constructor(opts: { engine?: ModPoolEngine; planner?: CraftingPlanner } = {}) {
    this.engine = opts.engine ?? opts.planner?.engine ?? sharedPoolEngine();
    this.planner = opts.planner ?? new CraftingPlanner(this.engine);
  }

  defaultRecipes(): CraftRecipeSpec[] {
    return defaultCuratedRecipes();
  }

  private step(idx: number, kind: string, action: string, actionText: Bi, instruction: string, unit: number, p: number, exp: number, onMiss: string): RecipeExecutionStep {
    return { stepIndex: idx, stageKind: kind, action, actionText, instruction, stepUnitCostEx: unit, stepHitProbability: p, expectedStageCostEx: exp, onMiss };
  }

  simulateRecipe(recipe: CraftRecipeSpec, pb: PriceBook, raw: Readonly<Record<string, number>>, unitBase: number, league: string, nSims: number, seed: number, diag: boolean): SimResult {
    const warnings: Bi[] = [];
    const engine = this.engine;
    const base = engine.resolveBase(recipe.baseType);

    if (!recipe.stages.length && recipe.targetMods.length) {
      const plan = this.planner.planCraft(base.name, recipe.ilvl, recipe.targetMods, { prices: raw, baseCostEx: unitBase, league, nSims, seed });
      const pBase = Math.max(1e-6, plan.successProbabilityPerBase || 1);
      const expBases = 1 / pBase;
      const totExp = plan.expectedCostExalted;
      const baseTot = Math.min(totExp, unitBase * expBases);
      const craftOnly = Math.max(0, totExp - baseTot);
      const effBases = unitBase > 0 ? baseTot / unitBase : expBases;
      const steps = plan.policySteps.map(s => this.step(
        s.stepIndex, 'planner', s.recommendedAction.en, s.recommendedAction, `When ${s.whenState.en}: apply ${s.recommendedAction.en}`,
        s.stepCostExalted, s.transitionProbability, round(s.stepCostExalted / Math.max(1e-6, s.transitionProbability), 2), s.onMiss,
      ));
      return { bases: effBases, craft: craftOnly, p50: plan.p50CostExalted, p80: plan.p80CostExalted, p95: plan.p95CostExalted, pBase, steps, naive: totExp, warnings: [...plan.warnings] };
    }

    let naive: number | null = null;
    if (diag && recipe.stages.length) {
      const s0 = recipe.stages[0];
      if (s0.kind === 'magic_opener' && typeof s0.targetMod === 'string' && !s0.acceptAnyRoll) {
        try {
          naive = this.planner.planCraft(base.name, recipe.ilvl, [s0.targetMod], { prices: raw, baseCostEx: unitBase, league, nSims: 400, seed }).expectedCostExalted;
        } catch {
          naive = null;
        }
      }
    }

    const probe = new CraftingState({ base, ilvl: recipe.ilvl, rarity: recipe.startingRarity });
    const prot = new Set<string>();
    const steps: RecipeExecutionStep[] = [];
    const compiled: Compiled[] = [];
    const resolveOmens = (names: readonly string[]) => names.map(o => engine.resolveLever(o));
    const unpriced = (what: string): CraftError => new CraftError(bi(`Unpriced ${what}`, `缺少價格：${what}`));
    const fail = (en: string): CraftError => new CraftError(bi(en, en));

    recipe.stages.forEach((stg, i) => {
      const idx = i + 1;
      switch (stg.kind) {
        case 'magic_opener': {
          const lv1 = engine.resolveLever(stg.lever!);
          const c1 = pb.actionCost(lv1, []);
          if (c1 === null) throw unpriced(`lever '${stg.lever}'`);
          if (stg.acceptAnyRoll || stg.targetMod === null) {
            steps.push(this.step(idx, stg.kind, lv1.name, nameBi(lv1.name), stg.description, round(c1, 3), 1, round(c1, 2), 'none (deterministic state advance)'));
            probe.rarity = 'magic';
            probe.mods.push(filler(`__opener_${idx}__`, 'prefix', 7, 'Disposable Magic Prefix'));
            compiled.push({ kind: 'magic_any', c1 });
            return;
          }
          const spec = engine.resolveTarget(base.poe2dbSlug, stg.targetMod, recipe.ilvl);
          const tIds = new Set(spec.matchingModIds);
          const ev1 = engine.evaluateAction(probe, tIds, lv1.name);
          if (ev1.hitProbability <= 0) {
            throw fail(`Stage ${idx} (${lv1.name}) has 0.0% hit probability for ${spec.label} on ${base.name} ilvl ${recipe.ilvl} (${ev1.notes.en}).`);
          }
          const p1 = ev1.hitProbability;
          const elig1 = engine.eligiblePool(probe, { sourcePool: 'normal', targetRarity: 'magic', minModLevel: lv1.minModLevelFloor || 1 });
          let tot1 = 0;
          let oppMiss = 0;
          const opp: AffixSide = spec.affixSide === 'suffix' ? 'prefix' : 'suffix';
          for (const [m, w] of elig1) {
            tot1 += w;
            if (m.affixSide === opp && !tIds.has(m.modId)) oppMiss += w;
          }
          const pOpen = tot1 > 0 ? oppMiss / tot1 : 0;
          let useAug = false;
          let c2 = 0;
          let p2 = 0;
          let lv2Name = '';
          if (stg.secondaryLever) {
            const lv2 = engine.resolveLever(stg.secondaryLever);
            const c2raw = pb.actionCost(lv2, []);
            if (c2raw !== null) {
              const tmp = new CraftingState({ base, ilvl: recipe.ilvl, rarity: 'magic', mods: [filler('__opp__', opp, 8, 'opp')] });
              const ev2 = engine.evaluateAction(tmp, tIds, lv2.name);
              if (ev2.hitProbability > 0) {
                const freshEff = (unitBase + c1) / p1;
                const augEff = c2raw / ev2.hitProbability;
                if (augEff < freshEff * 1.15) {
                  useAug = true;
                  c2 = c2raw;
                  p2 = ev2.hitProbability;
                  lv2Name = lv2.name;
                }
              }
            }
          }
          const pComb = useAug ? p1 + pOpen * p2 : p1;
          const meanOrb = c1 + (useAug ? pOpen * c2 : 0);
          const act = lv1.name + (useAug ? ` -> (if open side) ${lv2Name}` : '');
          const actBi = useAug
            ? { en: act, zh: `${nameBi(lv1.name).zh} →（若另一側仍有空位）${nameBi(lv2Name).zh}` }
            : nameBi(lv1.name);
          steps.push(this.step(idx, stg.kind, act, actBi, stg.description, round(meanOrb, 3), round(pComb, 6), round((unitBase + meanOrb) / pComb, 2), 'abandon_magic_base_and_restart'));
          const top = ev1.matchingTiers.reduce((best: ModEntry, e) => (e.weight > best.weight || (e.weight === best.weight && e.displayTier < best.displayTier) ? e : best), ev1.matchingTiers[0]);
          probe.rarity = 'magic';
          probe.mods.push(modFromEntry(top));
          prot.add(top.modId);
          compiled.push({ kind: 'magic_target', c1, p1, useAug, c2, pOpen, p2 });
          return;
        }
        case 'essence_regal': {
          const lv = engine.resolveLever(stg.lever!);
          const cost = pb.actionCost(lv, []);
          if (cost === null) throw unpriced(`essence '${stg.lever}'`);
          const forced = engine.lookupForcedModEntry(base, lv);
          if (forced === null) throw fail(`${lv.name} does not apply to ${base.name}`);
          const ev = engine.evaluateAction(probe, new Set([forced.modId]), lv.name);
          if (ev.hitProbability <= 0) throw fail(`${lv.name} failed on ${base.name}: ${ev.notes.en}`);
          probe.rarity = 'rare';
          probe.mods.push(modFromEntry(forced));
          prot.add(forced.modId);
          steps.push(this.step(idx, stg.kind, lv.name, nameBi(lv.name), `${stg.description} [${forced.statText}]`, round(cost, 3), 1, round(cost, 2), 'deterministic (100%)'));
          compiled.push({ kind: 'fixed', cost });
          return;
        }
        case 'regal_step': {
          const lv = engine.resolveLever(stg.lever!);
          const oms = resolveOmens(stg.omens);
          const cost = pb.actionCost(lv, oms);
          if (cost === null) throw unpriced(`regal step '${stg.lever}'`);
          const side: AffixSide = oms.find(o => o.omenSideConstraint)?.omenSideConstraint ?? (probe.prefixCount <= probe.suffixCount ? 'prefix' : 'suffix');
          probe.rarity = 'rare';
          probe.mods.push(filler(`__regal_filler_${idx}__`, side, 8, `Disposable ${side} modifier`));
          const lbl = actionLabelBi(lv.name, oms.map(o => o.name));
          steps.push(this.step(idx, stg.kind, lbl.en, lbl, stg.description, round(cost, 3), 1, round(cost, 2), 'deterministic rarity upgrade'));
          compiled.push({ kind: 'fixed', cost });
          return;
        }
        case 'pad_mods': {
          let added = 0;
          let nAdded = 0;
          const parts: string[] = [];
          if (probe.rarity === 'magic') {
            const reg = engine.resolveLever('Regal Orb');
            const regOm = stg.padSide === 'prefix' ? [engine.resolveLever('Omen of Sinistral Coronation')]
              : stg.padSide === 'suffix' ? [engine.resolveLever('Omen of Dextral Coronation')] : [];
            added += pb.actionCost(reg, regOm) ?? 3.5;
            probe.rarity = 'rare';
            probe.mods.push(filler(`__pad_reg_${idx}__`, stg.padSide ?? 'prefix', 8, 'Disposable Regal filler'));
            nAdded++;
            parts.push([reg.name, ...regOm.map(o => o.name)].join(' + '));
          }
          const ex = engine.resolveLever('Exalted Orb');
          const bound = stg.padSide === null ? Math.max(stg.padCount, 4) : stg.padCount;
          for (let k = 0; k < bound; k++) {
            let om: ReturnType<typeof resolveOmens>;
            let side: AffixSide;
            if (stg.padSide === 'prefix' || stg.padSide === 'suffix') {
              const s = stg.padSide;
              const disposable = probe.mods.filter(m => m.affixSide === s && !m.fractured && !prot.has(m.modId)).length;
              const open = s === 'prefix' ? probe.hasOpenPrefix() : probe.hasOpenSuffix();
              if (disposable >= stg.padCount || !open) break;
              const otherOpen = s === 'prefix' ? probe.hasOpenSuffix() : probe.hasOpenPrefix();
              om = otherOpen ? [engine.resolveLever(s === 'prefix' ? 'Omen of Sinistral Exaltation' : 'Omen of Dextral Exaltation')] : [];
              side = s;
            } else {
              if (probe.mods.length >= 4) break;
              om = [];
              side = probe.hasOpenPrefix() ? 'prefix' : 'suffix';
            }
            added += pb.actionCost(ex, om) ?? 1;
            probe.mods.push(filler(`__pad_${idx}_${k}__`, side, 8, `Disposable ${side} filler`));
            nAdded++;
            parts.push([ex.name, ...om.map(o => o.name)].join(' + '));
          }
          if (added > 0 || nAdded) {
            const uniq = [...new Set(parts)];
            const en = uniq.join(' + ') || 'Exalted Orb';
            const zh = uniq.length ? uniq.map(p => p.split(' + ').map(n => nameBi(n).zh).join(' + ')).join(' + ') : nameBi('Exalted Orb').zh;
            steps.push(this.step(idx, stg.kind, en, { en, zh }, stg.description, round(added, 3), 1, round(added, 2), 'deterministic slot setup'));
            compiled.push({ kind: 'pad', cost: added });
          }
          return;
        }
        case 'fracture_lock': {
          const fr = engine.resolveLever('Fracturing Orb');
          const fc = pb.actionCost(fr, []);
          if (fc === null) throw unpriced('Fracturing Orb');
          const fSpec = engine.resolveTarget(base.poe2dbSlug, stg.targetMod!, recipe.ilvl);
          const fIds = fSpec.matchingModIds;
          const ev = engine.evaluateAction(probe, fIds, 'Fracturing Orb');
          if (ev.hitProbability <= 0) throw fail(`Fracturing Orb invalid at stage ${idx}: ${ev.notes.en}`);
          const mi = probe.mods.findIndex(m => fIds.has(m.modId));
          if (mi >= 0) probe.mods[mi] = withFractured(probe.mods[mi]);
          steps.push(this.step(idx, stg.kind, 'Fracturing Orb', nameBi('Fracturing Orb'), `${stg.description} (${ev.notes.en})`, round(fc, 3),
            round(ev.hitProbability, 6), round(fc / ev.hitProbability, 2), 'abandon_missed_fracture_and_restart_from_step_1'));
          compiled.push({ kind: 'fracture', cost: fc, p: ev.hitProbability });
          return;
        }
        case 'crystallisation_swap': {
          const lv = engine.resolveLever(stg.lever!);
          const oms = resolveOmens(stg.omens);
          const cost = pb.actionCost(lv, oms);
          if (cost === null) throw unpriced(`swap lever '${stg.lever}'`);
          const forced = engine.lookupForcedModEntry(base, lv);
          if (forced === null) throw fail(`${lv.name} not applicable to ${base.name}`);
          const ev = engine.evaluateAction(probe, new Set([forced.modId]), lv.name, stg.omens, prot);
          if (ev.hitProbability <= 0) throw fail(`Crystallisation swap ${lv.name} failed at stage ${idx}: ${ev.notes.en}`);
          if (ev.collateralRemoveProbability > 0) {
            const p = pct(ev.collateralRemoveProbability);
            warnings.push(bi(`Stage ${idx} (${lv.name}) carries ${p} collateral removal risk.`, `第 ${idx} 步（${nameBi(lv.name).zh}）有 ${p} 機率誤刪受保護詞綴。`));
          }
          const sideCon = oms.find(o => o.omenSideConstraint)?.omenSideConstraint ?? null;
          const ri = probe.mods.findIndex(m => !m.fractured && !prot.has(m.modId) && (sideCon === null || m.affixSide === sideCon));
          if (ri >= 0) probe.mods.splice(ri, 1);
          probe.mods.push(modFromEntry(forced));
          prot.add(forced.modId);
          const lbl = actionLabelBi(lv.name, oms.map(o => o.name));
          steps.push(this.step(idx, stg.kind, lbl.en, lbl, `${stg.description} -> ${forced.statText.replace(/\n/g, ' + ')}`, round(cost, 3),
            round(ev.hitProbability, 6), round(cost / ev.hitProbability, 2), ev.hitProbability >= 0.9999 ? 'deterministic (100%)' : 'restart_if_protected_removed'));
          compiled.push({ kind: 'swap', cost, p: ev.hitProbability, collat: ev.collateralRemoveProbability });
          return;
        }
        case 'desecration_unveil': {
          const lv = engine.resolveLever(stg.lever!);
          const oms = resolveOmens(stg.omens);
          const cost = pb.actionCost(lv, oms);
          if (cost === null) throw unpriced(`bone/omen at stage ${idx}`);
          const dSpec = engine.resolveTarget(base.poe2dbSlug, stg.targetMod!, recipe.ilvl);
          const ev = engine.evaluateAction(probe, dSpec.matchingModIds, lv.name, stg.omens, prot);
          if (ev.hitProbability <= 0) throw fail(`Desecration stage ${idx} hit_prob=0: ${ev.notes.en}`);
          let reset = 0;
          if (ev.hitProbability < 0.9999 && stg.resetWithOmenOfLight) {
            const rc = pb.actionCost(engine.resolveLever('Orb of Annulment'), [engine.resolveLever('Omen of Light')]);
            if (rc === null) throw unpriced('Omen of Light + Orb of Annulment');
            reset = rc;
          }
          const p = ev.hitProbability;
          const exp = cost + ((1 - p) / p) * (cost + reset);
          const top = ev.matchingTiers[0];
          probe.mods.push(modFromEntry(top, { isDesecrated: true }));
          prot.add(top.modId);
          const lbl = actionLabelBi(lv.name, oms.map(o => o.name));
          steps.push(this.step(idx, stg.kind, lbl.en, lbl, `${stg.description} [${top.statText.replace(/\n/g, ' / ')}]`, round(cost, 3), round(p, 6),
            round(exp, 2), p >= 0.9999 ? 'deterministic (100% 3-choice unveil)' : 'Orb of Annulment + Omen of Light (100% safe reset) & repeat'));
          compiled.push({ kind: 'desecrate', cost, p, resetCost: reset });
          return;
        }
        case 'targeted_slam': {
          const lv = engine.resolveLever(stg.lever!);
          const oms = resolveOmens(stg.omens);
          const cost = pb.actionCost(lv, oms);
          if (cost === null) throw unpriced(`slam lever '${stg.lever}'`);
          const lbl = actionLabelBi(lv.name, oms.map(o => o.name));
          if (stg.acceptAnyRoll || stg.targetMod === null) {
            steps.push(this.step(idx, stg.kind, lbl.en, lbl, stg.description, round(cost, 3), 1, round(cost, 2), 'single high-floor value slam'));
          } else {
            const sSpec = engine.resolveTarget(base.poe2dbSlug, stg.targetMod, recipe.ilvl);
            const ev = engine.evaluateAction(probe, sSpec.matchingModIds, lv.name, stg.omens, prot);
            const ps = ev.hitProbability > 0 ? Math.max(0.05, ev.hitProbability) : 1;
            steps.push(this.step(idx, stg.kind, lbl.en, lbl, `${stg.description} (T3+ hit=${pct(ev.hitProbability)})`, round(cost, 3), round(ps, 6),
              round(cost, 2), 'keep_rolled_tier_or_whittle'));
            if (ev.matchingTiers.length) probe.mods.push(modFromEntry(ev.matchingTiers[0]));
          }
          compiled.push({ kind: 'fixed', cost });
          return;
        }
        case 'chance_unique': {
          let c = lookupCraftingInputPrice(engine, pb, stg.lever!, raw);
          for (const o of stg.omens) c += lookupCraftingInputPrice(engine, pb, o, raw);
          const p = stg.fixedProbability || 0.0005;
          const lbl = actionLabelBi(stg.lever!, stg.omens);
          steps.push(this.step(idx, stg.kind, lbl.en, lbl, stg.description, round(c, 3), round(p, 6), round((unitBase + c) / p, 2), 'base_destroyed_buy_fresh_normal_base'));
          compiled.push({ kind: 'chance', cost: c, p });
          return;
        }
        case 'runeforge_recipe': {
          const c = lookupCraftingInputPrice(engine, pb, stg.lever!, raw);
          const p = stg.runeforgeVariantProb;
          const en = `Verisium Anvil + ${stg.lever}`;
          steps.push(this.step(idx, stg.kind, en, { en, zh: `Verisium Anvil + ${nameBi(stg.lever!).zh}` }, stg.description, round(c, 3), round(p, 6),
            round((unitBase + c) / p, 2), 'sell_other_runemastered_variant_or_re_anvil_fresh_base'));
          compiled.push({ kind: 'chance', cost: c, p });
          return;
        }
        case 'planner':
          return;
      }
    });
    steps.forEach((s, i) => (s.stepIndex = i + 1));

    const rng = new Rng(seed);
    const tot: number[] = [];
    let sumCraft = 0;
    let sumBases = 0;
    for (let n = 0; n < nSims; n++) {
      let bases = 0;
      let orb = 0;
      for (;;) {
        bases += 1;
        let restarted = false;
        for (const cs of compiled) {
          if (cs.kind === 'magic_any') orb += cs.c1;
          else if (cs.kind === 'magic_target') {
            const { p1, useAug, pOpen, p2 } = cs;
            const pComb = p1 + (useAug ? pOpen * p2 : 0);
            if (pComb < 0.08) {
              const u = Math.max(1e-12, rng.random());
              const extra = Math.floor(Math.log(u) / Math.log(Math.max(1e-12, 1 - pComb)));
              bases += extra;
              const meanMiss = cs.c1 + (useAug ? ((pOpen * (1 - p2)) / Math.max(1e-9, 1 - pComb)) * cs.c2 : 0);
              orb += extra * meanMiss;
              const viaAug = useAug ? (pOpen * p2) / pComb : 0;
              orb += cs.c1 + (rng.random() < viaAug ? cs.c2 : 0);
            } else {
              orb += cs.c1;
              const r = rng.random();
              if (r >= p1) {
                if (useAug && r < p1 + pOpen) {
                  orb += cs.c2;
                  if (rng.random() >= p2) {
                    restarted = true;
                    break;
                  }
                } else {
                  restarted = true;
                  break;
                }
              }
            }
          } else if (cs.kind === 'fixed' || cs.kind === 'pad') orb += cs.cost;
          else if (cs.kind === 'fracture') {
            orb += cs.cost;
            if (rng.random() >= cs.p) {
              restarted = true;
              break;
            }
          } else if (cs.kind === 'swap') {
            orb += cs.cost;
            if (cs.collat > 0 && rng.random() < cs.collat) {
              restarted = true;
              break;
            }
          } else if (cs.kind === 'desecrate') {
            for (;;) {
              orb += cs.cost;
              if (rng.random() < cs.p) break;
              orb += cs.resetCost;
            }
          } else if (cs.kind === 'chance') {
            const u = Math.max(1e-12, rng.random());
            const extra = Math.floor(Math.log(u) / Math.log(Math.max(1e-12, 1 - cs.p)));
            bases += extra;
            orb += (extra + 1) * cs.cost;
          }
        }
        if (!restarted) break;
      }
      tot.push(bases * unitBase + orb);
      sumCraft += orb;
      sumBases += bases;
    }
    tot.sort((a, b) => a - b);
    const expBases = sumBases / nSims;
    return {
      bases: expBases, craft: sumCraft / nSims, p50: percentile(tot, 0.5), p80: percentile(tot, 0.8), p95: percentile(tot, 0.95),
      pBase: Math.min(1, Math.max(1e-7, 1 / expBases)), steps, naive, warnings,
    };
  }

  evaluateRecipe(recipe: CraftRecipeSpec, opts: EvaluateRecipeOptions = {}): CraftProfitEvaluation {
    const league = opts.league ?? DEFAULT_LEAGUE;
    let pricesMap: Record<string, number>;
    let div: number;
    if (opts.prices == null) {
      const s = buildSanitizedCraftingPrices(null);
      pricesMap = s.prices;
      div = s.divineEx;
    } else {
      pricesMap = { ...opts.prices };
      div = opts.divineRateEx && opts.divineRateEx > 0 ? opts.divineRateEx : pricesMap['Divine Orb'] || 450;
    }
    const pb = PriceBook.build(pricesMap, true);
    const baseQuote = resolveMarketQuote(recipe.baseMarket, false, opts.marketQuote);
    const exitQuote = resolveMarketQuote(recipe.exitMarket, true, opts.marketQuote);
    const sim = this.simulateRecipe(recipe, pb, pricesMap, baseQuote.selectedPriceEx, league, opts.nSims ?? 3000, opts.seed ?? 42, opts.includePlannerDiagnostic ?? false);
    return scoreRecipeEvaluation({
      recipe, resolvedBaseName: this.engine.resolveBase(recipe.baseType).name, league, divineRateEx: div, baseQuote, exitQuote,
      expectedBasesUsed: sim.bases, expectedCraftCostEx: sim.craft, p50Ex: sim.p50, p80Ex: sim.p80, p95Ex: sim.p95, successProbPerBase: sim.pBase,
      executionSteps: sim.steps, plannerNaiveCostEx: sim.naive, simWarnings: sim.warnings,
    });
  }

  /** Evaluate and rank recipes (15 curated by default; about 1-3 s for all with 3000 sims). */
  scan(opts: ScanOptions = {}): CraftProfitScanReport {
    const t0 = performance.now();
    const league = opts.league ?? DEFAULT_LEAGUE;
    let overrides: Record<string, number> | null = null;
    let priceSource: string | null = null;
    if (typeof opts.prices === 'function') {
      overrides = {};
      const fn = opts.prices;
      for (const k of Object.keys(getReferenceCraftingPrices())) {
        const v = fn(k);
        if (v != null && Number.isFinite(v) && v > 0) overrides[k] = v;
      }
      priceSource = 'live_prices';
    } else if (opts.prices) overrides = { ...opts.prices };
    const s = buildSanitizedCraftingPrices(overrides);
    if (priceSource && overrides && Object.keys(overrides).length) s.source = priceSource;
    const recipes = [...(opts.recipes ?? this.defaultRecipes())];
    const bt = opts.budgetTier ?? null;
    recipes.sort((a, b) => ((bt === null || a.budgetTier === bt ? 0 : 1) - (bt === null || b.budgetTier === bt ? 0 : 1)) || a.liveTradePriority - b.liveTradePriority);
    const evals: CraftProfitEvaluation[] = [];
    recipes.forEach((rec, i) => {
      const ev = this.evaluateRecipe(rec, {
        league, prices: s.prices, divineRateEx: s.divineEx, marketQuote: opts.marketQuote, nSims: opts.nSims ?? 3000, seed: (opts.seed ?? 42) + i,
        includePlannerDiagnostic: opts.includePlannerDiagnostic,
      });
      if (bt !== null && ev.budgetTier !== bt && ev.effectiveBudgetTier !== bt) return;
      if (opts.maxBudgetDivine != null && ev.expectedCostDivine > opts.maxBudgetDivine) return;
      evals.push(ev);
    });
    evals.sort((a, b) => {
      const ka = [a.expectedProfitEx > 0 ? 1 : 0, a.riskAdjustedScoreEx, a.expectedRoiPct];
      const kb = [b.expectedProfitEx > 0 ? 1 : 0, b.riskAdjustedScoreEx, b.expectedRoiPct];
      for (let j = 0; j < 3; j++) if (ka[j] !== kb[j]) return kb[j] - ka[j];
      return 0;
    });
    evals.forEach((e, i) => (e.rank = i + 1));
    const byTier: Record<BudgetTier, CraftProfitEvaluation[]> = { low: [], mid: [], high: [] };
    for (const e of evals) if (e.expectedProfitEx > 0) byTier[e.budgetTier].push(e);
    const profitable = evals.filter(e => e.expectedProfitEx > 0);
    return {
      league, divineRateEx: round(s.divineEx, 2), chaosRateEx: round(s.chaosEx, 2), priceSource: s.source, liveTradeQueriesUsed: 0,
      totalRecipesEvaluated: evals.length, profitableCount: profitable.length, topOverall: profitable.slice(0, 5), topByTier: byTier,
      evaluations: evals, priceAnomaliesSanitized: s.anomalies, weights: WEIGHTS_INFO, timingMs: round(performance.now() - t0, 1),
    };
  }
}
