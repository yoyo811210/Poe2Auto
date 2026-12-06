// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
// craft_next (exact Bellman Q*(s,a) next-step advice + stop-loss verdict) and the ilvl sweet-spot
// scan (next_step.py). Takes an already-parsed item instead of clipboard text.
import { CraftError, SIDE_ZH, WEIGHTS_INFO, actionLabelBi, bi, nameBi, pct, round } from './text.ts';
import { firstLine } from './catalog.ts';
import { DEFAULT_LEAGUE, sharedPoolEngine, CraftingPlanner } from './planner.ts';
import { exactThreeChoiceUnveilProb } from './pool.ts';
import { PriceBook, buildCraftingPrices } from './prices.ts';
import { CraftingState, specBlockedByJunk, specSatisfiedBy } from './types.ts';
import type { ModPoolEngine } from './pool.ts';
import type { PriceInput } from './prices.ts';
import type { Bi, WeightsInfo } from './text.ts';
import type { AffixSide, CraftingMod, ModEntry, ParsedCraftItem, TargetInput, TargetSpec } from './types.ts';

export type StopLossVerdict = 'already_complete' | 'continue' | 'sell_or_restart' | 'buy_finished';

export interface CraftNextOption {
  leverName: string;
  omenName: string | null;
  actionLabel: Bi;
  leverId: string;
  actionCostEx: number;
  hitProbability: number;
  collateralBrickProb: number;
  expectedStepCostEx: number | null;
  missCostEx: number | null;
  expectedTotalCostEx: number | null;
  eligiblePoolWeight: number;
  targetWeight: number;
  isRecoveryStep: boolean;
  notes: Bi;
}

export interface CraftNextReport {
  baseType: string;
  baseTypeText: Bi;
  baseGroupSlug: string;
  itemLevel: number;
  rarity: string;
  prefixCount: number;
  suffixCount: number;
  maxPrefixes: number;
  maxSuffixes: number;
  openPrefixes: number;
  openSuffixes: number;
  hasFractured: boolean;
  hasDesecrated: boolean;
  existingMods: string[];
  matchedTargets: string[];
  missingTargets: string[];
  options: CraftNextOption[];
  recommendedOption: CraftNextOption | null;
  stopLossVerdict: StopLossVerdict;
  estimatedRemainingCostEx: number | null;
  freshCraftCostEx: number | null;
  buyPriceEx: number | null;
  baseCostEx: number;
  stopLossRationale: Bi;
  league: string;
  priceSource: string;
  protectExisting: boolean;
  warnings: Bi[];
  weights: WeightsInfo;
  timingMs: number;
}

export interface CraftNextOptions {
  /** Optional market price of the finished item (exalted). */
  buyPriceEx?: number | null;
  baseCostEx?: number | null;
  prices?: PriceInput | null;
  league?: string;
  protectExisting?: boolean;
  maxOptions?: number;
  engine?: ModPoolEngine;
}

function formatExistingMod(m: CraftingMod): string {
  const flags: string[] = [m.affixSide, `T${m.displayTier}`, `req=${m.requiredLevel}`];
  if (m.fractured) flags.push('fractured');
  if (m.isDesecrated) flags.push('desecrated');
  return `${m.statText ? firstLine(m.statText) : m.modId} (${flags.join(', ')})`;
}

function irreversibleFractureBlock(state: CraftingState, missing: readonly TargetSpec[]): Bi | null {
  for (const sp of missing) {
    if (state.mods.some(m => m.fractured && m.families.includes(sp.familyId))) {
      return bi(
        `Fractured modifier occupies family '${sp.familyId}', permanently blocking target ${sp.label}.`,
        `已破裂的詞綴佔用了詞綴群組「${sp.familyId}」，目標「${sp.label}」永遠無法出現。`,
      );
    }
  }
  const [maxP, maxS] = state.maxSlotsForRarity('rare');
  const fracP = state.mods.filter(m => m.fractured && m.affixSide === 'prefix').length;
  const fracS = state.mods.filter(m => m.fractured && m.affixSide === 'suffix').length;
  const missP = missing.filter(sp => sp.affixSide === 'prefix').length;
  const missS = missing.filter(sp => sp.affixSide === 'suffix').length;
  if (fracP + missP > maxP) {
    return bi(
      `Fractured prefix(es) leave insufficient prefix slots (${maxP - fracP}) for ${missP} missing prefix target(s).`,
      `已破裂的前綴使剩餘前綴欄位（${maxP - fracP}）不足以容納 ${missP} 個缺少的前綴目標。`,
    );
  }
  if (fracS + missS > maxS) {
    return bi(
      `Fractured suffix(es) leave insufficient suffix slots (${maxS - fracS}) for ${missS} missing suffix target(s).`,
      `已破裂的後綴使剩餘後綴欄位（${maxS - fracS}）不足以容納 ${missS} 個缺少的後綴目標。`,
    );
  }
  return null;
}

const f1 = (x: number): string => x.toFixed(1);
const f2 = (x: number): string => x.toFixed(2);

/**
 * Recommend the optimal next crafting step for an item via exact Bellman Q*(s, a), plus a
 * stop-loss verdict (continue / sell_or_restart / buy_finished / already_complete).
 * Solves one MDP (typically 20-500 ms).
 */
export function recommendCraftNext(item: ParsedCraftItem, targetMods: readonly TargetInput[], opts: CraftNextOptions = {}): CraftNextReport {
  const t0 = performance.now();
  const engine = opts.engine ?? sharedPoolEngine();
  const planner = new CraftingPlanner(engine);
  const protect = opts.protectExisting ?? true;
  const maxOptions = opts.maxOptions ?? 8;
  const league = opts.league ?? DEFAULT_LEAGUE;
  const buy = opts.buyPriceEx ?? null;
  const targets = targetMods.map(t => typeof t === 'string' ? t.trim() : t).filter(t => typeof t !== 'string' || t);
  if (!targets.length) throw new CraftError(bi('recommend_craft_next requires at least one target modifier.', '至少需要一個目標詞綴。'));
  if (maxOptions < 1) throw new CraftError(bi(`max_options must be >= 1, got ${maxOptions}.`, `max_options 必須 >= 1（收到 ${maxOptions}）。`));
  if (buy !== null && buy <= 0) throw new CraftError(bi(`buy_price_ex must be positive when provided, got ${buy}.`, `市價必須為正數（收到 ${buy}）。`));
  if (opts.baseCostEx != null && opts.baseCostEx < 0) throw new CraftError(bi(`base_cost_ex must be >= 0 when provided, got ${opts.baseCostEx}.`, `基底成本必須 >= 0（收到 ${opts.baseCostEx}）。`));
  for (const t of targets) {
    if (typeof t !== 'string') continue;
    const low = t.toLowerCase();
    if (low.includes('homogenis') || low.includes('homogeniz') || low.includes('recombinat')) engine.resolveLever(t);
  }
  const state = engine.parseStateFromItem(item);
  const baseCost = opts.baseCostEx ?? 0;
  const specs = targets.map(t => engine.resolveTarget(state.base.poe2dbSlug, t, state.ilvl));
  const matched = specs.filter(sp => specSatisfiedBy(sp, state));
  const missing = specs.filter(sp => !specSatisfiedBy(sp, state));
  const [maxP, maxS] = state.maxSlotsForRarity(state.rarity === 'normal' ? 'rare' : state.rarity);
  const openP = Math.max(0, maxP - state.prefixCount);
  const openS = Math.max(0, maxS - state.suffixCount);

  const cp = buildCraftingPrices(opts.prices);
  const pb = PriceBook.build(opts.prices ?? null, true);
  const warnings: Bi[] = [...engine.findEssenceTierShortcuts(state.base, state.ilvl, missing)];
  const base = {
    baseType: state.base.name, baseTypeText: nameBi(state.base.name), baseGroupSlug: state.base.poe2dbSlug, itemLevel: state.ilvl,
    rarity: state.rarity, prefixCount: state.prefixCount, suffixCount: state.suffixCount, maxPrefixes: maxP, maxSuffixes: maxS,
    openPrefixes: openP, openSuffixes: openS, hasFractured: state.hasFractured, hasDesecrated: state.hasDesecrated,
    existingMods: state.mods.map(formatExistingMod), matchedTargets: matched.map(s => s.label), missingTargets: missing.map(s => s.label),
    buyPriceEx: buy !== null ? round(buy, 2) : null, baseCostEx: round(baseCost, 2), league, priceSource: cp.source,
    protectExisting: protect, warnings, weights: WEIGHTS_INFO,
  };
  const ms = (): number => round(performance.now() - t0, 1);

  if (!missing.length) {
    const nm = nameBi(state.base.name);
    return {
      ...base, missingTargets: [], options: [], recommendedOption: null, stopLossVerdict: 'already_complete', estimatedRemainingCostEx: 0,
      freshCraftCostEx: null,
      stopLossRationale: bi(
        `All ${matched.length} target modifier(s) are already hit on this ${nm.en} (ilvl ${state.ilvl}); stop crafting to preserve the item.`,
        `這件${nm.zh}（物品等級 ${state.ilvl}）已命中全部 ${matched.length} 個目標詞綴；請停止製作以保留物品。`,
      ),
      timingMs: ms(),
    };
  }

  let unmod: Bi | null;
  if (item.corrupted) unmod = bi('Item is Corrupted and cannot be modified further.', '物品已汙染，無法再修改。');
  else if (item.mirrored) unmod = bi('Item is Mirrored and cannot be modified further.', '物品為鏡像複製品，無法再修改。');
  else unmod = irreversibleFractureBlock(state, missing);

  if (unmod !== null) {
    const fresh = planner.solveMdp(state.base, state.ilvl, specs, pb, { startingState: null, baseCostEx: baseCost, canRestart: true, useFallbackPrices: true, protectExisting: false });
    const freshCost = round(fresh.restartCostEx, 2);
    warnings.push(unmod);
    let verdict: StopLossVerdict;
    let rationale: Bi;
    if (buy !== null && buy <= freshCost) {
      verdict = 'buy_finished';
      rationale = bi(
        `${unmod.en} Buying finished (${f1(buy)} Ex) beats starting a fresh craft (${f1(freshCost)} Ex).`,
        `${unmod.zh}直接購買成品（${f1(buy)} 崇高石）比重新製作（${f1(freshCost)} 崇高石）划算。`,
      );
    } else {
      verdict = 'sell_or_restart';
      rationale = bi(
        `${unmod.en} Sell or salvage this item and start fresh (estimated fresh craft: ${f1(freshCost)} Ex).`,
        `${unmod.zh}請賣掉或分解這件物品後重新開始（預估重新製作：${f1(freshCost)} 崇高石）。`,
      );
    }
    return {
      ...base, options: [], recommendedOption: null, stopLossVerdict: verdict, estimatedRemainingCostEx: null, freshCraftCostEx: freshCost,
      stopLossRationale: rationale, timingMs: ms(),
    };
  }

  const sol = planner.solveMdp(state.base, state.ilvl, specs, pb, {
    startingState: state, baseCostEx: baseCost, canRestart: true, useFallbackPrices: true, protectExisting: protect, includeNormalAnchor: true,
  });
  const freshCost = Number.isFinite(sol.restartCostEx) ? round(sol.restartCostEx, 2) : 0;
  const initId = sol.initStateId;

  const blockedFams = new Set(missing.filter(sp => specBlockedByJunk(sp, state)).map(sp => sp.familyId));
  const protectedIds = new Set<string>();
  if (protect) {
    for (const sp of matched) for (const id of sp.matchingModIds) protectedIds.add(id);
    if (!protectedIds.size && state.mods.length) {
      for (const m of state.mods) {
        if (!m.fractured && (m.displayTier <= 3 || m.isDesecrated) && !m.families.some(f => blockedFams.has(f))) protectedIds.add(m.modId);
      }
    }
  }
  const missingIds = new Set<string>();
  for (const sp of missing) for (const id of sp.matchingModIds) missingIds.add(id);
  const legal = engine.enumerateLegalActions(state, missingIds, { includeRecovery: true, missingSpecs: missing, protectedIds });
  const options: CraftNextOption[] = [];
  for (const a of legal) {
    const res = engine.evaluateAction(state, missingIds, a.leverName, [...a.omens], protectedIds);
    if (res.hitProbability <= 0) continue;
    const stepCost = pb.actionCost(res.lever, res.omens, true);
    if (stepCost === null || stepCost <= 0) continue;
    const expStep = stepCost / res.hitProbability;
    const q = sol.evalSingleActionQ(initId, res.lever, res.omens, stepCost);
    let qTotal: number;
    let missCost: number;
    if (q !== null && Number.isFinite(q[0])) [qTotal, missCost] = q;
    else {
      missCost = (1 - res.hitProbability) * freshCost;
      qTotal = stepCost + missCost;
    }
    const omenStr = res.omens.length ? res.omens.map(o => o.name).join(' + ') : null;
    const en: string[] = [];
    const zh: string[] = [];
    if (a.isRecovery) {
      en.push('Recovery/unblock step');
      zh.push('修補／解除阻擋步驟');
    }
    if (res.notes.en) {
      en.push(res.notes.en);
      zh.push(res.notes.zh);
    }
    if (protect && protectedIds.size) {
      en.push(`collateral_risk=${pct(res.collateralRemoveProbability)}`);
      zh.push(`誤刪風險=${pct(res.collateralRemoveProbability)}`);
    }
    en.push(`E[total]=${f2(qTotal)} Ex (miss_cost=${f2(missCost)} Ex)`);
    zh.push(`期望總成本=${f2(qTotal)} 崇高石（失敗成本=${f2(missCost)} 崇高石）`);
    options.push({
      leverName: res.lever.name,
      omenName: omenStr,
      actionLabel: actionLabelBi(res.lever.name, res.omens.map(o => o.name)),
      leverId: res.omens.length ? [res.lever.leverId, ...res.omens.map(o => o.leverId)].join('+') : res.lever.leverId,
      actionCostEx: round(stepCost, 4),
      hitProbability: round(res.hitProbability, 6),
      collateralBrickProb: round(res.collateralRemoveProbability, 6),
      expectedStepCostEx: round(expStep, 3),
      missCostEx: round(missCost, 3),
      expectedTotalCostEx: round(qTotal, 3),
      eligiblePoolWeight: res.eligiblePoolWeight,
      targetWeight: res.targetWeight,
      isRecoveryStep: a.isRecovery,
      notes: { en: en.join('; '), zh: zh.join('；') },
    });
  }
  const safety = protect && protectedIds.size > 0;
  const ranked = options
    .map((o, i) => ({ o, i }))
    .sort((x, y) => {
      const kx = [safety ? (x.o.collateralBrickProb === 0 ? 0 : 1) : 0, x.o.expectedTotalCostEx ?? Infinity, -x.o.hitProbability];
      const ky = [safety ? (y.o.collateralBrickProb === 0 ? 0 : 1) : 0, y.o.expectedTotalCostEx ?? Infinity, -y.o.hitProbability];
      for (let j = 0; j < 3; j++) if (kx[j] !== ky[j]) return kx[j] < ky[j] ? -1 : 1;
      return x.i - y.i;
    })
    .map(x => x.o)
    .slice(0, maxOptions);
  const rec = ranked[0] ?? null;

  let estRem: number | null;
  if (state.rarity === 'normal' && !state.mods.length) estRem = round(Math.max(0, freshCost - baseCost), 2);
  else if (rec !== null && rec.expectedTotalCostEx !== null) estRem = round(rec.expectedTotalCostEx, 2);
  else estRem = null;

  let verdict: StopLossVerdict;
  let rationale: Bi;
  if (estRem === null) {
    if (buy !== null && buy <= freshCost) {
      verdict = 'buy_finished';
      rationale = bi(
        `No feasible continuation path on current item; buy finished (${f1(buy)} Ex) vs fresh craft (${f1(freshCost)} Ex).`,
        `目前物品沒有可行的後續路徑；建議購買成品（${f1(buy)} 崇高石），重新製作約需 ${f1(freshCost)} 崇高石。`,
      );
    } else {
      verdict = 'sell_or_restart';
      rationale = bi(
        `No feasible continuation path on current item; sell/abandon and restart fresh (~${f1(freshCost)} Ex).`,
        `目前物品沒有可行的後續路徑；請賣掉／放棄並重新製作（約 ${f1(freshCost)} 崇高石）。`,
      );
    }
  } else if (buy !== null && buy < estRem && buy <= freshCost) {
    verdict = 'buy_finished';
    rationale = bi(
      `Buy finished item at ${f1(buy)} Ex: saves ${f1(estRem - buy)} Ex vs finishing this item (${f1(estRem)} Ex) and beats a fresh craft (${f1(freshCost)} Ex).`,
      `以 ${f1(buy)} 崇高石購買成品：比繼續做完這件（${f1(estRem)} 崇高石）省 ${f1(estRem - buy)} 崇高石，也比重新製作（${f1(freshCost)} 崇高石）便宜。`,
    );
  } else if (estRem > freshCost * 1.01) {
    verdict = 'sell_or_restart';
    rationale = bi(
      `Cut losses and sell/restart: continuing on this item has Bellman E[total]=${f1(estRem)} Ex, which is ${f1(estRem - freshCost)} Ex more than starting fresh (${f1(freshCost)} Ex, base=${f1(baseCost)} Ex)${buy !== null ? ` (market finished: ${f1(buy)} Ex)` : ''}.`,
      `建議停損並賣掉／重做：繼續這件的期望總成本為 ${f1(estRem)} 崇高石，比重新製作（${f1(freshCost)} 崇高石，基底 ${f1(baseCost)} 崇高石）多 ${f1(estRem - freshCost)} 崇高石${buy !== null ? `（成品市價：${f1(buy)} 崇高石）` : ''}。`,
    );
  } else {
    verdict = 'continue';
    const sav = Math.max(0, freshCost - estRem);
    rationale = bi(
      `Continue crafting: optimal Bellman path costs ~${f1(estRem)} Ex vs ${f1(freshCost)} Ex fresh (saves ${f1(sav)} Ex)${buy !== null ? ` and undercuts market buy price (${f1(buy)} Ex)` : ''}.`,
      `建議繼續製作：最佳路徑約需 ${f1(estRem)} 崇高石，重新製作需 ${f1(freshCost)} 崇高石（省 ${f1(sav)} 崇高石）${buy !== null ? `，也低於成品市價（${f1(buy)} 崇高石）` : ''}。`,
    );
  }
  return {
    ...base, options: ranked, recommendedOption: rec, stopLossVerdict: verdict, estimatedRemainingCostEx: estRem, freshCraftCostEx: freshCost,
    stopLossRationale: rationale, timingMs: ms(),
  };
}

// ---------------------------------------------------------------------------------------------
// Sweet-spot ilvl scan
// ---------------------------------------------------------------------------------------------

export interface DilutionTrap {
  familyId: string;
  affixSide: AffixSide;
  statText: string;
  unlockIlvl: number;
  avoidedWeight: number;
  tierCount: number;
}

export interface IlvlBreakpoint {
  ilvl: number;
  eligiblePoolWeight: number;
  targetWeight: number;
  hitProbabilityPct: number;
  expectedAttempts: number | null;
  newlyUnlockedDilutionFamilies: string[];
  newlyUnlockedDilutionWeight: number;
}

export interface CraftSweetspotReport {
  baseType: string;
  baseTypeText: Bi;
  baseGroupSlug: string;
  baseDropLevel: number;
  leverName: string;
  leverNameText: Bi;
  leverMinModLevelFloor: number;
  targetDescriptions: string[];
  targetFamilies: string[];
  affixSidesEvaluated: AffixSide[];
  unlockIlvl: number;
  minIlvl: number;
  maxIlvl: number;
  optimalIlvl: number;
  optimalHitProbabilityPct: number;
  optimalExpectedAttempts: number | null;
  ilvl82HitProbabilityPct: number | null;
  ilvl84HitProbabilityPct: number | null;
  improvementVsIlvl82Pct: number | null;
  improvementVsIlvl84Pct: number | null;
  dilutionTrapsAvoided: DilutionTrap[];
  breakpoints: IlvlBreakpoint[];
  warnings: Bi[];
  weights: WeightsInfo;
}

export interface SweetspotOptions {
  leverName?: string;
  minIlvl?: number;
  maxIlvl?: number;
  engine?: ModPoolEngine;
}

/** Find the item level that minimises unwanted mod-pool dilution for the targets (fast, < 50 ms). */
export function findCraftSweetspot(base: string, targetMods: readonly TargetInput[], opts: SweetspotOptions = {}): CraftSweetspotReport {
  const engine = opts.engine ?? sharedPoolEngine();
  const leverName = opts.leverName ?? 'Exalted Orb';
  const minIlvl = opts.minIlvl ?? 1;
  const maxIlvl = opts.maxIlvl ?? 84;
  const targets = targetMods.map(t => typeof t === 'string' ? t.trim() : t).filter(t => typeof t !== 'string' || t);
  if (!targets.length) throw new CraftError(bi('find_craft_sweetspot requires at least one target modifier.', '至少需要一個目標詞綴。'));
  if (minIlvl < 1) throw new CraftError(bi(`min_ilvl must be >= 1, got ${minIlvl}.`, `最低物品等級必須 >= 1（收到 ${minIlvl}）。`));
  if (maxIlvl < minIlvl) throw new CraftError(bi(`max_ilvl (${maxIlvl}) must be >= min_ilvl (${minIlvl}).`, `最高物品等級（${maxIlvl}）必須 >= 最低物品等級（${minIlvl}）。`));
  const b = engine.resolveBase(base);
  const lever = engine.resolveLever(leverName);
  if ((lever.category !== 'orb' && lever.category !== 'bone') || lever.minModLevelFloor === null) {
    throw new CraftError(bi(
      `find_craft_sweetspot requires a weighted pool-rolling orb or bone, got '${lever.name}' (category='${lever.category}').`,
      `物品等級甜蜜點分析需要會依權重擲詞綴的通貨或骨頭（weighted pool-rolling），收到「${nameBi(lever.name).zh}」（類別 ${lever.category}）。`,
    ));
  }
  let effMax = maxIlvl;
  if (lever.maxItemLevel !== null) {
    effMax = Math.min(effMax, lever.maxItemLevel);
    if (effMax < minIlvl) {
      throw new CraftError(bi(
        `${lever.name} has max item level ${lever.maxItemLevel}, below min_ilvl=${minIlvl}.`,
        `${nameBi(lever.name).zh}的最高物品等級為 ${lever.maxItemLevel}，低於 min_ilvl=${minIlvl}。`,
      ));
    }
  }
  const isBone = lever.category === 'bone';
  const poolMode = isBone ? 'desecrated_combined' : 'normal';
  const activePools = isBone ? ['normal', 'desecrated'] : ['normal'];
  const floor = lever.minModLevelFloor || 1;
  const specs = targets.map(t => engine.resolveTarget(b.poe2dbSlug, t, Math.max(100, effMax)));
  const allIds = new Set<string>();
  const fams = new Set<string>();
  const sides = new Set<AffixSide>();
  const unlocks: number[] = [];
  for (const sp of specs) {
    const rollable = sp.matchingEntries.filter(e => activePools.includes(e.sourcePool) && e.weight > 0);
    if (!rollable.length) {
      throw new CraftError(bi(
        `Target '${sp.label}' has no weighted rollable tiers for ${lever.name} on ${b.name} (${b.poe2dbSlug}).`,
        `目標「${sp.label}」在${nameBi(b.name).zh}（${b.poe2dbSlug}）上沒有可由${nameBi(lever.name).zh}擲出的階級。`,
      ));
    }
    unlocks.push(Math.min(...rollable.map(e => e.requiredLevel)));
    for (const e of rollable) allIds.add(e.modId);
    fams.add(sp.familyId);
    sides.add(sp.affixSide);
  }
  const unlock = Math.max(minIlvl, Math.max(...unlocks));
  if (unlock > effMax) {
    throw new CraftError(bi(
      `Targets require ilvl >= ${unlock}, exceeding max_ilvl=${effMax}.`,
      `目標需要物品等級 >= ${unlock}，超過 max_ilvl=${effMax}。`,
    ));
  }
  const sideCon: AffixSide | null = sides.size === 1 && sides.has('prefix') ? 'prefix' : sides.size === 1 && sides.has('suffix') ? 'suffix' : null;
  const poolMods: ModEntry[] = [];
  for (const p of activePools) poolMods.push(...engine.getModTiers(b.poe2dbSlug, p));
  const levels = new Set<number>();
  for (const m of poolMods) if (m.weight > 0 && sides.has(m.affixSide) && m.requiredLevel >= unlock && m.requiredLevel <= effMax) levels.add(m.requiredLevel);
  levels.add(unlock);
  for (const a of [75, 81, 82, 84]) if (unlock <= a && a <= effMax) levels.add(a);
  const cands = [...levels].sort((x, y) => x - y);

  const evalAt = (ilvl: number): [Array<[ModEntry, number]>, number, number, number] => {
    const st = new CraftingState({ base: b, ilvl, rarity: 'rare' });
    const elig = engine.eligiblePool(st, { sourcePool: poolMode, targetRarity: 'rare', sideConstraint: sideCon, minModLevel: floor });
    let tot = 0;
    let hit = 0;
    for (const [m, w] of elig) {
      tot += w;
      if (allIds.has(m.modId)) hit += w;
    }
    const prob = isBone ? exactThreeChoiceUnveilProb(elig, allIds) : tot > 0 ? hit / tot : 0;
    return [elig, tot, hit, prob];
  };
  const bps: IlvlBreakpoint[] = [];
  const probs = new Map<number, number>();
  const eligBy = new Map<number, Array<[ModEntry, number]>>();
  for (const il of cands) {
    const [elig, tot, hit, prob] = evalAt(il);
    probs.set(il, prob);
    eligBy.set(il, elig);
    const newFam = new Map<string, number>();
    let newTot = 0;
    for (const [m, w] of elig) {
      if (m.requiredLevel === il && !allIds.has(m.modId)) {
        newTot += w;
        newFam.set(m.familyId, (newFam.get(m.familyId) ?? 0) + w);
      }
    }
    bps.push({
      ilvl: il, eligiblePoolWeight: tot, targetWeight: hit, hitProbabilityPct: round(prob * 100, 4),
      expectedAttempts: prob > 0 ? round(1 / prob, 3) : null,
      newlyUnlockedDilutionFamilies: [...newFam.entries()].sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0)).map(([f]) => f),
      newlyUnlockedDilutionWeight: newTot,
    });
  }
  let best = bps[0];
  for (const bp of bps) {
    const pb = round(probs.get(bp.ilvl)!, 10);
    const pbest = round(probs.get(best.ilvl)!, 10);
    if (pb > pbest || (pb === pbest && bp.ilvl < best.ilvl)) best = bp;
  }
  const opt = best.ilvl;
  const optP = probs.get(opt)!;
  const refProb = (r: number): number | null => {
    if (r < unlock) return null;
    if (lever.maxItemLevel !== null && r > lever.maxItemLevel) return null;
    return probs.get(r) ?? evalAt(r)[3];
  };
  const p82 = refProb(82);
  const p84 = refProb(84);
  const imp = (p: number | null): number | null => p !== null && p > 0 ? round(((optP - p) / p) * 100, 2) : null;

  const optIds = new Set(eligBy.get(opt)!.map(([m]) => m.modId));
  const eligMax = eligBy.get(cands[cands.length - 1])!;
  const traps = new Map<string, DilutionTrap>();
  for (const [m, w] of eligMax) {
    if (allIds.has(m.modId) || optIds.has(m.modId) || m.requiredLevel <= opt) continue;
    const key = `${m.familyId}\u0000${m.affixSide}`;
    const t = traps.get(key);
    if (!t) {
      traps.set(key, { familyId: m.familyId, affixSide: m.affixSide, statText: m.statText ? firstLine(m.statText) : m.familyId, unlockIlvl: m.requiredLevel, avoidedWeight: w, tierCount: 1 });
    } else {
      t.avoidedWeight += w;
      t.tierCount += 1;
      if (m.requiredLevel < t.unlockIlvl) t.unlockIlvl = m.requiredLevel;
    }
  }
  const dil = [...traps.values()].sort((x, y) => y.avoidedWeight - x.avoidedWeight || x.unlockIlvl - y.unlockIlvl || (x.familyId < y.familyId ? -1 : x.familyId > y.familyId ? 1 : 0));
  const warnings: Bi[] = [];
  if (opt < b.dropLevel) {
    warnings.push(bi(
      `${b.name} has base drop_level=${b.dropLevel}; optimal ilvl ${opt} applies to lower-drop-level bases in ${b.poe2dbSlug} (or re-run with min_ilvl=${b.dropLevel}).`,
      `${nameBi(b.name).zh}的掉落等級為 ${b.dropLevel}；最佳物品等級 ${opt} 僅適用於 ${b.poe2dbSlug} 中掉落等級較低的基底（或以 min_ilvl=${b.dropLevel} 重新計算）。`,
    ));
  }
  return {
    baseType: b.name, baseTypeText: nameBi(b.name), baseGroupSlug: b.poe2dbSlug, baseDropLevel: b.dropLevel, leverName: lever.name,
    leverNameText: nameBi(lever.name), leverMinModLevelFloor: floor, targetDescriptions: specs.map(s => s.label), targetFamilies: [...fams].sort(),
    affixSidesEvaluated: [...sides].sort(), unlockIlvl: unlock, minIlvl, maxIlvl: effMax, optimalIlvl: opt,
    optimalHitProbabilityPct: best.hitProbabilityPct, optimalExpectedAttempts: best.expectedAttempts,
    ilvl82HitProbabilityPct: p82 !== null ? round(p82 * 100, 4) : null, ilvl84HitProbabilityPct: p84 !== null ? round(p84 * 100, 4) : null,
    improvementVsIlvl82Pct: imp(p82), improvementVsIlvl84Pct: imp(p84), dilutionTrapsAvoided: dil, breakpoints: bps, warnings, weights: WEIGHTS_INFO,
  };
}

/** Side label helper for UIs. */
export function sideBi(side: AffixSide): Bi {
  return { en: side, zh: SIDE_ZH[side] ?? side };
}
