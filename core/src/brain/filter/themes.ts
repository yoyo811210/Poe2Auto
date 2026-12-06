// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
// Colour math, WCAG contrast, Vienot/Machado CVD simulation and theme composition (poe2brain filters/themes.py).

import { VALID_COLOR_SET, VALID_SHAPE_SET, VALID_SHAPES } from './grammar.ts';
import {
  CVD_AUDIT_TIERS, CVD_PROMPT_KEYWORDS, CVD_SAFE_COLOR_REMAP, LOOK_CVD_KEYWORDS, LOOK_SOUND_STYLE_KEYWORDS,
  LOOK_WARM_NIGHT_KEYWORDS, LOOK_ZH_VOICE_KEYWORDS, NAMED_SWATCHES, POE_COLOR_PALETTE, PROMPT_PRESET_KEYWORDS,
  THEME_PRESETS, TIER_ALIASES, TIER_HIERARCHY,
} from './themePresets.ts';
import type { ColorSpec } from './themePresets.ts';
import {
  L, PY_B, cloneTheme, colorFrom, escapeRe, hasCjk, isAscii, pyMod, pyRound, pyRoundTo, pySorted, rgba,
} from './types.ts';
import type { ColorInput, ColorVisionDeficiency, Rgba, SemanticDropTier, SoundPackStyle, TierVisualStyle, VisualThemeSpec } from './types.ts';

export const WRAECLAST_GROUND_RGB: readonly [number, number, number] = [18, 20, 26];
type RGB = readonly [number, number, number];

const CVD_LINEAR_MATRICES: Record<ColorVisionDeficiency, readonly (readonly number[])[]> = {
  deuteranopia: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.011820, 0.042940, 0.968881]],
  protanopia: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  tritanopia: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.303900]],
};
const CVD_MODES: readonly ColorVisionDeficiency[] = ['deuteranopia', 'protanopia', 'tritanopia'];

function srgbChannelLum(c: number): number {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}

export function compositeOverGround(bg: Rgba, ground: RGB = WRAECLAST_GROUND_RGB): RGB {
  const a = bg.a / 255;
  const ch = (v: number, g: number) => Math.max(0, Math.min(255, pyRound(v * a + g * (1 - a))));
  return [ch(bg.r, ground[0]), ch(bg.g, ground[1]), ch(bg.b, ground[2])];
}

export function relativeLuminance(rgb: RGB): number {
  return 0.2126 * srgbChannelLum(rgb[0]) + 0.7152 * srgbChannelLum(rgb[1]) + 0.0722 * srgbChannelLum(rgb[2]);
}

function linearToSrgbByte(val: number): number {
  const c = Math.max(0, Math.min(1, val));
  const s = c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055;
  return Math.max(0, Math.min(255, pyRound(s * 255)));
}

function asRgb(c: Rgba | RGB): RGB {
  return Array.isArray(c) ? (c as RGB) : [(c as Rgba).r, (c as Rgba).g, (c as Rgba).b];
}

/** Simulate full dichromacy in linear sRGB. */
export function simulateCvdColor(color: Rgba | RGB, deficiency: ColorVisionDeficiency = 'deuteranopia'): Rgba {
  const mode = deficiency.trim().toLowerCase() as ColorVisionDeficiency;
  const m = CVD_LINEAR_MATRICES[mode];
  if (!m) throw new Error(`Unknown colour vision deficiency '${deficiency}'`);
  const [r, g, b] = asRgb(color);
  const alpha = Array.isArray(color) ? 255 : (color as Rgba).a;
  const rl = srgbChannelLum(r), gl = srgbChannelLum(g), bl = srgbChannelLum(b);
  const out = m.map(row => row[0]! * rl + row[1]! * gl + row[2]! * bl);
  return rgba(linearToSrgbByte(out[0]!), linearToSrgbByte(out[1]!), linearToSrgbByte(out[2]!), alpha);
}

/** sRGB (D65) -> CIELAB. */
export function rgbToCielab(color: Rgba | RGB): [number, number, number] {
  const [r, g, b] = asRgb(color);
  const rl = srgbChannelLum(r), gl = srgbChannelLum(g), bl = srgbChannelLum(b);
  const x = (rl * 0.4124564 + gl * 0.3575761 + bl * 0.1804375) / 0.95047;
  const y = (rl * 0.2126729 + gl * 0.7151522 + bl * 0.0721750) / 1.0;
  const z = (rl * 0.0193339 + gl * 0.1191920 + bl * 0.9503041) / 1.08883;
  const f = (t: number) => (t > 0.008856 ? t ** (1 / 3) : 7.787 * t + 16 / 116);
  const fx = f(x), fy = f(y), fz = f(z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

export function computeCieDeltaE(a: Rgba | RGB, b: Rgba | RGB): number {
  const la = rgbToCielab(a), lb = rgbToCielab(b);
  return pyRoundTo(Math.hypot(la[0] - lb[0], la[1] - lb[1], la[2] - lb[2]), 2);
}

function plateRmsDeltaE(a: TierVisualStyle, b: TierVisualStyle, mode: ColorVisionDeficiency | null): [number, number] {
  const bgA = compositeOverGround(a.backgroundColor);
  const bgB = compositeOverGround(b.backgroundColor);
  const sim = (c: Rgba | RGB) => (mode ? simulateCvdColor(c, mode) : c);
  const fg = computeCieDeltaE(sim(a.textColor), sim(b.textColor));
  const bd = computeCieDeltaE(sim(a.borderColor), sim(b.borderColor));
  const bg = computeCieDeltaE(sim(bgA), sim(bgB));
  return [pyRoundTo(Math.sqrt((fg ** 2 + bd ** 2 + bg ** 2) / 3), 2), pyRoundTo(Math.max(fg, bd, bg), 2)];
}

export type CvdPairSeparation = {
  tierA: string;
  tierB: string;
  deficiency: ColorVisionDeficiency;
  normalRmsDeltaE: number;
  cvdRmsDeltaE: number;
  cvdMaxChannelDeltaE: number;
  luminanceDelta: number;
  distinctMinimapShapes: boolean;
  reliesOnRedGreenHueAlone: boolean;
};

export type CvdThemeAuditReport = {
  themeId: string;
  cvdSafe: boolean;
  minDeuteranopiaDeltaE: number;
  minProtanopiaDeltaE: number;
  minTritanopiaDeltaE: number;
  distinctMinimapShapeCount: number;
  duplicateMinimapShapes: string[];
  redGreenConflicts: string[];
  worstPairs: CvdPairSeparation[];
};

/** Audit a theme for deuteranopia/protanopia/tritanopia separation and minimap geometry. */
export function auditThemeCvd(theme: VisualThemeSpec, opts: { minCvdDeltaE?: number; requireUniqueShapes?: boolean } = {}): CvdThemeAuditReport {
  const minDe = opts.minCvdDeltaE ?? 12.0;
  const present = CVD_AUDIT_TIERS.filter(tk => tk in theme.tiers);
  const shapeOwners = new Map<string, string[]>();
  const rg: Record<'Red' | 'Green', string[]> = { Red: [], Green: [] };
  for (const tk of present) {
    const st = theme.tiers[tk]!;
    if (st.minimapIcon && st.minimapIcon.size >= 0) {
      const list = shapeOwners.get(st.minimapIcon.shape) ?? [];
      list.push(tk);
      shapeOwners.set(st.minimapIcon.shape, list);
      if (st.minimapIcon.color === 'Red' || st.minimapIcon.color === 'Green') rg[st.minimapIcon.color].push(`${tk}:icon`);
    }
    if (st.beam && (st.beam.color === 'Red' || st.beam.color === 'Green')) rg[st.beam.color].push(`${tk}:beam`);
  }
  const duplicateShapes = pySorted(shapeOwners.keys())
    .filter(sh => shapeOwners.get(sh)!.length > 1)
    .map(sh => `${sh} (${shapeOwners.get(sh)!.join(', ')})`);
  const conflicts: string[] = [];
  const reprList = (xs: string[]) => '[' + xs.map(x => `'${x}'`).join(', ') + ']';
  if (rg.Red.length && rg.Green.length) conflicts.push(`Red vs Green beam/icon mix: Red=${reprList(rg.Red)} vs Green=${reprList(rg.Green)}`);

  const pairs: CvdPairSeparation[] = [];
  const minBy: Record<ColorVisionDeficiency, number> = { deuteranopia: 999, protanopia: 999, tritanopia: 999 };
  for (let i = 0; i < present.length; i++) {
    for (let j = i + 1; j < present.length; j++) {
      const ta = present[i]!, tb = present[j]!;
      const sa = theme.tiers[ta]!, sb = theme.tiers[tb]!;
      const [normRms] = plateRmsDeltaE(sa, sb, null);
      const lumA = relativeLuminance(asRgb(sa.textColor));
      const lumB = relativeLuminance(asRgb(sb.textColor));
      const bgA = relativeLuminance(compositeOverGround(sa.backgroundColor));
      const bgB = relativeLuminance(compositeOverGround(sb.backgroundColor));
      const lumDelta = pyRoundTo(Math.max(Math.abs(lumA - lumB), Math.abs(bgA - bgB)), 4);
      const shapeA = sa.minimapIcon && sa.minimapIcon.size >= 0 ? sa.minimapIcon.shape : null;
      const shapeB = sb.minimapIcon && sb.minimapIcon.size >= 0 ? sb.minimapIcon.shape : null;
      for (const mode of CVD_MODES) {
        const [cvdRms, cvdMax] = plateRmsDeltaE(sa, sb, mode);
        minBy[mode] = Math.min(minBy[mode], cvdRms);
        const collapse = (mode === 'deuteranopia' || mode === 'protanopia') && normRms >= 20 && cvdRms < minDe && lumDelta < 0.12;
        if (collapse) conflicts.push(`${ta} vs ${tb} collapses under ${mode} (normal dE=${normRms} -> ${cvdRms})`);
        pairs.push({
          tierA: ta, tierB: tb, deficiency: mode, normalRmsDeltaE: normRms, cvdRmsDeltaE: cvdRms,
          cvdMaxChannelDeltaE: cvdMax, luminanceDelta: lumDelta, distinctMinimapShapes: shapeA !== shapeB,
          reliesOnRedGreenHueAlone: collapse,
        });
      }
    }
  }
  pairs.sort((p, q) => p.cvdRmsDeltaE - q.cvdRmsDeltaE);
  const minD = pyRoundTo(minBy.deuteranopia, 2);
  const minP = pyRoundTo(minBy.protanopia, 2);
  const minT = pyRoundTo(minBy.tritanopia, 2);
  const shapesOk = opts.requireUniqueShapes ? duplicateShapes.length === 0 : true;
  return {
    themeId: theme.id,
    cvdSafe: minD >= minDe && minP >= minDe && !conflicts.length && shapesOk,
    minDeuteranopiaDeltaE: minD,
    minProtanopiaDeltaE: minP,
    minTritanopiaDeltaE: minT,
    distinctMinimapShapeCount: shapeOwners.size,
    duplicateMinimapShapes: duplicateShapes,
    redGreenConflicts: conflicts,
    worstPairs: pairs.slice(0, 10),
  };
}

export function computeWcagContrast(fg: Rgba, bg: Rgba): number {
  const l1 = relativeLuminance(asRgb(fg));
  const l2 = relativeLuminance(compositeOverGround(bg));
  const [bright, dark] = l1 >= l2 ? [l1, l2] : [l2, l1];
  return pyRoundTo((bright + 0.05) / (dark + 0.05), 2);
}

// colorsys.rgb_to_hls / hls_to_rgb
export function rgbToHls(r: number, g: number, b: number): [number, number, number] {
  const maxc = Math.max(r, g, b), minc = Math.min(r, g, b);
  const sumc = maxc + minc, rangec = maxc - minc;
  const l = sumc / 2;
  if (minc === maxc) return [0, l, 0];
  const s = l <= 0.5 ? rangec / sumc : rangec / (2 - maxc - minc);
  const rc = (maxc - r) / rangec, gc = (maxc - g) / rangec, bc = (maxc - b) / rangec;
  let h: number;
  if (r === maxc) h = bc - gc;
  else if (g === maxc) h = 2 + rc - bc;
  else h = 4 + gc - rc;
  return [pyMod(h / 6, 1), l, s];
}

function hlsV(m1: number, m2: number, hue: number): number {
  const h = pyMod(hue, 1);
  if (h < 1 / 6) return m1 + (m2 - m1) * h * 6;
  if (h < 0.5) return m2;
  if (h < 2 / 3) return m1 + (m2 - m1) * (2 / 3 - h) * 6;
  return m1;
}

export function hlsToRgb(h: number, l: number, s: number): [number, number, number] {
  if (s === 0) return [l, l, l];
  const m2 = l <= 0.5 ? l * (1 + s) : l + s - l * s;
  const m1 = 2 * l - m2;
  return [hlsV(m1, m2, h + 1 / 3), hlsV(m1, m2, h), hlsV(m1, m2, h - 1 / 3)];
}

/** Lighten/darken `fg` until it reaches `minRatio` against `bg` (composited over the ground). */
export function ensureWcagContrast(fg: Rgba, bg: Rgba, minRatio = 4.5): [Rgba, number] {
  const current = computeWcagContrast(fg, bg);
  if (current >= minRatio) return [fg, current];
  const lighten = relativeLuminance(compositeOverGround(bg)) < 0.28;
  const [h, l, s] = rgbToHls(fg.r / 255, fg.g / 255, fg.b / 255);
  let best = fg;
  let bestRatio = current;
  for (let step = 1; step < 45; step++) {
    const delta = step * 0.022;
    const candL = lighten ? Math.min(0.98, l + delta) : Math.max(0.03, l - delta);
    const [rf, gf, bf] = hlsToRgb(h, candL, s);
    const cand = rgba(pyRound(rf * 255), pyRound(gf * 255), pyRound(bf * 255), fg.a);
    const ratio = computeWcagContrast(cand, bg);
    if (ratio > bestRatio) { best = cand; bestRatio = ratio; }
    if (ratio >= minRatio) return [cand, ratio];
  }
  const fallback = lighten ? rgba(255, 255, 255, fg.a) : rgba(12, 12, 16, fg.a);
  const fbRatio = computeWcagContrast(fallback, bg);
  return bestRatio >= fbRatio ? [best, bestRatio] : [fallback, fbRatio];
}

export function nearestPoeColorName(c: Rgba): string {
  let bestName = 'White';
  let bestDist = 1e9;
  for (const [name, [pr, pg, pb]] of Object.entries(POE_COLOR_PALETTE)) {
    const d = (c.r - pr) ** 2 + (c.g - pg) ** 2 + (c.b - pb) ** 2;
    if (d < bestDist) { bestDist = d; bestName = name; }
  }
  return bestName;
}

function mkTier(
  tier: SemanticDropTier, fontSize: number, fg: ColorSpec, border: ColorSpec, bg: ColorSpec,
  o: { beam: readonly [string, boolean] | null; icon: readonly [number, string, string] | null; soundId: number | string | null; vol: number; minContrast: number },
): TierVisualStyle {
  const bgC = colorFrom(bg as ColorInput);
  const [adj, ratio] = ensureWcagContrast(colorFrom(fg as ColorInput), bgC, o.minContrast);
  return {
    tier,
    fontSize: Math.max(18, Math.min(45, fontSize)),
    textColor: adj,
    borderColor: colorFrom(border as ColorInput),
    backgroundColor: bgC,
    beam: o.beam ? { color: o.beam[0], temp: o.beam[1] } : null,
    minimapIcon: o.icon ? { size: o.icon[0], color: o.icon[1], shape: o.icon[2] } : null,
    builtinSoundId: o.soundId,
    soundVolume: o.vol,
    contrastRatio: ratio,
  };
}

function buildBuiltinPresets(): Record<string, VisualThemeSpec> {
  const out: Record<string, VisualThemeSpec> = {};
  for (const [id, spec] of Object.entries(THEME_PRESETS)) {
    const tiers: Record<string, TierVisualStyle> = {};
    for (const [tk, ts] of Object.entries(spec.tiers)) tiers[tk] = mkTier(ts.tier, ts.fontSize, ts.fg, ts.border, ts.bg, ts);
    out[id] = { id: spec.id, name: spec.name, description: spec.description, basePreset: null, stylePrompt: null, minContrastRatio: 4.5, tiers };
  }
  return out;
}

let builtin: Record<string, VisualThemeSpec> | undefined;

/** The eight WCAG-compiled built-in presets (do not mutate; use getVisualTheme for a copy). */
export function builtinThemePresets(): Readonly<Record<string, VisualThemeSpec>> {
  builtin ??= buildBuiltinPresets();
  return builtin;
}

export function listVisualThemes(): VisualThemeSpec[] {
  return Object.values(builtinThemePresets()).map(cloneTheme);
}

export function getVisualTheme(themeId: string): VisualThemeSpec {
  const key = themeId.trim().toLowerCase().replace(/-/g, '_');
  const t = builtinThemePresets()[key];
  if (!t) throw new Error(`Unknown visual theme '${themeId}'. Available presets: ${pySorted(Object.keys(builtinThemePresets())).join(', ')}`);
  return cloneTheme(t);
}

function aliasPattern(alias: string): RegExp {
  return new RegExp(isAscii(alias) ? `${PY_B}${escapeRe(alias)}${PY_B}` : escapeRe(alias), 'gu');
}

function extractColorsFromClause(clause: string): Rgba[] {
  const positioned: Array<[number, number, Rgba]> = [];
  const overlaps = (s: number, e: number) => positioned.some(([ps, pe]) => !(e <= ps || s >= pe));
  for (const m of clause.matchAll(new RegExp(`#[0-9a-fA-F]{6}(?:[0-9a-fA-F]{2})?${PY_B}`, 'gu'))) {
    positioned.push([m.index, m.index + m[0].length, colorFrom(m[0])]);
  }
  const lower = clause.toLowerCase();
  const names = Object.keys(NAMED_SWATCHES).sort((a, b) => b.length - a.length);
  for (const name of names) {
    for (const m of lower.matchAll(aliasPattern(name))) {
      const s = m.index, e = m.index + m[0].length;
      if (!overlaps(s, e)) positioned.push([s, e, colorFrom(NAMED_SWATCHES[name]!)]);
    }
  }
  positioned.sort((a, b) => a[0] - b[0]);
  return positioned.map(p => p[2]);
}

function enforceCvdThemeHygiene(theme: VisualThemeSpec): void {
  const used = new Set<string>();
  for (const tk of CVD_AUDIT_TIERS) {
    const st = theme.tiers[tk];
    if (!st) continue;
    if (st.beam && st.beam.color in CVD_SAFE_COLOR_REMAP) st.beam = { color: CVD_SAFE_COLOR_REMAP[st.beam.color]!, temp: st.beam.temp };
    if (st.minimapIcon && st.minimapIcon.size >= 0) {
      const safe = CVD_SAFE_COLOR_REMAP[st.minimapIcon.color] ?? st.minimapIcon.color;
      let shape = st.minimapIcon.shape;
      if (used.has(shape)) shape = VALID_SHAPES.find(c => !used.has(c)) ?? shape;
      used.add(shape);
      st.minimapIcon = { size: st.minimapIcon.size, color: safe, shape };
    }
  }
}

export type TierOverride = {
  fontSize?: number;
  textColor?: ColorInput;
  borderColor?: ColorInput;
  backgroundColor?: ColorInput;
  soundVolume?: number;
  beam?: { color: string; temp?: boolean } | null;
  minimapIcon?: { size?: number; color: string; shape: string } | null;
};

export type ComposeThemeOptions = {
  basePreset?: string | null;
  themeId?: string | null;
  primaryColor?: ColorInput | null;
  accentColor?: ColorInput | null;
  backgroundColor?: ColorInput | null;
  fontScale?: number;
  minContrast?: number;
  beamMode?: 'none' | 'all_temp' | null;
  cvdSafe?: boolean | ColorVisionDeficiency | null;
  overrides?: Record<string, TierOverride> | null;
};

const MUTED_WORDS = ['muted', 'subtle', '柔和', '淡化', '低调', '低調'];

/** Compose a WCAG-verified theme from a natural-language "look" prompt plus explicit overrides. */
export function composeTheme(stylePrompt: string | null = null, opts: ComposeThemeOptions = {}): VisualThemeSpec {
  const minContrast = opts.minContrast ?? 4.5;
  const fontScale = opts.fontScale ?? 1.0;
  const prompt = (stylePrompt ?? '').trim().toLowerCase();
  let wantsCvd = Boolean(opts.cvdSafe) || CVD_PROMPT_KEYWORDS.some(k => prompt.includes(k));

  let chosen = opts.basePreset || null;
  if (!chosen && wantsCvd) chosen = 'colorblind_safe';
  if (!chosen && prompt) {
    for (const [kws, key] of PROMPT_PRESET_KEYWORDS) {
      if (kws.some(k => prompt.includes(k))) { chosen = key; break; }
    }
  }
  chosen ||= 'forbidden_abyss';
  if (chosen === 'colorblind_safe') wantsCvd = true;
  const theme = getVisualTheme(chosen);

  if (stylePrompt) {
    const slug = prompt.replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 28);
    const letters = [...slug].filter(c => /[a-z]/.test(c)).length;
    const shown = stylePrompt.trim();
    theme.id = opts.themeId || `custom_${letters >= 3 ? slug : chosen}`;
    theme.name = L(`Custom (${[...shown].slice(0, 48).join('')})`, `自訂（${[...shown].slice(0, 48).join('')}）`);
    theme.description = L(`Agent-composed theme from '${chosen}': ${shown}`, `以「${builtinThemePresets()[chosen]!.name.zh}」為基礎的自訂主題：${shown}`);
    theme.basePreset = chosen;
    theme.stylePrompt = shown;
  } else if (opts.themeId) {
    theme.id = opts.themeId;
  }
  theme.minContrastRatio = minContrast;

  let bgOverride: Rgba | null = opts.backgroundColor != null ? colorFrom(opts.backgroundColor) : null;
  if (!bgOverride) {
    if (['pitch black', 'pure black', '纯黑', '純黑', '深黑'].some(k => prompt.includes(k))) bgOverride = rgba(6, 7, 11, 250);
    else if (['obsidian', '黑曜石', '暗黑'].some(k => prompt.includes(k))) bgOverride = rgba(14, 16, 23, 250);
  }
  if (bgOverride) {
    const noWhite = ['no white', '不要白底', '去白底', '无白底', '無白底'].some(k => prompt.includes(k));
    for (const [tk, st] of Object.entries(theme.tiers)) {
      if (tk === 's_plus' && !noWhite && opts.backgroundColor == null) continue;
      const a = Math.min(st.backgroundColor.a, bgOverride.a);
      if (wantsCvd && opts.backgroundColor == null) {
        const mix = (x: number, y: number) => pyRound(x * 0.55 + y * 0.45);
        st.backgroundColor = rgba(mix(st.backgroundColor.r, bgOverride.r), mix(st.backgroundColor.g, bgOverride.g), mix(st.backgroundColor.b, bgOverride.b), a);
      } else {
        st.backgroundColor = rgba(bgOverride.r, bgOverride.g, bgOverride.b, a);
      }
    }
  }

  let prim = opts.primaryColor != null ? colorFrom(opts.primaryColor) : null;
  let acc = opts.accentColor != null ? colorFrom(opts.accentColor) : null;

  if (prompt && (prim === null || acc === null)) {
    const globalClauses = prompt.split(/[,;，；]/).filter(clause =>
      !Object.keys(TIER_ALIASES).some(al => new RegExp(isAscii(al) ? `${PY_B}${escapeRe(al)}${PY_B}` : escapeRe(al), 'u').test(clause)));
    const sanitized = globalClauses.join(' ').replace(new RegExp(`${PY_B}red[\\s-]+green${PY_B}|红绿色盲|紅綠色盲|蓝黄色盲|藍黃色盲`, 'gu'), '');
    let swatches = extractColorsFromClause(sanitized).filter(c => c.r + c.g + c.b > 70);
    if (wantsCvd) swatches = swatches.filter(c => !['Red', 'Green'].includes(nearestPoeColorName(c)));
    if (prim === null && swatches.length >= 1) prim = swatches[0]!;
    if (acc === null && swatches.length >= 2) acc = swatches[1]!;
  }

  const tiers = theme.tiers;
  if (prim) {
    tiers.s!.textColor = prim;
    tiers.s_plus!.borderColor = prim;
    const beam = nearestPoeColorName(prim);
    tiers.s!.beam = { color: beam, temp: false };
    tiers.s!.minimapIcon = { size: 0, color: beam, shape: tiers.s!.minimapIcon?.shape ?? 'Diamond' };
  }
  if (acc) {
    tiers.a!.textColor = acc;
    tiers.a!.borderColor = acc;
    tiers.s!.borderColor = acc;
    const beam = nearestPoeColorName(acc);
    tiers.a!.beam = { color: beam, temp: false };
    tiers.a!.minimapIcon = { size: 1, color: beam, shape: tiers.a!.minimapIcon?.shape ?? 'Circle' };
  }

  if (prompt) {
    const clauseSplit = new RegExp(`[,;，；、]|(?:${PY_B}and${PY_B}(?=[^,]*${PY_B}on${PY_B}))`, 'u');
    for (const clause of prompt.split(clauseSplit)) {
      let matched: string | null = null;
      for (const [alias, canon] of Object.entries(TIER_ALIASES)) {
        if (new RegExp(isAscii(alias) ? `${PY_B}${escapeRe(alias)}${PY_B}` : escapeRe(alias), 'u').test(clause)) { matched = canon; break; }
      }
      const st = matched ? tiers[matched] : undefined;
      if (!st) continue;
      const clauseColors = extractColorsFromClause(clause).filter(c => c.r + c.g + c.b > 70);
      if (clauseColors.length) {
        let col = clauseColors[0]!;
        if (MUTED_WORDS.some(w => clause.includes(w))) {
          const [h, lv, sv] = rgbToHls(col.r / 255, col.g / 255, col.b / 255);
          const [rf, gf, bf] = hlsToRgb(h, Math.min(0.76, lv), sv * 0.55);
          col = rgba(Math.trunc(rf * 255), Math.trunc(gf * 255), Math.trunc(bf * 255), 255);
        }
        st.textColor = col;
        st.borderColor = col;
        const bName = nearestPoeColorName(col);
        if (st.beam) st.beam = { color: bName, temp: st.beam.temp };
        if (st.minimapIcon) st.minimapIcon = { size: st.minimapIcon.size, color: bName, shape: st.minimapIcon.shape };
      }
      if (['huge', 'massive', 'giant', 'max', '超大', '大字'].some(w => clause.includes(w))) {
        st.fontSize = 45;
      } else if (['small', 'tiny', 'subtle', 'compact', '小字', '低调', '低調', '淡化'].some(w => clause.includes(w))) {
        st.fontSize = Math.max(20, st.fontSize - 5);
        if (['subtle', 'muted', '低调', '低調', '淡化'].some(w => clause.includes(w))) st.beam = null;
      }
    }
    const noBeams = ['no beams', '无光柱', '無光柱', '不要光柱'].some(k => prompt.includes(k));
    if (noBeams || opts.beamMode === 'none') {
      for (const st of Object.values(tiers)) st.beam = null;
    } else if (opts.beamMode === 'all_temp') {
      for (const st of Object.values(tiers)) if (st.beam) st.beam = { color: st.beam.color, temp: true };
    }
  }

  if (Math.abs(fontScale - 1) > 1e-6) {
    for (const st of Object.values(tiers)) st.fontSize = Math.max(18, Math.min(45, Math.trunc(pyRound(st.fontSize * fontScale))));
  }

  const overrides = opts.overrides ?? {};
  for (const [tierKey, patch] of Object.entries(overrides)) {
    const norm = TIER_ALIASES[tierKey.toLowerCase()] ?? tierKey.toLowerCase();
    const st = tiers[norm];
    if (!st) continue;
    if (patch.fontSize !== undefined) st.fontSize = Math.max(18, Math.min(45, Math.trunc(patch.fontSize)));
    if (patch.textColor !== undefined) st.textColor = colorFrom(patch.textColor);
    if (patch.borderColor !== undefined) st.borderColor = colorFrom(patch.borderColor);
    if (patch.backgroundColor !== undefined) st.backgroundColor = colorFrom(patch.backgroundColor);
    if (patch.soundVolume !== undefined) st.soundVolume = Math.max(0, Math.min(300, Math.trunc(patch.soundVolume)));
    if (patch.beam !== undefined) {
      if (patch.beam === null) st.beam = null;
      else {
        if (!VALID_COLOR_SET.has(patch.beam.color)) throw new Error(`Invalid beam color '${patch.beam.color}'`);
        st.beam = { color: patch.beam.color, temp: Boolean(patch.beam.temp) };
      }
    }
    if (patch.minimapIcon !== undefined) {
      if (patch.minimapIcon === null) st.minimapIcon = null;
      else {
        const i = patch.minimapIcon;
        if (!VALID_COLOR_SET.has(i.color) || !VALID_SHAPE_SET.has(i.shape)) throw new Error(`Invalid minimap_icon spec ${JSON.stringify(i)}`);
        st.minimapIcon = { size: Math.trunc(i.size ?? 1), color: i.color, shape: i.shape };
      }
    }
  }

  // Monotonic font hierarchy S+ >= S >= A >= B >= C >= D unless a tier's font was overridden
  const overriddenFonts = new Set(Object.entries(overrides).filter(([, v]) => v && v.fontSize !== undefined)
    .map(([k]) => TIER_ALIASES[k.toLowerCase()] ?? k.toLowerCase()));
  let ceil = 45;
  for (const tk of TIER_HIERARCHY) {
    const st = tiers[tk];
    if (!st) continue;
    if (!overriddenFonts.has(tk) && st.fontSize > ceil) st.fontSize = ceil;
    ceil = st.fontSize;
  }

  if (wantsCvd) enforceCvdThemeHygiene(theme);

  for (const [tk, st] of Object.entries(tiers)) {
    const target = Math.max(minContrast, tk === 's_plus' || tk === 's' ? 6.0 : minContrast);
    const [adj, ratio] = ensureWcagContrast(st.textColor, st.backgroundColor, target);
    st.textColor = adj;
    st.contrastRatio = ratio;
  }
  return theme;
}

export type LookIntent = {
  cvdSafe: ColorVisionDeficiency | true | null;
  warmNightMode: boolean;
  soundStyle: SoundPackStyle | null;
  voiceLanguage: 'en' | 'zh';
};

/** Pull accessibility (cvd) and audio (warm night, sound style, voice language) cues out of a look prompt. */
export function parseLookIntent(look: string | null | undefined): LookIntent {
  if (!look || !look.trim()) return { cvdSafe: null, warmNightMode: false, soundStyle: null, voiceLanguage: 'en' };
  const low = look.trim().toLowerCase();
  let cvd: ColorVisionDeficiency | true | null = null;
  for (const [kws, mode] of LOOK_CVD_KEYWORDS) {
    if (kws.some(k => low.includes(k))) { cvd = mode as ColorVisionDeficiency | true; break; }
  }
  const warm = LOOK_WARM_NIGHT_KEYWORDS.some(k => low.includes(k));
  let style: SoundPackStyle | null = null;
  for (const [kws, s] of LOOK_SOUND_STYLE_KEYWORDS) {
    if (kws.some(k => low.includes(k))) { style = s as SoundPackStyle; break; }
  }
  const zh = LOOK_ZH_VOICE_KEYWORDS.some(k => low.includes(k)) || (style === 'voice_callout' && hasCjk(look));
  return { cvdSafe: cvd, warmNightMode: warm, soundStyle: style, voiceLanguage: zh ? 'zh' : 'en' };
}
