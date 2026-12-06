// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
// Item mod line -> official trade2 stat ids, and trade2 search payload builders (trade/stat_matcher.py).
import type { ModDomain, ParsedItem, ParsedMod } from './types.ts';
import { type Ee2Bundle, type Ee2Matcher, type Ee2Stat, ee2 } from './ee2.ts';
import { extractUnrevealedDesecratedSides, resolveSlotOrCategory, resolveTradeCategory } from './itemParser.ts';
import { pyRound } from './util.ts';

const PLACEHOLDER_MAP: number[][][] = [
  [[]],
  [[0], []],
  [[0, 1], [0], [1], []],
  [[0, 1, 2], [1, 2], [0, 2], [0, 1], [2], [1], [0], []],
  [[0, 1, 2, 3], [1, 2, 3], [0, 2, 3], [0, 1, 3], [0, 1, 2], [2, 3], [1, 3], [1, 2], [0, 3], [0, 2], [0, 1], [3], [2], [1], [0], []],
];

const NUMBER_TOKEN_RE = /(?<![\d)])([+-]?\d+(?:\.\d+)?)/g;
const WORD_TOKEN_RE = /[a-z0-9+]+/g;
const STAT_ID_RE = /^(?:explicit|implicit|fractured|desecrated|rune|enchant|crafted|sanctum|skill|pseudo)\./;
export const DISCRETE_EXACT_MIN_RE = /(?:\bLevel of all\b|\badditional Arrows?\b|\badditional Projectiles?\b|\bCharm Slots?\b|\bSpirit per Socket\b|\badditional Modifiers?\b)/i;
const TRAILING_PAREN_TAG_RE = /\s*\([^)]+\)\s*$/;

const casefoldCache = new WeakMap<Ee2Bundle, [Map<string, Array<[Ee2Stat, Ee2Matcher]>>, Map<string, Map<string, string[]>>]>();

function casefoldIndexes(bundle: Ee2Bundle): [Map<string, Array<[Ee2Stat, Ee2Matcher]>>, Map<string, Map<string, string[]>>] {
  const cached = casefoldCache.get(bundle);
  if (cached) return cached;
  const ee2Cf = new Map<string, Array<[Ee2Stat, Ee2Matcher]>>();
  const ext = (k: string, v: Array<[Ee2Stat, Ee2Matcher]>) => { const a = ee2Cf.get(k); if (a) a.push(...v); else ee2Cf.set(k, [...v]); };
  for (const [mStr, pairs] of bundle.statByMatchStr) {
    const low = mStr.trim().toLowerCase();
    ext(low, pairs);
    const stripped = mStr.replace(TRAILING_PAREN_TAG_RE, '').trim().toLowerCase();
    if (stripped && stripped !== low) ext(stripped, pairs);
  }
  for (const [ref, st] of bundle.statByRef) {
    const matchers = st.matchers?.length ? st.matchers : [{}];
    ext(ref.trim().toLowerCase(), [[st, matchers[0]]]);
  }
  const offCf = new Map<string, Map<string, string[]>>();
  for (const [dom, domMap] of bundle.officialStatsByDomain) {
    const d = new Map<string, string[]>();
    const add = (k: string, ids: string[]) => { const cur = d.get(k) ?? []; for (const i of ids) if (!cur.includes(i)) cur.push(i); d.set(k, cur); };
    for (const [txt, ids] of domMap) {
      const low = txt.trim().toLowerCase();
      add(low, ids);
      const st = txt.replace(TRAILING_PAREN_TAG_RE, '').trim().toLowerCase();
      if (st && st !== low) add(st, ids);
    }
    offCf.set(dom, d);
  }
  const res: [typeof ee2Cf, typeof offCf] = [ee2Cf, offCf];
  casefoldCache.set(bundle, res);
  return res;
}

const BUILTIN_IGNORED_SKILLS = new Set(['Grants Skill: Parry', 'Grants Skill: Raise Shield', 'Grants Skill: Spear Throw']);

export const NATURAL_QUERY_ALIASES: Readonly<Record<string, Array<[string, string]>>> = {
  'ms': [['explicit', '#% increased Movement Speed']],
  'move speed': [['explicit', '#% increased Movement Speed']],
  'movement speed': [['explicit', '#% increased Movement Speed']],
  'spirit': [['explicit', '# to Spirit'], ['implicit', '# to Spirit']],
  'life': [['pseudo', '+#% total Maximum Life'], ['explicit', '# to maximum Life']],
  'max life': [['pseudo', '+#% total Maximum Life'], ['explicit', '# to maximum Life']],
  'maximum life': [['explicit', '# to maximum Life'], ['pseudo', '+#% total Maximum Life']],
  'mana': [['explicit', '# to maximum Mana'], ['pseudo', '+#% total Maximum Mana']],
  'maximum mana': [['explicit', '# to maximum Mana']],
  'es': [['explicit', '# to maximum Energy Shield']],
  'energy shield': [['explicit', '# to maximum Energy Shield']],
  'chaos res': [['pseudo', '+#% total to Chaos Resistance'], ['explicit', '+#% to Chaos Resistance']],
  'chaos resistance': [['explicit', '+#% to Chaos Resistance'], ['pseudo', '+#% total to Chaos Resistance']],
  'fire res': [['explicit', '+#% to Fire Resistance']],
  'fire resistance': [['explicit', '+#% to Fire Resistance']],
  'cold res': [['explicit', '+#% to Cold Resistance']],
  'cold resistance': [['explicit', '+#% to Cold Resistance']],
  'lightning res': [['explicit', '+#% to Lightning Resistance']],
  'lightning resistance': [['explicit', '+#% to Lightning Resistance']],
  'ele res': [['pseudo', '+#% total Elemental Resistance']],
  'elemental resistance': [['pseudo', '+#% total Elemental Resistance'], ['explicit', '+#% to all Elemental Resistances']],
  'total elemental resistance': [['pseudo', '+#% total Elemental Resistance']],
  'all elemental resistances': [['explicit', '+#% to all Elemental Resistances']],
  'all res': [['pseudo', '+#% total Elemental Resistance'], ['explicit', '+#% to all Elemental Resistances']],
  'iir': [['explicit', '#% increased Rarity of Items found']],
  'magic find': [['explicit', '#% increased Rarity of Items found']],
  'rarity': [['explicit', '#% increased Rarity of Items found']],
  'rarity of items found': [['explicit', '#% increased Rarity of Items found']],
  'attack speed': [['explicit', '#% increased Attack Speed']],
  'cast speed': [['explicit', '#% increased Cast Speed']],
  'spell crit': [['explicit', '#% increased Critical Hit Chance for Spells']],
  'crit chance': [['explicit', '+#% to Critical Hit Chance']],
  'crit bonus': [['explicit', '+#% to Critical Damage Bonus']],
  'crit multi': [['explicit', '+#% to Critical Damage Bonus']],
  'empty prefix': [['pseudo', '# Empty Prefix Modifiers']],
  'empty suffix': [['pseudo', '# Empty Suffix Modifiers']],
  'open prefix': [['pseudo', '# Empty Prefix Modifiers']],
  'open suffix': [['pseudo', '# Empty Suffix Modifiers']],
};

export interface TradeStatFilter { id: string; value?: { min?: number; max?: number; weight?: number }; disabled?: boolean }
export interface TradeStatGroup { type: string; value?: { min?: number; max?: number }; filters: TradeStatFilter[] }
export type BuiltStat = { kind: 'single'; filter: TradeStatFilter } | { kind: 'group'; group: TradeStatGroup };

export interface MatchedStat {
  ref: string;
  domain: string;
  tradeIds: string[];
  value: number | null;
  optionValue: number | string | null;
  isDecimal: boolean;
  isNegated: boolean;
  tradeInverted: boolean;
  better: number;
  ambiguousLocalGlobal: boolean;
  matchedTemplate: string;
  discreteExact: boolean;
}

const newMatched = (p: Partial<MatchedStat> & Pick<MatchedStat, 'ref' | 'domain' | 'tradeIds'>): MatchedStat => ({
  value: null, optionValue: null, isDecimal: false, isNegated: false, tradeInverted: false, better: 1,
  ambiguousLocalGlobal: false, matchedTemplate: '', discreteExact: false, ...p,
});

/** MatchedStat -> a trade2 filter, or a `count min:1` group when local/global ids collide. */
export function toTradeStatGroup(ms: MatchedStat, o: { minOverride?: number | null; maxOverride?: number | null; fuzzyPct?: number } = {}): BuiltStat {
  const minOverride = o.minOverride ?? null;
  const maxOverride = o.maxOverride ?? null;
  let fMin: number | null = minOverride;
  let fMax: number | null = maxOverride;
  const effFuzzy = ms.discreteExact ? 0 : o.fuzzyPct ?? 0;
  if (fMin === null && fMax === null && ms.value !== null && ms.optionValue === null) {
    const raw = ms.value;
    if (effFuzzy > 0) {
      const delta = Math.abs(raw) * (effFuzzy / 100);
      fMin = ms.isDecimal ? pyRound(raw - delta, 2) : Math.floor(raw - delta);
      fMax = ms.isDecimal ? pyRound(raw + delta, 2) : Math.ceil(raw + delta);
    } else {
      fMin = ms.isDecimal ? pyRound(raw, 2) : Math.floor(raw);
    }
    if (ms.better === -1 && minOverride === null) {
      fMax = !ms.isDecimal ? Math.ceil(raw + Math.abs(raw) * effFuzzy / 100) : pyRound(raw, 2);
      fMin = null;
    } else if (ms.better === 1 && maxOverride === null) {
      fMax = null;
    }
  }
  if (ms.tradeInverted) {
    const a = fMin !== null ? -fMin : null;
    const b = fMax !== null ? -fMax : null;
    fMin = b; fMax = a;
  }
  const single = (tid: string): TradeStatFilter => {
    let id = tid;
    if (ms.optionValue !== null && !id.includes('|')) id = `${id}|${ms.optionValue}`;
    const v: { min?: number; max?: number } = {};
    if (fMin !== null) v.min = fMin;
    if (fMax !== null) v.max = fMax;
    return Object.keys(v).length ? { id, value: v } : { id };
  };
  if (ms.tradeIds.length === 1) return { kind: 'single', filter: single(ms.tradeIds[0]) };
  return { kind: 'group', group: { type: 'count', value: { min: 1 }, filters: ms.tradeIds.map(single) } };
}

const avgRollValues = (values: number[]): number => (values.length === 2 || values.length === 4 ? values.reduce((a, b) => a + b, 0) / values.length : values[0]);

function* placeholderCandidates(statLine: string): Generator<[string, Array<[number, boolean]>]> {
  const matches: Array<[string, number, boolean]> = [];
  const SENT = '\u0000';
  const templated = statLine.replace(NUMBER_TOKEN_RE, (_m, s: string) => { matches.push([s, Number(s), s.includes('.')]); return SENT; });
  if (matches.length < PLACEHOLDER_MAP.length) {
    for (const keep of PLACEHOLDER_MAP[matches.length]) {
      const ks = new Set(keep);
      let it = 0;
      const cand = templated.replace(/\u0000/g, () => { const idx = it++; return ks.has(idx) ? matches[idx][0] : '#'; });
      const active = matches.map((m, i) => [i, m] as const).filter(([i]) => !ks.has(i)).map(([, m]) => [m[1], m[2]] as [number, boolean]);
      yield [cand, active];
      if (cand.startsWith('+#')) yield [cand.slice(1), active];
      if (matches.some((m, i) => m[0].startsWith('+') && !ks.has(i))) {
        let it2 = 0;
        const plus = templated.replace(/\u0000/g, () => { const idx = it2++; if (ks.has(idx)) return matches[idx][0]; return matches[idx][0].startsWith('+') ? '+#' : '#'; });
        if (plus !== cand) yield [plus, active];
      }
    }
  }
  yield [statLine, []];
  if (statLine.startsWith('+#')) yield [statLine.slice(1), []];
}

function resolveDomainIds(idsMap: Record<string, string[]>, domain: string, collapse: boolean): [string, string[]] {
  if (collapse && ['fractured', 'desecrated', 'crafted'].includes(domain) && 'explicit' in idsMap) return ['explicit', [...idsMap.explicit]];
  if (idsMap[domain]?.length) return [domain, [...idsMap[domain]]];
  if (domain === 'explicit' && 'sanctum' in idsMap) return ['sanctum', [...idsMap.sanctum]];
  for (const fb of ['explicit', 'implicit', 'rune', 'enchant', 'skill', 'pseudo', 'fractured', 'desecrated', 'crafted', 'sanctum']) {
    if (idsMap[fb]?.length) return [fb, [...idsMap[fb]]];
  }
  return [domain, []];
}

/** Map one English mod line to official trade2 stat ids. */
export function matchModLine(text: string, domain: ModDomain | string = 'explicit', o: { bundle?: Ee2Bundle; collapseToExplicit?: boolean } = {}): MatchedStat | null {
  const bundle = o.bundle ?? ee2();
  const collapse = o.collapseToExplicit ?? false;
  const dom = domain === 'corrupted' ? 'enchant' : domain;
  let clean = text.trim();
  for (const u of [' — Unscalable Value', ' - Unscalable Value']) if (clean.endsWith(u)) clean = clean.slice(0, -u.length).trimEnd();
  clean = clean.replace(/((?<![\d)])[+-]?\d+(?:\.\d+)?)\([+-]?\d+(?:\.\d+)?(?:-[+-]?\d+(?:\.\d+)?)?\)/g, '$1');
  if (BUILTIN_IGNORED_SKILLS.has(clean)) return null;
  const [ee2Cf, offCf] = casefoldIndexes(bundle);
  for (const [cand, active] of placeholderCandidates(clean)) {
    const hits = bundle.statByMatchStr.get(cand) ?? ee2Cf.get(cand.toLowerCase());
    if (hits?.length) {
      for (const [st, matcher] of hits) {
        const trade = st.trade ?? {};
        const idsByDom = trade.ids ?? {};
        if (!Object.keys(idsByDom).length) continue;
        let chosenDom: string, chosenIds: string[];
        if (!collapse && idsByDom[dom]?.length) [chosenDom, chosenIds] = [dom, [...idsByDom[dom]]];
        else [chosenDom, chosenIds] = resolveDomainIds(idsByDom, dom, collapse);
        if (!chosenIds.length) continue;
        const negate = !!matcher.negate;
        const optVal = trade.option || st.ref.includes('Allocates') ? matcher.value ?? null : null;
        let val: number | null = null;
        const isDp = !!st.dp || active.some(([, d]) => d);
        if (active.length) val = avgRollValues(active.map(([v]) => (negate ? -v : v)));
        else if (matcher.value !== undefined && matcher.value !== null && optVal === null) val = Number(matcher.value);
        let inv = !!trade.inverted;
        if (negate) inv = !inv;
        const finalIds = chosenIds.map(tid => (optVal !== null && !tid.includes('|') ? `${tid}|${optVal}` : tid));
        return newMatched({
          ref: st.ref, domain: chosenDom, tradeIds: finalIds, value: val, optionValue: optVal, isDecimal: isDp, isNegated: negate,
          tradeInverted: inv, better: Math.trunc(st.better ?? 1), ambiguousLocalGlobal: finalIds.length > 1, matchedTemplate: cand,
          discreteExact: DISCRETE_EXACT_MIN_RE.test(st.ref),
        });
      }
    }
    const searchDoms = [dom, ...['explicit', 'rune', 'implicit', 'enchant', 'skill', 'desecrated', 'fractured', 'crafted', 'sanctum', 'pseudo'].filter(d => d !== dom)];
    for (const sdom of searchDoms) {
      const offIds = bundle.officialStatsByDomain.get(sdom)?.get(cand) ?? offCf.get(sdom)?.get(cand.toLowerCase());
      if (offIds?.length) {
        return newMatched({
          ref: cand, domain: sdom, tradeIds: [...offIds], value: active.length ? avgRollValues(active.map(([v]) => v)) : null,
          isDecimal: active.some(([, d]) => d), ambiguousLocalGlobal: offIds.length > 1, matchedTemplate: cand,
          discreteExact: DISCRETE_EXACT_MIN_RE.test(cand),
        });
      }
    }
  }
  return null;
}

export interface NaturalStatCandidate {
  query: string;
  ref: string;
  domain: string;
  tradeIds: string[];
  score: number;
  equipmentFilterKey: string | null;
  ambiguousLocalGlobal: boolean;
}

const STOPS = new Set(['to', 'of', 'the', 'a', 'an', 'in', 'on', 'with', 'for', 'your', 'you', 'have', 'has', 'is', 'are', 'increased', 'added']);

function tokenizeQuery(text: string): string[] {
  const cleaned = text.toLowerCase().replace(/%/g, ' ').replace(/#/g, ' ').replace(/\blevel of all\b/g, 'level all');
  return (cleaned.match(WORD_TOKEN_RE) ?? []).map(t => t.replace(/^\++/, '')).filter(t => t && !STOPS.has(t) && !/^\d+$/.test(t));
}

/** Natural language ("movement speed", "spirit", "+level of all spell skills") -> ranked trade2 stat ids. */
export function resolveNaturalStat(query: string, o: { domain?: string; category?: string | null; limit?: number; bundle?: Ee2Bundle } = {}): NaturalStatCandidate[] {
  const bundle = o.bundle ?? ee2();
  const domain = o.domain ?? 'explicit';
  const limit = o.limit ?? 5;
  const qClean = query.trim();
  const cand = (p: Partial<NaturalStatCandidate> & Pick<NaturalStatCandidate, 'ref' | 'domain' | 'tradeIds' | 'score'>): NaturalStatCandidate => ({ query, equipmentFilterKey: null, ambiguousLocalGlobal: false, ...p });
  if (STAT_ID_RE.test(qClean)) return [cand({ ref: qClean, domain: qClean.split('.')[0], tradeIds: [qClean], score: 120 })];
  const qNorm = qClean.toLowerCase().replace(/\s+/g, ' ').replace(/^\++/, '');
  const results: NaturalStatCandidate[] = [];
  const seen = new Set<string>();
  const key = (d: string, ids: string[]) => `${d}\u0000${ids.join('\u0001')}`;
  const tradeCat = resolveSlotOrCategory(o.category ?? null);
  const equipmentProps: Record<string, string> = { 'total energy shield': 'es', 'total armour': 'ar', 'total evasion': 'ev', 'total evasion rating': 'ev', 'physical dps': 'pdps', 'total dps': 'dps' };
  const prop = qNorm === 'spirit' && tradeCat === 'weapon.sceptre' ? 'spirit' : equipmentProps[qNorm];
  if (prop) return [cand({ ref: qClean, domain: 'property', tradeIds: [`equipment_filters.filters.${prop}`], score: 110, equipmentFilterKey: prop })];
  if (qNorm === 'spirit' && tradeCat !== null) {
    const ids = bundle.statByRef.get('# to Spirit')?.trade?.ids ?? {};
    const combined: string[] = [];
    for (const d of ['explicit', 'implicit', 'fractured', 'desecrated']) for (const tid of ids[d] ?? []) if (!combined.includes(tid)) combined.push(tid);
    if (combined.length) {
      seen.add(key('explicit', combined));
      results.push(cand({ ref: '# to Spirit', domain: 'explicit', tradeIds: combined, score: 109.5, ambiguousLocalGlobal: combined.length > 1 }));
    }
  }
  (NATURAL_QUERY_ALIASES[qNorm] ?? []).forEach(([prefDom, refStr], idx) => {
    const st = bundle.statByRef.get(refStr);
    if (!st) return;
    const ids = st.trade?.ids ?? {};
    const useDom = prefDom in ids ? prefDom : domain;
    const tids = (ids[useDom]?.length ? ids[useDom] : ids.explicit?.length ? ids.explicit : ids.pseudo) ?? [];
    if (tids.length && !seen.has(key(useDom, tids))) {
      seen.add(key(useDom, tids));
      results.push(cand({ ref: st.ref, domain: useDom, tradeIds: [...tids], score: pyRound(108 - idx * 0.5, 2), ambiguousLocalGlobal: tids.length > 1 }));
    }
  });
  const direct = matchModLine(query, domain, { bundle });
  if (direct && !seen.has(key(direct.domain, direct.tradeIds))) {
    seen.add(key(direct.domain, direct.tradeIds));
    results.unshift(cand({ ref: direct.ref, domain: direct.domain, tradeIds: [...direct.tradeIds], score: 109, ambiguousLocalGlobal: direct.ambiguousLocalGlobal }));
  }
  const qTokens = tokenizeQuery(query);
  if (!qTokens.length) return results.slice(0, limit);
  const qSet = new Set(qTokens);
  const scored: NaturalStatCandidate[] = [];
  const wantPseudo = qSet.has('total') || qSet.has('empty') || qSet.has('open');
  for (const st of bundle.stats) {
    const ids = st.trade?.ids ?? {};
    const doms = Object.keys(ids);
    if (!doms.length) continue;
    const candDom = wantPseudo && 'pseudo' in ids ? 'pseudo' : domain in ids ? domain : 'explicit' in ids ? 'explicit' : 'pseudo' in ids ? 'pseudo' : 'skill' in ids ? 'skill' : doms[0];
    const tids = ids[candDom] ?? [];
    if (!tids.length) continue;
    const refText = st.ref;
    const cTokens = tokenizeQuery(refText);
    if (!cTokens.length) continue;
    const cSet = new Set(cTokens);
    let overlap = 0;
    for (const t of qSet) if (cSet.has(t)) overlap++;
    if (!overlap) continue;
    const coverage = overlap / qSet.size;
    const precision = overlap / cSet.size;
    if (coverage < 0.6 && overlap < 2) continue;
    let score = coverage * 60 + precision * 30;
    if (refText.toLowerCase().includes(qNorm)) score += 8;
    if (candDom === domain || (wantPseudo && candDom === 'pseudo')) score += 4;
    if (st.trade?.option || refText === 'Allocates #') {
      for (const m of st.matchers ?? []) {
        const mStr = m.string ?? '';
        if (qNorm === mStr.toLowerCase()) {
          const optIds = tids.map(tid => (m.value !== undefined && m.value !== null ? `${tid}|${m.value}` : tid));
          if (!seen.has(key(candDom, optIds))) {
            seen.add(key(candDom, optIds));
            scored.push(cand({ ref: mStr, domain: candDom, tradeIds: optIds, score: 98, ambiguousLocalGlobal: optIds.length > 1 }));
          }
        }
      }
      continue;
    }
    if (!seen.has(key(candDom, tids))) {
      seen.add(key(candDom, tids));
      scored.push(cand({ ref: refText, domain: candDom, tradeIds: [...tids], score: pyRound(score, 2), ambiguousLocalGlobal: tids.length > 1 }));
    }
  }
  if (scored.length < limit) {
    for (const [oDom, oId, oText] of bundle.officialStatsFlat) {
      if (domain !== 'any' && ![domain, 'explicit', 'pseudo', 'rune', 'skill', 'enchant'].includes(oDom)) continue;
      const cTokens = tokenizeQuery(oText);
      if (!cTokens.length) continue;
      const cSet = new Set(cTokens);
      let overlap = 0;
      for (const t of qSet) if (cSet.has(t)) overlap++;
      if (overlap === qSet.size) {
        const score = 60 + (overlap / cSet.size) * 28 + (oDom === domain ? 3 : 0);
        const allIds = bundle.officialStatsByDomain.get(oDom)?.get(oText) ?? [oId];
        if (!seen.has(key(oDom, allIds))) {
          seen.add(key(oDom, allIds));
          scored.push(cand({ ref: oText, domain: oDom, tradeIds: [...allIds], score: pyRound(score, 2), ambiguousLocalGlobal: allIds.length > 1 }));
        }
      }
    }
  }
  const combined = [...results, ...scored];
  // Python's sort is stable; Array.prototype.sort is stable too.
  combined.sort((a, b) => b.score - a.score);
  return combined.slice(0, limit);
}

function normalizeTrade2BaseType(baseType: string, tradeCategory: string | null): string {
  const clean = baseType.trim();
  if (tradeCategory === 'map.tablet' || clean.endsWith('Precursor Tablet')) {
    if (clean.toLowerCase() === 'precursor tablet') return 'Irradiated Tablet';
    return clean.replace(/\s+Precursor\s+Tablet$/i, ' Tablet');
  }
  return clean;
}

export type FiltersBlock = Record<string, { filters: Record<string, unknown> }>;
export interface TradeQuery {
  status: { option: string };
  stats: TradeStatGroup[];
  name?: string;
  type?: string;
  filters?: FiltersBlock;
}
export interface TradeSearchBody { query: TradeQuery; sort: Record<string, string> }

export interface SkeletonOptions {
  status?: string;
  rollTolerance?: number;
  collapseToExplicit?: boolean;
  maxPriceExalted?: number | null;
  dropRuneSockets?: boolean;
  bundle?: Ee2Bundle;
}

/** Shared trade2 query skeleton (base / category / rarity / misc / map filters) without mods. */
export function buildItemQuerySkeleton(item: ParsedItem, o: SkeletonOptions = {}): { query: TradeQuery; andFilters: TradeStatFilter[]; filtersBlock: FiltersBlock; tradeCategory: string | null; explicitLikeCount: number } {
  const bundle = o.bundle ?? ee2();
  const status = o.status ?? 'securable';
  const rollTolerance = o.rollTolerance ?? 0.9;
  const collapse = o.collapseToExplicit ?? true;
  const tradeCategory = resolveTradeCategory(item, bundle);
  const andFilters: TradeStatFilter[] = [];
  const filtersBlock: FiltersBlock = {};
  const setFilter = (group: string, k: string, v: unknown) => { (filtersBlock[group] ??= { filters: {} }).filters[k] = v; };
  const query: TradeQuery = { status: { option: status }, stats: [{ type: 'and', filters: andFilters }] };
  const explicitLikeCount = item.mods.filter(m => ['explicit', 'fractured', 'desecrated', 'crafted'].includes(m.domain)).length;
  if (item.rarity === 'unique' && item.identified && item.name) {
    query.name = item.name;
    if (item.baseType && item.baseType !== item.name) query.type = item.baseType;
    setFilter('type_filters', 'rarity', { option: item.rawText.includes('Foil Unique') ? 'uniquefoil' : 'unique' });
    if (item.twiceCorrupted) setFilter('misc_filters', 'twice_corrupted', { option: 'true' });
    else setFilter('misc_filters', 'corrupted', { option: item.corrupted ? 'true' : 'false' });
  } else if (item.rarity === 'gem') {
    if (item.name || item.baseType) query.type = item.name || item.baseType;
    if (tradeCategory) setFilter('type_filters', 'category', { option: tradeCategory });
    if (item.gemLevel) setFilter('misc_filters', 'gem_level', { min: item.gemLevel });
    if (item.quality >= 10) setFilter('type_filters', 'quality', { min: item.quality });
    if (item.gemSockets !== null && item.gemSockets >= 2) setFilter('misc_filters', 'gem_sockets', { min: item.gemSockets });
    if (item.twiceCorrupted) setFilter('misc_filters', 'twice_corrupted', { option: 'true' });
    else setFilter('misc_filters', 'corrupted', { option: item.corrupted ? 'true' : 'false' });
  } else if (item.rarity === 'currency') {
    if (item.baseType) query.type = item.baseType;
    if (item.areaLevel) {
      if (tradeCategory) setFilter('type_filters', 'category', { option: tradeCategory });
      setFilter('misc_filters', 'area_level', { min: item.areaLevel });
    } else if (item.gemLevel && item.itemClass?.startsWith('Uncut ')) setFilter('misc_filters', 'gem_level', { min: item.gemLevel });
  } else {
    if (tradeCategory) setFilter('type_filters', 'category', { option: tradeCategory });
    if ((!tradeCategory || !item.identified || ['map.tablet', 'map.barya', 'map.ultimatum', 'map.bosskey'].includes(tradeCategory)) && item.baseType) {
      query.type = normalizeTrade2BaseType(item.baseType, tradeCategory);
    }
    if (!item.identified) {
      if (['normal', 'magic', 'rare', 'unique'].includes(item.rarity)) setFilter('type_filters', 'rarity', { option: item.rarity });
      if (item.itemLevel) setFilter('type_filters', 'ilvl', { min: item.itemLevel });
    } else if (['normal', 'magic', 'rare'].includes(item.rarity)) setFilter('type_filters', 'rarity', { option: 'nonunique' });
    if (item.waystoneTier) setFilter('map_filters', 'map_tier', { min: item.waystoneTier });
    if (item.waystoneRevives !== null) setFilter('map_filters', 'map_revives', { min: item.waystoneRevives });
    if (item.waystoneDropChancePct !== null && item.waystoneDropChancePct > 0) setFilter('map_filters', 'map_bonus', { min: Math.max(0, Math.floor(item.waystoneDropChancePct * rollTolerance)) });
    if (item.areaLevel) setFilter('misc_filters', 'area_level', { min: item.areaLevel });
  }
  if (!item.identified) {
    setFilter('misc_filters', 'identified', { option: 'false' });
    if (item.unidentifiedTier) setFilter('misc_filters', 'unidentified_tier', { min: item.unidentifiedTier });
  }
  if (['normal', 'magic', 'rare'].includes(item.rarity)) {
    if (item.twiceCorrupted) setFilter('misc_filters', 'twice_corrupted', { option: 'true' });
    else setFilter('misc_filters', 'corrupted', { option: item.corrupted ? 'true' : 'false' });
    if (!item.mirrored) setFilter('misc_filters', 'mirrored', { option: 'false' });
  }
  if (item.sanctified) setFilter('misc_filters', 'sanctified', { option: 'true' });
  if (item.fractured && (!collapse || explicitLikeCount <= 4)) setFilter('misc_filters', 'fractured_item', { option: 'true' });
  if (item.veiledDesecrated) {
    setFilter('misc_filters', 'veiled', { option: 'true' });
    const [p, s] = extractUnrevealedDesecratedSides(item.rawText);
    if (p > 0) andFilters.push({ id: 'pseudo.pseudo_number_of_desecrated_prefix_mods', value: { min: p } });
    if (s > 0) andFilters.push({ id: 'pseudo.pseudo_number_of_desecrated_suffix_mods', value: { min: s } });
  }
  if (o.maxPriceExalted !== undefined && o.maxPriceExalted !== null) setFilter('trade_filters', 'price', { max: o.maxPriceExalted });
  if (item.runeSockets && !o.dropRuneSockets) setFilter('equipment_filters', 'total_augment_sockets', { min: item.runeSockets, max: item.runeSockets });
  return { query, andFilters, filtersBlock, tradeCategory, explicitLikeCount };
}

/** All price-check-eligible mods on the item matched to trade2 stats. */
export function matchItemTradeMods(item: ParsedItem, o: { tradeCategory: string | null; explicitLikeCount: number; collapseToExplicit?: boolean; bundle?: Ee2Bundle }): Array<[ParsedMod, MatchedStat]> {
  const bundle = o.bundle ?? ee2();
  const collapse = o.collapseToExplicit ?? true;
  const out: Array<[ParsedMod, MatchedStat]> = [];
  for (const mod of item.mods) {
    if (mod.domain === 'rune' && item.rarity !== 'unique') continue;
    if (o.tradeCategory === 'map.waystone' && item.rarity !== 'unique' && mod.domain === 'explicit') continue;
    if (item.rarity === 'unique' && mod.rollRanges.length && mod.rollRanges.every(r => r.min === r.max) && mod.domain !== 'enchant' && mod.domain !== 'corrupted') continue;
    const matchDom = o.tradeCategory === 'sanctum.relic' && mod.domain === 'explicit' ? 'sanctum' : mod.domain;
    const preserveFractured = mod.domain === 'fractured' && (!collapse || o.explicitLikeCount <= 2 || DISCRETE_EXACT_MIN_RE.test(mod.rawText));
    const matched = matchModLine(mod.rawText, matchDom, { bundle, collapseToExplicit: collapse && item.rarity !== 'unique' && !preserveFractured });
    if (matched) out.push([mod, matched]);
  }
  return out;
}

/** POST /api/trade2/search body for price-checking a parsed item (instant buyout by default). */
export function buildItemTradeQuery(item: ParsedItem, o: SkeletonOptions = {}): TradeSearchBody {
  const bundle = o.bundle ?? ee2();
  const fuzzyPct = Math.max(0, (1 - (o.rollTolerance ?? 0.9)) * 100);
  const sk = buildItemQuerySkeleton(item, { ...o, bundle });
  const extra: TradeStatGroup[] = [];
  for (const [, matched] of matchItemTradeMods(item, { tradeCategory: sk.tradeCategory, explicitLikeCount: sk.explicitLikeCount, collapseToExplicit: o.collapseToExplicit ?? true, bundle })) {
    const built = toTradeStatGroup(matched, { fuzzyPct });
    if (built.kind === 'single') sk.andFilters.push(built.filter);
    else extra.push(built.group);
  }
  capUnauthStatGroups(sk.andFilters, extra);
  sk.query.stats.push(...extra);
  if (Object.keys(sk.filtersBlock).length) sk.query.filters = sk.filtersBlock;
  return { query: sk.query, sort: { price: 'asc' } };
}

/** Collapse overflow count groups so non-empty stat groups stay within GGG's unauthenticated limit (3). */
export function capUnauthStatGroups(andFilters: TradeStatFilter[], extraGroups: TradeStatGroup[], o: { maxNonEmptyGroups?: number; reservedGroups?: number } = {}): void {
  const maxGroups = o.maxNonEmptyGroups ?? 3;
  const reserved = o.reservedGroups ?? 0;
  const seen = new Set(andFilters.filter(f => f.id).map(f => f.id));
  while ((andFilters.length ? 1 : 0) + extraGroups.length + reserved > maxGroups) {
    if (!extraGroups.length) break;
    const popIdx = extraGroups.length >= 3 ? 1 : 0;
    const grp = extraGroups.splice(popIdx, 1)[0];
    const gf = grp.filters ?? [];
    if (!gf.length) continue;
    const chosen = gf.find(f => String(f.id ?? '').startsWith('explicit.')) ?? gf[0];
    const cid = String(chosen.id ?? '');
    if (cid && !seen.has(cid)) { andFilters.push({ ...chosen }); seen.add(cid); }
    else if (!cid) andFilters.push({ ...chosen });
  }
}

export type StatConstraintInput = Array<string | [string, number | null] | [string, number | null, number | null] | { stat?: string; id?: string; query?: string; min?: number | null; max?: number | null }> | Record<string, number | [number | null, number | null] | { min?: number | null; max?: number | null } | null>;

export function normalizeStatConstraints(raw: StatConstraintInput | null | undefined): Array<[string, number | null, number | null]> {
  if (!raw) return [];
  const out: Array<[string, number | null, number | null]> = [];
  if (!Array.isArray(raw)) {
    for (const [k, v] of Object.entries(raw)) {
      if (Array.isArray(v) && v.length === 2) out.push([k, v[0], v[1]]);
      else if (v && typeof v === 'object') out.push([k, (v as { min?: number | null }).min ?? null, (v as { max?: number | null }).max ?? null]);
      else if (typeof v === 'number') out.push([k, v, null]);
      else out.push([k, null, null]);
    }
    return out;
  }
  for (const item of raw) {
    if (Array.isArray(item)) {
      if (item.length === 3) out.push([String(item[0]), item[1] ?? null, item[2] ?? null]);
      else if (item.length === 2) out.push([String(item[0]), item[1] ?? null, null]);
    } else if (item && typeof item === 'object') {
      out.push([String(item.stat || item.id || item.query || ''), item.min ?? null, item.max ?? null]);
    } else if (typeof item === 'string') {
      const m = /^(.+?)\s*(>=|<=|=)\s*([+-]?\d+(?:\.\d+)?)%?\s*$/s.exec(item);
      if (m) {
        const amount = Number(m[3]);
        out.push([m[1].trim(), m[2] === '>=' || m[2] === '=' ? amount : null, m[2] === '<=' || m[2] === '=' ? amount : null]);
      } else if (/[<>=]/.test(item)) {
        throw new Error(`Use a numeric stat constraint such as 'movement speed >= 25': '${item}'`);
      } else out.push([item, null, null]);
    }
  }
  return out;
}

export function validateTradeBudget(maxPriceExalted: number | null | undefined): void {
  if (maxPriceExalted !== null && maxPriceExalted !== undefined && !(maxPriceExalted > 0 && maxPriceExalted < Infinity)) {
    throw new Error('The trade budget must be a positive, finite amount in Exalted.');
  }
}

export interface NaturalQueryOptions {
  category?: string | null;
  baseType?: string | null;
  uniqueName?: string | null;
  statConstraints?: StatConstraintInput | null;
  weightedStats?: Record<string, number> | Array<[string, number]> | null;
  minWeight?: number | null;
  minSpiritProp?: number | null;
  minRuneSockets?: number | null;
  minPdps?: number | null;
  minDps?: number | null;
  minEs?: number | null;
  minEv?: number | null;
  minAr?: number | null;
  maxPriceExalted?: number | null;
  corrupted?: boolean | null;
  status?: string;
  bundle?: Ee2Bundle;
}

/** Ready-to-POST trade2 search body from natural-language constraints or stat weights. */
export function buildNaturalTradeQuery(o: NaturalQueryOptions = {}): TradeSearchBody {
  validateTradeBudget(o.maxPriceExalted);
  const bundle = o.bundle ?? ee2();
  const andFilters: TradeStatFilter[] = [];
  const extra: TradeStatGroup[] = [];
  const weightFilters: TradeStatFilter[] = [];
  const filtersBlock: FiltersBlock = {};
  const setFilter = (group: string, k: string, v: unknown) => { (filtersBlock[group] ??= { filters: {} }).filters[k] = v; };
  const tradeCat = resolveSlotOrCategory(o.category ?? null);
  if (tradeCat) setFilter('type_filters', 'category', { option: tradeCat });
  if (!o.uniqueName && tradeCat && !['gem', 'currency', 'card'].some(p => tradeCat.startsWith(p))) setFilter('type_filters', 'rarity', { option: 'nonunique' });
  if (o.uniqueName) setFilter('type_filters', 'rarity', { option: 'unique' });
  const sp = o.minSpiritProp ?? null;
  if (sp !== null && sp > 0) {
    if (tradeCat === null || tradeCat === 'weapon.sceptre') setFilter('equipment_filters', 'spirit', { min: sp });
    else {
      const c = resolveNaturalStat('spirit', { category: tradeCat, limit: 1, bundle });
      if (c.length && c[0].tradeIds.length) extra.push({ type: 'count', value: { min: 1 }, filters: c[0].tradeIds.map(tid => ({ id: tid, value: { min: sp } })) });
      else setFilter('equipment_filters', 'spirit', { min: sp });
    }
  } else if (sp === 0 && (tradeCat === null || tradeCat === 'weapon.sceptre')) setFilter('equipment_filters', 'spirit', { min: 0 });
  if (o.minRuneSockets != null) setFilter('equipment_filters', 'rune_sockets', { min: o.minRuneSockets });
  if (o.minPdps != null) setFilter('equipment_filters', 'pdps', { min: o.minPdps });
  if (o.minDps != null) setFilter('equipment_filters', 'dps', { min: o.minDps });
  if (o.minEs != null) setFilter('equipment_filters', 'es', { min: o.minEs });
  if (o.minEv != null) setFilter('equipment_filters', 'ev', { min: o.minEv });
  if (o.minAr != null) setFilter('equipment_filters', 'ar', { min: o.minAr });
  const corrupted = o.corrupted === undefined ? false : o.corrupted;
  if (corrupted !== null) setFilter('misc_filters', 'corrupted', { option: corrupted ? 'true' : 'false' });
  if (o.maxPriceExalted != null) setFilter('trade_filters', 'price', { max: o.maxPriceExalted });
  for (const [statQ, minV, maxV] of normalizeStatConstraints(o.statConstraints)) {
    const cands = resolveNaturalStat(statQ, { category: tradeCat, limit: 1, bundle });
    if (!cands.length) throw new Error(`Unrecognized PoE2 stat query: '${statQ}'`);
    const best = cands[0];
    if (best.equipmentFilterKey) {
      const v: Record<string, number> = {};
      if (minV !== null) v.min = minV;
      if (maxV !== null) v.max = maxV;
      setFilter('equipment_filters', best.equipmentFilterKey, v);
      continue;
    }
    const ms = matchModLine(statQ, best.domain, { bundle }) ?? newMatched({ ref: best.ref, domain: best.domain, tradeIds: best.tradeIds, ambiguousLocalGlobal: best.ambiguousLocalGlobal });
    const built = toTradeStatGroup(ms, { minOverride: minV, maxOverride: maxV });
    if (built.kind === 'single') andFilters.push(built.filter);
    else extra.push(built.group);
  }
  if (o.weightedStats) {
    const rawW: Array<[string, number]> = Array.isArray(o.weightedStats) ? o.weightedStats.map(([k, v]) => [String(k), Number(v)]) : Object.entries(o.weightedStats).map(([k, v]) => [k, Number(v)]);
    const seenW = new Set<string>();
    for (const [wKey, wVal] of [...rawW].sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))) {
      if (wVal === 0) continue;
      const c = resolveNaturalStat(wKey, { category: tradeCat, limit: 1, bundle });
      if (!c.length || c[0].equipmentFilterKey) continue;
      for (const tid of c[0].tradeIds) {
        if (!seenW.has(tid) && weightFilters.length < 35) {
          seenW.add(tid);
          weightFilters.push({ id: tid, value: { weight: pyRound(wVal, 4) } });
        }
      }
    }
  }
  const stats: TradeStatGroup[] = [];
  if (weightFilters.length) {
    const g: TradeStatGroup = { type: 'weight', filters: weightFilters };
    if (o.minWeight != null) g.value = { min: o.minWeight };
    stats.push(g);
  }
  capUnauthStatGroups(andFilters, extra, { reservedGroups: weightFilters.length ? 1 : 0 });
  stats.push({ type: 'and', filters: andFilters }, ...extra);
  const query: TradeQuery = { status: { option: o.status ?? 'securable' }, stats };
  if (o.uniqueName) query.name = o.uniqueName;
  if (o.baseType) query.type = o.baseType;
  if (Object.keys(filtersBlock).length) query.filters = filtersBlock;
  return { query, sort: weightFilters.length ? { 'statgroup.0': 'desc' } : { price: 'asc' } };
}
