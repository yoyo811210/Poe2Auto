// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
// Public API of the crafting module (PoE2 Patch 0.5.5 crafting odds / Bellman MDP planner / profit).
export { craftOdds, craftPlan, craftNext, craftSweetspot, craftOmens, scanCraftProfit } from './api.ts';
export type { CraftOddsInput, CraftOddsResult, CraftPlanInput, CraftPlanOutput, ScanCraftProfitInput } from './api.ts';

export { CraftingPlanner, DEFAULT_LEAGUE, ON_MISS_TEXT, percentile, sharedPoolEngine } from './planner.ts';
export type {
  CraftActionEval, CraftPlanResult, CraftPolicyStep, EvaluateStepOptions, OnMiss, PlanCraftOptions, SolveMdpOptions, StartingState,
  TradeVsCraftComparison,
} from './planner.ts';

export { CraftingMdpSolver, MdpSolution, MAX_MDP_STATES, solveSparseLinear, tarjanSccs } from './mdp.ts';
export type { MdpAction, StateTransitions } from './mdp.ts';

export { recommendCraftNext, findCraftSweetspot, sideBi } from './nextStep.ts';
export type {
  CraftNextOption, CraftNextOptions, CraftNextReport, CraftSweetspotReport, DilutionTrap, IlvlBreakpoint, StopLossVerdict, SweetspotOptions,
} from './nextStep.ts';

export { listCraftingOmens, classifyOmenReason, POE2_PATCH } from './omens.ts';
export type { CraftOmenCatalogReport, CraftOmenEntry, CraftOmensOptions } from './omens.ts';

export { deriveAutoCraftTargets, DEFAULT_SLOT_CRAFT_BASES, STAT_ALIAS_CANDIDATES, SKIP_REASON_TEXT } from './autoTarget.ts';
export type { AutoCraftOptions, AutoCraftPlanReport, AutoTargetSkipReason, DerivedCraftTarget, StatWeightEntry, WeightBasisEntry } from './autoTarget.ts';

export {
  CraftProfitScanner, buildSanitizedCraftingPrices, classifyBudgetTier, lookupCraftingInputPrice, resolveMarketQuote, scoreRecipeEvaluation,
  TIER_ORDER_CHAINS,
} from './profit.ts';
export type {
  CraftProfitEvaluation, CraftProfitScanReport, EvaluateRecipeOptions, MarketQuoteFn, MarketQuoteInput, MarketQuoteSummary, RecipeExecutionStep,
  ScanOptions,
} from './profit.ts';
export { craftRecipe, craftStage, defaultCuratedRecipes, marketQuery } from './profitSpecs.ts';
export type { BudgetTier, CraftRecipeInput, CraftRecipeSpec, CraftStageKind, CraftStageSpec, MarketQuerySpec } from './profitSpecs.ts';

export { ModPoolEngine, ActionTransitionKernel, applyFloorExemption, exactKFamilyDrawHitProb, exactThreeChoiceUnveilProb, exactTwoDrawHypergeometricProb } from './pool.ts';
export type { LegalActionSpec, OperatorKind, OperatorSpec } from './pool.ts';
export { PoolCatalog } from './catalog.ts';
export { PriceBook, buildCraftingPrices, getReferenceCraftingPrices } from './prices.ts';
export type { PriceInput } from './prices.ts';
export { Rng } from './rng.ts';
export { CraftingState, makeMod, modFromEntry, MARK_OF_ABYSS_MOD_ID } from './types.ts';
export type {
  AffixSide, BaseItemEntry, CraftingMod, LeverEntry, ModEntry, ParsedCraftItem, ParsedCraftMod, PoolEvalResult, Rarity, TargetInput, TargetQuery,
  TargetSpec,
} from './types.ts';
export { CraftError, RemovedLeverError, WEIGHTS_INFO, actionLabelBi, nameBi, zhName } from './text.ts';
export type { Bi, WeightsInfo } from './text.ts';
