// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
// Core crafting data types (pool_catalog.py dataclasses).
import type { Bi } from './text.ts';

export type AffixSide = 'prefix' | 'suffix' | 'implicit' | 'enchant' | 'socketable' | 'corrupted' | 'skill' | 'none';
export type Rarity = 'normal' | 'magic' | 'rare' | 'unique' | 'gem' | 'currency' | 'quest';
export type ModDomain = 'explicit' | 'implicit' | 'fractured' | 'desecrated' | 'rune' | 'enchant' | 'crafted' | 'corrupted' | 'skill';

export const MARK_OF_ABYSS_MOD_ID = 'MarkOfTheAbyssalLord';

export interface BaseItemEntry {
  readonly id: string;
  readonly name: string;
  readonly itemClass: string;
  readonly poe2dbSlug: string;
  readonly dropLevel: number;
  readonly maxPrefixes: number;
  readonly maxSuffixes: number;
  readonly tags: readonly string[];
  readonly implicits: readonly string[];
  readonly isLivePoe2: boolean;
}

export interface ModEntry {
  readonly modId: string;
  readonly modType: string;
  readonly familyId: string;
  readonly families: readonly string[];
  readonly baseGroupSlug: string;
  readonly sourcePool: string;
  readonly affixSide: AffixSide;
  readonly affixName: string;
  readonly internalRankAsc: number;
  readonly displayTier: number;
  readonly requiredLevel: number;
  /** Community-estimated spawn weight (see WEIGHTS_INFO). */
  readonly weight: number;
  readonly weightConfidence: string;
  readonly bossTag: string | null;
  readonly currencyName: string | null;
  readonly isAlloy: boolean;
  readonly removesMod: boolean;
  readonly addsTags: readonly string[];
  readonly spawnWeights: ReadonlyArray<readonly [string, number]>;
  readonly modTags: readonly string[];
  readonly statText: string;
}

export interface LeverEntry {
  readonly leverId: string;
  readonly name: string;
  readonly category: string;
  readonly isActiveDropInPatch: boolean;
  readonly appliesToRarities: string;
  readonly targetClasses: readonly string[];
  readonly maxItemLevel: number | null;
  readonly minModLevelFloor: number | null;
  readonly omenSideConstraint: AffixSide | null;
  readonly omenBossConstraint: string | null;
  readonly forcedMods: Readonly<Record<string, string>>;
  readonly description: string;
}

export interface CraftingMod {
  readonly modId: string;
  readonly modType: string;
  readonly familyId: string;
  readonly families: readonly string[];
  readonly affixSide: AffixSide;
  readonly displayTier: number;
  readonly requiredLevel: number;
  readonly statText: string;
  readonly addsTags: readonly string[];
  readonly modTags: readonly string[];
  readonly fractured: boolean;
  readonly isDesecrated: boolean;
  readonly isAbyssMark: boolean;
}

/** Build a synthetic CraftingMod (fillers, unknown mods). */
export function makeMod(m: {
  modId: string; modType?: string; familyId?: string; families?: readonly string[];
  affixSide: AffixSide; displayTier: number; requiredLevel: number; statText: string;
  addsTags?: readonly string[]; modTags?: readonly string[];
  fractured?: boolean; isDesecrated?: boolean; isAbyssMark?: boolean;
}): CraftingMod {
  return {
    modId: m.modId,
    modType: m.modType ?? m.modId,
    familyId: m.familyId ?? m.modId,
    families: m.families ?? [m.familyId ?? m.modId],
    affixSide: m.affixSide,
    displayTier: m.displayTier,
    requiredLevel: m.requiredLevel,
    statText: m.statText,
    addsTags: m.addsTags ?? [],
    modTags: m.modTags ?? [],
    fractured: m.fractured ?? false,
    isDesecrated: m.isDesecrated ?? false,
    isAbyssMark: m.isAbyssMark ?? false,
  };
}

export function modFromEntry(entry: ModEntry, opts: { fractured?: boolean; isDesecrated?: boolean } = {}): CraftingMod {
  const desec = opts.isDesecrated ?? entry.sourcePool === 'desecrated';
  return {
    modId: entry.modId,
    modType: entry.modType,
    familyId: entry.familyId,
    families: entry.families,
    affixSide: entry.affixSide,
    displayTier: entry.displayTier,
    requiredLevel: entry.requiredLevel,
    statText: entry.statText,
    addsTags: entry.addsTags,
    modTags: entry.modTags,
    fractured: opts.fractured ?? false,
    isDesecrated: desec,
    isAbyssMark: entry.statText.includes('Mark of the Abyssal Lord') || entry.modId === MARK_OF_ABYSS_MOD_ID,
  };
}

export function withFractured(m: CraftingMod, fractured = true): CraftingMod {
  return { ...m, fractured };
}

export class CraftingState {
  base: BaseItemEntry;
  ilvl: number;
  rarity: Rarity;
  mods: CraftingMod[];
  quality: number;
  catalystTag: string | null;

  constructor(init: { base: BaseItemEntry; ilvl: number; rarity?: Rarity; mods?: CraftingMod[]; quality?: number; catalystTag?: string | null }) {
    this.base = init.base;
    this.ilvl = init.ilvl;
    this.rarity = init.rarity ?? 'normal';
    this.mods = init.mods ?? [];
    this.quality = init.quality ?? 0;
    this.catalystTag = init.catalystTag ?? null;
  }

  clone(): CraftingState {
    return new CraftingState({
      base: this.base, ilvl: this.ilvl, rarity: this.rarity, mods: [...this.mods], quality: this.quality, catalystTag: this.catalystTag,
    });
  }

  get prefixCount(): number {
    let n = 0;
    for (const m of this.mods) if (m.affixSide === 'prefix') n++;
    return n;
  }

  get suffixCount(): number {
    let n = 0;
    for (const m of this.mods) if (m.affixSide === 'suffix') n++;
    return n;
  }

  maxSlotsForRarity(rarity?: Rarity): [number, number] {
    const rar = rarity ?? this.rarity;
    if (rar === 'normal') return [0, 0];
    if (rar === 'magic') return [1, 1];
    return [this.base.maxPrefixes, this.base.maxSuffixes];
  }

  hasOpenPrefix(rarity?: Rarity): boolean {
    return this.prefixCount < this.maxSlotsForRarity(rarity)[0];
  }

  hasOpenSuffix(rarity?: Rarity): boolean {
    return this.suffixCount < this.maxSlotsForRarity(rarity)[1];
  }

  get hasFractured(): boolean {
    return this.mods.some(m => m.fractured);
  }

  get hasDesecrated(): boolean {
    return this.mods.some(m => m.isDesecrated);
  }

  get hasAbyssMark(): boolean {
    return this.mods.some(m => m.isAbyssMark);
  }

  blockedFamilies(): Set<string> {
    const s = new Set<string>();
    for (const m of this.mods) for (const f of m.families) s.add(f);
    return s;
  }

  effectiveTags(): Set<string> {
    const tags = new Set<string>(this.base.tags);
    for (const m of this.mods) for (const t of m.addsTags) tags.add(t);
    tags.add('default');
    return tags;
  }
}

export interface TargetSpec {
  readonly label: string;
  readonly affixSide: AffixSide;
  readonly modType: string;
  readonly familyId: string;
  readonly matchingModIds: ReadonlySet<string>;
  readonly matchingEntries: readonly ModEntry[];
  readonly maxDisplayTier: number | null;
  readonly defaultedToT1: boolean;
}

export function specSatisfiedBy(sp: TargetSpec, state: CraftingState): boolean {
  return state.mods.some(m => sp.matchingModIds.has(m.modId));
}

export function specBlockedByJunk(sp: TargetSpec, state: CraftingState): boolean {
  if (specSatisfiedBy(sp, state)) return false;
  return state.mods.some(m => m.families.includes(sp.familyId));
}

/** Target as a query object (mirrors poe2brain's dict targets). */
export interface TargetQuery {
  query?: string;
  mod?: string;
  mod_id?: string;
  /** Worst acceptable display tier (1 = best). null = any tier. */
  max_display_tier?: number | null;
  tier?: number | null;
  source_pool?: string;
}

export type TargetInput = string | TargetQuery | TargetSpec;

export function isTargetSpec(t: TargetInput): t is TargetSpec {
  return typeof t === 'object' && t !== null && 'matchingModIds' in t;
}

export interface PoolEvalResult {
  readonly lever: LeverEntry;
  readonly omens: readonly LeverEntry[];
  readonly hitProbability: number;
  readonly collateralRemoveProbability: number;
  readonly eligiblePoolWeight: number;
  readonly targetWeight: number;
  readonly matchingTiers: readonly ModEntry[];
  readonly notes: Bi;
  readonly warnings: readonly Bi[];
}

// ---------------------------------------------------------------------------------------------
// The item shape crafting needs from the clipboard parser (another module parses the text).
// ---------------------------------------------------------------------------------------------

export interface ParsedCraftMod {
  /** One stat line (or the first line of a hybrid) as shown in game, without "(fractured)" etc. tags. */
  rawText: string;
  /** Default 'explicit'. Only explicit / fractured / desecrated mods are used for crafting. */
  domain?: ModDomain;
  /** Convenience flags; equivalent to domain 'fractured' / 'desecrated'. */
  fractured?: boolean;
  desecrated?: boolean;
  /** From advanced (Ctrl+Alt+C) copy: "{ Prefix Modifier "Name" (Tier: 2) }". */
  affixSide?: 'prefix' | 'suffix' | null;
  affixName?: string | null;
  displayTier?: number | null;
  requiredLevel?: number | null;
  /** Rolled numbers on the line; derived from rawText when omitted. */
  values?: number[];
  /** Roll ranges from advanced copy, e.g. "(105-119)". */
  rollRanges?: Array<{ min: number; max: number }>;
  /** A known mod_tiers mod id, when the parser already resolved it (skips text matching). */
  modId?: string;
}

export interface ParsedCraftItem {
  baseType: string;
  itemLevel?: number | null;
  rarity: Rarity | string;
  /** Requirements: level (used as an ilvl fallback when itemLevel is missing). */
  requiredLevel?: number;
  quality?: number;
  /** e.g. "Flickering Catalyst" (its first word becomes the catalyst tag). */
  catalystType?: string | null;
  corrupted?: boolean;
  mirrored?: boolean;
  mods: ParsedCraftMod[];
}
