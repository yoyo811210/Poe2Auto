// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
// Public API: Waystone / Tablet / Relic / Vendor / general Stash Search regexes, Precursor Tablet
// planning & inspection, and Sekhema Relic altar packing & planning.
export type { Bilingual, ParsedClipboardItem, ParsedMod } from './common.ts';
export { parseClipboardItem, POE2_PATCH } from './common.ts';

export type { CompiledStashRegex, CompileOptions, TargetGroup } from './stash.ts';
export {
  candidateTokensForSamples,
  compileMinimalStashRegex,
  POE2_STASH_REGEX_MAX_CHARS,
  regexInner,
  renderRollEndpoints,
  sanitizeStatText,
} from './stash.ts';

export type { HazardDefinition, HazardSeverity } from './presets.ts';
export {
  DEFAULT_MAPPER_HAZARDS,
  DEFAULT_TABLET_KEYWORDS,
  KNOWN_HAZARDS,
  PRESET_LABELS,
  RELIC_REGEX_PRESETS,
  TABLET_REGEX_PRESETS,
  VENDOR_REGEX_PRESETS,
  WAYSTONE_REVIVES_BY_MOD_COUNT,
  waystoneRevivesForModCount,
} from './presets.ts';

export type {
  BuildContext,
  BuildStatTable,
  DetectedWaystoneHazard,
  DetectHazardOptions,
  GeneralStashOptions,
  JuicingOptions,
  VendorOptions,
  WaystoneItemCheckResult,
  WaystoneRegexPlan,
  WaystoneRegexPlanOptions,
  WaystoneReviveRule,
} from './waystoneRegex.ts';
export {
  buildReviveSchedule,
  buildWaystoneRegexPlan,
  compileGeneralStashRegex,
  compileSekhemaRelicRegex,
  compileTabletRollingRegex,
  compileVendorShoppingRegex,
  compileWaystoneJuicingRegex,
  detectBuildHazards,
  gteIntRegex,
  inspectWaystoneItem,
  waystoneModFamilies,
} from './waystoneRegex.ts';

export type { TabletBudget, TabletGoal, TabletToolMode, TabletVerdict } from './tabletData.ts';
export { ALL_TABLET_SLUGS, POE2_MAP_DEVICE_MAX_TABLET_SLOTS, TABLET_REGEX_PRESET_SPECS } from './tabletData.ts';
export type {
  MatchedTabletMod,
  TabletBaseRecord,
  TabletClipboardEvaluation,
  TabletInspectReport,
  TabletModOption,
  TabletPlanOptions,
  TabletPlanReport,
  TabletRegexOptions,
  TabletRegexReport,
  TabletSlotPlan,
  TabletToolOptions,
  TabletToolResult,
} from './tablet.ts';
export {
  compileTabletRegex,
  getTabletCatalog,
  inspectTablet,
  planTablets,
  probAtLeastOneInTwoDraws,
  resolveTabletGoal,
  resolveTabletSlug,
  runTabletTool,
  translateTabletKeyword,
} from './tablet.ts';

export type {
  PackRelicsOptions,
  PlacedRelic,
  PlanRelicsOptions,
  RelicAltarTotals,
  RelicBaseSummary,
  RelicCandidate,
  RelicCandidateInput,
  RelicGoal,
  RelicInspectReport,
  RelicModFamily,
  RelicModTier,
  RelicPackReport,
  RelicPlanReport,
  RelicShapeRollingOdds,
  RelicSizeClass,
  RelicStats,
  RelicToolMode,
  RelicToolOptions,
  RelicToolResult,
  UnplacedRelic,
} from './relic.ts';
export {
  ALL_RELIC_SLUGS,
  ALTAR_PRESETS,
  extractStatsFromModLines,
  getRelicCatalog,
  inspectRelic,
  listRelicBases,
  packRelics,
  parseRelicCandidates,
  planRelics,
  POE2_HONOUR_RESISTANCE_CAP,
  POE2_HONOUR_RESISTANCE_HARD_MAX,
  POE2_ZAROKH_DOUBLE_UNIQUE_QUANT_BREAKPOINT,
  RELIC_GOAL_LABELS,
  resolveAltarDimensions,
  resolveRelicGoal,
  resolveRelicSlug,
  runRelicTool,
  splitMultiItemClipboard,
} from './relic.ts';
