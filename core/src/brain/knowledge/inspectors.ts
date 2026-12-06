// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
// Gem, base item (with mod tiers at an item level), unique, augment and runeforge inspectors from
// poe2brain knowledge/inspectors.py. Field names follow poe2brain's JSON output (snake_case);
// `zh` fields are Poe2Auto additions holding Taiwan-server (Traditional) names.
import { json, row, rows } from '../db.ts';
import { BASE_NOUN_SLUG_HINTS, GEM_GENERIC_TAGS, POE1_BASE_TRAP_MAP } from './data.ts';
import { cleanUniqueLines, extractQueryTokens, isStopword, POE2_PATCH, ROMAN_SUFFIX_RE, sanitizeFts5Query, STALE_BASE_PREFIX_RE } from './text.ts';
import { containsCjk, resolveFuzzyZhCandidates, translateZhQuery, zhTwName } from './zh.ts';

type Row = Record<string, unknown>;

const str = (v: unknown): string => (v === null || v === undefined ? '' : String(v));
const intOrNull = (v: unknown): number | null => (v === null || v === undefined ? null : Math.trunc(Number(v)));
const numOrNull = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

export class KnowledgeLookupError extends Error {
  constructor(message: string) { super(message); this.name = 'KnowledgeLookupError'; }
}

// ---- gems ---------------------------------------------------------------------------------

export interface GemInspection {
  id: string;
  name: string;
  /** Taiwan-server name. */
  zh: string | null;
  gem_kind: string;
  support_tier: number | null;
  max_copies_per_char: number | null;
  spirit_cost: number | null;
  description: string | null;
  tags: string[];
  stat_lines: string[];
  color: string | null;
  req_weights: Record<string, number>;
  tier_variants: string[];
  quality_stats: string[];
  alt_quality_stats: string[];
  cast_time: number | null;
  crit_chance: number | null;
  cooldown: number | null;
  mana_cost_l1: number | null;
  mana_cost_l20: number | null;
  spirit_reservation_l1: number | null;
  spirit_reservation_l20: number | null;
  skill_types: string[];
  stat_sets: Array<Record<string, unknown>>;
  copy_limit_rule: string;
  spirit_energy_rule: string | null;
  recommended_supports: string[];
  compatible_gems: string[];
  resolved_from: string | null;
  warning: string | null;
}

export interface SkillMechanics {
  skill_id: string;
  name: string;
  zh: string | null;
  cast_time: number | null;
  crit_chance: number | null;
  spirit_res_l1: number | null;
  spirit_res_l20: number | null;
  mana_cost_l1: number | null;
  mana_cost_l20: number | null;
  cooldown: number | null;
  skill_types: string[];
  stat_sets: Array<Record<string, unknown>>;
}

function rowToSkillMechanics(r: Row): SkillMechanics {
  return {
    skill_id: str(r['skill_id']),
    name: str(r['name']),
    zh: zhTwName(str(r['name']), ['skill']),
    cast_time: numOrNull(r['cast_time']),
    crit_chance: numOrNull(r['crit_chance']),
    spirit_res_l1: intOrNull(r['spirit_res_l1']),
    spirit_res_l20: intOrNull(r['spirit_res_l20']),
    mana_cost_l1: intOrNull(r['mana_cost_l1']),
    mana_cost_l20: intOrNull(r['mana_cost_l20']),
    cooldown: numOrNull(r['cooldown']),
    skill_types: json<string[]>(r['skill_types_json'], []),
    stat_sets: json<Array<Record<string, unknown>>>(r['stat_sets_json'], []),
  };
}

/** skill_mechanics row (cast time, crit, costs, Spirit, skill types, stat sets) by name or skill id. */
export function getSkillMechanics(nameOrId: string): SkillMechanics | null {
  const q = translateZhQuery(nameOrId.trim());
  if (!q) return null;
  const r = row<Row>('SELECT * FROM skill_mechanics WHERE lower(name) = lower(?) OR lower(skill_id) = lower(?) ORDER BY skill_id ASC LIMIT 1', q, q);
  return r ? rowToSkillMechanics(r) : null;
}

const KIND_PRIORITY: Record<string, number> = { lineage_support: 5, support: 4, meta: 3, spirit: 2, active: 1 };

export function mergeGemRows(gemRows: Row[], resolvedFrom: string | null = null): GemInspection {
  const nonUnique = gemRows.filter(r => !str(r['id']).includes('Unique') && !str(r['id']).endsWith('SandPlayer'));
  const candidates = nonUnique.length ? nonUnique : gemRows;
  const rank = (r: Row): [number, number, number] => [
    str(r['tags_json']) !== '[]' ? 1 : 0,
    KIND_PRIORITY[str(r['gem_kind'])] ?? 0,
    str(r['id']).includes('/Gems/') ? 1 : 0,
  ];
  // Python max(): first maximal element wins.
  let primary = candidates[0]!;
  for (const r of candidates.slice(1)) {
    const a = rank(r), b = rank(primary);
    if (a[0] > b[0] || (a[0] === b[0] && (a[1] > b[1] || (a[1] === b[1] && a[2] > b[2])))) primary = r;
  }
  const name = str(primary['name']);
  const gemKind = str(primary['gem_kind']);

  const tags: string[] = [];
  let reqWeights: Record<string, number> = {};
  const recSupportIds: string[] = [];
  let color: string | null = null;
  let supportTier = intOrNull(primary['support_tier']);
  let maxCopies = intOrNull(primary['max_copies_per_char']);
  let description: string | null = null;
  const qualityStats: string[] = [];
  const altQualityStats: string[] = [];

  for (const r of candidates) {
    for (const tg of json<unknown[]>(r['tags_json'], [])) if (!tags.includes(String(tg))) tags.push(String(tg));
    const rw = json<Record<string, number>>(r['req_weights_json'], {});
    if (Object.keys(rw).length && !Object.keys(reqWeights).length) {
      reqWeights = Object.fromEntries(Object.entries(rw).map(([k, v]) => [k, Math.trunc(Number(v))]));
    }
    for (const sid of json<unknown[]>(r['recommended_supports_json'], [])) {
      const s = String(sid);
      if (!recSupportIds.includes(s) && !s.includes('Unknown')) recSupportIds.push(s);
    }
    if (color === null && r['color']) color = str(r['color']);
    if (supportTier === null && r['support_tier'] !== null && r['support_tier'] !== undefined) supportTier = intOrNull(r['support_tier']);
    if (maxCopies === null && r['max_copies_per_char'] !== null && r['max_copies_per_char'] !== undefined) maxCopies = intOrNull(r['max_copies_per_char']);
    if (description === null && r['description']) description = str(r['description']);
    for (const qs of json<unknown[]>(r['quality_stats_json'], [])) if (!qualityStats.includes(String(qs))) qualityStats.push(String(qs));
    for (const aqs of json<unknown[]>(r['alt_quality_stats_json'], [])) if (!altQualityStats.includes(String(aqs))) altQualityStats.push(String(aqs));
  }
  if (gemKind === 'lineage_support') maxCopies = 1;

  // Tiered I/II/III family variants
  const baseStem = name.replace(ROMAN_SUFFIX_RE, '');
  const variantRows = rows<{ name: string; support_tier: number | null }>(
    `SELECT DISTINCT name, support_tier FROM gems
     WHERE is_live_poe2 = 1 AND (name = ? OR name LIKE ?)
     ORDER BY COALESCE(support_tier, 0) ASC, name ASC`,
    baseStem, `${baseStem} %`,
  );
  const tierVariants = variantRows.map(v => str(v.name)).filter(n => n.replace(ROMAN_SUFFIX_RE, '') === baseStem);

  // recommended_supports metadata ids -> live gem names
  const recommendedNames: string[] = [];
  for (const sid of recSupportIds) {
    const alt = sid.includes('/Gems/') ? sid.replace('/Gems/', '/Gem/') : sid.replace('/Gem/', '/Gems/');
    const srow = row<{ name: string }>('SELECT name FROM gems WHERE id = ? OR id = ? LIMIT 1', sid, alt);
    if (srow && !recommendedNames.includes(srow.name)) recommendedNames.push(srow.name);
  }

  // Tag-compatible gems (supports for skills; skills for supports)
  const gameplayTags = tags.filter(t => !GEM_GENERIC_TAGS.has(t));
  const compatible: string[] = [];
  const tagWhere = (n: number): string => Array.from({ length: n }, () => 'tags_json LIKE ?').join(' OR ');
  const tagParams = gameplayTags.slice(0, 4).map(t => `%"${t}"%`);
  if (gemKind === 'support' || gemKind === 'lineage_support') {
    for (const gid of candidates.map(r => str(r['id'])).slice(0, 2)) {
      const tail = gid.split('/').pop() ?? gid;
      const recBy = rows<{ name: string }>(
        `SELECT DISTINCT name FROM gems
         WHERE is_live_poe2 = 1 AND gem_kind IN ('active', 'spirit', 'meta') AND recommended_supports_json LIKE ?
         ORDER BY name ASC LIMIT 10`,
        `%${tail}%`,
      );
      for (const rb of recBy) if (!compatible.includes(rb.name)) compatible.push(rb.name);
    }
    if (compatible.length < 8 && gameplayTags.length) {
      const hits = rows<{ name: string; tags_json: string }>(
        `SELECT DISTINCT name, tags_json FROM gems
         WHERE is_live_poe2 = 1 AND gem_kind IN ('active', 'spirit', 'meta') AND (${tagWhere(tagParams.length)})
         LIMIT 30`,
        ...tagParams,
      );
      const scored = hits.map(h => {
        const tset = new Set(json<string[]>(h.tags_json, []));
        return [gameplayTags.filter(t => tset.has(t)).length, h.name] as [number, string];
      });
      scored.sort((a, b) => b[0] - a[0] || (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));
      for (const [, g] of scored) {
        if (!compatible.includes(g)) compatible.push(g);
        if (compatible.length >= 10) break;
      }
    }
  } else if (gameplayTags.length) {
    const hits = rows<{ name: string; gem_kind: string; support_tier: number | null; tags_json: string }>(
      `SELECT DISTINCT name, gem_kind, support_tier, tags_json FROM gems
       WHERE is_live_poe2 = 1 AND gem_kind IN ('support', 'lineage_support') AND (${tagWhere(tagParams.length)})
       LIMIT 40`,
      ...tagParams,
    );
    const scored = hits.map(h => {
      const tset = new Set(json<string[]>(h.tags_json, []));
      return [gameplayTags.filter(t => tset.has(t)).length, Math.trunc(Number(h.support_tier || 1)), h.name] as [number, number, string];
    });
    scored.sort((a, b) => b[0] - a[0] || b[1] - a[1] || (a[2] < b[2] ? -1 : a[2] > b[2] ? 1 : 0));
    for (const [, , s] of scored) {
      if (!recommendedNames.includes(s) && !compatible.includes(s)) compatible.push(s);
      if (compatible.length >= 10) break;
    }
  }

  let spiritEnergyRule: string | null = null;
  let warning: string | null = null;
  let copyRule: string;
  if (gemKind === 'lineage_support') {
    copyRule = 'Lineage Support (drop-only endgame): strict max 1 copy per character (max_copies_per_char=1).';
  } else if (gemKind === 'support') {
    copyRule = 'Standard Tiered Support (Patch 0.3+): unlimited copies across different skills; max 1 support from the same SupportGemCategory within a single skill.';
  } else if (gemKind === 'spirit') {
    copyRule = 'Persistent Spirit Buff: max 1 active instance per character.';
    spiritEnergyRule = 'Reserves Spirit (NOT Mana); Spirit reservation & passive tree links can be toggled independently per Weapon Set I / II (instant 0ms swap).';
  } else if (gemKind === 'meta') {
    copyRule = 'Meta-Gem: reserves Spirit and sockets triggerable active spells.';
    spiritEnergyRule = "Builds Energy from specific trigger conditions up to max Energy dependent on socketed spells' cast times. Triggered skills CANNOT generate Energy and cannot bypass skill cooldowns.";
  } else {
    copyRule = "Active Skill Gem: holds up to 5 support sockets directly on the gem (Lesser -> 3, Greater -> 4, Perfect Jeweller's Orb -> 5 sockets).";
  }
  if (name.toLowerCase() === 'grim feast') {
    warning = 'STALE 0.1 TRAP: Grim Feast is NO LONGER an Energy Shield doubling/overflow aura! In Patch 0.5.5 it is a Spirit-reserving Minion Revival remnant skill.';
  } else if (resolvedFrom && resolvedFrom.toLowerCase() !== name.toLowerCase()) {
    warning = `Resolved query '${resolvedFrom}' to live Patch ${POE2_PATCH} gem '${name}'.`;
  }

  const statLines: string[] = [];
  if (description) statLines.push(description);
  for (const qs of qualityStats) statLines.push(`Quality: ${qs}`);
  for (const aqs of altQualityStats) statLines.push(`Gemling Advanced Thaumaturgy: ${aqs}`);
  statLines.push(copyRule);
  if (spiritEnergyRule) statLines.push(spiritEnergyRule);
  if (warning) statLines.push(warning);

  const mech = row<Row>('SELECT * FROM skill_mechanics WHERE lower(name) = lower(?) ORDER BY skill_id ASC LIMIT 1', name);
  const m = mech ? rowToSkillMechanics(mech) : null;

  return {
    id: str(primary['id']),
    name,
    zh: zhTwName(name, ['skill']),
    gem_kind: gemKind,
    support_tier: supportTier,
    max_copies_per_char: maxCopies,
    spirit_cost: (m?.spirit_res_l20 || m?.spirit_res_l1) ?? null,
    description,
    tags,
    stat_lines: statLines,
    color,
    req_weights: reqWeights,
    tier_variants: tierVariants,
    quality_stats: qualityStats,
    alt_quality_stats: altQualityStats,
    cast_time: m?.cast_time ?? null,
    crit_chance: m?.crit_chance ?? null,
    cooldown: m?.cooldown ?? null,
    mana_cost_l1: m?.mana_cost_l1 ?? null,
    mana_cost_l20: m?.mana_cost_l20 ?? null,
    spirit_reservation_l1: m?.spirit_res_l1 ?? null,
    spirit_reservation_l20: m?.spirit_res_l20 ?? null,
    skill_types: m?.skill_types ?? [],
    stat_sets: m?.stat_sets ?? [],
    copy_limit_rule: copyRule,
    spirit_energy_rule: spiritEnergyRule,
    recommended_supports: recommendedNames.slice(0, 12),
    compatible_gems: compatible.slice(0, 10),
    resolved_from: resolvedFrom,
    warning,
  };
}

const gemSiblings = (name: unknown): Row[] => rows<Row>('SELECT * FROM gems WHERE name = ? AND is_live_poe2 = 1', str(name));

/** Inspect an active / Spirit / Meta / tiered support / Lineage gem by English, Chinese or metadata id. */
export function inspectGem(nameOrId: string): GemInspection {
  const origRaw = nameOrId.trim();
  let q = translateZhQuery(origRaw);
  if (q === origRaw && containsCjk(origRaw)) {
    const cands = resolveFuzzyZhCandidates(origRaw, 'skill');
    if (cands.length === 1) q = cands[0]![1];
    else if (cands.length > 1) {
      const opts = cands.slice(0, 5).map(([zh, en]) => `${zh} (${en})`).join(', ');
      throw new KnowledgeLookupError(`Ambiguous Chinese skill abbreviation '${origRaw}'; matches: ${opts}.`);
    }
  }
  if (!q) throw new KnowledgeLookupError('Gem query cannot be empty.');
  const qNorm = q.replace(/’/g, "'");

  const byId = rows<Row>('SELECT * FROM gems WHERE lower(id) = lower(?) AND is_live_poe2 = 1', qNorm);
  if (byId.length) {
    const sib = gemSiblings(byId[0]!['name']);
    const resFrom = origRaw.toLowerCase() !== str(byId[0]!['name']).toLowerCase() ? origRaw : null;
    return mergeGemRows(sib.length ? sib : byId, resFrom);
  }
  const strippedSup = qNorm.replace(/\s+support$/i, '').trim();
  for (const cand of [qNorm, strippedSup]) {
    const byName = rows<Row>('SELECT * FROM gems WHERE lower(name) = lower(?) AND is_live_poe2 = 1', cand);
    if (byName.length) {
      const resolved = origRaw.toLowerCase() !== str(byName[0]!['name']).toLowerCase() ? origRaw : null;
      return mergeGemRows(byName, resolved);
    }
  }
  for (const roman of ['I', 'II', 'III']) {
    const byTier = rows<Row>('SELECT * FROM gems WHERE lower(name) = lower(?) AND is_live_poe2 = 1', `${strippedSup} ${roman}`);
    if (byTier.length) return mergeGemRows(byTier, q);
  }
  const condensed = strippedSup.replace(/[^A-Za-z0-9]/g, '').toLowerCase();
  if (condensed) {
    const idMatches = rows<Row>(
      `SELECT * FROM gems
       WHERE is_live_poe2 = 1 AND (lower(id) LIKE ? OR lower(id) LIKE ? OR lower(id) LIKE ?)
       ORDER BY COALESCE(support_tier, 99) ASC, length(id) ASC
       LIMIT 6`,
      `%/supportgem${condensed}`, `%/skillgem${condensed}`, `%/skillgem${condensed}support`,
    );
    if (idMatches.length) {
      const sib = gemSiblings(idMatches[0]!['name']);
      return mergeGemRows(sib.length ? sib : idMatches, q);
    }
  }
  const fuzzy = rows<Row>(
    `SELECT * FROM gems
     WHERE is_live_poe2 = 1 AND lower(name) LIKE lower(?)
     ORDER BY length(name) ASC, name ASC
     LIMIT 6`,
    `%${strippedSup}%`,
  );
  if (fuzzy.length) {
    const sib = gemSiblings(fuzzy[0]!['name']);
    return mergeGemRows(sib.length ? sib : fuzzy, q);
  }
  throw new KnowledgeLookupError(`No live PoE2 ${POE2_PATCH} gem found matching '${nameOrId}'.`);
}

// ---- base items -----------------------------------------------------------------------------

export interface TopAffixSummary {
  mod_id: string;
  mod_type: string;
  family_id: string;
  affix_side: string;
  affix_name: string;
  display_tier: number;
  required_level: number;
  weight: number;
  stat_text: string;
}

export interface BaseItemInspection {
  id: string;
  name: string;
  zh: string | null;
  item_class: string;
  poe2db_slug: string | null;
  drop_level: number;
  max_prefixes: number;
  max_suffixes: number;
  tags: string[];
  implicits: string[];
  properties: Record<string, unknown>;
  is_live_poe2: boolean;
  found: boolean;
  ilvl: number;
  is_poe1_base_trap: boolean;
  is_stale_prefix_trap: boolean;
  warning: string | null;
  suggested_bases: string[];
  matching_bases: string[];
  top_prefixes: TopAffixSummary[];
  top_suffixes: TopAffixSummary[];
}

/** Best (display tier 1, else best available per mod type) affixes rollable at `ilvl` on a base group. */
export function topAffixesForSlug(slug: string | null, ilvl: number, side: string, limit = 10): TopAffixSummary[] {
  if (!slug) return [];
  const cols = 'mod_id, mod_type, family_id, affix_side, affix_name, display_tier, required_level, weight, stat_text';
  let list = rows<TopAffixSummary>(
    `SELECT ${cols} FROM mod_tiers
     WHERE base_group_slug = ? AND source_pool = 'normal' AND affix_side = ? AND display_tier = 1 AND required_level <= ?
     ORDER BY required_level DESC, weight ASC, mod_type ASC`,
    slug, side, ilvl,
  );
  if (!list.length) {
    const all = rows<TopAffixSummary>(
      `SELECT ${cols} FROM mod_tiers
       WHERE base_group_slug = ? AND source_pool = 'normal' AND affix_side = ? AND required_level <= ?
       ORDER BY display_tier ASC, required_level DESC, weight ASC`,
      slug, side, ilvl,
    );
    const seen = new Set<string>();
    list = all.filter(r => (seen.has(r.mod_type) ? false : (seen.add(r.mod_type), true)));
  }
  return list.slice(0, limit).map(r => ({
    mod_id: str(r.mod_id), mod_type: str(r.mod_type), family_id: str(r.family_id), affix_side: str(r.affix_side),
    affix_name: str(r.affix_name), display_tier: Number(r.display_tier), required_level: Number(r.required_level),
    weight: Number(r.weight), stat_text: str(r.stat_text),
  }));
}

export function topLiveBasesForSlug(slug: string, limit = 6): string[] {
  return rows<{ name: string }>(
    `SELECT DISTINCT name, drop_level FROM base_items
     WHERE poe2db_slug = ? AND is_live_poe2 = 1 AND name NOT LIKE 'Runeforged %' AND name NOT LIKE 'Runemastered %'
     ORDER BY drop_level DESC, name ASC
     LIMIT ?`,
    slug, limit,
  ).map(r => r.name);
}

const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function inferSlugFromName(name: string): [string, string | null] {
  const low = name.toLowerCase().trim();
  const trap = POE1_BASE_TRAP_MAP[low];
  if (trap) return [trap[0], trap[1]];
  for (const [noun, ic, slug] of BASE_NOUN_SLUG_HINTS) {
    if (new RegExp(`\\b${escapeRe(noun)}\\b`).test(low)) return [ic, slug];
  }
  return ['Unknown', null];
}

const slugify = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');

function emptyBase(partial: Partial<BaseItemInspection> & { id: string; name: string; item_class: string; ilvl: number }): BaseItemInspection {
  return {
    zh: null, poe2db_slug: null, drop_level: 1, max_prefixes: 3, max_suffixes: 3, tags: [], implicits: [], properties: {},
    is_live_poe2: false, found: false, is_poe1_base_trap: false, is_stale_prefix_trap: false, warning: null,
    suggested_bases: [], matching_bases: [], top_prefixes: [], top_suffixes: [], ...partial,
  };
}

function rowToBaseInspection(r: Row, ilvl: number, matchingBases: string[] = [], warning: string | null = null): BaseItemInspection {
  const slug = r['poe2db_slug'] ? str(r['poe2db_slug']) : null;
  const name = str(r['name']);
  return {
    id: str(r['id']),
    name,
    zh: zhTwName(name, ['base_item']),
    item_class: str(r['item_class']),
    poe2db_slug: slug,
    drop_level: Number(r['drop_level']),
    max_prefixes: Number(r['max_prefixes']),
    max_suffixes: Number(r['max_suffixes']),
    tags: json<string[]>(r['tags_json'], []),
    implicits: json<string[]>(r['implicits_json'], []),
    properties: json<Record<string, unknown>>(r['properties_json'], {}),
    is_live_poe2: Boolean(r['is_live_poe2']),
    found: true,
    ilvl,
    is_poe1_base_trap: false,
    is_stale_prefix_trap: false,
    warning,
    suggested_bases: [],
    matching_bases: matchingBases,
    top_prefixes: topAffixesForSlug(slug, ilvl, 'prefix'),
    top_suffixes: topAffixesForSlug(slug, ilvl, 'suffix'),
  };
}

const title = (s: string): string => s.replace(/\w\S*/g, w => w[0]!.toUpperCase() + w.slice(1).toLowerCase());

/** Inspect a base by name / id / poe2db slug / item class, with the T1 affixes available at `ilvl`.
 * Flags PoE1-only bases and removed 'Expert'/'Advanced' prefixes with live suggestions. */
export function inspectBaseItem(nameOrSlug: string, ilvl = 82): BaseItemInspection {
  const q = translateZhQuery(nameOrSlug.trim());
  if (!q) throw new KnowledgeLookupError('Base item name or poe2db_slug cannot be empty.');

  const stale = STALE_BASE_PREFIX_RE.exec(q);
  if (stale) {
    const stalePrefix = stale[1]!;
    const stripped = stale[2]!.trim();
    const baseRow = row<Row>(
      `SELECT * FROM base_items WHERE lower(name) = lower(?) ORDER BY is_live_poe2 DESC, drop_level DESC LIMIT 1`,
      stripped,
    );
    let ic: string;
    let slug: string | null;
    if (baseRow) { ic = str(baseRow['item_class']); slug = baseRow['poe2db_slug'] ? str(baseRow['poe2db_slug']) : null; }
    else [ic, slug] = inferSlugFromName(stripped);
    const suggestions: string[] = [];
    if (stripped.toLowerCase() === 'dualstring bow') suggestions.push('Gemini Bow');
    if (slug) for (const c of topLiveBasesForSlug(slug, 6)) if (!suggestions.includes(c)) suggestions.push(c);
    if (baseRow && baseRow['is_live_poe2']) { const b = str(baseRow['name']); if (!suggestions.includes(b)) suggestions.push(b); }
    const sugText = suggestions.length ? suggestions.slice(0, 5).join(', ') : 'query live base_items';
    return emptyBase({
      id: `stale_0_1_prefix:${slugify(q)}`,
      name: q,
      item_class: ic,
      poe2db_slug: slug,
      drop_level: baseRow ? Number(baseRow['drop_level']) : 1,
      ilvl,
      is_stale_prefix_trap: true,
      warning: `STALE 0.1 BASE TRAP: PoE2 removed '${title(stalePrefix)} ' prefixes from endgame bases after Patch 0.1 ('${q}' does not exist in Patch ${POE2_PATCH}). Suggested live PoE2 ${POE2_PATCH} ${ic} bases: ${sugText}.`,
      suggested_bases: suggestions.slice(0, 6),
      top_prefixes: topAffixesForSlug(slug, ilvl, 'prefix'),
      top_suffixes: topAffixesForSlug(slug, ilvl, 'suffix'),
    });
  }

  const exact = row<Row>(
    `SELECT * FROM base_items WHERE lower(name) = lower(?) OR lower(id) = lower(?) ORDER BY is_live_poe2 DESC, drop_level DESC LIMIT 1`,
    q, q,
  );
  if (exact) {
    const removed = row<Row>('SELECT is_active_drop_in_patch FROM crafting_levers WHERE lower(name) = lower(?) AND is_active_drop_in_patch = 0', q);
    const live = Boolean(exact['is_live_poe2']) && !removed;
    let warn: string | null = null;
    if (removed) warn = `REMOVED/LEGACY LEVER: '${str(exact['name'])}' was removed from active drop pools in PoE2 ${POE2_PATCH} (legacy Standard copies only).`;
    else if (!live) warn = `'${str(exact['name'])}' exists in client files but is NOT live on PoE2 ${POE2_PATCH} trade.`;
    const res = rowToBaseInspection(exact, ilvl, [], warn);
    res.is_live_poe2 = live;
    return res;
  }

  const slugRows = rows<Row>(
    `SELECT * FROM base_items
     WHERE (lower(poe2db_slug) = lower(?) OR lower(item_class) = lower(?)) AND is_live_poe2 = 1
     ORDER BY (name LIKE 'Runeforged %' OR name LIKE 'Runemastered %') ASC, drop_level DESC, name ASC
     LIMIT 10`,
    q.replace(/ /g, '_'), q,
  );
  if (slugRows.length) {
    const matching = [...new Set(slugRows.map(r => str(r['name'])))];
    return rowToBaseInspection(slugRows[0]!, ilvl, matching.slice(0, 8));
  }

  const qLow = q.toLowerCase();
  const trap = POE1_BASE_TRAP_MAP[qLow];
  if (trap) {
    const [ic, slug, note] = trap;
    const suggestions = topLiveBasesForSlug(slug, 6);
    return emptyBase({
      id: `poe1_invalid:${slugify(qLow)}`,
      name: q,
      item_class: ic,
      poe2db_slug: slug,
      ilvl,
      is_poe1_base_trap: true,
      warning: `POE1 BASE TRAP: '${q}' (${note}) does NOT exist in Path of Exile 2 Patch ${POE2_PATCH}. Real live PoE2 ${ic} endgame bases: ${suggestions.slice(0, 5).join(', ')}.`,
      suggested_bases: suggestions,
      top_prefixes: topAffixesForSlug(slug, ilvl, 'prefix'),
      top_suffixes: topAffixesForSlug(slug, ilvl, 'suffix'),
    });
  }

  const sub = row<Row>(
    `SELECT * FROM base_items
     WHERE is_live_poe2 = 1 AND lower(name) LIKE lower(?)
     ORDER BY (name LIKE 'Runeforged %' OR name LIKE 'Runemastered %') ASC, drop_level DESC, length(name) ASC
     LIMIT 1`,
    `%${q}%`,
  );
  if (sub) return rowToBaseInspection(sub, ilvl);

  const [ic, slug] = inferSlugFromName(q);
  const suggestions = slug ? topLiveBasesForSlug(slug, 6) : [];
  const sugClause = suggestions.length ? ` Suggested live PoE2 ${POE2_PATCH} ${ic} bases: ${suggestions.slice(0, 5).join(', ')}.` : '';
  return emptyBase({
    id: `unknown_base:${slugify(qLow)}`,
    name: q,
    item_class: ic,
    poe2db_slug: slug,
    ilvl,
    is_poe1_base_trap: slug !== null,
    warning: `'${q}' is not a valid Path of Exile 2 Patch ${POE2_PATCH} base item.${sugClause}`,
    suggested_bases: suggestions,
    top_prefixes: topAffixesForSlug(slug, ilvl, 'prefix'),
    top_suffixes: topAffixesForSlug(slug, ilvl, 'suffix'),
  });
}

// ---- uniques ------------------------------------------------------------------------------

export interface UniqueInspection {
  id: string;
  name: string;
  zh: string | null;
  base_type: string;
  base_type_zh: string | null;
  item_class: string | null;
  is_chanceable: boolean | null;
  implicits: string[];
  explicits: string[];
  price_exalted: number | null;
  slot_category: string;
  req_level: number | null;
  is_live_poe2: boolean;
  has_variants: boolean;
}

export function inspectUnique(name: string): UniqueInspection {
  const q = translateZhQuery(name.trim());
  if (!q) throw new KnowledgeLookupError('Unique item name cannot be empty.');
  const qNorm = q.replace(/’/g, "'");
  let r = row<Row>('SELECT * FROM uniques WHERE lower(name) = lower(?) OR lower(id) = lower(?) ORDER BY is_live_poe2 DESC LIMIT 1', qNorm, qNorm);
  if (!r) r = row<Row>('SELECT * FROM uniques WHERE lower(name) LIKE lower(?) ORDER BY is_live_poe2 DESC, length(name) ASC, name ASC LIMIT 1', `%${qNorm}%`);
  if (!r) {
    const expr = sanitizeFts5Query(qNorm, 'AND');
    if (expr) {
      const qTokens = extractQueryTokens(qNorm).map(t => t.toLowerCase()).filter(t => !isStopword(t) && t.length >= 3);
      const hits = rows<{ doc_id: string; title: string }>(
        `SELECT doc_id, title FROM knowledge_fts
         WHERE knowledge_fts MATCH ? AND doc_type = 'unique'
         ORDER BY bm25(knowledge_fts, 0.0, 0.0, 10.0, 2.0, 1.0) ASC
         LIMIT 5`,
        `title : (${expr})`,
      );
      for (const hit of hits) {
        const tl = hit.title.toLowerCase();
        if (!qTokens.length || qTokens.every(t => tl.includes(t))) {
          r = row<Row>('SELECT * FROM uniques WHERE id = ?', hit.doc_id);
          if (r) break;
        }
      }
    }
  }
  if (!r) throw new KnowledgeLookupError(`No PoE2 ${POE2_PATCH} unique item found matching '${name}'.`);
  const baseType = str(r['base_type']);
  const baseRow = row<Row>('SELECT item_class, is_live_poe2 FROM base_items WHERE lower(name) = lower(?) LIMIT 1', baseType);
  const [explicits, hasVariants] = cleanUniqueLines(json<string[]>(r['explicits_json'], []));
  const uname = str(r['name']);
  return {
    id: str(r['id']),
    name: uname,
    zh: zhTwName(uname, ['unique']),
    base_type: baseType,
    base_type_zh: zhTwName(baseType, ['base_item']),
    item_class: baseRow ? str(baseRow['item_class']) : str(r['slot_category']),
    is_chanceable: null,
    implicits: json<string[]>(r['implicits_json'], []),
    explicits,
    price_exalted: null,
    slot_category: str(r['slot_category']),
    req_level: intOrNull(r['req_level']),
    is_live_poe2: Boolean(r['is_live_poe2']),
    has_variants: hasVariants,
  };
}

// ---- augments (runes, soul cores, idols) -------------------------------------------------------

export interface AugmentSummary {
  id: string;
  name: string;
  zh: string | null;
  augment_type: string;
  required_level: number;
  limit_count: number | null;
  limit_id: string | null;
  is_ancient_augment: boolean;
  is_socket_bound: boolean;
  can_overwrite_in_socket: boolean;
  socket_rules: Record<string, boolean>;
  slot_effects: Record<string, string[]>;
  shaman_bonded_effects: Record<string, string[]>;
  description: string;
  is_live_poe2: boolean;
}

export function rowToAugment(r: Row): AugmentSummary {
  const bound = Boolean(r['is_socket_bound']);
  const limitId = r['limit_id'] ? str(r['limit_id']) : null;
  const name = str(r['name']);
  return {
    id: str(r['id']),
    name,
    zh: zhTwName(name, ['base_item', 'currency']),
    augment_type: str(r['augment_type']),
    required_level: Number(r['required_level']),
    limit_count: intOrNull(r['limit_count']),
    limit_id: limitId,
    is_ancient_augment: r['is_ancient_augment'] !== undefined ? Boolean(r['is_ancient_augment']) : limitId === 'AncientAugment',
    is_socket_bound: bound,
    can_overwrite_in_socket: !bound,
    socket_rules: json<Record<string, boolean>>(r['socket_rules_json'], {}),
    slot_effects: json<Record<string, string[]>>(r['slot_effects_json'], {}),
    shaman_bonded_effects: json<Record<string, string[]>>(r['bonded_effects_json'], {}),
    description: str(r['description']),
    is_live_poe2: Boolean(r['is_live_poe2']),
  };
}

export function inspectAugment(query: string, limit = 8): AugmentSummary[] {
  const rawQ = query.trim();
  const q = translateZhQuery(rawQ);
  if (!q || limit <= 0) return [];
  const qNorm = q.replace(/’/g, "'");
  const qLow = qNorm.toLowerCase();

  if (['ancient', 'ancient augment', 'ancient augments', 'ancientaugment', 'limit: 1 ancient'].includes(qLow) || ['远古增幅', '遠古增幅', '远古增幅器', '遠古增幅器'].includes(rawQ)) {
    return rows<Row>('SELECT * FROM augments WHERE is_ancient_augment = 1 AND is_live_poe2 = 1 ORDER BY augment_type ASC, name ASC LIMIT ?', limit).map(rowToAugment);
  }
  if (['shaman', 'bonded', 'shaman bonded'].includes(qLow)) {
    return rows<Row>("SELECT * FROM augments WHERE bonded_effects_json != '{}' AND is_live_poe2 = 1 ORDER BY augment_type ASC, required_level DESC, name ASC LIMIT ?", limit).map(rowToAugment);
  }
  if (['socket-bound', 'socket bound', 'socket_bound'].includes(qLow)) {
    return rows<Row>('SELECT * FROM augments WHERE is_socket_bound = 1 ORDER BY required_level DESC, name ASC LIMIT ?', limit).map(rowToAugment);
  }

  const scored = new Map<string, number>();
  const nameRows = rows<{ id: string; name: string }>(
    `SELECT id, name, augment_type FROM augments
     WHERE is_live_poe2 = 1 AND name NOT LIKE '[DNT%'
       AND (lower(name) = lower(?) OR lower(name) LIKE lower(?) OR lower(augment_type) = lower(?))
     ORDER BY length(name) ASC
     LIMIT ?`,
    qNorm, `%${qNorm}%`, qNorm.replace(/s+$/, ''), Math.max(limit * 2, 16),
  );
  for (const r of nameRows) {
    const nl = r.name.toLowerCase();
    scored.set(r.id, nl === qLow ? 50 : nl.startsWith(qLow) ? 25 : 15);
  }
  for (const [op, bonus] of [['AND', 12], ['OR', 4]] as const) {
    const expr = sanitizeFts5Query(qNorm, op);
    if (!expr || (op === 'OR' && scored.size >= limit)) continue;
    const hits = rows<{ doc_id: string; rscore: number }>(
      `SELECT doc_id, bm25(knowledge_fts, 0.0, 0.0, 10.0, 2.0, 1.0) AS rscore
       FROM knowledge_fts WHERE knowledge_fts MATCH ? AND doc_type = 'augment'
       ORDER BY rscore ASC LIMIT ?`,
      expr, Math.max(limit * 2, 16),
    );
    for (const h of hits) {
      const pts = Math.max(0.5, -Number(h.rscore)) + bonus;
      if (pts > (scored.get(h.doc_id) ?? 0)) scored.set(h.doc_id, pts);
    }
  }
  const ordered = [...scored.keys()].sort((a, b) => scored.get(b)! - scored.get(a)!);
  const out: AugmentSummary[] = [];
  for (const id of ordered) {
    const r = row<Row>("SELECT * FROM augments WHERE id = ? AND is_live_poe2 = 1 AND name NOT LIKE '[DNT%'", id);
    if (r) { out.push(rowToAugment(r)); if (out.length >= limit) break; }
  }
  return out;
}

// ---- runeforge ----------------------------------------------------------------------------

export interface RuneforgeRecipeSummary {
  recipe_id: string;
  category: string;
  output_item: string;
  output_item_zh: string | null;
  source_base: string | null;
  rune_sequence_ids: number[];
  result_implicits: string[];
  result_properties: Record<string, unknown>;
}

export function rowToRuneforge(r: Row): RuneforgeRecipeSummary {
  const inp = json<{ source_base?: string | null; rune_sequence_ids?: unknown[]; target_metadata_id?: string | null }>(r['inputs_json'], {});
  let implicits: string[] = [];
  let props: Record<string, unknown> = {};
  if (inp.target_metadata_id) {
    const b = row<Row>('SELECT implicits_json, properties_json FROM base_items WHERE id = ?', inp.target_metadata_id);
    if (b) { implicits = json<string[]>(b['implicits_json'], []); props = json<Record<string, unknown>>(b['properties_json'], {}); }
  }
  const out = str(r['output_item']);
  return {
    recipe_id: str(r['recipe_id']),
    category: str(r['category']),
    output_item: out,
    output_item_zh: zhTwName(out, ['unique', 'base_item', 'currency']),
    source_base: inp.source_base ?? null,
    rune_sequence_ids: (inp.rune_sequence_ids ?? []).map(x => Math.trunc(Number(x))),
    result_implicits: implicits,
    result_properties: props,
  };
}

export function searchRuneforge(query: string, limit = 12): RuneforgeRecipeSummary[] {
  const q = translateZhQuery(query.trim());
  if (!q || limit <= 0) return [];
  const qLow = q.toLowerCase();
  if (['remnant', 'remnants', 'kalguuran', 'kalguuran remnant'].includes(qLow)) {
    return rows<Row>("SELECT * FROM runeforge_recipes WHERE category = 'kalguuran_remnant_recipe' ORDER BY output_item ASC, recipe_id ASC LIMIT ?", limit).map(rowToRuneforge);
  }
  if (['verisium', 'anvil', 'verisium anvil', 'runeforged', 'runemastered'].includes(qLow)) {
    const like = qLow === 'runeforged' || qLow === 'runemastered' ? `${title(qLow)}%` : '%';
    return rows<Row>("SELECT * FROM runeforge_recipes WHERE category = 'verisium_base_transform' AND output_item LIKE ? ORDER BY output_item ASC, recipe_id ASC LIMIT ?", like, limit).map(rowToRuneforge);
  }
  const noise = new Set(['alloy', 'remnant', 'verisium', 'anvil', 'recipe', 'recipes']);
  const cleaned = extractQueryTokens(q).map(t => t.toLowerCase()).filter(t => !noise.has(t) && !isStopword(t));
  const probe = cleaned.length ? cleaned : extractQueryTokens(q).map(t => t.toLowerCase());
  if (!probe.length) return [];
  const terms = probe.slice(0, 4);
  const clauses = terms.map(() => '(lower(output_item) LIKE ? OR lower(inputs_json) LIKE ? OR lower(category) LIKE ?)').join(' AND ');
  const params: string[] = [];
  for (const t of terms) params.push(`%${t}%`, `%${t}%`, `%${t}%`);
  return rows<Row>(
    `SELECT * FROM runeforge_recipes WHERE ${clauses}
     ORDER BY CASE WHEN lower(output_item) = ? THEN 0 WHEN lower(output_item) LIKE ? THEN 1 ELSE 2 END, output_item ASC, recipe_id ASC
     LIMIT ?`,
    ...params, probe[0]!, `${probe[0]}%`, limit,
  ).map(rowToRuneforge);
}
