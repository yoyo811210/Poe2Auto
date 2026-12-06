// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
// PoE2 0.5.5 Precursor Tablet catalog (SQLite), EN/ZH resolvers, want+avoid stash regex compiler,
// Ctrl+C tablet inspector with keep / sell / reroll verdicts, and the 3-slot Map Device planner.
import { brainDataDir, json, rows } from '../db.ts';
import { bi, coerceStrList, parseClipboardItem, POE2_PATCH, pyRepr, pyRound } from './common.ts';
import type { AffixSide, Bilingual, ParsedClipboardItem } from './common.ts';
import { STANDARD_TOOLTIP_BOILERPLATE } from './presets.ts';
import { compileMinimalStashRegex, POE2_STASH_REGEX_MAX_CHARS, renderRollEndpoints, sanitizeStatText } from './stash.ts';
import type { CompiledStashRegex, TargetGroup } from './stash.ts';
import {
  ALL_TABLET_SLUGS,
  DEFAULT_FALLBACK_SLOTS,
  GOAL_ALIASES,
  GOAL_BLUEPRINTS,
  MOD_VALUE_TAGS,
  PLURAL_NORMALIZATIONS,
  POE2_MAP_DEVICE_MAX_TABLET_SLOTS,
  PRESET_ALIASES,
  TABLET_ALIASES,
  TABLET_REGEX_PRESET_SPECS,
  ZH_TABLET_KEYWORD_MAP,
} from './tabletData.ts';
import type { RegexPresetSpec, SlotBlueprint, TabletBudget, TabletGoal, TabletToolMode, TabletVerdict } from './tabletData.ts';

export interface TabletModOption {
  modId: string;
  affixSide: 'prefix' | 'suffix';
  affixName: string;
  statText: string;
  weight: number;
  rollProbabilityPct: number;
  valueTags: string[];
}

export interface MatchedTabletMod {
  rawText: string;
  domain: string;
  matched: boolean;
  modId: string | null;
  affixSide: 'prefix' | 'suffix' | null;
  affixName: string | null;
  canonicalStatText: string | null;
  rollProbabilityPct: number | null;
  rollQualityPct: number | null;
  valueTags: string[];
}

export interface TabletClipboardEvaluation {
  itemName: string;
  resolvedBase: string;
  rarity: string;
  itemLevel: number | null;
  corrupted: boolean;
  canModify: boolean;
  usesRemaining: number | null;
  implicitLines: string[];
  prefixCount: number;
  suffixCount: number;
  maxPrefixesForRarity: number;
  maxSuffixesForRarity: number;
  openPrefixSlots: number;
  openSuffixSlots: number;
  matchedMods: MatchedTabletMod[];
  unmatchedExplicitLines: string[];
  score: number;
  verdict: TabletVerdict;
  verdictReasons: Bilingual[];
  actionHints: Bilingual[];
}

export interface TabletInspectReport {
  patch: string;
  tabletBase: string;
  baseGroupSlug: string;
  zhName: string | null;
  itemClass: string;
  dropLevel: number;
  maxPrefixes: number;
  maxSuffixes: number;
  implicitEffect: string;
  defaultUses: number;
  prefixPoolCount: number;
  suffixPoolCount: number;
  prefixTotalWeight: number;
  suffixTotalWeight: number;
  prefixes: TabletModOption[];
  suffixes: TabletModOption[];
  excludedCorruptedModCount: number;
  itemEvaluation: TabletClipboardEvaluation | null;
  mapDeviceNotes: Bilingual[];
}

export interface TabletSlotPlan {
  slot: number;
  tabletBase: string;
  baseGroupSlug: string;
  zhName: string | null;
  role: Bilingual;
  targetRarity: 'Magic (1P+1S)' | 'Rare (2P+2S)';
  targetPrefixes: TabletModOption[];
  targetSuffixes: TabletModOption[];
  anyTargetPrefixProbabilityPct: number;
  anyTargetSuffixProbabilityPct: number;
  combined1p1sProbabilityPct: number;
  expectedRolls1p1s: number | null;
  combined2p2sAtLeastOneEachPct: number;
  slotRegex: CompiledStashRegex;
}

export interface TabletPlanReport {
  patch: string;
  goal: TabletGoal;
  budget: TabletBudget;
  requestedSlots: number;
  effectiveSlots: number;
  maxMapDeviceSlots: number;
  avoidedMechanics: string[];
  atlasMaster: string;
  atlasMasterNodes: Bilingual[];
  slots: TabletSlotPlan[];
  stashRegex: CompiledStashRegex;
  mapDeviceNotes: Bilingual[];
  atlasSynergyNotes: Bilingual[];
  warnings: Bilingual[];
}

export interface TabletRegexReport {
  patch: string;
  tablets: string[];
  preset: string | null;
  wantQueries: string[];
  avoidQueries: string[];
  wantRegex: CompiledStashRegex;
  avoidRegex: CompiledStashRegex | null;
  combinedRegex: string | null;
  charLength: number;
  withinClientLimit: boolean;
  falseNegatives: number;
  falsePositives: number;
  matchedWantMods: TabletModOption[];
  matchedAvoidMods: TabletModOption[];
  unmatchedQueries: string[];
}

export interface TabletBaseRecord {
  baseName: string;
  slug: string;
  /** Traditional Chinese (zh-TW) name. */
  zhName: string | null;
  /** Every Chinese name (zh-TW, zh-CN) for resolution. */
  zhNames: string[];
  itemClass: string;
  dropLevel: number;
  maxPrefixes: number;
  maxSuffixes: number;
  implicitEffect: string;
  defaultUses: number;
  prefixes: TabletModOption[];
  suffixes: TabletModOption[];
  prefixTotalWeight: number;
  suffixTotalWeight: number;
  excludedCorruptedCount: number;
}

const USES_REMAINING_RE = /(\d+)(?:\(\d+-\d+\))?\s+uses remaining/i;
const TABLET_IMPLICIT_LINE_RE = /^(?:\d+(?:\(\d+-\d+\))?\s+uses remaining|Adds .+ to a Map|Empowers the Map Boss of a Map|Maps contain an? .+ Encounter)$/i;
const ROLL_RANGE_CAPTURE_RE = /\(([+-]?\d+(?:\.\d+)?)\s*-\s*([+-]?\d+(?:\.\d+)?)\)/g;
const NUMBER_RE = /[+-]?\d+(?:\.\d+)?/g;
const MAGIC_SUFFIX_AFTER_TABLET_RE = /(\btablet)\s+of\b.*$/i;

// ------------------------------------------------------------------------------------------
// Catalog
// ------------------------------------------------------------------------------------------

export function cleanTabletStatText(statText: string): string {
  const s = sanitizeStatText(statText);
  if (!s) return '';
  const kept = s.split('\n').filter(ln => !ln.startsWith('% '));
  return kept.length ? kept.join('\n') : s;
}

export function valueTagsForMod(modId: string, cleanText: string): string[] {
  const fixed = MOD_VALUE_TAGS[modId];
  if (fixed) return [...fixed];
  const low = cleanText.toLowerCase();
  const tags: string[] = [];
  if (low.includes('pack size')) tags.push('pack_size', 'density', 'top_tier');
  if (low.includes('rarity of items')) tags.push('item_rarity', 'currency', 'top_tier');
  if (low.includes('rare monster')) tags.push('rare_monsters', 'density', 'high_value');
  if (low.includes('waystone')) tags.push('waystone_sustain', 'high_value');
  if (low.includes('experience')) tags.push('xp', 'high_value');
  if (low.includes('chance to contain')) tags.push('extra_content_chance', 'low_value');
  return [...new Set(tags.length ? tags : ['utility'])];
}

export function normalizeMatchText(text: string): string {
  let norm = text.trim().toLowerCase().replace(ROLL_RANGE_CAPTURE_RE, '#');
  norm = norm.replace(NUMBER_RE, '#');
  norm = norm.replaceAll('+#', '#');
  norm = norm.replace(/\bin your maps\b/g, 'in map');
  norm = norm.replace(/\bin maps\b/g, 'in map');
  norm = norm.replace(/\s+/g, ' ').trim();
  for (const [plural, singular] of PLURAL_NORMALIZATIONS) norm = norm.replace(new RegExp(`\\b${plural}\\b`, 'g'), singular);
  return norm;
}

function parseTabletImplicit(implicitsJson: string): [string, number] {
  const entries = json<unknown[]>(implicitsJson, []);
  const effect: string[] = [];
  let uses = 10;
  for (const entry of Array.isArray(entries) ? entries : []) {
    for (const raw of String(entry).split(/\r?\n/)) {
      const ln = raw.trim();
      if (!ln) continue;
      const m = USES_REMAINING_RE.exec(ln);
      if (m) uses = Number(m[1]);
      else effect.push(ln);
    }
  }
  return [effect.length ? effect.join(' / ') : 'Modifies a Map', uses];
}

function zhNamesByEn(likePattern: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const data = rows<{ en_name: string; locale: string; zh_name: string }>(`
    SELECT en_name, locale, zh_name FROM entity_names
    WHERE category = 'base_item' AND en_name LIKE ?
    ORDER BY CASE locale WHEN 'zh-TW' THEN 0 WHEN 'zh-CN' THEN 1 ELSE 2 END`, likePattern);
  for (const r of data) {
    const list = out.get(r.en_name) ?? [];
    if (!list.includes(r.zh_name)) list.push(r.zh_name);
    out.set(r.en_name, list);
  }
  return out;
}

const catalogCache = new Map<string, Record<string, TabletBaseRecord>>();

/** All 8 live Precursor Tablet bases with their non-corrupted SQLite mod pools (cached). */
export function getTabletCatalog(): Record<string, TabletBaseRecord> {
  const key = brainDataDir();
  const hit = catalogCache.get(key);
  if (hit) return hit;
  const baseRows = rows<{ name: string; item_class: string; poe2db_slug: string | null; drop_level: number; max_prefixes: number; max_suffixes: number; implicits_json: string | null }>(`
    SELECT name, item_class, poe2db_slug, drop_level, max_prefixes, max_suffixes, implicits_json
    FROM base_items WHERE item_class = 'TowerAugmentation' AND is_live_poe2 = 1 ORDER BY poe2db_slug`);
  const zh = zhNamesByEn('%Tablet%');
  const modRows = rows<{ base_group_slug: string; source_pool: string; affix_side: string; mod_id: string; affix_name: string | null; weight: number; stat_text: string }>(`
    SELECT base_group_slug, source_pool, affix_side, mod_id, affix_name, weight, stat_text
    FROM mod_tiers WHERE base_group_slug LIKE '%_Tablet' AND stat_text != ''
    ORDER BY base_group_slug, affix_side, mod_id`);
  type RawMod = { modId: string; affixName: string; statText: string; weight: number };
  const grouped = new Map<string, { prefix: RawMod[]; suffix: RawMod[] }>();
  const excluded = new Map<string, number>();
  for (const r of modRows) {
    const slug = String(r.base_group_slug);
    const side = String(r.affix_side);
    if ((side !== 'prefix' && side !== 'suffix') || r.source_pool === 'corruption_upgrade') {
      excluded.set(slug, (excluded.get(slug) ?? 0) + 1);
      continue;
    }
    const clean = cleanTabletStatText(String(r.stat_text));
    if (!clean) continue;
    let g = grouped.get(slug);
    if (!g) { g = { prefix: [], suffix: [] }; grouped.set(slug, g); }
    g[side].push({ modId: String(r.mod_id), affixName: String(r.affix_name || r.mod_id).trim(), statText: clean, weight: Number(r.weight) });
  }
  const catalog: Record<string, TabletBaseRecord> = {};
  for (const br of baseRows) {
    const slug = String(br.poe2db_slug ?? '');
    if (!slug) continue;
    const g = grouped.get(slug) ?? { prefix: [], suffix: [] };
    const pTotal = g.prefix.reduce((a, m) => a + m.weight, 0);
    const sTotal = g.suffix.reduce((a, m) => a + m.weight, 0);
    const toOpt = (m: RawMod, side: 'prefix' | 'suffix', total: number): TabletModOption => ({
      modId: m.modId,
      affixSide: side,
      affixName: m.affixName,
      statText: m.statText,
      weight: m.weight,
      rollProbabilityPct: total > 0 ? pyRound(100 * m.weight / total, 4) : 0,
      valueTags: valueTagsForMod(m.modId, m.statText),
    });
    const [implicitEffect, defaultUses] = parseTabletImplicit(String(br.implicits_json ?? '[]'));
    const names = zh.get(br.name) ?? [];
    catalog[slug] = {
      baseName: br.name,
      slug,
      zhName: names[0] ?? null,
      zhNames: names,
      itemClass: br.item_class,
      dropLevel: Number(br.drop_level),
      maxPrefixes: Number(br.max_prefixes),
      maxSuffixes: Number(br.max_suffixes),
      implicitEffect,
      defaultUses,
      prefixes: g.prefix.map(m => toOpt(m, 'prefix', pTotal)),
      suffixes: g.suffix.map(m => toOpt(m, 'suffix', sTotal)),
      prefixTotalWeight: pTotal,
      suffixTotalWeight: sTotal,
      excludedCorruptedCount: excluded.get(slug) ?? 0,
    };
  }
  catalogCache.set(key, catalog);
  return catalog;
}

/** Resolve an EN/ZH tablet name, Magic nameplate or alias to its `*_Tablet` slug. */
export function resolveTabletSlug(query: string, catalog: Record<string, TabletBaseRecord> = getTabletCatalog()): string {
  const raw = query.trim();
  if (!raw) throw new Error('Empty tablet name. Expected one of: ' + ALL_TABLET_SLUGS.join(', '));
  const low = raw.toLowerCase();
  const norm = low.replace(/[\s_-]+/g, ' ').trim();
  const baseNorm = norm.replace(MAGIC_SUFFIX_AFTER_TABLET_RE, '$1').trim();
  const compact = baseNorm.replaceAll(' ', '');
  for (const cand of [raw, low, norm, norm.replaceAll(' ', '_'), baseNorm, baseNorm.replaceAll(' ', '_')]) {
    if (Object.hasOwn(TABLET_ALIASES, cand)) return TABLET_ALIASES[cand]!;
  }
  for (const [slug, rec] of Object.entries(catalog)) {
    const names = [slug.toLowerCase(), rec.baseName.toLowerCase()];
    if (names.includes(low) || names.includes(baseNorm)) return slug;
    if (rec.zhNames.includes(raw)) return slug;
  }
  const sorted = Object.entries(TABLET_ALIASES).sort((a, b) => b[0].length - a[0].length);
  for (const [alias, slug] of sorted) {
    if (alias === 'precursor tablet' || alias === 'generic' || alias === 'generic tablet') continue;
    if (baseNorm.includes(alias) || compact.includes(alias.replaceAll(' ', ''))) return slug;
  }
  if (baseNorm.includes('precursor tablet') || baseNorm === 'tablet') return 'Irradiated_Tablet';
  throw new Error(`Unknown Precursor Tablet ${pyRepr(query)}. Valid PoE2 0.5.5 tablets: ${ALL_TABLET_SLUGS.map(s => s.replaceAll('_', ' ')).join(', ')}.`);
}

/** Resolve an EN/ZH farming goal alias. */
export function resolveTabletGoal(goal: string): TabletGoal {
  const raw = goal.trim();
  const low = raw.toLowerCase();
  const norm = low.replace(/[\s-]+/g, '_').replace(/^_+|_+$/g, '');
  const spaced = low.replace(/[\s_-]+/g, ' ').trim();
  for (const cand of [raw, low, norm, spaced]) if (Object.hasOwn(GOAL_ALIASES, cand)) return GOAL_ALIASES[cand]!;
  const sorted = Object.entries(GOAL_ALIASES).sort((a, b) => b[0].length - a[0].length);
  for (const [alias, canonical] of sorted) if (low.includes(alias) || spaced.includes(alias)) return canonical;
  throw new Error(`Unknown tablet planning goal ${pyRepr(goal)}. Supported goals: ${[...new Set(Object.values(GOAL_ALIASES))].sort().join(', ')}.`);
}

/** Translate Chinese search keywords to English game text. */
export function translateTabletKeyword(query: string): string {
  let out = query.trim();
  for (const [zh, en] of ZH_TABLET_KEYWORD_MAP) if (out.includes(zh)) out = out.replaceAll(zh, ` ${en} `);
  return out.replace(/\s+/g, ' ').trim();
}

// ------------------------------------------------------------------------------------------
// Regex
// ------------------------------------------------------------------------------------------

function buildModRegexInputs(
  matched: Map<string, TabletModOption>,
  scope: readonly TabletModOption[],
  customGroups: readonly TargetGroup[] = [],
  neutralModIds: ReadonlySet<string> = new Set(),
): [TargetGroup[], string[]] {
  const groups: TargetGroup[] = [];
  for (const [modId, m] of matched) {
    const [lo, hi] = renderRollEndpoints(m.statText);
    groups.push([modId, lo === hi ? [lo] : [lo, hi]]);
  }
  groups.push(...customGroups);
  const excludedIds = new Set([...matched.keys(), ...neutralModIds]);
  const seen = new Set<string>();
  const neg = [...STANDARD_TOOLTIP_BOILERPLATE];
  for (const m of scope) {
    if (excludedIds.has(m.modId)) continue;
    for (const s of renderRollEndpoints(m.statText)) {
      if (!seen.has(s)) {
        seen.add(s);
        neg.push(s);
      }
    }
  }
  return [groups, neg];
}

function compileModsStashRegex(
  purpose: string,
  targets: readonly TabletModOption[],
  scope: readonly TabletModOption[],
  usageNote: Bilingual,
  neutralModIds?: ReadonlySet<string>,
  maxChars = POE2_STASH_REGEX_MAX_CHARS,
): CompiledStashRegex {
  const dedup = new Map<string, TabletModOption>();
  for (const m of targets) if (!dedup.has(m.modId)) dedup.set(m.modId, m);
  const [groups, neg] = buildModRegexInputs(dedup, scope, [], neutralModIds);
  return compileMinimalStashRegex(purpose, groups, neg, { maxChars, usageNote });
}

function matchQueryToMods(query: string, scope: readonly TabletModOption[]): TabletModOption[] {
  const ql = translateTabletKeyword(query).toLowerCase();
  const rawLow = query.trim().toLowerCase();
  if (!ql) return [];
  const tokens = ql.split(/\s+/).filter(Boolean);
  const hits: TabletModOption[] = [];
  for (const m of scope) {
    const hay = [m.modId, m.affixName, m.statText, ...m.valueTags].join(' ').toLowerCase();
    if (hay.includes(ql) || (rawLow && hay.includes(rawLow))) { hits.push(m); continue; }
    if (tokens.length > 1 && tokens.every(t => hay.includes(t))) hits.push(m);
  }
  return hits;
}

function resolveQueries(queries: readonly string[], scope: readonly TabletModOption[], unmatched: string[]): [Map<string, TabletModOption>, TargetGroup[]] {
  const matched = new Map<string, TabletModOption>();
  const custom: TargetGroup[] = [];
  for (const q of queries) {
    const hits = matchQueryToMods(q, scope);
    if (hits.length) for (const h of hits) matched.set(h.modId, h);
    else {
      unmatched.push(q);
      const t = translateTabletKeyword(q);
      custom.push([q, [t || q]]);
    }
  }
  return [matched, custom];
}

export interface TabletRegexOptions {
  tablets?: readonly string[] | string | null;
  want?: readonly string[] | string | null;
  avoid?: readonly string[] | string | null;
  preset?: string | null;
  maxChars?: number;
}

/** Verified <=50-char want (and negated avoid) regexes against the tablets' SQLite mod pools. */
export function compileTabletRegex(opts: TabletRegexOptions = {}): TabletRegexReport {
  const catalog = getTabletCatalog();
  const maxChars = opts.maxChars ?? POE2_STASH_REGEX_MAX_CHARS;
  let spec: RegexPresetSpec | null = null;
  if (opts.preset && opts.preset.trim()) {
    const pkey = opts.preset.trim().toLowerCase().replace(/[\s-]+/g, '_');
    const canonical = PRESET_ALIASES[pkey];
    if (!canonical) throw new Error(`Unknown tablet regex preset ${pyRepr(opts.preset)}. Valid presets: ${Object.keys(TABLET_REGEX_PRESET_SPECS).sort().join(', ')}.`);
    spec = TABLET_REGEX_PRESET_SPECS[canonical]!;
  }
  let slugs: string[] = [];
  let explicit = false;
  for (const t of coerceStrList(opts.tablets, false)) {
    explicit = true;
    const s = resolveTabletSlug(t, catalog);
    if (!slugs.includes(s)) slugs.push(s);
  }
  if (!slugs.length) slugs = spec ? [...spec.defaultTablets] : [...ALL_TABLET_SLUGS];
  else if (explicit && spec && !slugs.some(s => spec!.defaultTablets.includes(s))) {
    throw new Error(`Preset ${pyRepr(spec.name)} targets ${spec.defaultTablets.map(s => catalog[s]!.baseName).join(', ')}, which is incompatible with tablets=[${slugs.map(s => catalog[s]!.baseName).join(', ')}].`);
  }
  const scopeById = new Map<string, TabletModOption>();
  for (const slug of slugs) {
    const rec = catalog[slug]!;
    for (const m of [...rec.prefixes, ...rec.suffixes]) if (!scopeById.has(m.modId)) scopeById.set(m.modId, m);
  }
  const scope = [...scopeById.values()];
  const wantQ = coerceStrList(opts.want, false);
  const avoidQ = coerceStrList(opts.avoid, false);
  const unmatched: string[] = [];
  const matchedWant = new Map<string, TabletModOption>();
  if (spec) for (const mid of spec.targetModIds) { const m = scopeById.get(mid); if (m) matchedWant.set(mid, m); }
  const [queried, customWant] = resolveQueries(wantQ, scope, unmatched);
  for (const [k, v] of queried) matchedWant.set(k, v);
  if (!matchedWant.size && !customWant.length) {
    for (const m of scope.filter(x => x.valueTags.includes('top_tier')).slice(0, 5)) matchedWant.set(m.modId, m);
  }
  const [wg, wn] = buildModRegexInputs(matchedWant, scope, customWant);
  const wantRx = compileMinimalStashRegex(spec ? `tablet_want_${spec.name}` : 'tablet_want', wg, wn, {
    maxChars,
    usageNote: spec ? spec.description : bi('貼到倉庫搜尋，標記符合條件的碑牌。', 'Paste into PoE2 Stash Search to highlight matching Precursor Tablets.'),
  });
  let matchedAvoid = new Map<string, TabletModOption>();
  let avoidRx: CompiledStashRegex | null = null;
  if (avoidQ.length) {
    const [ma, customAvoid] = resolveQueries(avoidQ, scope, unmatched);
    matchedAvoid = ma;
    const [ag, an] = buildModRegexInputs(ma, scope, customAvoid);
    avoidRx = compileMinimalStashRegex('tablet_avoid', ag, an, {
      negate: true,
      maxChars,
      usageNote: bi(`反向倉庫搜尋（\`!"..."\`），隱藏含有避開詞綴（${avoidQ.join('、')}）的碑牌。`, `Negated PoE2 Stash Search (\`!"..."\`) hiding Precursor Tablets containing avoided modifiers (${avoidQ.join(', ')}).`),
    });
  }
  let combined: string | null = null;
  let charLength: number;
  let within: boolean;
  if (avoidRx) {
    const cand = `${wantRx.regex} ${avoidRx.regex}`;
    if (cand.length <= maxChars) combined = cand;
    charLength = cand.length;
    within = wantRx.withinClientLimit && avoidRx.withinClientLimit && cand.length <= maxChars;
  } else {
    charLength = wantRx.charLength;
    within = wantRx.withinClientLimit;
  }
  return {
    patch: POE2_PATCH,
    tablets: slugs.map(s => catalog[s]!.baseName),
    preset: spec ? spec.name : null,
    wantQueries: wantQ,
    avoidQueries: avoidQ,
    wantRegex: wantRx,
    avoidRegex: avoidRx,
    combinedRegex: combined,
    charLength,
    withinClientLimit: within,
    falseNegatives: wantRx.falseNegatives + (avoidRx?.falseNegatives ?? 0),
    falsePositives: wantRx.falsePositives + (avoidRx?.falsePositives ?? 0),
    matchedWantMods: [...matchedWant.values()],
    matchedAvoidMods: [...matchedAvoid.values()],
    unmatchedQueries: unmatched,
  };
}

// ------------------------------------------------------------------------------------------
// Inspect
// ------------------------------------------------------------------------------------------

function extractUsesRemaining(parsed: ParsedClipboardItem, rawText: string): number | null {
  for (const m of parsed.mods) {
    const hit = USES_REMAINING_RE.exec(m.rawText);
    if (hit) return Number(hit[1]);
  }
  const h = USES_REMAINING_RE.exec(rawText);
  return h ? Number(h[1]) : null;
}

export function computeRollQuality(values: readonly number[], templateText: string): number | null {
  const ranges = [...templateText.matchAll(ROLL_RANGE_CAPTURE_RE)];
  if (!ranges.length || !values.length) return values.length ? 100 : null;
  const scores: number[] = [];
  const n = Math.min(values.length, ranges.length);
  for (let i = 0; i < n; i++) {
    const lo = Number(ranges[i]![1]);
    const hi = Number(ranges[i]![2]);
    if (hi <= lo) scores.push(100);
    else scores.push(Math.max(0, Math.min(100, 100 * (values[i]! - lo) / (hi - lo))));
  }
  return scores.length ? pyRound(scores.reduce((a, b) => a + b, 0) / scores.length, 1) : null;
}

function matchTabletExplicitMod(line: string, affixName: string | null, affixSide: AffixSide | null, values: readonly number[], pool: readonly TabletModOption[]): [TabletModOption | null, number | null] {
  const normLine = normalizeMatchText(line);
  for (const opt of pool) if (normalizeMatchText(opt.statText) === normLine) return [opt, computeRollQuality(values, opt.statText)];
  for (const opt of pool) {
    const normOpt = normalizeMatchText(opt.statText);
    if (normLine && (normOpt.includes(normLine) || normLine.includes(normOpt))) return [opt, computeRollQuality(values, opt.statText)];
  }
  if (affixName) {
    const an = affixName.trim().toLowerCase();
    for (const opt of pool) {
      if (opt.affixName.toLowerCase() === an && (affixSide === null || affixSide === opt.affixSide)) return [opt, computeRollQuality(values, opt.statText)];
    }
  }
  return [null, null];
}

const RARITY_TITLE: Record<string, [string, string]> = {
  normal: ['普通', 'Normal'], magic: ['魔法', 'Magic'], rare: ['稀有', 'Rare'], unique: ['傳奇', 'Unique'], gem: ['寶石', 'Gem'], currency: ['通貨', 'Currency'],
};

function scoreAndEvaluate(parsed: ParsedClipboardItem, rawText: string, rec: TabletBaseRecord, mismatch: Bilingual | null): TabletClipboardEvaluation {
  const pool = [...rec.prefixes, ...rec.suffixes];
  const uses = extractUsesRemaining(parsed, rawText);
  const implicit: string[] = [];
  const matched: MatchedTabletMod[] = [];
  const unmatched: string[] = [];
  for (const mod of parsed.mods) {
    const line = mod.rawText.trim();
    if (!line) continue;
    if (mod.domain === 'implicit' || TABLET_IMPLICIT_LINE_RE.test(line)) {
      if (!implicit.includes(line)) implicit.push(line);
      continue;
    }
    const [hit, rq] = matchTabletExplicitMod(line, mod.affixName, mod.affixSide, mod.values, pool);
    if (hit) {
      matched.push({ rawText: line, domain: mod.domain, matched: true, modId: hit.modId, affixSide: hit.affixSide, affixName: hit.affixName, canonicalStatText: hit.statText, rollProbabilityPct: hit.rollProbabilityPct, rollQualityPct: rq, valueTags: [...hit.valueTags] });
    } else {
      unmatched.push(line);
      matched.push({ rawText: line, domain: mod.domain, matched: false, modId: null, affixSide: mod.affixSide === 'prefix' || mod.affixSide === 'suffix' ? mod.affixSide : null, affixName: mod.affixName, canonicalStatText: null, rollProbabilityPct: null, rollQualityPct: null, valueTags: [] });
    }
  }
  const pc = matched.filter(m => m.affixSide === 'prefix').length;
  const sc = matched.filter(m => m.affixSide === 'suffix').length;
  let maxP: number;
  let maxS: number;
  if (parsed.rarity === 'normal') [maxP, maxS] = [0, 0];
  else if (parsed.rarity === 'magic') [maxP, maxS] = [1, 1];
  else [maxP, maxS] = [rec.maxPrefixes, rec.maxSuffixes];
  const openP = Math.max(0, maxP - pc);
  const openS = Math.max(0, maxS - sc);

  let score = 0;
  let top = 0;
  let high = 0;
  let mechTopSuffix = false;
  let strongPrefix = false;
  let lowOnly = true;
  let mech = rec.slug.replace('_Tablet', '').toLowerCase();
  if (mech === 'overseer') mech = 'boss_rush';
  else if (mech === 'irradiated') mech = 'waystone_sustain';
  for (const mm of matched) {
    if (!mm.matched) continue;
    const tags = new Set(mm.valueTags);
    const rq = mm.rollQualityPct !== null ? mm.rollQualityPct / 100 : 0.5;
    if (tags.has('top_tier')) {
      score += 30 + 5 * rq;
      top++;
      lowOnly = false;
      if (mm.affixSide === 'prefix') strongPrefix = true;
      if (mm.affixSide === 'suffix' && tags.has(mech)) mechTopSuffix = true;
    } else if (tags.has('high_value')) {
      score += 20 + 4 * rq;
      high++;
      lowOnly = false;
      if (mm.affixSide === 'prefix') strongPrefix = true;
    } else if (tags.has('mid_value')) {
      score += 12 + 2 * rq;
      lowOnly = false;
    } else if (tags.has('low_value')) {
      score += 4;
    } else {
      score += 9;
      lowOnly = false;
    }
  }
  if (strongPrefix && mechTopSuffix) score += 12;
  if (top >= 3) score += 8;
  if (uses !== null && uses <= 3) score -= 10;
  score = pyRound(Math.max(0, Math.min(100, score)), 1);

  const reasons: Bilingual[] = [];
  const hints: Bilingual[] = [];
  if (mismatch) reasons.push(mismatch);
  const depleted = uses !== null && uses <= 3;
  if (depleted) reasons.push(bi(`只剩 ${uses} 次使用次數——轉賣價值降低，建議自己用掉。`, `Only ${uses} use(s) remaining — reduced resale liquidity; better to self-run.`));
  const zhBase = rec.zhName ?? rec.baseName;
  let verdict: TabletVerdict;
  if ((score >= 70 || (strongPrefix && mechTopSuffix && top >= 2)) && !depleted) {
    verdict = 'sell_high_value';
    reasons.push(bi(
      `高綜效的${zhBase}（${top} 個頂級詞綴、${high} 個高價值詞綴，分數 ${score}/100）——可高價交易，或作為 T15/T16 地圖裝置的主力強化碑牌。`,
      `High-synergy ${rec.baseName} (${top} top-tier mod(s), ${high} high-value mod(s), score ${score}/100) — premium trade or flagship T15/T16 Map Device juicing piece.`,
    ));
  } else if (score >= 34 || (top >= 1 && !lowOnly)) {
    verdict = 'keep';
    reasons.push(bi(
      `可用的${zhBase}（${top} 個頂級、${high} 個高價值詞綴，分數 ${score}/100）——值得放進地圖裝置使用。`,
      `Playable ${rec.baseName} (${top} top-tier, ${high} high-value mod(s), score ${score}/100) — worth running in the Map Device.`,
    ));
  } else {
    verdict = 'reroll';
    if (!matched.length) {
      const [rz, re] = RARITY_TITLE[parsed.rarity] ?? [parsed.rarity, parsed.rarity];
      reasons.push(bi(`沒有任何外加詞綴（${rz}${zhBase}）——放入地圖裝置前請先製作。`, `No explicit modifiers present (${re} ${rec.baseName}) — craft before slotting into the Map Device.`));
    } else {
      reasons.push(bi(`低價值詞綴組合（分數 ${score}/100）——缺少頂級的怪物群大小／稀有度／機制專屬倍增詞綴。`, `Low-value modifier roll (score ${score}/100) — lacks top-tier Pack Size / Rarity / mechanic-specific multipliers.`));
    }
  }
  if (parsed.corrupted) {
    hints.push(bi('碑牌已汙染——詞綴欄位已鎖定（無法使用增幅石、富豪石、崇高石或任何改造）。', 'Tablet is Corrupted — affix slots are locked (cannot Augment, Regal, Exalt, or modify).'));
  } else if (parsed.rarity === 'normal') {
    hints.push(bi('普通（0 詞綴）：放入前先用蛻變石 + 增幅石（1 前綴 + 1 後綴），或點金石（最多 2 前綴 + 2 後綴的稀有）。', 'Normal (0 mods): apply Orb of Transmutation + Augmentation (1P+1S) or Orb of Alchemy (up to 2P+2S Rare) before slotting.'));
  } else if (parsed.rarity === 'magic') {
    if (openP > 0 || openS > 0) {
      const side = openP > 0 ? 'prefix' : 'suffix';
      hints.push(bi(
        `魔法碑牌還有空的${side === 'prefix' ? '前綴' : '後綴'}欄位（上限 1 前綴 + 1 後綴）——使用前先用增幅石補上；若兩個詞綴都是頂級，再用富豪石 + 崇高石做成 2 前綴 + 2 後綴。`,
        `Magic tablet has an open ${side} slot (1P+1S cap) — slam Orb of Augmentation before running; Regal + Exalt to 2P+2S if both mods hit top-tier.`,
      ));
    } else if (verdict === 'keep' || verdict === 'sell_high_value') {
      hints.push(bi('詞綴優秀的滿詞綴魔法碑牌（1 前綴 + 1 後綴）——可直接使用，或用富豪石 + 崇高石做成 2 前綴 + 2 後綴的稀有（追求極致可再用遠古注能器收尾）。', 'Full 1P+1S Magic tablet with strong rolls — run as-is or Regal + Exalt toward a 2P+2S Rare (optionally finish with Ancient Infuser if min-maxing).'));
    } else {
      hints.push(bi('用點金石重做成新的稀有碑牌（0.5 版起會清除魔法詞綴）、在重鑄台 3 換 1，或拿去開低成本的輿圖路徑地圖。', 'Reforge as a fresh Rare with an Orb of Alchemy (wipes Magic mods in Patch 0.5+), 3-to-1 at the Reforging Bench, or spend on low-investment Atlas pathing maps.'));
    }
  } else if (openP > 0 || openS > 0) {
    hints.push(bi(
      `稀有碑牌還有空的詞綴欄位（${maxP} 前綴 + ${maxS} 後綴中空 ${openP} 前綴／${openS} 後綴）——若現有詞綴價值高，用崇高石補上。`,
      `Rare tablet has open affix slot(s) (${openP}P / ${openS}S open out of ${maxP}P+${maxS}S) — slam Exalted Orb(s) if existing mods are high-value.`,
    ));
  } else if (verdict === 'reroll') {
    hints.push(bi('詞綴不佳的滿詞綴稀有碑牌（2 前綴 + 2 後綴）——用混沌石替換 1 個隨機詞綴、在重鑄台 3 換 1，或拿去開低成本的輿圖路徑地圖。', 'Full 2P+2S Rare with weak rolls — swap 1 random mod with a Chaos Orb, 3-to-1 at the Reforging Bench, or spend on low-investment Atlas pathing maps.'));
  } else {
    hints.push(bi('已可放入個人地圖裝置的滿詞綴稀有碑牌（每張地圖最多 3 個碑牌）。', 'Full 2P+2S Rare ready for the personal Map Device (up to 3 Tablets per map).'));
  }
  if (unmatched.length) {
    hints.push(bi(`${unmatched.length} 行外加詞綴未對應到 ${rec.slug} 的 SQLite mod_tiers（可能是舊版字句或汙染專屬詞綴）。`, `${unmatched.length} explicit line(s) did not match ${rec.slug} SQLite mod_tiers (may be legacy phrasing or corruption-specific).`));
  }
  return {
    itemName: parsed.name || parsed.baseType,
    resolvedBase: rec.baseName,
    rarity: parsed.rarity,
    itemLevel: parsed.itemLevel,
    corrupted: parsed.corrupted,
    canModify: !parsed.corrupted,
    usesRemaining: uses,
    implicitLines: implicit,
    prefixCount: pc,
    suffixCount: sc,
    maxPrefixesForRarity: maxP,
    maxSuffixesForRarity: maxS,
    openPrefixSlots: openP,
    openSuffixSlots: openS,
    matchedMods: matched,
    unmatchedExplicitLines: unmatched,
    score,
    verdict,
    verdictReasons: reasons,
    actionHints: hints,
  };
}

/** Inspect a tablet's SQLite mod pool and/or evaluate a Ctrl+C tablet (English client text). */
export function inspectTablet(opts: { tablet?: string | null; itemText?: string | null }): TabletInspectReport {
  const { tablet, itemText } = opts;
  if (!(tablet && tablet.trim()) && !(itemText && itemText.trim())) throw new Error("Provide either `tablet` (e.g. 'breach' / '裂痕') or `item_text`.");
  const catalog = getTabletCatalog();
  let parsed: ParsedClipboardItem | null = null;
  let parsedSlug: string | null = null;
  if (itemText && itemText.trim()) {
    parsed = parseClipboardItem(itemText);
    const header = itemText.split('--------')[0]!.split(/\r?\n/).map(l => l.trim())
      .filter(l => l && !l.toLowerCase().startsWith('item class:') && !l.toLowerCase().startsWith('rarity:'));
    for (const cand of [parsed.baseType, parsed.name ?? '', ...header]) {
      if (!cand) continue;
      try {
        parsedSlug = resolveTabletSlug(cand, catalog);
        break;
      } catch { /* try next */ }
    }
  }
  let slug: string;
  let mismatch: Bilingual | null = null;
  if (tablet && tablet.trim()) {
    slug = resolveTabletSlug(tablet, catalog);
    if (parsedSlug && parsedSlug !== slug) {
      const a = catalog[parsedSlug]!;
      const b = catalog[slug]!;
      mismatch = bi(`剪貼簿物品看起來是${a.zhName ?? a.baseName}，已改用指定的${b.zhName ?? b.baseName}詞綴池評估。`, `Clipboard item appears to be ${a.baseName}, evaluated against requested ${b.baseName} pool.`);
    }
  } else if (parsedSlug !== null) {
    slug = parsedSlug;
  } else {
    throw new Error('Could not infer Precursor Tablet base from `item_text`; pass `tablet` explicitly.');
  }
  const rec = catalog[slug]!;
  const evaluation = parsed ? scoreAndEvaluate(parsed, itemText ?? '', rec, mismatch) : null;
  const notes: Bilingual[] = [
    bi('PoE2 0.5.5 地圖裝置規則：最多 3 個碑牌直接和換界石一起放入個人地圖裝置（0.1–0.3 版的失落高塔放置方式已移除）。',
      'PoE2 0.5.5 Map Device Rule: Socket up to 3 Precursor Tablets directly into the personal Map Device alongside your Waystone (obsolete 0.1–0.3 Lost Tower slotting is removed).'),
    bi(`詞綴上限：魔法碑牌最多 1 前綴 + 1 後綴；稀有碑牌最多 ${rec.maxPrefixes} 前綴 + ${rec.maxSuffixes} 後綴。每個碑牌初始有 ${rec.defaultUses} 次使用次數，每啟動一張地圖消耗 1 次（在 6 詞綴、0 次復活的換界石上死一次會失去該地圖的碑牌效果）。`,
      `Affix Caps: Magic tablets roll up to 1P+1S; Rare tablets roll up to ${rec.maxPrefixes}P+${rec.maxSuffixes}S. Each Tablet starts with ${rec.defaultUses} uses and consumes 1 use per Map activation (1 death on a 6-mod 0-revive Waystone forfeits the map's Tablet effects).`),
    bi('遠古注能器（瓦爾神廟通貨）會不可預測地改變並汙染碑牌。', 'Ancient Infuser (Vaal Temple currency) unpredictably modifies & Corrupts a Tablet.'),
  ];
  if (slug === 'Ritual_Tablet') {
    notes.push(bi('PoE2 0.5.5 禁忌儀式綜效：在聖花輿圖區塊上放入祭祀碑牌，會直接提高荒林精魂的密度。', 'Patch 0.5.5 Forbidden Rites Synergy: Slotting Ritual Tablets on Sacred Bloom Atlas clusters directly increases Viridian Wildwood Wisp density.'));
  } else if (slug === 'Irradiated_Tablet') {
    const per = pyRound(100 / Math.max(1, rec.suffixes.length), 2);
    notes.push(bi(
      `輻照會使區域／怪物等級 +1（把 T15/T16 地圖推到物品等級 81/82 的基底），且後綴池最小（${rec.suffixes.length} 個後綴 -> 每次後綴 ${per}%）。`,
      `Irradiated adds +1 Area/Monster Level (pushing T15/T16 maps to ilvl 81/82 bases) and has the tightest suffix pool (${rec.suffixes.length} suffixes -> ${per}% per suffix roll).`,
    ));
  }
  return {
    patch: POE2_PATCH,
    tabletBase: rec.baseName,
    baseGroupSlug: rec.slug,
    zhName: rec.zhName,
    itemClass: rec.itemClass,
    dropLevel: rec.dropLevel,
    maxPrefixes: rec.maxPrefixes,
    maxSuffixes: rec.maxSuffixes,
    implicitEffect: rec.implicitEffect,
    defaultUses: rec.defaultUses,
    prefixPoolCount: rec.prefixes.length,
    suffixPoolCount: rec.suffixes.length,
    prefixTotalWeight: rec.prefixTotalWeight,
    suffixTotalWeight: rec.suffixTotalWeight,
    prefixes: [...rec.prefixes],
    suffixes: [...rec.suffixes],
    excludedCorruptedModCount: rec.excludedCorruptedCount,
    itemEvaluation: evaluation,
    mapDeviceNotes: notes,
  };
}

// ------------------------------------------------------------------------------------------
// Planner
// ------------------------------------------------------------------------------------------

/** Exact probability of hitting >= 1 target in 2 weighted draws without replacement. */
export function probAtLeastOneInTwoDraws(pool: readonly TabletModOption[], targetIds: ReadonlySet<string>): number {
  const total = pool.reduce((a, m) => a + m.weight, 0);
  if (total <= 0 || !targetIds.size) return 0;
  const miss = pool.filter(m => !targetIds.has(m.modId));
  const missW = miss.reduce((a, m) => a + m.weight, 0);
  if (missW <= 0 || miss.length < 2) return 1;
  let bothMiss = 0;
  for (const m of miss) {
    const denom = total - m.weight;
    if (denom > 0) bothMiss += (m.weight / total) * ((missW - m.weight) / denom);
  }
  return Math.max(0, Math.min(1, 1 - bothMiss));
}

export interface TabletPlanOptions {
  goal?: string;
  slots?: number;
  budget?: TabletBudget;
  avoidMechanics?: readonly string[] | string | null;
}

/** Plan a 1-3 slot Map Device Precursor Tablet loadout with exact SQLite roll odds. */
export function planTablets(opts: TabletPlanOptions = {}): TabletPlanReport {
  const goal = resolveTabletGoal(opts.goal ?? 'currency');
  const budget = opts.budget ?? 'mid';
  const slots = opts.slots ?? POE2_MAP_DEVICE_MAX_TABLET_SLOTS;
  if (budget !== 'starter' && budget !== 'mid' && budget !== 'juice') throw new Error(`Unsupported budget ${pyRepr(String(budget))}; expected 'starter', 'mid', or 'juice'.`);
  const warnings: Bilingual[] = [];
  let effective = slots;
  if (slots > POE2_MAP_DEVICE_MAX_TABLET_SLOTS) {
    effective = POE2_MAP_DEVICE_MAX_TABLET_SLOTS;
    warnings.push(bi(
      `要求 ${slots} 個碑牌欄位，已限制為 ${POE2_MAP_DEVICE_MAX_TABLET_SLOTS} 個——PoE2 0.5.5 的個人地圖裝置最多可和換界石一起放 3 個碑牌（舊的失落高塔放置方式已移除）。`,
      `Requested ${slots} tablet slots, clamped to ${POE2_MAP_DEVICE_MAX_TABLET_SLOTS} — the PoE2 0.5.5 personal Map Device holds up to 3 Precursor Tablets alongside your Waystone (obsolete Lost Tower slotting was removed).`,
    ));
  } else if (slots < 1) {
    effective = 1;
    warnings.push(bi(`要求 ${slots} 個碑牌欄位，已限制為 1 個（最少 1 個）。`, `Requested ${slots} tablet slots, clamped to 1 (minimum 1 slot).`));
  }
  const catalog = getTabletCatalog();
  const avoidedSlugs = new Set<string>();
  const avoidedNames: string[] = [];
  for (const tok of coerceStrList(opts.avoidMechanics)) {
    try {
      const s = resolveTabletSlug(tok, catalog);
      if (!avoidedSlugs.has(s)) {
        avoidedSlugs.add(s);
        avoidedNames.push(catalog[s]!.baseName);
      }
    } catch {
      warnings.push(bi(`已忽略無法辨識的避開機制「${tok}」。`, `Ignored unrecognized avoided mechanic ${pyRepr(tok)}.`));
    }
  }
  const bp = GOAL_BLUEPRINTS[goal];
  let chosen: SlotBlueprint[] = [];
  for (const sb of bp.slots) {
    if (!avoidedSlugs.has(sb.slug)) chosen.push(sb);
    else {
      const r = catalog[sb.slug]!;
      warnings.push(bi(`已將預設 ${goal} 配置中要避開的${r.zhName ?? r.baseName}換成綜效最高的替代碑牌。`, `Replaced avoided ${r.baseName} from default ${goal} loadout with the highest-synergy available substitute.`));
    }
  }
  for (const fb of [...bp.fallbackSlugs, ...ALL_TABLET_SLUGS]) {
    if (chosen.length >= effective) break;
    if (avoidedSlugs.has(fb) || chosen.some(sb => sb.slug === fb)) continue;
    chosen.push(DEFAULT_FALLBACK_SLOTS[fb]!);
  }
  while (chosen.length < effective) {
    const legal = ALL_TABLET_SLUGS.find(s => !avoidedSlugs.has(s));
    if (!legal) throw new Error('Cannot plan tablets when all 8 Precursor Tablet types are avoided.');
    chosen.push(DEFAULT_FALLBACK_SLOTS[legal]!);
  }
  chosen = chosen.slice(0, effective);

  const slotPlans: TabletSlotPlan[] = [];
  const scopeMods: TabletModOption[] = [];
  const seenScope = new Set<string>();
  const allTargets: TabletModOption[] = [];
  const priority: TabletModOption[] = [];
  const targetRarity = budget === 'juice' ? 'Rare (2P+2S)' : 'Magic (1P+1S)';
  chosen.forEach((sb, i) => {
    const idx = i + 1;
    const rec = catalog[sb.slug]!;
    if (!seenScope.has(rec.slug)) {
      seenScope.add(rec.slug);
      scopeMods.push(...rec.prefixes, ...rec.suffixes);
    }
    const pById = new Map(rec.prefixes.map(m => [m.modId, m]));
    const sById = new Map(rec.suffixes.map(m => [m.modId, m]));
    const tp = sb.prefixIdsByBudget[budget].filter(id => pById.has(id)).map(id => pById.get(id)!);
    const ts = sb.suffixIdsByBudget[budget].filter(id => sById.has(id)).map(id => sById.get(id)!);
    const pHit = rec.prefixTotalWeight > 0 ? tp.reduce((a, m) => a + m.weight, 0) / rec.prefixTotalWeight : 0;
    const sHit = rec.suffixTotalWeight > 0 ? ts.reduce((a, m) => a + m.weight, 0) / rec.suffixTotalWeight : 0;
    const c11 = pHit * sHit;
    const p2 = probAtLeastOneInTwoDraws(rec.prefixes, new Set(tp.map(m => m.modId)));
    const s2 = probAtLeastOneInTwoDraws(rec.suffixes, new Set(ts.map(m => m.modId)));
    const zhBase = rec.zhName ?? rec.baseName;
    const slotRx = compileModsStashRegex(`tablet_slot_${idx}_${rec.slug.toLowerCase()}`, [...tp, ...ts], [...rec.prefixes, ...rec.suffixes],
      bi(`第 ${idx} 欄（${zhBase}）：洗目標前綴與後綴時貼到倉庫搜尋。`, `Slot ${idx} (${rec.baseName}): paste into Stash Search while rolling target prefixes & suffixes.`));
    allTargets.push(...ts, ...tp);
    if (ts.length) priority.push(ts[0]!);
    if (tp.length) priority.push(tp[0]!);
    slotPlans.push({
      slot: idx,
      tabletBase: rec.baseName,
      baseGroupSlug: rec.slug,
      zhName: rec.zhName,
      role: sb.role,
      targetRarity,
      targetPrefixes: tp,
      targetSuffixes: ts,
      anyTargetPrefixProbabilityPct: pyRound(100 * pHit, 4),
      anyTargetSuffixProbabilityPct: pyRound(100 * sHit, 4),
      combined1p1sProbabilityPct: pyRound(100 * c11, 4),
      expectedRolls1p1s: c11 > 0 ? pyRound(1 / c11, 2) : null,
      combined2p2sAtLeastOneEachPct: pyRound(100 * p2 * s2, 4),
      slotRegex: slotRx,
    });
  });

  let combinedRx = compileModsStashRegex(`tablet_plan_${goal}`, allTargets, scopeMods,
    bi(`整套 ${effective} 欄地圖裝置碑牌配置的 ${goal}（${budget}）合併倉庫搜尋（嚴格 ≤ 50 字元）。`, `Combined ${goal} (${budget}) Stash Search regex across your ${effective}-slot Map Device Tablet loadout (strictly <=50 chars).`));
  if (combinedRx.falseNegatives > 0 || !combinedRx.withinClientLimit) {
    const allIds = new Set(allTargets.map(m => m.modId));
    const core: TabletModOption[] = [];
    const seen = new Set<string>();
    for (const c of priority) if (!seen.has(c.modId)) { seen.add(c.modId); core.push(c); }
    const coreNote = bi(`核心 ${goal}（${budget}）倉庫搜尋（≤ 50 字元）；完整的逐欄洗詞請使用各欄的 slotRegex。`, `Core ${goal} (${budget}) Stash Search regex fitting <=50 chars; use each slot's \`slot_regex\` for full per-tablet rolling.`);
    const coreRx = compileModsStashRegex(`tablet_plan_${goal}`, core, scopeMods, coreNote, allIds);
    if (coreRx.withinClientLimit && coreRx.falseNegatives === 0) combinedRx = coreRx;
    else {
      let kept: TabletModOption[] = [];
      for (const c of core) {
        const trial = [...kept, c];
        const rx = compileModsStashRegex(`tablet_plan_${goal}`, trial, scopeMods, coreNote, allIds);
        if (rx.withinClientLimit && rx.falseNegatives === 0) {
          kept = trial;
          combinedRx = rx;
        }
      }
    }
  }
  const mapDeviceNotes: Bilingual[] = [
    bi(`把全部 ${effective} 個碑牌和換界石一起直接放入個人地圖裝置（PoE2 0.5.5 最多 3 個碑牌；失落高塔放置方式已移除）。`,
      `Socket all ${effective} Precursor Tablet(s) directly into the personal Map Device alongside your Waystone (PoE2 0.5.5 holds up to 3 Tablets; Lost Tower slotting is gone).`),
    bi('換界石復活規則：4 詞綴稀有換界石有 2 次復活（安全預設），6 詞綴換界石則為 0 次——死一次就毀掉地圖並浪費碑牌使用次數。',
      'Waystone Revive Rule: 4-mod Rare Waystones grant 2 revives (safe default), while 6-mod Waystones have 0 revives — a single death bricks the map and forfeits Tablet uses.'),
    budget === 'juice'
      ? bi('預算模式（juice）：製作 2 前綴 + 2 後綴的稀有碑牌（富豪石 + 崇高石），只在多餘的基底上考慮遠古注能器汙染。', 'Budget Mode (juice): Craft 2P+2S Rare Tablets (Regal + Exalted) and consider Ancient Infuser corruption only on surplus bases.')
      : budget === 'starter'
        ? bi('預算模式（starter）：用蛻變石／增幅石洗 1 前綴 + 1 後綴的魔法碑牌，快速便宜地命中，再升級成 2 前綴 + 2 後綴的稀有。', 'Budget Mode (starter): Roll 1P+1S Magic Tablets with Transmutation/Augmentation for fast, cheap hits before scaling into 2P+2S Rares.')
        : bi('預算模式（mid）：先追求乾淨的 1 前綴 + 1 後綴魔法碑牌，再把最好的頂級詞綴用富豪石 + 崇高石做成 2 前綴 + 2 後綴的稀有。', 'Budget Mode (mid): Target clean 1P+1S Magic tablets first, then Regal + Exalt your best top-tier rolls to 2P+2S Rares.'),
  ];
  return {
    patch: POE2_PATCH,
    goal,
    budget,
    requestedSlots: slots,
    effectiveSlots: effective,
    maxMapDeviceSlots: POE2_MAP_DEVICE_MAX_TABLET_SLOTS,
    avoidedMechanics: avoidedNames,
    atlasMaster: bp.atlasMaster,
    atlasMasterNodes: [...bp.atlasMasterNodes],
    slots: slotPlans,
    stashRegex: combinedRx,
    mapDeviceNotes,
    atlasSynergyNotes: [...bp.synergyNotes],
    warnings,
  };
}

export interface TabletToolOptions extends TabletPlanOptions, TabletRegexOptions {
  tablet?: string | null;
  itemText?: string | null;
}

export type TabletToolResult =
  | { mode: 'plan'; report: TabletPlanReport }
  | { mode: 'inspect'; report: TabletInspectReport }
  | { mode: 'regex'; report: TabletRegexReport };

/** Unified entrypoint: plan / inspect / regex. */
export function runTabletTool(mode: TabletToolMode, opts: TabletToolOptions = {}): TabletToolResult {
  if (mode === 'plan') return { mode, report: planTablets(opts) };
  if (mode === 'inspect') return { mode, report: inspectTablet({ tablet: opts.tablet, itemText: opts.itemText }) };
  if (mode === 'regex') return { mode, report: compileTabletRegex({ tablets: coerceStrList(opts.tablets), want: coerceStrList(opts.want), avoid: coerceStrList(opts.avoid), preset: opts.preset, maxChars: opts.maxChars }) };
  throw new Error(`Unsupported tablet tool mode ${pyRepr(String(mode))}; expected 'plan', 'inspect', or 'regex'.`);
}
