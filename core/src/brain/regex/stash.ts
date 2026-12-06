// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
// The <=50-char PoE2 Stash Search regex compiler: greedy weighted set cover over verified
// word-prefix tokens with fallback tiers (>=4 chars word-prefix -> >=3 -> any >=3 -> >=2 ->
// allow false positives), redundant-token pruning, and a hard length cap.
import { cmpTuple, escapeRegExp, fmtNum } from './common.ts';
import type { Bilingual } from './common.ts';

export const POE2_STASH_REGEX_MAX_CHARS = 50;

export interface CompiledStashRegex {
  purpose: string;
  /** Paste-ready text including the quotes (`"..."` or negated `!"..."`). */
  regex: string;
  charLength: number;
  maxChars: number;
  withinClientLimit: boolean;
  tokens: string[];
  matchedTargetCount: number;
  totalTargets: number;
  falseNegatives: number;
  falsePositives: number;
  usageNote: Bilingual;
}

/** A target group: an id and the tooltip texts that must all be matched. */
export type TargetGroup = [string, string[]];

const INTERNAL_STAT_LINE_RE = /^[a-z0-9 +%_.-]+\[-?\d+\]$/;
const ROLL_RANGE_RE = /\(([+-]?\d+(?:\.\d+)?)\s*-\s*([+-]?\d+(?:\.\d+)?)\)/g;
const ALPHA_SPACE_SPAN_RE = /[a-z]+(?:\s+[a-z]+)*/g;

const EMPTY_NOTE: Bilingual = { zh: '', en: '' };

/** Drop blank lines and internal `stat_id [value]` lines from a mod_tiers stat_text. */
export function sanitizeStatText(statText: string): string {
  const kept: string[] = [];
  for (const raw of statText.split(/\r?\n/)) {
    const ln = raw.trim();
    if (!ln || INTERNAL_STAT_LINE_RE.test(ln)) continue;
    kept.push(ln);
  }
  return kept.join('\n');
}

/** `(5-9)% more X` -> [`5% more X`, `9% more X`]. */
export function renderRollEndpoints(templateText: string): [string, string] {
  const lo = templateText.replace(ROLL_RANGE_RE, (_m, a: string) => fmtNum(Number(a)));
  const hi = templateText.replace(ROLL_RANGE_RE, (_m, _a: string, b: string) => fmtNum(Number(b)));
  return [lo, hi];
}

/** Keep only a Waystone mod's own hazard/mechanic lines (drop the shared bonus lines). */
export function stripWaystoneBonusLines(text: string): string {
  const primary: string[] = [];
  for (const ln of text.split('\n')) {
    const low = ln.toLowerCase();
    if (
      low.includes('waystones found in area')
      || low.includes('more pack size')
      || low.includes('rarity of items found in this area')
      || low.includes('more magic and rare monsters')
      || low.includes('more chance of monster modifiers')
      || low === 'monsters have 13% more effectiveness'
      || low === 'monsters have 15% more effectiveness'
      || low === 'monsters have 16% more effectiveness'
    ) continue;
    primary.push(ln);
  }
  return primary.length ? primary.join('\n') : text;
}

/** Every 2..12-char lowercase substring of the anchor sample found in all samples, best first. */
export function candidateTokensForSamples(samples: readonly string[]): string[] {
  if (!samples.length) return [];
  const anchor = stripWaystoneBonusLines(samples[0]!).toLowerCase();
  const spans = anchor.match(ALPHA_SPACE_SPAN_RE) ?? [];
  const cands = new Map<string, boolean>();
  for (const span of spans) {
    const norm = span.replace(/\s+/g, ' ').trim();
    const n = norm.length;
    for (let length = 2; length < Math.min(13, n + 1); length++) {
      for (let start = 0; start < n - length + 1; start++) {
        const sub = norm.slice(start, start + length);
        if (sub[0] === ' ' || sub[sub.length - 1] === ' ') continue;
        if (sub.replace(/ /g, '').length < 2) continue;
        const isWordStart = start === 0 || norm[start - 1] === ' ';
        if (isWordStart || !cands.has(sub)) cands.set(sub, isWordStart);
      }
    }
  }
  const lowSamples = samples.map(s => s.toLowerCase());
  const verified = [...cands.keys()].filter(tok => lowSamples.every(s => s.includes(tok)));
  verified.sort((a, b) => cmpTuple(
    [cands.get(a) ? 0 : 1, a.length, a.includes(' ') ? 1 : 0, a],
    [cands.get(b) ? 0 : 1, b.length, b.includes(' ') ? 1 : 0, b],
  ));
  return verified;
}

interface PoolEntry {
  cov: Set<number>;
  fp: number;
  isWp: boolean;
}

export interface CompileOptions {
  negate?: boolean;
  maxChars?: number;
  usageNote?: Bilingual;
}

/**
 * Compile a minimal Stash Search regex covering every target group (0 false negatives) while
 * rejecting `negativeTexts`, strictly honouring `len(regex) <= maxChars`.
 */
export function compileMinimalStashRegex(
  purpose: string,
  targetGroups: ReadonlyArray<readonly [string, readonly string[]]>,
  negativeTexts: readonly string[],
  opts: CompileOptions = {},
): CompiledStashRegex {
  const negate = opts.negate ?? false;
  const maxChars = opts.maxChars ?? POE2_STASH_REGEX_MAX_CHARS;
  const usageNote = opts.usageNote ?? EMPTY_NOTE;
  const wrapperOverhead = negate ? 3 : 2;
  const preferredInnerBudget = Math.max(8, maxChars - 3);
  const hardInnerBudget = Math.max(8, maxChars - wrapperOverhead);

  const active = targetGroups.filter(([, s]) => s.length).map(([g, s]) => [g, [...s]] as TargetGroup);
  if (!active.length) {
    const empty = negate ? '!".*"' : '""';
    return {
      purpose, regex: empty, charLength: empty.length, maxChars, withinClientLimit: empty.length <= maxChars,
      tokens: [], matchedTargetCount: 0, totalTargets: 0, falseNegatives: 0, falsePositives: 0, usageNote,
    };
  }

  const negLower = negativeTexts.filter(n => n).map(n => n.toLowerCase());
  const groupLow = active.map(([, s]) => s.map(x => x.toLowerCase()));
  const nGroups = active.length;

  const pool = new Map<string, PoolEntry>();
  for (const [, samps] of active) {
    for (const tok of candidateTokensForSamples(samps)) {
      if (pool.has(tok)) continue;
      const fp = negLower.filter(neg => neg.includes(tok)).length;
      const cov = new Set<number>();
      groupLow.forEach((g, j) => { if (g.every(gs => gs.includes(tok))) cov.add(j); });
      if (cov.size) {
        const wp = new RegExp(`(?:^|\\s)${escapeRegExp(tok)}`, 'i');
        const isWp = [...cov].some(j => groupLow[j]!.every(gs => wp.test(gs)));
        pool.set(tok, { cov, fp, isWp });
      }
    }
  }

  const solveCover = (minTokLen: number, allowFp: boolean, requireWordPrefix = false): string[] => {
    const uncovered = new Set<number>(Array.from({ length: nGroups }, (_, i) => i));
    const chosen: string[] = [];
    while (uncovered.size) {
      let bestTok: string | null = null;
      let bestScore: Array<number | string> | null = null;
      for (const [tok, { cov, fp, isWp }] of pool) {
        if (tok.length < minTokLen) continue;
        if (!allowFp && fp > 0) continue;
        if (requireWordPrefix && !isWp) continue;
        let newly = 0;
        for (const j of cov) if (uncovered.has(j)) newly++;
        if (!newly) continue;
        const addedCost = tok.length + (chosen.length ? 1 : 0);
        const score = [fp, isWp ? 0 : 1, addedCost / newly, tok.length, tok];
        if (bestScore === null || cmpTuple(score, bestScore) < 0) {
          bestScore = score;
          bestTok = tok;
        }
      }
      if (bestTok === null) {
        if (requireWordPrefix) return solveCover(minTokLen, allowFp, false);
        const gPick = Math.min(...uncovered);
        const fallback: Array<[number, number, number, string]> = [];
        for (const [tok, { cov, fp, isWp }] of pool) if (cov.has(gPick)) fallback.push([fp, isWp ? 0 : 1, tok.length, tok]);
        if (fallback.length) {
          fallback.sort((a, b) => cmpTuple(a, b));
          bestTok = fallback[0]![3];
        } else {
          bestTok = groupLow[gPick]![0]!.replace(/[^a-z]+/g, '').slice(0, 4) || 'mod';
          pool.set(bestTok, { cov: new Set([gPick]), fp: 0, isWp: true });
        }
      }
      chosen.push(bestTok);
      for (const j of pool.get(bestTok)!.cov) uncovered.delete(j);
    }
    const pruned = [...chosen];
    let i = 0;
    while (i < pruned.length) {
      const union = new Set<number>();
      pruned.forEach((t, k) => { if (k !== i) for (const j of pool.get(t)!.cov) union.add(j); });
      if (union.size === nGroups) pruned.splice(i, 1);
      else i++;
    }
    return pruned;
  };

  const len = (toks: string[]): number => toks.join('|').length;
  let selected = solveCover(4, false, true);
  if (len(selected) > preferredInnerBudget) selected = solveCover(3, false, true);
  if (len(selected) > preferredInnerBudget) selected = solveCover(3, false, false);
  if (len(selected) > preferredInnerBudget) selected = solveCover(2, false, false);
  if (len(selected) > hardInnerBudget) selected = solveCover(2, true, false);
  while (selected.length > 1 && len(selected) > hardInnerBudget) selected.pop();

  let inner = selected.join('|');
  if (inner.length > hardInnerBudget) inner = inner.slice(0, hardInnerBudget).replace(/[| ]+$/, '');

  let compiled: RegExp | null;
  try { compiled = new RegExp(inner, 'i'); } catch { compiled = null; }
  const test = (s: string): boolean => (compiled ? compiled.test(s) : false);
  const matched = groupLow.filter(g => g.every(gs => test(gs))).length;
  const fpCount = negLower.filter(neg => test(neg)).length;
  const regex = negate ? `!"${inner}"` : `"${inner}"`;
  return {
    purpose,
    regex,
    charLength: regex.length,
    maxChars,
    withinClientLimit: regex.length <= maxChars,
    tokens: selected,
    matchedTargetCount: matched,
    totalTargets: nGroups,
    falseNegatives: nGroups - matched,
    falsePositives: fpCount,
    usageNote,
  };
}

/** Inner pattern of a compiled regex (`"x"` -> `x`, `!"x"` -> `x`). */
export function regexInner(regex: string): string {
  return regex.replace(/^!?"/, '').replace(/"$/, '');
}

/** Python `s.strip('"')`. */
export function stripQuotes(s: string): string {
  return s.replace(/^"+|"+$/g, '');
}
