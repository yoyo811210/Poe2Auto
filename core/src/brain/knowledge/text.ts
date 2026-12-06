// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
// Query/FTS5 helpers from poe2brain knowledge/mechanics.py, plus the display-side Chinese helpers
// (Traditional names for records and English-term glossaries).
import { rows } from '../db.ts';
import { FTS_STOPWORDS, MECHANIC_HINT_TERMS, CATEGORY_DOC_TYPE_ALIASES, POB_UNIQUE_META_PREFIXES, SPELLING_SYNONYMS, TOPIC_ABBREVIATIONS } from './data.ts';
import { containsCjk, localeCatalog, toSimplified, toTraditional } from './zh.ts';

export const POE2_PATCH = '0.5.5';

export const POSSESSIVE_RE = /['’]s\b/gi;
const TOKEN_RE = /[A-Za-z0-9]+/g;
export const PLUS_LEVEL_RE = /\+\s*(\d+)/;
export const STALE_BASE_PREFIX_RE = /^(expert|advanced)\s+(.+)$/i;
export const ROMAN_SUFFIX_RE = /\s+(I|II|III|IV|V)$/;

export function stripPossessive(text: string): string {
  return text.replace(POSSESSIVE_RE, '');
}

export function extractQueryTokens(query: string): string[] {
  const normalized = query.replace(/’/g, "'").replace(/‘/g, "'");
  const raw = stripPossessive(normalized).match(TOKEN_RE) ?? [];
  const out: string[] = [];
  for (const tok of raw) {
    const abbr = TOPIC_ABBREVIATIONS[tok.toLowerCase()];
    if (abbr !== undefined && raw.length <= 3) out.push(...(abbr.match(TOKEN_RE) ?? []));
    else out.push(tok);
  }
  return out;
}

/** Natural-language text -> safe SQLite FTS5 MATCH expression. */
export function sanitizeFts5Query(query: string, operator: 'AND' | 'OR' = 'AND'): string {
  const tokens = extractQueryTokens(query);
  if (!tokens.length) return '';
  const filtered = tokens.filter(t => !FTS_STOPWORDS.has(t.toLowerCase()));
  const active = filtered.length ? filtered : tokens;
  const clauses: string[] = [];
  const seen = new Set<string>();
  for (const tok of active) {
    const low = tok.toLowerCase();
    if (seen.has(low)) continue;
    seen.add(low);
    const alt = SPELLING_SYNONYMS[low];
    if (alt && alt !== low) { seen.add(alt); clauses.push(`("${low}" OR "${alt}")`); }
    else clauses.push(`"${low}"`);
  }
  return clauses.join(` ${operator} `);
}

export function cleanUniqueLines(lines: string[]): [string[], boolean] {
  const cleaned: string[] = [];
  let hasVariants = false;
  for (const line of lines) {
    const s = String(line).trim();
    if (!s) continue;
    if (POB_UNIQUE_META_PREFIXES.some(p => s.startsWith(p))) { hasVariants = true; continue; }
    cleaned.push(s);
  }
  return [cleaned, hasVariants];
}

export function truncateText(text: string, maxChars = 260): string {
  const compact = text.replace(/\s+/g, ' ').trim();
  if (compact.length <= maxChars) return compact;
  return compact.slice(0, maxChars - 1).trimEnd() + '…';
}

export function resolveCategoryFilter(category: string | null | undefined): [string | null, string | null] {
  if (!category) return [null, null];
  let norm = category.trim().toLowerCase();
  if (!norm) return [null, null];
  const dt = CATEGORY_DOC_TYPE_ALIASES[norm];
  if (dt) return [dt, null];
  if (norm === 'defense') norm = 'defence';
  return [null, norm];
}

export function touchesMechanics(query: string, tokens: string[]): boolean {
  if (query.includes('%') || query.includes('=')) return true;
  return tokens.some(t => MECHANIC_HINT_TERMS.has(t.toLowerCase()));
}

export function isStopword(t: string): boolean {
  return FTS_STOPWORDS.has(t.toLowerCase());
}

/** Python-style round(x, n) for display numbers. */
export function round(x: number, n: number): number {
  const f = 10 ** n;
  return Math.round(x * f) / f;
}

// ---- display-side Chinese -----------------------------------------------------------------

let cjkNames: Map<string, string[]> | undefined;

/** zh_names indexed in knowledge_cjk_fts (both scripts), keyed by "doc_type|doc_id". */
function cjkNameIndex(): Map<string, string[]> {
  if (cjkNames) return cjkNames;
  cjkNames = new Map();
  for (const r of rows<{ doc_type: string; doc_id: string; zh_names: string }>("SELECT doc_type, doc_id, zh_names FROM knowledge_cjk_fts WHERE zh_names != ''")) {
    cjkNames.set(`${r.doc_type}|${r.doc_id}`, r.zh_names.split(/\s+/).filter(Boolean));
  }
  return cjkNames;
}

/** Pick the Traditional rendering out of a CN/TW name list, else convert the first one. */
export function pickTraditional(names: readonly string[]): string | null {
  if (!names.length) return null;
  const tw = names.find(n => toTraditional(n) === n && toSimplified(n) !== n);
  return tw ?? toTraditional(names[0]!);
}

/** Traditional display name for a search document, from the CJK index. */
export function zhForDoc(docType: string, docId: string): string | null {
  const names = cjkNameIndex().get(`${docType}|${docId}`);
  return names ? pickTraditional(names) : null;
}

let enBuckets: Map<string, Array<[string, string]>> | undefined;

/** English game terms (>= 3 chars) found in an English text, with their Taiwan-server names. */
export function enGlossary(text: string): Array<{ en: string; zh: string }> {
  if (!text || containsCjk(text)) return [];
  if (!enBuckets) {
    enBuckets = new Map();
    for (const [en, zh] of localeCatalog().enToLocaleFlat.get('zh-TW') ?? []) {
      if (en.length < 3 || !zh) continue;
      const k = en[0]!.toLowerCase();
      let list = enBuckets.get(k);
      if (!list) { list = []; enBuckets.set(k, list); }
      list.push([en, zh]);
    }
    for (const list of enBuckets.values()) list.sort((a, b) => b[0].length - a[0].length);
  }
  const isWord = (ch: string | undefined): boolean => !!ch && /[A-Za-z0-9_]/.test(ch);
  const out: Array<{ en: string; zh: string }> = [];
  const seen = new Set<string>();
  const low = text.toLowerCase();
  let i = 0;
  while (i < text.length) {
    if (isWord(text[i - 1])) { i++; continue; }
    const cands = enBuckets.get(low[i]!);
    let hit: [string, string] | undefined;
    if (cands) {
      for (const c of cands) {
        if (low.startsWith(c[0].toLowerCase(), i) && !isWord(text[i + c[0].length]) && text.startsWith(c[0], i)) { hit = c; break; }
      }
    }
    if (hit) {
      if (!seen.has(hit[0])) { seen.add(hit[0]); out.push({ en: hit[0], zh: hit[1] }); }
      i += hit[0].length;
    } else i++;
  }
  return out;
}
