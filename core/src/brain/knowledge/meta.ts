// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
// Class / ascendancy inspector (with patch diff between TreeData versions) and the GGG public
// ladder aggregation from poe2brain knowledge/meta.py + knowledge/meta_catalog.py.
// Not ported: poe.ninja build-index snapshots, the poe2brain GitHub ladder bundle, the OAuth ladder
// endpoint and poe2scout economy demand signals (out of scope for Poe2Auto).
import { rows } from '../db.ts';
import { ASCENDANCY_PROFILES, ASCENDANCY_SHORTHAND_ALIASES, POE1_OR_UNRELEASED_TRAP_CLASSES } from './data.ts';
import { KnowledgeLookupError } from './inspectors.ts';
import { POE2_PATCH, round } from './text.ts';
import { loadPassiveTree } from './tree.ts';
import type { PassiveTree } from './tree.ts';
import { translateZhQuery, zhTwName } from './zh.ts';

export const DEFAULT_LEAGUE = 'Forbidden Rites';
export const DEFAULT_META_TTL_SECONDS = 1800;
export const GGG_LADDER_BASE_URL = 'https://www.pathofexile.com/api/ladders';

/** Injected network access; Poe2Auto routes it through its own rate-limited client. */
export type Http = (req: { url: string; bucket: 'ladder' }) => Promise<unknown>;

export interface AscendancyChoiceOption { node_id: number; name: string; zh: string | null; stats: string[]; granted_skills: string[] }

export interface AscendancyNotable {
  node_id: number;
  name: string;
  zh: string | null;
  stats: string[];
  granted_skills: string[];
  is_multiple_choice: boolean;
  is_free_entry: boolean;
  choice_options: AscendancyChoiceOption[];
  entry_small_choices: string[];
  prereq_notables: string[];
  min_points: number | null;
  flavour_text: string[];
}

export interface ModifiedNotableDiff { name: string; prev_stats: string[]; curr_stats: string[] }

export interface AscendancyPatchDiff {
  prev_tree: string;
  is_new_in_patch: boolean;
  added_notables: string[];
  removed_notables: string[];
  modified_notables: ModifiedNotableDiff[];
  unchanged_count: number;
}

export interface GrantedSkillDetail {
  name: string;
  skill_id: string;
  source: string;
  description: string;
  base_effectiveness: number | null;
  base_multiplier_l20: number | null;
  cooldown: number | null;
  constant_stats: string[];
}

export interface AscendancySmallPassive { node_id: number; name: string; stats: string[]; exclusive_entry_for: string | null }

export interface AscendancySummary {
  name: string;
  zh: string | null;
  class_name: string;
  class_id: number;
  internal_id: string | null;
  replaces_ascendancy: string | null;
  replaced_by_ascendancy: string | null;
  notable_count: number;
  small_passive_count: number;
  choice_option_count: number;
  notable_names: string[];
  granted_skills: string[];
  archetype_summary: string;
}

export interface AscendancyDetail extends AscendancySummary {
  base_str: number;
  base_dex: number;
  base_int: number;
  meta_archetypes: string[];
  notables: AscendancyNotable[];
  small_passives: AscendancySmallPassive[];
  granted_skill_details: GrantedSkillDetail[];
  patch_diff: AscendancyPatchDiff | null;
}

export interface ClassSummary {
  class_id: number;
  name: string;
  zh: string | null;
  base_str: number;
  base_dex: number;
  base_int: number;
  ascendancy_count: number;
  ascendancies: AscendancySummary[];
}

export interface AscendancyInspection {
  query: string;
  patch: string;
  matched_kind: 'ascendancy' | 'class';
  class_name: string;
  primary: AscendancyDetail | null;
  ascendancies: AscendancyDetail[];
}

const GRANTS_SKILL_RE = /^Grants(?:\s+Skill)?:\s*(.+)$/i;

export function normKey(text: string): string {
  return text.trim().toLowerCase().replace(/[^a-z0-9]+/g, '');
}

function extractGrantedSkills(stats: string[]): string[] {
  const out: string[] = [];
  for (const line of stats) {
    const m = GRANTS_SKILL_RE.exec(line.trim());
    if (m) { const sk = m[1]!.trim(); if (sk && !out.includes(sk)) out.push(sk); }
  }
  return out;
}

interface MetaIndex {
  tree: PassiveTree;
  classesByName: Map<string, ClassSummary>;
  ascDetailsByName: Map<string, AscendancyDetail>;
  ascToClass: Map<string, string>;
  normToAsc: Map<string, string>;
  normToClass: Map<string, string>;
}

const indexCache = new Map<string, MetaIndex>();

function summaryOf(d: AscendancyDetail): AscendancySummary {
  return {
    name: d.name, zh: d.zh, class_name: d.class_name, class_id: d.class_id, internal_id: d.internal_id,
    replaces_ascendancy: d.replaces_ascendancy, replaced_by_ascendancy: d.replaced_by_ascendancy,
    notable_count: d.notable_count, small_passive_count: d.small_passive_count, choice_option_count: d.choice_option_count,
    notable_names: [...d.notable_names], granted_skills: [...d.granted_skills], archetype_summary: d.archetype_summary,
  };
}

const cmpStr = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Class / ascendancy index for a TreeData version (default newest). */
export function metaIndex(treeVersion?: string): MetaIndex {
  const tree = loadPassiveTree(treeVersion);
  const key = tree.source_path;
  const hit = indexCache.get(key);
  if (hit && hit.tree === tree) return hit;

  const classesByName = new Map<string, ClassSummary>();
  const ascDetailsByName = new Map<string, AscendancyDetail>();
  const ascToClass = new Map<string, string>();

  for (const c of tree.classes.values()) {
    const summaries: AscendancySummary[] = [];
    for (const a of c.ascendancies) {
      const notables: AscendancyNotable[] = [];
      const smalls: AscendancySmallPassive[] = [];
      let totalChoice = 0;
      const allGranted: string[] = [];
      for (const v of a.nodes.values()) {
        if (v.is_start) continue;
        if (v.is_notable) {
          const choice: AscendancyChoiceOption[] = v.choice_options.map(o => {
            const sk = extractGrantedSkills(o.stats);
            for (const s of sk) if (!allGranted.includes(s)) allGranted.push(s);
            return { node_id: o.node_id, name: o.name, zh: zhTwName(o.name, ['passive']), stats: [...o.stats], granted_skills: sk };
          });
          totalChoice += choice.length;
          const gs = extractGrantedSkills(v.stats);
          for (const s of gs) if (!allGranted.includes(s)) allGranted.push(s);
          notables.push({
            node_id: v.effective_id, name: v.name, zh: zhTwName(v.name, ['passive']), stats: [...v.stats], granted_skills: gs,
            is_multiple_choice: v.is_multiple_choice, is_free_entry: v.is_free_entry, choice_options: choice,
            entry_small_choices: [...v.entry_small_choices], prereq_notables: [...v.prereq_notables],
            min_points: v.min_points, flavour_text: [...v.flavour_text],
          });
        } else {
          smalls.push({ node_id: v.effective_id, name: v.name, stats: [...v.stats], exclusive_entry_for: v.exclusive_entry_for });
        }
      }
      notables.sort((x, y) => cmpStr(x.name, y.name));
      smalls.sort((x, y) => cmpStr(x.name, y.name) || x.node_id - y.node_id);
      const profile = ASCENDANCY_PROFILES[a.name] ?? {};
      const detail: AscendancyDetail = {
        name: a.name,
        zh: zhTwName(a.name, ['ascendancy']),
        class_name: c.name,
        class_id: c.class_id,
        internal_id: a.internal_id,
        replaces_ascendancy: a.replaces,
        replaced_by_ascendancy: a.replaced_by,
        notable_count: notables.length,
        small_passive_count: smalls.length,
        choice_option_count: totalChoice,
        notable_names: notables.map(n => n.name),
        granted_skills: allGranted,
        archetype_summary: profile.summary ?? '',
        base_str: c.base_str,
        base_dex: c.base_dex,
        base_int: c.base_int,
        meta_archetypes: [...(profile.archetypes ?? [])],
        notables,
        small_passives: smalls,
        granted_skill_details: [],
        patch_diff: null,
      };
      ascDetailsByName.set(a.name, detail);
      ascToClass.set(a.name, c.name);
      summaries.push(summaryOf(detail));
    }
    classesByName.set(c.name, {
      class_id: c.class_id, name: c.name, zh: zhTwName(c.name, ['class']),
      base_str: c.base_str, base_dex: c.base_dex, base_int: c.base_int,
      ascendancy_count: summaries.length, ascendancies: summaries,
    });
  }
  const normToAsc = new Map<string, string>();
  for (const k of ascDetailsByName.keys()) normToAsc.set(normKey(k), k);
  for (const [alias, target] of Object.entries(ASCENDANCY_SHORTHAND_ALIASES)) if (ascDetailsByName.has(target)) normToAsc.set(normKey(alias), target);
  const normToClass = new Map<string, string>();
  for (const k of classesByName.keys()) normToClass.set(normKey(k), k);

  const idx: MetaIndex = { tree, classesByName, ascDetailsByName, ascToClass, normToAsc, normToClass };
  indexCache.set(key, idx);
  return idx;
}

let grantedIndex: Map<string, GrantedSkillDetail> | undefined;

function grantedSkillIndex(): Map<string, GrantedSkillDetail> {
  if (grantedIndex) return grantedIndex;
  grantedIndex = new Map();
  for (const r of rows<{ skill_id: string; name: string; source: string; description: string | null; base_effectiveness: number | null; base_multiplier_l20: number | null; cooldown: number | null; constant_stats_json: string | null }>(
    'SELECT skill_id, name, source, description, base_effectiveness, base_multiplier_l20, cooldown, constant_stats_json FROM granted_skills',
  )) {
    const name = String(r.name).trim();
    const key = name.toLowerCase();
    if (!name || grantedIndex.has(key)) continue;
    let cs: string[] = [];
    try { cs = JSON.parse(r.constant_stats_json || '[]') as string[]; } catch { cs = []; }
    grantedIndex.set(key, {
      name, skill_id: String(r.skill_id), source: String(r.source), description: String(r.description ?? ''),
      base_effectiveness: r.base_effectiveness, base_multiplier_l20: r.base_multiplier_l20, cooldown: r.cooldown, constant_stats: cs,
    });
  }
  return grantedIndex;
}

function hydrateGrantedSkills(d: AscendancyDetail): AscendancyDetail {
  const idx = grantedSkillIndex();
  if (!idx.size) return d;
  const cands = [...d.granted_skills];
  for (const n of d.notables) {
    if (!cands.includes(n.name) && idx.has(n.name.toLowerCase())) cands.push(n.name);
    for (const o of n.choice_options) if (!cands.includes(o.name) && idx.has(o.name.toLowerCase())) cands.push(o.name);
  }
  const out: GrantedSkillDetail[] = [];
  const seen = new Set<string>();
  for (const c of cands) {
    const hit = idx.get(c.toLowerCase());
    if (hit && !seen.has(hit.name.toLowerCase())) { seen.add(hit.name.toLowerCase()); out.push(hit); }
  }
  return { ...d, granted_skill_details: out };
}

const stripBlindSummary = (s: AscendancySummary): AscendancySummary => ({ ...s, archetype_summary: '' });
const stripBlindDetail = (d: AscendancyDetail): AscendancyDetail => ({ ...d, archetype_summary: '', meta_archetypes: [] });

function attachPatchDiff(details: AscendancyDetail[], diffFrom: string): AscendancyDetail[] {
  const prev = metaIndex(diffFrom).ascDetailsByName;
  return details.map(det => {
    const p = prev.get(det.name);
    let diff: AscendancyPatchDiff;
    if (!p || !p.notables.length) {
      diff = { prev_tree: diffFrom, is_new_in_patch: true, added_notables: det.notables.map(n => n.name), removed_notables: [], modified_notables: [], unchanged_count: 0 };
    } else {
      const curr = new Map(det.notables.map(n => [n.name, n.stats]));
      const prevMap = new Map(p.notables.map(n => [n.name, n.stats]));
      const added = [...curr.keys()].filter(k => !prevMap.has(k)).sort(cmpStr);
      const removed = [...prevMap.keys()].filter(k => !curr.has(k)).sort(cmpStr);
      const modified: ModifiedNotableDiff[] = [];
      let unchanged = 0;
      for (const name of [...curr.keys()].filter(k => prevMap.has(k)).sort(cmpStr)) {
        const a = curr.get(name)!, b = prevMap.get(name)!;
        if (a.length !== b.length || a.some((s, i) => s !== b[i])) modified.push({ name, prev_stats: [...b], curr_stats: [...a] });
        else unchanged++;
      }
      diff = { prev_tree: diffFrom, is_new_in_patch: false, added_notables: added, removed_notables: removed, modified_notables: modified, unchanged_count: unchanged };
    }
    return { ...det, patch_diff: diff };
  });
}

/** All playable classes with their ascendancies. */
export function listClasses(opts: { blind?: boolean; treeVersion?: string } = {}): ClassSummary[] {
  const classes = [...metaIndex(opts.treeVersion).classesByName.values()];
  return opts.blind ? classes.map(c => ({ ...c, ascendancies: c.ascendancies.map(stripBlindSummary) })) : classes;
}

/** All ascendancies, or those of one class (English / Chinese class name). */
export function listAscendancies(className?: string | null, opts: { blind?: boolean; treeVersion?: string } = {}): AscendancySummary[] {
  const idx = metaIndex(opts.treeVersion);
  const valid = [...idx.classesByName.keys()].join(', ');
  if (className) {
    const norm = normKey(translateZhQuery(className.trim()));
    if (!norm) throw new KnowledgeLookupError(`Unknown PoE2 class '${className}'; valid classes: ${valid}`);
    const resolved = idx.normToClass.get(norm);
    if (!resolved) {
      const trap = POE1_OR_UNRELEASED_TRAP_CLASSES[norm];
      throw new KnowledgeLookupError(trap ?? `Unknown PoE2 class '${className}'; valid classes: ${valid}`);
    }
    const ascs = idx.classesByName.get(resolved)!.ascendancies;
    return opts.blind ? ascs.map(stripBlindSummary) : [...ascs];
  }
  const out = [...idx.classesByName.values()].flatMap(c => c.ascendancies);
  return opts.blind ? out.map(stripBlindSummary) : out;
}

// difflib.SequenceMatcher(None, a, b).ratio() and get_close_matches(n=1)
function longestMatch(a: string, alo: number, ahi: number, b: string, blo: number, bhi: number): [number, number, number] {
  let bi = alo, bj = blo, bs = 0;
  let prev = new Map<number, number>();
  for (let i = alo; i < ahi; i++) {
    const cur = new Map<number, number>();
    for (let j = blo; j < bhi; j++) {
      if (a[i] !== b[j]) continue;
      const k = (prev.get(j - 1) ?? 0) + 1;
      cur.set(j, k);
      if (k > bs) { bi = i - k + 1; bj = j - k + 1; bs = k; }
    }
    prev = cur;
  }
  return [bi, bj, bs];
}

function seqRatio(a: string, b: string): number {
  const total = a.length + b.length;
  if (!total) return 1;
  let matches = 0;
  const queue: Array<[number, number, number, number]> = [[0, a.length, 0, b.length]];
  while (queue.length) {
    const [alo, ahi, blo, bhi] = queue.pop()!;
    const [i, j, k] = longestMatch(a, alo, ahi, b, blo, bhi);
    if (!k) continue;
    matches += k;
    if (alo < i && blo < j) queue.push([alo, i, blo, j]);
    if (i + k < ahi && j + k < bhi) queue.push([i + k, ahi, j + k, bhi]);
  }
  return (2 * matches) / total;
}

function closestMatch(word: string, candidates: string[], cutoff: number): string | null {
  let best: [number, string] | null = null;
  for (const c of candidates) {
    const r = seqRatio(c, word);
    if (r < cutoff) continue;
    if (!best || r > best[0] || (r === best[0] && c > best[1])) best = [r, c];
  }
  return best ? best[1] : null;
}

/** Inspect an ascendancy (or every ascendancy of a class) with notables, prereqs, choices, granted
 * skills; `diffFrom` (e.g. '0_4') adds added/removed/modified notables versus that tree version. */
export function inspectAscendancy(nameOrClass: string, opts: { blind?: boolean; diffFrom?: string | null; treeVersion?: string } = {}): AscendancyInspection {
  const idx = metaIndex(opts.treeVersion);
  const qClean = translateZhQuery(nameOrClass.trim());
  const validClasses = [...idx.classesByName.keys()].join(', ');
  if (!qClean) throw new KnowledgeLookupError('Ascendancy or class query cannot be empty.');
  const norm = normKey(qClean);
  if (!norm) throw new KnowledgeLookupError(`No PoE2 ${POE2_PATCH} Ascendancy or Class matching '${nameOrClass}'. Valid classes: ${validClasses}.`);

  const finalize = (kind: 'ascendancy' | 'class', clsName: string, raw: AscendancyDetail[]): AscendancyInspection => {
    let details = raw.map(d => hydrateGrantedSkills(opts.blind ? stripBlindDetail(d) : d));
    if (opts.diffFrom) details = attachPatchDiff(details, opts.diffFrom);
    return { query: qClean, patch: POE2_PATCH, matched_kind: kind, class_name: clsName, primary: kind === 'ascendancy' && details.length ? details[0]! : null, ascendancies: details };
  };
  const classDetails = (cls: string): AscendancyDetail[] => idx.classesByName.get(cls)!.ascendancies.map(a => idx.ascDetailsByName.get(a.name)!);

  const asc = idx.normToAsc.get(norm);
  if (asc) { const d = idx.ascDetailsByName.get(asc)!; return finalize('ascendancy', d.class_name, [d]); }
  const cls = idx.normToClass.get(norm);
  if (cls) return finalize('class', cls, classDetails(cls));
  const trap = POE1_OR_UNRELEASED_TRAP_CLASSES[norm];
  if (trap) throw new KnowledgeLookupError(trap);
  for (const [k, target] of idx.normToAsc) {
    if (norm.includes(k) || k.includes(norm)) { const d = idx.ascDetailsByName.get(target)!; return finalize('ascendancy', d.class_name, [d]); }
  }
  const close = closestMatch(norm, [...idx.normToAsc.keys(), ...idx.normToClass.keys()], 0.72);
  if (close) {
    const a = idx.normToAsc.get(close);
    if (a) { const d = idx.ascDetailsByName.get(a)!; return finalize('ascendancy', d.class_name, [d]); }
    const c = idx.normToClass.get(close)!;
    return finalize('class', c, classDetails(c));
  }
  throw new KnowledgeLookupError(`No PoE2 ${POE2_PATCH} Ascendancy or Class matching '${qClean}'. Valid classes: ${validClasses}.`);
}

// ---- GGG ladder meta -----------------------------------------------------------------------

export type LadderMode = 'sc_trade' | 'hc_trade' | 'ssf' | 'hc_ssf';
export type Tier = 'S' | 'A' | 'B' | 'C';

export interface LadderLeaderEntry {
  rank: number;
  character_name: string;
  account_name: string | null;
  class_name: string;
  ascendancy_name: string | null;
  level: number;
  experience: number | null;
  dead: boolean;
  delve_depth: number | null;
}

export interface AscendancyShareEntry { ascendancy_name: string; zh: string | null; class_name: string; share_pct: number; character_count: number; trend: number }
export interface ClassShareEntry { class_name: string; zh: string | null; share_pct: number; character_count: number; ascendancies: string[] }

export interface LadderModeSnapshot {
  league_name: string;
  mode: LadderMode;
  hardcore: boolean;
  ssf: boolean;
  source: string;
  total_characters: number;
  sampled_characters: number;
  level_100_count: number | null;
  dead_count: number | null;
  min_level: number | null;
  max_level: number | null;
  unlisted_share_pct: number;
  ascendancy_shares: AscendancyShareEntry[];
  class_shares: ClassShareEntry[];
  xp_leaders: LadderLeaderEntry[];
  delve_leaders: LadderLeaderEntry[];
}

export interface AscendancyTierEntry {
  rank: number;
  ascendancy_name: string;
  zh: string | null;
  class_name: string;
  tier: Tier;
  composite_score: number;
  sc_share_pct: number;
  hc_share_pct: number;
  ssf_share_pct: number;
  hcssf_share_pct: number;
  bossing_tier: Tier;
  mapping_tier: Tier;
  hc_viability_tier: Tier;
  ssf_viability_tier: Tier;
  signature_notables: string[];
  meta_archetypes: string[];
}

export interface LadderMetaReport {
  league: string;
  patch: string;
  top_n: number;
  ttl_seconds: number;
  divine_exalted: number | null;
  primary_mode: LadderModeSnapshot;
  mode_breakdown: Partial<Record<LadderMode, LadderModeSnapshot>>;
  /** Always empty here: poe2brain fills it from poe2scout prices, which Poe2Auto does not port. */
  chase_demand_signals: unknown[];
  ascendancy_rankings: AscendancyTierEntry[];
  source_notes: string[];
}

function scoreToTier(score: number, s: number, a: number, b: number): Tier {
  return score >= s ? 'S' : score >= a ? 'A' : score >= b ? 'B' : 'C';
}

export function leagueFamilyNames(league: string): Record<LadderMode, string> {
  const clean = league.trim();
  const up = clean.toUpperCase();
  let base: string;
  if (up.startsWith('HC SSF ')) base = clean.slice(7).trim();
  else if (up.startsWith('HCSSF ')) base = clean.slice(6).trim();
  else if (up.startsWith('HC ')) base = clean.slice(3).trim();
  else if (up.startsWith('SSF ')) base = clean.slice(4).trim();
  else if (['Standard', 'Hardcore', 'Solo Self-Found', 'Hardcore SSF'].includes(clean)) {
    return { sc_trade: 'Standard', hc_trade: 'Hardcore', ssf: 'Solo Self-Found', hc_ssf: 'Hardcore SSF' };
  } else base = clean;
  return { sc_trade: base, hc_trade: `HC ${base}`, ssf: `SSF ${base}`, hc_ssf: `HC SSF ${base}` };
}

export function modeForLeagueName(league: string, family: Record<LadderMode, string>): LadderMode {
  const low = league.trim().toLowerCase();
  for (const [mode, name] of Object.entries(family) as Array<[LadderMode, string]>) if (name.toLowerCase() === low) return mode;
  if (low.startsWith('hc ssf ') || low.startsWith('hcssf ')) return 'hc_ssf';
  if (low.startsWith('hc ') || low === 'hardcore') return 'hc_trade';
  if (low.startsWith('ssf ')) return 'ssf';
  return 'sc_trade';
}

function resolveCharacterClass(idx: MetaIndex, rawClass: string): [string, string | null] | null {
  const norm = normKey(rawClass);
  if (!norm) return null;
  const asc = idx.normToAsc.get(norm);
  if (asc) return [idx.ascToClass.get(asc)!, asc];
  const cls = idx.normToClass.get(norm);
  if (cls) return [cls, null];
  return null;
}

const ladderCache = new Map<string, { at: number; data: unknown }>();

const quoteAll = (s: string): string => encodeURIComponent(s).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());

export function gggLadderUrl(leagueName: string, limit: number): string {
  return `${GGG_LADDER_BASE_URL}/${quoteAll(leagueName)}?realm=poe2&limit=${limit}`;
}

/** Parse one GGG /api/ladders response into a mode snapshot (null when unusable or PoE1 data). */
export function parseGggLadder(raw: unknown, leagueName: string, mode: LadderMode, topN: number, notes: string[], treeVersion?: string): LadderModeSnapshot | null {
  const idx = metaIndex(treeVersion);
  if (!raw || typeof raw !== 'object' || !Array.isArray((raw as { entries?: unknown }).entries)) return null;
  const obj = raw as { entries: unknown[]; total?: unknown };
  const entries = obj.entries.filter((e): e is Record<string, unknown> => !!e && typeof e === 'object' && !Array.isArray(e)).slice(0, topN);
  if (!entries.length) return null;

  const parsed: LadderLeaderEntry[] = [];
  let poe1 = 0;
  const ascCounts = new Map<string, number>();
  const clsCounts = new Map<string, number>();
  let lv100 = 0, deadCnt = 0;
  const levels: number[] = [];
  entries.forEach((entry, i) => {
    const n = i + 1;
    const ch = (entry['character'] && typeof entry['character'] === 'object' ? entry['character'] : {}) as Record<string, unknown>;
    const acct = (entry['account'] && typeof entry['account'] === 'object' ? entry['account'] : {}) as Record<string, unknown>;
    const resolved = resolveCharacterClass(idx, String(ch['class'] ?? '').trim());
    if (!resolved) { poe1++; return; }
    const [baseCls, ascName] = resolved;
    const lvl = Math.trunc(Number(ch['level'] || 1));
    const exp = typeof ch['experience'] === 'number' ? Math.trunc(ch['experience']) : null;
    const dead = Boolean(entry['dead']);
    const depth = (ch['depth'] && typeof ch['depth'] === 'object' ? ch['depth'] : {}) as Record<string, unknown>;
    const dv = depth['solo'] || depth['default'];
    const depthInt = typeof dv === 'number' ? Math.trunc(dv) : null;
    levels.push(lvl);
    if (lvl >= 100) lv100++;
    if (dead) deadCnt++;
    clsCounts.set(baseCls, (clsCounts.get(baseCls) ?? 0) + 1);
    if (ascName) ascCounts.set(ascName, (ascCounts.get(ascName) ?? 0) + 1);
    parsed.push({
      rank: Math.trunc(Number(entry['rank'] || n)),
      character_name: String(ch['name'] || `Rank_${n}`),
      account_name: acct['name'] ? String(acct['name']) : null,
      class_name: baseCls,
      ascendancy_name: ascName,
      level: lvl,
      experience: exp,
      dead,
      delve_depth: depthInt,
    });
  });
  if (!parsed.length || poe1 > parsed.length) {
    notes.push(`Rejected legacy PoE1 ladder response on '${leagueName}' (${poe1} non-PoE2 entries; legacy /api/ladders ignores realm=poe2).`);
    return null;
  }
  const sampled = parsed.length;
  const total = Math.trunc(Number(obj.total || sampled));
  const byCount = (a: [string, number], b: [string, number]): number => b[1] - a[1] || cmpStr(a[0], b[0]);
  const ascShares: AscendancyShareEntry[] = [...ascCounts].sort(byCount).map(([asc, cnt]) => ({
    ascendancy_name: asc, zh: zhTwName(asc, ['ascendancy']), class_name: idx.ascToClass.get(asc)!, share_pct: round((cnt / sampled) * 100, 2), character_count: cnt, trend: 0,
  }));
  const clsShares: ClassShareEntry[] = [...clsCounts].sort(byCount).map(([c, cnt]) => ({
    class_name: c, zh: zhTwName(c, ['class']), share_pct: round((cnt / sampled) * 100, 2), character_count: cnt,
    ascendancies: ascShares.filter(a => a.class_name === c).map(a => a.ascendancy_name),
  }));
  const xp = [...parsed].sort((a, b) => a.rank - b.rank || (b.experience ?? 0) - (a.experience ?? 0) || b.level - a.level).slice(0, 10);
  const delve = parsed.filter(r => r.delve_depth !== null && r.delve_depth > 0).sort((a, b) => (b.delve_depth ?? 0) - (a.delve_depth ?? 0)).slice(0, 10);
  return {
    league_name: leagueName, mode, hardcore: mode === 'hc_trade' || mode === 'hc_ssf', ssf: mode === 'ssf' || mode === 'hc_ssf',
    source: 'ggg_public_ladder', total_characters: total, sampled_characters: sampled, level_100_count: lv100, dead_count: deadCnt,
    min_level: levels.length ? Math.min(...levels) : null, max_level: levels.length ? Math.max(...levels) : null, unlisted_share_pct: 0,
    ascendancy_shares: ascShares, class_shares: clsShares, xp_leaders: xp, delve_leaders: delve,
  };
}

/** Composite S/A/B/C tiers from ladder shares + curated bossing/mapping profiles. */
export function computeAscendancyRankings(modeMap: Partial<Record<LadderMode, LadderModeSnapshot>>, treeVersion?: string): AscendancyTierEntry[] {
  const idx = metaIndex(treeVersion);
  const share = (m: LadderMode): Map<string, number> => new Map((modeMap[m]?.ascendancy_shares ?? []).map(e => [e.ascendancy_name, e.share_pct]));
  const sc = share('sc_trade'), hc = share('hc_trade'), ssf = share('ssf'), hcssf = share('hc_ssf');
  const scored: Array<[number, string, Omit<AscendancyTierEntry, 'rank' | 'tier' | 'composite_score'>]> = [];
  for (const [name, d] of idx.ascDetailsByName) {
    const scP = sc.get(name) ?? 0, hcP = hc.get(name) ?? 0, ssfP = ssf.get(name) ?? 0, hcssfP = hcssf.get(name) ?? 0;
    const prof = ASCENDANCY_PROFILES[name] ?? {};
    const boss = Number(prof.boss_bonus ?? 7.8);
    const map = Number(prof.map_bonus ?? 7.8);
    const scPts = Math.min(38, scP <= 12 ? scP * 2.1 : 25.2 + (scP - 12) * 0.64);
    const hcPts = Math.min(24, hcP * 1.45);
    const ssfPts = Math.min(18, ssfP * 0.95 + hcssfP * 0.45);
    const mechPts = (boss + map) * 1.05;
    const composite = round(scPts + hcPts + ssfPts + mechPts, 2);
    const hcScore = hcP * 1.5 + hcssfP * 0.8 + (boss - 7.5) * 3;
    const ssfScore = ssfP * 1.6 + hcssfP * 0.7 + (map - 7.5) * 2.5;
    const bossScore = boss * 10 + Math.min(12, scP * 0.5 + hcP * 0.4);
    const mapScore = map * 10 + Math.min(12, scP * 0.6 + ssfP * 0.3);
    scored.push([composite, name, {
      ascendancy_name: name, zh: d.zh, class_name: d.class_name,
      sc_share_pct: round(scP, 2), hc_share_pct: round(hcP, 2), ssf_share_pct: round(ssfP, 2), hcssf_share_pct: round(hcssfP, 2),
      bossing_tier: scoreToTier(bossScore, 99, 90, 83), mapping_tier: scoreToTier(mapScore, 99, 90, 83),
      hc_viability_tier: scoreToTier(hcScore, 20, 8, 3.2), ssf_viability_tier: scoreToTier(ssfScore, 18, 7.5, 3),
      signature_notables: d.notable_names.slice(0, 4), meta_archetypes: [...(prof.archetypes ?? [])],
    }]);
  }
  scored.sort((a, b) => b[0] - a[0] || cmpStr(a[1], b[1]));
  return scored.map(([comp, , rest], i) => ({ rank: i + 1, tier: scoreToTier(comp, 48, 26, 18.5), composite_score: comp, ...rest }));
}

export interface LadderMetaOptions {
  http: Http;
  league?: string;
  topN?: number;
  forceRefresh?: boolean;
  /** Also fetch the other three ladder modes (poe2brain gets those from poe.ninja). Default false. */
  allModes?: boolean;
  ttlSeconds?: number;
  now?: () => number;
  treeVersion?: string;
}

/** Live ladder class/ascendancy shares from the official GGG ladder API + tier rankings. */
export async function getLadderMeta(opts: LadderMetaOptions): Promise<LadderMetaReport> {
  const league = opts.league ?? DEFAULT_LEAGUE;
  const topN = opts.topN ?? 200;
  const ttl = opts.ttlSeconds ?? DEFAULT_META_TTL_SECONDS;
  const now = opts.now ?? (() => Date.now() / 1000);
  metaIndex(opts.treeVersion);
  const family = leagueFamilyNames(league);
  const requested = modeForLeagueName(league, family);
  const notes: string[] = [];
  const limit = Math.max(1, Math.min(topN, 200));

  const fetchMode = async (mode: LadderMode): Promise<LadderModeSnapshot | null> => {
    const name = family[mode];
    const url = gggLadderUrl(name, limit);
    const cached = ladderCache.get(url);
    let raw: unknown;
    if (cached && !opts.forceRefresh && now() - cached.at <= ttl) raw = cached.data;
    else {
      try {
        raw = await opts.http({ url, bucket: 'ladder' });
        ladderCache.set(url, { at: now(), data: raw });
      } catch (e) {
        if (cached) raw = cached.data; // stale on error
        else {
          notes.push(`GGG ladder API (${name}) unreachable (${e instanceof Error ? e.name : 'Error'}${e instanceof Error && e.message ? `: ${e.message}` : ''}).`);
          return null;
        }
      }
    }
    return parseGggLadder(raw, name, mode, topN, notes, opts.treeVersion);
  };

  const modes: LadderMode[] = opts.allModes ? ['sc_trade', 'hc_trade', 'ssf', 'hc_ssf'] : [requested];
  const breakdown: Partial<Record<LadderMode, LadderModeSnapshot>> = {};
  for (const m of modes) { const s = await fetchMode(m); if (s) breakdown[m] = s; }
  let primary = breakdown[requested];
  if (!primary) {
    primary = {
      league_name: league, mode: requested, hardcore: requested === 'hc_trade' || requested === 'hc_ssf', ssf: requested === 'ssf' || requested === 'hc_ssf',
      source: 'offline_empty', total_characters: 0, sampled_characters: 0, level_100_count: null, dead_count: null, min_level: null, max_level: null,
      unlisted_share_pct: 0, ascendancy_shares: [], class_shares: [], xp_leaders: [], delve_leaders: [],
    };
    breakdown[requested] = primary;
  }
  return {
    league, patch: POE2_PATCH, top_n: topN, ttl_seconds: ttl, divine_exalted: null, primary_mode: primary, mode_breakdown: breakdown,
    chase_demand_signals: [], ascendancy_rankings: computeAscendancyRankings(breakdown, opts.treeVersion), source_notes: notes,
  };
}
