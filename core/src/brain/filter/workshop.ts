// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
// High-level loot filter workshop entry points (poe2brain mcp/filter_tools.py), without disk/network:
// the caller supplies PoB data, prices, fetchText and does the writing via the returned files.

import { generateFilter } from './generator.ts';
import type { MarketPrices } from './generator.ts';
import { healFilterText } from './heal.ts';
import { restyleFilter } from './neversink.ts';
import type { FetchText } from './neversink.ts';
import { STRICTNESS_LABELS, STRICTNESS_POLICIES } from './sections.ts';
import { MUSICAL_KEYS, SCALE_INTERVALS, SOUND_STYLE_INFO, generateSoundPack } from './soundpacks.ts';
import type { FileToWrite, SoundPack, SynthScale, TtsFunction } from './soundpacks.ts';
import { auditThemeCvd, builtinThemePresets, composeTheme, getVisualTheme, listVisualThemes, parseLookIntent } from './themes.ts';
import type { CvdThemeAuditReport } from './themes.ts';
import { DEFAULT_LEAGUE, L, POE2_PATCH, SOUND_PACK_STYLES, STRICTNESS_TIERS, colorHex } from './types.ts';
import type {
  BuildFilterContext, ColorVisionDeficiency, FilterCompileResult, FilterDirView, FilterHealReport, Localized,
  SoundPackStyle, StrictnessTier, VisualThemeSpec,
} from './types.ts';
import { FilterValidator } from './validator.ts';
import type { FilterValidationReport } from './types.ts';

const NEVERSINK_STRICTNESS_ALIASES: Readonly<Record<string, StrictnessTier>> = {
  soft: 'soft', '0_soft': 'soft',
  regular: 'regular', '1_regular': 'regular',
  semi_strict: 'semi_strict', semistrict: 'semi_strict', '2_semi_strict': 'semi_strict', neversink: 'semi_strict',
  strict: 'strict', '3_strict': 'strict',
  very_strict: 'very_strict', verystrict: 'very_strict', '4_very_strict': 'very_strict',
  uber_strict: 'uber_strict', uberstrict: 'uber_strict', '5_uber_strict': 'uber_strict',
  uber_plus_strict: 'uber_strict', '6_uber_plus_strict': 'uber_strict',
};

/** "semi-strict", "NeverSink:3_strict", "4-VERY-STRICT"... -> StrictnessTier. */
export function resolveStrictness(raw: string): StrictnessTier {
  let cleaned = raw.trim().toLowerCase();
  if (cleaned.startsWith('neversink:')) cleaned = cleaned.split(':').slice(1).join(':').trim();
  const norm = cleaned.replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  const hit = NEVERSINK_STRICTNESS_ALIASES[norm];
  if (hit) return hit;
  throw new Error(`Unsupported strictness '${raw}' (expected one of: ${STRICTNESS_TIERS.join(', ')}).`);
}

/** Strictness guessed from a NeverSink-style file name, e.g. "NeverSink's filter 2 - 3-STRICT". */
export function strictnessFromFileName(stem: string): StrictnessTier | null {
  const norm = stem.toLowerCase().replace(/[^a-z0-9]+/g, '_');
  for (const [k, v] of Object.entries(NEVERSINK_STRICTNESS_ALIASES).sort((a, b) => b[0].length - a[0].length)) if (norm.includes(k)) return v;
  return null;
}

export type CvdFlag = ColorVisionDeficiency | true | null;

export function normalizeCvdFlag(v: string | boolean | null | undefined): CvdFlag {
  if (v == null || v === false) return null;
  if (v === true) return true;
  const s = String(v).trim().toLowerCase();
  if (['', 'false', '0', 'none', 'off'].includes(s)) return null;
  if (['true', '1', 'yes', 'on', 'cvd', 'colorblind', 'colorblind_safe'].includes(s)) return true;
  if (s === 'deuteranopia' || s === 'protanopia' || s === 'tritanopia') return s;
  throw new Error(`Unsupported cvd_safe '${v}' (expected 'deuteranopia', 'protanopia', 'tritanopia', or true).`);
}

/** Theme from preset id + free-text look + colour-blind flag (poe2brain _resolve_visual_theme). */
export function resolveVisualTheme(theme: string | null | undefined, look: string | null | undefined, cvd: CvdFlag = null, defaultPreset: string | null = 'forbidden_abyss'): VisualThemeSpec | null {
  const hasLook = Boolean(look && look.trim());
  if (hasLook || cvd !== null) {
    let base: string | null = null;
    if (theme && theme.trim() && theme.trim().toLowerCase() !== 'none') {
      const norm = theme.trim().toLowerCase().replace(/-/g, '_');
      base = norm in builtinThemePresets() ? norm : getVisualTheme(theme).id;
    }
    return composeTheme(hasLook ? look!.trim() : null, { basePreset: base, cvdSafe: cvd });
  }
  if (theme != null && theme.trim()) return theme.trim().toLowerCase() === 'none' ? null : getVisualTheme(theme);
  return defaultPreset !== null ? getVisualTheme(defaultPreset) : null;
}

export type FilterPresets = {
  patch: string;
  defaultLeague: string;
  visualThemes: Array<{ id: string; name: Localized; description: Localized; minContrastRatio: number; sPlusStyle: { fontSize: number; textHex: string; borderHex: string; backgroundHex: string; contrastRatio: number } }>;
  strictnessTiers: Array<{ id: StrictnessTier; label: Localized } & (typeof STRICTNESS_POLICIES)[StrictnessTier]>;
  soundStyles: Array<{ id: SoundPackStyle; name: Localized; description: Localized }>;
  musicalKeys: readonly string[];
  synthScales: string[];
};

/** Catalogue for the workshop UI (themes, strictness tiers, sound styles, keys, scales). */
export function filterPresets(): FilterPresets {
  return {
    patch: POE2_PATCH,
    defaultLeague: DEFAULT_LEAGUE,
    visualThemes: listVisualThemes().map(t => {
      const s = t.tiers.s_plus!;
      return {
        id: t.id, name: t.name, description: t.description, minContrastRatio: t.minContrastRatio,
        sPlusStyle: { fontSize: s.fontSize, textHex: colorHex(s.textColor), borderHex: colorHex(s.borderColor), backgroundHex: colorHex(s.backgroundColor), contrastRatio: s.contrastRatio },
      };
    }),
    strictnessTiers: STRICTNESS_TIERS.map(id => ({ id, label: STRICTNESS_LABELS[id], ...STRICTNESS_POLICIES[id] })),
    soundStyles: SOUND_PACK_STYLES.map(id => ({ id, ...SOUND_STYLE_INFO[id] })),
    musicalKeys: MUSICAL_KEYS,
    synthScales: Object.keys(SCALE_INTERVALS),
  };
}

export type SoundOptions = {
  /** Style id, 'none', or omitted (auto: voice when callouts are given, chime when warm-night/lowpass/install asked). */
  soundStyle?: string | null;
  musicalKey?: string;
  scale?: string;
  warmNightMode?: boolean;
  lowpassHz?: number | null;
  customCallouts?: Readonly<Record<string, string>> | null;
  /** Pack folder name (poe2auto_ prefix added when missing). */
  soundPackId?: string | null;
  tts?: TtsFunction | null;
  prosodicFallback?: boolean;
};

async function maybeSoundPack(o: SoundOptions, voiceLanguage: 'en' | 'zh', wantsFiles: boolean): Promise<SoundPack | null> {
  const raw = o.soundStyle;
  if (raw != null && raw.trim().toLowerCase() === 'none') return null;
  const callouts = o.customCallouts ?? {};
  let style: SoundPackStyle;
  if (raw == null || !raw.trim()) {
    if (Object.keys(callouts).length) style = 'voice_callout';
    else if (o.warmNightMode || o.lowpassHz != null || o.soundPackId || wantsFiles) style = 'celestial_chime';
    else return null;
  } else {
    const norm = raw.trim().toLowerCase().replace(/-/g, '_');
    if (!(SOUND_PACK_STYLES as readonly string[]).includes(norm)) throw new Error(`Unsupported sound_style '${raw}' (expected one of: ${[...SOUND_PACK_STYLES, 'none'].join(', ')}).`);
    style = norm as SoundPackStyle;
  }
  const scale = (o.scale ?? 'lydian').trim().toLowerCase();
  if (!(scale in SCALE_INTERVALS)) throw new Error(`Unsupported scale '${o.scale}' (expected one of: ${Object.keys(SCALE_INTERVALS).join(', ')}).`);
  return generateSoundPack({
    style,
    packId: o.soundPackId ?? null,
    params: {
      musicalKey: (o.musicalKey ?? 'D').trim().toUpperCase() || 'D',
      scale: scale as SynthScale,
      warmNightMode: Boolean(o.warmNightMode),
      lowpassHz: o.lowpassHz ?? null,
      voiceLanguage,
      customCallouts: { ...callouts },
    },
    tts: o.tts ?? null,
    prosodicFallback: o.prosodicFallback ?? false,
  });
}

export type WorkshopResult = {
  result: FilterCompileResult;
  theme: VisualThemeSpec | null;
  soundPack: SoundPack | null;
  cvdAudit: CvdThemeAuditReport | null;
  /** Everything to write into the filter folder: the .filter plus the sound folder (see planFilterInstall). */
  files: FileToWrite[];
};

export type WorkshopGenerateOptions = SoundOptions & {
  strictness?: string;
  theme?: string | null;
  look?: string | null;
  cvdSafe?: string | boolean | null;
  buildContext?: BuildFilterContext | null;
  buildContexts?: ReadonlyArray<BuildFilterContext> | null;
  filterName?: string | null;
  league?: string;
  marketPrices?: MarketPrices | null;
  /** Synthesize the default chime pack even without other sound options (poe2brain did this for install). */
  withSoundPack?: boolean;
};

function wantsAudit(cvd: CvdFlag, theme: VisualThemeSpec | null): boolean {
  return theme !== null && (cvd !== null || theme.id === 'colorblind_safe' || theme.basePreset === 'colorblind_safe');
}

function bundleFiles(name: string, text: string, pack: SoundPack | null): FileToWrite[] {
  const fname = name.endsWith('.filter') ? name : `${name}.filter`;
  return [...(pack?.files ?? []), { name: fname, contents: text }];
}

/** Native filter from scratch (poe2_filter_generate). */
export async function workshopGenerate(o: WorkshopGenerateOptions = {}): Promise<WorkshopResult> {
  const strictness = resolveStrictness(o.strictness ?? 'semi_strict');
  const intent = parseLookIntent(o.look);
  const cvd = normalizeCvdFlag(o.cvdSafe !== undefined && o.cvdSafe !== null ? o.cvdSafe : intent.cvdSafe);
  const warm = Boolean(o.warmNightMode || intent.warmNightMode);
  const soundStyle = o.soundStyle !== undefined && o.soundStyle !== null ? o.soundStyle : intent.soundStyle;
  const theme = resolveVisualTheme(o.theme, o.look, cvd) ?? getVisualTheme('forbidden_abyss');
  const pack = await maybeSoundPack({ ...o, soundStyle, warmNightMode: warm }, intent.voiceLanguage, Boolean(o.withSoundPack));
  const name = o.filterName || `Poe2Auto_${strictness}`;
  const result = generateFilter({
    filterName: name, strictness, theme, soundPack: pack?.manifest ?? null, league: o.league ?? DEFAULT_LEAGUE,
    marketPrices: o.marketPrices ?? null, buildContext: o.buildContext ?? null, buildContexts: o.buildContexts ?? null,
  });
  return {
    result, theme, soundPack: pack,
    cvdAudit: wantsAudit(cvd, theme) ? auditThemeCvd(theme) : null,
    files: bundleFiles(name, result.filterText, pack),
  };
}

export type WorkshopRestyleOptions = WorkshopGenerateOptions & {
  /** Base filter text; when omitted NeverSink's filter for `strictness` is fetched with `fetchText`. */
  sourceText?: string | null;
  /** File name of the base (used to infer NeverSink strictness from e.g. "...3-STRICT.filter"). */
  sourceName?: string | null;
  fetchText?: FetchText | null;
  baseOnly?: boolean;
  sourceDir?: FilterDirView | null;
};

/** Restyle a base filter or NeverSink's (poe2_filter_restyle); base_only keeps the base's rules by default. */
export async function workshopRestyle(o: WorkshopRestyleOptions = {}): Promise<WorkshopResult> {
  const baseOnly = o.baseOnly ?? true;
  let strictness: StrictnessTier = 'semi_strict';
  if (o.sourceText == null) strictness = resolveStrictness(o.strictness ?? 'semi_strict');
  else if (o.strictness) strictness = resolveStrictness(o.strictness);
  else if (o.sourceName) strictness = strictnessFromFileName(o.sourceName.replace(/\.filter$/i, '')) ?? 'semi_strict';

  const intent = parseLookIntent(o.look);
  const cvd = normalizeCvdFlag(o.cvdSafe !== undefined && o.cvdSafe !== null ? o.cvdSafe : intent.cvdSafe);
  const warm = Boolean(o.warmNightMode || intent.warmNightMode);
  let soundStyle = o.soundStyle !== undefined && o.soundStyle !== null ? o.soundStyle : intent.soundStyle;
  const theme = resolveVisualTheme(o.theme, o.look, cvd, baseOnly ? null : 'forbidden_abyss');
  const hasCallouts = Object.keys(o.customCallouts ?? {}).length > 0;
  if (baseOnly && !(soundStyle || hasCallouts || warm || o.lowpassHz != null)) soundStyle = 'none';
  const pack = await maybeSoundPack({ ...o, soundStyle, warmNightMode: warm }, intent.voiceLanguage, Boolean(o.withSoundPack));
  const name = o.filterName || `Poe2Auto_NeverSink_${strictness}`;
  const result = await restyleFilter({
    sourceText: o.sourceText ?? null,
    fetchText: o.fetchText ?? null,
    strictness,
    theme,
    soundPack: pack?.manifest ?? null,
    baseOnly,
    league: o.league ?? DEFAULT_LEAGUE,
    marketPrices: o.marketPrices ?? null,
    buildContext: o.buildContext ?? null,
    buildContexts: o.buildContexts ?? null,
    filterName: name,
    sourceDir: o.sourceDir ?? null,
  });
  return {
    result, theme, soundPack: pack,
    cvdAudit: wantsAudit(cvd, theme) ? auditThemeCvd(theme!) : null,
    files: bundleFiles(name, result.filterText, pack),
  };
}

/** Validate filter text (poe2_filter_validate). Pass the folder view to check Imports/custom sounds. */
export function workshopValidate(text: string, filterDir: FilterDirView | null = null): FilterValidationReport {
  if (!text.trim()) throw new Error('Filter text cannot be empty.');
  return new FilterValidator().validateText(text, { filterDir });
}

/** Auto-heal filter text (poe2_filter_heal). */
export function workshopHeal(text: string, filterDir: FilterDirView | null = null): FilterHealReport {
  if (!text.trim()) throw new Error('Filter text cannot be empty.');
  return healFilterText(text, { filterDir });
}

export const WORKSHOP_TEXT = {
  restyleHint: L('Recommended: restyle NeverSink or your own filter; base_only keeps its rules, colours and sounds.',
    '建議：以 NeverSink 或你自己的過濾器為基礎重新上色；base_only 會保留原本的規則、顏色與音效。'),
} as const;
