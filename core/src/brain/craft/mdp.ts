// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
// Exact Howard policy-iteration Bellman MDP over compact abstract crafting states (planner.py
// CraftingMdpSolver / MdpSolution). Abstract state = (rarity, hit_mask, blocked_mask, P, S,
// desecrated flag, has_fractured, locked_hit_mask, can_whittle_safely, no_* tags).
import { CraftError, actionLabelBi, bi } from './text.ts';
import { ActionTransitionKernel, applyFloorExemption, exactThreeChoiceUnveilProb } from './pool.ts';
import { specBlockedByJunk, specSatisfiedBy } from './types.ts';
import type { Bi } from './text.ts';
import type { ModPoolEngine, OperatorKind } from './pool.ts';
import type { PriceBook } from './prices.ts';
import type { AffixSide, BaseItemEntry, CraftingMod, CraftingState, LeverEntry, ModEntry, TargetSpec } from './types.ts';

/** Interned abstract MDP state; identical states are the same object within one solver. */
export interface St {
  readonly r: number;
  readonly hit: number;
  readonly blk: number;
  readonly p: number;
  readonly s: number;
  /** 0 none, 1 desecrated junk prefix, 2 desecrated junk suffix, 3 desecrated hit. */
  readonly d: number;
  readonly f: boolean;
  readonly lock: number;
  readonly cw: boolean;
  readonly tags: string;
  readonly key: string;
}

type Dist = Array<[St, number]>;

export const TERM_ID = 0;
export const RESTART_ACTION = -1;
const INF = Number.POSITIVE_INFINITY;
/** Safety cap on reachable abstract states (poe2brain has none; real crafts stay far below). */
export const MAX_MDP_STATES = 250_000;

export function popcount(x: number): number {
  let n = 0;
  let v = x >>> 0;
  while (v) {
    v &= v - 1;
    n++;
  }
  return n;
}

const RARITY_TO_INT: Record<string, number> = { normal: 0, magic: 1, rare: 2 };

export interface MdpAction {
  readonly actionIdx: number;
  readonly lever: LeverEntry;
  readonly omens: readonly LeverEntry[];
  readonly kind: OperatorKind;
  readonly costEx: number;
  readonly floor: number;
  readonly sideCon: AffixSide | null;
  readonly bossCon: string | null;
  readonly hasWhittling: boolean;
  readonly hasLight: boolean;
  readonly hasEchoes: boolean;
  readonly hasCatalysing: boolean;
  readonly hasGreaterExalt: boolean;
  readonly forcedMod: ModEntry | null;
  readonly forcedTargetIdx: number | null;
  readonly label: Bi;
  readonly leverIds: readonly string[];
  readonly isRecovery: boolean;
}

interface PoolBucket {
  wP: number;
  wS: number;
  hitW: number[];
  blkW: number[];
  junkP: number;
  junkS: number;
  junkPLvls: Array<[number, number]>;
  junkSLvls: Array<[number, number]>;
  avgJunkFamWP: number;
  avgJunkFamWS: number;
  eligP: Array<[ModEntry, number]>;
  eligS: Array<[ModEntry, number]>;
}

function lowJunkFrac(b: PoolBucket, isPrefix: boolean, threshold: number): number {
  const tot = isPrefix ? b.junkP : b.junkS;
  if (tot <= 0) return 0;
  let acc = 0;
  for (const [lvl, w] of isPrefix ? b.junkPLvls : b.junkSLvls) {
    if (lvl < threshold) acc += w;
    else break;
  }
  return acc / tot;
}

export interface StateTransitions {
  actionIdx: number;
  costEx: number;
  /** (next_state_id, probability) */
  outcomes: Array<[number, number]>;
  extraPenaltyEx: number;
}

type Packed = Array<[number, Array<[number, number]>]>;

/** Gaussian elimination with partial pivoting for SCC linear systems (dense rows, sparse updates). */
export function solveSparseLinear(n: number, rowsIn: Array<Array<[number, number]>>, bA: number[], bB: number[] | null): [number[], number[]] {
  const mat: Float64Array[] = [];
  for (let i = 0; i < n; i++) {
    const r = new Float64Array(n);
    for (const [j, v] of rowsIn[i]) r[j] += v;
    mat.push(r);
  }
  const ra = [...bA];
  const rb = bB !== null ? [...bB] : null;
  for (let col = 0; col < n; col++) {
    let piv = col;
    let maxV = Math.abs(mat[col][col]);
    for (let r = col + 1; r < n; r++) {
      const av = Math.abs(mat[r][col]);
      if (av > maxV) {
        maxV = av;
        piv = r;
      }
    }
    if (maxV <= 1e-15) continue;
    if (piv !== col) {
      [mat[col], mat[piv]] = [mat[piv], mat[col]];
      [ra[col], ra[piv]] = [ra[piv], ra[col]];
      if (rb) [rb[col], rb[piv]] = [rb[piv], rb[col]];
    }
    const rowC = mat[col];
    const invD = 1 / rowC[col];
    const nz: number[] = [];
    for (let c = col + 1; c < n; c++) if (rowC[c] !== 0) nz.push(c);
    const rcA = ra[col];
    const rcB = rb ? rb[col] : 0;
    for (let r = col + 1; r < n; r++) {
      const rowR = mat[r];
      const v = rowR[col];
      if (v === 0) continue;
      const factor = v * invD;
      rowR[col] = 0;
      for (const c of nz) rowR[c] -= factor * rowC[c];
      ra[r] -= factor * rcA;
      if (rb) rb[r] -= factor * rcB;
    }
  }
  const xa = new Array<number>(n).fill(0);
  const xb = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    const rowR = mat[r];
    const diag = rowR[r];
    if (Math.abs(diag) <= 1e-15) continue;
    let sa = ra[r];
    let sb = rb ? rb[r] : 0;
    for (let c = r + 1; c < n; c++) {
      const v = rowR[c];
      if (v !== 0) {
        sa -= v * xa[c];
        if (rb) sb -= v * xb[c];
      }
    }
    xa[r] = sa / diag;
    if (rb) xb[r] = sb / diag;
  }
  return [xa, xb];
}

/** Iterative Tarjan SCC over nodes 1..n-1, in reverse topological order. */
export function tarjanSccs(nNodes: number, adj: number[][]): number[][] {
  let counter = 0;
  const indices = new Int32Array(nNodes).fill(-1);
  const low = new Int32Array(nNodes);
  const onStack = new Uint8Array(nNodes);
  const stack: number[] = [];
  const sccs: number[][] = [];
  const csNode: number[] = [];
  const csEdge: number[] = [];
  for (let start = 1; start < nNodes; start++) {
    if (indices[start] !== -1) continue;
    csNode.push(start);
    csEdge.push(0);
    indices[start] = low[start] = counter++;
    stack.push(start);
    onStack[start] = 1;
    while (csNode.length) {
      const top = csNode.length - 1;
      const v = csNode[top];
      const ei = csEdge[top];
      const nb = adj[v];
      if (ei < nb.length) {
        csEdge[top] = ei + 1;
        const w = nb[ei];
        if (w === 0) continue;
        if (indices[w] === -1) {
          indices[w] = low[w] = counter++;
          stack.push(w);
          onStack[w] = 1;
          csNode.push(w);
          csEdge.push(0);
        } else if (onStack[w] && indices[w] < low[v]) low[v] = indices[w];
      } else {
        csNode.pop();
        csEdge.pop();
        if (low[v] === indices[v]) {
          const comp: number[] = [];
          for (;;) {
            const w = stack.pop()!;
            onStack[w] = 0;
            comp.push(w);
            if (w === v) break;
          }
          sccs.push(comp);
        }
        if (csNode.length) {
          const parent = csNode[csNode.length - 1];
          if (low[v] < low[parent]) low[parent] = low[v];
        }
      }
    }
  }
  return sccs;
}

export class MdpSolution {
  states: Array<St | null>;
  stateToId: Map<St, number>;
  actions: MdpAction[];
  transitions: StateTransitions[][];
  values: number[];
  alphas: number[];
  betas: number[];
  /** action index, RESTART_ACTION (-1) or -2 (terminal / unreachable). */
  policy: number[];
  restartCostEx: number;
  normalStateId: number | null;
  initStateId: number;
  canRestart: boolean;
  specs: TargetSpec[];
  fullHitMask: number;
  solver: CraftingMdpSolver;

  constructor(f: Omit<MdpSolution, 'actionForState' | 'qValueForAction' | 'evalSingleActionQ' | 'decomposeQ' | 'idOf'>) {
    this.states = f.states;
    this.stateToId = f.stateToId;
    this.actions = f.actions;
    this.transitions = f.transitions;
    this.values = f.values;
    this.alphas = f.alphas;
    this.betas = f.betas;
    this.policy = f.policy;
    this.restartCostEx = f.restartCostEx;
    this.normalStateId = f.normalStateId;
    this.initStateId = f.initStateId;
    this.canRestart = f.canRestart;
    this.specs = f.specs;
    this.fullHitMask = f.fullHitMask;
    this.solver = f.solver;
  }

  idOf(st: St): number | undefined {
    let sid = this.stateToId.get(st);
    if (sid === undefined && st.cw) sid = this.stateToId.get(this.solver.noCw(st));
    return sid;
  }

  actionForState(st: St): MdpAction | null {
    const sid = this.idOf(st);
    if (sid === undefined || sid === TERM_ID) return null;
    const a = this.policy[sid];
    return a < 0 ? null : this.actions[a];
  }

  /** (q_total_ex, miss_cost_ex, hit_prob) for (state, lever, omens) if it is in the solved action set. */
  qValueForAction(stateId: number, leverName: string, omens: readonly string[]): [number, number, number] | null {
    const key = omens.join('\u0001');
    for (const tr of this.transitions[stateId]) {
      const act = this.actions[tr.actionIdx];
      if (act.lever.name === leverName && act.omens.map(o => o.name).join('\u0001') === key) return this.decomposeQ(stateId, tr);
    }
    return null;
  }

  /** Exact Bellman (q_total_ex, miss_cost_ex, hit_prob) for any legal action. */
  evalSingleActionQ(stateId: number, lever: LeverEntry, omens: readonly LeverEntry[], costEx: number): [number, number, number] | null {
    const existing = this.qValueForAction(stateId, lever.name, omens.map(o => o.name));
    if (existing !== null) return existing;
    const st = this.states[stateId];
    if (!st) return null;
    const kernel = this.solver.engine.kernel;
    const spec = kernel.operatorFor(lever);
    if (spec === null) return null;
    const flags = ActionTransitionKernel.parseOmenFlags(omens);
    let forcedMod: ModEntry | null = null;
    let forcedTi: number | null = null;
    if (spec.isDeterministicForced) {
      forcedMod = this.solver.engine.lookupForcedModEntry(this.solver.base, lever);
      if (forcedMod !== null) {
        const fid = forcedMod.modId;
        const ti = this.specs.findIndex(sp => sp.matchingModIds.has(fid));
        if (ti >= 0) forcedTi = ti;
      }
    }
    const tmp: MdpAction = {
      actionIdx: -1, lever, omens, kind: spec.kind, costEx, floor: spec.minModLevel, sideCon: flags.sideCon, bossCon: flags.bossCon,
      hasWhittling: flags.hasWhittling, hasLight: flags.hasLight, hasEchoes: flags.hasEchoes, hasCatalysing: flags.hasCatalysing,
      hasGreaterExalt: flags.hasGreaterExalt, forcedMod, forcedTargetIdx: forcedTi, label: actionLabelBi(lever.name),
      leverIds: [lever.leverId, ...omens.map(o => o.leverId)], isRecovery: false,
    };
    const exp = this.solver.expandAction(st, tmp);
    if (exp === null) return null;
    const [raw, pen] = exp;
    if (!raw.length) return null;
    const curHit = popcount(st.hit);
    let q = costEx + pen;
    let pHit = 0;
    let miss = pen;
    for (const [nst, pr] of raw) {
      if (pr <= 0) continue;
      if (nst.hit === this.fullHitMask) {
        pHit += pr;
        continue;
      }
      const nid = this.idOf(nst);
      const vn = nid !== undefined ? this.values[nid] : this.restartCostEx;
      if (!Number.isFinite(vn)) return null;
      q += pr * vn;
      if (popcount(nst.hit) > curHit) pHit += pr;
      else miss += pr * vn;
    }
    return [q, miss, pHit];
  }

  decomposeQ(stateId: number, tr: StateTransitions): [number, number, number] {
    const cur = this.states[stateId];
    const curHit = cur ? popcount(cur.hit) : 0;
    let q = tr.costEx + tr.extraPenaltyEx;
    let pHit = 0;
    let miss = tr.extraPenaltyEx;
    for (const [nid, pr] of tr.outcomes) {
      const vn = this.values[nid];
      q += pr * vn;
      if (nid === TERM_ID) pHit += pr;
      else {
        const ns = this.states[nid];
        if ((ns ? popcount(ns.hit) : 0) > curHit) pHit += pr;
        else miss += pr * vn;
      }
    }
    return [q, miss, pHit];
  }
}

export interface SolverOptions {
  canRestart: boolean;
  useFallbackPrices: boolean;
  initState: CraftingState;
  extraProtectedMods?: readonly CraftingMod[];
  extraProtectedPenaltyEx?: number;
}

/** Exact Howard policy-iteration Bellman MDP solver over compact PoE2 crafting states. */
export class CraftingMdpSolver {
  engine: ModPoolEngine;
  base: BaseItemEntry;
  ilvl: number;
  specs: TargetSpec[];
  k: number;
  fullHitMask: number;
  priceBook: PriceBook;
  baseCostEx: number;
  canRestart: boolean;
  useFallbackPrices: boolean;
  initState: CraftingState;
  maxP: number;
  maxS: number;
  useCatalyst: boolean;
  catalystTag: string | null;
  quality: number;
  specIsPrefix: boolean[];
  specFams: string[];
  specIds: Array<ReadonlySet<string>>;
  specAddsNoTags: string[][];
  specHitReqLvls: number[];
  fixedFracJunkP: number;
  fixedFracJunkS: number;
  fixedExtraFams: Set<string>;
  impProtP: number;
  impProtS: number;
  impMinLvl: number;
  impPenaltyEx: number;
  baseNoTags: string;
  hasBlockingTiers: boolean[];
  actions: MdpAction[];

  private intern = new Map<string, St>();
  private noTagsCache = new Map<number, string>();
  private tagSetCache = new Map<string, Set<string>>();
  private poolCache = new Map<string, PoolBucket>();
  private singleDrawCache = new Map<string, Dist>();
  private alchemyCache = new Map<string, Dist>();
  private unveilCache = new Map<string, [number, Array<[number, number]>, number, number]>();
  private hasPerfEss: boolean;
  private prefixTargetMask: number;
  private suffixTargetMask: number;
  private actionsNormal: MdpAction[];
  private actionsMagic: MdpAction[];
  private actionsRareExalt: MdpAction[];
  private actionsRareChaos: MdpAction[];
  private actionsRareAnnul: MdpAction[];
  private actionsRarePerf: MdpAction[];
  private actionsRareFrac: MdpAction[];
  private actionsRareBone: MdpAction[];

  constructor(engine: ModPoolEngine, base: BaseItemEntry, ilvl: number, specs: readonly TargetSpec[], priceBook: PriceBook, baseCostEx: number, opts: SolverOptions) {
    this.engine = engine;
    this.base = base;
    this.ilvl = ilvl;
    this.specs = [...specs];
    this.k = specs.length;
    this.fullHitMask = (1 << this.k) - 1;
    this.priceBook = priceBook;
    this.baseCostEx = baseCostEx;
    this.canRestart = opts.canRestart;
    this.useFallbackPrices = opts.useFallbackPrices;
    const init = opts.initState;
    this.initState = init;
    this.maxP = base.maxPrefixes;
    this.maxS = base.maxSuffixes;
    this.useCatalyst = init.quality > 0 && !!init.catalystTag;
    this.catalystTag = init.catalystTag;
    this.quality = init.quality;
    this.specIsPrefix = specs.map(sp => sp.affixSide === 'prefix');
    this.specFams = specs.map(sp => sp.familyId);
    this.specIds = specs.map(sp => sp.matchingModIds);
    this.specAddsNoTags = specs.map(sp => sp.matchingEntries.length ? sp.matchingEntries[0].addsTags.filter(t => t.startsWith('no_')).sort() : []);
    this.specHitReqLvls = specs.map(sp => {
      const concrete = init.mods.filter(m => sp.matchingModIds.has(m.modId)).map(m => m.requiredLevel);
      if (concrete.length) return Math.min(...concrete);
      if (sp.matchingEntries.length) return Math.min(...sp.matchingEntries.map(e => e.requiredLevel));
      return 1;
    });
    const allSpecIds = new Set<string>();
    for (const sp of specs) for (const id of sp.matchingModIds) allSpecIds.add(id);
    const extra = opts.extraProtectedMods ?? [];
    this.fixedFracJunkP = init.mods.filter(m => m.fractured && !allSpecIds.has(m.modId) && m.affixSide === 'prefix').length;
    this.fixedFracJunkS = init.mods.filter(m => m.fractured && !allSpecIds.has(m.modId) && m.affixSide === 'suffix').length;
    this.fixedExtraFams = new Set<string>();
    for (const m of init.mods) if (m.fractured && !allSpecIds.has(m.modId)) for (const f of m.families) this.fixedExtraFams.add(f);
    for (const m of extra) for (const f of m.families) this.fixedExtraFams.add(f);
    this.impProtP = extra.filter(m => !m.fractured && m.affixSide === 'prefix').length;
    this.impProtS = extra.filter(m => !m.fractured && m.affixSide === 'suffix').length;
    this.impMinLvl = extra.length ? Math.min(...extra.map(m => m.requiredLevel)) : 999;
    this.impPenaltyEx = opts.extraProtectedPenaltyEx ?? 0;
    const baseNo = new Set(base.tags.filter(t => t.startsWith('no_')));
    for (const m of init.mods) if (m.fractured && !allSpecIds.has(m.modId)) for (const t of m.addsTags) if (t.startsWith('no_')) baseNo.add(t);
    this.baseNoTags = [...baseNo].sort().join(',');

    this.hasBlockingTiers = specs.map(sp => engine.getModTiers(base.poe2dbSlug, 'normal').some(m =>
      m.requiredLevel <= ilvl && m.weight > 0 && m.familyId === sp.familyId && !sp.matchingModIds.has(m.modId)));

    this.actions = this.compileActions();
    this.hasPerfEss = this.actions.some(a => a.kind === 'perfect_essence_or_alloy');
    this.prefixTargetMask = 0;
    this.suffixTargetMask = 0;
    for (let i = 0; i < this.k; i++) {
      if (this.specIsPrefix[i]) this.prefixTargetMask |= 1 << i;
      else this.suffixTargetMask |= 1 << i;
    }
    const of = (pred: (a: MdpAction) => boolean): MdpAction[] => this.actions.filter(pred);
    this.actionsNormal = of(a => a.kind === 'transmute' || a.kind === 'alchemy');
    this.actionsMagic = of(a => a.kind === 'augment' || a.kind === 'regal' || a.kind === 'regular_essence' || a.kind === 'alchemy'
      || (a.kind === 'annul' && !a.hasLight && a.sideCon === null));
    this.actionsRareExalt = of(a => a.kind === 'exalt');
    this.actionsRareChaos = of(a => a.kind === 'chaos');
    this.actionsRareAnnul = of(a => a.kind === 'annul');
    this.actionsRarePerf = of(a => a.kind === 'perfect_essence_or_alloy');
    this.actionsRareFrac = of(a => a.kind === 'fracture');
    this.actionsRareBone = of(a => a.kind === 'desecration_bone');
  }

  mk(r: number, hit: number, blk: number, p: number, s: number, d: number, f: boolean, lock: number, cw: boolean, tags: string): St {
    const key = `${r},${hit},${blk},${p},${s},${d},${f ? 1 : 0},${lock},${cw ? 1 : 0},${tags}`;
    let st = this.intern.get(key);
    if (st === undefined) {
      st = { r, hit, blk, p, s, d, f, lock, cw, tags, key };
      this.intern.set(key, st);
    }
    return st;
  }

  noCw(st: St): St {
    return st.cw ? this.mk(st.r, st.hit, st.blk, st.p, st.s, st.d, st.f, st.lock, false, st.tags) : st;
  }

  private noTagsForHitMask(hit: number): string {
    let c = this.noTagsCache.get(hit);
    if (c === undefined) {
      const tags = new Set(this.baseNoTags ? this.baseNoTags.split(',') : []);
      for (let i = 0; i < this.k; i++) if (hit & (1 << i)) for (const t of this.specAddsNoTags[i]) tags.add(t);
      c = [...tags].sort().join(',');
      this.noTagsCache.set(hit, c);
    }
    return c;
  }

  private minHitReqLvl(hit: number, locked: number): number {
    let mn = 999;
    for (let i = 0; i < this.k; i++) if ((hit & (1 << i)) && !(locked & (1 << i))) mn = Math.min(mn, this.specHitReqLvls[i]);
    if (this.impProtP + this.impProtS > 0) mn = Math.min(mn, this.impMinLvl);
    return mn;
  }

  abstractState(state: CraftingState): St {
    let hit = 0;
    let blk = 0;
    let locked = 0;
    this.specs.forEach((sp, i) => {
      if (specSatisfiedBy(sp, state)) {
        hit |= 1 << i;
        if (state.mods.some(m => m.fractured && sp.matchingModIds.has(m.modId))) locked |= 1 << i;
      } else if (specBlockedByJunk(sp, state)) blk |= 1 << i;
    });
    const allHit = new Set<string>();
    for (const sp of this.specs) for (const id of sp.matchingModIds) allHit.add(id);
    let desec = 0;
    if (state.hasDesecrated) {
      const junk = state.mods.filter(m => m.isDesecrated && !m.fractured && !allHit.has(m.modId));
      desec = junk.length ? (junk[0].affixSide === 'prefix' ? 1 : 2) : 3;
    }
    const r = RARITY_TO_INT[state.rarity] ?? 2;
    const imp = this.impProtP + this.impProtS;
    let minJunk = 999;
    let minHit = 999;
    for (const m of state.mods) {
      if (m.fractured) continue;
      const hiTier = m.displayTier <= 3 || m.isDesecrated;
      if (!allHit.has(m.modId) && (imp === 0 || !hiTier)) minJunk = Math.min(minJunk, m.requiredLevel);
      if (allHit.has(m.modId) || (imp > 0 && hiTier)) minHit = Math.min(minHit, m.requiredLevel);
    }
    const cw = r === 2 && minJunk < minHit && minHit < 999;
    return this.mk(r, hit, blk, state.prefixCount, state.suffixCount, desec, state.hasFractured, locked, cw, this.noTagsForHitMask(hit));
  }

  private canonWhittle(r: number, hit: number, blk: number, p: number, s: number, f: boolean, locked: number, cw: boolean): boolean {
    if (r !== 2 || !cw) return false;
    const unfracHits = popcount(hit & ~locked) + this.impProtP + this.impProtS;
    if (unfracHits <= 0) return false;
    const [hp, hs] = this.maskSideCounts(hit, blk);
    let remNon = (p - hp - this.impProtP - this.fixedFracJunkP) + (s - hs - this.impProtS - this.fixedFracJunkS);
    if (f && locked === 0 && this.fixedFracJunkP + this.fixedFracJunkS === 0) remNon -= 1;
    return remNon > 0;
  }

  private maskSideCounts(hit: number, blk: number): [number, number, number, number] {
    let hp = 0, hs = 0, bp = 0, bs = 0;
    for (let i = 0; i < this.k; i++) {
      const bit = 1 << i;
      if (hit & bit) {
        if (this.specIsPrefix[i]) hp++;
        else hs++;
      } else if (blk & bit) {
        if (this.specIsPrefix[i]) bp++;
        else bs++;
      }
    }
    return [hp, hs, bp, bs];
  }

  private compileActions(): MdpAction[] {
    const out: MdpAction[] = [];
    const kernel = this.engine.kernel;
    const ufb = this.useFallbackPrices;
    const tryAdd = (lever: LeverEntry, omenNames: readonly string[], kind: OperatorKind, extra: { forcedMod?: ModEntry; forcedTargetIdx?: number; isRecovery?: boolean } = {}): void => {
      const omens = omenNames.map(o => this.engine.resolveLever(o));
      const cost = this.priceBook.actionCost(lever, omens, ufb);
      if (cost === null || cost <= 0) return;
      const flags = ActionTransitionKernel.parseOmenFlags(omens);
      out.push({
        actionIdx: out.length, lever, omens, kind, costEx: cost, floor: lever.minModLevelFloor || 1, sideCon: flags.sideCon,
        bossCon: flags.bossCon, hasWhittling: flags.hasWhittling, hasLight: flags.hasLight, hasEchoes: flags.hasEchoes,
        hasCatalysing: flags.hasCatalysing, hasGreaterExalt: flags.hasGreaterExalt, forcedMod: extra.forcedMod ?? null,
        forcedTargetIdx: extra.forcedTargetIdx ?? null, label: actionLabelBi(lever.name, omens.map(o => o.name)),
        leverIds: [lever.leverId, ...omens.map(o => o.leverId)], isRecovery: extra.isRecovery ?? false,
      });
    };
    for (const sp of kernel.operatorsOfKind('transmute')) tryAdd(sp.lever, [], 'transmute');
    for (const sp of kernel.operatorsOfKind('augment')) tryAdd(sp.lever, [], 'augment');
    for (const sp of kernel.operatorsOfKind('alchemy')) {
      tryAdd(sp.lever, [], 'alchemy');
      tryAdd(sp.lever, ['Omen of Sinistral Alchemy'], 'alchemy');
      tryAdd(sp.lever, ['Omen of Dextral Alchemy'], 'alchemy');
    }
    for (const sp of kernel.operatorsOfKind('regal')) {
      tryAdd(sp.lever, [], 'regal');
      tryAdd(sp.lever, ['Omen of Sinistral Coronation'], 'regal');
      tryAdd(sp.lever, ['Omen of Dextral Coronation'], 'regal');
    }
    const geOmen = this.priceBook.priceOf(this.engine.resolveLever('Omen of Greater Exaltation'), ufb);
    for (const sp of kernel.operatorsOfKind('exalt')) {
      tryAdd(sp.lever, [], 'exalt');
      tryAdd(sp.lever, ['Omen of Sinistral Exaltation'], 'exalt');
      tryAdd(sp.lever, ['Omen of Dextral Exaltation'], 'exalt');
      const exP = this.priceBook.priceOf(sp.lever, ufb);
      // Exalt + Greater Exaltation beats two sequential Exalts only when c(Omen) < c(Exalt)
      if (geOmen !== null && exP !== null && geOmen < exP) tryAdd(sp.lever, ['Omen of Greater Exaltation'], 'exalt');
      if (this.useCatalyst) tryAdd(sp.lever, ['Omen of Catalysing Exaltation'], 'exalt');
    }
    for (const sp of kernel.operatorsOfKind('chaos')) {
      tryAdd(sp.lever, [], 'chaos');
      tryAdd(sp.lever, ['Omen of Whittling'], 'chaos');
      tryAdd(sp.lever, ['Omen of Sinistral Erasure'], 'chaos');
      tryAdd(sp.lever, ['Omen of Dextral Erasure'], 'chaos');
    }
    for (const sp of kernel.operatorsOfKind('annul')) {
      tryAdd(sp.lever, [], 'annul', { isRecovery: true });
      tryAdd(sp.lever, ['Omen of Sinistral Annulment'], 'annul', { isRecovery: true });
      tryAdd(sp.lever, ['Omen of Dextral Annulment'], 'annul', { isRecovery: true });
      tryAdd(sp.lever, ['Omen of Light'], 'annul', { isRecovery: true });
    }
    const bestPer = (kind: OperatorKind, skipAbyss: boolean): Map<number, [number, LeverEntry, ModEntry]> => {
      const best = new Map<number, [number, LeverEntry, ModEntry]>();
      for (const sp of kernel.operatorsOfKind(kind)) {
        if (skipAbyss && sp.lever.name === 'Essence of the Abyss') continue;
        const forced = this.engine.lookupForcedModEntry(this.base, sp.lever);
        if (forced === null) continue;
        const cost = this.priceBook.priceOf(sp.lever, ufb);
        if (cost === null || cost <= 0) continue;
        this.specs.forEach((tsp, ti) => {
          if (tsp.matchingModIds.has(forced.modId)) {
            const prev = best.get(ti);
            if (prev === undefined || cost < prev[0]) best.set(ti, [cost, sp.lever, forced]);
          }
        });
      }
      return best;
    };
    for (const [ti, [, lv, fm]] of bestPer('regular_essence', false)) tryAdd(lv, [], 'regular_essence', { forcedMod: fm, forcedTargetIdx: ti });
    for (const [ti, [, lv, fm]] of bestPer('perfect_essence_or_alloy', true)) {
      tryAdd(lv, [], 'perfect_essence_or_alloy', { forcedMod: fm, forcedTargetIdx: ti });
      tryAdd(lv, ['Omen of Sinistral Crystallisation'], 'perfect_essence_or_alloy', { forcedMod: fm, forcedTargetIdx: ti });
      tryAdd(lv, ['Omen of Dextral Crystallisation'], 'perfect_essence_or_alloy', { forcedMod: fm, forcedTargetIdx: ti });
    }
    if (this.k >= 2 || this.impProtP + this.impProtS > 0) {
      for (const sp of kernel.operatorsOfKind('fracture')) tryAdd(sp.lever, [], 'fracture');
    }
    const desecIds = new Set(this.engine.getModTiers(this.base.poe2dbSlug, 'desecrated').map(m => m.modId));
    const hasDesecTarget = this.specs.some(sp => [...sp.matchingModIds].some(id => desecIds.has(id)));
    const targetBossTags = new Set<string>();
    for (const sp of this.specs) for (const e of sp.matchingEntries) if (e.sourcePool === 'desecrated' && e.bossTag !== null) targetBossTags.add(e.bossTag);
    const bossOmen: Array<[string, string]> = [['amanamu', 'Omen of the Liege'], ['kurgal', 'Omen of the Blackblooded'], ['ulaman', 'Omen of the Sovereign']];
    for (const sp of kernel.operatorsOfKind('desecration_bone')) {
      if (sp.lever.leverId === 'altered_collarbone') continue;
      if (!this.engine.leverMatchesBaseClass(this.base, sp.lever)) continue;
      if (sp.maxItemLevel !== null && this.ilvl > sp.maxItemLevel) continue;
      tryAdd(sp.lever, [], 'desecration_bone');
      tryAdd(sp.lever, ['Omen of Sinistral Necromancy'], 'desecration_bone');
      tryAdd(sp.lever, ['Omen of Dextral Necromancy'], 'desecration_bone');
      if (hasDesecTarget) {
        tryAdd(sp.lever, ['Omen of Abyssal Echoes'], 'desecration_bone');
        if (sp.compatibleOmens.includes('omen_of_the_liege')) {
          for (const [tag, omen] of bossOmen) {
            if (targetBossTags.has(tag)) {
              tryAdd(sp.lever, [omen], 'desecration_bone');
              tryAdd(sp.lever, [omen, 'Omen of Abyssal Echoes'], 'desecration_bone');
            }
          }
        }
      }
    }
    return out;
  }

  private tagSet(tags: string): Set<string> {
    let s = this.tagSetCache.get(tags);
    if (s === undefined) {
      s = new Set(this.base.tags);
      if (tags) for (const t of tags.split(',')) s.add(t);
      s.add('default');
      this.tagSetCache.set(tags, s);
    }
    return s;
  }

  private getPoolBucket(noTags: string, occ: number, sourcePool = 'normal', bossTag: string | null = null, floor = 1, useCatalyst = false): PoolBucket {
    const key = `${noTags}|${occ}|${sourcePool}|${bossTag}|${floor}|${useCatalyst ? 1 : 0}`;
    const cached = this.poolCache.get(key);
    if (cached) return cached;
    const blocked = new Set(this.fixedExtraFams);
    for (let i = 0; i < this.k; i++) if (occ & (1 << i)) blocked.add(this.specFams[i]);
    const effTags = this.tagSet(noTags);
    const pools = sourcePool !== 'desecrated_combined' ? [sourcePool] : ['normal', 'desecrated'];
    let raw: Array<[ModEntry, number]> = [];
    for (const pname of pools) {
      for (const mod of this.engine.getModTiers(this.base.poe2dbSlug, pname)) {
        if (mod.affixSide !== 'prefix' && mod.affixSide !== 'suffix') continue;
        if (mod.requiredLevel > this.ilvl) continue;
        if (bossTag !== null && mod.bossTag !== bossTag) continue;
        if (mod.families.some(f => blocked.has(f))) continue;
        if (!this.engine.isTagEligible(mod, effTags)) continue;
        let w = bossTag !== null && pname === 'desecrated' ? 1000 : mod.weight;
        if (w <= 0) continue;
        if (useCatalyst && this.catalystTag && this.quality > 0 && mod.modTags.includes(this.catalystTag)) w = Math.round(w * (1 + this.quality / 20));
        raw.push([mod, w]);
      }
    }
    if (floor > 1) raw = applyFloorExemption(raw, floor);

    const hitW = new Array<number>(this.k).fill(0);
    const blkW = new Array<number>(this.k).fill(0);
    let wP = 0, wS = 0, junkP = 0, junkS = 0;
    const jpL = new Map<number, number>();
    const jsL = new Map<number, number>();
    const jfP = new Map<string, number>();
    const jfS = new Map<string, number>();
    const eligP: Array<[ModEntry, number]> = [];
    const eligS: Array<[ModEntry, number]> = [];
    const openFam = new Map<string, number>();
    for (let i = 0; i < this.k; i++) if (!(occ & (1 << i))) openFam.set(this.specFams[i], i);
    for (const [mod, w] of raw) {
      const isP = mod.affixSide === 'prefix';
      if (isP) {
        wP += w;
        eligP.push([mod, w]);
      } else {
        wS += w;
        eligS.push([mod, w]);
      }
      let matched = false;
      for (let i = 0; i < this.k; i++) {
        if ((occ & (1 << i)) === 0 && this.specIds[i].has(mod.modId)) {
          hitW[i] += w;
          matched = true;
          break;
        }
      }
      if (matched) continue;
      const bti = openFam.get(mod.familyId);
      if (bti !== undefined) {
        blkW[bti] += w;
        continue;
      }
      if (isP) {
        junkP += w;
        jpL.set(mod.requiredLevel, (jpL.get(mod.requiredLevel) ?? 0) + w);
        jfP.set(mod.familyId, (jfP.get(mod.familyId) ?? 0) + w);
      } else {
        junkS += w;
        jsL.set(mod.requiredLevel, (jsL.get(mod.requiredLevel) ?? 0) + w);
        jfS.set(mod.familyId, (jfS.get(mod.familyId) ?? 0) + w);
      }
    }
    const sq = (mp: Map<string, number>): number => {
      let s = 0;
      for (const v of mp.values()) s += v * v;
      return s;
    };
    const bucket: PoolBucket = {
      wP, wS, hitW, blkW, junkP, junkS,
      junkPLvls: [...jpL.entries()].sort((a, b) => a[0] - b[0]),
      junkSLvls: [...jsL.entries()].sort((a, b) => a[0] - b[0]),
      avgJunkFamWP: junkP > 0 ? sq(jfP) / junkP : 0,
      avgJunkFamWS: junkS > 0 ? sq(jfS) / junkS : 0,
      eligP, eligS,
    };
    this.poolCache.set(key, bucket);
    return bucket;
  }

  /** Exact single-draw transition distribution from `state`. */
  private singleDrawDist(state: St, nri: number, sideCon: AffixSide | null, floor: number, useCatalyst = false, junkSubP = 0, junkSubS = 0): Dist {
    const useCache = junkSubP === 0 && junkSubS === 0;
    const ckey = `${state.key}|${nri}|${sideCon}|${floor}|${useCatalyst ? 1 : 0}`;
    if (useCache) {
      const c = this.singleDrawCache.get(ckey);
      if (c) return c;
    }
    const { hit, blk, p: pc, s: sc, d: desec, f: hasFrac, lock, cw, tags } = state;
    const maxP = nri === 1 ? 1 : this.maxP;
    const maxS = nri === 1 ? 1 : this.maxS;
    const openP = pc < maxP && sideCon !== 'suffix';
    const openS = sc < maxS && sideCon !== 'prefix';
    if (!openP && !openS) {
      if (useCache) this.singleDrawCache.set(ckey, []);
      return [];
    }
    const b = this.getPoolBucket(tags, hit | blk, 'normal', null, floor, useCatalyst);
    const effJP = openP ? Math.max(0, b.junkP - junkSubP) : 0;
    const effJS = openS ? Math.max(0, b.junkS - junkSubS) : 0;
    const wp = openP ? b.wP - b.junkP + effJP : 0;
    const ws = openS ? b.wS - b.junkS + effJS : 0;
    const wTot = wp + ws;
    if (wTot <= 0) return [];
    const invW = 1 / wTot;
    const dist = new Map<St, number>();
    const add = (st: St, pr: number): void => {
      if (pr <= 0) return;
      dist.set(st, (dist.get(st) ?? 0) + pr);
    };
    const minHit = this.minHitReqLvl(hit, lock);
    for (let i = 0; i < this.k; i++) {
      const bit = 1 << i;
      if ((hit | blk) & bit) continue;
      const isP = this.specIsPrefix[i];
      if (isP && !openP) continue;
      if (!isP && !openS) continue;
      const np = pc + (isP ? 1 : 0);
      const ns = sc + (isP ? 0 : 1);
      const hw = b.hitW[i];
      if (hw > 0) {
        const nhit = hit | bit;
        const ncw = this.canonWhittle(nri, nhit, blk, np, ns, hasFrac, lock, cw);
        add(this.mk(nri, nhit, blk, np, ns, desec, hasFrac, lock, ncw, this.noTagsForHitMask(nhit)), hw * invW);
      }
      const bw = b.blkW[i];
      if (bw > 0) {
        const nblk = blk | bit;
        if (nri === 2 && !cw && minHit < 999) {
          const cwYes = this.canonWhittle(nri, hit, nblk, np, ns, hasFrac, lock, true);
          add(this.mk(nri, hit, nblk, np, ns, desec, hasFrac, lock, cwYes, tags), bw * invW);
        } else {
          const ncw = this.canonWhittle(nri, hit, nblk, np, ns, hasFrac, lock, cw);
          add(this.mk(nri, hit, nblk, np, ns, desec, hasFrac, lock, ncw, tags), bw * invW);
        }
      }
    }
    for (const [isP, jw] of [[true, effJP], [false, effJS]] as Array<[boolean, number]>) {
      if (jw <= 0) continue;
      const np = pc + (isP ? 1 : 0);
      const ns = sc + (isP ? 0 : 1);
      const pr = jw * invW;
      if (nri === 2 && !cw && minHit < 999) {
        const pLow = lowJunkFrac(b, isP, minHit);
        if (pLow > 0) {
          const cwYes = this.canonWhittle(nri, hit, blk, np, ns, hasFrac, lock, true);
          add(this.mk(nri, hit, blk, np, ns, desec, hasFrac, lock, cwYes, tags), pr * pLow);
        }
        if (pLow < 1) add(this.mk(nri, hit, blk, np, ns, desec, hasFrac, lock, false, tags), pr * (1 - pLow));
      } else {
        const ncw = this.canonWhittle(nri, hit, blk, np, ns, hasFrac, lock, cw);
        add(this.mk(nri, hit, blk, np, ns, desec, hasFrac, lock, ncw, tags), pr);
      }
    }
    const res = [...dist.entries()];
    if (useCache) this.singleDrawCache.set(ckey, res);
    return res;
  }

  private alchemyDist(sideCon: AffixSide | null): Dist {
    const ck = String(sideCon);
    const cached = this.alchemyCache.get(ck);
    if (cached) return cached;
    const blank = this.mk(2, 0, 0, 0, 0, 0, false, 0, false, this.baseNoTags);
    let sides: Array<AffixSide | null>;
    if (sideCon === 'prefix') {
      const n = Math.min(4, this.maxP);
      sides = [...Array<AffixSide>(n).fill('prefix'), ...Array<AffixSide>(Math.max(0, 4 - n)).fill('suffix')];
    } else if (sideCon === 'suffix') {
      const n = Math.min(4, this.maxS);
      sides = [...Array<AffixSide>(n).fill('suffix'), ...Array<AffixSide>(Math.max(0, 4 - n)).fill('prefix')];
    } else sides = Array<AffixSide | null>(Math.min(4, this.maxP + this.maxS)).fill(null);
    let cur = new Map<St, number>([[blank, 1]]);
    for (const ds of sides) {
      const nxt = new Map<St, number>();
      const add = (st: St, p: number): void => {
        nxt.set(st, (nxt.get(st) ?? 0) + p);
      };
      for (const [st, pr] of cur) {
        if (pr <= 0) continue;
        if (st.hit === this.fullHitMask) {
          add(st, pr);
          continue;
        }
        const b = this.getPoolBucket(st.tags, st.hit | st.blk, 'normal', null, 1);
        const [hp, hs, bp, bs] = this.maskSideCounts(st.hit, st.blk);
        const jpUsed = Math.max(0, st.p - hp - bp);
        const jsUsed = Math.max(0, st.s - hs - bs);
        const sub = this.singleDrawDist(st, 2, ds, 1, false, jpUsed * b.avgJunkFamWP, jsUsed * b.avgJunkFamWS);
        if (!sub.length) add(st, pr);
        else for (const [st2, p2] of sub) add(st2, pr * p2);
      }
      cur = nxt;
    }
    const res = [...cur.entries()];
    this.alchemyCache.set(ck, res);
    return res;
  }

  /** Exact removal distribution (outcomes, implicit-protected-mod hit probability). */
  private removeOneDist(state: St, sideCon: AffixSide | null, whittling = false, onlyDesecrated = false): [Dist, number] {
    const { r, hit, blk, p: pc, s: sc, d: desec, f: hasFrac, lock, cw } = state;
    const [hp, hs, bp, bs] = this.maskSideCounts(hit, blk);
    let fjP = this.fixedFracJunkP;
    let fjS = this.fixedFracJunkS;
    if (hasFrac && lock === 0 && fjP + fjS === 0) {
      if (pc - hp - bp > 0) fjP = 1;
      else if (sc - hs - bs > 0) fjS = 1;
    }
    const remJP = Math.max(0, pc - hp - bp - this.impProtP - fjP);
    const remJS = Math.max(0, sc - hs - bs - this.impProtS - fjS);

    if (onlyDesecrated) {
      if (r !== 2 || (desec !== 1 && desec !== 2)) return [[], 0];
      const out = new Map<St, number>();
      const add = (st: St, p: number): void => {
        out.set(st, (out.get(st) ?? 0) + p);
      };
      const isPSide = desec === 1;
      const totNh = isPSide ? remJP + bp : remJS + bs;
      if (totNh <= 0) return [[], 0];
      const inv = 1 / totNh;
      const np = isPSide ? pc - 1 : pc;
      const ns = isPSide ? sc : sc - 1;
      const remJ = isPSide ? remJP : remJS;
      if (remJ > 0) {
        const ncw = this.canonWhittle(r, hit, blk, np, ns, hasFrac, lock, cw);
        add(this.mk(r, hit, blk, np, ns, 0, hasFrac, lock, ncw, state.tags), remJ * inv);
      }
      for (let i = 0; i < this.k; i++) {
        const bit = 1 << i;
        if ((blk & bit) && this.specIsPrefix[i] === isPSide) {
          const nblk = blk & ~bit;
          const ncw = this.canonWhittle(r, hit, nblk, np, ns, hasFrac, lock, cw);
          add(this.mk(r, hit, nblk, np, ns, 0, hasFrac, lock, ncw, state.tags), inv);
        }
      }
      return [[...out.entries()], 0];
    }

    let remHits: number[] = [];
    let remBlks: number[] = [];
    for (let i = 0; i < this.k; i++) {
      const bit = 1 << i;
      const isP = this.specIsPrefix[i];
      if (sideCon === 'prefix' && !isP) continue;
      if (sideCon === 'suffix' && isP) continue;
      if ((hit & bit) && !(lock & bit)) remHits.push(i);
      else if (blk & bit) remBlks.push(i);
    }
    let rjP = sideCon !== 'suffix' ? remJP : 0;
    let rjS = sideCon !== 'prefix' ? remJS : 0;
    let riP = sideCon !== 'suffix' ? this.impProtP : 0;
    let riS = sideCon !== 'prefix' ? this.impProtS : 0;
    if (whittling) {
      const nNonhit = remBlks.length + rjP + rjS;
      const nUnfracHit = remHits.length + riP + riS;
      if (nUnfracHit === 0 || (cw && nNonhit > 0)) {
        remHits = [];
        riP = 0;
        riS = 0;
      } else if (nUnfracHit > 0) {
        remBlks = [];
        rjP = 0;
        rjS = 0;
      }
    }
    const nRem = remHits.length + remBlks.length + rjP + rjS + riP + riS;
    if (nRem <= 0) return [[], 0];
    const invN = 1 / nRem;
    const out = new Map<St, number>();
    const add = (st: St, p: number): void => {
      out.set(st, (out.get(st) ?? 0) + p);
    };
    const impProb = (riP + riS) * invN;
    for (const i of remHits) {
      const bit = 1 << i;
      const nhit = hit & ~bit;
      const np = pc - (this.specIsPrefix[i] ? 1 : 0);
      const ns = sc - (this.specIsPrefix[i] ? 0 : 1);
      const nd = desec === 3 && nhit === 0 ? 0 : desec;
      const ncw = this.canonWhittle(r, nhit, blk, np, ns, hasFrac, lock, cw);
      add(this.mk(r, nhit, blk, np, ns, nd, hasFrac, lock, ncw, this.noTagsForHitMask(nhit)), invN);
    }
    const totPAll = bp + remJP;
    const totSAll = bs + remJS;
    const pClrP = desec === 1 && totPAll > 0 ? 1 / totPAll : 0;
    const pClrS = desec === 2 && totSAll > 0 ? 1 / totSAll : 0;
    for (const i of remBlks) {
      const bit = 1 << i;
      const nblk = blk & ~bit;
      const isP = this.specIsPrefix[i];
      const np = pc - (isP ? 1 : 0);
      const ns = sc - (isP ? 0 : 1);
      const pClr = isP ? pClrP : pClrS;
      const ncw = this.canonWhittle(r, hit, nblk, np, ns, hasFrac, lock, whittling ? false : cw);
      if (pClr > 0) add(this.mk(r, hit, nblk, np, ns, 0, hasFrac, lock, ncw, state.tags), invN * pClr);
      if (pClr < 1) add(this.mk(r, hit, nblk, np, ns, desec, hasFrac, lock, ncw, state.tags), invN * (1 - pClr));
    }
    for (const [isP, cnt] of [[true, rjP], [false, rjS]] as Array<[boolean, number]>) {
      if (cnt <= 0) continue;
      const np = pc - (isP ? 1 : 0);
      const ns = sc - (isP ? 0 : 1);
      const pClr = isP ? pClrP : pClrS;
      const ncw = this.canonWhittle(r, hit, blk, np, ns, hasFrac, lock, whittling ? false : cw);
      const pr = cnt * invN;
      if (pClr > 0) add(this.mk(r, hit, blk, np, ns, 0, hasFrac, lock, ncw, state.tags), pr * pClr);
      if (pClr < 1) add(this.mk(r, hit, blk, np, ns, desec, hasFrac, lock, ncw, state.tags), pr * (1 - pClr));
    }
    return [[...out.entries()], impProb];
  }

  /** (p_any_hit, [(target_idx, p_i)], p_miss_prefix, p_miss_suffix) for a 3-choice unveil. */
  private boneUnveilProbs(noTags: string, occ: number, openP: boolean, openS: boolean, sideCon: AffixSide | null, bossCon: string | null, floor: number, echoes: boolean): [number, Array<[number, number]>, number, number] {
    const key = `${noTags}|${occ}|${openP}|${openS}|${sideCon}|${bossCon}|${floor}|${echoes}`;
    const cached = this.unveilCache.get(key);
    if (cached) return cached;
    const effP = openP && sideCon !== 'suffix';
    const effS = openS && sideCon !== 'prefix';
    const done = (res: [number, Array<[number, number]>, number, number]): typeof res => {
      this.unveilCache.set(key, res);
      return res;
    };
    if (!effP && !effS) return done([0, [], 0, 0]);
    const poolMode = bossCon ? 'desecrated' : 'desecrated_combined';
    const b = this.getPoolBucket(noTags, occ, poolMode, bossCon, floor);
    const elig: Array<[ModEntry, number]> = [];
    if (effP) elig.push(...b.eligP);
    if (effS) elig.push(...b.eligS);
    if (!elig.length) return done([0, [], 0, 0]);
    const missing = new Set<string>();
    const openTargets: number[] = [];
    for (let i = 0; i < this.k; i++) {
      if ((occ & (1 << i)) === 0 && ((this.specIsPrefix[i] && effP) || (!this.specIsPrefix[i] && effS)) && b.hitW[i] > 0) {
        for (const id of this.specIds[i]) missing.add(id);
        openTargets.push(i);
      }
    }
    let pAny = 0;
    let perT: Array<[number, number]> = [];
    if (missing.size) {
      pAny = exactThreeChoiceUnveilProb(elig, missing);
      if (echoes) pAny = 1 - (1 - pAny) ** 2;
      if (openTargets.length === 1) perT = [[openTargets[0], pAny]];
      else {
        const raw: Array<[number, number]> = openTargets.map(ti => {
          let pi = exactThreeChoiceUnveilProb(elig, this.specIds[ti]);
          if (echoes) pi = 1 - (1 - pi) ** 2;
          return [ti, pi];
        });
        const sPi = raw.reduce((a, [, p]) => a + p, 0);
        const scale = sPi > 0 ? pAny / sPi : 0;
        perT = raw.filter(([, p]) => p > 0).map(([ti, p]) => [ti, p * scale]);
      }
    }
    const mwP = effP ? b.wP : 0;
    const mwS = effS ? b.wS : 0;
    const mt = mwP + mwS;
    return done([pAny, perT, mt > 0 ? mwP / mt : 0, mt > 0 ? mwS / mt : 0]);
  }

  /** (next_state_probs, extra_penalty_ex), or null when the action is illegal in `state`. */
  expandAction(state: St, act: MdpAction, remCache?: Map<string, [Dist, number]>): [Dist, number] | null {
    const { r, hit, blk, p: pc, s: sc, d: desec, f: hasFrac, lock, cw, tags } = state;
    const getRem = (side: AffixSide | null, whit = false, light = false): [Dist, number] => {
      if (!remCache) return this.removeOneDist(state, side, whit, light);
      const ck = `${side}|${whit}|${light}`;
      let got = remCache.get(ck);
      if (got === undefined) {
        got = this.removeOneDist(state, side, whit, light);
        remCache.set(ck, got);
      }
      return got;
    };
    const accumulate = (): { out: Map<St, number>; add: (st: St, p: number) => void } => {
      const out = new Map<St, number>();
      return { out, add: (st, p) => out.set(st, (out.get(st) ?? 0) + p) };
    };

    switch (act.kind) {
      case 'transmute': {
        if (r !== 0) return null;
        const d = this.singleDrawDist(state, 1, null, act.floor);
        return d.length ? [d, 0] : null;
      }
      case 'augment': {
        if (r !== 1 || (pc >= 1 && sc >= 1)) return null;
        const d = this.singleDrawDist(state, 1, null, act.floor);
        return d.length ? [d, 0] : null;
      }
      case 'alchemy': {
        if (r !== 0 && r !== 1) return null;
        if (r === 1 && hasFrac) return null;
        const pen = r === 1 && this.impProtP + this.impProtS > 0 ? this.impPenaltyEx : 0;
        const d = this.alchemyDist(act.sideCon);
        return d.length ? [d, pen] : null;
      }
      case 'regal': {
        if (r !== 1) return null;
        const d = this.singleDrawDist(state, 2, act.sideCon, act.floor);
        return d.length ? [d, 0] : null;
      }
      case 'exalt': {
        if (r !== 2) return null;
        let openP = this.maxP - pc;
        let openS = this.maxS - sc;
        if (act.sideCon === 'prefix') openS = 0;
        else if (act.sideCon === 'suffix') openP = 0;
        if (openP + openS <= 0) return null;
        if (act.hasGreaterExalt) {
          if (openP + openS < 2) return null;
          const d1 = this.singleDrawDist(state, 2, act.sideCon, act.floor, act.hasCatalysing);
          if (!d1.length) return null;
          const b0 = this.getPoolBucket(tags, hit | blk, 'normal', null, act.floor, act.hasCatalysing);
          const { out, add } = accumulate();
          for (const [st1, pr1] of d1) {
            if (st1.hit === this.fullHitMask) {
              add(st1, pr1);
              continue;
            }
            const addedJP = st1.p > pc && st1.hit === hit && st1.blk === blk;
            const addedJS = st1.s > sc && st1.hit === hit && st1.blk === blk;
            const d2 = this.singleDrawDist(st1, 2, act.sideCon, act.floor, act.hasCatalysing,
              addedJP ? b0.avgJunkFamWP : 0, addedJS ? b0.avgJunkFamWS : 0);
            if (!d2.length) add(st1, pr1);
            else for (const [st2, pr2] of d2) add(st2, pr1 * pr2);
          }
          return [[...out.entries()], 0];
        }
        const d = this.singleDrawDist(state, 2, act.sideCon, act.floor, act.hasCatalysing);
        return d.length ? [d, 0] : null;
      }
      case 'regular_essence': {
        if (r !== 1 || act.forcedMod === null || act.forcedTargetIdx === null) return null;
        const bit = 1 << act.forcedTargetIdx;
        if ((hit | blk) & bit) return null;
        const isP = act.forcedMod.affixSide === 'prefix';
        if (isP && pc >= this.maxP) return null;
        if (!isP && sc >= this.maxS) return null;
        const nhit = hit | bit;
        const np = pc + (isP ? 1 : 0);
        const ns = sc + (isP ? 0 : 1);
        const ncw = this.canonWhittle(2, nhit, blk, np, ns, false, 0, false);
        return [[[this.mk(2, nhit, blk, np, ns, 0, false, 0, ncw, this.noTagsForHitMask(nhit)), 1]], 0];
      }
      case 'perfect_essence_or_alloy': {
        if (r !== 2 || act.forcedMod === null || act.forcedTargetIdx === null) return null;
        const bit = 1 << act.forcedTargetIdx;
        if (hit & bit) return null;
        const [remDist, impProb] = getRem(act.sideCon);
        if (!remDist.length && impProb <= 0) return null;
        const isP = act.forcedMod.affixSide === 'prefix';
        const { out, add } = accumulate();
        let anyAdded = false;
        for (const [sub, pr] of remDist) {
          const canFit = (isP ? sub.p < this.maxP : sub.s < this.maxS) && ((sub.hit | sub.blk) & bit) === 0;
          let nxt = sub;
          if (canFit) {
            anyAdded = true;
            const nh = sub.hit | bit;
            const np = sub.p + (isP ? 1 : 0);
            const ns = sub.s + (isP ? 0 : 1);
            const ncw = this.canonWhittle(sub.r, nh, sub.blk, np, ns, sub.f, sub.lock, sub.cw);
            nxt = this.mk(sub.r, nh, sub.blk, np, ns, sub.d, sub.f, sub.lock, ncw, this.noTagsForHitMask(nh));
          }
          add(nxt, pr);
        }
        if (!anyAdded) return null;
        return [[...out.entries()], impProb * this.impPenaltyEx];
      }
      case 'annul': {
        if ((r !== 1 && r !== 2) || pc + sc <= 0) return null;
        if (act.hasLight && (r !== 2 || (desec !== 1 && desec !== 2))) return null;
        if (r === 1 && act.sideCon !== null) return null;
        const [remDist, impProb] = getRem(act.sideCon, false, act.hasLight);
        if (!remDist.length) return null;
        return [remDist, impProb * this.impPenaltyEx];
      }
      case 'chaos': {
        if (r !== 2 || pc + sc <= 0) return null;
        const [remDist, impProb] = getRem(act.sideCon, act.hasWhittling);
        if (!remDist.length) return null;
        const { out, add } = accumulate();
        for (const [sub, pr] of remDist) {
          const ad = this.singleDrawDist(sub, 2, null, act.floor);
          if (!ad.length) add(sub, pr);
          else for (const [st2, pr2] of ad) add(st2, pr * pr2);
        }
        return [[...out.entries()], impProb * this.impPenaltyEx];
      }
      case 'fracture': {
        if (r !== 2 || hasFrac || pc + sc < 4) return null;
        if (hit === 0) return null;
        const kMods = pc + sc;
        const invK = 1 / kMods;
        const { out, add } = accumulate();
        let nHits = 0;
        for (let i = 0; i < this.k; i++) {
          const bit = 1 << i;
          if (hit & bit) {
            nHits++;
            const ncw = this.canonWhittle(2, hit, blk, pc, sc, true, bit, cw);
            add(this.mk(2, hit, blk, pc, sc, desec, true, bit, ncw, tags), invK);
          }
        }
        const nNon = kMods - nHits;
        if (nNon > 0) {
          const ncw = this.canonWhittle(2, hit, blk, pc, sc, true, 0, cw);
          add(this.mk(2, hit, blk, pc, sc, desec, true, 0, ncw, tags), nNon * invK);
        }
        return [[...out.entries()], 0];
      }
      case 'desecration_bone': {
        if (r !== 2 || desec !== 0) return null;
        const needsOverwrite = pc + sc >= this.maxP + this.maxS
          || (act.sideCon === 'prefix' && pc >= this.maxP)
          || (act.sideCon === 'suffix' && sc >= this.maxS);
        let pre: Dist;
        let impProb: number;
        if (needsOverwrite) {
          [pre, impProb] = getRem(act.sideCon);
          if (!pre.length) return null;
        } else {
          pre = [[state, 1]];
          impProb = 0;
        }
        const { out, add } = accumulate();
        let anyUnveil = false;
        for (const [sub, pr] of pre) {
          const [pAny, perT, pmP, pmS] = this.boneUnveilProbs(sub.tags, sub.hit | sub.blk, sub.p < this.maxP, sub.s < this.maxS,
            act.sideCon, act.bossCon, act.floor, act.hasEchoes);
          if (pAny <= 0 && pmP <= 0 && pmS <= 0) {
            add(sub, pr);
            continue;
          }
          anyUnveil = true;
          let used = 0;
          for (const [ti, pti] of perT) {
            const bit = 1 << ti;
            const nh = sub.hit | bit;
            const np = sub.p + (this.specIsPrefix[ti] ? 1 : 0);
            const ns = sub.s + (this.specIsPrefix[ti] ? 0 : 1);
            const ncw = this.canonWhittle(sub.r, nh, sub.blk, np, ns, sub.f, sub.lock, sub.cw);
            add(this.mk(sub.r, nh, sub.blk, np, ns, 3, sub.f, sub.lock, ncw, this.noTagsForHitMask(nh)), pr * pti);
            used += pti;
          }
          const pMiss = Math.max(0, 1 - used);
          if (pMiss > 0) {
            const mP = sub.p < this.maxP ? pmP : 0;
            const mS = sub.s < this.maxS ? pmS : 0;
            const mTot = mP + mS;
            if (mTot <= 0) add(sub, pr * pMiss);
            else {
              if (mP > 0) {
                const ncw = this.canonWhittle(sub.r, sub.hit, sub.blk, sub.p + 1, sub.s, sub.f, sub.lock, sub.cw);
                add(this.mk(sub.r, sub.hit, sub.blk, sub.p + 1, sub.s, 1, sub.f, sub.lock, ncw, sub.tags), pr * pMiss * (mP / mTot));
              }
              if (mS > 0) {
                const ncw = this.canonWhittle(sub.r, sub.hit, sub.blk, sub.p, sub.s + 1, sub.f, sub.lock, sub.cw);
                add(this.mk(sub.r, sub.hit, sub.blk, sub.p, sub.s + 1, 2, sub.f, sub.lock, ncw, sub.tags), pr * pMiss * (mS / mTot));
              }
            }
          }
        }
        if (!anyUnveil || !out.size) return null;
        return [[...out.entries()], impProb * this.impPenaltyEx];
      }
    }
    return null;
  }

  /** Policy evaluation (alpha = expected cost to finish or restart, beta = restart probability). */
  private static evaluatePolicy(n: number, policy: number[], packed: Packed[], canRestart: boolean, prevAl: number[], prevBe: number[]): [number[], number[]] {
    const adj: number[][] = new Array(n);
    adj[0] = [];
    for (let s = 1; s < n; s++) {
      const pl = policy[s];
      adj[s] = pl >= 0 ? packed[s][pl][1].filter(([nid]) => nid !== 0).map(([nid]) => nid) : [];
    }
    const sccs = tarjanSccs(n, adj);
    const al = new Array<number>(n).fill(0);
    const be = new Array<number>(n).fill(0);
    for (const comp of sccs) {
      if (comp.length === 1) {
        const s = comp[0];
        const pl = policy[s];
        if (pl === RESTART_ACTION) {
          al[s] = 0;
          be[s] = 1;
        } else if (pl < 0) {
          al[s] = INF;
          be[s] = 0;
        } else {
          const [bc, outs] = packed[s][pl];
          let pSelf = 0;
          let sa = bc;
          let sb = 0;
          for (const [nid, pr] of outs) {
            if (nid === s) pSelf += pr;
            else if (nid !== 0) {
              sa += pr * al[nid];
              sb += pr * be[nid];
            }
          }
          const denom = 1 - pSelf;
          if (denom <= 1e-15) {
            al[s] = INF;
            be[s] = canRestart ? 1 : 0;
          } else {
            al[s] = sa / denom;
            be[s] = sb / denom;
          }
        }
        continue;
      }
      const m = comp.length;
      const pos = new Map<number, number>();
      comp.forEach((node, i) => pos.set(node, i));
      if (m <= 320) {
        const rowsL: Array<Array<[number, number]>> = [];
        const rhsA = new Array<number>(m).fill(0);
        const rhsB = canRestart ? new Array<number>(m).fill(0) : null;
        comp.forEach((s, idx) => {
          const ent: Array<[number, number]> = [[idx, 1]];
          const [bc, outs] = packed[s][policy[s]];
          let ra = bc;
          let rb = 0;
          for (const [nid, pr] of outs) {
            const j = pos.get(nid);
            if (j !== undefined) ent.push([j, -pr]);
            else if (nid !== 0) {
              ra += pr * al[nid];
              if (rhsB) rb += pr * be[nid];
            }
          }
          rowsL.push(ent);
          rhsA[idx] = ra;
          if (rhsB) rhsB[idx] = rb;
        });
        const [solA, solB] = solveSparseLinear(m, rowsL, rhsA, rhsB);
        comp.forEach((s, idx) => {
          al[s] = solA[idx];
          if (rhsB) be[s] = solB[idx];
        });
      } else {
        // Warm-started Gauss-Seidel fallback only for giant SCCs (m > 320)
        for (const s of comp) {
          if (prevAl[s] < INF) {
            al[s] = prevAl[s];
            be[s] = prevBe[s];
          }
        }
        for (let it = 0; it < 600; it++) {
          let maxRel = 0;
          for (const s of comp) {
            const [bc, outs] = packed[s][policy[s]];
            let na = bc;
            let nb = 0;
            for (const [nid, pr] of outs) {
              if (nid !== 0) {
                na += pr * al[nid];
                nb += pr * be[nid];
              }
            }
            const ra = Math.abs(na - al[s]) / Math.max(1, Math.abs(na));
            const rb = Math.abs(nb - be[s]);
            al[s] = na;
            be[s] = nb;
            if (ra > maxRel) maxRel = ra;
            if (rb > maxRel) maxRel = rb;
          }
          if (maxRel < 1e-10) break;
        }
      }
    }
    return [al, be];
  }

  /** Fast, valid upper bound (R_ub, V_ub by state key) from the core forward action subset. */
  private computeFastRestartUpperBound(): [number, Map<St, number>] {
    if (!this.canRestart) return [INF, new Map()];
    const normalAbs = this.mk(0, 0, 0, 0, 0, 0, false, 0, false, this.baseNoTags);
    const coreNormal = this.actionsNormal;
    let coreMagic = this.actionsMagic.filter(a => (a.kind === 'augment' || a.kind === 'regal' || a.kind === 'regular_essence') && a.sideCon === null);
    if (this.hasPerfEss) coreMagic = this.actionsMagic.filter(a => a.kind === 'augment' || a.kind === 'regal' || a.kind === 'regular_essence');
    const coreRare = [...this.actionsRareExalt, ...this.actionsRarePerf].filter(a => !a.hasGreaterExalt && (this.hasPerfEss || a.sideCon === null));

    const stList: Array<St | null> = [null];
    const s2id = new Map<St, number>();
    const trs: Packed[] = [[]];
    const q: number[] = [];
    let qh = 0;
    const internUb = (st0: St): number => {
      if (st0.hit === this.fullHitMask) return TERM_ID;
      const st = this.noCw(st0);
      const sid = s2id.get(st);
      if (sid !== undefined) return sid;
      const nid = stList.length;
      stList.push(st);
      s2id.set(st, nid);
      trs.push([]);
      q.push(nid);
      return nid;
    };
    const normId = internUb(normalAbs);
    while (qh < q.length) {
      const sid = q[qh++];
      const st = stList[sid]!;
      let cands: MdpAction[];
      if (st.r === 0) cands = coreNormal;
      else if (st.r === 1) cands = coreMagic;
      else {
        if (st.p >= this.maxP && st.s >= this.maxS && !this.hasPerfEss) continue;
        cands = coreRare;
      }
      const stT: Packed = [];
      const remC = new Map<string, [Dist, number]>();
      for (const act of cands) {
        const exp = this.expandAction(st, act, remC);
        if (exp === null) continue;
        const acc = new Map<number, number>();
        for (const [nst, pr] of exp[0]) {
          if (pr > 0) {
            const nid = internUb(nst);
            acc.set(nid, (acc.get(nid) ?? 0) + pr);
          }
        }
        if (acc.size) stT.push([act.costEx, [...acc.entries()]]);
      }
      trs[sid] = stT;
      if (stList.length > MAX_MDP_STATES) throw tooLarge();
    }
    const n = stList.length;
    if (n <= 1) return [INF, new Map()];
    const rev: Array<Array<[number, number]>> = Array.from({ length: n }, () => []);
    for (let s = 1; s < n; s++) trs[s].forEach(([, outs], li) => {
      for (const [nid] of outs) rev[nid].push([s, li]);
    });
    const dist = new Int32Array(n).fill(-1);
    dist[0] = 0;
    const pol = new Array<number>(n).fill(RESTART_ACTION);
    pol[normId] = -2;
    const bq = [0];
    let bh = 0;
    while (bh < bq.length) {
      const u = bq[bh++];
      for (const [ps, li] of rev[u]) {
        if (dist[ps] === -1) {
          dist[ps] = dist[u] + 1;
          pol[ps] = li;
          bq.push(ps);
        }
      }
    }
    if (pol[normId] < 0) return [INF, new Map()];
    let rVal = INF;
    let vals: number[] = [0, ...new Array<number>(n - 1).fill(INF)];
    let prevAl = new Array<number>(n).fill(INF);
    let prevBe = new Array<number>(n).fill(0);
    for (let it = 0; it < 12; it++) {
      const [al, be] = CraftingMdpSolver.evaluatePolicyUb(n, pol, trs, prevAl, prevBe);
      prevAl = al;
      prevBe = be;
      const pS = 1 - be[normId];
      if (pS <= 1e-15 || al[normId] >= INF) return [INF, new Map()];
      rVal = (this.baseCostEx + al[normId]) / pS;
      vals = [0];
      for (let s = 1; s < n; s++) vals.push(al[s] + be[s] * rVal);
      let changed = false;
      for (let s = 1; s < n; s++) {
        let bestPl = pol[s];
        let bestQ = vals[s];
        const tol = Math.max(1e-7, 1e-8 * Math.abs(bestQ));
        if (s !== normId && rVal < bestQ - tol) {
          bestQ = rVal;
          bestPl = RESTART_ACTION;
        }
        trs[s].forEach(([bc, outs], li) => {
          let qv = bc;
          for (const [nid, pr] of outs) qv += pr * vals[nid];
          if (qv < bestQ - tol) {
            bestQ = qv;
            bestPl = li;
          }
        });
        if (bestPl !== pol[s]) {
          pol[s] = bestPl;
          changed = true;
        }
      }
      if (!changed) break;
    }
    const vMap = new Map<St, number>();
    for (let s = 1; s < n; s++) if (stList[s]) vMap.set(stList[s]!, vals[s]);
    return [rVal, vMap];
  }

  /** Upper-bound policy evaluation (poe2brain's variant: restart beta=1, dead states alpha=inf). */
  private static evaluatePolicyUb(n: number, pol: number[], trs: Packed[], prevAl: number[], prevBe: number[]): [number[], number[]] {
    // Same as evaluatePolicy with can_restart semantics except dead-end self loops keep beta=1.
    return CraftingMdpSolver.evaluatePolicy(n, pol, trs, true, prevAl, prevBe);
  }

  /** Build the reachable abstract MDP graph and solve it with exact Howard policy iteration. */
  solve(includeNormalAnchor = false): MdpSolution {
    let initAbs = this.abstractState(this.initState);
    const normalAbs = this.mk(0, 0, 0, 0, 0, 0, false, 0, false, this.baseNoTags);
    const [rUb, vUb] = this.canRestart ? this.computeFastRestartUpperBound() : [INF, new Map<St, number>()];
    const whittlePossible = this.actionsRareChaos.some(a => a.hasWhittling && a.costEx < rUb);
    if (!whittlePossible) initAbs = this.noCw(initAbs);

    const states: Array<St | null> = [null];
    const stateToId = new Map<St, number>();
    const transitions: StateTransitions[][] = [[]];
    const queue: number[] = [];
    let qh = 0;
    const intern = (st0: St): number => {
      if (st0.hit === this.fullHitMask) return TERM_ID;
      const st = !whittlePossible ? this.noCw(st0) : st0;
      const sid = stateToId.get(st);
      if (sid !== undefined) return sid;
      const nid = states.length;
      states.push(st);
      stateToId.set(st, nid);
      transitions.push([]);
      queue.push(nid);
      return nid;
    };
    const initId = intern(initAbs);
    let normalId: number | null = null;
    if (this.canRestart || includeNormalAnchor) normalId = intern(normalAbs);
    let brickId: number | null = null;

    const ub = (l: MdpAction[]): MdpAction[] => l.filter(a => a.costEx < rUb);
    const magicUb = ub(this.actionsMagic);
    const exaltUb = ub(this.actionsRareExalt);
    const chaosUb = ub(this.actionsRareChaos);
    const annulUb = ub(this.actionsRareAnnul);
    const perfUb = ub(this.actionsRarePerf);
    const fracUb = ub(this.actionsRareFrac);
    const boneUb = ub(this.actionsRareBone);
    let minFreshRare = INF;
    for (const a of this.actionsNormal) if (a.kind === 'alchemy') minFreshRare = Math.min(minFreshRare, this.baseCostEx + a.costEx);

    while (qh < queue.length) {
      const sid = queue[qh++];
      const st = states[sid]!;
      // Restartable + fractured a non-target mod (not the caller's item): always RESTART.
      if (this.canRestart && st.f && st.lock === 0 && sid !== initId && sid !== normalId) continue;
      const stTrs: StateTransitions[] = [];
      const missing = this.fullHitMask & ~st.hit;
      const needP = !!(missing & this.prefixTargetMask) || this.hasPerfEss;
      const needS = !!(missing & this.suffixTargetMask) || this.hasPerfEss;
      const isInit = sid === initId;
      const stateUb = isInit ? INF : Math.min(rUb, vUb.get(this.noCw(st)) ?? INF);
      let cand: MdpAction[];
      if (st.r === 0) cand = this.actionsNormal;
      else if (st.r === 1) {
        const src = isInit ? this.actionsMagic : magicUb;
        cand = src.filter(a => isInit || (a.costEx <= stateUb + 1e-9
          && !(a.kind === 'regal' && ((a.sideCon === 'prefix' && !needP) || (a.sideCon === 'suffix' && !needS)))));
      } else {
        cand = [];
        const pC = st.p;
        const sC = st.s;
        const zeroHitRestartable = this.canRestart && st.hit === 0 && !isInit;
        const srcEx = isInit ? this.actionsRareExalt : exaltUb;
        const srcCh = isInit ? this.actionsRareChaos : chaosUb;
        const srcAn = isInit ? this.actionsRareAnnul : annulUb;
        const srcPe = isInit ? this.actionsRarePerf : perfUb;
        const srcFr = isInit ? this.actionsRareFrac : fracUb;
        const srcBn = isInit ? this.actionsRareBone : boneUb;
        if (pC < this.maxP || sC < this.maxS) {
          for (const a of srcEx) {
            if (!isInit) {
              if (a.costEx > stateUb + 1e-9) continue;
              if (a.sideCon === 'prefix' && (pC >= this.maxP || !needP)) continue;
              if (a.sideCon === 'suffix' && (sC >= this.maxS || !needS)) continue;
              if (a.hasGreaterExalt && this.maxP - pC + this.maxS - sC < 2) continue;
            }
            cand.push(a);
          }
        }
        if (pC + sC > 0) {
          for (const a of srcCh) {
            if (!isInit) {
              if (a.costEx > stateUb + 1e-9) continue;
              if (a.hasWhittling && !st.cw) continue;
              if (a.sideCon === 'prefix' && pC === 0) continue;
              if (a.sideCon === 'suffix' && sC === 0) continue;
              if (zeroHitRestartable && a.costEx > minFreshRare) continue;
            }
            cand.push(a);
          }
          for (const a of srcAn) {
            if (a.hasLight && st.d !== 1 && st.d !== 2) continue;
            if (!isInit && a.costEx > stateUb + 1e-9) continue;
            if (a.sideCon === 'prefix' && pC === 0) continue;
            if (a.sideCon === 'suffix' && sC === 0) continue;
            if (zeroHitRestartable && a.costEx > minFreshRare) continue;
            cand.push(a);
          }
          for (const a of srcPe) if (isInit || a.costEx <= stateUb + 1e-9) cand.push(a);
        }
        if (!st.f && pC + sC >= 4 && st.hit !== 0) {
          for (const a of srcFr) if (isInit || a.costEx <= stateUb + 1e-9) cand.push(a);
        }
        if (st.d === 0) {
          for (const a of srcBn) {
            if (!isInit) {
              if (a.costEx > stateUb + 1e-9) continue;
              if (a.sideCon === 'prefix' && !needP) continue;
              if (a.sideCon === 'suffix' && !needS) continue;
              if (zeroHitRestartable && a.costEx > minFreshRare) continue;
            }
            cand.push(a);
          }
        }
      }
      const remCache = new Map<string, [Dist, number]>();
      for (const act of cand) {
        const exp = this.expandAction(st, act, remCache);
        if (exp === null) continue;
        const [raw, pen] = exp;
        if (!raw.length) continue;
        const acc = new Map<number, number>();
        let probSum = 0;
        for (const [nst, prob] of raw) {
          if (prob <= 0) continue;
          probSum += prob;
          let nid: number;
          if (this.canRestart && nst.f && nst.lock === 0 && nst !== initAbs) {
            if (brickId === null) {
              brickId = states.length;
              states.push(nst);
              stateToId.set(nst, brickId);
              transitions.push([]);
            }
            nid = brickId;
          } else nid = intern(nst);
          acc.set(nid, (acc.get(nid) ?? 0) + prob);
        }
        if (!acc.size) continue;
        if (pen === 0 && Math.abs(probSum - 1) > 1e-5) {
          throw new Error(`MDP transition probability conservation violated for ${act.label.en} on state ${st.key}: sum=${probSum.toFixed(6)}`);
        }
        stTrs.push({ actionIdx: act.actionIdx, costEx: act.costEx, outcomes: [...acc.entries()], extraPenaltyEx: pen });
      }
      transitions[sid] = stTrs;
      if (states.length > MAX_MDP_STATES) throw tooLarge();
    }

    const n = states.length;
    const revEdges: Array<Array<[number, number]>> = Array.from({ length: n }, () => []);
    for (let s = 1; s < n; s++) transitions[s].forEach((tr, li) => {
      for (const [nid] of tr.outcomes) revEdges[nid].push([s, li]);
    });
    const distT = new Int32Array(n).fill(-1);
    distT[0] = 0;
    const policyLocal = new Array<number>(n).fill(-2);
    const bfs = [0];
    let bh = 0;
    while (bh < bfs.length) {
      const u = bfs[bh++];
      for (const [ps, li] of revEdges[u]) {
        if (distT[ps] === -1) {
          distT[ps] = distT[u] + 1;
          policyLocal[ps] = li;
          bfs.push(ps);
        }
      }
    }
    if (this.canRestart) for (let s = 1; s < n; s++) if (policyLocal[s] === -2 && s !== normalId) policyLocal[s] = RESTART_ACTION;

    const packed: Packed[] = transitions.map(trs => trs.map(tr => [tr.costEx + tr.extraPenaltyEx, tr.outcomes] as [number, Array<[number, number]>]));
    let values: number[] = [0, ...new Array<number>(n - 1).fill(INF)];
    let alphas = new Array<number>(n).fill(0);
    let betas = new Array<number>(n).fill(0);
    let restartCost = INF;
    const canR = this.canRestart;
    for (let it = 0; it < 25; it++) {
      [alphas, betas] = CraftingMdpSolver.evaluatePolicy(n, policyLocal, packed, canR, alphas, betas);
      if (canR && normalId !== null) {
        const pSucc = 1 - betas[normalId];
        restartCost = pSucc > 1e-15 && alphas[normalId] < INF ? (this.baseCostEx + alphas[normalId]) / pSucc : INF;
        values = [0];
        for (let s = 1; s < n; s++) values.push(alphas[s] < INF ? alphas[s] + betas[s] * restartCost : INF);
      } else {
        restartCost = INF;
        values = [0, ...alphas.slice(1)];
      }
      let changed = false;
      for (let s = 1; s < n; s++) {
        const cur = policyLocal[s];
        let bestPl = cur;
        let bestQ = values[s];
        let tol = bestQ >= INF ? 1e-7 : Math.max(1e-7, 1e-8 * Math.abs(bestQ));
        if (canR && s !== normalId && restartCost < bestQ - tol) {
          bestQ = restartCost;
          bestPl = RESTART_ACTION;
          tol = Math.max(1e-7, 1e-8 * Math.abs(bestQ));
        }
        const pk = packed[s];
        for (let li = 0; li < pk.length; li++) {
          const [bc, outs] = pk[li];
          let qv = bc;
          for (const [nid, pr] of outs) {
            const vn = values[nid];
            if (vn >= INF) {
              qv = INF;
              break;
            }
            qv += pr * vn;
          }
          if (qv < bestQ - tol) {
            bestQ = qv;
            bestPl = li;
            tol = Math.max(1e-7, 1e-8 * Math.abs(bestQ));
          }
        }
        if (bestPl !== cur) {
          policyLocal[s] = bestPl;
          changed = true;
        }
      }
      if (!changed) break;
    }
    const policyGlobal = new Array<number>(n).fill(-2);
    for (let s = 1; s < n; s++) {
      const pl = policyLocal[s];
      if (pl === RESTART_ACTION) policyGlobal[s] = RESTART_ACTION;
      else if (pl >= 0) policyGlobal[s] = transitions[s][pl].actionIdx;
    }
    return new MdpSolution({
      states, stateToId, actions: this.actions, transitions, values, alphas, betas, policy: policyGlobal, restartCostEx: restartCost,
      normalStateId: normalId, initStateId: initId, canRestart: this.canRestart, specs: this.specs, fullHitMask: this.fullHitMask, solver: this,
    });
  }
}

function tooLarge(): CraftError {
  return new CraftError(bi(
    `Crafting state space exceeded ${MAX_MDP_STATES} states; reduce the number of targets.`,
    `製作狀態數超過 ${MAX_MDP_STATES}，請減少目標詞綴數量。`,
  ));
}
