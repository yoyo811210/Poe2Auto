// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
// SQLite hydration of crafting levers, base items and mod tiers (pool_catalog.py).
import { rows, row, json } from '../db.ts';
import { CraftError, RemovedLeverError, bi, enFromZh } from './text.ts';
import {
  CraftingState, MARK_OF_ABYSS_MOD_ID, isTargetSpec, makeMod, modFromEntry,
} from './types.ts';
import type {
  AffixSide, BaseItemEntry, CraftingMod, LeverEntry, ModDomain, ModEntry, ParsedCraftItem, ParsedCraftMod, Rarity,
  TargetInput, TargetSpec,
} from './types.ts';
import type { Bi } from './text.ts';

export const POB_CLASS_TO_SLUG_PREFIX: Readonly<Record<string, string>> = {
  'Helmet': 'Helmets', 'Body Armour': 'Body_Armours', 'Gloves': 'Gloves', 'Boots': 'Boots', 'Shield': 'Shields',
  'Buckler': 'Bucklers', 'Focus': 'Foci', 'Belt': 'Belts', 'Ring': 'Rings', 'Amulet': 'Amulets', 'Wand': 'Wands',
  'Sceptre': 'Sceptres', 'Staff': 'Staves', 'Quarterstaff': 'Quarterstaves', 'Warstaff': 'Quarterstaves', 'Bow': 'Bows',
  'Crossbow': 'Crossbows', 'Quiver': 'Quivers', 'One Hand Mace': 'One_Hand_Maces', 'Two Hand Mace': 'Two_Hand_Maces',
  'One Hand Sword': 'One_Hand_Swords', 'Two Hand Sword': 'Two_Hand_Swords', 'One Hand Axe': 'One_Hand_Axes',
  'Two Hand Axe': 'Two_Hand_Axes', 'Spear': 'Spears', 'Flail': 'Flails', 'Dagger': 'Daggers', 'Claw': 'Claws',
  'Talisman': 'Talismans', 'Trap': 'Traps',
};

const LEVER_ALIASES: Readonly<Record<string, string>> = {
  transmute: 'orb_of_transmutation', transmutation: 'orb_of_transmutation',
  greater_transmute: 'greater_orb_of_transmutation', perfect_transmute: 'perfect_orb_of_transmutation',
  augment: 'orb_of_augmentation', augmentation: 'orb_of_augmentation',
  greater_augment: 'greater_orb_of_augmentation', perfect_augment: 'perfect_orb_of_augmentation',
  regal: 'regal_orb', greater_regal: 'greater_regal_orb', perfect_regal: 'perfect_regal_orb',
  exalt: 'exalted_orb', exalted: 'exalted_orb', greater_exalt: 'greater_exalted_orb', greater_exalted: 'greater_exalted_orb',
  perfect_exalt: 'perfect_exalted_orb', perfect_exalted: 'perfect_exalted_orb',
  chaos: 'chaos_orb', greater_chaos: 'greater_chaos_orb', perfect_chaos: 'perfect_chaos_orb',
  annul: 'orb_of_annulment', annulment: 'orb_of_annulment', alchemy: 'orb_of_alchemy',
  fracture: 'fracturing_orb', fracturing: 'fracturing_orb', whittling: 'omen_of_whittling',
};

const POE1_REMOVED_LEVER_PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
  [/(?:^|_)(?:orb_of_)?scour(?:ing)?(?:_|$)/, 'Orb of Scouring'],
  [/(?:^|_)(?:orb_of_)?alteration(?:_|$)|^alt$/, 'Orb of Alteration'],
  [/(?:^|_)(?:orb_of_)?fusing(?:_|$)/, 'Orb of Fusing'],
  [/(?:^|_)chromatic(?:_orb)?(?:_|$)/, 'Chromatic Orb'],
  [/(?:^|_)fossils?(?:_|$)/, 'Fossil'],
  [/(?:^|_)resonators?(?:_|$)/, 'Resonator'],
  [/(?:^|_)(?:harvest|horticraft[a-z0-9_]*)(?:_|$)/, 'Harvest'],
  [/(?:^|_)eldritch(?:_|$)/, 'Eldritch currency'],
  [/(?:^|_)(?:crafting_bench|bench_craft|prefixes_cannot_be_changed|suffixes_cannot_be_changed|cannot_roll_(?:attack|caster)_mods?|multimod)(?:_|$)/, 'Crafting Bench'],
];

const WEAPON_CLASS_TAGS = new Set(['weapon', 'wand', 'staff', 'sceptre', 'warstaff']);
const WEAPON_FALLBACK_SLUGS = new Set([
  'Claws', 'Daggers', 'Wands', 'One_Hand_Swords', 'One_Hand_Axes', 'One_Hand_Maces', 'Sceptres', 'Spears', 'Flails',
  'Bows', 'Staves', 'Two_Hand_Swords', 'Two_Hand_Axes', 'Two_Hand_Maces', 'Quarterstaves', 'Crossbows', 'Talismans',
]);

/** True when `base` belongs to a `crafting_levers.target_classes_json` class. */
export function baseMatchesTargetClass(base: BaseItemEntry, targetClass: string): boolean {
  if (base.itemClass === targetClass) return true;
  if (targetClass === 'Weapon') {
    if (base.itemClass === 'TrapTool') return false;
    if (base.id.startsWith('Metadata/Items/Weapons/')) return true;
    if (base.tags.some(t => WEAPON_CLASS_TAGS.has(t))) return true;
    return WEAPON_FALLBACK_SLUGS.has(base.poe2dbSlug);
  }
  const slugPrefix = POB_CLASS_TO_SLUG_PREFIX[targetClass];
  return !!slugPrefix && base.poe2dbSlug.startsWith(slugPrefix);
}

export function normKey(text: string): string {
  return text.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}

export function splitLines(text: string): string[] {
  if (!text) return [];
  const parts = text.split(/\r\n|\r|\n/);
  if (parts.length && parts[parts.length - 1] === '') parts.pop();
  return parts;
}

export function firstLine(text: string, fallback = ''): string {
  return text ? (splitLines(text)[0] ?? fallback) : fallback;
}

export function extractPrimaryRollBounds(statText: string): [number, number] | null {
  const first = statText ? (splitLines(statText)[0] ?? '') : '';
  const rm = /\(([+-]?\d+(?:\.\d+)?)\s*-\s*([+-]?\d+(?:\.\d+)?)\)/.exec(first);
  if (rm) {
    const a = Math.abs(Number(rm[1]));
    const b = Math.abs(Number(rm[2]));
    return [Math.min(a, b), Math.max(a, b)];
  }
  const nm = /[+-]?(\d+(?:\.\d+)?)/.exec(first);
  if (nm) {
    const v = Math.abs(Number(nm[1]));
    return [v, v];
  }
  return null;
}

const RANGE_OR_NUM_TOKEN_RE = /\((?<lo>[+-]?\d+(?:\.\d+)?)\s*-\s*(?<hi>[+-]?\d+(?:\.\d+)?)\)|(?<num>[+-]?\d+(?:\.\d+)?)/g;

export function extractAllRollBounds(statText: string): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (const m of statText.matchAll(RANGE_OR_NUM_TOKEN_RE)) {
    const g = m.groups ?? {};
    if (g['lo'] !== undefined && g['hi'] !== undefined) {
      const a = Math.abs(Number(g['lo']));
      const b = Math.abs(Number(g['hi']));
      out.push([Math.min(a, b), Math.max(a, b)]);
    } else if (g['num'] !== undefined) {
      const v = Math.abs(Number(g['num']));
      out.push([v, v]);
    }
  }
  return out;
}

export function stripNumbersToPattern(text: string): string {
  let s = text.replace(/[+-]?\([^)]*\)/g, '#');
  s = s.replace(/[+-]?\d+(?:\.\d+)?/g, '#');
  return s.replace(/\s+/g, ' ').trim().toLowerCase();
}

interface LeverRow {
  lever_id: string; name: string; category: string; is_active_drop_in_patch: number; applies_to_rarities: string;
  target_classes_json: string; max_item_level: number | null; min_mod_level_floor: number | null;
  omen_side_constraint: string | null; omen_boss_constraint: string | null; forced_mods_json: string; description: string;
}

interface ModRow {
  mod_id: string; mod_type: string; family_id: string; families_json: string; base_group_slug: string; source_pool: string;
  affix_side: string; affix_name: string; internal_rank_asc: number; display_tier: number; required_level: number;
  weight: number; weight_confidence: string; boss_tag: string | null; currency_name: string | null; is_alloy: number;
  removes_mod: number; adds_tags_json: string; spawn_weights_json: string; mod_tags_json: string; stat_text: string;
}

interface BaseRow {
  id: string; name: string; item_class: string; poe2db_slug: string; drop_level: number; max_prefixes: number;
  max_suffixes: number; tags_json: string; implicits_json: string; is_live_poe2: number;
}

const AFFIX_SIDES = new Set<string>(['prefix', 'suffix', 'implicit', 'enchant', 'socketable', 'corrupted', 'skill', 'none']);

function rowToBase(r: BaseRow): BaseItemEntry {
  return {
    id: r.id, name: r.name, itemClass: r.item_class, poe2dbSlug: r.poe2db_slug, dropLevel: Number(r.drop_level),
    maxPrefixes: Number(r.max_prefixes), maxSuffixes: Number(r.max_suffixes), tags: json<string[]>(r.tags_json, []),
    implicits: json<string[]>(r.implicits_json, []), isLivePoe2: !!r.is_live_poe2,
  };
}

/** SQLite hydration, tag/base loading and data normalization for PoE2 crafting pools. */
export class PoolCatalog {
  levers: LeverEntry[] = [];
  leversByKey = new Map<string, LeverEntry>();
  modsBySlug = new Map<string, ModEntry[]>();
  basesCache = new Map<string, BaseItemEntry>();
  private poolCache = new Map<string, ModEntry[]>();

  constructor() {
    this.loadLevers();
  }

  private loadLevers(): void {
    for (const r of rows<LeverRow>('SELECT * FROM crafting_levers ORDER BY name')) {
      const side = r.omen_side_constraint === 'prefix' || r.omen_side_constraint === 'suffix' ? r.omen_side_constraint : null;
      const entry: LeverEntry = {
        leverId: r.lever_id, name: r.name, category: r.category, isActiveDropInPatch: !!r.is_active_drop_in_patch,
        appliesToRarities: r.applies_to_rarities, targetClasses: json<string[]>(r.target_classes_json, []),
        maxItemLevel: r.max_item_level ?? null, minModLevelFloor: r.min_mod_level_floor ?? null,
        omenSideConstraint: side, omenBossConstraint: r.omen_boss_constraint ?? null,
        forcedMods: json<Record<string, string>>(r.forced_mods_json, {}), description: r.description ?? '',
      };
      this.levers.push(entry);
      this.leversByKey.set(entry.leverId, entry);
      this.leversByKey.set(normKey(entry.name), entry);
    }
  }

  listLevers(category: string | null = null, activeOnly = true): LeverEntry[] {
    let out = this.levers;
    if (category !== null) out = out.filter(lv => lv.category === category);
    if (activeOnly) out = out.filter(lv => lv.isActiveDropInPatch);
    return [...out];
  }

  resolveLever(nameOrId: string, allowLegacy = false): LeverEntry {
    let key = normKey(enFromZh(nameOrId.trim()));
    if (key.includes('recombinat') && !allowLegacy) {
      throw new RemovedLeverError(bi(
        'Recombinators (and Omen of Recombination) were phased out in PoE2 Patch 0.5 (Return of the Ancients). '
        + 'Use Essences, Perfect Essences, Verisium Alloys, Desecration Bones, or Omens instead.',
        '重組器（與重組預兆）已在 PoE2 0.5 版移除。請改用精髓、完美精髓、維瑞西姆合金、褻瀆骨或預兆。',
      ));
    }
    if (key.includes('homogenising') || key.includes('homogenizing')) key = key.replace('homogenizing', 'homogenising');
    key = LEVER_ALIASES[key] ?? key;
    let entry = this.leversByKey.get(key);
    if (entry === undefined) {
      for (const [pat, label] of POE1_REMOVED_LEVER_PATTERNS) {
        if (pat.test(key)) {
          throw new RemovedLeverError(bi(
            `'${label}' ('${nameOrId}') does not exist in Path of Exile 2: PoE1 reset currencies (Scouring/Alteration/Fusing/Chromatic), `
            + 'Fossils, Resonators, Harvest, Eldritch currencies, and the Crafting Bench were removed. Use PoE2 Tiered Orbs, Essences, '
            + 'Perfect/Corrupted Essences, Verisium Alloys, Desecration Bones, or Omens instead.',
            `「${label}」（${nameOrId}）在流亡黯道 2 中不存在：PoE1 的重置類通貨（重鑄、改造、幻色、鏈結）、化石、共振器、豐收、異能通貨與工藝台皆已移除。`
            + '請改用 PoE2 的分階通貨、精髓、完美／腐化精髓、維瑞西姆合金、褻瀆骨或預兆。',
          ));
        }
      }
      for (const [candKey, cand] of this.leversByKey) {
        if (candKey.includes(key)) {
          entry = cand;
          break;
        }
      }
    }
    if (entry === undefined) {
      throw new CraftError(bi(`Unknown PoE2 crafting lever: '${nameOrId}'`, `未知的 PoE2 製作通貨：「${nameOrId}」`));
    }
    if (!entry.isActiveDropInPatch && !allowLegacy) {
      throw new RemovedLeverError(bi(
        `'${entry.name}' is NOT active in PoE2 Patch 0.5.5: Omen of Homogenising Exaltation/Coronation were removed from drop pools `
        + 'in Patch 0.4, and Recombinators were phased out in Patch 0.5.',
        `「${entry.name}」在 PoE2 0.5.5 版已無法取得：同質化提升／加冕預兆於 0.4 版移出掉落池，重組器於 0.5 版移除。`,
      ));
    }
    return entry;
  }

  leverMatchesBaseClass(base: BaseItemEntry, lever: LeverEntry): boolean {
    if (!lever.targetClasses.length) return true;
    return lever.targetClasses.some(c => baseMatchesTargetClass(base, c));
  }

  /** Active Desecration Bone family (Jawbone / Rib / Collarbone) for `base`. */
  boneFamilyForBase(base: BaseItemEntry): string | null {
    for (const lv of this.listLevers('bone', true)) {
      if (this.leverMatchesBaseClass(base, lv)) {
        const idx = lv.name.lastIndexOf(' ');
        if (idx > 0) return lv.name.slice(idx + 1);
      }
    }
    return null;
  }

  matchingBoneForBase(base: BaseItemEntry, attempted: LeverEntry): LeverEntry | null {
    const tierPrefix = attempted.name.split(' ', 1)[0];
    const compat = this.listLevers('bone', true).filter(lv => this.leverMatchesBaseClass(base, lv));
    if (!compat.length) return null;
    for (const lv of compat) if (lv.name.startsWith(`${tierPrefix} `)) return lv;
    for (const lv of compat) if (lv.name.startsWith('Preserved ')) return lv;
    return compat[0];
  }

  /** Map an Essence/Alloy/Desecrated mod to its equivalent normal-pool display tier. */
  normalDisplayTierForMod(baseSlug: string, mod: ModEntry, ilvl = 100): number | null {
    const normalMods = this.getModTiers(baseSlug, 'normal');
    for (const nm of normalMods) if (nm.modId === mod.modId) return nm.displayTier;
    const bounds = extractPrimaryRollBounds(mod.statText);
    if (bounds === null) return null;
    const sameFam = normalMods
      .filter(nm => nm.familyId === mod.familyId && nm.affixSide === mod.affixSide && nm.requiredLevel <= ilvl)
      .sort((a, b) => a.displayTier - b.displayTier);
    if (!sameFam.length) return null;
    const modHi = bounds[1];
    for (const nm of sameFam) {
      const nb = extractPrimaryRollBounds(nm.statText);
      if (nb !== null && modHi >= nb[0]) return nm.displayTier;
    }
    return sameFam[sameFam.length - 1].displayTier;
  }

  /** Warnings when unqualified (<=T1 by default) targets have a deterministic T2-T4 Essence. */
  findEssenceTierShortcuts(base: BaseItemEntry, ilvl: number, specs: readonly TargetSpec[]): Bi[] {
    const warnings: Bi[] = [];
    const activeEssences: LeverEntry[] = [];
    for (const cat of ['essence', 'perfect_or_corrupted_essence', 'alloy']) {
      for (const lv of this.listLevers(cat, true)) {
        if (lv.name !== 'Essence of the Abyss' && Object.keys(lv.forcedMods).length) activeEssences.push(lv);
      }
    }
    for (const sp of specs) {
      if (!sp.defaultedToT1) continue;
      let best: { tier: number; cat: number; negHi: number; lv: LeverEntry; forced: ModEntry } | null = null;
      for (const lv of activeEssences) {
        const forced = this.lookupForcedModEntry(base, lv);
        if (forced === null) continue;
        if (forced.affixSide !== sp.affixSide || forced.familyId !== sp.familyId) continue;
        if (sp.matchingModIds.has(forced.modId)) continue;
        const eqTier = this.normalDisplayTierForMod(base.poe2dbSlug, forced, ilvl);
        if (eqTier === null || eqTier < 2 || eqTier > 4) continue;
        const b = extractPrimaryRollBounds(forced.statText);
        const hi = b !== null ? b[1] : 0;
        const cand = { tier: eqTier, cat: lv.category === 'essence' ? 0 : 1, negHi: -hi, lv, forced };
        if (best === null || cmpTuple([cand.tier, cand.cat, cand.negHi], [best.tier, best.cat, best.negHi]) < 0) best = cand;
      }
      if (best !== null) {
        const stat = firstLine(best.forced.statText, best.forced.modId);
        const t = best.tier;
        warnings.push(bi(
          `Target '${sp.familyId}' defaulted to <=T1 (no explicit tier given): ${best.lv.name} deterministically guarantees T${t} `
          + `(${stat}) on ${base.poe2dbSlug}; specify 't${t} ${sp.familyId}' if T${t} is acceptable.`,
          `目標「${sp.familyId}」未指定階級，預設只接受 T1：${best.lv.name} 可在 ${base.poe2dbSlug} 上保證 T${t}（${stat}）；`
          + `若 T${t} 可接受，請改用「t${t} ${sp.familyId}」。`,
        ));
      }
    }
    return warnings;
  }

  resolveBase(nameOrSlug: string): BaseItemEntry {
    let clean = enFromZh(nameOrSlug.trim());
    for (const prefix of ['Superior ', 'Exceptional ', 'Runeforged ', 'Runemastered ']) {
      if (clean.startsWith(prefix)) clean = clean.slice(prefix.length).trim();
    }
    if (clean.toLowerCase() === 'precursor tablet') clean = 'Irradiated Tablet';
    else if (clean.toLowerCase().includes('precursor tablet')) clean = clean.replace(/\bPrecursor\s+Tablet\b/i, 'Tablet').trim();

    const cacheKey = clean.toLowerCase();
    const cached = this.basesCache.get(cacheKey);
    if (cached) return cached;

    let r = row<BaseRow>(
      `SELECT * FROM base_items WHERE lower(name) = lower(?) AND poe2db_slug IS NOT NULL
       ORDER BY is_live_poe2 DESC, drop_level DESC LIMIT 1`, clean);
    if (r === undefined) {
      const cands = rows<BaseRow>(
        'SELECT * FROM base_items WHERE lower(poe2db_slug) = lower(?) ORDER BY is_live_poe2 DESC, drop_level DESC',
        clean.replace(/ /g, '_'));
      if (cands.length) {
        const keyOf = (c: BaseRow): number[] => [
          json<string[]>(c.tags_json, []).filter(t => t.startsWith('no_')).length, -Number(c.is_live_poe2), -Number(c.drop_level),
        ];
        cands.sort((a, b) => cmpTuple(keyOf(a), keyOf(b)));
        r = cands[0];
      }
    }
    if (r === undefined) {
      const stripped = clean.replace(/^(Expert|Advanced)\s+/i, '');
      r = row<BaseRow>(
        `SELECT * FROM base_items WHERE lower(name) LIKE '%' || lower(?) || '%' AND poe2db_slug IS NOT NULL
         ORDER BY is_live_poe2 DESC, drop_level DESC LIMIT 1`, stripped);
    }
    if (r === undefined) {
      const probe = clean.replace(/ /g, '_');
      const hit = row<{ base_group_slug: string }>(
        'SELECT base_group_slug FROM mod_tiers WHERE lower(base_group_slug) = lower(?) LIMIT 1', probe);
      if (hit) {
        const slug = hit.base_group_slug;
        const isSmall = ['Tablet', 'Ruby', 'Emerald', 'Sapphire', 'Diamond'].some(k => slug.includes(k));
        const maxPs = isSmall ? 2 : (slug.includes('Flask') || slug === 'Charms' ? 1 : 3);
        const entry: BaseItemEntry = {
          id: `Slug/${slug}`, name: slug.replace(/_/g, ' '), itemClass: slug, poe2dbSlug: slug, dropLevel: 1,
          maxPrefixes: maxPs, maxSuffixes: maxPs, tags: ['default'], implicits: [], isLivePoe2: true,
        };
        this.basesCache.set(cacheKey, entry);
        return entry;
      }
      throw new CraftError(bi(
        `Could not resolve PoE2 base item or class slug: '${nameOrSlug}'`,
        `找不到 PoE2 基底物品或類別：「${nameOrSlug}」`,
      ));
    }
    const entry = rowToBase(r);
    this.basesCache.set(cacheKey, entry);
    return entry;
  }

  private rowToMod(r: ModRow, override: Partial<ModEntry> = {}): ModEntry {
    const side = (AFFIX_SIDES.has(r.affix_side) ? r.affix_side : 'none') as AffixSide;
    const sw = json<unknown[]>(r.spawn_weights_json, [])
      .filter((x): x is { tag: unknown; weight: unknown } => typeof x === 'object' && x !== null)
      .map(x => [String(x.tag), Math.trunc(Number(x.weight))] as const);
    return {
      modId: r.mod_id, modType: r.mod_type, familyId: r.family_id, families: json<string[]>(r.families_json, []),
      baseGroupSlug: r.base_group_slug, sourcePool: r.source_pool, affixSide: side, affixName: r.affix_name,
      internalRankAsc: Number(r.internal_rank_asc), displayTier: Number(r.display_tier), requiredLevel: Number(r.required_level),
      weight: Number(r.weight), weightConfidence: r.weight_confidence, bossTag: r.boss_tag ?? null,
      currencyName: r.currency_name ?? null, isAlloy: !!r.is_alloy, removesMod: !!r.removes_mod,
      addsTags: json<string[]>(r.adds_tags_json, []), spawnWeights: sw, modTags: json<string[]>(r.mod_tags_json, []),
      statText: r.stat_text ?? '',
      ...override,
    };
  }

  /** All mod tiers of a base group, optionally restricted to one source pool. Do not mutate. */
  getModTiers(baseSlug: string, sourcePool: string | null = null): readonly ModEntry[] {
    let all = this.modsBySlug.get(baseSlug);
    if (all === undefined) {
      const parsed = rows<ModRow>(
        'SELECT * FROM mod_tiers WHERE base_group_slug = ? ORDER BY affix_side, mod_type, display_tier', baseSlug,
      ).map(r => this.rowToMod(r));
      const seen = new Set(parsed.map(m => m.modId));
      for (const lv of this.levers) {
        if (!lv.isActiveDropInPatch || !Object.keys(lv.forcedMods).length) continue;
        let forcedMid: string | undefined = lv.forcedMods[baseSlug];
        if (forcedMid === undefined) {
          for (const [kCls, vMid] of Object.entries(lv.forcedMods)) {
            const pref = POB_CLASS_TO_SLUG_PREFIX[kCls];
            if (pref && baseSlug.startsWith(pref)) {
              forcedMid = vMid;
              break;
            }
          }
        }
        if (forcedMid && !seen.has(forcedMid)) {
          const fr = row<ModRow>('SELECT * FROM mod_tiers WHERE mod_id = ? LIMIT 1', forcedMid);
          if (fr !== undefined && (fr.affix_side === 'prefix' || fr.affix_side === 'suffix')) {
            seen.add(forcedMid);
            parsed.push(this.rowToMod(fr, {
              baseGroupSlug: baseSlug,
              sourcePool: fr.source_pool !== 'normal' ? fr.source_pool : 'essence',
              weight: 0, weightConfidence: 'deterministic', bossTag: null, currencyName: lv.name,
              isAlloy: lv.category === 'alloy',
              removesMod: lv.category === 'perfect_or_corrupted_essence' || lv.category === 'alloy',
              spawnWeights: [],
            }));
          }
        }
      }
      all = parsed;
      this.modsBySlug.set(baseSlug, all);
    }
    if (sourcePool === null) return all;
    const ck = `${baseSlug}\u0000${sourcePool}`;
    let sub = this.poolCache.get(ck);
    if (sub === undefined) {
      sub = all.filter(m => m.sourcePool === sourcePool);
      this.poolCache.set(ck, sub);
    }
    return sub;
  }

  lookupForcedModEntry(base: BaseItemEntry, lever: LeverEntry): ModEntry | null {
    if (lever.name === 'Essence of the Abyss') {
      return {
        modId: MARK_OF_ABYSS_MOD_ID, modType: MARK_OF_ABYSS_MOD_ID, familyId: MARK_OF_ABYSS_MOD_ID,
        families: [MARK_OF_ABYSS_MOD_ID], baseGroupSlug: base.poe2dbSlug, sourcePool: 'perfect_essence', affixSide: 'suffix',
        affixName: 'of the Abyss', internalRankAsc: 1, displayTier: 1, requiredLevel: 1, weight: 0,
        weightConfidence: 'deterministic', bossTag: null, currencyName: lever.name, isAlloy: false, removesMod: true,
        addsTags: [], spawnWeights: [], modTags: [], statText: 'Bears the Mark of the Abyssal Lord',
      };
    }
    let modId: string | undefined = lever.forcedMods[base.poe2dbSlug] || lever.forcedMods[base.itemClass] || undefined;
    if (modId === undefined) {
      for (const [k, v] of Object.entries(lever.forcedMods)) {
        const pref = POB_CLASS_TO_SLUG_PREFIX[k];
        if (pref && base.poe2dbSlug.startsWith(pref)) {
          modId = v;
          break;
        }
      }
    }
    if (modId === undefined) return null;
    for (const e of this.getModTiers(base.poe2dbSlug)) if (e.modId === modId) return e;
    const r = row<ModRow>('SELECT * FROM mod_tiers WHERE mod_id = ? LIMIT 1', modId);
    if (r !== undefined) {
      const side: AffixSide = r.affix_side === 'prefix' || r.affix_side === 'suffix' ? r.affix_side : 'prefix';
      return this.rowToMod(r, {
        baseGroupSlug: base.poe2dbSlug, affixSide: side, weight: 0, weightConfidence: 'deterministic', bossTag: null,
        currencyName: lever.name, isAlloy: lever.category === 'alloy',
        removesMod: lever.category === 'perfect_or_corrupted_essence' || lever.category === 'alloy', spawnWeights: [],
      });
    }
    return null;
  }

  resolveTarget(baseSlug: string, target: TargetInput, ilvl = 82): TargetSpec {
    if (isTargetSpec(target)) return target;

    let maxTier: number | null = 1;
    let explicitTierGiven = false;
    let poolFilter: string | null = null;
    let query: string;
    if (typeof target === 'object') {
      query = String(target.query || target.mod || target.mod_id || '').trim();
      explicitTierGiven = 'max_display_tier' in target || 'tier' in target;
      if ('max_display_tier' in target) maxTier = target.max_display_tier ?? null;
      else if ('tier' in target) maxTier = target.tier ?? null;
      poolFilter = target.source_pool ?? null;
    } else {
      query = target.trim();
      const tm = /^[Tt](?:ier\s*)?(\d+)\+?\s+(.+)$/.exec(query);
      if (tm) {
        explicitTierGiven = true;
        maxTier = Number(tm[1]);
        query = tm[2].trim();
      }
    }

    let requestedVal: number | null = null;
    if (!explicitTierGiven) {
      const vm = /(?<![a-zA-Z])[+-]?(\d+(?:\.\d+)?)/.exec(query);
      if (vm) requestedVal = Number(vm[1]);
    }

    const candidates = this.getModTiers(baseSlug).filter(m =>
      (m.affixSide === 'prefix' || m.affixSide === 'suffix') && (poolFilter === null || m.sourcePool === poolFilter));
    if (!candidates.length) {
      throw new CraftError(bi(`No prefix/suffix modifiers found for base_slug='${baseSlug}'`, `「${baseSlug}」沒有可製作的前綴／後綴詞綴`));
    }

    const qLow = query.toLowerCase();
    const rstripUnderscore = (s: string): string => s.replace(/_+$/, '');
    const exactId = candidates.filter(m => m.modId.toLowerCase() === qLow || rstripUnderscore(m.modId).toLowerCase() === rstripUnderscore(qLow));
    if (exactId.length) {
      const hit = exactId[0];
      const sameLadder = candidates.filter(m =>
        m.sourcePool === hit.sourcePool && m.modType === hit.modType && m.displayTier <= hit.displayTier && m.requiredLevel <= ilvl);
      const chosen = sameLadder.length ? sameLadder : [hit];
      return {
        label: `${hit.statText} (T${hit.displayTier}+)`, affixSide: hit.affixSide, modType: hit.modType, familyId: hit.familyId,
        matchingModIds: new Set(chosen.map(m => m.modId)), matchingEntries: chosen, maxDisplayTier: hit.displayTier,
        defaultedToT1: false,
      };
    }

    let byType = candidates.filter(m => m.modType.toLowerCase() === qLow || m.familyId.toLowerCase() === qLow);
    if (!byType.length) {
      const rawTokens = qLow.replace(/[^a-z0-9+%]+/g, ' ').split(/\s+/).map(t => t.replace(/^\++/, '')).filter(t => t);
      const wordTokens = rawTokens.filter(t => !/^\d+%?$/.test(t));
      const qTokens = rawTokens;
      const grouped = new Map<string, { spool: string; mtype: string; list: ModEntry[] }>();
      for (const m of candidates) {
        const k = `${m.sourcePool}\u0000${m.modType}`;
        let g = grouped.get(k);
        if (!g) grouped.set(k, (g = { spool: m.sourcePool, mtype: m.modType, list: [] }));
        g.list.push(m);
      }
      const scored: Array<[number, string, string]> = [];
      for (const { spool, mtype, list } of grouped.values()) {
        const sample = list.map(x => `${x.statText} ${x.affixName} ${x.modType} ${x.bossTag ?? ''}`).join(' ').toLowerCase();
        const tokOk = qTokens.length > 0 && qTokens.every(t => sample.includes(t));
        const wordOk = !tokOk && requestedVal !== null && wordTokens.length >= 2 && wordTokens.every(t => sample.includes(t))
          && list.some(x => {
            const b = extractPrimaryRollBounds(x.statText);
            return b !== null && b[0] <= requestedVal! && requestedVal! <= b[1];
          });
        if (sample.includes(qLow) || tokOk || wordOk) {
          const poolBonus = spool === 'normal' ? 100 : spool === 'desecrated' ? 60 : 40;
          const exactSub = list.some(x => x.statText.toLowerCase().includes(qLow)) ? 50 : 0;
          const shortest = Math.min(...list.map(x => x.statText.length));
          scored.push([poolBonus + exactSub - shortest, spool, mtype]);
        }
      }
      if (!scored.length) {
        throw new CraftError(bi(`Could not match modifier target '${query}' on '${baseSlug}'`, `在「${baseSlug}」上找不到符合「${query}」的詞綴`));
      }
      scored.sort((a, b) => -cmpTuple(a, b));
      const [, bestPool, bestType] = scored[0];
      byType = candidates.filter(m => m.sourcePool === bestPool && m.modType === bestType);
    } else {
      const normalOnly = byType.filter(m => m.sourcePool === 'normal');
      if (normalOnly.length) {
        const firstType = normalOnly[0].modType;
        byType = normalOnly.filter(m => m.modType === firstType);
      }
    }

    const ilvlOk = byType.filter(m => m.requiredLevel <= ilvl).sort((a, b) => a.displayTier - b.displayTier);
    if (!ilvlOk.length) {
      throw new CraftError(bi(
        `Target '${query}' on '${baseSlug}' requires higher item level than ilvl=${ilvl}`,
        `「${baseSlug}」上的「${query}」需要比物品等級 ${ilvl} 更高的等級`,
      ));
    }
    const bestAvailable = ilvlOk[0].displayTier;
    let effMaxTier = maxTier !== null ? Math.max(bestAvailable, maxTier) : ilvlOk[ilvlOk.length - 1].displayTier;
    let chosen = ilvlOk.filter(m => m.displayTier <= effMaxTier);
    if (requestedVal !== null && !explicitTierGiven) {
      const valHits = ilvlOk.filter(m => {
        const b = extractPrimaryRollBounds(m.statText);
        return b !== null && b[1] >= requestedVal!;
      });
      if (valHits.length) {
        chosen = valHits;
        effMaxTier = Math.max(...chosen.map(m => m.displayTier));
      }
    }
    chosen = [...chosen];
    const top = chosen[0];

    if (poolFilter === null) {
      const topPat = stripNumbersToPattern(firstLine(top.statText));
      const chosenBounds: number[] = [];
      for (const m of chosen) {
        const b = extractPrimaryRollBounds(m.statText);
        if (b !== null) chosenBounds.push(b[0]);
      }
      const minRollFloor = requestedVal !== null ? requestedVal : (chosenBounds.length ? Math.min(...chosenBounds) : null);
      const chosenIds = new Set(chosen.map(m => m.modId));
      for (const cand of candidates) {
        if (chosenIds.has(cand.modId) || cand.requiredLevel > ilvl) continue;
        if (cand.sourcePool === top.sourcePool && cand.modType === top.modType) continue;
        if (cand.affixSide !== top.affixSide || cand.familyId !== top.familyId) continue;
        if (!['essence', 'perfect_essence', 'alloy', 'desecrated'].includes(cand.sourcePool)) continue;
        const matchLine = splitLines(cand.statText).find(ln => stripNumbersToPattern(ln) === topPat);
        if (matchLine === undefined) continue;
        const cb = extractPrimaryRollBounds(matchLine);
        if (minRollFloor !== null && cb !== null && cb[1] >= minRollFloor) {
          chosen.push(cand);
          chosenIds.add(cand.modId);
        }
      }
    }

    return {
      label: `${top.statText} (<=T${effMaxTier})`, affixSide: top.affixSide, modType: top.modType, familyId: top.familyId,
      matchingModIds: new Set(chosen.map(m => m.modId)), matchingEntries: chosen, maxDisplayTier: effMaxTier,
      defaultedToT1: !explicitTierGiven && requestedVal === null && effMaxTier === 1,
    };
  }

  /** Map a parsed clipboard item onto exact mod_tiers entries. */
  parseStateFromItem(item: ParsedCraftItem): CraftingState {
    const base = this.resolveBase(item.baseType);
    const ilvl = item.itemLevel || Math.max(base.dropLevel, item.requiredLevel ?? 0, 82);
    const allTiers = this.getModTiers(base.poe2dbSlug);

    const patternMap = new Map<string, ModEntry[]>();
    for (const e of allTiers) {
      if ((e.affixSide === 'prefix' || e.affixSide === 'suffix') && e.sourcePool !== 'corrupted' && e.sourcePool !== 'corruption_upgrade') {
        const pat = stripNumbersToPattern(e.statText);
        let l = patternMap.get(pat);
        if (!l) patternMap.set(pat, (l = []));
        l.push(e);
      }
    }
    const quality = item.quality ?? 0;
    const catScalar = item.catalystType && quality > 0 ? 1 + quality / 100 : 1;

    const pickBest = (
      candidates: readonly ModEntry[], side: AffixSide | null | undefined, name: string | null | undefined,
      tier: number | null | undefined, reqLvl: number | null | undefined, domain: ModDomain,
      vals: number[], ranges: Array<[number, number]>,
    ): ModEntry | null => {
      let filtered = candidates.filter(m => (side !== 'prefix' && side !== 'suffix') || m.affixSide === side);
      if (!filtered.length) filtered = [...candidates];
      if (!filtered.length) return null;
      let bestEntry: ModEntry | null = null;
      let bestKey: number[] | null = null;
      const absVals = vals.map(v => Math.abs(v));
      for (const m of filtered) {
        let score = 0;
        if (domain === 'desecrated') score += m.sourcePool === 'desecrated' ? 120 : 40;
        else if (m.sourcePool === 'normal') score += 100;
        else if (m.sourcePool === 'perfect_essence' || m.sourcePool === 'alloy' || m.sourcePool === 'essence') score += 35;
        else if (m.sourcePool === 'desecrated') score += 10;
        score += m.requiredLevel <= ilvl ? 30 : -200;
        if (name && m.affixName && m.affixName.toLowerCase() === name.toLowerCase()) score += 500;
        if (reqLvl != null && m.requiredLevel === reqLvl) score += 450;
        if (tier != null) {
          if (m.displayTier === tier) score += m.sourcePool === 'normal' ? 400 : 220;
          else score -= 150 * Math.abs(m.displayTier - tier);
        }
        const eb = extractAllRollBounds(m.statText);
        if (ranges.length && eb.length && ranges.length === eb.length) {
          const exactRaw = ranges.every((r, i) => Math.abs(r[0] - eb[i][0]) <= 0.05 && Math.abs(r[1] - eb[i][1]) <= 0.05);
          const exactCat = catScalar > 1 && ranges.every((r, i) =>
            Math.abs(r[0] - Math.floor(eb[i][0] * catScalar)) <= 1 && Math.abs(r[1] - Math.floor(eb[i][1] * catScalar)) <= 1);
          if (exactRaw || exactCat) score += 1000;
        }
        let distPenalty = 0;
        if (absVals.length && eb.length) {
          const n = Math.min(absVals.length, eb.length);
          let allIn = true;
          for (let i = 0; i < n; i++) {
            const v = absVals[i];
            const [lo, hi] = eb[i];
            const dRaw = lo <= v && v <= hi ? 0 : Math.min(Math.abs(v - lo), Math.abs(v - hi));
            let d = dRaw;
            if (catScalar > 1) {
              const vu = v / catScalar;
              const dCat = lo <= vu && vu <= hi ? 0 : Math.min(Math.abs(vu - lo), Math.abs(vu - hi));
              d = Math.min(dRaw, dCat);
            }
            if (d > 0) {
              allIn = false;
              distPenalty += d;
            }
          }
          if (allIn) score += 320;
          else score -= Math.min(600, distPenalty * 8);
        }
        const key = [score, -distPenalty, -m.displayTier];
        if (bestKey === null || cmpTuple(key, bestKey) > 0) {
          bestKey = key;
          bestEntry = m;
        }
      }
      return bestEntry;
    };

    const domainOf = (pm: ParsedCraftMod): ModDomain =>
      pm.domain ?? (pm.fractured ? 'fractured' : pm.desecrated ? 'desecrated' : 'explicit');
    const valuesOf = (pm: ParsedCraftMod): number[] =>
      pm.values ?? [...pm.rawText.replace(/\([^)]*\)/g, '').matchAll(/[+-]?\d+(?:\.\d+)?/g)].map(m => Number(m[0]));
    const rangesOf = (pm: ParsedCraftMod): Array<[number, number]> =>
      (pm.rollRanges ?? []).map(r => [Math.abs(r.min), Math.abs(r.max)] as [number, number]);

    const craftMods: CraftingMod[] = [];
    const eff = item.mods.filter(pm => {
      const d = domainOf(pm);
      return d === 'explicit' || d === 'fractured' || d === 'desecrated';
    });
    const byId = new Map(allTiers.map(e => [e.modId, e]));
    let idx = 0;
    while (idx < eff.length) {
      const pm = eff[idx];
      const dom = domainOf(pm);
      const flags = { fractured: dom === 'fractured', isDesecrated: dom === 'desecrated' };
      if (pm.modId) {
        const known = byId.get(pm.modId);
        if (known) {
          craftMods.push(modFromEntry(known, flags));
          idx++;
          continue;
        }
      }
      if (idx + 1 < eff.length) {
        const nx = eff[idx + 1];
        if (dom === domainOf(nx) && !pm.affixName && !nx.affixName) {
          const comboMatches = patternMap.get(stripNumbersToPattern(`${pm.rawText}\n${nx.rawText}`));
          if (comboMatches) {
            const comboRanges = [...rangesOf(pm), ...rangesOf(nx)];
            const comboVals = [...valuesOf(pm), ...valuesOf(nx)];
            const chosen = pickBest(comboMatches, pm.affixSide, pm.affixName, pm.displayTier, pm.requiredLevel, dom, comboVals, comboRanges);
            if (chosen !== null) {
              const cb = extractAllRollBounds(chosen.statText);
              const fits = comboVals.length === cb.length && comboVals.every((v, i) => {
                const [lo, hi] = cb[i];
                const a = Math.abs(v);
                return (lo <= a && a <= hi) || (catScalar > 1 && lo <= a / catScalar && a / catScalar <= hi);
              });
              if (fits) {
                craftMods.push(modFromEntry(chosen, flags));
                idx += 2;
                continue;
              }
            }
          }
        }
      }
      const matches = patternMap.get(stripNumbersToPattern(pm.rawText)) ?? [];
      const chosen = pickBest(matches, pm.affixSide, pm.affixName, pm.displayTier, pm.requiredLevel, dom, valuesOf(pm), rangesOf(pm));
      if (chosen !== null) {
        craftMods.push(modFromEntry(chosen, flags));
      } else {
        const side: AffixSide = pm.affixSide === 'prefix' || pm.affixSide === 'suffix' ? pm.affixSide : 'prefix';
        const syn = `Unknown_${craftMods.length}`;
        craftMods.push(makeMod({
          modId: syn, affixSide: side, displayTier: pm.displayTier || 1, requiredLevel: pm.requiredLevel || 1,
          statText: pm.rawText, fractured: flags.fractured, isDesecrated: flags.isDesecrated,
        }));
      }
      idx++;
    }

    const catTag = item.catalystType ? (item.catalystType.trim().split(/\s+/)[0] ?? '').toLowerCase() || null : null;
    const rarity = String(item.rarity).trim().toLowerCase();
    return new CraftingState({
      base, ilvl, rarity: (rarity === 'uniquefoil' ? 'unique' : rarity) as Rarity, mods: craftMods, quality, catalystTag: catTag,
    });
  }
}

/** Lexicographic comparison of number/string tuples (Python tuple ordering). */
export function cmpTuple(a: ReadonlyArray<number | string>, b: ReadonlyArray<number | string>): number {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    const x = a[i];
    const y = b[i];
    if (x < y) return -1;
    if (x > y) return 1;
  }
  return a.length - b.length;
}
