// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
// Chinese support: poe2brain i18n/catalog.py (locale catalog), i18n/resolver.py
// (translate_zh_query, resolve_fuzzy_zh_candidates, require_text_for_socket_query, translate_text
// zh-CN -> zh-TW) and knowledge/zh_aliases.py.
//
// Poe2Auto addition for Taiwan-server users: Traditional input is folded to Simplified for
// querying (toSimplified), and display text is converted to Traditional (toTraditional), which
// first applies the official zh-CN -> zh-TW name glossary and then a character table.
import { rows } from '../db.ts';
import { JEWEL_BASE_ZH_TO_EN, MAINLAND_UNIQUE_NAMES, ZH_TO_EN_ALIAS_PAIRS } from './data.ts';
import { HAND_S2T, HAND_T2S } from './zhChars.ts';

const CJK_RE = /[㐀-鿿豈-﫿]/;

export function containsCjk(text: string): boolean {
  return CJK_RE.test(text);
}

const CATEGORY_PRIORITY = ['ascendancy', 'class', 'unique', 'skill', 'passive', 'currency', 'base_item'];

export interface LocaleCatalog {
  /** zh_build_names: category -> en -> zh-CN. */
  buildNames: Map<string, Map<string, string>>;
  /** Unambiguous Chinese (any script / locale) -> English. */
  canonicalZhToEn: Map<string, string>;
  /** locale ('zh-CN' | 'zh-TW' | 'zh-TW-s') -> category -> en -> zh. */
  enToLocale: Map<string, Map<string, Map<string, string>>>;
  /** locale -> en -> zh, categories merged in priority order. */
  enToLocaleFlat: Map<string, Map<string, string>>;
  zhCnToZhTw: Map<string, string>;
  s2t: Map<string, string>;
  t2s: Map<string, string>;
  /** Characters mapped by the name data (zh-TW vs zh-TW-s), before the hand table. */
  derivedS2tSize: number;
}

let catalog: LocaleCatalog | undefined;

function getOrSet<K, V>(m: Map<K, V>, k: K, make: () => V): V {
  let v = m.get(k);
  if (v === undefined) { v = make(); m.set(k, v); }
  return v;
}

/** The process-wide locale catalog (one read pass over the SQLite name tables). */
export function localeCatalog(): LocaleCatalog {
  if (catalog) return catalog;
  const buildNames = new Map<string, Map<string, string>>();
  const canonicalCandidates = new Map<string, Set<string>>();
  const enToLocale = new Map<string, Map<string, Map<string, string>>>([['zh-CN', new Map()], ['zh-TW', new Map()], ['zh-TW-s', new Map()]]);
  const entityVariants = new Map<string, string[]>();

  for (const r of rows<{ category: string; en_name: string; zh_name: string }>('SELECT category, en_name, zh_name FROM zh_build_names')) {
    getOrSet(buildNames, r.category, () => new Map()).set(r.en_name, r.zh_name);
    getOrSet(enToLocale.get('zh-CN')!, r.category, () => new Map()).set(r.en_name, r.zh_name);
    getOrSet(canonicalCandidates, r.zh_name, () => new Set()).add(r.en_name);
  }
  for (const r of rows<{ category: string; en_name: string; locale: string; zh_name: string }>('SELECT category, en_name, locale, zh_name FROM entity_names')) {
    getOrSet(canonicalCandidates, r.zh_name, () => new Set()).add(r.en_name);
    const catMap = getOrSet(getOrSet(enToLocale, r.locale, () => new Map()), r.category, () => new Map<string, string>());
    if (!catMap.has(r.en_name)) catMap.set(r.en_name, r.zh_name);
    getOrSet(entityVariants, `${r.category}\u0000${r.en_name}\u0000${r.locale}`, () => []).push(r.zh_name);
  }

  const canonicalZhToEn = new Map<string, string>();
  for (const [zh, ens] of canonicalCandidates) if (ens.size === 1) canonicalZhToEn.set(zh, [...ens][0]!);

  const orderedCats = [...CATEGORY_PRIORITY];
  for (const locMap of enToLocale.values()) for (const cat of locMap.keys()) if (!orderedCats.includes(cat)) orderedCats.push(cat);
  const enToLocaleFlat = new Map<string, Map<string, string>>();
  for (const [loc, catMap] of enToLocale) {
    const flat = new Map<string, string>();
    for (const cat of orderedCats) for (const [en, label] of catMap.get(cat) ?? []) if (!flat.has(en)) flat.set(en, label);
    enToLocaleFlat.set(loc, flat);
  }

  // Unambiguous zh-CN -> zh-TW glossary pairs (official names on both servers).
  const cnToTwCands = new Map<string, Set<string>>();
  for (const cat of orderedCats) {
    const cnMap = enToLocale.get('zh-CN')?.get(cat);
    const twMap = enToLocale.get('zh-TW')?.get(cat);
    if (!cnMap || !twMap) continue;
    for (const [en, canonCn] of cnMap) {
      const canonTw = twMap.get(en);
      if (canonTw === undefined) continue;
      for (const cnVar of new Set([canonCn, ...(entityVariants.get(`${cat}\u0000${en}\u0000zh-CN`) ?? [])])) {
        if ([...cnVar].length >= 2) getOrSet(cnToTwCands, cnVar, () => new Set()).add(canonTw);
      }
    }
  }
  const uniqueTw = enToLocale.get('zh-TW')?.get('unique');
  for (const [cnU, enU] of Object.entries(MAINLAND_UNIQUE_NAMES)) {
    const twU = uniqueTw?.get(enU);
    if (twU && [...cnU].length >= 2) getOrSet(cnToTwCands, cnU, () => new Set()).add(twU);
  }
  const zhCnToZhTw = new Map<string, string>();
  for (const [src, dsts] of cnToTwCands) if (dsts.size === 1) zhCnToZhTw.set(src, [...dsts][0]!);

  // Character-level fallback derived from zh-TW vs zh-TW-s (same strings, two scripts).
  const s2tChars = new Map<string, Set<string>>();
  const t2sChars = new Map<string, Set<string>>();
  for (const [key, twList] of entityVariants) {
    if (!key.endsWith('\u0000zh-TW')) continue;
    const tsList = entityVariants.get(key + '-s') ?? [];
    for (let i = 0; i < Math.min(twList.length, tsList.length); i++) {
      const tw = [...twList[i]!];
      const s = [...tsList[i]!];
      if (tw.length !== s.length) continue;
      for (let j = 0; j < tw.length; j++) {
        if (tw[j] === s[j]) continue;
        getOrSet(s2tChars, s[j]!, () => new Set()).add(tw[j]!);
        getOrSet(t2sChars, tw[j]!, () => new Set()).add(s[j]!);
      }
    }
  }
  // Derived table first; the hand table wins on the few characters where a name used a rarer
  // form (须->鬚, 苏->甦, 荡->盪 ...) because whole official names are handled by the glossary.
  const s2t = new Map<string, string>();
  let derivedS2tSize = 0;
  for (const [s, ts] of s2tChars) if (ts.size === 1) { s2t.set(s, [...ts][0]!); derivedS2tSize++; }
  for (const [s, t] of HAND_S2T) s2t.set(s, t);
  const t2s = new Map<string, string>();
  for (const [t, ss] of t2sChars) if (ss.size === 1) t2s.set(t, [...ss][0]!);
  for (const [t, s] of HAND_T2S) if (!t2s.has(t)) t2s.set(t, s);

  catalog = { buildNames, canonicalZhToEn, enToLocale, enToLocaleFlat, zhCnToZhTw, s2t, t2s, derivedS2tSize };
  return catalog;
}

function mapChars(text: string, table: Map<string, string>): string {
  let out = '';
  for (const ch of text) out += table.get(ch) ?? ch;
  return out;
}

/** Traditional -> Simplified, character by character (used to normalise queries). */
export function toSimplified(text: string): string {
  if (!text || !containsCjk(text)) return text;
  return mapChars(text, localeCatalog().t2s);
}

let glossaryBuckets: Map<string, Array<[string, string]>> | undefined;

function cnToTwBuckets(): Map<string, Array<[string, string]>> {
  if (glossaryBuckets) return glossaryBuckets;
  const grouped = new Map<string, Array<[string, string]>>();
  for (const [src, dst] of localeCatalog().zhCnToZhTw) {
    if (!src || !dst) continue;
    getOrSet(grouped, src[0]!, () => []).push([src, dst]);
  }
  for (const list of grouped.values()) list.sort((a, b) => b[0].length - a[0].length);
  glossaryBuckets = grouped;
  return grouped;
}

/**
 * Simplified -> Traditional (Taiwan) for display. Port of poe2brain translate_text(zh-CN -> zh-TW):
 * longest official game-term glossary match first (e.g. 法师之血 -> 魔血), remaining prose by
 * character table. Text that is already Traditional passes through unchanged.
 */
export function toTraditional(text: string): string {
  if (!text || !containsCjk(text)) return text;
  const buckets = cnToTwBuckets();
  const table = localeCatalog().s2t;
  let out = '';
  let i = 0;
  while (i < text.length) {
    const cands = buckets.get(text[i]!);
    let matched: [string, string] | undefined;
    if (cands) for (const c of cands) if (text.startsWith(c[0], i)) { matched = c; break; }
    if (matched) { out += matched[1]; i += matched[0].length; continue; }
    const cp = text.codePointAt(i)!;
    const ch = String.fromCodePoint(cp);
    out += table.get(ch) ?? ch;
    i += ch.length;
  }
  return out;
}

/** Official Taiwan-server name for an English entity name (entity_names zh-TW), else converted zh-CN. */
export function zhTwName(en: string, categories?: readonly string[]): string | null {
  const cat = localeCatalog();
  if (categories) {
    for (const c of categories) {
      const tw = cat.enToLocale.get('zh-TW')?.get(c)?.get(en);
      if (tw) return tw;
    }
    for (const c of categories) {
      const cn = cat.enToLocale.get('zh-CN')?.get(c)?.get(en);
      if (cn) return toTraditional(cn);
    }
    return null;
  }
  const tw = cat.enToLocaleFlat.get('zh-TW')?.get(en);
  if (tw) return tw;
  const cn = cat.enToLocaleFlat.get('zh-CN')?.get(en);
  return cn ? toTraditional(cn) : null;
}

// ---- query translation -------------------------------------------------------------------

let sortedZhTerms: Array<[string, string]> | undefined;

/** Slang terms longest-first (poe2brain SORTED_ZH_TERMS), keys folded to Simplified too. */
function sortedTerms(): Array<[string, string]> {
  if (sortedZhTerms) return sortedZhTerms;
  const m = new Map<string, string>();
  for (const [zh, en] of ZH_TO_EN_ALIAS_PAIRS) m.set(zh, en);
  const sorted = [...m].sort((a, b) => [...b[0]].length - [...a[0]].length);
  // Fold Traditional slang keys to Simplified so queries normalised by toSimplified still hit.
  const folded = new Map<string, string>();
  for (const [zh, en] of sorted) { if (!folded.has(zh)) folded.set(zh, en); }
  for (const [zh, en] of sorted) { const s = toSimplified(zh); if (!folded.has(s)) folded.set(s, en); }
  sortedZhTerms = [...folded].sort((a, b) => [...b[0]].length - [...a[0]].length);
  return sortedZhTerms;
}

/** Map of slang Chinese -> English (both scripts). */
export function zhToEnAliases(): ReadonlyMap<string, string> {
  return new Map(sortedTerms());
}

function isCjkSubsequence(short: string, full: string): boolean {
  const it = [...full];
  let k = 0;
  for (const ch of short) {
    while (k < it.length && it[k] !== ch) k++;
    if (k >= it.length) return false;
    k++;
  }
  return true;
}

/** Ordered-subsequence matches for CJK abbreviations: [zh label, English]. */
export function resolveFuzzyZhCandidates(query: string, category?: string): Array<[string, string]> {
  const q = toSimplified(query.trim());
  if ([...q].length < 2 || !containsCjk(q)) return [];
  const pool = new Map<string, Set<string>>();
  const names = localeCatalog().buildNames;
  const cats = category && names.has(category) ? [category] : [...names.keys()];
  for (const c of cats) for (const [en, zh] of names.get(c) ?? []) getOrSet(pool, zh, () => new Set()).add(en);
  if (!category) for (const [zh, en] of sortedTerms()) getOrSet(pool, zh, () => new Set()).add(en);
  const hits: Array<[number, string, string]> = [];
  const qLen = [...q].length;
  for (const [zh, ens] of pool) {
    if (ens.size !== 1 || [...zh].length <= qLen) continue;
    const en = [...ens][0]!;
    if (zh.includes(q)) hits.push([0, zh, en]);
    else if (zh[0] === q[0] && isCjkSubsequence(q, zh)) hits.push([1, zh, en]);
  }
  hits.sort((a, b) => a[0] - b[0] || [...a[1]].length - [...b[1]].length || (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));
  const seen = new Map<string, string>();
  for (const [, zh, en] of hits) if (!seen.has(en)) seen.set(en, zh);
  return [...seen].map(([en, zh]) => [zh, en]);
}

/**
 * Translate Chinese PoE2 terms in a query to canonical English (poe2brain translate_zh_query).
 * Accepts Simplified or Traditional input.
 */
export function translateZhQuery(text: string): string {
  if (!text || !containsCjk(text)) return text;
  const stripped = text.trim();
  const canon = localeCatalog().canonicalZhToEn;
  const exact = canon.get(stripped) ?? canon.get(toSimplified(stripped)) ?? MAINLAND_UNIQUE_NAMES[stripped] ?? JEWEL_BASE_ZH_TO_EN[stripped];
  if (exact) return exact;
  let out = toSimplified(text);
  for (const [zh, en] of sortedTerms()) if (out.includes(zh)) out = out.split(zh).join(` ${en} `);
  const translated = out.split(/\s+/).filter(Boolean).join(' ');
  if (translated === toSimplified(stripped)) {
    const fuzzy = resolveFuzzyZhCandidates(stripped);
    if (fuzzy.length === 1) return fuzzy[0]![1];
    return stripped;
  }
  return translated;
}

/** Thrown when a nickname + socket count needs the real item text (poe2brain SocketedItemTextRequired). */
export class SocketedItemTextRequired extends Error {
  readonly itemName: string;
  readonly socketCount: number;
  constructor(name: string, count: number) {
    super(`已記下「${name}」和 ${count} 孔。請在遊戲裡對物品按 Ctrl+C，把完整物品文字貼過來。`);
    this.name = 'SocketedItemTextRequired';
    this.itemName = name;
    this.socketCount = count;
  }
}

const SOCKET_COUNT = '(?<count>[1-6一二三四五六])\\s*[孔洞槽]';
const SOCKET_NAME = '(?<name>[\\u3400-\\u9fff][\\u3400-\\u9fffA-Za-z0-9·]*)';
const SOCKET_RE_A = new RegExp(`^${SOCKET_COUNT}\\s*(?:的\\s*)?${SOCKET_NAME}$`);
const SOCKET_RE_B = new RegExp(`^${SOCKET_NAME}\\s*${SOCKET_COUNT}$`);

/** Refuse "6孔 xxx" nickname queries that have no verified item identity. */
export function requireTextForSocketQuery(query: string, knowledgeLookup = false): void {
  const q = query.trim();
  const m = SOCKET_RE_A.exec(q) ?? SOCKET_RE_B.exec(q);
  if (!m?.groups) return;
  const name = m.groups['name']!;
  if (knowledgeLookup && translateZhQuery(name) !== name) return;
  const n = '一二三四五六'.indexOf(m.groups['count']!);
  throw new SocketedItemTextRequired(name, n >= 0 ? n + 1 : Number(m.groups['count']));
}
