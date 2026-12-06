// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
// explain_mechanic from poe2brain knowledge/mechanics.py: ranks the 0.5.5 mechanics_facts table
// (PoE1 trap vs live PoE2 rule) and GGG keyword popups for a topic.
import { json, row, rows } from '../db.ts';
import { SPELLING_SYNONYMS, TOPIC_ABBREVIATIONS } from './data.ts';
import { enGlossary, extractQueryTokens, isStopword, POE2_PATCH, sanitizeFts5Query, truncateText, zhForDoc } from './text.ts';
import { translateZhQuery, zhTwName } from './zh.ts';

/** Chinese side of a fact. The bundled data has no Chinese prose for mechanics facts, so these are
 * null today; they are filled only if a future data file adds zh text (converted to Traditional). */
export interface MechanicFactZh {
  title: string | null;
  poe1_trap: string | null;
  poe2_live_rule: string | null;
  formula_expr: string | null;
}

export interface MechanicFact {
  slug: string;
  title: string;
  category: string | null;
  poe1_trap: string;
  poe2_live_rule: string;
  formula_expr: string | null;
  source_ref: string;
  patch_verified: string;
  zh: MechanicFactZh;
  /** Game terms in the English text with their Taiwan-server names (e.g. Energy Shield -> 能量護盾). */
  glossary: Array<{ en: string; zh: string }>;
}

export interface KeywordEntry {
  id: string;
  term: string;
  category: string;
  definition: string;
  /** Taiwan-server name of the keyword when the data has one. */
  zh: string | null;
}

export interface MechanicExplanation {
  topic: string;
  patch: string;
  facts: MechanicFact[];
  keywords: KeywordEntry[];
  trap_warnings: string[];
}

export interface MechanicsFactRow {
  slug: string; title: string; category: string; tags_json: string; poe1_or_stale_trap: string;
  poe2_live_rule: string; formula_expr: string | null; source_ref: string; patch_verified: string;
}

export interface KeywordRow { id: string; term: string; definition_clean: string; definition_raw: string; category: string }

export function toMechanicFact(r: MechanicsFactRow): MechanicFact {
  return {
    slug: r.slug,
    title: r.title,
    category: r.category,
    poe1_trap: r.poe1_or_stale_trap,
    poe2_live_rule: r.poe2_live_rule,
    formula_expr: r.formula_expr,
    source_ref: r.source_ref,
    patch_verified: r.patch_verified,
    zh: { title: null, poe1_trap: null, poe2_live_rule: null, formula_expr: null },
    glossary: enGlossary(`${r.title}. ${r.poe2_live_rule} ${r.poe1_or_stale_trap}`),
  };
}

export function toKeywordEntry(r: KeywordRow, maxChars = 360): KeywordEntry {
  return {
    id: r.id,
    term: r.term,
    category: r.category,
    definition: truncateText(r.definition_clean, maxChars),
    zh: zhForDoc('keyword', r.id) ?? zhTwName(r.term, ['passive', 'skill', 'ascendancy', 'unique']),
  };
}

export function explainMechanic(topic: string, limit = 4, compact = false): MechanicExplanation {
  const qRaw = translateZhQuery(topic.trim());
  if (!qRaw) return { topic, patch: POE2_PATCH, facts: [], keywords: [], trap_warnings: [] };

  const lowRaw = qRaw.toLowerCase();
  const expandedTopic = TOPIC_ABBREVIATIONS[lowRaw] ?? qRaw;
  const andExpr = sanitizeFts5Query(expandedTopic, 'AND');
  const orExpr = sanitizeFts5Query(expandedTopic, 'OR');

  const factScores = new Map<string, number>();
  const allFacts = rows<MechanicsFactRow>('SELECT * FROM mechanics_facts');
  let tokens = extractQueryTokens(expandedTopic).map(t => t.toLowerCase()).filter(t => !isStopword(t));
  if (!tokens.length) tokens = extractQueryTokens(expandedTopic).map(t => t.toLowerCase());

  const expandedTokens: Array<Set<string>> = tokens.map(tok => {
    const alts = new Set([tok]);
    const syn = SPELLING_SYNONYMS[tok];
    if (syn) alts.add(syn);
    if (tok.length >= 5) alts.add(tok.slice(0, 5));
    return alts;
  });

  for (const r of allFacts) {
    const slug = r.slug;
    const title = r.title.toLowerCase();
    const tags = json<unknown[]>(r.tags_json, []).map(x => String(x).toLowerCase());
    const headerHay = `${slug} ${title} ${tags.join(' ')}`.toLowerCase();
    const bodyHay = `${r.poe2_live_rule} ${r.poe1_or_stale_trap}`.toLowerCase();
    const hay = `${headerHay} ${bodyHay}`;
    let pts = 0;
    if (slug === lowRaw.replace(/ /g, '_')) pts += 70;
    if (title.includes(lowRaw) || tags.some(tg => tg === lowRaw)) pts += 55;
    const headerGroups = expandedTokens.filter(g => [...g].some(a => headerHay.includes(a))).length;
    const matchedGroups = expandedTokens.filter(g => [...g].some(a => hay.includes(a))).length;
    if (expandedTokens.length && headerGroups === expandedTokens.length) pts += 32 + headerGroups * 6;
    else if (headerGroups > 0) pts += headerGroups * 14;
    if (expandedTokens.length && matchedGroups === expandedTokens.length) pts += 12 + matchedGroups * 2;
    else if (matchedGroups > 0) pts += matchedGroups * 3;
    if (pts > 0) factScores.set(slug, pts);
  }

  for (const [expr, weight] of [[andExpr, 18], [orExpr, 6]] as const) {
    if (!expr) continue;
    const ftsRows = rows<{ doc_id: string; rscore: number }>(
      `SELECT doc_id, bm25(knowledge_fts, 0.0, 0.0, 10.0, 2.5, 1.5) AS rscore
       FROM knowledge_fts
       WHERE knowledge_fts MATCH ? AND doc_type = 'mechanic_fact'
       ORDER BY rscore ASC
       LIMIT ?`,
      expr, Math.max(limit * 2, 10),
    );
    for (const r of ftsRows) {
      const add = Math.max(1, -Number(r.rscore)) + weight;
      factScores.set(r.doc_id, (factScores.get(r.doc_id) ?? 0) + add);
    }
  }

  let sortedSlugs = [...factScores.keys()].sort((a, b) => factScores.get(b)! - factScores.get(a)!);
  if (sortedSlugs.length > 1) {
    const top = factScores.get(sortedSlugs[0]!)!;
    if (top >= 65) {
      const cutoff = top * 0.5;
      const pruned = sortedSlugs.filter(s => factScores.get(s)! >= cutoff);
      sortedSlugs = pruned.length ? pruned : sortedSlugs.slice(0, 1);
    }
  }
  const ranked = sortedSlugs.slice(0, limit);
  const bySlug = new Map(allFacts.map(r => [r.slug, r]));

  const facts: MechanicFact[] = [];
  const trapWarnings: string[] = [];
  for (const slug of ranked) {
    const r = bySlug.get(slug);
    if (!r) continue;
    const mf = toMechanicFact(r);
    facts.push(mf);
    if (!compact) trapWarnings.push(`[${mf.slug}] AVOID TRAP: ${mf.poe1_trap}`);
  }

  if (compact) return { topic: qRaw, patch: POE2_PATCH, facts, keywords: [], trap_warnings: [] };

  const kwScores = new Map<string, [number, KeywordRow]>();
  const lowTopic = expandedTopic.toLowerCase();
  for (const r of rows<KeywordRow>('SELECT * FROM keywords WHERE lower(term) = ? OR lower(id) = ? LIMIT 4', lowTopic, lowTopic)) {
    kwScores.set(r.id, [50, r]);
  }
  for (const [expr, bonus] of [[andExpr, 15], [orExpr, 4]] as const) {
    if (!expr || kwScores.size >= limit) continue;
    const kwFts = rows<{ doc_id: string; rscore: number }>(
      `SELECT doc_id, bm25(knowledge_fts, 0.0, 0.0, 10.0, 2.0, 1.0) AS rscore
       FROM knowledge_fts
       WHERE knowledge_fts MATCH ? AND doc_type = 'keyword'
       ORDER BY rscore ASC
       LIMIT ?`,
      expr, limit,
    );
    for (const hit of kwFts) {
      if (kwScores.has(hit.doc_id)) continue;
      const krow = row<KeywordRow>('SELECT * FROM keywords WHERE id = ?', hit.doc_id);
      if (krow) kwScores.set(hit.doc_id, [Math.max(0.5, -Number(hit.rscore)) + bonus, krow]);
    }
  }
  let sortedKws = [...kwScores.values()].sort((a, b) => b[0] - a[0]);
  if (sortedKws.length > 1 && sortedKws[0]![0] >= 25) {
    const cut = sortedKws[0]![0] * 0.35;
    const kept = sortedKws.filter(k => k[0] >= cut);
    sortedKws = kept.length ? kept : sortedKws.slice(0, 1);
  }
  sortedKws = sortedKws.slice(0, Math.min(limit, 4));

  return {
    topic: qRaw,
    patch: POE2_PATCH,
    facts,
    keywords: sortedKws.map(([, kr]) => toKeywordEntry(kr)),
    trap_warnings: trapWarnings,
  };
}
