// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
// High-level crafting entry points mirroring poe2brain's MCP crafting tools (mcp/crafting_tools.py):
// craft odds, craft plan, craft next, sweet spot, omens, profit scan.
import { CraftError, WEIGHTS_INFO, bi, nameBi } from './text.ts';
import { CraftingPlanner, DEFAULT_LEAGUE, sharedPoolEngine } from './planner.ts';
import { PriceBook, buildCraftingPrices } from './prices.ts';
import { CraftingState, makeMod, modFromEntry } from './types.ts';
import { recommendCraftNext, findCraftSweetspot } from './nextStep.ts';
import { listCraftingOmens } from './omens.ts';
import { deriveAutoCraftTargets } from './autoTarget.ts';
import { CraftProfitScanner } from './profit.ts';
import type { AutoCraftOptions, AutoCraftPlanReport } from './autoTarget.ts';
import type { CraftNextOptions, CraftNextReport, CraftSweetspotReport, SweetspotOptions } from './nextStep.ts';
import type { CraftOmenCatalogReport, CraftOmensOptions } from './omens.ts';
import type { CraftActionEval, CraftPlanResult } from './planner.ts';
import type { PriceInput } from './prices.ts';
import type { BudgetTier } from './profitSpecs.ts';
import type { CraftProfitScanReport, MarketQuoteFn } from './profit.ts';
import type { Bi, WeightsInfo } from './text.ts';
import type { AffixSide, ParsedCraftItem, Rarity, TargetInput } from './types.ts';

let sharedPlanner: CraftingPlanner | undefined;
function planner(): CraftingPlanner {
  sharedPlanner ??= new CraftingPlanner(sharedPoolEngine());
  return sharedPlanner;
}

const asList = <T>(x: T | readonly T[] | null | undefined): T[] => (x == null ? [] : Array.isArray(x) ? [...x] : [x as T]);

function guardRemovedTargets(targets: readonly TargetInput[]): void {
  for (const t of targets) {
    if (typeof t !== 'string') continue;
    const low = t.toLowerCase();
    if (low.includes('homogenis') || low.includes('homogeniz') || low.includes('recombinat')) sharedPoolEngine().resolveLever(t);
  }
}

export interface CraftOddsInput {
  base: string;
  ilvl?: number;
  /** Currency to evaluate; omitted = enumerate every legal action. */
  lever?: string | null;
  target?: TargetInput | readonly TargetInput[] | null;
  omen?: string | readonly string[] | null;
  /** Current item; omitted = a blank base of the rarity the lever needs. */
  item?: ParsedCraftItem | null;
  protectExistingTargets?: boolean;
  prices?: PriceInput | null;
  league?: string;
}

export interface CraftOddsResult {
  baseType: string;
  baseTypeText: Bi;
  ilvl: number;
  league: string;
  priceSource: string;
  assumedRarity: string;
  protectExistingTargets: boolean;
  targets: string[];
  /** Best evaluation first (same as evaluations[0]). */
  primary: CraftActionEval | null;
  evaluations: CraftActionEval[];
  weights: WeightsInfo;
}

/**
 * Exact single-step odds (poe2_craft_odds): hit probability, expected attempts and cost for a
 * currency (+ omens) on a base or an item. Fast (< 50 ms).
 */
export function craftOdds(input: CraftOddsInput): CraftOddsResult {
  const pl = planner();
  const engine = pl.engine;
  const ilvl = input.ilvl ?? 82;
  const omens = asList(input.omen);
  let targets = asList<TargetInput>(input.target);
  const protect = input.protectExistingTargets ?? true;
  const lv = input.lever ? engine.resolveLever(input.lever) : null;
  const omenEntries = omens.map(o => engine.resolveLever(o));
  const base = engine.resolveBase(input.base);
  const cp = buildCraftingPrices(input.prices);
  const league = input.league ?? DEFAULT_LEAGUE;
  let state: CraftingState;
  if (input.item) state = engine.parseStateFromItem(input.item);
  else {
    let rarity: Rarity = 'normal';
    if (lv !== null) {
      if (lv.name.includes('Transmutation') || lv.name.includes('Alchemy')) rarity = 'normal';
      else if (lv.name.includes('Augmentation') || lv.name.includes('Regal') || lv.category === 'essence') rarity = 'magic';
      else rarity = 'rare';
    }
    state = new CraftingState({ base, ilvl, rarity });
    if (lv !== null && !state.mods.length) {
      const needsRemovable = lv.name.includes('Chaos') || lv.name.includes('Annulment') || lv.category === 'perfect_or_corrupted_essence' || lv.category === 'alloy';
      if (needsRemovable) {
        const hasLight = omenEntries.some(o => o.leverId === 'omen_of_light');
        const side: AffixSide = omenEntries.find(o => o.omenSideConstraint !== null)?.omenSideConstraint ?? 'prefix';
        state.mods.push(makeMod({ modId: '__synthetic_removable__', affixSide: side, displayTier: 9, requiredLevel: 1, statText: 'Synthetic removable modifier', isDesecrated: hasLight }));
      } else if (lv.name.includes('Fracturing')) {
        // 4-mod Rare with 1 target + 3 fillers = optimal 25% fracture baseline
        let targetId = '__target__';
        if (targets.length) {
          const sp0 = engine.resolveTarget(base.poe2dbSlug, targets[0], ilvl);
          if (sp0.matchingEntries.length) {
            state.mods.push(modFromEntry(sp0.matchingEntries[0]));
            targetId = sp0.matchingEntries[0].modId;
          }
        }
        while (state.mods.length < 4) {
          const idx = state.mods.length;
          state.mods.push(makeMod({
            modId: idx > 0 ? `__filler_${idx}__` : targetId, modType: `__filler_${idx}__`, familyId: `__filler_${idx}__`,
            affixSide: idx < 2 ? 'prefix' : 'suffix', displayTier: 8, requiredLevel: 1, statText: `Filler modifier #${idx}`,
          }));
        }
      }
    }
  }
  const out = (evals: CraftActionEval[], tgts: readonly TargetInput[]): CraftOddsResult => ({
    baseType: base.name, baseTypeText: nameBi(base.name), ilvl, league, priceSource: cp.source, assumedRarity: state.rarity,
    protectExistingTargets: protect, targets: tgts.map(t => (typeof t === 'string' ? t : 'label' in t ? t.label : t.query ?? t.mod ?? t.mod_id ?? '')),
    primary: evals[0] ?? null, evaluations: evals, weights: WEIGHTS_INFO,
  });

  if (!targets.length) {
    if (lv !== null && Object.keys(lv.forcedMods).length) {
      const forced = engine.lookupForcedModEntry(base, lv);
      if (forced !== null) targets = [forced.modId];
    }
    if (!targets.length) {
      const poolName = lv !== null && ['Jawbone', 'Rib', 'Collarbone'].some(b => lv.name.includes(b)) ? 'desecrated' : 'normal';
      const t1 = engine.getModTiers(base.poe2dbSlug, poolName).filter(m => m.displayTier === 1 && m.requiredLevel <= ilvl && m.weight > 0).slice(0, 6);
      if (t1.length) {
        const evals: CraftActionEval[] = [];
        for (const m of t1) {
          const se = pl.evaluateStep(base.name, ilvl, [m.modId], {
            startingState: state, lever: input.lever ?? null, omens: omens.length ? omens : null, prices: input.prices, useFallbackPrices: true,
            protectExistingTargets: protect,
          });
          if (se.length) {
            const raw = se[0].notes;
            const head = `${m.statText} (T1, ilvl ${m.requiredLevel})`;
            const headZh = `${m.statText}（T1，等級 ${m.requiredLevel}）`;
            evals.push({ ...se[0], notes: raw ? { en: `${head}; ${raw.en}`, zh: `${headZh}；${raw.zh}` } : { en: head, zh: headZh } });
          }
        }
        return out(evals, t1.map(m => m.modId));
      }
    }
  }

  if (lv !== null && lv.name.includes('Fracturing') && targets.length && !input.item && state.mods.length >= 4) {
    const sp0 = engine.resolveTarget(base.poe2dbSlug, targets[0], ilvl);
    const res = engine.evaluateAction(state, sp0.matchingModIds, lv.name, omens.length ? omens : null);
    const pb = PriceBook.build(input.prices ?? null, true);
    const cost = pb.actionCost(res.lever, res.omens, true);
    const att = res.hitProbability > 0 ? 1 / res.hitProbability : null;
    const r = (x: number, n: number): number => Math.round(x * 10 ** n) / 10 ** n;
    const ev: CraftActionEval = {
      leverId: res.lever.leverId, actionLabel: nameBi(res.lever.name), stepCostExalted: cost !== null ? r(cost, 4) : null,
      hitProbability: r(res.hitProbability, 6), expectedAttemptsToHit: att ? r(att, 3) : null,
      expectedCostToHitExalted: cost !== null && att ? r(cost * att, 3) : null, eligiblePoolWeight: res.eligiblePoolWeight,
      targetWeight: res.targetWeight, notes: res.notes.en ? res.notes : null, collateralProbability: res.collateralRemoveProbability,
    };
    return out([ev], targets);
  }

  const evals = pl.evaluateStep(base.name, ilvl, targets, {
    startingState: state, lever: input.lever ?? null, omens: omens.length ? omens : null, prices: input.prices, useFallbackPrices: true,
    protectExistingTargets: protect,
  });
  return out(evals, targets);
}

export interface CraftPlanInput {
  base?: string | null;
  ilvl?: number;
  target?: TargetInput | readonly TargetInput[] | null;
  /** Market price of the finished item (exalted) for the buy-vs-craft verdict. */
  buyExalted?: number | null;
  sims?: number;
  seed?: number;
  baseCostExalted?: number;
  item?: ParsedCraftItem | null;
  tradeUrl?: string | null;
  prices?: PriceInput | null;
  league?: string;
  /** Auto-target mode: derive targets from a build slot's stat weights instead of `target`. */
  autoTarget?: { equipSlot: string; statWeights: AutoCraftOptions['statWeights']; equippedBaseName?: string | null; maxTargets?: number } | null;
}

export interface CraftPlanOutput extends CraftPlanResult {
  priceSource: string;
  autoTarget: Omit<AutoCraftPlanReport, 'plan'> | null;
}

/**
 * Optimal crafting plan (poe2_craft_plan): exact Bellman expected cost, p50/p80/p95 tail costs,
 * step-by-step policy and buy-vs-craft verdict. Typical 2-target plans: 50-300 ms; 3 targets on
 * large pools can take 1-3 s.
 */
export function craftPlan(input: CraftPlanInput): CraftPlanOutput {
  const pl = planner();
  const cp = buildCraftingPrices(input.prices);
  const sims = input.sims ?? 3000;
  if (input.autoTarget) {
    const rep = deriveAutoCraftTargets(input.autoTarget.equipSlot, {
      baseName: input.base ?? null, equippedBaseName: input.autoTarget.equippedBaseName ?? null, statWeights: input.autoTarget.statWeights,
      ilvl: input.ilvl ?? 82, maxTargets: input.autoTarget.maxTargets ?? 2, league: input.league, prices: input.prices, nSims: sims, planner: pl,
    });
    const { plan, ...meta } = rep;
    return { ...plan, priceSource: cp.source, autoTarget: meta };
  }
  const base = input.base ?? input.item?.baseType ?? null;
  if (!base) throw new CraftError(bi('Provide a base (or an item, or auto-target settings).', '請提供基底（或物品，或自動目標設定）。'));
  const targets = asList<TargetInput>(input.target);
  if (!targets.length) throw new CraftError(bi('Provide at least one target modifier (or auto-target settings).', '請至少提供一個目標詞綴（或自動目標設定）。'));
  guardRemovedTargets(targets);
  const plan = pl.planCraft(base, input.ilvl ?? 82, targets, {
    prices: input.prices, startingState: input.item ?? null, baseCostEx: input.baseCostExalted ?? 0, buyPriceEx: input.buyExalted ?? null,
    tradeUrl: input.tradeUrl ?? null, league: input.league, nSims: sims, seed: input.seed, useFallbackPrices: true,
  });
  return { ...plan, priceSource: cp.source, autoTarget: null };
}

/** Next-step advice for a half-crafted item (poe2_craft_next). */
export function craftNext(item: ParsedCraftItem, target: TargetInput | readonly TargetInput[], opts: CraftNextOptions = {}): CraftNextReport {
  return recommendCraftNext(item, asList<TargetInput>(target), { engine: sharedPoolEngine(), ...opts });
}

/** Item-level sweet spot for weighted orbs / bones (poe2_craft_sweetspot). */
export function craftSweetspot(base: string, target: TargetInput | readonly TargetInput[], opts: SweetspotOptions = {}): CraftSweetspotReport {
  return findCraftSweetspot(base, asList<TargetInput>(target), { engine: sharedPoolEngine(), ...opts });
}

/** Omen catalogue (poe2_craft_omens). */
export function craftOmens(opts: CraftOmensOptions = {}): CraftOmenCatalogReport {
  return listCraftingOmens({ engine: sharedPoolEngine(), ...opts });
}

export interface ScanCraftProfitInput {
  budget?: 'all' | BudgetTier;
  maxBudgetDivine?: number | null;
  sims?: number;
  seed?: number;
  league?: string;
  prices?: PriceInput | null;
  /** Market price lookup for recipe base / finished items; omitted = reference benchmarks. */
  marketQuote?: MarketQuoteFn | null;
}

/** Profit scan over the curated recipes (poe2_scan_craft_profit). About 0.1-0.5 s at 3000 sims. */
export function scanCraftProfit(input: ScanCraftProfitInput = {}): CraftProfitScanReport {
  const b = (input.budget ?? 'all').trim().toLowerCase();
  if (!['all', 'low', 'mid', 'high'].includes(b)) {
    throw new CraftError(bi(`Unsupported budget tier '${input.budget}' (expected 'all', 'low', 'mid', or 'high').`, `不支援的預算等級「${input.budget}」（可用 all／low／mid／high）。`));
  }
  return new CraftProfitScanner({ planner: planner() }).scan({
    league: input.league, budgetTier: b === 'all' ? null : (b as BudgetTier), maxBudgetDivine: input.maxBudgetDivine ?? null,
    prices: input.prices, marketQuote: input.marketQuote, nSims: input.sims ?? 3000, seed: input.seed,
  });
}
