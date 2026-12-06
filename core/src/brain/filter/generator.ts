// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
// Native filter compiler: economy tiers + PoB build overrides + theme + sound pack (poe2brain filters/generator.py).

import { mergeBuildFilterContexts } from './coop.ts';
import { getFilterGamedataIndex } from './grammar.ts';
import type { FilterGamedataIndex } from './grammar.ts';
import {
  CHASE_UNIQUE_BASELINE_EXALTED, OFFLINE_BASELINE_EXALTED, STRICTNESS_POLICIES, bucketFungibleEconomyItems,
  emitCurrencySections, emitGemSections, emitGoldSections, emitHeaderBanner, emitJewelsAndCraftingSections,
  emitOverrideBlocks, emitSafetyAndHideSections, emitUniqueSections, emitWaystoneSections,
} from './sections.ts';
import type { SoundPackManifest } from './soundpacks.ts';
import { builtinThemePresets, composeTheme, getVisualTheme } from './themes.ts';
import type { TierOverride } from './themes.ts';
import { DEFAULT_LEAGUE, POE2_PATCH, STRICTNESS_TIERS, filterDirView } from './types.ts';
import type { BuildFilterContext, FilterCompileResult, FilterDirView, StrictnessTier, VisualThemeSpec } from './types.ts';
import { FilterValidator } from './validator.ts';

/**
 * Live market prices as plain inputs (wire to the econ module). Values are in Exalted Orbs.
 * `currency`: base type -> price; `uniqueBases`: unique base type -> prices of the uniques on it.
 */
export type MarketPrices = {
  currency?: Readonly<Record<string, number>>;
  uniqueBases?: Readonly<Record<string, readonly number[]>>;
};

export function assertStrictness(s: string): StrictnessTier {
  if (!(STRICTNESS_TIERS as readonly string[]).includes(s)) throw new Error(`Unsupported strictness '${s}' (expected one of: ${STRICTNESS_TIERS.join(', ')}).`);
  return s as StrictnessTier;
}

/** `[stackablePricesEx, uniqueBaseMinMaxEx]` from the offline baseline plus optional live/override prices. */
export function collectMarketPrices(
  index: FilterGamedataIndex, market?: MarketPrices | null, overrides?: Readonly<Record<string, number>> | null,
): [Record<string, number>, Map<string, [number, number]>] {
  const prices: Record<string, number> = { ...OFFLINE_BASELINE_EXALTED };
  const uniq = new Map<string, number[]>();
  for (const [k, v] of Object.entries(market?.currency ?? {})) if (v > 0) prices[k] = Number(v);
  for (const [bt, vals] of Object.entries(market?.uniqueBases ?? {})) {
    const good = vals.filter(v => v > 0).map(Number);
    if (good.length) uniq.set(bt, [...(uniq.get(bt) ?? []), ...good]);
  }
  for (const [k, v] of Object.entries(overrides ?? {})) prices[k] = Number(v);
  for (const [base, ex] of CHASE_UNIQUE_BASELINE_EXALTED) {
    const list = uniq.get(base) ?? [];
    list.push(ex);
    if ((index.uniquesByBasetype.get(base)?.length ?? 0) > 1) list.push(1.0);
    uniq.set(base, list);
  }
  const minMax = new Map<string, [number, number]>();
  for (const [bt, vals] of uniq) if (vals.length && index.livePoe2Basetypes.has(bt)) minMax.set(bt, [Math.min(...vals), Math.max(...vals)]);
  return [prices, minMax];
}

export type GenerateFilterOptions = {
  filterName?: string;
  strictness?: StrictnessTier;
  /** A preset id ("forbidden_abyss") or a composed theme. */
  theme?: VisualThemeSpec | string;
  stylePrompt?: string | null;
  themeOverrides?: Record<string, TierOverride> | null;
  soundPack?: SoundPackManifest | null;
  requireCustomSounds?: boolean;
  league?: string;
  /** Live prices; when omitted the offline 0.5.5 reference table is used. */
  marketPrices?: MarketPrices | null;
  priceOverridesExalted?: Readonly<Record<string, number>> | null;
  buildContext?: BuildFilterContext | null;
  buildContexts?: ReadonlyArray<BuildFilterContext> | null;
  /** Files known to exist in the target filter folder (the sound pack's files are added automatically). */
  filterDir?: FilterDirView | null;
  index?: FilterGamedataIndex;
};

export function resolveThemeArg(theme: VisualThemeSpec | string | undefined, stylePrompt?: string | null, overrides?: Record<string, TierOverride> | null): VisualThemeSpec {
  const t = theme ?? 'forbidden_abyss';
  if (typeof t !== 'string') return t;
  if (stylePrompt || overrides) return composeTheme(stylePrompt ?? null, { basePreset: t in builtinThemePresets() ? t : null, overrides });
  return getVisualTheme(t);
}

export function combineBuildContexts(one?: BuildFilterContext | null, many?: ReadonlyArray<BuildFilterContext> | null): BuildFilterContext | null {
  const all = [...(one ? [one] : []), ...(many ?? [])];
  return all.length ? mergeBuildFilterContexts(all) : null;
}

/** Folder view that also contains the sound pack's files (so its CustomAlertSound paths validate). */
export function dirWithSoundPack(dir: FilterDirView | null | undefined, pack: SoundPackManifest | null | undefined): FilterDirView | null {
  if (!pack) return dir ?? null;
  const packFiles = new Set([...Object.values(pack.clips).map(c => c.relativeFilterPath.toLowerCase()), `${pack.packId}/manifest.json`.toLowerCase()]);
  const inner = dir;
  return filterDirView(rel => packFiles.has(rel.toLowerCase()) || (inner ? inner.has(rel) : false), inner?.label ?? 'filter folder');
}

/** Compile a validated native PoE2 0.5.5 filter. Throws if the result would not load in game. */
export function generateFilter(opts: GenerateFilterOptions = {}): FilterCompileResult {
  const index = opts.index ?? getFilterGamedataIndex();
  const validator = new FilterValidator(index);
  const filterName = opts.filterName ?? 'Poe2Auto_forbidden_rites';
  const strictness = assertStrictness(opts.strictness ?? 'semi_strict');
  const policy = STRICTNESS_POLICIES[strictness];
  const league = opts.league ?? DEFAULT_LEAGUE;
  const theme = resolveThemeArg(opts.theme, opts.stylePrompt, opts.themeOverrides);
  const buildCtx = combineBuildContexts(opts.buildContext, opts.buildContexts);
  const pack = opts.soundPack ?? null;
  const snd = { soundPack: pack, requireCustomSounds: opts.requireCustomSounds ?? false };

  const [prices, uniqueMinMax] = collectMarketPrices(index, opts.marketPrices, opts.priceOverridesExalted);
  const [buckets, economyCount] = bucketFungibleEconomyItems(index, prices, policy, league);
  const overrides = emitOverrideBlocks(index, theme, { ...snd, strictness, buildContext: buildCtx, pricesEx: prices });

  const sections = [
    emitHeaderBanner({ filterName, strictness, theme, soundPack: pack, league, liveEconomy: Boolean(opts.marketPrices) }),
    ...overrides,
    ...emitCurrencySections(buckets, theme, snd),
    ...emitUniqueSections(uniqueMinMax, policy, theme, snd),
    ...emitWaystoneSections(policy, theme, snd),
    ...emitGemSections(strictness, policy, theme, snd),
    ...emitJewelsAndCraftingSections(index, strictness, policy, theme, snd),
    ...emitGoldSections(policy, theme, snd),
    ...emitSafetyAndHideSections(policy, theme),
  ];
  const filterText = sections.join('\n\n') + '\n';

  const dir = opts.filterDir || pack ? dirWithSoundPack(opts.filterDir, pack) : null;
  const report = validator.validateText(filterText, { filterDir: dir });
  if (!report.valid) {
    const e = report.diagnostics[0]!;
    throw new Error(`Compiler invariant violated at L${e.line} (${e.code}): ${e.message.en}`);
  }
  return {
    filterName,
    patch: POE2_PATCH,
    league,
    strictness,
    themeId: theme.id,
    soundPackId: pack ? pack.packId : null,
    filterText,
    validation: report,
    buildContext: buildCtx,
    economyTieredItems: economyCount,
    healedBasetypes: [],
    injectedOverrideBlocks: overrides.length,
  };
}
