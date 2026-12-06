// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
// KnowledgeService.search + record hydration from poe2brain knowledge/service.py: FTS5 (bm25) over
// knowledge_fts, CJK trigram FTS over knowledge_cjk_fts, exact/prefix name boosts across the
// tables, runeforge recipes, "+N" mod tiers and class/ascendancy matches.
import { json, row, rows } from '../db.ts';
import { ASCENDANCY_SHORTHAND_ALIASES } from './data.ts';
import { mergeGemRows, rowToRuneforge } from './inspectors.ts';
import { metaIndex } from './meta.ts';
import {
  cleanUniqueLines, extractQueryTokens, isStopword, PLUS_LEVEL_RE, POE2_PATCH, resolveCategoryFilter,
  round, sanitizeFts5Query, stripPossessive, touchesMechanics, truncateText, zhForDoc,
} from './text.ts';
import { containsCjk, requireTextForSocketQuery, toSimplified, translateZhQuery, zhTwName } from './zh.ts';

type Row = Record<string, unknown>;
const str = (v: unknown): string => (v === null || v === undefined ? '' : String(v));

export interface KnowledgeRecord {
  id: string;
  kind: string;
  title: string;
  /** Taiwan-server (Traditional Chinese) name of the record, when known. */
  zh: string | null;
  summary: string;
  category: string | null;
  patch: string;
  score: number | null;
  source_ref: string | null;
  metadata: Record<string, unknown>;
}

const rec = (r: Omit<KnowledgeRecord, 'patch' | 'zh' | 'source_ref' | 'metadata'> & Partial<KnowledgeRecord>): KnowledgeRecord => ({
  patch: POE2_PATCH, zh: null, source_ref: null, metadata: {}, ...r,
});

function lookupLocales(en: string, categories: readonly string[]): Record<string, string> {
  const ph = categories.map(() => '?').join(',');
  const out: Record<string, string> = {};
  for (const r of rows<{ locale: string; zh_name: string }>(
    `SELECT locale, zh_name FROM entity_names WHERE en_name = ? AND category IN (${ph}) AND locale IN ('zh-CN', 'zh-TW')`,
    en, ...categories,
  )) if (!(r.locale in out) && r.zh_name) out[r.locale] = r.zh_name;
  return out;
}

const LOCALE_CATS: Record<string, readonly string[]> = {
  gem: ['skill'], unique: ['unique'], base_item: ['base_item'], ascendancy: ['ascendancy'],
  class: ['class'], passive: ['passive'], keyword: ['passive', 'skill', 'ascendancy', 'unique'],
};

function attachLocalizedNames(r: KnowledgeRecord): void {
  const cats = LOCALE_CATS[r.kind];
  if (cats && !('locales' in r.metadata)) {
    const loc = lookupLocales(r.title, cats);
    if (Object.keys(loc).length) r.metadata['locales'] = loc;
  }
  if (r.zh === null) {
    const loc = r.metadata['locales'] as Record<string, string> | undefined;
    r.zh = loc?.['zh-TW'] ?? (cats ? zhTwName(r.title, cats) : null) ?? zhForDoc(r.kind, r.id);
  }
}

function safeMeta(): ReturnType<typeof metaIndex> | null {
  try { return metaIndex(); } catch { return null; }
}

function hydrateRecord(docType: string, docId: string, score: number): KnowledgeRecord | null {
  if (docType === 'passive') {
    const locales = lookupLocales(docId, ['passive']);
    if (!Object.keys(locales).length) return null;
    const parts = Object.keys(locales).sort().map(l => `${l}: ${locales[l]}`);
    return rec({ id: docId, kind: 'passive', title: docId, summary: `Passive Tree Node — ${parts.join(' | ')}`, category: 'passive', score, source_ref: 'entity_names[passive]', metadata: { locales } });
  }
  if (docType === 'mechanic_fact') {
    const r = row<Row>('SELECT * FROM mechanics_facts WHERE slug = ?', docId);
    if (!r) return null;
    const formula = r['formula_expr'] ? ` | Formula: ${str(r['formula_expr'])}` : '';
    return rec({
      id: str(r['slug']), kind: 'mechanic_fact', title: str(r['title']),
      summary: truncateText(`LIVE 0.5.5: ${str(r['poe2_live_rule'])}${formula} | AVOID TRAP: ${str(r['poe1_or_stale_trap'])}`, 380),
      category: str(r['category']), patch: str(r['patch_verified']), score, source_ref: str(r['source_ref']),
      metadata: { poe1_trap: str(r['poe1_or_stale_trap']), formula_expr: r['formula_expr'] ?? null },
    });
  }
  if (docType === 'keyword') {
    const r = row<Row>('SELECT * FROM keywords WHERE id = ?', docId);
    if (!r) return null;
    return rec({ id: str(r['id']), kind: 'keyword', title: str(r['term']), summary: truncateText(str(r['definition_clean']), 280), category: str(r['category']), score, source_ref: `GGG KeywordPopups[${str(r['id'])}]`, zh: zhForDoc('keyword', str(r['id'])) });
  }
  if (docType === 'gem') {
    const r = row<Row>('SELECT * FROM gems WHERE id = ?', docId);
    if (!r) return null;
    const sib = rows<Row>('SELECT * FROM gems WHERE name = ? AND is_live_poe2 = 1', str(r['name']));
    const m = mergeGemRows(sib.length ? sib : [r]);
    const copyNote = m.max_copies_per_char === 1 ? 'max 1/char (Lineage)' : m.gem_kind === 'support' ? 'unlimited copies across skills (0.3+)' : m.gem_kind;
    const tierNote = m.support_tier ? `, Tier ${m.support_tier}` : '';
    return rec({
      id: m.id, kind: 'gem', title: m.name, summary: `${m.gem_kind}${tierNote} (${copyNote}) | tags: ${m.tags.slice(0, 6).join(', ') || 'none'}`,
      category: m.gem_kind, score, metadata: { gem_kind: m.gem_kind, support_tier: m.support_tier, max_copies_per_char: m.max_copies_per_char },
    });
  }
  if (docType === 'unique') {
    const r = row<Row>('SELECT * FROM uniques WHERE id = ?', docId);
    if (!r) return null;
    const [exps] = cleanUniqueLines(json<string[]>(r['explicits_json'], []));
    const imps = json<string[]>(r['implicits_json'], []);
    return rec({
      id: str(r['id']), kind: 'unique', title: str(r['name']),
      summary: truncateText(`${str(r['base_type'])} (${str(r['slot_category'])}): ` + [...imps, ...exps.slice(0, 4)].join('; '), 280),
      category: str(r['slot_category']), score, metadata: { base_type: str(r['base_type']), is_live_poe2: Boolean(r['is_live_poe2']) },
    });
  }
  if (docType === 'base_item') {
    const r = row<Row>('SELECT * FROM base_items WHERE id = ? AND is_live_poe2 = 1', docId);
    if (!r) return null;
    const imps = json<string[]>(r['implicits_json'], []);
    const impStr = imps.length ? ` | implicit: ${imps.join('; ')}` : '';
    return rec({
      id: str(r['id']), kind: 'base_item', title: str(r['name']),
      summary: `${str(r['item_class'])} (drop lvl ${str(r['drop_level'])}, slug=${r['poe2db_slug'] === null ? 'None' : str(r['poe2db_slug'])})${impStr}`,
      category: str(r['item_class']), score, metadata: { poe2db_slug: r['poe2db_slug'] ?? null, drop_level: Number(r['drop_level']) },
    });
  }
  if (docType === 'augment') {
    const r = row<Row>('SELECT * FROM augments WHERE id = ?', docId);
    if (!r) return null;
    const slots = json<Record<string, string[]>>(r['slot_effects_json'], {});
    const bonded = json<Record<string, string[]>>(r['bonded_effects_json'], {});
    const preview = Object.entries(slots).slice(0, 3).map(([k, v]) => `${k}: ${v.join(', ')}`).join('; ');
    const ancient = Boolean(r['is_ancient_augment']);
    const limitId = r['limit_id'] ? str(r['limit_id']) : null;
    const notes = `${ancient ? ' [Ancient Augment: Limit 1 global]' : ''}${r['is_socket_bound'] ? ' [Socket-bound]' : ''}${Object.keys(bonded).length ? ' [+Shaman Bonded]' : ''}`;
    return rec({
      id: str(r['id']), kind: 'augment', title: str(r['name']),
      summary: truncateText(`${str(r['augment_type'])} (lvl ${str(r['required_level'])})${notes}: ${preview}`, 280),
      category: str(r['augment_type']), score, zh: zhTwName(str(r['name']), ['base_item', 'currency']),
      metadata: { is_socket_bound: Boolean(r['is_socket_bound']), limit_count: r['limit_count'] ?? null, limit_id: limitId, is_ancient_augment: ancient },
    });
  }
  if (docType === 'crafting_lever') {
    const r = row<Row>('SELECT * FROM crafting_levers WHERE lever_id = ?', docId);
    if (!r) return null;
    const active = Boolean(r['is_active_drop_in_patch']);
    const badge = active ? 'ACTIVE 0.5.5' : 'REMOVED/LEGACY IN 0.5.5';
    const floor = r['min_mod_level_floor'] !== null ? `, min_mod_lvl=${str(r['min_mod_level_floor'])}` : '';
    const max = r['max_item_level'] !== null ? `, max_ilvl=${str(r['max_item_level'])}` : '';
    return rec({
      id: str(r['lever_id']), kind: 'crafting_lever', title: str(r['name']),
      summary: truncateText(`[${badge}] ${str(r['category'])} (${str(r['applies_to_rarities'])}${floor}${max}): ${str(r['description'])}`, 280),
      category: str(r['category']), score, zh: zhTwName(str(r['name']), ['currency', 'base_item']),
      metadata: { is_active_drop_in_patch: active, min_mod_level_floor: r['min_mod_level_floor'] ?? null, max_item_level: r['max_item_level'] ?? null },
    });
  }
  if (docType === 'runeforge_recipe') {
    const r = row<Row>('SELECT * FROM runeforge_recipes WHERE recipe_id = ?', docId);
    if (!r) return null;
    const rf = rowToRuneforge(r);
    const summary = rf.source_base
      ? `Verisium Anvil: ${rf.source_base} -> ${rf.output_item}${rf.result_implicits.length ? ` -> implicits: ${rf.result_implicits.join('; ')}` : ''}`
      : `Kalguuran Remnant (${rf.output_item}): rune sequence [${rf.rune_sequence_ids.join(', ')}]`;
    return rec({ id: rf.recipe_id, kind: 'runeforge_recipe', title: rf.output_item, summary: truncateText(summary, 260), category: rf.category, score, zh: rf.output_item_zh, metadata: { source_base: rf.source_base } });
  }
  if (docType === 'mod_tier') {
    const r = row<Row>('SELECT * FROM mod_tiers WHERE row_id = ?', docId);
    if (!r) return null;
    return rec({
      id: str(r['row_id']), kind: 'mod_tier', title: `${str(r['stat_text'])} (${str(r['base_group_slug'])})`,
      summary: `Tier ${str(r['display_tier'])} ${str(r['affix_side'])} on ${str(r['base_group_slug'])} (req ilvl ${str(r['required_level'])}, weight ${str(r['weight'])}, family=${str(r['family_id'])})`,
      category: 'crafting', score,
      metadata: { base_group_slug: str(r['base_group_slug']), display_tier: Number(r['display_tier']), required_level: Number(r['required_level']), weight: Number(r['weight']) },
    });
  }
  if (docType === 'spectre') {
    const r = row<Row>('SELECT * FROM spectres WHERE id = ?', docId);
    if (!r) return null;
    const locs = json<string[]>(r['spawn_locations_json'], []);
    const resists = json<Record<string, number>>(r['resists_json'], {});
    return rec({
      id: str(r['id']), kind: 'spectre', title: str(r['name']),
      summary: `${str(r['monster_category'])} Spectre/Companion — Spectre Spirit: ${r['spectre_spirit'] || 'N/A'}, Companion: ${r['companion_spirit_pct'] || 'N/A'}% | Life ${str(r['life_mult'])}x, Dmg ${str(r['damage_mult'])}x | Spawns: ${locs.slice(0, 3).join(', ') || 'Unknown'}`,
      category: str(r['monster_category']), score, source_ref: 'PoB2 Data/Spectres.lua',
      metadata: {
        spectre_spirit: r['spectre_spirit'] ?? null, companion_spirit_pct: r['companion_spirit_pct'] ?? null, life_mult: Number(r['life_mult']),
        damage_mult: Number(r['damage_mult']), attack_time: Number(r['attack_time']), move_speed: Number(r['move_speed']), resists, spawn_locations: locs,
      },
    });
  }
  if (docType === 'quest_reward') {
    const r = row<Row>('SELECT * FROM quest_rewards WHERE quest_key = ?', docId);
    if (!r) return null;
    return rec({
      id: str(r['quest_key']), kind: 'quest_reward', title: `${str(r['act_label'])}: ${str(r['area'])} (${str(r['source'])})`,
      summary: `Permanent Campaign Reward (${str(r['reward_kind'])}, Area Lv ${str(r['area_level'])}): ${str(r['stat_text'])}`,
      category: 'campaign', score, source_ref: 'PoB2 Data/QuestRewards.lua',
      metadata: {
        act: Number(r['act']), area: str(r['area']), area_level: Number(r['area_level']), source: str(r['source']),
        reward_kind: str(r['reward_kind']), options: json<unknown[]>(r['options_json'], []), quest_points: Number(r['quest_points']),
      },
    });
  }
  if (docType === 'ascendancy') {
    const meta = safeMeta();
    const d = meta?.ascDetailsByName.get(docId);
    if (!meta || !d) return null;
    return rec({
      id: d.internal_id || d.name, kind: 'ascendancy', title: d.name, zh: d.zh,
      summary: truncateText(`${d.class_name} Ascendancy (${d.notable_count} notables): ${d.archetype_summary} | Notables: ${d.notable_names.slice(0, 6).join(', ')}`, 320),
      category: d.class_name, score, source_ref: `PoB2 TreeData/${meta.tree.tree_version}`,
      metadata: { class_name: d.class_name, notable_count: d.notable_count, notable_names: d.notable_names, granted_skills: d.granted_skills, replaces_ascendancy: d.replaces_ascendancy },
    });
  }
  if (docType === 'class') {
    const meta = safeMeta();
    const c = meta?.classesByName.get(docId);
    if (!meta || !c) return null;
    const names = c.ascendancies.map(a => a.name);
    return rec({
      id: `class:${c.name.toLowerCase()}`, kind: 'class', title: c.name, zh: c.zh,
      summary: truncateText(`Playable PoE2 0.5.5 Class (Str ${c.base_str} / Dex ${c.base_dex} / Int ${c.base_int}) — ${c.ascendancy_count} Ascendancies: ${names.join(', ')}`, 280),
      category: 'class', score, source_ref: `PoB2 TreeData/${meta.tree.tree_version}`, metadata: { class_id: c.class_id, ascendancies: names },
    });
  }
  return null;
}

const FTS_SQL = (where: string): string => `
  SELECT doc_type, doc_id, title, category, bm25(knowledge_fts, 0.0, 0.0, 10.0, 2.5, 1.0) AS rank_score
  FROM knowledge_fts WHERE ${where} ORDER BY rank_score ASC LIMIT ?`;

/** FTS5 + exact search across mechanics, keywords, gems, uniques, bases, augments, levers,
 * runeforge recipes, mod tiers, spectres, quest rewards, passives, classes and ascendancies.
 * Accepts English, Simplified or Traditional Chinese. */
export function searchKnowledge(query: string, category: string | null = null, limit = 12): KnowledgeRecord[] {
  if (limit <= 0) return [];
  requireTextForSocketQuery(query, true);
  const translated = translateZhQuery(query);
  const qRaw = translated.trim();
  if (!qRaw) return [];

  const tokens = extractQueryTokens(qRaw);
  const andExpr = sanitizeFts5Query(qRaw, 'AND');
  const orExpr = sanitizeFts5Query(qRaw, 'OR');
  const hasCjk = /[㐀-鿿]/.test(translated);
  if (!andExpr && !orExpr && !hasCjk) return [];

  const [docTypeFilter, subcatFilter] = resolveCategoryFilter(category);
  const mechQuery = touchesMechanics(qRaw, tokens);
  const qNorm = stripPossessive(qRaw.replace(/’/g, "'")).trim().toLowerCase();

  const scored = new Map<string, [number, string, string, string, string]>(); // key -> [pts, title, cat, dtype, did]
  const key = (dt: string, id: string): string => `${dt}\u0000${id}`;
  const recordHit = (dt: string, id: string, title: string, cat: string, pts: number): void => {
    if (docTypeFilter && dt !== docTypeFilter) return;
    if (subcatFilter && cat.toLowerCase() !== subcatFilter && dt !== subcatFilter) return;
    const k = key(dt, id);
    const prev = scored.get(k);
    if (!prev || pts > prev[0]) scored.set(k, [pts, title, cat, dt, id]);
  };

  if (!['runeforge_recipe', 'ascendancy', 'class'].includes(docTypeFilter ?? '')) {
    const where = ['knowledge_fts MATCH ?'];
    const params: Array<string | number> = [];
    if (docTypeFilter) { where.push('doc_type = ?'); params.push(docTypeFilter); }
    if (subcatFilter) { where.push('lower(category) = ?'); params.push(subcatFilter); }
    const cap = Math.max(limit * 4, 32);
    if (andExpr) {
      for (const r of rows<{ doc_type: string; doc_id: string; title: string; category: string; rank_score: number }>(FTS_SQL(where.join(' AND ')), andExpr, ...params, cap)) {
        recordHit(r.doc_type, r.doc_id, r.title, r.category, Math.max(0.5, -Number(r.rank_score)) + 12);
      }
    }
    if (orExpr && (scored.size < limit || tokens.length >= 2)) {
      for (const r of rows<{ doc_type: string; doc_id: string; title: string; category: string; rank_score: number }>(FTS_SQL(where.join(' AND ')), orExpr, ...params, cap)) {
        recordHit(r.doc_type, r.doc_id, r.title, r.category, Math.max(0.2, -Number(r.rank_score) * 0.65));
      }
    }
  }

  if (hasCjk) {
    const raw = translated.trim();
    // Poe2Auto: also try the Simplified form of Traditional input.
    const variants = [...new Set([raw, toSimplified(raw)])];
    for (const cjkQ of variants) {
      if ([...cjkQ].length >= 3) {
        const tri = cjkQ.replace(/"/g, '');
        for (const tr of rows<{ doc_type: string; doc_id: string; title: string; category: string }>(
          'SELECT doc_type, doc_id, title, category FROM knowledge_cjk_fts WHERE knowledge_cjk_fts MATCH ? LIMIT ?',
          `"${tri}"`, Math.max(limit * 2, 16),
        )) {
          if (docTypeFilter && tr.doc_type !== docTypeFilter) continue;
          recordHit(tr.doc_type, tr.doc_id, tr.title, tr.category, 32);
        }
      }
      if ((docTypeFilter === null || docTypeFilter === 'passive') && [...cjkQ].length >= 2) {
        for (const pr of rows<{ en_name: string }>(
          "SELECT DISTINCT en_name FROM entity_names WHERE category = 'passive' AND (zh_name = ? OR zh_name LIKE ?) LIMIT 12",
          cjkQ, `%${cjkQ}%`,
        )) recordHit('passive', pr.en_name, pr.en_name, 'passive', 34);
      }
    }
  }

  if ((docTypeFilter === null || docTypeFilter === 'passive') && qNorm.length >= 3) {
    for (const pr of rows<{ en_name: string }>(
      "SELECT DISTINCT en_name FROM entity_names WHERE category = 'passive' AND (lower(en_name) = ? OR lower(en_name) LIKE ?) LIMIT 12",
      qNorm, `${qNorm}%`,
    )) recordHit('passive', pr.en_name, pr.en_name, 'passive', pr.en_name.toLowerCase() === qNorm ? 44 : 24);
  }

  if (qNorm.length >= 2) {
    const prefix = `${qNorm}%`;
    const sub = `%${qNorm}%`;
    const exactQueries: Array<[string, string, string[]]> = [
      ['mechanic_fact', 'SELECT slug AS id, title, category FROM mechanics_facts WHERE lower(slug) = ? OR lower(title) LIKE ?', [qNorm.replace(/ /g, '_'), sub]],
      ['keyword', 'SELECT id, term AS title, category FROM keywords WHERE lower(term) = ? OR lower(term) LIKE ? LIMIT 12', [qNorm, prefix]],
      ['gem', 'SELECT id, name AS title, gem_kind AS category FROM gems WHERE is_live_poe2 = 1 AND (lower(name) = ? OR lower(name) LIKE ?) LIMIT 12', [qNorm, prefix]],
      ['unique', 'SELECT id, name AS title, slot_category AS category FROM uniques WHERE lower(name) = ? OR lower(name) LIKE ? LIMIT 12', [qNorm, prefix]],
      ['base_item', 'SELECT id, name AS title, item_class AS category FROM base_items WHERE is_live_poe2 = 1 AND (lower(name) = ? OR lower(name) LIKE ?) LIMIT 12', [qNorm, prefix]],
      ['augment', 'SELECT id, name AS title, augment_type AS category FROM augments WHERE lower(name) = ? OR lower(name) LIKE ? LIMIT 12', [qNorm, prefix]],
      ['crafting_lever', 'SELECT lever_id AS id, name AS title, category FROM crafting_levers WHERE lower(name) = ? OR lower(name) LIKE ? LIMIT 12', [qNorm, sub]],
      ['spectre', 'SELECT id, name AS title, monster_category AS category FROM spectres WHERE lower(name) = ? OR lower(name) LIKE ? LIMIT 12', [qNorm, sub]],
      ['quest_reward', "SELECT quest_key AS id, (act_label || ': ' || area) AS title, 'campaign' AS category FROM quest_rewards WHERE lower(area) LIKE ? OR lower(source) LIKE ? OR lower(stat_text) LIKE ? LIMIT 12", [sub, sub, sub]],
    ];
    for (const [dt, sql, params] of exactQueries) {
      if (docTypeFilter && docTypeFilter !== dt) continue;
      for (const r of rows<{ id: string; title: string; category: string }>(sql, ...params)) {
        const t = str(r.title);
        const tl = stripPossessive(t).toLowerCase();
        const bonus = tl === qNorm ? 45 : tl.startsWith(qNorm) ? 26 : 15;
        const base = scored.get(key(dt, str(r.id)))?.[0] ?? 8;
        recordHit(dt, str(r.id), t, str(r.category), base + bonus);
      }
    }
  }

  if (docTypeFilter === null || docTypeFilter === 'runeforge_recipe') {
    const rfNoise = new Set(['alloy', 'remnant', 'recipe']);
    const rfTerms = tokens.map(t => t.toLowerCase()).filter(t => !isStopword(t) && !rfNoise.has(t));
    if (docTypeFilter === 'runeforge_recipe' || ['runeforge', 'runemaster', 'verisium', 'remnant', 'kalguur'].some(w => qNorm.includes(w)) || rfTerms.length) {
      const probe = rfTerms[0] ?? qNorm;
      if (probe.length >= 3) {
        for (const r of rows<{ recipe_id: string; output_item: string; category: string; inputs_json: string }>(
          'SELECT recipe_id, output_item, category, inputs_json FROM runeforge_recipes WHERE lower(output_item) LIKE ? OR lower(inputs_json) LIKE ? LIMIT 16',
          `%${probe}%`, `%${probe}%`,
        )) {
          const hay = `${r.output_item} ${r.inputs_json}`.toLowerCase();
          if (rfTerms.length && !rfTerms.slice(0, 3).every(t => hay.includes(t))) continue;
          const out = r.output_item.toLowerCase();
          recordHit('runeforge_recipe', r.recipe_id, r.output_item, r.category, out === qNorm ? 32 : out.includes(qNorm) ? 20 : 11);
        }
      }
    }
  }

  const plus = PLUS_LEVEL_RE.exec(qRaw);
  if (plus && docTypeFilter === null && (subcatFilter === null || subcatFilter === 'crafting')) {
    const n = plus[1]!;
    const extra = tokens.filter(t => t !== n && !isStopword(t)).map(t => t.toLowerCase());
    const seen = new Set<string>();
    for (const r of rows<{ row_id: string; base_group_slug: string; mod_type: string; stat_text: string }>(
      `SELECT row_id, base_group_slug, mod_type, affix_side, display_tier, required_level, weight, stat_text
       FROM mod_tiers WHERE source_pool = 'normal' AND display_tier = 1 AND stat_text LIKE ?
       ORDER BY required_level DESC, weight ASC LIMIT 40`,
      `%+${n}%`,
    )) {
      const hay = `${r.stat_text} ${r.base_group_slug} ${r.mod_type}`.toLowerCase();
      if (extra.length && !extra.every(t => hay.includes(t))) continue;
      const dk = `${r.base_group_slug}:${r.stat_text}`;
      if (seen.has(dk)) continue;
      seen.add(dk);
      recordHit('mod_tier', r.row_id, `${r.stat_text} (${r.base_group_slug})`, 'crafting', 28);
      if (seen.size >= 4) break;
    }
  }

  if (docTypeFilter === null || docTypeFilter === 'ascendancy' || docTypeFilter === 'class') {
    const meta = safeMeta();
    if (meta) {
      const terms = tokens.map(t => t.toLowerCase()).filter(t => !isStopword(t) && t.length >= 2);
      const compact = qNorm.replace(/[^a-z0-9]+/g, '');
      const aliasAsc = ASCENDANCY_SHORTHAND_ALIASES[compact];
      if (docTypeFilter === null || docTypeFilter === 'class') {
        for (const c of meta.classesByName.values()) {
          const cl = c.name.toLowerCase();
          if (cl === qNorm) recordHit('class', c.name, c.name, 'class', 55);
          else if (qNorm.length >= 3 && cl.startsWith(qNorm)) recordHit('class', c.name, c.name, 'class', 28);
        }
      }
      if (docTypeFilter === null || docTypeFilter === 'ascendancy') {
        for (const [name, d] of meta.ascDetailsByName) {
          const al = stripPossessive(name).toLowerCase();
          const cl = d.class_name.toLowerCase();
          let pts = 0;
          if (al === qNorm || name === aliasAsc) pts = 62;
          else if (qNorm.length >= 3 && al.startsWith(qNorm)) pts = 38;
          else if (cl === qNorm) pts = 26;
          else if (terms.length) {
            const nls = d.notables.map(n => stripPossessive(n.name).toLowerCase());
            if (nls.some(n => n === qNorm)) pts = 46;
            else {
              const hay = `${al} ${cl} ${nls.join(' ')} ${d.archetype_summary.toLowerCase()}`;
              if (terms.every(t => hay.includes(t))) pts = terms.some(t => al.includes(t)) ? 30 : 19;
            }
          }
          if (pts > 0) recordHit('ascendancy', d.name, d.name, d.class_name, pts);
        }
      }
    }
  }

  const finals: Array<[number, string, string]> = [];
  for (const [pts0, title, , dt, id] of scored.values()) {
    let pts = pts0;
    const tc = stripPossessive(title.replace(/’/g, "'")).toLowerCase();
    if (tc === qNorm) pts += 30;
    else if (qNorm && tc.startsWith(qNorm)) pts += 12;
    if (dt === 'mechanic_fact') pts += mechQuery ? 16 : 7;
    finals.push([pts, dt, id]);
  }
  finals.sort((a, b) => b[0] - a[0] || (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0) || (a[2] < b[2] ? -1 : a[2] > b[2] ? 1 : 0));

  const out: KnowledgeRecord[] = [];
  const seenTitles = new Set<string>();
  for (const [pts, dt, id] of finals) {
    const r = hydrateRecord(dt, id, round(pts, 3));
    if (!r) continue;
    attachLocalizedNames(r);
    const dk = `${r.kind}\u0000${r.title.toLowerCase()}`;
    if (['gem', 'base_item', 'passive'].includes(r.kind) && seenTitles.has(dk)) continue;
    seenTitles.add(dk);
    out.push(r);
    if (out.length >= limit) break;
  }
  return out;
}

// ---- direct lookups for the remaining tables --------------------------------------------------

/** Spectres / companions by (partial) English or Chinese name, as search records. */
export function findSpectres(query: string, limit = 10): KnowledgeRecord[] {
  const q = translateZhQuery(query.trim()).toLowerCase();
  if (!q) return [];
  const hits = rows<{ id: string }>(
    'SELECT id FROM spectres WHERE lower(name) = ? OR lower(name) LIKE ? ORDER BY (lower(name) = ?) DESC, length(name) ASC, name ASC LIMIT ?',
    q, `%${q}%`, q, limit,
  );
  const ids = hits.length || !containsCjk(query) ? hits.map(h => h.id) : searchKnowledge(query, null, 40).filter(r => r.kind === 'spectre').map(r => r.id);
  return ids.slice(0, limit).map(id => { const r = hydrateRecord('spectre', id, 0)!; attachLocalizedNames(r); r.score = null; return r; });
}

/** Campaign quest rewards (permanent stats, skill points, choices), optionally for one act. */
export function listQuestRewards(act?: number | null): KnowledgeRecord[] {
  const keys = act === null || act === undefined
    ? rows<{ quest_key: string }>('SELECT quest_key FROM quest_rewards ORDER BY act, area_level, quest_key')
    : rows<{ quest_key: string }>('SELECT quest_key FROM quest_rewards WHERE act = ? ORDER BY act, area_level, quest_key', act);
  return keys.map(k => { const r = hydrateRecord('quest_reward', k.quest_key, 0)!; r.score = null; return r; });
}
