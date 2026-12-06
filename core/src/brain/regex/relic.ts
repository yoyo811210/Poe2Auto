// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
// PoE2 0.5.5 Trial of the Sekhemas Relic catalog (SQLite), exact non-rotating 2D altar packer
// (branch-and-bound over candidates + bitmask DFS feasibility), goal planner and inspector.
import { brainDataDir, json, rows } from '../db.ts';
import { bi, cmpTuple, fmtG, fmtNum, parseClipboardItem, POE2_PATCH, pyRepr, pyRound } from './common.ts';
import type { Bilingual } from './common.ts';
import { compileMinimalStashRegex, POE2_STASH_REGEX_MAX_CHARS, renderRollEndpoints, sanitizeStatText } from './stash.ts';
import type { CompiledStashRegex, TargetGroup } from './stash.ts';

export const POE2_HONOUR_RESISTANCE_CAP = 75;
export const POE2_HONOUR_RESISTANCE_HARD_MAX = 90;
export const POE2_ZAROKH_DOUBLE_UNIQUE_QUANT_BREAKPOINT = 120;

export const ALL_RELIC_SLUGS: readonly string[] = ['Urn_Relic', 'Seal_Relic', 'Amphora_Relic', 'Tapestry_Relic', 'Vase_Relic', 'Coffer_Relic', 'Incense_Relic'];

export const ALTAR_PRESETS: Readonly<Record<string, readonly [number, number]>> = { full: [6, 4], floor2: [4, 4], starter: [4, 3] };

export type RelicGoal = 'honour_cap' | 'boss_carry' | 'quant_farm' | 'speed_run' | 'balanced';
export type RelicSizeClass = 'small' | 'medium' | 'large';
export type RelicToolMode = 'plan' | 'pack' | 'inspect';

function aliasMap<T extends string>(groups: Record<T, string[]>): Record<string, T> {
  const out: Record<string, T> = {};
  for (const [target, aliases] of Object.entries(groups) as Array<[T, string[]]>) for (const a of aliases) out[a] = target;
  return out;
}

/** Goal aliases (insertion order matters for substring matching). */
export const RELIC_GOAL_ALIASES: Readonly<Record<string, RelicGoal>> = aliasMap<RelicGoal>({
  honour_cap: ['honour_cap', 'honour', 'honour_res', 'honour_resistance', 'starter', 'ascendancy', '4th_ascendancy', 'safe', '荣誉抗性', '荣誉抗', '四升华', '升华', '开荒', '榮譽抗性', '榮譽抗', '四升華', '四昇華', '升華', '昇華', '開荒'],
  boss_carry: ['boss_carry', 'boss', 'carry', 'zarokh', 'dps', '打boss', '打王', '带升华', '扎洛卡', '帶升華', '帶昇華', '札洛克'],
  quant_farm: ['quant_farm', 'quant', 'quantity', 'relic_quant', 'farm', 'unique_farm', '刷圣物', '圣物数量', '双暗金', '刷聖物', '聖物數量', '雙暗金'],
  speed_run: ['speed_run', 'speed', 'speedrun', 'ms', 'movement_speed', '速刷', '移速', '跑速'],
  balanced: ['balanced', 'general', 'default', '均衡', '通用'],
});

export const RELIC_BASE_ALIASES: Readonly<Record<string, string>> = aliasMap({
  Urn_Relic: ['urn', 'urn relic', 'urn_relic', '1x2', '古瓮', '古瓮圣物', '古甕', '古甕圣物', '古甕聖物'],
  Seal_Relic: ['seal', 'seal relic', 'seal_relic', '2x1', '草纸', '草纸圣物', '草紙', '草紙聖物'],
  Amphora_Relic: ['amphora', 'amphora relic', 'amphora_relic', '1x3', '陶罐', '陶罐圣物', '陶罐聖物'],
  Tapestry_Relic: ['tapestry', 'tapestry relic', 'tapestry_relic', '3x1', '圣经', '圣经圣物', '聖經', '聖經聖物'],
  Vase_Relic: ['vase', 'vase relic', 'vase_relic', '1x4', '器皿', '器皿圣物', '器皿聖物'],
  Coffer_Relic: ['coffer', 'coffer relic', 'coffer_relic', '2x2', '宝箱', '宝箱圣物', '寶箱', '寶箱聖物'],
  Incense_Relic: ['incense', 'incense relic', 'incense_relic', '4x1', '香炉', '香炉圣物', '香爐', '香爐聖物'],
});

export interface RelicStats {
  honourResistance: number;
  maxHonourResBonus: number;
  maxHonourPct: number;
  merchantChoices: number;
  merchantReducedPricesPct: number;
  movementSpeedPct: number;
  relicQuantityPct: number;
  bossDamagePct: number;
  monsterDamagePct: number;
  honourRestoredPct: number;
  defencesPct: number;
  avoidAfflictionPct: number;
  extraRoomsRevealed: number;
}

export type RelicStatKey = keyof RelicStats;

const STAT_KEYS: readonly RelicStatKey[] = [
  'honourResistance', 'maxHonourResBonus', 'maxHonourPct', 'merchantChoices', 'merchantReducedPricesPct', 'movementSpeedPct',
  'relicQuantityPct', 'bossDamagePct', 'monsterDamagePct', 'honourRestoredPct', 'defencesPct', 'avoidAfflictionPct', 'extraRoomsRevealed',
];

/** poe2brain snake_case stat names, accepted on candidate input. */
const SNAKE_TO_STAT: Readonly<Record<string, RelicStatKey>> = {
  honour_resistance: 'honourResistance', max_honour_res_bonus: 'maxHonourResBonus', max_honour_pct: 'maxHonourPct',
  merchant_choices: 'merchantChoices', merchant_reduced_prices_pct: 'merchantReducedPricesPct', movement_speed_pct: 'movementSpeedPct',
  relic_quantity_pct: 'relicQuantityPct', boss_damage_pct: 'bossDamagePct', monster_damage_pct: 'monsterDamagePct',
  honour_restored_pct: 'honourRestoredPct', defences_pct: 'defencesPct', avoid_affliction_pct: 'avoidAfflictionPct', extra_rooms_revealed: 'extraRoomsRevealed',
};

function emptyStats(): RelicStats {
  return Object.fromEntries(STAT_KEYS.map(k => [k, 0])) as unknown as RelicStats;
}

/** Objective weights per goal (per stat unit). */
const GOAL_WEIGHTS: Readonly<Record<RelicGoal, Readonly<Record<RelicStatKey, number>>>> = {
  honour_cap: { honourResistance: 5.0, maxHonourResBonus: 16.0, maxHonourPct: 1.65, merchantChoices: 85.0, merchantReducedPricesPct: 1.8, honourRestoredPct: 0.9, defencesPct: 0.45, avoidAfflictionPct: 1.8, movementSpeedPct: 2.4, bossDamagePct: 0.9, monsterDamagePct: 0.7, relicQuantityPct: 0.65, extraRoomsRevealed: 4.0 },
  boss_carry: { honourResistance: 4.6, maxHonourResBonus: 6.0, bossDamagePct: 3.4, monsterDamagePct: 1.85, movementSpeedPct: 3.6, merchantChoices: 55.0, merchantReducedPricesPct: 1.2, maxHonourPct: 0.8, relicQuantityPct: 1.1, avoidAfflictionPct: 1.0, honourRestoredPct: 0.4, defencesPct: 0.35, extraRoomsRevealed: 2.5 },
  quant_farm: { honourResistance: 4.5, maxHonourResBonus: 4.0, relicQuantityPct: 4.4, movementSpeedPct: 3.5, merchantChoices: 65.0, merchantReducedPricesPct: 1.2, bossDamagePct: 1.1, monsterDamagePct: 0.8, maxHonourPct: 0.65, avoidAfflictionPct: 0.9, honourRestoredPct: 0.35, defencesPct: 0.25, extraRoomsRevealed: 3.0 },
  speed_run: { honourResistance: 4.5, maxHonourResBonus: 4.0, movementSpeedPct: 6.2, merchantChoices: 70.0, merchantReducedPricesPct: 1.5, relicQuantityPct: 2.2, bossDamagePct: 1.6, monsterDamagePct: 1.2, maxHonourPct: 0.7, avoidAfflictionPct: 1.2, honourRestoredPct: 0.3, defencesPct: 0.2, extraRoomsRevealed: 4.0 },
  balanced: { honourResistance: 4.8, maxHonourResBonus: 8.0, maxHonourPct: 1.35, merchantChoices: 75.0, merchantReducedPricesPct: 1.4, movementSpeedPct: 3.8, relicQuantityPct: 2.8, bossDamagePct: 2.1, monsterDamagePct: 1.2, avoidAfflictionPct: 1.3, honourRestoredPct: 0.5, defencesPct: 0.35, extraRoomsRevealed: 3.0 },
};

const STAT_PATTERNS: ReadonlyArray<readonly [RelicStatKey, RegExp]> = [
  ['maxHonourResBonus', /\+?(\d+(?:\.\d+)?)%?\s+to\s+maximum\s+honour\s+resistance/i],
  ['honourResistance', /\+?(\d+(?:\.\d+)?)%?\s+to\s+honour\s+resistance/i],
  ['maxHonourPct', /(\d+(?:\.\d+)?)%?\s+increased\s+maximum\s+honour/i],
  ['merchantChoices', /merchant\s+has\s+(\d+(?:\.\d+)?)\s+additional\s+choices?/i],
  ['merchantReducedPricesPct', /(\d+(?:\.\d+)?)%?\s+reduced\s+merchant\s+prices?/i],
  ['movementSpeedPct', /(\d+(?:\.\d+)?)%?\s+increased\s+movement\s+speed/i],
  ['relicQuantityPct', /(\d+(?:\.\d+)?)%?\s+increased\s+quantity\s+of\s+relics/i],
  ['bossDamagePct', /bosses\s+take\s+(\d+(?:\.\d+)?)%?\s+increased\s+damage/i],
  ['monsterDamagePct', /^monsters\s+take\s+(\d+(?:\.\d+)?)%?\s+increased\s+damage/i],
  ['honourRestoredPct', /(\d+(?:\.\d+)?)%?\s+increased\s+honour\s+restored/i],
  ['defencesPct', /(\d+(?:\.\d+)?)%?\s+increased\s+armour,\s*evasion\s+and\s+energy\s+shield/i],
  ['avoidAfflictionPct', /(\d+(?:\.\d+)?)%?\s+chance\s+to\s+avoid\s+gaining\s+an\s+affliction/i],
  ['extraRoomsRevealed', /(\d+(?:\.\d+)?)\s+additional\s+rooms?\s+are\s+revealed/i],
];

const TOOLTIP_BOILERPLATE: readonly string[] = [
  'Item Class: Relics', 'Rarity: Magic', 'Rarity: Rare', 'Rarity: Normal', 'Urn Relic', 'Seal Relic', 'Amphora Relic', 'Tapestry Relic',
  'Vase Relic', 'Coffer Relic', 'Incense Relic', 'Place this item on the Relic Altar at the start of the Trial of the Sekhemas',
];

const DDS_DIM_RE = /RelicBase(\d+)x(\d+)\.dds/i;
const ID_DIM_RE = /SanctumRelic(\d+)x(\d+)/i;
const GRID_DIM_RE = /^(\d+)\s*[xX×]\s*(\d+)$/;
const ROLL_RANGE_RE = /\(([+-]?\d+(?:\.\d+)?)\s*-\s*([+-]?\d+(?:\.\d+)?)\)/;
const SINGLE_NUM_RE = /(?<!\d)[+-]?(\d+(?:\.\d+)?)/;

export interface RelicModTier {
  modId: string;
  displayTier: number;
  requiredLevel: number;
  affixName: string;
  weight: number;
  rollProbabilityPct: number;
  statText: string;
  rollMin: number | null;
  rollMax: number | null;
}

export interface RelicModFamily {
  modType: string;
  affixSide: 'prefix' | 'suffix';
  tierCount: number;
  totalWeight: number;
  anyTierProbabilityPct: number;
  t1ProbabilityPct: number;
  t1AffixName: string;
  t1RequiredLevel: number;
  t1StatText: string;
  t1RollMin: number | null;
  t1RollMax: number | null;
  tiers: RelicModTier[];
}

export interface RelicBaseSummary {
  relicBase: string;
  baseGroupSlug: string;
  zhName: string | null;
  sizeClass: RelicSizeClass;
  width: number;
  height: number;
  cellArea: number;
  canRotate: boolean;
  dropLevel: number;
  ddsFile: string;
}

export interface RelicInspectReport extends RelicBaseSummary {
  patch: string;
  maxMagicPrefixes: number;
  maxMagicSuffixes: number;
  prefixFamilyCount: number;
  suffixFamilyCount: number;
  prefixTotalWeight: number;
  suffixTotalWeight: number;
  prefixes: RelicModFamily[];
  suffixes: RelicModFamily[];
  excludedCorruptedModCount: number;
  notes: Bilingual[];
}

export interface RelicCandidate {
  candidateId: string;
  name: string;
  relicBase: string;
  relicBaseZh: string | null;
  baseGroupSlug: string;
  width: number;
  height: number;
  mods: string[];
  stats: RelicStats;
  prefixModType: string | null;
  suffixModType: string | null;
  prefixProbabilityPct: number | null;
  suffixProbabilityPct: number | null;
  combined1p1sProbabilityPct: number | null;
}

/** Structured candidate input: a base / shape plus mods and/or stats (camelCase or snake_case keys). */
export interface RelicCandidateInput {
  candidateId?: string;
  id?: string;
  name?: string;
  relicBase?: string;
  baseGroupSlug?: string;
  base?: string;
  shape?: string;
  mods?: readonly string[];
  stats?: Partial<Record<string, number | null>>;
  prefixModType?: string | null;
  suffixModType?: string | null;
  prefixProbabilityPct?: number | null;
  suffixProbabilityPct?: number | null;
  combined1p1sProbabilityPct?: number | null;
  [stat: string]: unknown;
}

export interface PlacedRelic extends RelicCandidate {
  gridLabel: string;
  x: number;
  y: number;
  cells: Array<[number, number]>;
}

export interface UnplacedRelic {
  candidateId: string;
  name: string;
  relicBase: string;
  width: number;
  height: number;
  mods: string[];
  reason: Bilingual;
}

export interface RelicAltarTotals extends Omit<RelicStats, 'honourResistance'> {
  honourResistanceRaw: number;
  honourResistanceCapped: number;
  honourResistanceWasted: number;
  effectiveHonourResCap: number;
}

export interface RelicPackReport {
  patch: string;
  goal: RelicGoal;
  altarPreset: string;
  cols: number;
  rows: number;
  totalCells: number;
  blockedCells: Array<[number, number]>;
  cellsUsed: number;
  cellsFree: number;
  honourResCap: number;
  objectiveScore: number;
  exactOptimal: boolean;
  gridPreview: string[];
  totals: RelicAltarTotals;
  placed: PlacedRelic[];
  unplaced: UnplacedRelic[];
  notes: Bilingual[];
}

export interface RelicShapeRollingOdds {
  relicBase: string;
  baseGroupSlug: string;
  zhName: string | null;
  sizeClass: RelicSizeClass;
  width: number;
  height: number;
  copiesInLoadout: number;
  targetPrefixModTypes: string[];
  targetSuffixModTypes: string[];
  targetPrefixStatTexts: string[];
  targetSuffixStatTexts: string[];
  prefixAnyTierProbabilityPct: number;
  suffixAnyTierProbabilityPct: number;
  combined1p1sAnyTierPct: number;
  expectedRolls1p1s: number | null;
  prefixT1ProbabilityPct: number;
  suffixT1ProbabilityPct: number;
}

export interface RelicPlanReport {
  patch: string;
  goal: RelicGoal;
  altarPreset: string;
  cols: number;
  rows: number;
  honourResCap: number;
  packedAltar: RelicPackReport;
  shapeOdds: RelicShapeRollingOdds[];
  stashRegex: CompiledStashRegex;
  allBases: RelicBaseSummary[];
  sekhemaNotes: Bilingual[];
}

export interface RelicBaseRecord {
  baseName: string;
  slug: string;
  zhName: string | null;
  zhNames: string[];
  sizeClass: RelicSizeClass;
  width: number;
  height: number;
  dropLevel: number;
  ddsFile: string;
  prefixes: RelicModFamily[];
  suffixes: RelicModFamily[];
  prefixByType: Map<string, RelicModFamily>;
  suffixByType: Map<string, RelicModFamily>;
  prefixTotalWeight: number;
  suffixTotalWeight: number;
  excludedCorruptedCount: number;
}

// ------------------------------------------------------------------------------------------
// Catalog
// ------------------------------------------------------------------------------------------

function extractRollBounds(statText: string): [number | null, number | null] {
  const m = ROLL_RANGE_RE.exec(statText);
  if (m) {
    const lo = Number(m[1]);
    const hi = Number(m[2]);
    return [Math.min(lo, hi), Math.max(lo, hi)];
  }
  const s = SINGLE_NUM_RE.exec(statText);
  if (s) {
    const v = Number(s[1]);
    return [v, v];
  }
  return [null, null];
}

function parseRelicDimensions(propsJson: string, metaId: string): [number, number, string] {
  const props = json<Record<string, unknown>>(propsJson, {});
  const dds = props && typeof props === 'object' ? String(props.dds_file ?? '') : '';
  const m = DDS_DIM_RE.exec(dds);
  if (m) return [Number(m[1]), Number(m[2]), dds];
  const mi = ID_DIM_RE.exec(metaId);
  if (mi) return [Number(mi[1]), Number(mi[2]), dds];
  throw new Error(`Could not determine Relic (w, h) dimensions from ${pyRepr(dds)} / ${pyRepr(metaId)}`);
}

function classifySize(tagsJson: string, area: number): RelicSizeClass {
  const low = tagsJson.toLowerCase();
  if (low.includes('small_sanctum_relic')) return 'small';
  if (low.includes('medium_sanctum_relic')) return 'medium';
  if (low.includes('large_sanctum_relic')) return 'large';
  if (area <= 2) return 'small';
  return area === 3 ? 'medium' : 'large';
}

const catalogCache = new Map<string, Record<string, RelicBaseRecord>>();

/** All 7 live Sekhema Relic bases with their normal-pool SQLite mod families (cached). */
export function getRelicCatalog(): Record<string, RelicBaseRecord> {
  const key = brainDataDir();
  const hit = catalogCache.get(key);
  if (hit) return hit;
  const baseRows = rows<{ id: string; name: string; poe2db_slug: string | null; drop_level: number; tags_json: string | null; properties_json: string | null }>(`
    SELECT id, name, item_class, poe2db_slug, drop_level, tags_json, properties_json
    FROM base_items WHERE item_class = 'Relic' AND is_live_poe2 = 1 ORDER BY poe2db_slug`);
  const zhRows = rows<{ en_name: string; zh_name: string }>(`
    SELECT en_name, locale, zh_name FROM entity_names
    WHERE category = 'base_item' AND en_name LIKE '%Relic%'
    ORDER BY CASE locale WHEN 'zh-TW' THEN 0 WHEN 'zh-CN' THEN 1 ELSE 2 END`);
  const zh = new Map<string, string[]>();
  for (const r of zhRows) {
    const l = zh.get(r.en_name) ?? [];
    if (!l.includes(r.zh_name)) l.push(r.zh_name);
    zh.set(r.en_name, l);
  }
  const modRows = rows<{ base_group_slug: string; source_pool: string; affix_side: string; mod_id: string; mod_type: string; affix_name: string | null; display_tier: number; required_level: number; weight: number; stat_text: string }>(`
    SELECT base_group_slug, source_pool, affix_side, mod_id, mod_type, affix_name, display_tier, required_level, weight, stat_text
    FROM mod_tiers WHERE base_group_slug LIKE '%_Relic' AND stat_text != ''
    ORDER BY base_group_slug, affix_side, mod_type, display_tier`);
  type RawTier = { modId: string; displayTier: number; requiredLevel: number; affixName: string; weight: number; statText: string };
  const raw = new Map<string, { prefix: Map<string, RawTier[]>; suffix: Map<string, RawTier[]> }>();
  const excluded = new Map<string, number>();
  for (const r of modRows) {
    const slug = r.base_group_slug;
    const side = r.affix_side;
    if ((side !== 'prefix' && side !== 'suffix') || r.source_pool !== 'normal') {
      excluded.set(slug, (excluded.get(slug) ?? 0) + 1);
      continue;
    }
    const clean = sanitizeStatText(String(r.stat_text));
    if (!clean) continue;
    let g = raw.get(slug);
    if (!g) { g = { prefix: new Map(), suffix: new Map() }; raw.set(slug, g); }
    const list = g[side].get(r.mod_type) ?? [];
    list.push({ modId: r.mod_id, displayTier: Number(r.display_tier), requiredLevel: Number(r.required_level), affixName: String(r.affix_name || r.mod_id).trim(), weight: Number(r.weight), statText: clean });
    g[side].set(r.mod_type, list);
  }
  const buildSide = (grouped: Map<string, RawTier[]>, side: 'prefix' | 'suffix'): [RelicModFamily[], Map<string, RelicModFamily>, number] => {
    let total = 0;
    for (const tiers of grouped.values()) for (const t of tiers) total += t.weight;
    const fams: RelicModFamily[] = [];
    const byType = new Map<string, RelicModFamily>();
    for (const mtype of [...grouped.keys()].sort()) {
      const tiers = [...grouped.get(mtype)!].sort((a, b) => cmpTuple([a.displayTier, -a.requiredLevel], [b.displayTier, -b.requiredLevel]));
      const famW = tiers.reduce((a, t) => a + t.weight, 0);
      const models: RelicModTier[] = tiers.map(t => {
        const [mn, mx] = extractRollBounds(t.statText);
        return { modId: t.modId, displayTier: t.displayTier, requiredLevel: t.requiredLevel, affixName: t.affixName, weight: t.weight, rollProbabilityPct: total > 0 ? pyRound(100 * t.weight / total, 4) : 0, statText: t.statText, rollMin: mn, rollMax: mx };
      });
      const t1 = models[0]!;
      const fam: RelicModFamily = {
        modType: mtype, affixSide: side, tierCount: models.length, totalWeight: famW,
        anyTierProbabilityPct: total > 0 ? pyRound(100 * famW / total, 4) : 0,
        t1ProbabilityPct: t1.rollProbabilityPct, t1AffixName: t1.affixName, t1RequiredLevel: t1.requiredLevel, t1StatText: t1.statText,
        t1RollMin: t1.rollMin, t1RollMax: t1.rollMax, tiers: models,
      };
      fams.push(fam);
      byType.set(mtype, fam);
    }
    return [fams, byType, total];
  };
  const catalog: Record<string, RelicBaseRecord> = {};
  for (const br of baseRows) {
    const slug = String(br.poe2db_slug ?? '');
    if (!slug) continue;
    const [w, h, dds] = parseRelicDimensions(String(br.properties_json ?? ''), String(br.id));
    const g = raw.get(slug) ?? { prefix: new Map<string, RawTier[]>(), suffix: new Map<string, RawTier[]>() };
    const [pf, pm, pt] = buildSide(g.prefix, 'prefix');
    const [sf, sm, st] = buildSide(g.suffix, 'suffix');
    const names = zh.get(br.name) ?? [];
    catalog[slug] = {
      baseName: br.name, slug, zhName: names[0] ?? null, zhNames: names, sizeClass: classifySize(String(br.tags_json ?? ''), w * h),
      width: w, height: h, dropLevel: Number(br.drop_level), ddsFile: dds, prefixes: pf, suffixes: sf, prefixByType: pm, suffixByType: sm,
      prefixTotalWeight: pt, suffixTotalWeight: st, excludedCorruptedCount: excluded.get(slug) ?? 0,
    };
  }
  catalogCache.set(key, catalog);
  return catalog;
}

function summary(rec: RelicBaseRecord): RelicBaseSummary {
  return { relicBase: rec.baseName, baseGroupSlug: rec.slug, zhName: rec.zhName, sizeClass: rec.sizeClass, width: rec.width, height: rec.height, cellArea: rec.width * rec.height, canRotate: false, dropLevel: rec.dropLevel, ddsFile: rec.ddsFile };
}

/** Grid metadata for all 7 Sekhema Relics, in ALL_RELIC_SLUGS order. */
export function listRelicBases(): RelicBaseSummary[] {
  const cat = getRelicCatalog();
  return ALL_RELIC_SLUGS.filter(s => cat[s]).map(s => summary(cat[s]!));
}

export function resolveRelicGoal(goal?: string | null): RelicGoal {
  const raw = (goal || 'honour_cap').trim();
  if (!raw) return 'honour_cap';
  const norm = raw.toLowerCase().replace(/[\s-]+/g, '_');
  if (Object.hasOwn(RELIC_GOAL_ALIASES, norm)) return RELIC_GOAL_ALIASES[norm]!;
  if (Object.hasOwn(RELIC_GOAL_ALIASES, raw)) return RELIC_GOAL_ALIASES[raw]!;
  for (const [alias, target] of Object.entries(RELIC_GOAL_ALIASES)) if (raw.toLowerCase().includes(alias) || raw.includes(alias)) return target;
  throw new Error(`Unknown Sekhema relic goal ${pyRepr(String(goal))}. Valid goals: ${[...new Set(Object.values(RELIC_GOAL_ALIASES))].sort().join(', ')}.`);
}

const CJK_RE = /[一-鿿]/;

/** Resolve an EN/ZH Relic name, Magic nameplate, dimension (`3x1`) or slug to `*_Relic`. */
export function resolveRelicSlug(query: string, catalog: Record<string, RelicBaseRecord> = getRelicCatalog()): string {
  const raw = query.trim();
  if (!raw) throw new Error('Relic name or shape cannot be empty.');
  if (catalog[raw]) return raw;
  const low = raw.toLowerCase().replace(/\s+/g, ' ');
  if (Object.hasOwn(RELIC_BASE_ALIASES, low) && catalog[RELIC_BASE_ALIASES[low]!]) return RELIC_BASE_ALIASES[low]!;
  if (Object.hasOwn(RELIC_BASE_ALIASES, raw) && catalog[RELIC_BASE_ALIASES[raw]!]) return RELIC_BASE_ALIASES[raw]!;
  for (const rec of Object.values(catalog)) {
    if (low.includes(rec.baseName.toLowerCase()) || low.includes(rec.slug.toLowerCase())) return rec.slug;
    if (rec.zhNames.some(z => raw.includes(z))) return rec.slug;
  }
  for (const [alias, slug] of Object.entries(RELIC_BASE_ALIASES).sort((a, b) => b[0].length - a[0].length)) {
    if (!catalog[slug]) continue;
    if (alias.length >= 3 && low.includes(alias)) return slug;
    if (CJK_RE.test(alias) && raw.includes(alias)) return slug;
  }
  throw new Error(`Unknown Sekhema Relic base ${pyRepr(query)}. Valid bases: ${Object.values(catalog).map(r => r.baseName).join(', ')}.`);
}

/** Altar preset (`full` 6x4, `floor2` 4x4, `starter` 4x3), `<cols>x<rows>`, or explicit cols/rows. */
export function resolveAltarDimensions(altar = 'full', cols?: number | null, rowsN?: number | null, blockedCells?: ReadonlyArray<readonly [number, number]> | null): [string, number, number, Array<[number, number]>] {
  let label = (altar || 'full').trim().toLowerCase();
  let c: number;
  let r: number;
  if (cols != null && rowsN != null) {
    c = Math.trunc(cols);
    r = Math.trunc(rowsN);
    label = `custom_${c}x${r}`;
  } else if (Object.hasOwn(ALTAR_PRESETS, label)) {
    [c, r] = ALTAR_PRESETS[label]!;
    if (cols != null) { c = Math.trunc(cols); label = `custom_${c}x${r}`; }
    if (rowsN != null) { r = Math.trunc(rowsN); label = `custom_${c}x${r}`; }
  } else {
    const m = GRID_DIM_RE.exec(label);
    if (!m) {
      throw new Error(`Unknown altar preset ${pyRepr(altar)}. Valid presets: ${Object.entries(ALTAR_PRESETS).map(([k, v]) => `${k} (${v[0]}x${v[1]})`).join(', ')}, or '<cols>x<rows>'.`);
    }
    c = Number(m[1]);
    r = Number(m[2]);
    label = Object.entries(ALTAR_PRESETS).find(([, d]) => d[0] === c && d[1] === r)?.[0] ?? `custom_${c}x${r}`;
  }
  if (c < 1 || r < 1 || c * r > 64) throw new Error(`Invalid altar dimensions (${c}x${r}); expected 1..64 total cells.`);
  const blocked: Array<[number, number]> = [];
  const seen = new Set<string>();
  for (const cell of blockedCells ?? []) {
    const bx = Math.trunc(cell[0]);
    const by = Math.trunc(cell[1]);
    if (!(bx >= 0 && bx < c && by >= 0 && by < r)) throw new Error(`Blocked cell (${bx}, ${by}) is out of bounds for ${c}x${r} Relic Altar.`);
    if (!seen.has(`${bx},${by}`)) {
      seen.add(`${bx},${by}`);
      blocked.push([bx, by]);
    }
  }
  blocked.sort((a, b) => cmpTuple([a[1], a[0]], [b[1], b[0]]));
  return [label, c, r, blocked];
}

/** Sum relic stats from mod lines (first matching pattern per line). */
export function extractStatsFromModLines(lines: readonly string[]): RelicStats {
  const acc = emptyStats();
  for (const rawLn of lines) {
    const ln = rawLn.trim();
    if (!ln) continue;
    for (const [key, pat] of STAT_PATTERNS) {
      const m = pat.exec(ln);
      if (m) {
        acc[key] += Number(m[1]);
        break;
      }
    }
  }
  return acc;
}

/** Split a multi-item Ctrl+C dump into single items on Item Class / Rarity boundaries. */
export function splitMultiItemClipboard(rawText: string): string[] {
  const chunks: string[][] = [];
  let current: string[] = [];
  let hasRarity = false;
  let hasBody = false;
  const isClass = (l: string): boolean => l.toLowerCase().startsWith('item class:') || l.startsWith('物品类别:') || l.startsWith('物品種類:');
  const isRarity = (l: string): boolean => l.toLowerCase().startsWith('rarity:') || l.startsWith('稀 有 度:') || l.startsWith('稀有度:');
  for (const rawLine of rawText.split(/\r?\n/)) {
    const s = rawLine.trim();
    if (!s) {
      if (current.length) current.push('');
      continue;
    }
    if (isClass(s)) {
      if (current.some(l => l.trim())) chunks.push(current);
      current = [s];
      hasRarity = false;
      hasBody = false;
      continue;
    }
    if (isRarity(s)) {
      if (current.length && (hasRarity || hasBody)) {
        chunks.push(current);
        current = [s];
        hasRarity = true;
        hasBody = false;
      } else {
        current.push(s);
        hasRarity = true;
      }
      continue;
    }
    current.push(s);
    if (s === '--------') hasBody = true;
  }
  if (current.some(l => l.trim())) chunks.push(current);
  return chunks.filter(c => c.some(l => l.trim())).map(c => c.join('\n').trim());
}

/** Parse pasted Ctrl+C relic text (English client) and/or structured candidates. */
export function parseRelicCandidates(opts: { itemText?: string | null; candidates?: readonly RelicCandidateInput[] | null }, catalog: Record<string, RelicBaseRecord> = getRelicCatalog()): RelicCandidate[] {
  const out: RelicCandidate[] = [];
  let seq = 0;
  if (opts.itemText && opts.itemText.trim()) {
    for (const chunk of splitMultiItemClipboard(opts.itemText)) {
      const parsed = parseClipboardItem(chunk);
      const header = chunk.split('--------')[0]!.split('\n').map(l => l.trim()).filter(l => l
        && !l.toLowerCase().startsWith('item class:') && !l.toLowerCase().startsWith('rarity:')
        && !['物品类别:', '物品種類:', '稀 有 度:', '稀有度:'].some(p => l.startsWith(p)));
      let slug: string | null = null;
      for (const probe of [parsed.baseType, parsed.name ?? '', ...header]) {
        if (!probe) continue;
        try { slug = resolveRelicSlug(probe, catalog); break; } catch { /* next */ }
      }
      if (slug === null) throw new Error(`Could not infer Sekhema Relic shape from clipboard: ${pyRepr(parsed.baseType)}`);
      const rec = catalog[slug]!;
      const mods = parsed.mods.map(m => m.rawText).filter(t => t.trim());
      seq++;
      out.push({
        candidateId: `relic_${seq}`, name: parsed.name || rec.baseName, relicBase: rec.baseName, relicBaseZh: rec.zhName, baseGroupSlug: rec.slug,
        width: rec.width, height: rec.height, mods, stats: extractStatsFromModLines(mods),
        prefixModType: null, suffixModType: null, prefixProbabilityPct: null, suffixProbabilityPct: null, combined1p1sProbabilityPct: null,
      });
    }
  }
  for (const rawC of opts.candidates ?? []) {
    seq++;
    const baseQuery = String(rawC.relicBase || rawC.baseGroupSlug || rawC.base || rawC.shape || rawC.name || '');
    const slug = resolveRelicSlug(baseQuery, catalog);
    const rec = catalog[slug]!;
    const mods = (rawC.mods ?? []).map(m => String(m).trim()).filter(Boolean);
    const stats = extractStatsFromModLines(mods);
    const apply = (k: string, v: unknown): void => {
      const key: RelicStatKey | undefined = (STAT_KEYS as readonly string[]).includes(k) ? (k as RelicStatKey) : SNAKE_TO_STAT[k];
      if (key && v !== null && v !== undefined) stats[key] = Number(v);
    };
    for (const [k, v] of Object.entries(rawC.stats ?? {})) apply(k, v);
    for (const [k, v] of Object.entries(rawC)) if (k !== 'stats') apply(k, v);
    const optNum = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
    out.push({
      candidateId: String(rawC.candidateId || rawC.id || `relic_${seq}`),
      name: String(rawC.name || rec.baseName),
      relicBase: rec.baseName,
      relicBaseZh: rec.zhName,
      baseGroupSlug: rec.slug,
      width: rec.width,
      height: rec.height,
      mods,
      stats,
      prefixModType: rawC.prefixModType ? String(rawC.prefixModType) : null,
      suffixModType: rawC.suffixModType ? String(rawC.suffixModType) : null,
      prefixProbabilityPct: optNum(rawC.prefixProbabilityPct),
      suffixProbabilityPct: optNum(rawC.suffixProbabilityPct),
      combined1p1sProbabilityPct: optNum(rawC.combined1p1sProbabilityPct),
    });
  }
  return out;
}

// ------------------------------------------------------------------------------------------
// 2D packing
// ------------------------------------------------------------------------------------------

type Shape = readonly [number, number];
interface Placement { x: number; y: number; mask: bigint }
const shapeKey = (s: Shape): string => `${s[0]}x${s[1]}`;

function precomputeShapeMasks(cols: number, rowsN: number, blocked: bigint, shapes: readonly Shape[]): Map<string, Placement[]> {
  const out = new Map<string, Placement[]>();
  for (const [w, h] of shapes) {
    const k = shapeKey([w, h]);
    if (out.has(k)) continue;
    if (w > cols || h > rowsN) { out.set(k, []); continue; }
    const list: Placement[] = [];
    for (let y = 0; y <= rowsN - h; y++) {
      for (let x = 0; x <= cols - w; x++) {
        let mask = 0n;
        for (let dy = 0; dy < h; dy++) for (let dx = 0; dx < w; dx++) mask |= 1n << BigInt((y + dy) * cols + x + dx);
        if ((mask & blocked) === 0n) list.push({ x, y, mask });
      }
    }
    out.set(k, list);
  }
  return out;
}

/** Exact non-rotating placement (bitmask DFS with identical-shape symmetry breaking). */
function findExact2dLayout(shapeCounts: ReadonlyArray<readonly [Shape, number]>, placements: Map<string, Placement[]>, blocked: bigint, freeCells: number): Map<string, Array<[number, number]>> | null {
  const totalArea = shapeCounts.reduce((a, [[w, h], c]) => a + w * h * c, 0);
  if (totalArea > freeCells) return null;
  if (totalArea === 0) return new Map();
  const ordered: Array<[Shape, number]> = [];
  for (const [shape, cnt] of shapeCounts) {
    if (cnt <= 0) continue;
    if ((placements.get(shapeKey(shape)) ?? []).length < cnt) return null;
    ordered.push([shape, cnt]);
  }
  ordered.sort((a, b) => cmpTuple(
    [-a[0][0] * a[0][1], placements.get(shapeKey(a[0]))!.length, a[0][0], a[0][1]],
    [-b[0][0] * b[0][1], placements.get(shapeKey(b[0]))!.length, b[0][0], b[0][1]],
  ));
  const flat: Shape[] = [];
  const sameAsPrev: boolean[] = [];
  for (const [shape, cnt] of ordered) for (let k = 0; k < cnt; k++) { flat.push(shape); sameAsPrev.push(k > 0); }
  const n = flat.length;
  const chosen: Array<[number, number]> = new Array(n).fill(null).map(() => [0, 0]);
  const dead = new Set<string>();
  const dfs = (idx: number, occ: bigint, minP: number): boolean => {
    if (idx === n) return true;
    const pl = placements.get(shapeKey(flat[idx]!))!;
    const startP = sameAsPrev[idx] ? minP : 0;
    const sk = `${idx}|${occ}|${startP}`;
    if (dead.has(sk)) return false;
    let remSame = 1;
    while (idx + remSame < n && sameAsPrev[idx + remSame]) remSame++;
    const maxStart = pl.length - remSame;
    for (let p = startP; p <= maxStart; p++) {
      const { x, y, mask } = pl[p]!;
      if ((occ & mask) === 0n) {
        chosen[idx] = [x, y];
        if (dfs(idx + 1, occ | mask, p + 1)) return true;
      }
    }
    dead.add(sk);
    return false;
  };
  if (!dfs(0, blocked, 0)) return null;
  const result = new Map<string, Array<[number, number]>>();
  flat.forEach((shape, i) => {
    const k = shapeKey(shape);
    const l = result.get(k) ?? [];
    l.push(chosen[i]!);
    result.set(k, l);
  });
  return result;
}

/** Admissible fractional-knapsack upper bound over `(value, area)` pairs sorted by density. */
function fractionalUpperBound(items: ReadonlyArray<readonly [number, number]>, remCells: number): number {
  if (remCells <= 0) return 0;
  let total = 0;
  let cap = remCells;
  for (const [val, area] of items) {
    if (val <= 0 || cap <= 0) break;
    if (area <= cap) {
      total += val;
      cap -= area;
    } else {
      total += val * (cap / area);
      break;
    }
  }
  return total;
}

function buildGridPreview(cols: number, rowsN: number, blocked: ReadonlyArray<readonly [number, number]>, placed: readonly PlacedRelic[]): string[] {
  const grid = Array.from({ length: rowsN }, () => Array.from({ length: cols }, () => '.'));
  for (const [bx, by] of blocked) grid[by]![bx] = '#';
  for (const p of placed) for (const [cx, cy] of p.cells) grid[cy]![cx] = p.gridLabel;
  const pad = Math.max(1, ...grid.flat().map(c => c.length));
  return grid.map(row => row.map(c => c.padStart(pad)).join(' '));
}

function gridLabel(i: number): string {
  return i < 26 ? String.fromCharCode(65 + i) : `R${i + 1}`;
}

export interface PackRelicsOptions {
  itemText?: string | null;
  candidates?: readonly RelicCandidateInput[] | null;
  goal?: string;
  altar?: string;
  cols?: number | null;
  rows?: number | null;
  blockedCells?: ReadonlyArray<readonly [number, number]> | null;
  honourResCap?: number;
}

/** Exact non-rotating 2D Relic Altar packer enforcing the 75% (max 90%) Honour Resistance cap. */
export function packRelics(opts: PackRelicsOptions = {}): RelicPackReport {
  const goal = resolveRelicGoal(opts.goal ?? 'balanced');
  const [label, gc, gr, blockedCells] = resolveAltarDimensions(opts.altar ?? 'full', opts.cols, opts.rows, opts.blockedCells);
  const catalog = getRelicCatalog();
  const cands = parseRelicCandidates({ itemText: opts.itemText, candidates: opts.candidates }, catalog);
  const weights = GOAL_WEIGHTS[goal];
  const hrWeight = weights.honourResistance;
  const baseCap = Math.max(0, Number(opts.honourResCap ?? POE2_HONOUR_RESISTANCE_CAP));
  let blocked = 0n;
  for (const [bx, by] of blockedCells) blocked |= 1n << BigInt(by * gc + bx);
  const totalCells = gc * gr;
  const freeCells = totalCells - blockedCells.length;
  const placements = precomputeShapeMasks(gc, gr, blocked, cands.map(c => [c.width, c.height] as const));

  const fittable: number[] = [];
  const unfit = new Map<number, Bilingual>();
  cands.forEach((c, i) => {
    if (!(placements.get(shapeKey([c.width, c.height])) ?? []).length) {
      unfit.set(i, bi(
        `${c.relicBaseZh ?? c.relicBase}（${c.width}x${c.height}，不可旋轉）放不進 ${gc}x${gr} 的祭壇（${label}）。`,
        `${c.relicBase} (${c.width}x${c.height}, non-rotatable) does not fit inside ${gc}x${gr} altar (${label}).`,
      ));
    } else fittable.push(i);
  });

  interface Spec { orig: number; shape: Shape; area: number; nonHr: number; hr: number; maxHr: number; density: number }
  const specs: Spec[] = fittable.map(i => {
    const st = cands[i]!.stats;
    let nonHr = 0;
    for (const k of STAT_KEYS) if (k !== 'honourResistance') nonHr += st[k] * (weights[k] ?? 0);
    const area = cands[i]!.width * cands[i]!.height;
    return { orig: i, shape: [cands[i]!.width, cands[i]!.height] as const, area, nonHr, hr: st.honourResistance, maxHr: st.maxHonourResBonus, density: (nonHr + st.honourResistance * hrWeight) / Math.max(1, area) };
  });

  // Exact dominance pruning per shape.
  const byShape = new Map<string, Spec[]>();
  for (const s of specs) {
    const l = byShape.get(shapeKey(s.shape)) ?? [];
    l.push(s);
    byShape.set(shapeKey(s.shape), l);
  }
  const pruned: Spec[] = [];
  for (const [k, grp] of byShape) {
    const sh = grp[0]!.shape;
    const maxCopies = Math.min(placements.get(k)!.length, Math.floor(freeCells / (sh[0] * sh[1])));
    if (grp.length <= maxCopies) { pruned.push(...grp); continue; }
    grp.forEach((a, i) => {
      let dom = 0;
      for (let j = 0; j < grp.length; j++) {
        if (i === j) continue;
        const b = grp[j]!;
        const ge = b.nonHr >= a.nonHr - 1e-9 && b.hr >= a.hr - 1e-9 && b.maxHr >= a.maxHr - 1e-9;
        const strict = b.nonHr > a.nonHr + 1e-9 || b.hr > a.hr + 1e-9 || b.maxHr > a.maxHr + 1e-9 || j < i;
        if (ge && strict) {
          dom++;
          if (dom >= maxCopies) break;
        }
      }
      if (dom < maxCopies) pruned.push(a);
    });
  }
  const sortKey = (s: Spec): Array<number> => [-s.density, s.shape[0], s.shape[1], -pyRound(s.nonHr, 6), -pyRound(s.hr, 6), -pyRound(s.maxHr, 6), s.orig];
  pruned.sort((a, b) => cmpTuple(sortKey(a), sortKey(b)));
  const n = pruned.length;
  const sig = (s: Spec): string => `${shapeKey(s.shape)}|${pyRound(s.nonHr, 6)}|${pyRound(s.hr, 6)}|${pyRound(s.maxHr, 6)}`;
  const sameAsPrevSpec = pruned.map((s, i) => i > 0 && sig(s) === sig(pruned[i - 1]!));

  const byDensity = (a: readonly [number, number], b: readonly [number, number]): number => (-a[0] / a[1]) - (-b[0] / b[1]);
  const sufNonHr: Array<Array<[number, number]>> = Array.from({ length: n + 1 }, () => []);
  const sufHr: Array<Array<[number, number]>> = Array.from({ length: n + 1 }, () => []);
  const sufComb: Array<Array<[number, number]>> = Array.from({ length: n + 1 }, () => []);
  const sufMaxHr: number[] = new Array(n + 1).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    const rem = pruned.slice(i);
    sufNonHr[i] = rem.filter(s => s.nonHr > 0).map(s => [s.nonHr, s.area] as [number, number]).sort(byDensity);
    sufHr[i] = rem.filter(s => s.hr > 0).map(s => [s.hr, s.area] as [number, number]).sort(byDensity);
    sufComb[i] = rem.filter(s => s.nonHr + s.hr * hrWeight > 0).map(s => [s.nonHr + s.hr * hrWeight, s.area] as [number, number]).sort(byDensity);
    sufMaxHr[i] = sufMaxHr[i + 1]! + pruned[i]!.maxHr;
  }

  const layoutCache = new Map<string, Map<string, Array<[number, number]>> | null>();
  const shapeCounts = new Map<string, [Shape, number]>();
  const checkPackable = (): Map<string, Array<[number, number]>> | null => {
    const list = [...shapeCounts.values()].filter(([, c]) => c > 0).sort((a, b) => cmpTuple([a[0][0], a[0][1], a[1]], [b[0][0], b[0][1], b[1]]));
    const key = list.map(([s, c]) => `${shapeKey(s)}:${c}`).join(',');
    if (!layoutCache.has(key)) layoutCache.set(key, findExact2dLayout(list, placements, blocked, freeCells));
    return layoutCache.get(key)!;
  };
  const effCap = (bonus: number): number => (bonus <= 0 ? baseCap : Math.min(POE2_HONOUR_RESISTANCE_HARD_MAX, baseCap + bonus));
  const cellEps = 1e-4;
  const evalObj = (nonHr: number, rawHr: number, bonus: number, used: number): number => nonHr + Math.min(rawHr, effCap(bonus)) * hrWeight - used * cellEps;

  let bestObj = -1e18;
  let bestChosen: number[] = [];
  let bestLayout = new Map<string, Array<[number, number]>>();
  const stack: number[] = [];
  let nodes = 0;
  const maxNodes = 120_000;
  let exactOptimal = true;

  const bb = (idx: number, used: number, curNonHr: number, curHr: number, curBonus: number, prevSkipped: boolean): void => {
    nodes++;
    if (nodes > maxNodes) { exactOptimal = false; return; }
    const curObj = evalObj(curNonHr, curHr, curBonus, used);
    if (curObj > bestObj + 1e-9) {
      const layout = checkPackable();
      if (layout !== null) {
        bestObj = curObj;
        bestChosen = [...stack];
        bestLayout = layout;
      }
    }
    if (idx === n) return;
    const remCells = freeCells - used;
    if (remCells <= 0) return;
    const maxPossibleCap = effCap(curBonus + sufMaxHr[idx]!);
    const curCapped = Math.min(curHr, effCap(curBonus));
    const headroom = Math.max(0, maxPossibleCap - curCapped);
    const ubNonHr = fractionalUpperBound(sufNonHr[idx]!, remCells);
    const ubHr = headroom > 0 ? hrWeight * Math.min(headroom, fractionalUpperBound(sufHr[idx]!, remCells)) : 0;
    const ubComb = fractionalUpperBound(sufComb[idx]!, remCells);
    if (curObj + Math.min(ubNonHr + ubHr, ubComb) <= bestObj + 1e-9) return;
    const sp = pruned[idx]!;
    const canTakeSym = !(sameAsPrevSpec[idx] && prevSkipped);
    if (canTakeSym && sp.area <= remCells) {
      const canAdd = sp.nonHr > 0 || sp.maxHr > 0 || (sp.hr > 0 && curHr < maxPossibleCap - 1e-9);
      if (canAdd) {
        const k = shapeKey(sp.shape);
        const prev = shapeCounts.get(k)?.[1] ?? 0;
        shapeCounts.set(k, [sp.shape, prev + 1]);
        if (checkPackable() !== null) {
          stack.push(sp.orig);
          bb(idx + 1, used + sp.area, curNonHr + sp.nonHr, curHr + sp.hr, curBonus + sp.maxHr, false);
          stack.pop();
        }
        if (prev === 0) shapeCounts.delete(k);
        else shapeCounts.set(k, [sp.shape, prev]);
      }
    }
    bb(idx + 1, used, curNonHr, curHr, curBonus, true);
  };
  bb(0, 0, 0, 0, 0, false);

  const pool = new Map<string, Array<[number, number]>>();
  for (const [k, v] of bestLayout) pool.set(k, [...v]);
  const placedSet = new Set(bestChosen);
  const assigned: Array<[number, number, number]> = [];
  for (const oi of bestChosen) {
    const c = cands[oi]!;
    const [x, y] = pool.get(shapeKey([c.width, c.height]))!.shift()!;
    assigned.push([y, x, oi]);
  }
  assigned.sort((a, b) => cmpTuple(a, b));
  const placed: PlacedRelic[] = assigned.map(([y, x, oi], li) => {
    const c = cands[oi]!;
    const cells: Array<[number, number]> = [];
    for (let dy = 0; dy < c.height; dy++) for (let dx = 0; dx < c.width; dx++) cells.push([x + dx, y + dy]);
    return { ...c, mods: [...c.mods], stats: { ...c.stats }, gridLabel: gridLabel(li), x, y, cells };
  });

  const sum = (k: RelicStatKey): number => placed.reduce((a, p) => a + p.stats[k], 0);
  const rawHr = sum('honourResistance');
  const bonus = sum('maxHonourResBonus');
  const cap = effCap(bonus);
  const capped = Math.min(rawHr, cap);
  const wasted = Math.max(0, rawHr - cap);
  const cellsUsed = placed.reduce((a, p) => a + p.width * p.height, 0);
  const totals: RelicAltarTotals = {
    honourResistanceRaw: pyRound(rawHr, 2),
    honourResistanceCapped: pyRound(capped, 2),
    honourResistanceWasted: pyRound(wasted, 2),
    effectiveHonourResCap: pyRound(cap, 2),
    maxHonourResBonus: pyRound(bonus, 2),
    maxHonourPct: pyRound(sum('maxHonourPct'), 2),
    merchantChoices: Math.trunc(pyRound(sum('merchantChoices'))),
    merchantReducedPricesPct: pyRound(sum('merchantReducedPricesPct'), 2),
    movementSpeedPct: pyRound(sum('movementSpeedPct'), 2),
    relicQuantityPct: pyRound(sum('relicQuantityPct'), 2),
    bossDamagePct: pyRound(sum('bossDamagePct'), 2),
    monsterDamagePct: pyRound(sum('monsterDamagePct'), 2),
    honourRestoredPct: pyRound(sum('honourRestoredPct'), 2),
    defencesPct: pyRound(sum('defencesPct'), 2),
    avoidAfflictionPct: pyRound(sum('avoidAfflictionPct'), 2),
    extraRoomsRevealed: Math.trunc(pyRound(sum('extraRoomsRevealed'))),
  };

  const unplaced: UnplacedRelic[] = [];
  cands.forEach((c, i) => {
    if (placedSet.has(i)) return;
    let reason: Bilingual;
    const u = unfit.get(i);
    if (u) reason = u;
    else {
      const st = c.stats;
      const hasOther = STAT_KEYS.some(k => k !== 'honourResistance' && st[k] > 0);
      if (st.honourResistance > 0 && !hasOther && capped >= cap - 1e-9) {
        reason = bi(`榮譽抗性已超過 ${fmtG(cap)}% 上限而多餘（邊際價值為 0；格子留給更高價值的屬性或保持空位）。`, `Redundant Honour Resistance past ${fmtG(cap)}% cap (0 marginal value; saved cells for higher-value stats or kept open).`);
      } else if (c.width * c.height > freeCells - cellsUsed) {
        reason = bi(`${gc}x${gr} 祭壇空間有限，被更高分的聖物擠掉（已使用 ${cellsUsed}/${freeCells} 格）。`, `Outscored for limited ${gc}x${gr} altar space (${cellsUsed}/${freeCells} cells used).`);
      } else {
        reason = bi(`每格目標價值較低，或 ${c.width}x${c.height} 不可旋轉的佔位與剩餘空格不相容。`, `Lower objective value per cell or incompatible ${c.width}x${c.height} non-rotatable footprint for remaining open cells.`);
      }
    }
    unplaced.push({ candidateId: c.candidateId, name: c.name, relicBase: c.relicBase, width: c.width, height: c.height, mods: [...c.mods], reason });
  });

  const notes: Bilingual[] = [
    bi(`祭壇 ${label}（${gc}x${gr}）：已填滿 ${cellsUsed}/${freeCells} 個空格（剩 ${freeCells - cellsUsed} 格）；PoE2 瑟克瑪聖物無法旋轉。`,
      `Altar ${label} (${gc}x${gr}): ${cellsUsed}/${freeCells} open cells filled (${freeCells - cellsUsed} free); PoE2 Sekhema Relics cannot be rotated.`),
    bi(`榮譽抗性：${fmtG(totals.honourResistanceCapped)}%／${fmtG(totals.effectiveHonourResCap)}% 有效上限（原始 ${fmtG(totals.honourResistanceRaw)}%，浪費 ${fmtG(totals.honourResistanceWasted)}%）。`,
      `Honour Resistance: ${fmtG(totals.honourResistanceCapped)}%/${fmtG(totals.effectiveHonourResCap)}% effective cap (raw ${fmtG(totals.honourResistanceRaw)}%, wasted ${fmtG(totals.honourResistanceWasted)}%).`),
  ];
  if (totals.relicQuantityPct >= POE2_ZAROKH_DOUBLE_UNIQUE_QUANT_BREAKPOINT) {
    notes.push(bi(`怪物聖物數量（${fmtG(totals.relicQuantityPct)}%）已達到札洛克掉落雙傳奇聖物的 ≥120% 門檻。`, `Monster Relic Quantity (${fmtG(totals.relicQuantityPct)}%) clears the >=120% Zarokh double Unique Relic drop breakpoint.`));
  }
  return {
    patch: POE2_PATCH,
    goal,
    altarPreset: label,
    cols: gc,
    rows: gr,
    totalCells,
    blockedCells,
    cellsUsed,
    cellsFree: freeCells - cellsUsed,
    honourResCap: baseCap,
    objectiveScore: placed.length ? pyRound(Math.max(0, bestObj + cellsUsed * cellEps), 2) : 0,
    exactOptimal,
    gridPreview: buildGridPreview(gc, gr, blockedCells, placed),
    totals,
    placed,
    unplaced,
    notes,
  };
}

// ------------------------------------------------------------------------------------------
// Planner
// ------------------------------------------------------------------------------------------

/** A realistic 1P+1S Magic Relic built from SQLite T1 ranges (75% roll). */
function synthesizeRelic(rec: RelicBaseRecord, pType: string, sType: string, copyIdx: number, rollFraction = 0.75): RelicCandidate {
  const pf = rec.prefixByType.get(pType)!;
  const sf = rec.suffixByType.get(sType)!;
  const rollVal = (f: RelicModFamily): number => {
    if (f.t1RollMin !== null && f.t1RollMax !== null) {
      const v = f.t1RollMin + rollFraction * (f.t1RollMax - f.t1RollMin);
      return Math.abs(v - pyRound(v)) < 0.35 || f.t1RollMax >= 5 ? pyRound(v) : pyRound(v, 1);
    }
    return 1;
  };
  const render = (f: RelicModFamily, v: number): string => (ROLL_RANGE_RE.test(f.t1StatText) ? f.t1StatText.replace(ROLL_RANGE_RE, fmtNum(v)) : f.t1StatText);
  const pLine = render(pf, rollVal(pf));
  const sLine = render(sf, rollVal(sf));
  const pp = pf.anyTierProbabilityPct;
  const sp = sf.anyTierProbabilityPct;
  return {
    candidateId: `${rec.slug.toLowerCase()}_${pType.toLowerCase()}_${sType.toLowerCase()}_${copyIdx}`,
    name: `${pf.t1AffixName} ${rec.baseName} ${sf.t1AffixName}`,
    relicBase: rec.baseName,
    relicBaseZh: rec.zhName,
    baseGroupSlug: rec.slug,
    width: rec.width,
    height: rec.height,
    mods: [pLine, sLine],
    stats: extractStatsFromModLines([pLine, sLine]),
    prefixModType: pType,
    suffixModType: sType,
    prefixProbabilityPct: pp,
    suffixProbabilityPct: sp,
    combined1p1sProbabilityPct: pyRound((pp / 100) * (sp / 100) * 100, 4),
  };
}

/** SQLite-verified candidate recipes per goal: [slug, prefix mod_type, suffix mod_type, max copies]. */
const GOAL_CANDIDATE_RECIPES: Readonly<Record<RelicGoal, ReadonlyArray<readonly [string, string, string, number]>>> = {
  honour_cap: [
    ['Tapestry_Relic', 'SanctumMerchantExtraOptions', 'SanctumHonourResistance', 2],
    ['Tapestry_Relic', 'SanctumMaximumHonour', 'SanctumHonourResistance', 2],
    ['Tapestry_Relic', 'SanctumMaximumHonour', 'SanctumMerchantReducedCosts', 2],
    ['Amphora_Relic', 'SanctumMaximumHonour', 'SanctumHonourResistance', 2],
    ['Urn_Relic', 'SanctumMaximumHonour', 'SanctumHonourResistance', 2],
    ['Seal_Relic', 'SanctumMaximumHonour', 'SanctumHonourResistance', 2],
    ['Urn_Relic', 'SanctumMaximumHonour', 'SanctumRelicQuantity', 4],
    ['Seal_Relic', 'SanctumMaximumHonour', 'SanctumRelicQuantity', 4],
    ['Coffer_Relic', 'SanctumMonstersReducedDamage', 'SanctumMaximumHonourResistance', 2],
  ],
  boss_carry: [
    ['Tapestry_Relic', 'SanctumBossIncreasedDamageTaken', 'SanctumHonourResistance', 2],
    ['Tapestry_Relic', 'SanctumBossIncreasedDamageTaken', 'SanctumMerchantReducedCosts', 4],
    ['Tapestry_Relic', 'SanctumMerchantExtraOptions', 'SanctumHonourResistance', 2],
    ['Amphora_Relic', 'SanctumBossIncreasedDamageTaken', 'SanctumHonourResistance', 2],
    ['Urn_Relic', 'SanctumMovementSpeed', 'SanctumHonourResistance', 2],
    ['Urn_Relic', 'SanctumMovementSpeed', 'SanctumRelicQuantity', 4],
    ['Seal_Relic', 'SanctumMovementSpeed', 'SanctumRelicQuantity', 4],
    ['Coffer_Relic', 'SanctumMonstersIncreasedDamageTaken', 'SanctumAvoidAfflictionChance', 1],
  ],
  quant_farm: [
    ['Tapestry_Relic', 'SanctumMerchantExtraOptions', 'SanctumHonourResistance', 2],
    ['Amphora_Relic', 'SanctumMerchantExtraOptions', 'SanctumHonourResistance', 2],
    ['Urn_Relic', 'SanctumMovementSpeed', 'SanctumRelicQuantity', 8],
    ['Seal_Relic', 'SanctumMovementSpeed', 'SanctumRelicQuantity', 8],
    ['Urn_Relic', 'SanctumMovementSpeed', 'SanctumHonourResistance', 2],
    ['Seal_Relic', 'SanctumMovementSpeed', 'SanctumHonourResistance', 2],
  ],
  speed_run: [
    ['Tapestry_Relic', 'SanctumMerchantExtraOptions', 'SanctumHonourResistance', 2],
    ['Amphora_Relic', 'SanctumMerchantExtraOptions', 'SanctumHonourResistance', 2],
    ['Urn_Relic', 'SanctumMovementSpeed', 'SanctumRelicQuantity', 8],
    ['Seal_Relic', 'SanctumMovementSpeed', 'SanctumRelicQuantity', 8],
    ['Urn_Relic', 'SanctumMovementSpeed', 'SanctumHonourResistance', 2],
  ],
  balanced: [
    ['Tapestry_Relic', 'SanctumMerchantExtraOptions', 'SanctumHonourResistance', 2],
    ['Tapestry_Relic', 'SanctumBossIncreasedDamageTaken', 'SanctumMerchantReducedCosts', 2],
    ['Amphora_Relic', 'SanctumMaximumHonour', 'SanctumHonourResistance', 2],
    ['Urn_Relic', 'SanctumMovementSpeed', 'SanctumRelicQuantity', 6],
    ['Seal_Relic', 'SanctumMovementSpeed', 'SanctumRelicQuantity', 6],
    ['Urn_Relic', 'SanctumMaximumHonour', 'SanctumRelicQuantity', 2],
    ['Coffer_Relic', 'SanctumMonstersIncreasedDamageTaken', 'SanctumAvoidAfflictionChance', 1],
  ],
};

const GOAL_PRIORITY_MOD_TYPES: Readonly<Record<RelicGoal, readonly string[]>> = {
  honour_cap: ['SanctumHonourResistance', 'SanctumMaximumHonour', 'SanctumMerchantExtraOptions'],
  boss_carry: ['SanctumBossIncreasedDamageTaken', 'SanctumHonourResistance', 'SanctumMovementSpeed'],
  quant_farm: ['SanctumRelicQuantity', 'SanctumMovementSpeed', 'SanctumMerchantExtraOptions', 'SanctumHonourResistance'],
  speed_run: ['SanctumMovementSpeed', 'SanctumMerchantExtraOptions', 'SanctumHonourResistance'],
  balanced: ['SanctumHonourResistance', 'SanctumRelicQuantity', 'SanctumMovementSpeed', 'SanctumMerchantExtraOptions'],
};

export const RELIC_GOAL_LABELS: Readonly<Record<RelicGoal, Bilingual>> = {
  honour_cap: bi('榮譽抗性上限（入門／安全）', 'Honour Resistance cap (starter / safe)'),
  boss_carry: bi('首領輸出／代打', 'Boss carry'),
  quant_farm: bi('聖物數量刷寶', 'Relic quantity farm'),
  speed_run: bi('速刷', 'Speed run'),
  balanced: bi('均衡', 'Balanced'),
};

function compileRelicPlanRegex(goal: RelicGoal, placedModTypes: readonly string[], catalog: Record<string, RelicBaseRecord>, maxChars: number): CompiledStashRegex {
  const samplesBy = new Map<string, string[]>();
  for (const rec of Object.values(catalog)) {
    for (const fam of [...rec.prefixes, ...rec.suffixes]) {
      const bucket = samplesBy.get(fam.modType) ?? [];
      for (const t of fam.tiers) for (const s of renderRollEndpoints(t.statText)) if (!bucket.includes(s)) bucket.push(s);
      samplesBy.set(fam.modType, bucket);
    }
  }
  const prio = GOAL_PRIORITY_MOD_TYPES[goal];
  const priorityTypes = [...new Set([...prio, ...placedModTypes])];
  const allPlaced = new Set([...placedModTypes, ...prio]);
  const goalLabel = RELIC_GOAL_LABELS[goal];
  const attempt = (selected: readonly string[], neutral: ReadonlySet<string>): CompiledStashRegex => {
    const groups: TargetGroup[] = selected.filter(mt => samplesBy.get(mt)?.length).map(mt => [mt, samplesBy.get(mt)!]);
    const neg = [...TOOLTIP_BOILERPLATE];
    for (const [mt, s] of samplesBy) if (!neutral.has(mt)) neg.push(...s);
    return compileMinimalStashRegex(`sekhema_relic_${goal}`, groups, neg, {
      maxChars,
      usageNote: bi(`貼到 PoE2 倉庫／商人搜尋，標記「${goalLabel.zh}」用的瑟克瑪聖物（嚴格 ≤ ${maxChars} 字元，對 SQLite mod_tiers 零漏判）。`,
        `Paste into PoE2 Stash/Vendor Search to highlight ${goal} Sekhema Relics (strictly <= ${maxChars} chars, 0 false negatives against SQLite mod_tiers).`),
    });
  };
  const full = attempt([...new Set(placedModTypes)], allPlaced);
  if (full.withinClientLimit && full.falseNegatives === 0) return full;
  const core = attempt(prio, allPlaced);
  if (core.withinClientLimit && core.falseNegatives === 0) return core;
  let best = core;
  let kept: string[] = [];
  for (const mt of priorityTypes) {
    const trial = [...kept, mt];
    const rx = attempt(trial, allPlaced);
    if (rx.withinClientLimit && rx.falseNegatives === 0) {
      kept = trial;
      best = rx;
    }
  }
  return best;
}

export interface PlanRelicsOptions {
  goal?: string;
  altar?: string;
  cols?: number | null;
  rows?: number | null;
  blockedCells?: ReadonlyArray<readonly [number, number]> | null;
  honourResCap?: number;
  maxChars?: number;
}

/** Synthesize a goal-optimal, exactly 2D-packed Sekhema Relic Altar loadout with roll odds and regex. */
export function planRelics(opts: PlanRelicsOptions = {}): RelicPlanReport {
  const goal = resolveRelicGoal(opts.goal ?? 'honour_cap');
  const catalog = getRelicCatalog();
  const synth: RelicCandidate[] = [];
  for (const [slug, p, s, maxCopies] of GOAL_CANDIDATE_RECIPES[goal]) {
    const rec = catalog[slug];
    if (!rec || !rec.prefixByType.has(p) || !rec.suffixByType.has(s)) continue;
    for (let c = 1; c <= maxCopies; c++) synth.push(synthesizeRelic(rec, p, s, c));
  }
  const inputs: RelicCandidateInput[] = synth.map(c => ({ ...c, stats: { ...c.stats } }));
  const packed = packRelics({ candidates: inputs, goal, altar: opts.altar, cols: opts.cols, rows: opts.rows, blockedCells: opts.blockedCells, honourResCap: opts.honourResCap });

  const grouped = new Map<string, PlacedRelic[]>();
  const placedTypes: string[] = [];
  for (const p of packed.placed) {
    const l = grouped.get(p.baseGroupSlug) ?? [];
    l.push(p);
    grouped.set(p.baseGroupSlug, l);
    if (p.prefixModType && !placedTypes.includes(p.prefixModType)) placedTypes.push(p.prefixModType);
    if (p.suffixModType && !placedTypes.includes(p.suffixModType)) placedTypes.push(p.suffixModType);
  }
  const shapeOdds: RelicShapeRollingOdds[] = [];
  for (const [slug, items] of grouped) {
    const rec = catalog[slug]!;
    const pTypes = [...new Set(items.map(i => i.prefixModType).filter((x): x is string => Boolean(x)))];
    const sTypes = [...new Set(items.map(i => i.suffixModType).filter((x): x is string => Boolean(x)))];
    const pAny = pTypes.reduce((a, mt) => a + (rec.prefixByType.get(mt)?.totalWeight ?? 0), 0);
    const sAny = sTypes.reduce((a, mt) => a + (rec.suffixByType.get(mt)?.totalWeight ?? 0), 0);
    const pT1 = pTypes.reduce((a, mt) => a + (rec.prefixByType.get(mt)?.tiers[0]?.weight ?? 0), 0);
    const sT1 = sTypes.reduce((a, mt) => a + (rec.suffixByType.get(mt)?.tiers[0]?.weight ?? 0), 0);
    const pProb = rec.prefixTotalWeight > 0 ? pAny / rec.prefixTotalWeight : 0;
    const sProb = rec.suffixTotalWeight > 0 ? sAny / rec.suffixTotalWeight : 0;
    const comb = pProb * sProb;
    shapeOdds.push({
      relicBase: rec.baseName,
      baseGroupSlug: rec.slug,
      zhName: rec.zhName,
      sizeClass: rec.sizeClass,
      width: rec.width,
      height: rec.height,
      copiesInLoadout: items.length,
      targetPrefixModTypes: pTypes,
      targetSuffixModTypes: sTypes,
      targetPrefixStatTexts: pTypes.filter(mt => rec.prefixByType.has(mt)).map(mt => rec.prefixByType.get(mt)!.t1StatText),
      targetSuffixStatTexts: sTypes.filter(mt => rec.suffixByType.has(mt)).map(mt => rec.suffixByType.get(mt)!.t1StatText),
      prefixAnyTierProbabilityPct: pyRound(100 * pProb, 4),
      suffixAnyTierProbabilityPct: pyRound(100 * sProb, 4),
      combined1p1sAnyTierPct: pyRound(100 * comb, 4),
      expectedRolls1p1s: comb > 0 ? pyRound(1 / comb, 2) : null,
      prefixT1ProbabilityPct: rec.prefixTotalWeight > 0 ? pyRound(100 * pT1 / rec.prefixTotalWeight, 4) : 0,
      suffixT1ProbabilityPct: rec.suffixTotalWeight > 0 ? pyRound(100 * sT1 / rec.suffixTotalWeight, 4) : 0,
    });
  }
  const stashRegex = compileRelicPlanRegex(goal, placedTypes, catalog, opts.maxChars ?? POE2_STASH_REGEX_MAX_CHARS);
  const sekhemaNotes: Bilingual[] = [
    bi('榮譽抗性上限為 75%（只有大型聖物的「+% 最大榮譽抗性」後綴能提高到最多 90%）；超過上限的榮譽抗性不要再佔用祭壇格子。',
      "Honour Resistance caps at 75% (raisable up to 90% only via Large Relic '+% to Maximum Honour Resistance' suffixes); never spend extra altar cells on Honour Res beyond cap."),
    bi('詞綴池專屬性（SQLite 0.5.5）：移動速度與怪物聖物數量「只」出現在小型聖物（古甕 1x2、草紙 2x1）；商人 +1 選項與首領承受增加傷害「只」出現在中型聖物（陶罐 1x3、聖經 3x1）。',
      'Mod-pool exclusivity (SQLite 0.5.5): Movement Speed & Monster Relic Quantity roll ONLY on Small Relics (Urn 1x2, Seal 2x1); Merchant +1 Choice & Bosses Take Increased Damage roll ONLY on Medium Relics (Amphora 1x3, Tapestry 3x1).'),
    bi('札洛克刷寶門檻：怪物掉落的聖物數量提高 ≥120%，會讓時光者札洛克掉落雙傳奇聖物（Against the Darkness／The Last Flame）。',
      'Zarokh Farming Breakpoint: >=120% increased Quantity of Relics dropped by Monsters pushes Zarokh, the Temporal into dropping double Unique Relics (Against the Darkness / The Last Flame).'),
  ];
  return {
    patch: POE2_PATCH,
    goal,
    altarPreset: packed.altarPreset,
    cols: packed.cols,
    rows: packed.rows,
    honourResCap: packed.honourResCap,
    packedAltar: packed,
    shapeOdds,
    stashRegex,
    allBases: listRelicBases(),
    sekhemaNotes,
  };
}

/** Grid size, size class and exact mod odds of one Sekhema Relic base. */
export function inspectRelic(relic: string): RelicInspectReport {
  const catalog = getRelicCatalog();
  const rec = catalog[resolveRelicSlug(relic, catalog)]!;
  const exclusive: Record<RelicSizeClass, Bilingual> = {
    small: bi('小型聖物（2 格）：移動速度（前綴）與怪物聖物數量（後綴）的專屬詞綴池——≥120% 札洛克傳奇聖物刷寶與速刷的核心填充。',
      'Small Relic (2 cells): exclusive home of Movement Speed (prefix) and Monster Relic Quantity (suffix) — core filler for >=120% Zarokh Unique Relic farming & speed runs.'),
    medium: bi('中型聖物（3 格）：商人 +1 選項與首領承受增加傷害（前綴）的專屬詞綴池，後綴可達 +40% 榮譽抗性（2 個聖物即達 75% 上限）。',
      'Medium Relic (3 cells): exclusive home of Merchant +1 Choice & Bosses Take Increased Damage (prefixes), plus up to +40% Honour Resistance (suffix — caps 75% in 2 relics).'),
    large: bi('大型聖物（4 格）：+% 最大榮譽抗性（提高 75% 上限）、避免苦難、怪物承受增加傷害與 +4 揭露房間的專屬詞綴池。',
      'Large Relic (4 cells): exclusive home of +% Maximum Honour Resistance (raises 75% cap), Avoid Affliction, Monsters Take Increased Damage, and +4 Rooms Revealed.'),
  };
  const notes: Bilingual[] = [
    bi(`SQLite 的確切不可旋轉佔位（${rec.ddsFile}）：${rec.width} 欄 x ${rec.height} 列（${rec.width * rec.height} 格）。`,
      `Exact non-rotatable grid footprint from SQLite (${rec.ddsFile}): ${rec.width} cols x ${rec.height} rows (${rec.width * rec.height} cells).`),
    exclusive[rec.sizeClass],
    bi('非傳奇的瑟克瑪聖物為魔法物品（1 前綴 + 1 後綴）；以下機率為 SQLite 0.5.5 一般詞綴池的確切權重（不含汙染的珠寶詞綴）。',
      'Non-Unique Sekhema Relics roll as Magic (1 Prefix + 1 Suffix); roll probabilities below reflect exact SQLite Patch 0.5.5 normal-pool weights (excluding corrupted jewel mods).'),
  ];
  return {
    patch: POE2_PATCH,
    ...summary(rec),
    maxMagicPrefixes: 1,
    maxMagicSuffixes: 1,
    prefixFamilyCount: rec.prefixes.length,
    suffixFamilyCount: rec.suffixes.length,
    prefixTotalWeight: rec.prefixTotalWeight,
    suffixTotalWeight: rec.suffixTotalWeight,
    prefixes: [...rec.prefixes],
    suffixes: [...rec.suffixes],
    excludedCorruptedModCount: rec.excludedCorruptedCount,
    notes,
  };
}

export interface RelicToolOptions extends PlanRelicsOptions, PackRelicsOptions {
  relic?: string | null;
}

export type RelicToolResult =
  | { mode: 'plan'; report: RelicPlanReport }
  | { mode: 'pack'; report: RelicPackReport }
  | { mode: 'inspect'; report: RelicInspectReport };

/** Unified entrypoint: plan / pack / inspect. */
export function runRelicTool(mode: RelicToolMode, opts: RelicToolOptions = {}): RelicToolResult {
  if (mode === 'plan') return { mode, report: planRelics({ ...opts, goal: opts.goal ?? 'honour_cap' }) };
  if (mode === 'pack') return { mode, report: packRelics({ ...opts, goal: opts.goal ?? 'honour_cap' }) };
  if (mode === 'inspect') {
    if (!opts.relic || !opts.relic.trim()) throw new Error("`relic` (e.g. 'tapestry', 'urn', '聖經聖物', '3x1') is required for inspect mode.");
    return { mode, report: inspectRelic(opts.relic) };
  }
  throw new Error(`Unsupported relic tool mode ${pyRepr(String(mode))}; expected 'plan', 'pack', or 'inspect'.`);
}
