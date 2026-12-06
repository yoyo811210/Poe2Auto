// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
// Shared loot-filter types (poe2brain models/filters.py) and small Python-compat helpers.

export const POE2_PATCH = '0.5.5';
export const DEFAULT_LEAGUE = 'Forbidden Rites';

/** User-facing text: Traditional Chinese (Taiwan) + English. */
export type Localized = { zh: string; en: string };

export function L(en: string, zh: string): Localized {
  return { en, zh };
}

export type StrictnessTier = 'soft' | 'regular' | 'semi_strict' | 'strict' | 'very_strict' | 'uber_strict';
export const STRICTNESS_TIERS: readonly StrictnessTier[] = ['soft', 'regular', 'semi_strict', 'strict', 'very_strict', 'uber_strict'];

export type SemanticDropTier =
  | 's_plus' | 's' | 'a' | 'b' | 'c' | 'd'
  | 'build_upgrade' | 'waystone_high' | 'waystone_prog' | 'chancing'
  | 'gold_high' | 'gold_low' | 'hide';

export type SoundPackStyle = 'celestial_chime' | 'ritual_gong' | 'cyber_synth' | 'arcade_retro' | 'zen_minimal' | 'voice_callout';
export const SOUND_PACK_STYLES: readonly SoundPackStyle[] = ['celestial_chime', 'ritual_gong', 'cyber_synth', 'arcade_retro', 'zen_minimal', 'voice_callout'];

export type ColorVisionDeficiency = 'deuteranopia' | 'protanopia' | 'tritanopia';

// ---------------------------------------------------------------- colours

export type Rgba = { r: number; g: number; b: number; a: number };
export type ColorInput = Rgba | string | readonly number[] | { r: number; g: number; b: number; a?: number };

function chan(v: number, what: string): number {
  const n = Math.trunc(Number(v));
  if (!Number.isFinite(n) || n < 0 || n > 255) throw new Error(`Colour channel ${what}=${v} outside 0..255`);
  return n;
}

export function rgba(r: number, g: number, b: number, a = 255): Rgba {
  return { r: chan(r, 'r'), g: chan(g, 'g'), b: chan(b, 'b'), a: chan(a, 'a') };
}

/** RgbaColor.from_any: hex (#rgb, #rrggbb, #rrggbbaa), "r g b [a]", [r,g,b(,a)] or {r,g,b,a}. */
export function colorFrom(value: ColorInput): Rgba {
  if (Array.isArray(value)) {
    const v = value as readonly number[];
    if (v.length === 3) return rgba(v[0]!, v[1]!, v[2]!, 255);
    if (v.length === 4) return rgba(v[0]!, v[1]!, v[2]!, v[3]!);
    throw new Error(`Expected 3 or 4 channel color sequence, got ${JSON.stringify(value)}`);
  }
  if (typeof value === 'string') {
    const s = value.trim();
    if (s.startsWith('#')) {
      let h = s.slice(1);
      if (h.length === 3) h = [...h].map(ch => ch + ch).join('');
      if (!/^[0-9a-fA-F]+$/.test(h)) throw new Error(`Invalid hex color '${value}'`);
      if (h.length === 6) return rgba(parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), 255);
      if (h.length === 8) return rgba(parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), parseInt(h.slice(6, 8), 16));
      throw new Error(`Invalid hex color '${value}'`);
    }
    const parts = s.replace(/,/g, ' ').split(/\s+/).filter(Boolean).map(p => {
      if (!/^[+-]?\d+$/.test(p)) throw new Error(`Cannot parse color '${value}'`);
      return parseInt(p, 10);
    });
    if (parts.length === 3 || parts.length === 4) return colorFrom(parts);
    throw new Error(`Cannot parse color '${value}'`);
  }
  if (value && typeof value === 'object') {
    const o = value as { r: number; g: number; b: number; a?: number };
    return rgba(o.r, o.g, o.b, o.a ?? 255);
  }
  throw new Error(`Cannot parse color ${String(value)}`);
}

export function colorTokens(c: Rgba): string {
  return `${c.r} ${c.g} ${c.b} ${c.a}`;
}

export function colorCss(c: Rgba): string {
  return `rgba(${c.r}, ${c.g}, ${c.b}, ${pyRoundTo(c.a / 255, 3)})`;
}

export function colorHex(c: Rgba): string {
  const h = (n: number) => n.toString(16).padStart(2, '0');
  return c.a === 255 ? `#${h(c.r)}${h(c.g)}${h(c.b)}` : `#${h(c.r)}${h(c.g)}${h(c.b)}${h(c.a)}`;
}

// ---------------------------------------------------------------- styles / themes

export type BeamSpec = { color: string; temp: boolean };
export type MinimapIconSpec = { size: number; color: string; shape: string };

export function beamLine(b: BeamSpec): string {
  return b.temp ? `PlayEffect ${b.color} Temp` : `PlayEffect ${b.color}`;
}

export function iconLine(i: MinimapIconSpec): string {
  return i.size === -1 ? 'MinimapIcon -1' : `MinimapIcon ${i.size} ${i.color} ${i.shape}`;
}

export type TierVisualStyle = {
  tier: SemanticDropTier;
  fontSize: number;
  textColor: Rgba;
  borderColor: Rgba;
  backgroundColor: Rgba;
  beam: BeamSpec | null;
  minimapIcon: MinimapIconSpec | null;
  builtinSoundId: number | string | null;
  soundVolume: number;
  contrastRatio: number;
};

export type VisualThemeSpec = {
  id: string;
  name: Localized;
  description: Localized;
  basePreset: string | null;
  stylePrompt: string | null;
  minContrastRatio: number;
  tiers: Record<string, TierVisualStyle>;
};

export function cloneTheme(t: VisualThemeSpec): VisualThemeSpec {
  return structuredClone(t);
}

// ---------------------------------------------------------------- build context

/**
 * Build-aware highlight context (poe2brain BuildFilterContext). Produce it from plain PoB data with
 * `buildFilterContextFromPob()` (see coop.ts) or merge several with `mergeBuildFilterContexts()`.
 */
export type BuildFilterContext = {
  className: string | null;
  ascendancyName: string | null;
  level: number;
  mainSkill: string | null;
  weaponFilterClasses: string[];
  offhandFilterClasses: string[];
  /** Base-item tags such as int_armour, dex_int_armour, str_armour. */
  preferredArmourTags: string[];
  /** Subset of fire | cold | lightning | chaos below cap. */
  uncappedResists: string[];
  equippedBases: string[];
  partyMembers: string[];
};

// ---------------------------------------------------------------- diagnostics

export type DiagnosticGroup = 'syntax' | 'legacy' | 'gamedata' | 'condition' | 'style' | 'sound' | 'structure';

export type FilterDiagnostic = {
  severity: 'error' | 'warning';
  code: string;
  group: DiagnosticGroup;
  message: Localized;
  line: number;
  blockIndex: number | null;
  suggestion: Localized | null;
};

export type FilterValidationReport = {
  valid: boolean;
  patch: string;
  totalBlocks: number;
  showBlocks: number;
  hideBlocks: number;
  errorCount: number;
  warningCount: number;
  diagnostics: FilterDiagnostic[];
};

/**
 * Stand-in for the PoE2 filter folder (poe2brain passed a Path). `has(rel)` answers whether a file
 * exists relative to that folder (forward slashes). Build one with `filterDirView()`.
 */
export type FilterDirView = { has(relPath: string): boolean; label?: string };

export function filterDirView(files: Iterable<string> | ((rel: string) => boolean), label = 'filter folder'): FilterDirView {
  if (typeof files === 'function') {
    const fn = files;
    return { has: rel => fn(normRel(rel)), label };
  }
  const set = new Set([...files].map(f => normRel(f).toLowerCase()));
  return { has: rel => set.has(normRel(rel).toLowerCase()), label };
}

export function normRel(p: string): string {
  return p.replace(/\\/g, '/').replace(/^\.\//, '');
}

export type FilterHealReport = {
  valid: boolean;
  patch: string;
  healedText: string;
  fixesApplied: string[];
  healedBasetypes: string[];
  prunedBlocks: number;
  originalErrorCount: number;
  validation: FilterValidationReport;
};

export type FilterCompileResult = {
  filterName: string;
  patch: string;
  league: string | null;
  strictness: StrictnessTier;
  themeId: string;
  soundPackId: string | null;
  filterText: string;
  validation: FilterValidationReport;
  buildContext: BuildFilterContext | null;
  economyTieredItems: number;
  healedBasetypes: string[];
  injectedOverrideBlocks: number;
};

// ---------------------------------------------------------------- Python-compat numerics

/** Python 3 round(x): round half to even. */
export function pyRound(x: number): number {
  const f = Math.floor(x);
  const d = x - f;
  if (d > 0.5) return f + 1;
  if (d < 0.5) return f;
  return f % 2 === 0 ? f : f + 1;
}

/** Python round(x, n) (close enough: decimal rounding of the exact binary value). */
export function pyRoundTo(x: number, n: number): number {
  if (!Number.isFinite(x)) return x;
  return Number(x.toFixed(n));
}

/** Python float modulo (result has the sign of the divisor). */
export function pyMod(a: number, b: number): number {
  const r = a % b;
  return r !== 0 && (r < 0) !== (b < 0) ? r + b : r;
}

/** Python int(str) for plain integer literals; null when it would raise. */
export function pyInt(s: string): number | null {
  const t = s.trim().replace(/_/g, '');
  return /^[+-]?\d+$/.test(t) ? parseInt(t, 10) : null;
}

/** Python str.isdigit() for ASCII text. */
export function isDigits(s: string): boolean {
  return /^\d+$/.test(s);
}

/** Python `s.lstrip("-").isdigit()`. */
export function isSignedDigits(s: string): boolean {
  return /^-*\d+$/.test(s);
}

export function capitalize(s: string): string {
  return s ? s[0]!.toUpperCase() + s.slice(1).toLowerCase() : s;
}

/** Python repr() of a list of strings, e.g. ['Body Armours']. */
export function pyListRepr(items: readonly string[]): string {
  return '[' + items.map(s => (s.includes("'") && !s.includes('"') ? `"${s}"` : `'${s.replace(/'/g, "\\'")}'`)).join(', ') + ']';
}

/** Order-preserving dedup that drops empty strings (poe2brain _dedup_preserve_order). */
export function dedup(items: Iterable<string | null | undefined>): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const x of items) {
    if (!x || seen.has(x)) continue;
    seen.add(x);
    out.push(x);
  }
  return out;
}

/** Python sorted() over strings (code-point order). */
export function pySorted(items: Iterable<string>): string[] {
  return [...items].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

// difflib.get_close_matches(word, possibilities, n, cutoff)
function matchingBlocksSize(a: string, b: string): number {
  const b2j = new Map<string, number[]>();
  for (let j = 0; j < b.length; j++) {
    const ch = b[j]!;
    const list = b2j.get(ch);
    if (list) list.push(j); else b2j.set(ch, [j]);
  }
  const longest = (alo: number, ahi: number, blo: number, bhi: number): [number, number, number] => {
    let besti = alo, bestj = blo, bestsize = 0;
    let j2len = new Map<number, number>();
    for (let i = alo; i < ahi; i++) {
      const next = new Map<number, number>();
      for (const j of b2j.get(a[i]!) ?? []) {
        if (j < blo) continue;
        if (j >= bhi) break;
        const k = (j2len.get(j - 1) ?? 0) + 1;
        next.set(j, k);
        if (k > bestsize) { besti = i - k + 1; bestj = j - k + 1; bestsize = k; }
      }
      j2len = next;
    }
    return [besti, bestj, bestsize];
  };
  let total = 0;
  const queue: Array<[number, number, number, number]> = [[0, a.length, 0, b.length]];
  while (queue.length) {
    const [alo, ahi, blo, bhi] = queue.pop()!;
    const [i, j, k] = longest(alo, ahi, blo, bhi);
    if (k) {
      total += k;
      if (alo < i && blo < j) queue.push([alo, i, blo, j]);
      if (i + k < ahi && j + k < bhi) queue.push([i + k, ahi, j + k, bhi]);
    }
  }
  return total;
}

export function closeMatches(word: string, possibilities: Iterable<string>, n = 3, cutoff = 0.6): string[] {
  const scored: Array<[number, string]> = [];
  const lb = word.length;
  const bCount = new Map<string, number>();
  for (const ch of word) bCount.set(ch, (bCount.get(ch) ?? 0) + 1);
  for (const x of possibilities) {
    const la = x.length;
    const total = la + lb;
    if (!total) continue;
    if ((2 * Math.min(la, lb)) / total < cutoff) continue;
    const avail = new Map(bCount);
    let q = 0;
    for (const ch of x) {
      const v = avail.get(ch) ?? 0;
      if (v > 0) { q++; avail.set(ch, v - 1); }
    }
    if ((2 * q) / total < cutoff) continue;
    const r = (2 * matchingBlocksSize(x, word)) / total;
    if (r >= cutoff) scored.push([r, x]);
  }
  scored.sort((p, q) => (q[0] - p[0]) || (q[1] > p[1] ? 1 : q[1] < p[1] ? -1 : 0));
  return scored.slice(0, n).map(s => s[1]);
}

/** Python-style word boundary for Unicode text (JS \b is ASCII only). */
export const PY_B = '(?:(?<=[\\p{L}\\p{N}_])(?![\\p{L}\\p{N}_])|(?<![\\p{L}\\p{N}_])(?=[\\p{L}\\p{N}_]))';

export function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
}

export function isAscii(s: string): boolean {
  return /^[\x00-\x7f]*$/.test(s);
}

export function hasCjk(text: string): boolean {
  return /[一-鿿]/.test(text);
}
