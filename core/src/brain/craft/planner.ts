// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
// CraftingPlanner (planner.py): single-step evaluator, Bellman policy extraction, Monte Carlo
// h-transform tail percentiles (p50/p80/p95) and the buy-vs-craft comparison.
import { CraftError, WEIGHTS_INFO, actionLabelBi, bi, nameBi, pct, rarityBi, round } from './text.ts';
import { firstLine } from './catalog.ts';
import { CraftingMdpSolver, RESTART_ACTION, TERM_ID, popcount } from './mdp.ts';
import { ModPoolEngine } from './pool.ts';
import { PriceBook } from './prices.ts';
import { Rng } from './rng.ts';
import { CraftingState, specBlockedByJunk, specSatisfiedBy } from './types.ts';
import type { MdpSolution } from './mdp.ts';
import type { PriceInput } from './prices.ts';
import type { Bi, WeightsInfo } from './text.ts';
import type { BaseItemEntry, CraftingMod, ParsedCraftItem, TargetInput, TargetSpec } from './types.ts';

export const DEFAULT_LEAGUE = 'Forbidden Rites';

export interface CraftActionEval {
  leverId: string;
  actionLabel: Bi;
  stepCostExalted: number | null;
  hitProbability: number;
  expectedAttemptsToHit: number | null;
  expectedCostToHitExalted: number | null;
  eligiblePoolWeight: number;
  targetWeight: number;
  notes: Bi | null;
  /** Internal: collateral probability (for sorting / craft_next). */
  collateralProbability: number;
}

export type OnMiss = 'repeat_on_fractured_base' | 'repair_or_whittle' | 'restart_base' | 'restart_base_or_continue' | 'continue_policy';

export const ON_MISS_TEXT: Record<OnMiss, Bi> = {
  repeat_on_fractured_base: bi('Repeat on the fractured base', '在已破裂的基底上重複'),
  repair_or_whittle: bi('Repair (Annul / Whittling) and continue', '修補（無效石／削切）後繼續'),
  restart_base: bi('Restart on a fresh base', '換新基底重來'),
  restart_base_or_continue: bi('Restart or continue depending on the result', '依結果換新基底或繼續'),
  continue_policy: bi('Continue with the plan', '依計畫繼續'),
};

export interface CraftPolicyStep {
  stepIndex: number;
  whenState: Bi;
  recommendedAction: Bi;
  leverIds: string[];
  stepCostExalted: number;
  transitionProbability: number;
  onMiss: OnMiss;
  onMissText: Bi;
}

export interface TradeVsCraftComparison {
  recommendation: 'buy' | 'craft' | 'tie' | 'craft_only';
  marketPriceExalted: number | null;
  expectedCraftExalted: number;
  savingsExalted: number | null;
  tradeUrl: string | null;
  rationale: Bi;
}

export interface CraftPlanResult {
  baseType: string;
  baseTypeText: Bi;
  itemLevel: number;
  league: string;
  targetDescriptions: string[];
  baseCostExalted: number;
  expectedCostExalted: number;
  expectedCostDivine: number | null;
  p50CostExalted: number;
  p80CostExalted: number;
  p95CostExalted: number;
  successProbabilityPerBase: number | null;
  policySteps: CraftPolicyStep[];
  candidateActions: CraftActionEval[];
  tradeVsCraft: TradeVsCraftComparison | null;
  warnings: Bi[];
  usedFallbackPrices: boolean;
  weights: WeightsInfo;
  /** Wall-clock milliseconds spent (solve + simulation). */
  timingMs: number;
}

export type StartingState = CraftingState | ParsedCraftItem | null | undefined;

export function percentile(sorted: readonly number[], q: number): number {
  if (!sorted.length) return 0;
  if (sorted.length === 1) return sorted[0];
  const pos = q * (sorted.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo];
  const frac = pos - lo;
  return sorted[lo] * (1 - frac) + sorted[hi] * frac;
}

const INT_TO_RARITY = ['normal', 'magic', 'rare'];
const INF = Number.POSITIVE_INFINITY;

let sharedEngine: ModPoolEngine | undefined;
export function sharedPoolEngine(): ModPoolEngine {
  sharedEngine ??= new ModPoolEngine();
  return sharedEngine;
}

export interface SolveMdpOptions {
  startingState?: CraftingState | null;
  baseCostEx?: number;
  canRestart?: boolean | null;
  useFallbackPrices?: boolean;
  protectExisting?: boolean;
  includeNormalAnchor?: boolean;
}

export interface EvaluateStepOptions {
  startingState?: StartingState;
  lever?: string | null;
  omens?: string[] | null;
  prices?: PriceInput | null;
  useFallbackPrices?: boolean;
  maxCollateralProb?: number;
  protectExistingTargets?: boolean;
}

export interface PlanCraftOptions {
  prices?: PriceInput | null;
  startingState?: StartingState;
  baseCostEx?: number;
  /** Optional market price of the finished item (exalted) for the buy-vs-craft comparison. */
  buyPriceEx?: number | null;
  tradeUrl?: string | null;
  league?: string;
  /** Monte Carlo samples for the tail percentiles (default 3000). */
  nSims?: number;
  seed?: number;
  useFallbackPrices?: boolean;
}

function isParsedItem(x: unknown): x is ParsedCraftItem {
  return typeof x === 'object' && x !== null && 'baseType' in x && 'mods' in x && !(x instanceof CraftingState);
}

/** Exact single-step evaluator & Bellman policy-iteration PoE2 0.5.5 crafting planner. */
export class CraftingPlanner {
  engine: ModPoolEngine;

  constructor(engine?: ModPoolEngine) {
    this.engine = engine ?? sharedPoolEngine();
  }

  coerceState(base: string | BaseItemEntry, ilvl: number, startingState: StartingState): CraftingState {
    if (startingState instanceof CraftingState) return startingState.clone();
    if (isParsedItem(startingState)) return this.engine.parseStateFromItem(startingState);
    const b = typeof base === 'string' ? this.engine.resolveBase(base) : base;
    return new CraftingState({ base: b, ilvl, rarity: 'normal' });
  }

  /** Existing unfractured high-tier mods when the caller passed only missing targets. */
  identifyImplicitProtectedMods(state: CraftingState, specs: readonly TargetSpec[]): CraftingMod[] {
    if (!state.mods.length || specs.some(sp => specSatisfiedBy(sp, state))) return [];
    const blockedFams = new Set(specs.filter(sp => specBlockedByJunk(sp, state)).map(sp => sp.familyId));
    return state.mods.filter(m => !m.fractured && (m.displayTier <= 3 || m.isDesecrated) && !m.families.some(f => blockedFams.has(f)));
  }

  /** Exact TargetSpec matching `mod` (and higher tiers in the same ladder). */
  specForExistingMod(baseSlug: string, mod: CraftingMod): TargetSpec {
    let ladder = this.engine.getModTiers(baseSlug).filter(e => e.familyId === mod.familyId && e.affixSide === mod.affixSide
      && (e.modId === mod.modId || (e.sourcePool === 'normal' && e.displayTier <= mod.displayTier)));
    if (!ladder.length) ladder = this.engine.getModTiers(baseSlug).filter(e => e.modId === mod.modId);
    return {
      label: `${firstLine(mod.statText)} (<=T${mod.displayTier})`,
      affixSide: mod.affixSide,
      modType: mod.modType,
      familyId: mod.familyId,
      matchingModIds: new Set([mod.modId, ...ladder.map(e => e.modId)]),
      matchingEntries: ladder,
      maxDisplayTier: mod.displayTier,
      defaultedToT1: false,
    };
  }

  /** Pool-derived replacement cost for implicit protected non-target mods. */
  estimateProtectedReacquirePenalty(base: BaseItemEntry, ilvl: number, prot: readonly CraftingMod[], pb: PriceBook, baseCostEx: number, useFallbackPrices: boolean): number {
    if (!prot.length) return 0;
    const norm = new CraftingState({ base, ilvl, rarity: 'normal' });
    const transLv = this.engine.resolveLever('Orb of Transmutation');
    const transC = pb.priceOf(transLv, useFallbackPrices) || 0.02;
    let joint = 1;
    for (const pm of prot) {
      const ev = this.engine.evaluateAction(norm, new Set([pm.modId]), 'Orb of Transmutation');
      joint *= Math.max(1e-5, ev.hitProbability);
    }
    return Math.min(1_000_000, Math.max(500, (baseCostEx + transC + 1) / Math.max(1e-7, joint)));
  }

  solveMdp(base: string | BaseItemEntry, ilvl: number, specs: readonly TargetSpec[], pb: PriceBook, opts: SolveMdpOptions = {}): MdpSolution {
    const startingState = opts.startingState ?? null;
    const useFallbackPrices = opts.useFallbackPrices ?? true;
    const baseCostEx = opts.baseCostEx ?? 0;
    const init = this.coerceState(base, ilvl, startingState);
    const effCanRestart = opts.canRestart == null ? startingState === null || init.rarity === 'normal' : opts.canRestart;
    const mdpSpecs = [...specs];
    let extraMods: CraftingMod[] = [];
    let extraPenalty = 0;
    if ((opts.protectExisting ?? true) && startingState !== null) {
      const implicit = this.identifyImplicitProtectedMods(init, specs);
      if (implicit.length) {
        if (specs.length + implicit.length <= 3) {
          const fams = new Set(mdpSpecs.map(sp => sp.familyId));
          for (const pm of implicit) {
            if (!fams.has(pm.familyId)) {
              mdpSpecs.push(this.specForExistingMod(init.base.poe2dbSlug, pm));
              fams.add(pm.familyId);
            }
          }
        } else {
          extraMods = implicit;
          extraPenalty = this.estimateProtectedReacquirePenalty(init.base, init.ilvl, implicit, pb, baseCostEx, useFallbackPrices);
        }
      }
    }
    const solver = new CraftingMdpSolver(this.engine, init.base, init.ilvl, mdpSpecs, pb, baseCostEx, {
      canRestart: effCanRestart, useFallbackPrices, initState: init, extraProtectedMods: extraMods, extraProtectedPenaltyEx: extraPenalty,
    });
    return solver.solve(opts.includeNormalAnchor ?? false);
  }

  evaluateStep(base: string, ilvl: number, targetMods: readonly TargetInput[], opts: EvaluateStepOptions = {}): CraftActionEval[] {
    const startingState = opts.startingState ?? null;
    const useFallbackPrices = opts.useFallbackPrices ?? true;
    const maxCollat = opts.maxCollateralProb ?? 1;
    const protect = opts.protectExistingTargets ?? true;
    const lever = opts.lever ?? null;
    const state = this.coerceState(base, ilvl, startingState);
    const specs = targetMods.map(t => this.engine.resolveTarget(state.base.poe2dbSlug, t, state.ilvl));
    const unsat = specs.filter(sp => !specSatisfiedBy(sp, state));
    const active = unsat.length ? unsat : specs;
    const targetIds = new Set<string>();
    for (const sp of active) for (const id of sp.matchingModIds) targetIds.add(id);
    const protectedIds = new Set<string>();
    if (protect) {
      for (const sp of specs) if (specSatisfiedBy(sp, state)) for (const id of sp.matchingModIds) protectedIds.add(id);
      if (startingState !== null && !protectedIds.size && state.mods.length) {
        for (const m of this.identifyImplicitProtectedMods(state, specs)) protectedIds.add(m.modId);
      }
    }
    const pb = PriceBook.build(opts.prices, useFallbackPrices);
    const pairs: Array<[string, string[]]> = lever !== null
      ? [[lever, opts.omens ?? []]]
      : this.engine.enumerateLegalActions(state, targetIds, { includeRecovery: false, protectedIds }).map(a => [a.leverName, [...a.omens]]);
    const protActive = protect && protectedIds.size > 0;
    const scored: CraftActionEval[] = [];
    for (const [lvName, omList] of pairs) {
      const res = this.engine.evaluateAction(state, targetIds, lvName, omList, protectedIds);
      if (lever === null && res.hitProbability <= 0) continue;
      if (res.collateralRemoveProbability > maxCollat) continue;
      const stepCost = pb.actionCost(res.lever, res.omens, useFallbackPrices);
      if (stepCost === null) {
        if (lever !== null) {
          throw new CraftError(bi(
            `Missing positive market price for '${lvName}' (+ [${omList.join(', ')}]); refusing to price unknown currencies at 0.`,
            `缺少「${nameBi(lvName).zh}」${omList.length ? `（+ ${omList.map(o => nameBi(o).zh).join('、')}）` : ''}的有效市價；不會把未知通貨當作 0 計價。`,
          ));
        }
        continue;
      }
      const expAtt = res.hitProbability > 0 ? 1 / res.hitProbability : null;
      const expCost = expAtt !== null ? stepCost * expAtt : null;
      let note: Bi | null = res.notes.en ? res.notes : null;
      const addNote = (s: Bi): void => {
        note = note ? { en: `${note.en}; ${s.en}`, zh: `${note.zh}；${s.zh}` } : s;
      };
      if (res.collateralRemoveProbability > 0) {
        const p = pct(res.collateralRemoveProbability);
        addNote(bi(`collateral_risk=${p}`, `誤刪風險=${p}`));
      } else if (protActive) addNote(bi('collateral_risk=0.0%', '誤刪風險=0.0%'));
      const leverIdFull = res.omens.length ? [res.lever.leverId, ...res.omens.map(o => o.leverId)].join('+') : res.lever.leverId;
      scored.push({
        leverId: leverIdFull,
        actionLabel: actionLabelBi(res.lever.name, res.omens.map(o => o.name)),
        stepCostExalted: round(stepCost, 4),
        hitProbability: round(res.hitProbability, 6),
        expectedAttemptsToHit: expAtt !== null ? round(expAtt, 3) : null,
        expectedCostToHitExalted: expCost !== null ? round(expCost, 3) : null,
        eligiblePoolWeight: res.eligiblePoolWeight,
        targetWeight: res.targetWeight,
        notes: note,
        collateralProbability: res.collateralRemoveProbability,
      });
    }
    const key = (e: CraftActionEval): number[] => [
      protActive ? (e.collateralProbability === 0 ? 0 : 1) : 0,
      protActive ? round(e.collateralProbability, 6) : 0,
      e.expectedCostToHitExalted ?? INF,
      -e.hitProbability,
    ];
    return scored
      .map((e, i) => ({ e, i, k: key(e) }))
      .sort((a, b) => {
        for (let j = 0; j < a.k.length; j++) if (a.k[j] !== b.k[j]) return a.k[j] < b.k[j] ? -1 : 1;
        return a.i - b.i;
      })
      .map(x => x.e);
  }

  /** Canonical optimal playbook along the most-likely winning path under pi*. */
  extractPolicySteps(sol: MdpSolution, baseName: string, userSpecsCount: number): CraftPolicyStep[] {
    const steps: CraftPolicyStep[] = [];
    const hProb = [1, ...sol.states.slice(1).map((_, i) => sol.canRestart ? Math.max(0, 1 - sol.betas[i + 1]) : 1)];
    let curId = sol.initStateId;
    const visited = new Set<number>();
    let stepIdx = 0;
    const baseZh = nameBi(baseName).zh;
    while (curId !== TERM_ID && !visited.has(curId) && stepIdx < 12) {
      visited.add(curId);
      const actIdx = sol.policy[curId];
      if (actIdx < 0) break;
      const act = sol.actions[actIdx];
      const cur = sol.states[curId]!;
      const curV = sol.values[curId];
      const curHit = popcount(cur.hit);
      const tr = sol.transitions[curId].find(t => t.actionIdx === actIdx);
      if (!tr) break;
      const cands: Array<[number, number, number, number]> = [];
      for (const [nid, pr] of tr.outcomes) {
        if (nid === curId || visited.has(nid)) continue;
        cands.push([pr * hProb[nid], -sol.values[nid], nid, pr]);
      }
      if (!cands.length) break;
      cands.sort((a, b) => {
        for (let j = 0; j < 4; j++) if (a[j] !== b[j]) return a[j] > b[j] ? -1 : 1;
        return 0;
      });
      const topWin = cands[0][0];
      let best = cands[0][2];
      for (const [wm, , nid] of cands) {
        if (topWin > 0 && wm < 0.2 * topWin) break;
        if (nid === TERM_ID) {
          best = TERM_ID;
          break;
        }
        const ns = sol.states[nid]!;
        if (popcount(ns.hit) > curHit || ns.lock > cur.lock) {
          best = nid;
          break;
        }
      }
      const bestV = sol.values[best];
      let pProg = 0;
      for (const [nid, pr] of tr.outcomes) if (nid === best || (nid !== curId && sol.values[nid] <= bestV + 1e-6)) pProg += pr;
      stepIdx++;
      const rar = rarityBi(INT_TO_RARITY[cur.r]);
      const hitNow = Math.min(curHit, userSpecsCount);
      const locked = cur.lock !== 0;
      const whenState = bi(
        `${rar.en} ${baseName} (${hitNow}/${userSpecsCount} targets hit${locked ? ', fractured' : ''}, ${cur.p}P/${cur.s}S)`,
        `${rar.zh}${baseZh}（已命中 ${hitNow}/${userSpecsCount} 個目標${locked ? '，已破裂' : ''}，${cur.p} 前綴／${cur.s} 後綴）`,
      );
      const missActions = new Set<number>();
      for (const [nid] of tr.outcomes) if (nid !== TERM_ID && nid !== best && sol.values[nid] >= curV - 1e-6) missActions.add(sol.policy[nid]);
      let onMiss: OnMiss;
      if (locked) onMiss = 'repeat_on_fractured_base';
      else if (!sol.canRestart) onMiss = 'repair_or_whittle';
      else if (missActions.size === 1 && missActions.has(RESTART_ACTION)) onMiss = 'restart_base';
      else if (missActions.has(RESTART_ACTION)) onMiss = 'restart_base_or_continue';
      else onMiss = 'continue_policy';
      steps.push({
        stepIndex: stepIdx,
        whenState,
        recommendedAction: act.label,
        leverIds: [...act.leverIds],
        stepCostExalted: round(act.costEx, 4),
        transitionProbability: round(Math.min(1, Math.max(0, pProg)), 6),
        onMiss,
        onMissText: ON_MISS_TEXT[onMiss],
      });
      curId = best;
    }
    return steps;
  }

  /** (p50, p80, p95) via concrete rollouts + Doob h-transform success sampling under pi*. */
  simulateTailRiskCosts(sol: MdpSolution, init: CraftingState, baseCostEx: number, nSims: number, seed: number): [number, number, number] {
    const rng = new Rng(seed);
    const allTargetIds = new Set<string>();
    for (const sp of sol.specs) for (const id of sp.matchingModIds) allTargetIds.add(id);
    const initId = sol.initStateId;
    const exactV = sol.canRestart && initId === sol.normalStateId ? sol.restartCostEx : baseCostEx + sol.values[initId];
    if (initId === TERM_ID) return [0, 0, 0];
    const pSuccExact = sol.canRestart ? Math.max(0, Math.min(1, 1 - sol.betas[initId])) : 1;
    const trFor = (sid: number, a: number) => sol.transitions[sid].find(t => t.actionIdx === a)!;
    if (pSuccExact >= 1 - 1e-12) {
      let cur = initId;
      let det = baseCostEx;
      let isDet = true;
      const seen = new Set<number>();
      while (cur !== TERM_ID) {
        if (seen.has(cur)) {
          isDet = false;
          break;
        }
        seen.add(cur);
        const a = sol.policy[cur];
        if (a < 0) {
          isDet = false;
          break;
        }
        const tr = trFor(cur, a);
        if (tr.outcomes.length !== 1 || Math.abs(tr.outcomes[0][1] - 1) > 1e-9) {
          isDet = false;
          break;
        }
        det += tr.costEx;
        cur = tr.outcomes[0][0];
      }
      if (isDet) return [det, det, det];
    }
    const runConcrete = (): [boolean, number] => {
      let st = init.clone();
      let spend = baseCostEx;
      const maxSteps = sol.canRestart ? 20 : 250;
      for (let i = 0; i < maxSteps; i++) {
        const abs = sol.solver.abstractState(st);
        if (abs.hit === sol.fullHitMask) return [true, spend];
        const act = sol.actionForState(abs);
        if (act === null) return [false, spend];
        spend += act.costEx;
        st = this.engine.sampleTransition(st, act.lever.name, act.omens.map(o => o.name), allTargetIds, rng);
      }
      return [false, spend];
    };
    const hProb = [1, ...sol.states.slice(1).map((_, i) => sol.canRestart ? Math.max(0, 1 - sol.betas[i + 1]) : 1)];
    const sampleSuccess = (): number => {
      let cur = initId;
      let spend = baseCostEx;
      for (let i = 0; i < 500; i++) {
        if (cur === TERM_ID) return spend;
        const a = sol.policy[cur];
        if (a < 0) return spend;
        const tr = trFor(cur, a);
        spend += tr.costEx;
        const wn: Array<[number, number]> = [];
        let tot = 0;
        for (const [nid, pr] of tr.outcomes) {
          const w = pr * hProb[nid];
          if (w > 0) {
            wn.push([nid, w]);
            tot += w;
          }
        }
        if (tot <= 0) return spend;
        const r = rng.uniform(0, tot);
        let acc = 0;
        let picked = wn[wn.length - 1][0];
        for (const [nid, w] of wn) {
          acc += w;
          if (r <= acc) {
            picked = nid;
            break;
          }
        }
        cur = picked;
      }
      return spend;
    };
    const budget = Math.min(40, Math.max(16, Math.floor(nSims / 25)));
    const failCosts: number[] = [];
    const succCosts: number[] = [];
    for (let i = 0; i < budget; i++) {
      const [ok, c] = runConcrete();
      if (ok) {
        succCosts.push(c);
        if (succCosts.length >= 20 && (!sol.canRestart || failCosts.length >= 20)) break;
      } else failCosts.push(c);
    }
    const completed: number[] = [];
    if (!sol.canRestart) {
      completed.push(...succCosts);
      while (completed.length < nSims) completed.push(sampleSuccess());
    } else {
      if (succCosts.length < 20) for (let i = 0; i < 32; i++) succCosts.push(sampleSuccess());
      const meanSucc = succCosts.reduce((a, b) => a + b, 0) / succCosts.length;
      const meanAttempt = baseCostEx + sol.alphas[initId];
      const beta0 = Math.max(0, Math.min(1, sol.betas[initId]));
      const exactMeanFail = beta0 > 1e-12 ? Math.max(baseCostEx, (meanAttempt - pSuccExact * meanSucc) / beta0) : baseCostEx;
      let adjFails: number[] = [];
      let stdFail = 0;
      if (failCosts.length) {
        const emp = failCosts.reduce((a, b) => a + b, 0) / failCosts.length;
        const scale = emp > 1e-9 ? exactMeanFail / emp : 1;
        adjFails = failCosts.map(x => x * scale);
        stdFail = Math.sqrt(adjFails.reduce((a, x) => a + (x - exactMeanFail) ** 2, 0) / adjFails.length);
      }
      const logQ = beta0 > 0 ? Math.log(Math.max(1e-15, beta0)) : -1;
      for (let i = 0; i < nSims; i++) {
        let k = 0;
        if (!(pSuccExact >= 1 - 1e-12 || beta0 <= 1e-15)) {
          const u = Math.max(1e-15, rng.random());
          k = Math.floor(Math.log(u) / logQ);
        }
        const cSucc = rng.choice(succCosts);
        let cFail: number;
        if (k === 0) cFail = 0;
        else if (adjFails.length && k <= 16) {
          cFail = 0;
          for (let j = 0; j < k; j++) cFail += rng.choice(adjFails);
        } else if (stdFail > 0) cFail = Math.max(0, k * exactMeanFail + Math.sqrt(k) * stdFail * rng.gauss(0, 1));
        else cFail = k * exactMeanFail;
        completed.push(cFail + cSucc);
      }
    }
    completed.sort((a, b) => a - b);
    let p50 = percentile(completed, 0.5);
    let p80 = percentile(completed, 0.8);
    let p95 = percentile(completed, 0.95);
    if (!Number.isFinite(p50)) p50 = p80 = p95 = exactV;
    return [p50, p80, p95];
  }

  /**
   * Plan a craft: exact expected cost, tail percentiles, the optimal step-by-step policy and an
   * optional buy-vs-craft verdict. Typical 1-3 target plans take 10 ms - 1 s; 3 targets with
   * desecration targets on large pools can take a few seconds.
   */
  planCraft(base: string, ilvl = 82, targetMods: readonly TargetInput[] | null = null, opts: PlanCraftOptions = {}): CraftPlanResult {
    const t0 = performance.now();
    if (!targetMods || !targetMods.length) {
      throw new CraftError(bi('plan_craft requires at least 1 target modifier.', '製作規劃至少需要 1 個目標詞綴。'));
    }
    const startingState = opts.startingState ?? null;
    const useFallbackPrices = opts.useFallbackPrices ?? true;
    const baseCostEx = opts.baseCostEx ?? 0;
    const nSims = opts.nSims ?? 3000;
    const seed = opts.seed ?? 42;
    const init = this.coerceState(base, ilvl, startingState);
    const specs = targetMods.map(t => this.engine.resolveTarget(init.base.poe2dbSlug, t, init.ilvl));
    const reqP = specs.filter(s => s.affixSide === 'prefix').length;
    const reqS = specs.filter(s => s.affixSide === 'suffix').length;
    const b = init.base;
    if (reqP > b.maxPrefixes || reqS > b.maxSuffixes) {
      throw new CraftError(bi(
        `Targets require ${reqP}P/${reqS}S, exceeding ${b.name} slot limits (${b.maxPrefixes}P/${b.maxSuffixes}S).`,
        `目標需要 ${reqP} 前綴／${reqS} 後綴，超過「${nameBi(b.name).zh}」的上限（${b.maxPrefixes} 前綴／${b.maxSuffixes} 後綴）。`,
      ));
    }
    const fams = specs.map(s => s.familyId);
    if (new Set(fams).size < fams.length) {
      throw new CraftError(bi(
        `Target modifiers share mutually-exclusive family_id in [${fams.join(', ')}] and cannot coexist on the same item.`,
        `目標詞綴屬於互斥的同一詞綴群組（${fams.join('、')}），無法同時存在於同一件物品。`,
      ));
    }
    const pb = PriceBook.build(opts.prices, useFallbackPrices);
    const warnings: Bi[] = [];
    const unmeasured = specs.filter(sp => sp.matchingEntries.some(e => e.weightConfidence === 'equal_unmeasured')).map(sp => sp.label);
    if (unmeasured.length) {
      warnings.push(bi(
        `Uniform tier weights assumed on non-recombinatable pool for: ${unmeasured.join(', ')}.`,
        `以下目標的權重未經測量，假設各階級權重相同：${unmeasured.join('、')}。`,
      ));
    }
    warnings.push(...this.engine.findEssenceTierShortcuts(init.base, init.ilvl, specs));

    const candidates = this.evaluateStep(init.base.name, init.ilvl, specs, {
      startingState: init, prices: opts.prices, useFallbackPrices, maxCollateralProb: startingState === null ? 0 : 1,
    }).slice(0, 8);

    const sol = this.solveMdp(init.base, init.ilvl, specs, pb, {
      startingState: startingState !== null ? init : null, baseCostEx,
      canRestart: startingState === null || init.rarity === 'normal', useFallbackPrices, protectExisting: true,
    });
    const policySteps = this.extractPolicySteps(sol, init.base.name, specs.length);

    let expCost: number;
    let pSucc: number;
    if (sol.initStateId === TERM_ID) {
      expCost = 0;
      pSucc = 1;
    } else if (sol.canRestart && sol.initStateId === sol.normalStateId) {
      expCost = sol.restartCostEx;
      pSucc = Math.max(1e-9, Math.min(1, 1 - sol.betas[sol.initStateId]));
    } else {
      expCost = baseCostEx + sol.values[sol.initStateId];
      pSucc = sol.canRestart ? Math.max(1e-9, Math.min(1, 1 - sol.betas[sol.initStateId])) : 1;
    }
    let p50: number, p80: number, p95: number;
    if (!Number.isFinite(expCost)) {
      expCost = 0;
      p50 = p80 = p95 = 0;
      warnings.push(bi('No finite-cost crafting path found from the current item state.', '從目前物品狀態找不到可完成的製作路徑。'));
    } else {
      [p50, p80, p95] = this.simulateTailRiskCosts(sol, init, baseCostEx, nSims, seed);
    }
    if (pb.usedFallback) {
      warnings.unshift(bi(
        'Used reference Patch 0.5.5 fallback currency quotes for unpriced items; pass live prices for real-time market accuracy.',
        '部分通貨沒有即時報價，已改用 0.5.5 版參考價格；提供即時市價可提高準確度。',
      ));
    }
    const div = pb.divineRateEx;
    const expDiv = div !== null && div > 0 ? expCost / div : null;

    let trade: TradeVsCraftComparison | null = null;
    const buy = opts.buyPriceEx;
    if (buy != null) {
      const diff = buy - expCost;
      let rec: TradeVsCraftComparison['recommendation'];
      let rationale: Bi;
      const f1 = (x: number): string => x.toFixed(1);
      if (Math.abs(diff) <= 0.05 * Math.max(buy, expCost, 1)) {
        rec = 'tie';
        rationale = bi(
          `Market price (${f1(buy)} Ex) is within 5% of expected craft cost (${f1(expCost)} Ex); buying avoids p80 tail risk (${f1(p80)} Ex).`,
          `市價（${f1(buy)} 崇高石）與預期製作成本（${f1(expCost)} 崇高石）相差不到 5%；直接購買可避開 p80 尾端風險（${f1(p80)} 崇高石）。`,
        );
      } else if (buy < expCost) {
        rec = 'buy';
        rationale = bi(
          `Buy on market: saves ${f1(expCost - buy)} Ex on average vs crafting (${f1(expCost)} Ex expected, ${f1(p80)} Ex p80).`,
          `建議直接購買：平均比自己製作省 ${f1(expCost - buy)} 崇高石（預期 ${f1(expCost)} 崇高石，p80 為 ${f1(p80)} 崇高石）。`,
        );
      } else {
        rec = 'craft';
        rationale = bi(
          `Craft it: expected cost (${f1(expCost)} Ex, p80=${f1(p80)} Ex) saves ${f1(buy - expCost)} Ex vs market (${f1(buy)} Ex).`,
          `建議自己製作：預期成本 ${f1(expCost)} 崇高石（p80 為 ${f1(p80)} 崇高石），比市價（${f1(buy)} 崇高石）省 ${f1(buy - expCost)} 崇高石。`,
        );
      }
      trade = {
        recommendation: rec, marketPriceExalted: round(buy, 2), expectedCraftExalted: round(expCost, 2), savingsExalted: round(diff, 2),
        tradeUrl: opts.tradeUrl ?? null, rationale,
      };
    }
    return {
      baseType: init.base.name,
      baseTypeText: nameBi(init.base.name),
      itemLevel: init.ilvl,
      league: opts.league ?? DEFAULT_LEAGUE,
      targetDescriptions: specs.map(s => s.label),
      baseCostExalted: round(baseCostEx, 3),
      expectedCostExalted: round(expCost, 2),
      expectedCostDivine: expDiv !== null ? round(expDiv, 3) : null,
      p50CostExalted: round(p50, 2),
      p80CostExalted: round(p80, 2),
      p95CostExalted: round(p95, 2),
      successProbabilityPerBase: round(pSucc, 6),
      policySteps,
      candidateActions: candidates,
      tradeVsCraft: trade,
      warnings,
      usedFallbackPrices: pb.usedFallback,
      weights: WEIGHTS_INFO,
      timingMs: round(performance.now() - t0, 1),
    };
  }
}
