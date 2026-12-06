// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
// Restyle / heal NeverSink's PoE2 filter (or any base filter) while keeping its structure (poe2brain filters/neversink.py).
// The NeverSink text is fetched through an injected `fetchText(url)`; nothing here touches the network or disk.

import { collectMarketPrices, combineBuildContexts, dirWithSoundPack, assertStrictness } from './generator.ts';
import { getFilterGamedataIndex, parseFilterText, renderFilter, splitLines } from './grammar.ts';
import type { FilterGamedataIndex, ParsedFilterBlock, ParsedStatement } from './grammar.ts';
import { healParsedFilter, repairRawSyntaxLines } from './heal.ts';
import { emitOverrideBlocks } from './sections.ts';
import type { SoundPackManifest } from './soundpacks.ts';
import { builtinThemePresets, composeTheme, getVisualTheme } from './themes.ts';
import type { TierOverride } from './themes.ts';
import { DEFAULT_LEAGUE, POE2_PATCH, colorTokens, isDigits } from './types.ts';
import type { BuildFilterContext, FilterCompileResult, FilterDirView, StrictnessTier, TierVisualStyle, VisualThemeSpec } from './types.ts';
import type { MarketPrices } from './generator.ts';
import { FilterValidator } from './validator.ts';

export const NEVERSINK_RAW_BASE_URL = 'https://raw.githubusercontent.com/NeverSinkDev/NeverSink-Filter-for-PoE2/main';

export const STRICTNESS_TO_NEVERSINK_FILE: Readonly<Record<StrictnessTier, string>> = {
  soft: "NeverSink's filter 2 - 0-SOFT.filter",
  regular: "NeverSink's filter 2 - 1-REGULAR.filter",
  semi_strict: "NeverSink's filter 2 - 2-SEMI-STRICT.filter",
  strict: "NeverSink's filter 2 - 3-STRICT.filter",
  very_strict: "NeverSink's filter 2 - 4-VERY-STRICT.filter",
  uber_strict: "NeverSink's filter 2 - 5-UBER-STRICT.filter",
};

/** NeverSink's MIT licence (data/brain/filter/LICENSE.NeverSink), embedded so the module needs no disk access. */
export const NEVERSINK_LICENSE = `MIT License

Copyright (c) 2026 NeverSink

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
`;

/** Python urllib.parse.quote (safe "/"): also escapes ' ( ) ! * which encodeURIComponent keeps. */
function pyQuote(s: string): string {
  return encodeURIComponent(s).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase()).replace(/%2F/g, '/');
}

/** Raw GitHub URL of NeverSink's filter for a strictness. */
export function neverSinkUrl(strictness: StrictnessTier): string {
  return `${NEVERSINK_RAW_BASE_URL}/${pyQuote(STRICTNESS_TO_NEVERSINK_FILE[strictness])}`;
}

/** Injected fetch: GET `url` and resolve to its UTF-8 text (reject on HTTP errors). */
export type FetchText = (url: string) => Promise<string>;

export async function fetchNeverSinkText(strictness: StrictnessTier, fetchText: FetchText): Promise<string> {
  const text = await fetchText(neverSinkUrl(strictness));
  if (!(text.includes('Show') && text.length > 500)) throw new Error(`Unable to fetch NeverSink filter '${STRICTNESS_TO_NEVERSINK_FILE[strictness]}' (empty or not a filter).`);
  return text;
}

/** Map NeverSink's `$type->` / `$tier->` tags to a semantic drop tier. */
export function mapNeverSinkMetaToSemanticTier(metaType: string | null, metaTier: string | null): string {
  const mt = (metaType ?? '').toLowerCase();
  const tr = (metaTier ?? '').toLowerCase();
  if (mt.includes('gold')) return ['stack3', 'stack2', 'xl'].some(k => tr.includes(k)) ? 'gold_high' : 'gold_low';
  if (mt.includes('waystone')) return ['t16', 't15', 'corrupted8high'].some(k => tr.includes(k)) ? 'waystone_high' : 'waystone_prog';
  if (mt.includes('chancing') || tr.startsWith('chance')) return 'chancing';
  if (['s', 't1', 't1_top', 'sekhemaring', 'twicecorrupteduniques', 'superexoticbases', 'kalandrabases', 'vaultkeysrare', 'superkeys'].includes(tr)) {
    return ['s', 'sekhemaring', 'superexoticbases', 'vaultkeysrare'].includes(tr) ? 's_plus' : 's';
  }
  if (['a', 't2', 't1_other', 't2_top', 'spirit20', 'skill20', 'multispecialhigh', 'vaalmodunique', 'vaultkeys', 'trialkeysanctumtop', 'trialkeyultimatumtop'].includes(tr)) {
    return ['spirit20', 'skill20', 'multispecialhigh'].includes(tr) ? 's' : 'a';
  }
  if (['b', 't3', 'spirit19', 'skill19', 'anytimelost', 'toplevelqualityflasks', 'topqualitycharms', 't1ideallevel', 'jt1ideallevel'].includes(tr)) return 'b';
  if (['c', 't4', 'supplymagic', 'jewellers'].includes(tr)) return 'c';
  if (['d', 'e', 't5', 'supplieslow', 'supplylow', 'restex', 'any'].includes(tr)) return 'd';
  return 'c';
}

function setOrAppendAction(stmts: ParsedStatement[], line: number, keyword: string, values: string[], quotedFlags?: boolean[]): void {
  const qflags = quotedFlags ?? values.map(() => false);
  const existing = stmts.find(s => s.keyword === keyword);
  if (existing) {
    existing.values = values;
    existing.quotedFlags = qflags;
    return;
  }
  let at = stmts.findIndex(s => s.keyword === 'Continue');
  if (at < 0) at = stmts.length;
  stmts.splice(at, 0, {
    line, rawCode: `${keyword} ${values.join(' ')}`, keyword, operator: null, operatorEndCol: null, firstValueCol: null,
    values, quotedFlags: qflags, comment: null,
  });
}

const SOUND_ACTIONS = new Set(['PlayAlertSound', 'PlayAlertSoundPositional', 'CustomAlertSound', 'CustomAlertSoundOptional']);

function applyStyleToBlock(blk: ParsedFilterBlock, style: TierVisualStyle, o: { soundPack: SoundPackManifest | null; requireCustomSounds: boolean; changeVisuals: boolean; changeSounds: boolean }): void {
  if (blk.visibility !== 'Show') {
    for (const st of blk.statements) {
      if (st.keyword === 'SetFontSize' && st.values.length && isDigits(st.values[0]!)) st.values = [String(Math.max(18, Math.min(45, parseInt(st.values[0]!, 10))))];
    }
    return;
  }
  const hasContinue = blk.statements.some(s => s.keyword === 'Continue');
  const existing = new Set(blk.statements.map(s => s.keyword));
  // Preserve partial `Continue` decorator layers without clobbering background/sound
  if (hasContinue && !existing.has('SetBackgroundColor')) {
    for (const st of blk.statements) if (o.changeVisuals && st.keyword === 'SetFontSize') st.values = [String(style.fontSize)];
    return;
  }
  if (o.changeSounds) {
    blk.statements = blk.statements.filter(s => !SOUND_ACTIONS.has(s.keyword));
    const clip = o.soundPack ? o.soundPack.clips[style.tier] : undefined;
    if (style.builtinSoundId !== null && !(clip && o.requireCustomSounds)) {
      setOrAppendAction(blk.statements, blk.line, 'PlayAlertSound', [String(style.builtinSoundId), String(style.soundVolume)]);
    }
    if (clip) {
      setOrAppendAction(blk.statements, blk.line, o.requireCustomSounds ? 'CustomAlertSound' : 'CustomAlertSoundOptional',
        [clip.relativeFilterPath, String(style.soundVolume)], [true, false]);
    }
  }
  if (!o.changeVisuals) return;
  setOrAppendAction(blk.statements, blk.line, 'SetFontSize', [String(style.fontSize)]);
  setOrAppendAction(blk.statements, blk.line, 'SetTextColor', colorTokens(style.textColor).split(' '));
  setOrAppendAction(blk.statements, blk.line, 'SetBorderColor', colorTokens(style.borderColor).split(' '));
  setOrAppendAction(blk.statements, blk.line, 'SetBackgroundColor', colorTokens(style.backgroundColor).split(' '));
  blk.statements = blk.statements.filter(s => s.keyword !== 'PlayEffect' && s.keyword !== 'MinimapIcon');
  if (style.beam) setOrAppendAction(blk.statements, blk.line, 'PlayEffect', style.beam.temp ? [style.beam.color, 'Temp'] : [style.beam.color]);
  if (style.minimapIcon) {
    const i = style.minimapIcon;
    setOrAppendAction(blk.statements, blk.line, 'MinimapIcon', i.size === -1 ? ['-1'] : [String(i.size), i.color, i.shape]);
  }
}

export type RestyleOptions = {
  /** Base filter text supplied by the user. When omitted, NeverSink's filter for `strictness` is fetched. */
  sourceText?: string | null;
  /** Required when `sourceText` is omitted. */
  fetchText?: FetchText | null;
  strictness?: StrictnessTier;
  /** Preset id, composed theme, 'default' (none when baseOnly, else forbidden_abyss) or null for none. */
  theme?: VisualThemeSpec | string | null;
  stylePrompt?: string | null;
  themeOverrides?: Record<string, TierOverride> | null;
  soundPack?: SoundPackManifest | null;
  requireCustomSounds?: boolean;
  inject055Overrides?: boolean;
  /** Keep the base's priorities, colours and sounds; only restyle what was asked. Default true. */
  baseOnly?: boolean;
  league?: string;
  marketPrices?: MarketPrices | null;
  buildContext?: BuildFilterContext | null;
  buildContexts?: ReadonlyArray<BuildFilterContext> | null;
  filterName?: string;
  /** Files known to exist in the target filter folder (the sound pack's files are added automatically). */
  filterDir?: FilterDirView | null;
  /** Files next to the source filter (for validating a user's base with Imports / custom sounds). */
  sourceDir?: FilterDirView | null;
  index?: FilterGamedataIndex;
};

/** Heal, restyle and enrich a base filter (NeverSink by default) for Patch 0.5.5. */
export async function restyleFilter(opts: RestyleOptions = {}): Promise<FilterCompileResult> {
  const index = opts.index ?? getFilterGamedataIndex();
  const validator = new FilterValidator(index);
  const strictness = assertStrictness(opts.strictness ?? 'semi_strict');
  const baseOnly = opts.baseOnly ?? true;
  const supplied = opts.sourceText != null;
  let rawText: string;
  if (supplied) rawText = opts.sourceText!.replace(/^﻿/, '');
  else {
    if (!opts.fetchText) throw new Error('fetchText is required to download NeverSink\'s filter when no sourceText is given.');
    rawText = await fetchNeverSinkText(strictness, opts.fetchText);
  }

  const themeArg = opts.theme === undefined ? 'default' : opts.theme;
  let theme: VisualThemeSpec | null;
  if (themeArg !== null && typeof themeArg === 'object') theme = themeArg;
  else if (opts.stylePrompt || opts.themeOverrides) {
    const base = typeof themeArg === 'string' && themeArg in builtinThemePresets() ? themeArg : null;
    theme = composeTheme(opts.stylePrompt ?? null, { basePreset: base, overrides: opts.themeOverrides });
  } else if (themeArg === 'default') theme = baseOnly ? null : getVisualTheme('forbidden_abyss');
  else if (typeof themeArg === 'string') theme = getVisualTheme(themeArg);
  else theme = null;

  const buildCtx = combineBuildContexts(opts.buildContext, opts.buildContexts);
  const pack = opts.soundPack ?? null;
  const preserveRules = baseOnly && supplied;
  const parsed = parseFilterText(preserveRules ? rawText : repairRawSyntaxLines(rawText, []));
  if (preserveRules) {
    const rep = validator.validateParsed(parsed, { filterDir: opts.sourceDir ?? null });
    if (!rep.valid) {
      const e = rep.diagnostics.find(d => d.severity === 'error')!;
      throw new Error(`Base filter line ${e.line}: ${e.message.en}`);
    }
  }
  const healed = preserveRules ? [] : healParsedFilter(parsed, index)[1];

  if (theme || (baseOnly && pack)) {
    const styleTheme = theme ?? getVisualTheme('forbidden_abyss');
    for (const blk of parsed.blocks) {
      const sem = mapNeverSinkMetaToSemanticTier(blk.metaType, blk.metaTier);
      applyStyleToBlock(blk, styleTheme.tiers[sem] ?? styleTheme.tiers.c!, {
        soundPack: pack,
        requireCustomSounds: opts.requireCustomSounds ?? false,
        changeVisuals: theme !== null,
        changeSounds: !baseOnly || pack !== null,
      });
    }
  }

  let injected = 0;
  if ((opts.inject055Overrides ?? true) && (!baseOnly || buildCtx)) {
    const active = theme ?? getVisualTheme('forbidden_abyss');
    const prices = baseOnly ? null : collectMarketPrices(index, opts.marketPrices)[0];
    const ov = emitOverrideBlocks(index, active, {
      strictness, buildContext: buildCtx, soundPack: pack, requireCustomSounds: opts.requireCustomSounds ?? false,
      pricesEx: prices, includeEconomy: !baseOnly,
    });
    const ovParsed = parseFilterText(ov.join('\n\n'));
    injected = ovParsed.blocks.length;
    parsed.blocks = [...ovParsed.blocks, ...parsed.blocks];
    parsed.blocks.forEach((b, i) => { b.blockIndex = i; });
  }

  const attribution: string[] = [];
  const notice = `# Adapted for PoE2 Patch ${POE2_PATCH} by Poe2Auto (based on poe2brain by lifan-builds, GPL-3.0-only).`;
  if (!splitLines(rawText).includes(notice)) attribution.push(notice);
  if (!supplied) {
    attribution.push('# Base filter structure courtesy of NeverSink (https://github.com/NeverSinkDev/NeverSink-Filter-for-PoE2, MIT License).');
    for (const line of splitLines(NEVERSINK_LICENSE)) attribution.push(`# ${line}`.trimEnd());
  }
  parsed.preambleComments = [...attribution, ...parsed.preambleComments];
  let compiled = renderFilter(parsed, { preserveImportOrder: baseOnly });
  if (preserveRules && !injected && theme === null && pack === null) compiled = rawText;

  const dir = opts.filterDir || pack ? dirWithSoundPack(opts.filterDir, pack) : (opts.sourceDir ?? null);
  const report = validator.validateText(compiled, { filterDir: dir });
  if (!report.valid) {
    const e = report.diagnostics.find(d => d.severity === 'error') ?? report.diagnostics[0]!;
    throw new Error(`Restyled filter failed validation at L${e.line} (${e.code}): ${e.message.en}`);
  }
  return {
    filterName: opts.filterName ?? 'Poe2Auto_neversink_healed',
    patch: POE2_PATCH,
    league: opts.league ?? DEFAULT_LEAGUE,
    strictness,
    themeId: theme ? theme.id : supplied && baseOnly ? 'source_original' : 'neversink_original',
    soundPackId: pack ? pack.packId : null,
    filterText: compiled,
    validation: report,
    buildContext: buildCtx,
    economyTieredItems: 0,
    healedBasetypes: healed,
    injectedOverrideBlocks: injected,
  };
}
