// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
// Public API of the knowledge module (poe2brain knowledge/* + the behaviour of mcp/knowledge_tools.py).
import { rows } from '../db.ts';
import { inspectAugment, searchRuneforge } from './inspectors.ts';
import type { AugmentSummary, RuneforgeRecipeSummary } from './inspectors.ts';
import { inspectAscendancy, listAscendancies, listClasses } from './meta.ts';
import type { AscendancyInspection, AscendancySummary, ClassSummary } from './meta.ts';
import { toKeywordEntry } from './mechanics.ts';
import type { KeywordEntry, KeywordRow } from './mechanics.ts';
import { searchKnowledge } from './search.ts';
import type { KnowledgeRecord } from './search.ts';
import { POE2_PATCH } from './text.ts';
import { translateZhQuery } from './zh.ts';

export { POE2_PATCH, extractQueryTokens, sanitizeFts5Query, enGlossary } from './text.ts';
export {
  containsCjk, toSimplified, toTraditional, translateZhQuery, resolveFuzzyZhCandidates, zhTwName,
  requireTextForSocketQuery, SocketedItemTextRequired, localeCatalog,
} from './zh.ts';
export { explainMechanic } from './mechanics.ts';
export type { MechanicExplanation, MechanicFact, MechanicFactZh, KeywordEntry } from './mechanics.ts';
export {
  inspectGem, inspectBaseItem, inspectUnique, inspectAugment, searchRuneforge, getSkillMechanics,
  topAffixesForSlug, KnowledgeLookupError,
} from './inspectors.ts';
export type {
  GemInspection, BaseItemInspection, TopAffixSummary, UniqueInspection, AugmentSummary,
  RuneforgeRecipeSummary, SkillMechanics,
} from './inspectors.ts';
export { searchKnowledge, findSpectres, listQuestRewards } from './search.ts';
export type { KnowledgeRecord } from './search.ts';
export {
  listClasses, listAscendancies, inspectAscendancy, getLadderMeta, computeAscendancyRankings,
  parseGggLadder, gggLadderUrl, leagueFamilyNames, DEFAULT_LEAGUE,
} from './meta.ts';
export type {
  Http, AscendancyInspection, AscendancyDetail, AscendancySummary, AscendancyNotable, AscendancyChoiceOption,
  AscendancyPatchDiff, ModifiedNotableDiff, AscendancySmallPassive, GrantedSkillDetail, ClassSummary,
  LadderMetaReport, LadderModeSnapshot, LadderLeaderEntry, AscendancyShareEntry, ClassShareEntry,
  AscendancyTierEntry, LadderMode, LadderMetaOptions,
} from './meta.ts';
export { setTreeDataDir, listTreeVersions } from './tree.ts';

/** poe2_search_knowledge output shape. */
export function searchKnowledgeTool(query: string, category: string | null = null, limit = 12): { query: string; category: string | null; count: number; results: KnowledgeRecord[] } {
  const results = searchKnowledge(query, category, limit);
  return { query, category, count: results.length, results };
}

/** poe2_inspect_augment output shape: augments + runeforge recipes for one query. */
export function inspectAugmentTool(query: string, limit = 8): { query: string; augments: AugmentSummary[]; runeforge_recipes: RuneforgeRecipeSummary[] } {
  return { query, augments: inspectAugment(query, limit), runeforge_recipes: searchRuneforge(query, limit) };
}

export type AscendancyToolResult =
  | AscendancyInspection
  | { mode: 'list'; patch: string; class_filter: string; blind: boolean; count: number; ascendancies: AscendancySummary[] }
  | { mode: 'list'; patch: string; blind: boolean; class_count: number; count: number; classes: ClassSummary[]; ascendancies: AscendancySummary[] };

/** poe2_inspect_ascendancy: inspect one ascendancy/class, list a class's ascendancies, or list all. */
export function inspectAscendancyTool(opts: { nameOrClass?: string | null; classFilter?: string | null; blind?: boolean; diffFrom?: string | null } = {}): AscendancyToolResult {
  const blind = opts.blind ?? false;
  if (opts.nameOrClass?.trim()) return inspectAscendancy(opts.nameOrClass.trim(), { blind, diffFrom: opts.diffFrom ?? null });
  if (opts.classFilter?.trim()) {
    const cf = opts.classFilter.trim();
    if (opts.diffFrom) return inspectAscendancy(cf, { blind, diffFrom: opts.diffFrom });
    const ascs = listAscendancies(cf, { blind });
    return { mode: 'list', patch: POE2_PATCH, class_filter: cf, blind, count: ascs.length, ascendancies: ascs };
  }
  const classes = listClasses({ blind });
  const ascs = listAscendancies(null, { blind });
  return { mode: 'list', patch: POE2_PATCH, blind, class_count: classes.length, count: ascs.length, classes, ascendancies: ascs };
}

/** GGG keyword popups whose term or id matches (exact first, then prefix / substring). */
export function lookupKeywords(term: string, limit = 8): KeywordEntry[] {
  const q = translateZhQuery(term.trim()).toLowerCase();
  if (!q) return [];
  return rows<KeywordRow>(
    `SELECT * FROM keywords WHERE lower(term) = ? OR lower(id) = ? OR lower(term) LIKE ?
     ORDER BY (lower(term) = ? OR lower(id) = ?) DESC, (lower(term) LIKE ?) DESC, length(term) ASC, term ASC LIMIT ?`,
    q, q, `%${q}%`, q, q, `${q}%`, limit,
  ).map(r => toKeywordEntry(r));
}
