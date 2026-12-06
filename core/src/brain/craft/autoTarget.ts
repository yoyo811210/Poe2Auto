// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
// Auto-target crafting (auto_target.py derive_auto_craft_targets): map a build's per-slot stat
// weights onto craftable mod ladders of a base, then solve the crafting plan. The PoB build
// service is not called here; pass the stat weights (and optionally the equipped base) in.
import { CraftError, bi, nameBi } from './text.ts';
import { stripNumbersToPattern } from './catalog.ts';
import { CraftingPlanner, DEFAULT_LEAGUE } from './planner.ts';
import type { CraftPlanResult } from './planner.ts';
import type { ModPoolEngine } from './pool.ts';
import type { PriceInput } from './prices.ts';
import type { Bi } from './text.ts';
import type { AffixSide, BaseItemEntry, ModEntry, TargetSpec } from './types.ts';

/** Default craftable base per equipment slot when the build slot is empty / non-craftable. */
export const DEFAULT_SLOT_CRAFT_BASES: Readonly<Record<string, string>> = {
  'weapon 1': 'Heavy Bow',
  'weapon 1 swap': 'Heavy Bow',
  'weapon 2': 'Primed Quiver',
  'weapon 2 swap': 'Primed Quiver',
  helmet: 'Freebooter Cap',
  'body armour': 'Shaman Mantle',
  gloves: 'Vaal Wraps',
  boots: 'Drakeskin Boots',
  amulet: 'Solar Amulet',
  'ring 1': 'Sapphire Ring',
  'ring 2': 'Sapphire Ring',
  belt: 'Utility Belt',
};

const RES = ['AllResistances', 'FireResistance', 'ColdResistance', 'LightningResistance'];
const CRIT = ['LocalBaseCriticalStrikeChance', 'SpellCriticalStrikeChance', 'CriticalStrikeChance', 'CriticalStrikeChanceIncrease'];
const CRITM = ['LocalCriticalStrikeMultiplier', 'SpellCriticalStrikeMultiplier', 'CriticalStrikeMultiplier'];
const MAXES = ['LocalEnergyShield', 'EnergyShield', 'LocalEnergyShieldPercent', 'GlobalEnergyShieldPercent'];
const EVA = ['LocalEvasionRating', 'LocalEvasionRatingIncreasePercent', 'GlobalEvasionRatingPercent'];
const ARM = ['LocalPhysicalDamageReductionRating', 'LocalPhysicalDamageReductionRatingPercent', 'GlobalPhysicalDamageReductionRatingPercent'];
const LIFE = ['IncreasedLife', 'MaximumLifeIncreasePercent'];
const SPELLCRIT = ['SpellCriticalStrikeChance', 'SpellCriticalStrikeChanceIncrease'];
const elemGem = (e: string): string[] => [`GlobalIncrease${e}SpellSkillGemLevelWeapon`, 'GlobalIncreaseSpellSkillGemLevel', 'GlobalSkillGemLevel'];
const CHAOSRES = ['ChaosResistance', 'FireAndChaosDamageResistance', 'ColdAndChaosDamageResistance', 'LightningAndChaosDamageResistance'];

/** Symbolic PoB2 stat keys -> ordered candidate mod_type / family_id probes. */
export const STAT_ALIAS_CANDIDATES: Readonly<Record<string, readonly string[]>> = {
  addedcolddamage: ['LocalColdDamage', 'ColdDamage', 'DamageGainedAsCold'],
  colddamage: ['LocalColdDamage', 'ColdDamage', 'DamageGainedAsCold', 'ColdDamagePercentage'],
  addedfiredamage: ['LocalFireDamage', 'FireDamage', 'DamageGainedAsFire'],
  firedamage: ['LocalFireDamage', 'FireDamage', 'DamageGainedAsFire', 'FireDamagePercentage'],
  addedlightningdamage: ['LocalLightningDamage', 'LightningDamage', 'DamageGainedAsLightning'],
  lightningdamage: ['LocalLightningDamage', 'LightningDamage', 'DamageGainedAsLightning', 'LightningDamagePercentage'],
  addedphysicaldamage: ['LocalPhysicalDamage', 'PhysicalDamage'],
  flatphysicaldamage: ['LocalPhysicalDamage', 'PhysicalDamage'],
  physicaldamage: ['LocalPhysicalDamagePercent', 'LocalPhysicalDamage', 'PhysicalDamage'],
  increasedphysicaldamage: ['LocalPhysicalDamagePercent'],
  elementaldamagewithattacks: ['IncreasedWeaponElementalDamagePercent'],
  spelldamage: ['WeaponSpellDamage', 'SpellDamage', 'WeaponSpellDamageAndMana'],
  projectiledamage: ['ProjectileDamage'],
  critchance: CRIT,
  criticalchance: CRIT,
  criticalstrikechance: CRIT,
  spellcritchance: SPELLCRIT,
  spellcriticalstrikechance: SPELLCRIT,
  critmultiplier: CRITM,
  critmulti: CRITM,
  criticaldamagebonus: CRITM,
  criticalstrikemultiplier: CRITM,
  attackspeed: ['LocalIncreasedAttackSpeed', 'IncreasedAttackSpeed'],
  castspeed: ['IncreasedCastSpeed'],
  movementspeed: ['MovementVelocity'],
  life: LIFE,
  maxlife: LIFE,
  maximumlife: LIFE,
  energyshield: ['LocalEnergyShield', 'LocalEnergyShieldPercent', 'EnergyShield', 'GlobalEnergyShieldPercent', 'BaseLocalDefences'],
  maxenergyshield: MAXES,
  maximumenergyshield: MAXES,
  es: ['LocalEnergyShield', 'EnergyShield', 'LocalEnergyShieldPercent'],
  evasion: EVA,
  evasionrating: EVA,
  armour: ARM,
  armor: ARM,
  deflection: ['EvasionAppliesToDeflection', 'GlobalDeflectionRating'],
  deflectionrating: ['EvasionAppliesToDeflection', 'GlobalDeflectionRating'],
  mana: ['IncreasedMana'],
  maxmana: ['IncreasedMana'],
  maximummana: ['IncreasedMana'],
  manaregen: ['ManaRegeneration'],
  manaregeneration: ['ManaRegeneration'],
  spirit: ['BaseSpirit'],
  spellgemlevel: [
    'GlobalIncreaseSpellSkillGemLevel', 'GlobalIncreaseSpellSkillGemLevelWeapon', 'GlobalIncreaseLightningSpellSkillGemLevelWeapon',
    'GlobalIncreaseColdSpellSkillGemLevelWeapon', 'GlobalIncreaseFireSpellSkillGemLevelWeapon', 'GlobalIncreaseChaosSpellSkillGemLevelWeapon',
    'GlobalSkillGemLevel',
  ],
  coldspellgemlevel: elemGem('Cold'),
  firespellgemlevel: elemGem('Fire'),
  lightningspellgemlevel: elemGem('Lightning'),
  chaosspellgemlevel: elemGem('Chaos'),
  projectilegemlevel: ['GlobalIncreaseProjectileSkillGemLevelWeapon', 'GlobalIncreaseProjectileSkillGemLevel', 'GlobalSkillGemLevel'],
  attackgemlevel: ['EssenceAttackSkillLevel', 'GlobalIncreaseProjectileSkillGemLevelWeapon', 'GlobalIncreaseMeleeSkillGemLevelWeapon', 'GlobalSkillGemLevel'],
  meleegemlevel: ['GlobalIncreaseMeleeSkillGemLevelWeapon', 'GlobalIncreaseMeleeSkillGemLevel', 'GlobalSkillGemLevel'],
  miniongemlevel: ['GlobalIncreaseMinionSkillGemLevelWeapon', 'GlobalIncreaseMinionSkillGemLevel', 'GlobalSkillGemLevel'],
  allgemlevel: ['GlobalSkillGemLevel', 'GlobalIncreaseSpellSkillGemLevel', 'GlobalIncreaseProjectileSkillGemLevel'],
  elementalresist: RES,
  elementalresistance: RES,
  allresist: RES,
  allresistances: RES,
  fireresist: ['FireResistance', 'AllResistances', 'FireAndChaosDamageResistance'],
  fireresistance: ['FireResistance', 'AllResistances', 'FireAndChaosDamageResistance'],
  coldresist: ['ColdResistance', 'AllResistances', 'ColdAndChaosDamageResistance'],
  coldresistance: ['ColdResistance', 'AllResistances', 'ColdAndChaosDamageResistance'],
  lightningresist: ['LightningResistance', 'AllResistances', 'LightningAndChaosDamageResistance'],
  lightningresistance: ['LightningResistance', 'AllResistances', 'LightningAndChaosDamageResistance'],
  chaosresist: CHAOSRES,
  chaosresistance: CHAOSRES,
  accuracy: ['LocalAccuracyRating', 'IncreasedAccuracy'],
  accuracyrating: ['LocalAccuracyRating', 'IncreasedAccuracy'],
  strength: ['Strength', 'AllAttributes'],
  dexterity: ['Dexterity', 'AllAttributes'],
  intelligence: ['Intelligence', 'AllAttributes'],
  allattributes: ['AllAttributes'],
  itemrarity: ['ItemFoundRarityIncrease'],
  blockchance: ['LocalIncreasedBlockChance'],
};

const PAREN_QUALIFIER_RE = /\s*\((?:local|global)\)\s*/gi;
const STOPWORDS = new Set(['to', 'of', 'the', 'a', 'an', 'in', 'on', 'with', 'for', 'and', 'or', 'all', 'your', 'you']);

/** One PoB2 stat weight (e.g. from the build module's slot stat weights). */
export interface StatWeightEntry {
  statId: string;
  statLabel: string;
  weight: number;
  rollMin?: number | null;
  rollMax?: number | null;
  dpsPerUnit?: number;
  ehpPerUnit?: number;
}

export interface DerivedCraftTarget {
  query: string;
  familyId: string;
  modType: string;
  affixSide: string;
  label: string;
  sourceStatId: string;
  sourceStatLabel: string;
  statWeight: number;
}

export type AutoTargetSkipReason = 'non_explicit_stat' | 'not_in_base_mod_pool' | 'target_limit_reached' | 'mutually_exclusive_family'
  | 'item_limited_to_one_desecrated_mod' | 'prefix_slots_full' | 'suffix_slots_full' | 'target_resolution_failed' | 'incompatible_mod_tags';

export const SKIP_REASON_TEXT: Record<AutoTargetSkipReason, Bi> = {
  non_explicit_stat: bi('Not an explicit stat', '不是外顯詞綴'),
  not_in_base_mod_pool: bi('Not in this base\'s mod pool', '不在此基底的詞綴池中'),
  target_limit_reached: bi('Target limit reached', '已達目標數量上限'),
  mutually_exclusive_family: bi('Mutually exclusive with a chosen target', '與已選目標互斥'),
  item_limited_to_one_desecrated_mod: bi('Item can only have one desecrated mod', '物品只能有一個褻瀆詞綴'),
  prefix_slots_full: bi('Prefix slots full', '前綴欄位已滿'),
  suffix_slots_full: bi('Suffix slots full', '後綴欄位已滿'),
  target_resolution_failed: bi('Could not resolve target', '無法解析目標'),
  incompatible_mod_tags: bi('Incompatible with chosen mods\' tags', '與已選詞綴的標籤不相容'),
};

export interface WeightBasisEntry {
  statId: string;
  statLabel: string;
  weight: number;
  dpsPerUnit: number;
  ehpPerUnit: number;
  mappedFamilyId: string | null;
  selected: boolean;
  skipReason: AutoTargetSkipReason | null;
}

export interface AutoCraftPlanReport {
  equipSlot: string;
  inferredBase: string;
  inferredBaseText: Bi;
  baseSlug: string;
  ilvl: number;
  league: string;
  derivedTargets: string[];
  derivedTargetDetails: DerivedCraftTarget[];
  weightBasis: WeightBasisEntry[];
  plan: CraftPlanResult;
  notes: Bi[];
}

interface CraftableLadder {
  sourcePool: string;
  modType: string;
  familyId: string;
  families: readonly string[];
  affixSide: AffixSide;
  sampleStat: string;
  pattern: string;
  tokens: Set<string>;
  poolPriority: number;
  isDesecratedOnly: boolean;
}

function normalizePattern(text: string): string {
  const cleaned = text.replace(PAREN_QUALIFIER_RE, ' ').trim();
  return stripNumbersToPattern(cleaned).replace(/\+#/g, '#').replace(/\s+/g, ' ').trim();
}

function contentTokens(text: string): Set<string> {
  const cleaned = text.replace(PAREN_QUALIFIER_RE, ' ').toLowerCase();
  return new Set((cleaned.match(/[a-z]+/g) ?? []).filter(t => !STOPWORDS.has(t) && t.length >= 2));
}

const compactKey = (text: string): string => text.trim().toLowerCase().replace(/[^a-z0-9]+/g, '');
const cmpStr = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Every craftable prefix/suffix mod ladder on (base, ilvl). */
function indexCraftableLadders(engine: ModPoolEngine, base: BaseItemEntry, ilvl: number): CraftableLadder[] {
  const effTags = new Set([...base.tags, 'default']);
  const hasBone = engine.boneFamilyForBase(base) !== null;
  const forced = new Set<string>();
  for (const cat of ['essence', 'perfect_or_corrupted_essence', 'alloy']) {
    for (const lv of engine.listLevers(cat, true)) {
      if (lv.name === 'Essence of the Abyss') continue;
      const f = engine.lookupForcedModEntry(base, lv);
      if (f !== null && f.requiredLevel <= ilvl) forced.add(f.modId);
    }
  }
  const grouped = new Map<string, ModEntry[]>();
  for (const mod of engine.getModTiers(base.poe2dbSlug)) {
    if (mod.affixSide !== 'prefix' && mod.affixSide !== 'suffix') continue;
    if (mod.requiredLevel > ilvl) continue;
    if (mod.sourcePool === 'normal') {
      if (mod.weight <= 0 || !engine.isTagEligible(mod, effTags)) continue;
    } else if (mod.sourcePool === 'desecrated') {
      if (!hasBone) continue;
      if ((mod.weight <= 0 && !mod.bossTag) || !engine.isTagEligible(mod, effTags)) continue;
    } else if (mod.sourcePool === 'essence' || mod.sourcePool === 'perfect_essence' || mod.sourcePool === 'alloy') {
      if (!forced.has(mod.modId)) continue;
    } else continue;
    const key = `${mod.sourcePool}\u0000${mod.modType}`;
    let g = grouped.get(key);
    if (!g) grouped.set(key, (g = []));
    g.push(mod);
  }
  const normalTypes = new Set<string>();
  for (const k of grouped.keys()) {
    const [sp, mt] = k.split('\u0000');
    if (sp === 'normal') normalTypes.add(mt);
  }
  const prio: Record<string, number> = { normal: 0, desecrated: 1, essence: 2, perfect_essence: 3, alloy: 3 };
  const ladders: CraftableLadder[] = [];
  for (const [k, entries] of grouped) {
    const [sp, mt] = k.split('\u0000');
    entries.sort((a, b) => a.displayTier - b.displayTier || b.requiredLevel - a.requiredLevel);
    const top = entries[0];
    const first = top.statText ? top.statText.split(/\r?\n/)[0] : top.modType;
    ladders.push({
      sourcePool: sp, modType: mt, familyId: top.familyId, families: top.families, affixSide: top.affixSide, sampleStat: top.statText,
      pattern: normalizePattern(first), tokens: contentTokens(top.statText), poolPriority: prio[sp] ?? 4,
      isDesecratedOnly: sp === 'desecrated' && !normalTypes.has(mt),
    });
  }
  ladders.sort((a, b) => a.poolPriority - b.poolPriority || a.sampleStat.length - b.sampleStat.length || cmpStr(a.modType, b.modType));
  return ladders;
}

function matchStatToLadder(entry: StatWeightEntry, ladders: readonly CraftableLadder[]): CraftableLadder | null {
  const byType = new Map<string, CraftableLadder>();
  const byFam = new Map<string, CraftableLadder>();
  const byPat = new Map<string, CraftableLadder>();
  for (const ld of ladders) {
    if (!byType.has(ld.modType.toLowerCase())) byType.set(ld.modType.toLowerCase(), ld);
    if (!byFam.has(ld.familyId.toLowerCase())) byFam.set(ld.familyId.toLowerCase(), ld);
    if (ld.pattern && !byPat.has(ld.pattern)) byPat.set(ld.pattern, ld);
  }
  for (const raw of [entry.statId, entry.statLabel]) {
    const low = raw.trim().toLowerCase();
    if (!low) continue;
    const hit = byType.get(low) ?? byFam.get(low);
    if (hit) return hit;
  }
  for (const raw of [entry.statId, entry.statLabel]) {
    const probes = STAT_ALIAS_CANDIDATES[compactKey(raw)];
    if (!probes) continue;
    for (const p of probes) {
      const hit = byType.get(p.toLowerCase()) ?? byFam.get(p.toLowerCase());
      if (hit) return hit;
    }
  }
  const lp = normalizePattern(entry.statLabel);
  if (lp && byPat.has(lp)) return byPat.get(lp)!;
  const q = contentTokens(entry.statLabel);
  if (q.size >= 2) {
    const wantAdds = q.has('adds');
    const wantInc = q.has('increased');
    const scored: Array<[number, number, number, CraftableLadder]> = [];
    for (const ld of ladders) {
      if (ld.sampleStat.includes('\n')) continue;
      if (![...q].every(t => ld.tokens.has(t))) continue;
      if (wantAdds && !ld.tokens.has('adds')) continue;
      if (wantInc && !ld.tokens.has('increased')) continue;
      let extra = 0;
      for (const t of ld.tokens) if (!q.has(t)) extra++;
      if (extra > 2) continue;
      scored.push([ld.poolPriority, extra, ld.sampleStat.length, ld]);
    }
    if (scored.length) {
      scored.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2] || cmpStr(a[3].modType, b[3].modType));
      return scored[0][3];
    }
  }
  return null;
}

function coerceWeights(raw: readonly StatWeightEntry[] | Readonly<Record<string, number>>): StatWeightEntry[] {
  const sortW = (e: StatWeightEntry[]): StatWeightEntry[] => e.sort((a, b) => b.weight - a.weight || cmpStr(a.statId, b.statId));
  if (!Array.isArray(raw)) {
    return sortW(Object.entries(raw as Record<string, number>).map(([k, v]) => ({ statId: k, statLabel: k, weight: Number(v) })));
  }
  const entries = [...(raw as readonly StatWeightEntry[])];
  // PoB-ordered lists (with roll ranges or trade stat ids) keep their order; plain lists sort by weight.
  const pobOrdered = entries.some(e => e.rollMin != null || e.rollMax != null || /^(explicit|implicit|enchant|rune)\./.test(e.statId));
  return pobOrdered ? entries : sortW(entries);
}

export interface AutoCraftOptions {
  /** Explicit craft base; otherwise the equipped base, else the slot default. */
  baseName?: string | null;
  /** Base currently equipped in that slot (from the PoB build), used when baseName is absent. */
  equippedBaseName?: string | null;
  /** Per-slot stat weights: a list (PoB order kept when it has trade stat ids / roll ranges) or a stat -> weight map. */
  statWeights: readonly StatWeightEntry[] | Readonly<Record<string, number>>;
  ilvl?: number;
  maxTargets?: number;
  league?: string;
  maxDisplayTier?: number | null;
  prices?: PriceInput | null;
  nSims?: number;
  planner?: CraftingPlanner;
}

function inferBase(engine: ModPoolEngine, slot: string, explicit: string | null | undefined, equipped: string | null | undefined, notes: Bi[]): BaseItemEntry {
  if (explicit) return engine.resolveBase(explicit);
  if (equipped) {
    try {
      return engine.resolveBase(equipped);
    } catch {
      notes.push(bi(
        `Equipped base '${equipped}' in '${slot}' is not in the craft base catalog; falling back to default slot base.`,
        `「${slot}」裝備的基底「${nameBi(equipped).zh}」不在可製作基底清單中；改用該欄位的預設基底。`,
      ));
    }
  }
  const fb = DEFAULT_SLOT_CRAFT_BASES[slot.trim().toLowerCase()];
  if (fb) {
    if (!equipped) {
      notes.push(bi(
        `No equipped item base found in '${slot}'; using default craft base '${fb}'.`,
        `「${slot}」沒有裝備物品；改用預設製作基底「${nameBi(fb).zh}」。`,
      ));
    }
    return engine.resolveBase(fb);
  }
  throw new CraftError(bi(
    `Could not infer a craftable base item for equipment slot '${slot}'; pass baseName explicitly.`,
    `無法推斷裝備欄位「${slot}」的可製作基底；請直接指定基底。`,
  ));
}

/**
 * Derive verified craft targets from a build slot's stat weights and solve the crafting plan
 * (one planCraft call, default 1000 simulations).
 */
export function deriveAutoCraftTargets(equipSlot: string, opts: AutoCraftOptions): AutoCraftPlanReport {
  const maxTargets = Math.max(1, Math.trunc(opts.maxTargets ?? 2));
  const ilvl = opts.ilvl ?? 82;
  const league = opts.league ?? DEFAULT_LEAGUE;
  const planner = opts.planner ?? new CraftingPlanner();
  const engine = planner.engine;
  const notes: Bi[] = [];
  const base = inferBase(engine, equipSlot, opts.baseName, opts.equippedBaseName, notes);
  const entries = coerceWeights(opts.statWeights);
  const ladders = indexCraftableLadders(engine, base, ilvl);
  if (!ladders.length) {
    throw new CraftError(bi(
      `No craftable prefix/suffix modifiers exist for '${base.name}' at ilvl=${ilvl}.`,
      `「${nameBi(base.name).zh}」在物品等級 ${ilvl} 沒有可製作的前綴／後綴。`,
    ));
  }
  const specs: TargetSpec[] = [];
  const details: DerivedCraftTarget[] = [];
  const basis: WeightBasisEntry[] = [];
  const usedFams = new Set<string>();
  let usedP = 0;
  let usedS = 0;
  let desecOnly = 0;
  const activeNo = new Set(base.tags.filter(t => t.startsWith('no_')));
  const r4 = (x: number): number => Math.round(x * 1e4) / 1e4;
  for (const e of entries) {
    if (e.weight <= 0) continue;
    const row = (mapped: string | null, skip: AutoTargetSkipReason | null, selected = false): WeightBasisEntry => ({
      statId: e.statId, statLabel: e.statLabel, weight: r4(e.weight), dpsPerUnit: e.dpsPerUnit ?? 0, ehpPerUnit: e.ehpPerUnit ?? 0,
      mappedFamilyId: mapped, selected, skipReason: skip,
    });
    if (/^(implicit|enchant|rune)\./.test(e.statId)) {
      basis.push(row(null, 'non_explicit_stat'));
      continue;
    }
    const ld = matchStatToLadder(e, ladders);
    if (ld === null) {
      basis.push(row(null, 'not_in_base_mod_pool'));
      continue;
    }
    if (specs.length >= maxTargets) {
      basis.push(row(ld.familyId, 'target_limit_reached'));
      continue;
    }
    const candFams = new Set([ld.familyId, ...ld.families]);
    if ([...candFams].some(f => usedFams.has(f))) {
      basis.push(row(ld.familyId, 'mutually_exclusive_family'));
      continue;
    }
    if (ld.isDesecratedOnly && desecOnly >= 1) {
      basis.push(row(ld.familyId, 'item_limited_to_one_desecrated_mod'));
      continue;
    }
    if (ld.affixSide === 'prefix' && usedP >= base.maxPrefixes) {
      basis.push(row(ld.familyId, 'prefix_slots_full'));
      continue;
    }
    if (ld.affixSide === 'suffix' && usedS >= base.maxSuffixes) {
      basis.push(row(ld.familyId, 'suffix_slots_full'));
      continue;
    }
    const query = opts.maxDisplayTier != null ? `T${opts.maxDisplayTier} ${ld.modType}` : ld.modType;
    let spec: TargetSpec;
    try {
      spec = engine.resolveTarget(base.poe2dbSlug, query, ilvl);
    } catch (err) {
      if (!(err instanceof CraftError)) throw err;
      basis.push(row(ld.familyId, 'target_resolution_failed'));
      continue;
    }
    const addsNo = new Set<string>();
    for (const m of spec.matchingEntries.slice(0, 1)) for (const t of m.addsTags) if (t.startsWith('no_')) addsNo.add(t);
    const nextTags = new Set([...base.tags, 'default', ...activeNo, ...addsNo]);
    if (!spec.matchingEntries.some(m => engine.isTagEligible(m, nextTags))) {
      basis.push(row(ld.familyId, 'incompatible_mod_tags'));
      continue;
    }
    specs.push(spec);
    for (const f of candFams) usedFams.add(f);
    usedFams.add(spec.familyId);
    for (const t of addsNo) activeNo.add(t);
    if (spec.affixSide === 'prefix') usedP++;
    else usedS++;
    if (spec.matchingEntries.every(m => m.sourcePool === 'desecrated')) desecOnly++;
    details.push({
      query, familyId: spec.familyId, modType: spec.modType, affixSide: spec.affixSide, label: spec.label, sourceStatId: e.statId,
      sourceStatLabel: e.statLabel, statWeight: r4(e.weight),
    });
    basis.push(row(spec.familyId, null, true));
  }
  if (!specs.length) {
    throw new CraftError(bi(
      `Could not map any positive PoB2 stat weights for slot '${equipSlot}' to craftable modifiers on '${base.name}' (ilvl=${ilvl}).`,
      `無法將欄位「${equipSlot}」的任何正向能力權重對應到「${nameBi(base.name).zh}」（物品等級 ${ilvl}）上可製作的詞綴。`,
    ));
  }
  const plan = planner.planCraft(base.name, ilvl, specs, { prices: opts.prices, league, nSims: opts.nSims ?? 1000, useFallbackPrices: true });
  return {
    equipSlot, inferredBase: base.name, inferredBaseText: nameBi(base.name), baseSlug: base.poe2dbSlug, ilvl, league,
    derivedTargets: details.map(d => d.query), derivedTargetDetails: details, weightBasis: basis.slice(0, 20), plan, notes,
  };
}
