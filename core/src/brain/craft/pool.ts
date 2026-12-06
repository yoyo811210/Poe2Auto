// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
// Exact PoE2 0.5.5 mod-pool engine and declarative crafting transition kernel (pool.py).
import { PoolCatalog, firstLine } from './catalog.ts';
import { CraftError, bi, joinBi, same } from './text.ts';
import { CraftingState, MARK_OF_ABYSS_MOD_ID, modFromEntry, withFractured, specBlockedByJunk } from './types.ts';
import type { Rng } from './rng.ts';
import type { Bi } from './text.ts';
import type {
  AffixSide, BaseItemEntry, LeverEntry, ModEntry, ParsedCraftItem, PoolEvalResult, Rarity, TargetInput, TargetSpec,
} from './types.ts';

export type OperatorKind =
  | 'transmute' | 'augment' | 'alchemy' | 'regal' | 'exalt' | 'annul' | 'chaos' | 'regular_essence'
  | 'perfect_essence_or_alloy' | 'fracture' | 'desecration_bone';

export const OPERATOR_KINDS: readonly OperatorKind[] = [
  'transmute', 'augment', 'alchemy', 'regal', 'exalt', 'annul', 'chaos', 'regular_essence',
  'perfect_essence_or_alloy', 'fracture', 'desecration_bone',
];

export interface OperatorSpec {
  readonly lever: LeverEntry;
  readonly kind: OperatorKind;
  readonly allowedRarities: readonly Rarity[];
  readonly nextRarity: Rarity | null;
  readonly minModLevel: number;
  readonly maxItemLevel: number | null;
  readonly compatibleOmens: readonly string[];
  readonly wipesMods: boolean;
  readonly isDeterministicForced: boolean;
}

export interface LegalActionSpec {
  readonly leverName: string;
  readonly omens: readonly string[];
  readonly isRecovery: boolean;
}

export interface OmenFlags {
  sideCon: AffixSide | null;
  bossCon: string | null;
  hasWhittling: boolean;
  hasLight: boolean;
  hasEchoes: boolean;
  hasCatalysing: boolean;
  hasGreaterExalt: boolean;
  hasGreaterAnnul: boolean;
}

export type Weighted = ReadonlyArray<readonly [ModEntry, number]>;

/** Exact probability that >=1 of 3 without-replacement weighted draws hits `targets`. */
export function exactThreeChoiceUnveilProb(eligible: Weighted, targets: ReadonlySet<string>): number {
  let totalW = 0;
  let hitW = 0;
  let nMiss = 0;
  const missCounts = new Map<number, number>();
  for (const [m, w] of eligible) {
    if (w <= 0) continue;
    totalW += w;
    if (targets.has(m.modId)) hitW += w;
    else {
      nMiss++;
      missCounts.set(w, (missCounts.get(w) ?? 0) + 1);
    }
  }
  if (totalW <= 0 || hitW <= 0) return 0;
  if (nMiss < 3) return 1;
  const missWSum = totalW - hitW;
  const wc = [...missCounts.entries()];
  let pAllMiss = 0;
  for (let i = 0; i < wc.length; i++) {
    const [wi, ci] = wc[i];
    const rem1 = totalW - wi;
    if (rem1 <= 0) continue;
    const p1 = (ci * wi) / totalW;
    let inner = 0;
    if (ci >= 2) {
      const rem2 = rem1 - wi;
      const remMiss = missWSum - 2 * wi;
      if (rem2 > 0 && remMiss > 0) inner += (((ci - 1) * wi) / rem1) * (remMiss / rem2);
    }
    for (let j = 0; j < wc.length; j++) {
      if (i === j) continue;
      const [wj, cj] = wc[j];
      const rem2 = rem1 - wj;
      const remMiss = missWSum - wi - wj;
      if (rem2 > 0 && remMiss > 0) inner += ((cj * wj) / rem1) * (remMiss / rem2);
    }
    pAllMiss += p1 * inner;
  }
  return Math.max(0, Math.min(1, 1 - pAllMiss));
}

/** Exact without-replacement hit probability in `k` family-exclusive draws. */
export function exactKFamilyDrawHitProb(eligible: Weighted, targets: ReadonlySet<string>, k: number): number {
  if (k <= 0 || !eligible.length) return 0;
  const famTot = new Map<string, number>();
  const famHit = new Map<string, number>();
  for (const [m, w] of eligible) {
    if (w <= 0) continue;
    famTot.set(m.familyId, (famTot.get(m.familyId) ?? 0) + w);
    if (targets.has(m.modId)) famHit.set(m.familyId, (famHit.get(m.familyId) ?? 0) + w);
  }
  let totalW = 0;
  for (const v of famTot.values()) totalW += v;
  let totalHit = 0;
  for (const v of famHit.values()) totalHit += v;
  if (totalW <= 0 || totalHit <= 0) return 0;
  if (k === 1) return Math.min(1, totalHit / totalW);
  const fams = [...famTot.keys()];
  const wList = fams.map(f => famTot.get(f)!);
  const mList = fams.map(f => famTot.get(f)! - (famHit.get(f) ?? 0));
  let missTotal = 0;
  for (const v of mList) missTotal += v;
  if (missTotal <= 0) return 1;
  if (k === 2) {
    let pAllMiss = 0;
    for (let i = 0; i < wList.length; i++) {
      const mi = mList[i];
      if (mi <= 0) continue;
      const rem1 = totalW - wList[i];
      if (rem1 <= 0) {
        pAllMiss += mi / totalW;
        continue;
      }
      const remMiss = missTotal - mi;
      if (remMiss > 0) pAllMiss += (mi / totalW) * (remMiss / rem1);
    }
    return Math.max(0, Math.min(1, 1 - pAllMiss));
  }
  let pAllMiss = 0;
  const n = fams.length;
  for (let i = 0; i < n; i++) {
    const mi = mList[i];
    if (mi <= 0) continue;
    const rem1 = totalW - wList[i];
    if (rem1 <= 0) {
      pAllMiss += mi / totalW;
      continue;
    }
    const p1 = mi / totalW;
    let inner = 0;
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      const mj = mList[j];
      if (mj <= 0) continue;
      const rem2 = rem1 - wList[j];
      if (rem2 <= 0) {
        inner += mj / rem1;
        continue;
      }
      const remMiss2 = missTotal - mi - mj;
      if (remMiss2 > 0) inner += (mj / rem1) * (remMiss2 / rem2);
    }
    pAllMiss += p1 * inner;
  }
  return Math.max(0, Math.min(1, 1 - pAllMiss));
}

/**
 * Exact probability that >=1 of 2 draws without replacement hits `targets`, accounting for family
 * exclusion, prefix/suffix saturation and dynamic `adds_tags` filtering.
 */
export function exactTwoDrawHypergeometricProb(
  eligible: Weighted, targets: ReadonlySet<string>,
  opts: { openPrefixes: number; openSuffixes: number; baseEffectiveTags?: ReadonlySet<string>; tagFilter?: (m: ModEntry, tags: ReadonlySet<string>) => boolean },
): number {
  if (!eligible.length) return 0;
  let totalW = 0;
  let hitW = 0;
  for (const [m, w] of eligible) {
    if (w <= 0) continue;
    totalW += w;
    if (targets.has(m.modId)) hitW += w;
  }
  if (totalW <= 0 || hitW <= 0) return 0;
  const p1 = hitW / totalW;
  const { openPrefixes, openSuffixes } = opts;
  if (openPrefixes + openSuffixes <= 1 || p1 >= 1) return Math.min(1, p1);

  const groups = new Map<string, { side: AffixSide; fams: readonly string[]; adds: readonly string[]; w: number }>();
  for (const [m, w] of eligible) {
    if (w <= 0 || targets.has(m.modId)) continue;
    const key = `${m.affixSide}\u0000${m.families.join('\u0001')}\u0000${m.addsTags.join('\u0001')}`;
    const g = groups.get(key);
    if (g) g.w += w;
    else groups.set(key, { side: m.affixSide, fams: m.families, adds: m.addsTags, w });
  }

  let pHit = p1;
  const baseTags = opts.baseEffectiveTags ?? new Set<string>();
  let wPrefix = 0;
  let hPrefix = 0;
  const sfW = new Map<string, number>();
  const sfH = new Map<string, number>();
  const sfPW = new Map<string, number>();
  const sfPH = new Map<string, number>();
  const sfSW = new Map<string, number>();
  const sfSH = new Map<string, number>();
  const add = (mp: Map<string, number>, k: string, v: number): void => {
    mp.set(k, (mp.get(k) ?? 0) + v);
  };
  for (const [m, w] of eligible) {
    if (w <= 0) continue;
    const isHit = targets.has(m.modId);
    const isP = m.affixSide === 'prefix';
    if (isP) {
      wPrefix += w;
      if (isHit) hPrefix += w;
    }
    for (const f of m.families) {
      add(sfW, f, w);
      if (isHit) add(sfH, f, w);
      if (isP) {
        add(sfPW, f, w);
        if (isHit) add(sfPH, f, w);
      } else {
        add(sfSW, f, w);
        if (isHit) add(sfSH, f, w);
      }
    }
  }
  const wSuffix = totalW - wPrefix;
  const hSuffix = hitW - hPrefix;

  const scanRemaining = (nextP: number, nextS: number, famSet: Set<string>, tagSet: ReadonlySet<string> | null): [number, number] => {
    let remTot = 0;
    let remHit = 0;
    for (const [m, w] of eligible) {
      if (w <= 0) continue;
      if (m.affixSide === 'prefix' && nextP <= 0) continue;
      if (m.affixSide === 'suffix' && nextS <= 0) continue;
      if (m.families.some(f => famSet.has(f))) continue;
      if (tagSet !== null && !opts.tagFilter!(m, tagSet)) continue;
      remTot += w;
      if (targets.has(m.modId)) remHit += w;
    }
    return [remTot, remHit];
  };

  for (const { side, fams, adds, w: missW } of groups.values()) {
    const nextP = openPrefixes - (side === 'prefix' ? 1 : 0);
    const nextS = openSuffixes - (side === 'suffix' ? 1 : 0);
    if (nextP <= 0 && nextS <= 0) continue;
    let remTot: number;
    let remHit: number;
    if (adds.length && opts.tagFilter) {
      const eff2 = new Set<string>(baseTags);
      for (const t of adds) eff2.add(t);
      [remTot, remHit] = scanRemaining(nextP, nextS, new Set(fams), eff2);
    } else if (fams.length === 1) {
      const f0 = fams[0];
      if (nextP <= 0) {
        remTot = wSuffix - (sfSW.get(f0) ?? 0);
        remHit = hSuffix - (sfSH.get(f0) ?? 0);
      } else if (nextS <= 0) {
        remTot = wPrefix - (sfPW.get(f0) ?? 0);
        remHit = hPrefix - (sfPH.get(f0) ?? 0);
      } else {
        remTot = totalW - (sfW.get(f0) ?? 0);
        remHit = hitW - (sfH.get(f0) ?? 0);
      }
    } else {
      [remTot, remHit] = scanRemaining(nextP, nextS, new Set(fams), null);
    }
    if (remTot > 0 && remHit > 0) pHit += (missW / totalW) * (remHit / remTot);
  }
  return Math.max(0, Math.min(1, pHit));
}

export function weightedPick(pool: Weighted, rng: Rng): ModEntry | null {
  let tot = 0;
  for (const [, w] of pool) tot += w;
  if (tot <= 0) return null;
  const r = rng.uniform(0, tot);
  let acc = 0;
  for (const [m, w] of pool) {
    acc += w;
    if (r <= acc) return m;
  }
  return pool[pool.length - 1][0];
}

function sumW(pool: Weighted, pred?: (m: ModEntry) => boolean): number {
  let s = 0;
  for (const [m, w] of pool) if (!pred || pred(m)) s += w;
  return s;
}

const fl = (floor: number): Bi => same(`floor=${floor}`);

function evalResult(
  lever: LeverEntry, omens: readonly LeverEntry[], hit: number, collat: number, elig: number, tw: number,
  tiers: readonly ModEntry[], notes: Bi, warnings: readonly Bi[] = [],
): PoolEvalResult {
  return {
    lever, omens, hitProbability: hit, collateralRemoveProbability: collat, eligiblePoolWeight: elig, targetWeight: tw,
    matchingTiers: tiers, notes, warnings,
  };
}

const NO_REMOVABLE = bi('No removable mods', '沒有可移除的詞綴');

/**
 * Single declarative PoE2 0.5.5 crafting transition kernel backed by `crafting_levers`.
 * Drives evaluateAction(), sampleTransition() and enumerateLegalActions() from one operator table.
 */
export class ActionTransitionKernel {
  engine: ModPoolEngine;
  catalog: PoolCatalog;
  operatorsById = new Map<string, OperatorSpec>();
  operatorsByKind = new Map<OperatorKind, OperatorSpec[]>();

  constructor(engine: ModPoolEngine) {
    this.engine = engine;
    this.catalog = engine.catalog;
    this.buildOperatorTable();
  }

  private buildOperatorTable(): void {
    this.operatorsById.clear();
    for (const k of OPERATOR_KINDS) this.operatorsByKind.set(k, []);
    for (const lv of this.catalog.listLevers(null, true)) {
      const spec = ActionTransitionKernel.classifyLever(lv);
      if (spec !== null) {
        this.operatorsById.set(lv.leverId, spec);
        this.operatorsByKind.get(spec.kind)!.push(spec);
      }
    }
  }

  static classifyLever(lv: LeverEntry): OperatorSpec | null {
    const floor = lv.minModLevelFloor || 1;
    const lid = lv.leverId;
    const mk = (kind: OperatorKind, allowed: Rarity[], next: Rarity | null, minLvl: number, omens: string[], extra: Partial<OperatorSpec> = {}): OperatorSpec => ({
      lever: lv, kind, allowedRarities: allowed, nextRarity: next, minModLevel: minLvl, maxItemLevel: lv.maxItemLevel,
      compatibleOmens: omens, wipesMods: false, isDeterministicForced: false, ...extra,
    });
    if (lv.category === 'orb') {
      if (lid.endsWith('transmutation')) return mk('transmute', ['normal'], 'magic', floor, []);
      if (lid.endsWith('augmentation')) return mk('augment', ['magic'], 'magic', floor, []);
      if (lid === 'orb_of_alchemy') {
        return mk('alchemy', ['normal', 'magic'], 'rare', floor, ['omen_of_sinistral_alchemy', 'omen_of_dextral_alchemy'], { wipesMods: true });
      }
      if (lid.endsWith('regal_orb')) return mk('regal', ['magic'], 'rare', floor, ['omen_of_sinistral_coronation', 'omen_of_dextral_coronation']);
      if (lid.endsWith('exalted_orb')) {
        return mk('exalt', ['rare'], 'rare', floor, [
          'omen_of_sinistral_exaltation', 'omen_of_dextral_exaltation', 'omen_of_greater_exaltation', 'omen_of_catalysing_exaltation',
        ]);
      }
      if (lid === 'orb_of_annulment') {
        return mk('annul', ['magic', 'rare'], null, 1, [
          'omen_of_sinistral_annulment', 'omen_of_dextral_annulment', 'omen_of_light', 'omen_of_greater_annulment',
        ]);
      }
      if (lid.endsWith('chaos_orb')) {
        return mk('chaos', ['rare'], 'rare', floor, ['omen_of_whittling', 'omen_of_sinistral_erasure', 'omen_of_dextral_erasure']);
      }
      if (lid === 'fracturing_orb') return mk('fracture', ['rare'], 'rare', 1, []);
    }
    if (lv.category === 'essence') return mk('regular_essence', ['magic'], 'rare', 1, [], { isDeterministicForced: true });
    if (lv.category === 'perfect_or_corrupted_essence' || lv.category === 'alloy') {
      return mk('perfect_essence_or_alloy', ['rare'], 'rare', 1, ['omen_of_sinistral_crystallisation', 'omen_of_dextral_crystallisation'], { isDeterministicForced: true });
    }
    if (lv.category === 'bone') {
      const supportsBoss = lv.targetClasses.some(c => c === 'Weapon' || c === 'Amulet' || c === 'Ring' || c === 'Belt');
      const omens = ['omen_of_sinistral_necromancy', 'omen_of_dextral_necromancy', 'omen_of_abyssal_echoes'];
      if (supportsBoss) omens.push('omen_of_the_liege', 'omen_of_the_blackblooded', 'omen_of_the_sovereign');
      return mk('desecration_bone', ['rare'], 'rare', floor, omens);
    }
    return null;
  }

  operatorFor(lever: LeverEntry): OperatorSpec | null {
    return this.operatorsById.get(lever.leverId) ?? null;
  }

  operatorsOfKind(kind: OperatorKind): OperatorSpec[] {
    return [...(this.operatorsByKind.get(kind) ?? [])];
  }

  static parseOmenFlags(omens: readonly LeverEntry[]): OmenFlags {
    const f: OmenFlags = {
      sideCon: null, bossCon: null, hasWhittling: false, hasLight: false, hasEchoes: false, hasCatalysing: false,
      hasGreaterExalt: false, hasGreaterAnnul: false,
    };
    for (const om of omens) {
      if (om.omenSideConstraint !== null) f.sideCon = om.omenSideConstraint;
      if (om.omenBossConstraint !== null) f.bossCon = om.omenBossConstraint;
      if (om.leverId === 'omen_of_whittling') f.hasWhittling = true;
      else if (om.leverId === 'omen_of_light') f.hasLight = true;
      else if (om.leverId === 'omen_of_abyssal_echoes') f.hasEchoes = true;
      else if (om.leverId === 'omen_of_catalysing_exaltation') f.hasCatalysing = true;
      else if (om.leverId === 'omen_of_greater_exaltation') f.hasGreaterExalt = true;
      else if (om.leverId === 'omen_of_greater_annulment') f.hasGreaterAnnul = true;
    }
    return f;
  }

  /** Forced Essence/Alloy open-slot + family checks. */
  static canApplyForcedMod(state: CraftingState, forced: ModEntry, targetRarity: Rarity): boolean {
    if (forced.affixSide === 'prefix' && !state.hasOpenPrefix(targetRarity)) return false;
    if (forced.affixSide === 'suffix' && !state.hasOpenSuffix(targetRarity)) return false;
    const blocked = state.blockedFamilies();
    return !forced.families.some(f => blocked.has(f));
  }

  /** Full-item / full-side Desecration overwrite check. */
  static boneNeedsOverwrite(state: CraftingState, sideCon: AffixSide | null): boolean {
    if (state.mods.length >= state.base.maxPrefixes + state.base.maxSuffixes) return true;
    if (sideCon === 'prefix' && !state.hasOpenPrefix('rare')) return true;
    if (sideCon === 'suffix' && !state.hasOpenSuffix('rare')) return true;
    return false;
  }

  /** Enforce ilvl caps and base-class guardrails. */
  validatePreconditions(state: CraftingState, lever: LeverEntry): void {
    if (lever.maxItemLevel !== null && state.ilvl > lever.maxItemLevel) {
      throw new CraftError(bi(
        `${lever.name} has max item level ${lever.maxItemLevel}, got ilvl=${state.ilvl}`,
        `${lever.name} 只能用於物品等級 ${lever.maxItemLevel} 以下，目前為 ${state.ilvl}`,
      ));
    }
    if (lever.category === 'bone' && !this.catalog.leverMatchesBaseClass(state.base, lever)) {
      const match = this.catalog.matchingBoneForBase(state.base, lever);
      if (match !== null) {
        throw new CraftError(bi(
          `${lever.name} only applies to ${lever.targetClasses.join(', ')}, not ${state.base.name} (${state.base.itemClass}). Use ${match.name} instead.`,
          `${lever.name} 只能用於 ${lever.targetClasses.join('、')}，不能用於 ${state.base.name}（${state.base.itemClass}）。請改用 ${match.name}。`,
        ));
      }
      throw new CraftError(bi(
        `${lever.name} cannot be applied to ${state.base.name} (${state.base.itemClass}); Desecration Bones only apply to Equipment `
        + '(Jawbone: Weapons/Quivers, Rib: Armour/Shields/Foci, Collarbone: Jewellery).',
        `${lever.name} 不能用於 ${state.base.name}（${state.base.itemClass}）；褻瀆骨只能用於裝備（顎骨：武器／箭袋；肋骨：護甲／盾牌／法器；鎖骨：飾品）。`,
      ));
    }
  }

  private rarityHint(spec: OperatorSpec, state: CraftingState): Bi {
    if (spec.kind === 'regular_essence') {
      if (state.rarity === 'rare') {
        return bi(
          'Requires Magic item: in PoE2, Lesser/Normal/Greater Essences act as targeted Regal Orbs (Magic -> Rare). On a Rare item, '
          + 'use a Perfect Essence, Corrupted Essence, or Verisium Alloy instead (removes 1 random mod + adds 1 guaranteed mod; pair with '
          + 'Omen of Sinistral/Dextral Crystallisation).',
          '需要魔法物品：PoE2 的次級／一般／高階精髓等同指定詞綴的富豪石（魔法 → 稀有）。稀有物品請改用完美精髓、腐化精髓或維瑞西姆合金'
          + '（移除 1 條隨機詞綴並加入 1 條保證詞綴；可搭配左旋／右旋結晶預兆）。',
        );
      }
      return bi(
        'Requires Magic item: in PoE2, Lesser/Normal/Greater Essences upgrade Magic -> Rare (apply an Orb of Transmutation to a Normal base first).',
        '需要魔法物品：PoE2 的次級／一般／高階精髓會把魔法物品升為稀有（普通基底請先用蛻變石）。',
      );
    }
    if (spec.kind === 'perfect_essence_or_alloy') {
      if (state.rarity === 'magic') {
        return bi(
          'Requires Rare item: in PoE2, Perfect/Corrupted Essences and Verisium Alloys modify Rare items (remove 1 random mod + add 1 '
          + 'guaranteed mod). On a Magic item, use a Lesser/Normal/Greater Essence or upgrade with a Regal Orb first.',
          '需要稀有物品：完美／腐化精髓與維瑞西姆合金只作用於稀有物品（移除 1 條隨機詞綴並加入 1 條保證詞綴）。魔法物品請用次級／一般／高階精髓，或先用富豪石升級。',
        );
      }
      return bi(
        'Requires Rare item: in PoE2, Perfect/Corrupted Essences and Verisium Alloys modify Rare items only (upgrade Normal -> Magic -> Rare or use Orb of Alchemy).',
        '需要稀有物品：完美／腐化精髓與維瑞西姆合金只作用於稀有物品（先升為魔法再升稀有，或使用點金石）。',
      );
    }
    const req = spec.allowedRarities.map(r => r.charAt(0).toUpperCase() + r.slice(1)).join('/');
    const zh: Record<string, string> = { normal: '普通', magic: '魔法', rare: '稀有' };
    return bi(`Requires ${req} item`, `需要${spec.allowedRarities.map(r => zh[r] ?? r).join('／')}物品`);
  }

  /** Exact/without-replacement 4-mod Rare hit probability for Orb of Alchemy. */
  private evalAlchemyHitProb(blankRare: CraftingState, targets: ReadonlySet<string>, sideCon: AffixSide | null): [number, number, number, ModEntry[]] {
    const [maxP, maxS] = blankRare.maxSlotsForRarity('rare');
    const eligAll = this.engine.eligiblePool(blankRare, { sourcePool: 'normal', targetRarity: 'rare', minModLevel: 1 });
    const eligP = eligAll.filter(([m]) => m.affixSide === 'prefix');
    const eligS = eligAll.filter(([m]) => m.affixSide === 'suffix');
    const isHit = (m: ModEntry): boolean => targets.has(m.modId);

    if (sideCon === 'prefix' || sideCon === 'suffix') {
      const mainPool = sideCon === 'prefix' ? eligP : eligS;
      const otherPool = sideCon === 'prefix' ? eligS : eligP;
      const nMain = Math.min(4, sideCon === 'prefix' ? maxP : maxS);
      const nOther = Math.max(0, 4 - nMain);
      const pMain = exactKFamilyDrawHitProb(mainPool, targets, nMain);
      const pOther = exactKFamilyDrawHitProb(otherPool, targets, nOther);
      const prob = 1 - (1 - pMain) * (1 - pOther);
      const src = nOther === 0 ? mainPool : eligAll;
      return [prob, sumW(src), sumW(src, isHit), src.filter(([m]) => isHit(m)).map(([m]) => m)];
    }

    const tw = sumW(eligAll);
    const hw = sumW(eligAll, isHit);
    const mt = eligAll.filter(([m]) => isHit(m)).map(([m]) => m);
    if (tw <= 0 || hw <= 0) return [0, tw, hw, mt];

    const sideStats = (pool: Weighted): [number, number, number, number] => {
      const fTot = new Map<string, number>();
      const fHit = new Map<string, number>();
      for (const [m, w] of pool) {
        if (w <= 0) continue;
        fTot.set(m.familyId, (fTot.get(m.familyId) ?? 0) + w);
        if (isHit(m)) fHit.set(m.familyId, (fHit.get(m.familyId) ?? 0) + w);
      }
      let wSum = 0;
      let mSum = 0;
      for (const [f, t] of fTot) {
        wSum += t;
        mSum += t - (fHit.get(f) ?? 0);
      }
      if (mSum <= 0) return [wSum, 0, 0, 0];
      let ew = 0;
      let em = 0;
      for (const [f, t] of fTot) {
        const miss = t - (fHit.get(f) ?? 0);
        ew += miss * t;
        em += miss * miss;
      }
      return [wSum, mSum, ew / mSum, em / mSum];
    };
    const [wp, mp, ewp, emp] = sideStats(eligP);
    const [ws, ms, ews, ems] = sideStats(eligS);
    let dp = new Map<string, [number, number, number]>([['0,0', [0, 0, 1]]]);
    const nDraws = Math.min(4, maxP + maxS);
    for (let d = 0; d < nDraws; d++) {
      const nxt = new Map<string, [number, number, number]>();
      const addTo = (pu: number, su: number, p: number): void => {
        const k = `${pu},${su}`;
        const cur = nxt.get(k);
        if (cur) cur[2] += p;
        else nxt.set(k, [pu, su, p]);
      };
      for (const [pu, su, pm] of dp.values()) {
        if (pm <= 0) continue;
        const remWp = pu < maxP ? Math.max(0, wp - pu * ewp) : 0;
        const remMp = pu < maxP ? Math.max(0, Math.min(remWp, mp - pu * emp)) : 0;
        const remWs = su < maxS ? Math.max(0, ws - su * ews) : 0;
        const remMs = su < maxS ? Math.max(0, Math.min(remWs, ms - su * ems)) : 0;
        const denom = remWp + remWs;
        if (denom <= 0) {
          addTo(pu, su, pm);
          continue;
        }
        if (remMp > 0) addTo(pu + 1, su, pm * (remMp / denom));
        if (remMs > 0) addTo(pu, su + 1, pm * (remMs / denom));
      }
      dp = nxt;
    }
    let pAllMiss = 0;
    for (const v of dp.values()) pAllMiss += v[2];
    return [Math.max(0, Math.min(1, 1 - pAllMiss)), tw, hw, mt];
  }

  evaluateAction(
    state: CraftingState, targets: ReadonlySet<string>, leverName: string, omens: readonly string[] | null = null,
    protectedIds: ReadonlySet<string> = new Set(),
  ): PoolEvalResult {
    const lever = this.catalog.resolveLever(leverName);
    const omenEntries = (omens ?? []).map(o => this.catalog.resolveLever(o));
    const prot = protectedIds;
    this.validatePreconditions(state, lever);
    const spec = this.operatorFor(lever);
    if (spec === null) return evalResult(lever, omenEntries, 0, 0, 0, 0, [], bi('Unsupported action state', '不支援的動作'));
    const flags = ActionTransitionKernel.parseOmenFlags(omenEntries);
    if (!spec.allowedRarities.includes(state.rarity)) {
      return evalResult(lever, omenEntries, 0, 0, 0, 0, [], this.rarityHint(spec, state));
    }
    const floor = spec.minModLevel;

    if (spec.kind === 'transmute' || spec.kind === 'augment' || spec.kind === 'regal' || spec.kind === 'exalt') {
      const nextRar = spec.nextRarity ?? state.rarity;
      const elig = this.engine.eligiblePool(state, {
        sourcePool: 'normal', targetRarity: nextRar, sideConstraint: flags.sideCon, minModLevel: floor, useCatalyst: flags.hasCatalysing,
      });
      const totW = sumW(elig);
      const hits = elig.filter(([m]) => targets.has(m.modId)).map(([m]) => m);
      const hitW = sumW(elig, m => targets.has(m.modId));
      const parts: Bi[] = [fl(floor)];
      if (flags.sideCon !== null) parts.push(same(`side=${flags.sideCon}`));
      let pHit: number;
      if (spec.kind === 'exalt' && flags.hasGreaterExalt && totW > 0) {
        const [maxP, maxS] = state.maxSlotsForRarity(nextRar);
        let openP = Math.max(0, maxP - state.prefixCount);
        let openS = Math.max(0, maxS - state.suffixCount);
        if (flags.sideCon === 'prefix') openS = 0;
        else if (flags.sideCon === 'suffix') openP = 0;
        pHit = exactTwoDrawHypergeometricProb(elig, targets, {
          openPrefixes: openP, openSuffixes: openS, baseEffectiveTags: state.effectiveTags(),
          tagFilter: (m, t) => this.engine.isTagEligible(m, t),
        });
        parts.push(openP + openS >= 2
          ? bi('2-mod hypergeometric (without replacement)', '一次加 2 條（不放回抽取）')
          : bi('only 1 open slot remaining (adds 1 mod)', '只剩 1 個空位（只會加 1 條）'));
      } else {
        pHit = totW > 0 ? hitW / totW : 0;
      }
      return evalResult(lever, omenEntries, pHit, 0, totW, hitW, hits, joinBi(parts, ', ', '，'));
    }

    if (spec.kind === 'alchemy') {
      const nonFracProtected = state.mods.filter(m => !m.fractured && prot.has(m.modId));
      const collat = state.rarity === 'magic' && nonFracProtected.length ? 1 : 0;
      const blank = new CraftingState({
        base: state.base, ilvl: state.ilvl, rarity: 'rare', mods: state.mods.filter(m => m.fractured), quality: state.quality, catalystTag: state.catalystTag,
      });
      const [pHit, tw, hw, mt] = this.evalAlchemyHitProb(blank, targets, flags.sideCon);
      let note = state.rarity === 'magic'
        ? bi('Patch 0.5 Magic->Rare wipe + 4-mod reforge', '0.5 版：清除魔法詞綴並重骰為 4 詞綴稀有')
        : bi('4-mod Rare opener', '開出 4 詞綴稀有');
      if (flags.sideCon === 'prefix') note = { en: `${note.en} (Sinistral: max prefixes)`, zh: `${note.zh}（左旋：前綴最多）` };
      else if (flags.sideCon === 'suffix') note = { en: `${note.en} (Dextral: max suffixes)`, zh: `${note.zh}（右旋：後綴最多）` };
      return evalResult(lever, omenEntries, pHit, collat, tw, hw, mt, note);
    }

    if (spec.kind === 'annul') {
      const rem = this.engine.removableIndices(state, { sideConstraint: flags.sideCon, onlyDesecrated: flags.hasLight });
      if (!rem.length) return evalResult(lever, omenEntries, 0, 0, 0, 0, [], NO_REMOVABLE);
      const nRem = rem.length;
      const good = rem.filter(i => !prot.has(state.mods[i].modId)).length;
      const desecOnly = flags.hasLight ? { en: ' (Desecrated only)', zh: '（只移除褻瀆詞綴）' } : { en: '', zh: '' };
      if (flags.hasGreaterAnnul && nRem >= 2) {
        const pSafe = (good * Math.max(0, good - 1)) / (nRem * (nRem - 1));
        return evalResult(lever, omenEntries, pSafe, 1 - pSafe, nRem, good, [],
          { en: `Removes 2 non-protected mods${desecOnly.en}`, zh: `移除 2 條未受保護的詞綴${desecOnly.zh}` });
      }
      return evalResult(lever, omenEntries, good / nRem, (nRem - good) / nRem, nRem, good, [],
        { en: `Removes 1 non-protected mod${desecOnly.en}`, zh: `移除 1 條未受保護的詞綴${desecOnly.zh}` });
    }

    if (spec.kind === 'chaos') {
      const rem = this.engine.removableIndices(state, { sideConstraint: flags.sideCon, whittling: flags.hasWhittling });
      if (!rem.length) return evalResult(lever, omenEntries, 0, 0, 0, 0, [], NO_REMOVABLE);
      let totalHit = 0;
      let collat = 0;
      let lastTot = 0;
      let lastHit = 0;
      const matched = new Map<string, ModEntry>();
      for (const idx of rem) {
        const pRem = 1 / rem.length;
        if (prot.has(state.mods[idx].modId)) {
          collat += pRem;
          continue;
        }
        const sub = state.clone();
        sub.mods.splice(idx, 1);
        const elig = this.engine.eligiblePool(sub, { sourcePool: 'normal', targetRarity: 'rare', minModLevel: floor });
        const tot = sumW(elig);
        const hit = sumW(elig, m => targets.has(m.modId));
        for (const [m] of elig) if (targets.has(m.modId)) matched.set(m.modId, m);
        lastTot = tot;
        lastHit = hit;
        if (tot > 0) totalHit += pRem * (hit / tot);
      }
      const parts: Bi[] = [fl(floor)];
      if (flags.hasWhittling) {
        const lvls = [...new Set(rem.map(i => state.mods[i].requiredLevel))].sort((a, b) => a - b);
        const desc = rem.map(i => {
          const m = state.mods[i];
          return `${firstLine(m.statText)} (T${m.displayTier}, req_lvl=${m.requiredLevel})`;
        }).join(', ');
        parts.push(bi(
          `Whittling removes min_ilvl=${lvls[0]} (${rem.length} tied: ${desc})`,
          `削切之兆移除需求等級最低（${lvls[0]}）的詞綴（${rem.length} 條同級：${desc}）`,
        ));
      }
      if (flags.sideCon) parts.push(bi(`Erasure side=${flags.sideCon}`, `抹除只作用於${flags.sideCon === 'prefix' ? '前綴' : '後綴'}`));
      return evalResult(lever, omenEntries, totalHit, collat, lastTot, lastHit, [...matched.values()], joinBi(parts, ', ', '，'));
    }

    if (spec.kind === 'regular_essence') {
      const forced = this.catalog.lookupForcedModEntry(state.base, lever);
      if (forced === null) return evalResult(lever, omenEntries, 0, 0, 0, 0, [], bi('Not applicable to base', '不適用於此基底'));
      if (!ActionTransitionKernel.canApplyForcedMod(state, forced, 'rare')) {
        return evalResult(lever, omenEntries, 0, 0, 0, 0, [], bi('Mod family already present or side full', '已有同系列詞綴或該側已滿'));
      }
      const isHit = targets.has(forced.modId) ? 1 : 0;
      return evalResult(lever, omenEntries, isHit, 0, 1, isHit, isHit ? [forced] : [],
        bi(`Deterministic Magic->Rare: ${forced.statText}`, `必定成功（魔法 → 稀有）：${forced.statText}`));
    }

    if (spec.kind === 'perfect_essence_or_alloy') {
      const forced = this.catalog.lookupForcedModEntry(state.base, lever);
      if (forced === null) return evalResult(lever, omenEntries, 0, 0, 0, 0, [], bi('Not applicable to base', '不適用於此基底'));
      const rem = this.engine.removableIndices(state, { sideConstraint: flags.sideCon });
      if (!rem.length) return evalResult(lever, omenEntries, 0, 0, 0, 0, [], NO_REMOVABLE);
      let valid = 0;
      let collat = 0;
      const isTargetForced = targets.has(forced.modId) || forced.modId === MARK_OF_ABYSS_MOD_ID;
      for (const idx of rem) {
        if (prot.has(state.mods[idx].modId)) {
          collat++;
          continue;
        }
        const sub = state.clone();
        sub.mods.splice(idx, 1);
        if (!ActionTransitionKernel.canApplyForcedMod(sub, forced, 'rare')) continue;
        if (isTargetForced) valid++;
      }
      const sideLabel = flags.sideCon ?? 'any';
      const sideZh = flags.sideCon === 'prefix' ? '前綴' : flags.sideCon === 'suffix' ? '後綴' : '任意';
      return evalResult(lever, omenEntries, isTargetForced ? valid / rem.length : 0, collat / rem.length, rem.length, valid,
        valid > 0 ? [forced] : [],
        bi(`Removes 1 (${sideLabel}) + forces ${forced.statText}`, `移除 1 條（${sideZh}）並必定加入 ${forced.statText}`));
    }

    if (spec.kind === 'fracture') {
      if (state.mods.length < 4 || state.hasFractured) {
        return evalResult(lever, omenEntries, 0, 0, 0, 0, [],
          bi('Requires unfractured Rare item with >= 4 modifiers', '需要未破裂且至少 4 條詞綴的稀有物品'));
      }
      const k = state.mods.length;
      const hitsOn = state.mods.filter(m => targets.has(m.modId)).length;
      let note = bi(`1/${k} fracture lock odds`, `破裂鎖定機率 1/${k}`);
      const warns: Bi[] = [];
      if (k >= 5) {
        const w = bi(
          `Suboptimal Fracturing Orb on ${k}-mod Rare (${(100 / k).toFixed(1)}% lock odds vs 25.0% on a 4-mod Rare); consider annulling down to 4 mods first if safe.`,
          `在 ${k} 詞綴稀有物品上用破裂石並非最佳（鎖定機率 ${(100 / k).toFixed(1)}%，4 詞綴時為 25.0%）；若安全，可先用無效石減到 4 條。`,
        );
        warns.push(w);
        note = { en: `${note.en}; WARNING: ${w.en}`, zh: `${note.zh}；警告：${w.zh}` };
      }
      return evalResult(lever, omenEntries, hitsOn / k, 0, k, hitsOn, [], note, warns);
    }

    if (spec.kind === 'desecration_bone') {
      if (state.hasDesecrated) {
        return evalResult(lever, omenEntries, 0, 0, 0, 0, [], bi(
          'Item already has a Desecrated modifier (use Annul + Omen of Light first)',
          '物品已有褻瀆詞綴（請先用無效石 + 光明之兆移除）',
        ));
      }
      const poolMode = flags.bossCon ? 'desecrated' : 'desecrated_combined';
      const unveilOn = (sub: CraftingState): [number, number, number, ModEntry[]] => {
        const elig = this.engine.eligiblePool(sub, {
          sourcePool: poolMode, targetRarity: 'rare', sideConstraint: flags.sideCon, minModLevel: floor, bossTag: flags.bossCon,
        });
        let p3 = exactThreeChoiceUnveilProb(elig, targets);
        if (flags.hasEchoes) p3 = 1 - (1 - p3) ** 2;
        return [p3, sumW(elig), sumW(elig, m => targets.has(m.modId)), elig.filter(([m]) => targets.has(m.modId)).map(([m]) => m)];
      };
      if (state.hasAbyssMark) {
        const sub = state.clone();
        sub.mods = sub.mods.filter(m => !m.isAbyssMark);
        const [p, tw, hw, mt] = unveilOn(sub);
        const echo = flags.hasEchoes ? { en: ' + Echoes reroll', zh: ' + 迴響重抽' } : { en: '', zh: '' };
        return evalResult(lever, omenEntries, p, 0, tw, hw, mt, {
          en: `Replaces Mark of the Abyssal Lord + 3-choice Well of Souls unveil${echo.en}`,
          zh: `取代深淵領主印記，並從 3 選 1 揭露褻瀆詞綴${echo.zh}`,
        });
      }
      if (ActionTransitionKernel.boneNeedsOverwrite(state, flags.sideCon)) {
        const rem = this.engine.removableIndices(state, { sideConstraint: flags.sideCon });
        if (!rem.length) return evalResult(lever, omenEntries, 0, 0, 0, 0, [], NO_REMOVABLE);
        let pAcc = 0;
        let collat = 0;
        let twL = 0;
        let hwL = 0;
        let mtL: ModEntry[] = [];
        for (const idx of rem) {
          if (prot.has(state.mods[idx].modId)) {
            collat += 1 / rem.length;
            continue;
          }
          const sub = state.clone();
          sub.mods.splice(idx, 1);
          let p3: number;
          [p3, twL, hwL, mtL] = unveilOn(sub);
          pAcc += (1 / rem.length) * p3;
        }
        return evalResult(lever, omenEntries, pAcc, collat, twL, hwL, mtL,
          bi(`Full-affix overwrite + 3-choice unveil (floor=${floor})`, `詞綴已滿：覆蓋 1 條後 3 選 1 揭露（floor=${floor}）`));
      }
      const [p, tw, hw, mt] = unveilOn(state);
      const extraEn = (flags.bossCon ? `, boss=${flags.bossCon}` : '') + (flags.hasEchoes ? ', Echoes=2x' : '');
      const extraZh = (flags.bossCon ? `，指定首領=${flags.bossCon}` : '') + (flags.hasEchoes ? '，迴響 2 次' : '');
      return evalResult(lever, omenEntries, p, 0, tw, hw, mt,
        { en: `3-choice Well of Souls unveil (floor=${floor}${extraEn})`, zh: `3 選 1 揭露褻瀆詞綴（floor=${floor}${extraZh}）` });
    }

    return evalResult(lever, omenEntries, 0, 0, 0, 0, [], bi('Unsupported action state', '不支援的動作'));
  }

  /** Apply a concrete stochastic transition using the same operator table and checks. */
  sampleTransition(state: CraftingState, leverName: string, omens: readonly string[] | null, desired: ReadonlySet<string>, rng: Rng): CraftingState {
    const lever = this.catalog.resolveLever(leverName);
    const omenEntries = (omens ?? []).map(o => this.catalog.resolveLever(o));
    this.validatePreconditions(state, lever);
    const nxt = state.clone();
    const spec = this.operatorFor(lever);
    if (spec === null || !spec.allowedRarities.includes(nxt.rarity)) return nxt;
    const flags = ActionTransitionKernel.parseOmenFlags(omenEntries);
    const floor = spec.minModLevel;
    const eng = this.engine;

    switch (spec.kind) {
      case 'transmute': {
        nxt.rarity = 'magic';
        const pick = weightedPick(eng.eligiblePool(nxt, { minModLevel: floor }), rng);
        if (pick) nxt.mods.push(modFromEntry(pick));
        return nxt;
      }
      case 'augment': {
        const pick = weightedPick(eng.eligiblePool(nxt, { minModLevel: floor }), rng);
        if (pick) nxt.mods.push(modFromEntry(pick));
        return nxt;
      }
      case 'alchemy': {
        nxt.rarity = 'rare';
        nxt.mods = nxt.mods.filter(m => m.fractured);
        const [maxP, maxS] = nxt.maxSlotsForRarity('rare');
        let sides: Array<AffixSide | null>;
        if (flags.sideCon === 'prefix') {
          const n = Math.min(4, maxP);
          sides = [...Array<AffixSide>(n).fill('prefix'), ...Array<AffixSide>(Math.max(0, 4 - n)).fill('suffix')];
        } else if (flags.sideCon === 'suffix') {
          const n = Math.min(4, maxS);
          sides = [...Array<AffixSide>(n).fill('suffix'), ...Array<AffixSide>(Math.max(0, 4 - n)).fill('prefix')];
        } else {
          sides = Array<AffixSide | null>(Math.min(4, maxP + maxS)).fill(null);
        }
        for (const ds of sides) {
          const pick = weightedPick(eng.eligiblePool(nxt, { sourcePool: 'normal', targetRarity: 'rare', sideConstraint: ds, minModLevel: 1 }), rng);
          if (pick) nxt.mods.push(modFromEntry(pick));
        }
        return nxt;
      }
      case 'regal': {
        nxt.rarity = 'rare';
        const pick = weightedPick(eng.eligiblePool(nxt, { sideConstraint: flags.sideCon, minModLevel: floor }), rng);
        if (pick) nxt.mods.push(modFromEntry(pick));
        return nxt;
      }
      case 'exalt': {
        const n = flags.hasGreaterExalt ? 2 : 1;
        for (let i = 0; i < n; i++) {
          const pick = weightedPick(eng.eligiblePool(nxt, { sideConstraint: flags.sideCon, minModLevel: floor, useCatalyst: flags.hasCatalysing }), rng);
          if (!pick) break;
          nxt.mods.push(modFromEntry(pick));
        }
        if (flags.hasCatalysing) nxt.quality = 0;
        return nxt;
      }
      case 'annul': {
        const rem = eng.removableIndices(nxt, { sideConstraint: flags.sideCon, onlyDesecrated: flags.hasLight });
        if (flags.hasGreaterAnnul && rem.length >= 2) {
          for (const idx of rng.sample(rem, 2).sort((a, b) => b - a)) nxt.mods.splice(idx, 1);
        } else if (rem.length) {
          nxt.mods.splice(rng.choice(rem), 1);
        }
        return nxt;
      }
      case 'chaos': {
        const rem = eng.removableIndices(nxt, { sideConstraint: flags.sideCon, whittling: flags.hasWhittling });
        if (rem.length) {
          nxt.mods.splice(rng.choice(rem), 1);
          const pick = weightedPick(eng.eligiblePool(nxt, { minModLevel: floor }), rng);
          if (pick) nxt.mods.push(modFromEntry(pick));
        }
        return nxt;
      }
      case 'regular_essence': {
        const forced = this.catalog.lookupForcedModEntry(nxt.base, lever);
        if (forced && ActionTransitionKernel.canApplyForcedMod(nxt, forced, 'rare')) {
          nxt.rarity = 'rare';
          nxt.mods.push(modFromEntry(forced));
        }
        return nxt;
      }
      case 'perfect_essence_or_alloy': {
        const forced = this.catalog.lookupForcedModEntry(nxt.base, lever);
        const rem = eng.removableIndices(nxt, { sideConstraint: flags.sideCon });
        if (forced === null || !rem.length) return nxt;
        const canAny = rem.some(idx => {
          const probe = nxt.clone();
          probe.mods.splice(idx, 1);
          return ActionTransitionKernel.canApplyForcedMod(probe, forced, 'rare');
        });
        if (!canAny) return nxt;
        nxt.mods.splice(rng.choice(rem), 1);
        if (ActionTransitionKernel.canApplyForcedMod(nxt, forced, 'rare')) nxt.mods.push(modFromEntry(forced));
        return nxt;
      }
      case 'fracture': {
        if (nxt.mods.length >= 4 && !nxt.hasFractured) {
          const idx = rng.randrange(nxt.mods.length);
          nxt.mods[idx] = withFractured(nxt.mods[idx]);
        }
        return nxt;
      }
      case 'desecration_bone': {
        if (nxt.hasDesecrated) return nxt;
        if (nxt.hasAbyssMark) nxt.mods = nxt.mods.filter(m => !m.isAbyssMark);
        else if (ActionTransitionKernel.boneNeedsOverwrite(nxt, flags.sideCon)) {
          const rem = eng.removableIndices(nxt, { sideConstraint: flags.sideCon });
          if (!rem.length) return nxt;
          nxt.mods.splice(rng.choice(rem), 1);
        }
        const poolMode = flags.bossCon ? 'desecrated' : 'desecrated_combined';
        const elig = eng.eligiblePool(nxt, { sourcePool: poolMode, sideConstraint: flags.sideCon, minModLevel: floor, bossTag: flags.bossCon });
        const drawThree = (items: Weighted): ModEntry[] => {
          let local = [...items];
          const picks: ModEntry[] = [];
          for (let i = 0; i < Math.min(3, items.length); i++) {
            const ch = weightedPick(local, rng);
            if (!ch) break;
            picks.push(ch);
            local = local.filter(([m]) => m.modId !== ch.modId);
          }
          return picks;
        };
        let choices = drawThree(elig);
        let hit = choices.find(c => desired.has(c.modId)) ?? null;
        if (hit === null && flags.hasEchoes) {
          choices = drawThree(elig);
          hit = choices.find(c => desired.has(c.modId)) ?? null;
        }
        const selected = hit ?? choices[0] ?? null;
        if (selected) nxt.mods.push(modFromEntry(selected, { isDesecrated: true }));
        return nxt;
      }
    }
    return nxt;
  }

  /** Enumerate all legal active-patch actions from the operator table. */
  enumerateLegalActions(
    state: CraftingState, targetIds: ReadonlySet<string> | null = null,
    opts: { includeRecovery?: boolean; missingSpecs?: readonly TargetSpec[]; protectedIds?: ReadonlySet<string>; includeMagicAlchemy?: boolean } = {},
  ): LegalActionSpec[] {
    const includeRecovery = opts.includeRecovery ?? false;
    const includeMagicAlchemy = opts.includeMagicAlchemy ?? true;
    const prot = opts.protectedIds ?? new Set<string>();
    const seen = new Set<string>();
    const out: LegalActionSpec[] = [];
    const add = (leverName: string, omens: string[] = [], isRecovery = false): void => {
      const key = `${leverName}\u0000${omens.join('\u0001')}`;
      if (seen.has(key)) return;
      seen.add(key);
      out.push({ leverName, omens, isRecovery });
    };
    const ops = (k: OperatorKind): OperatorSpec[] => this.operatorsByKind.get(k) ?? [];

    if (state.rarity === 'normal') {
      for (const sp of ops('transmute')) add(sp.lever.name);
      for (const sp of ops('alchemy')) {
        add(sp.lever.name);
        add(sp.lever.name, ['Omen of Sinistral Alchemy']);
        add(sp.lever.name, ['Omen of Dextral Alchemy']);
      }
      return out;
    }

    if (state.rarity === 'magic') {
      if (state.hasOpenPrefix('magic') || state.hasOpenSuffix('magic')) for (const sp of ops('augment')) add(sp.lever.name);
      for (const sp of ops('regal')) {
        add(sp.lever.name);
        add(sp.lever.name, ['Omen of Sinistral Coronation']);
        add(sp.lever.name, ['Omen of Dextral Coronation']);
      }
      for (const sp of ops('regular_essence')) {
        const forced = this.catalog.lookupForcedModEntry(state.base, sp.lever);
        if (forced === null) continue;
        if (targetIds !== null && !targetIds.has(forced.modId)) continue;
        add(sp.lever.name);
      }
      if (includeMagicAlchemy) {
        for (const sp of ops('alchemy')) {
          add(sp.lever.name);
          add(sp.lever.name, ['Omen of Sinistral Alchemy']);
          add(sp.lever.name, ['Omen of Dextral Alchemy']);
        }
      }
      if (includeRecovery && state.mods.length) {
        const ms = opts.missingSpecs ?? [];
        const needsClear = !ms.length
          || ms.some(sp => specBlockedByJunk(sp, state))
          || (ms.some(sp => sp.affixSide === 'prefix') && !state.hasOpenPrefix('magic'))
          || (ms.some(sp => sp.affixSide === 'suffix') && !state.hasOpenSuffix('magic'));
        if (needsClear) add('Orb of Annulment', [], true);
      }
      return out;
    }

    if (state.rarity === 'rare') {
      const [maxP, maxS] = state.maxSlotsForRarity('rare');
      const openP = Math.max(0, maxP - state.prefixCount);
      const openS = Math.max(0, maxS - state.suffixCount);
      const openTotal = openP + openS;
      for (const sp of ops('exalt')) {
        if (openTotal > 0) add(sp.lever.name);
        if (openP > 0) add(sp.lever.name, ['Omen of Sinistral Exaltation']);
        if (openS > 0) add(sp.lever.name, ['Omen of Dextral Exaltation']);
        if (openTotal >= 2) add(sp.lever.name, ['Omen of Greater Exaltation']);
        if (openTotal > 0 && state.quality > 0 && state.catalystTag) add(sp.lever.name, ['Omen of Catalysing Exaltation']);
      }
      if (state.mods.length) {
        for (const sp of ops('chaos')) {
          add(sp.lever.name);
          add(sp.lever.name, ['Omen of Whittling']);
          add(sp.lever.name, ['Omen of Sinistral Erasure']);
          add(sp.lever.name, ['Omen of Dextral Erasure']);
        }
        for (const sp of ops('perfect_essence_or_alloy')) {
          if (sp.lever.name === 'Essence of the Abyss') continue;
          const forced = this.catalog.lookupForcedModEntry(state.base, sp.lever);
          if (forced === null) continue;
          if (targetIds !== null && !targetIds.has(forced.modId)) continue;
          add(sp.lever.name);
          add(sp.lever.name, ['Omen of Sinistral Crystallisation']);
          add(sp.lever.name, ['Omen of Dextral Crystallisation']);
        }
      }
      if (state.mods.length >= 4 && !state.hasFractured) for (const sp of ops('fracture')) add(sp.lever.name);
      if (!state.hasDesecrated) {
        const hasDesecTarget = targetIds === null
          || this.engine.getModTiers(state.base.poe2dbSlug, 'desecrated').some(m => targetIds.has(m.modId));
        for (const sp of ops('desecration_bone')) {
          if (!this.catalog.leverMatchesBaseClass(state.base, sp.lever)) continue;
          if (sp.maxItemLevel !== null && state.ilvl > sp.maxItemLevel) continue;
          if (sp.lever.leverId === 'altered_collarbone') continue;
          add(sp.lever.name);
          add(sp.lever.name, ['Omen of Sinistral Necromancy']);
          add(sp.lever.name, ['Omen of Dextral Necromancy']);
          if (hasDesecTarget) {
            add(sp.lever.name, ['Omen of Abyssal Echoes']);
            if (sp.compatibleOmens.includes('omen_of_the_liege')) {
              for (const b of ['Omen of the Liege', 'Omen of the Blackblooded', 'Omen of the Sovereign']) {
                add(sp.lever.name, [b]);
                add(sp.lever.name, [b, 'Omen of Abyssal Echoes']);
              }
            }
          }
        }
      }
      if (includeRecovery) {
        if (state.mods.some(m => m.isDesecrated && !m.fractured && !prot.has(m.modId))) add('Orb of Annulment', ['Omen of Light'], true);
        const ms = opts.missingSpecs ?? [];
        const needP = !ms.length || ms.some(sp => sp.affixSide === 'prefix' && (openP === 0 || specBlockedByJunk(sp, state)));
        const needS = !ms.length || ms.some(sp => sp.affixSide === 'suffix' && (openS === 0 || specBlockedByJunk(sp, state)));
        if (needP && state.prefixCount > 0) add('Orb of Annulment', ['Omen of Sinistral Annulment'], true);
        if (needS && state.suffixCount > 0) add('Orb of Annulment', ['Omen of Dextral Annulment'], true);
        if ((needP || needS) && state.mods.length) add('Orb of Annulment', [], true);
      }
    }
    return out;
  }
}

export interface EligibleOpts {
  sourcePool?: string;
  targetRarity?: Rarity | null;
  sideConstraint?: AffixSide | null;
  minModLevel?: number;
  bossTag?: string | null;
  useCatalyst?: boolean;
}

/** Exact PoE2 0.5.5 modifier pool & crafting probability engine backed by SQLite. */
export class ModPoolEngine {
  catalog: PoolCatalog;
  kernel: ActionTransitionKernel;

  constructor(catalog?: PoolCatalog) {
    this.catalog = catalog ?? new PoolCatalog();
    this.kernel = new ActionTransitionKernel(this);
  }

  listLevers(category: string | null = null, activeOnly = true): LeverEntry[] {
    return this.catalog.listLevers(category, activeOnly);
  }

  resolveLever(nameOrId: string, allowLegacy = false): LeverEntry {
    return this.catalog.resolveLever(nameOrId, allowLegacy);
  }

  resolveBase(nameOrSlug: string): BaseItemEntry {
    return this.catalog.resolveBase(nameOrSlug);
  }

  leverMatchesBaseClass(base: BaseItemEntry, lever: LeverEntry): boolean {
    return this.catalog.leverMatchesBaseClass(base, lever);
  }

  boneFamilyForBase(base: BaseItemEntry): string | null {
    return this.catalog.boneFamilyForBase(base);
  }

  findEssenceTierShortcuts(base: BaseItemEntry, ilvl: number, specs: readonly TargetSpec[]): Bi[] {
    return this.catalog.findEssenceTierShortcuts(base, ilvl, specs);
  }

  getModTiers(baseSlug: string, sourcePool: string | null = null): readonly ModEntry[] {
    return this.catalog.getModTiers(baseSlug, sourcePool);
  }

  resolveTarget(baseSlug: string, target: TargetInput, ilvl = 82): TargetSpec {
    return this.catalog.resolveTarget(baseSlug, target, ilvl);
  }

  parseStateFromItem(item: ParsedCraftItem): CraftingState {
    return this.catalog.parseStateFromItem(item);
  }

  lookupForcedModEntry(base: BaseItemEntry, lever: LeverEntry): ModEntry | null {
    return this.catalog.lookupForcedModEntry(base, lever);
  }

  isTagEligible(mod: ModEntry, eff: ReadonlySet<string>): boolean {
    if (!mod.spawnWeights.length) {
      const t = mod.modTags;
      if (!t.includes('caster')) return true;
      if (t.includes('fire') && eff.has('no_fire_spell_mods')) return false;
      if (t.includes('cold') && eff.has('no_cold_spell_mods')) return false;
      if (t.includes('lightning') && eff.has('no_lightning_spell_mods')) return false;
      if (t.includes('chaos') && eff.has('no_chaos_spell_mods')) return false;
      if (t.includes('physical') && eff.has('no_physical_spell_mods')) return false;
      return true;
    }
    // First matching tag in GGG's ordered spawn_weights table wins.
    for (const [tag, w] of mod.spawnWeights) {
      if (eff.has(tag)) {
        if (tag === 'default') return w > 0 || mod.weight > 0;
        return w > 0;
      }
    }
    return true;
  }

  eligiblePool(state: CraftingState, opts: EligibleOpts = {}): Array<[ModEntry, number]> {
    const sourcePool = opts.sourcePool ?? 'normal';
    const effRarity = opts.targetRarity || state.rarity;
    const minModLevel = opts.minModLevel ?? 1;
    const bossTag = opts.bossTag ?? null;
    let openP = state.hasOpenPrefix(effRarity);
    let openS = state.hasOpenSuffix(effRarity);
    if (opts.sideConstraint === 'prefix') openS = false;
    else if (opts.sideConstraint === 'suffix') openP = false;
    if (!openP && !openS) return [];
    const blocked = state.blockedFamilies();
    const effTags = state.effectiveTags();
    const pools = sourcePool !== 'desecrated_combined' ? [sourcePool] : ['normal', 'desecrated'];
    const cands: Array<[ModEntry, number]> = [];
    for (const pname of pools) {
      for (const mod of this.getModTiers(state.base.poe2dbSlug, pname)) {
        if (mod.affixSide === 'prefix') {
          if (!openP) continue;
        } else if (mod.affixSide === 'suffix') {
          if (!openS) continue;
        } else continue;
        if (mod.requiredLevel > state.ilvl) continue;
        if (bossTag !== null && mod.bossTag !== bossTag) continue;
        if (mod.families.some(f => blocked.has(f))) continue;
        if (!this.isTagEligible(mod, effTags)) continue;
        let w = mod.weight;
        if (bossTag !== null && pname === 'desecrated') w = 1000;
        if (w <= 0) continue;
        if (opts.useCatalyst && state.catalystTag && state.quality > 0 && mod.modTags.includes(state.catalystTag)) {
          w = Math.round(w * (1 + state.quality / 20));
        }
        cands.push([mod, w]);
      }
    }
    if (minModLevel <= 1) return cands;
    return applyFloorExemption(cands, minModLevel);
  }

  removableIndices(state: CraftingState, opts: { sideConstraint?: AffixSide | null; onlyDesecrated?: boolean; whittling?: boolean } = {}): number[] {
    let idxs: number[] = [];
    state.mods.forEach((m, i) => {
      if (!m.fractured && (opts.sideConstraint == null || m.affixSide === opts.sideConstraint) && (!opts.onlyDesecrated || m.isDesecrated)) idxs.push(i);
    });
    if (opts.whittling && idxs.length) {
      const minLvl = Math.min(...idxs.map(i => state.mods[i].requiredLevel));
      idxs = idxs.filter(i => state.mods[i].requiredLevel === minLvl);
    }
    return idxs;
  }

  enumerateLegalActions(
    state: CraftingState, targetIds: ReadonlySet<string> | null = null,
    opts: { includeRecovery?: boolean; missingSpecs?: readonly TargetSpec[]; protectedIds?: ReadonlySet<string>; includeMagicAlchemy?: boolean } = {},
  ): LegalActionSpec[] {
    return this.kernel.enumerateLegalActions(state, targetIds, opts);
  }

  evaluateAction(state: CraftingState, targets: ReadonlySet<string>, leverName: string, omens: readonly string[] | null = null, protectedIds?: ReadonlySet<string>): PoolEvalResult {
    return this.kernel.evaluateAction(state, targets, leverName, omens, protectedIds);
  }

  sampleTransition(state: CraftingState, leverName: string, omens: readonly string[] | null, desired: ReadonlySet<string>, rng: Rng): CraftingState {
    return this.kernel.sampleTransition(state, leverName, omens, desired, rng);
  }
}

/**
 * Currency-floor mod-family exemption: keep tiers >= floor when a family reaches the floor within
 * ilvl; otherwise keep only its highest eligible tier(s), so low-cap families are not wiped out by
 * Greater/Perfect orbs.
 */
export function applyFloorExemption<T extends readonly [ModEntry, number]>(cands: readonly T[], floor: number): T[] {
  const maxLvl = new Map<string, number>();
  for (const [m] of cands) {
    const prev = maxLvl.get(m.familyId);
    if (prev === undefined || m.requiredLevel > prev) maxLvl.set(m.familyId, m.requiredLevel);
  }
  const out: T[] = [];
  for (const c of cands) {
    const m = c[0];
    const fmax = maxLvl.get(m.familyId)!;
    if (fmax >= floor) {
      if (m.requiredLevel >= floor) out.push(c);
    } else if (m.requiredLevel === fmax) out.push(c);
  }
  return out;
}
