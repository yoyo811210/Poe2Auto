import type { UniqueIdeasReport, BuildSets, CraftPlan, GearAdvice, JewelIdeas, ItemEvaluation, ItemModPool, ItemWatchState, LevelingPlan, MapCheck, PlanFocus, SelectSetsRequest,
  AnalyzeRequest, AnalyzeResult, BossCheck, BuildDiff, TransitionReport, BuildPlan, CompareRequest, DesktopApi, UpgradeReport, UpgradesRequest, ExportPlanRequest, GuideData, GuideRequest, GuideSettings, ImportPlanRequest, IpcResult, OpenedPlan,
  PlanExport, PlanImport, SaveResult, SaveTarget, TradeLeague, TradeListing, TradeMoreRequest, TradeSearchRequest, TradeSearchResult, TradeServer, TreeRequest, TreeState,
} from '../../shared/types.ts';

import { t } from './i18n.ts';

declare global {
  interface Window {
    poe2auto?: DesktopApi;
  }
}

function desktop(): DesktopApi {
  if (!window.poe2auto) throw new Error(t('這個介面需要在 Poe2Auto 桌面程式中開啟。', 'This interface must be opened inside the Poe2Auto desktop app.'));
  return window.poe2auto;
}

function unwrap<T>(r: IpcResult<T>): T {
  if (!r.ok) throw new Error(r.error);
  return r.value;
}

export async function sampleCode(): Promise<string> {
  return unwrap(await desktop().sampleCode());
}

export async function analyze(req: AnalyzeRequest): Promise<AnalyzeResult> {
  return unwrap(await desktop().analyze(req));
}

export async function exportPlan(req: ExportPlanRequest): Promise<PlanExport> {
  return unwrap(await desktop().exportPlan(req));
}

export async function savePlan(plan: BuildPlan, target: SaveTarget, overwrite = false): Promise<SaveResult> {
  return unwrap(await desktop().savePlan(plan, target, overwrite));
}

export async function gamePlannerDir(): Promise<string | null> {
  return unwrap(await desktop().gamePlannerDir());
}

export function showInFolder(file: string): void {
  void desktop().showInFolder(file);
}

export async function importPlan(req: ImportPlanRequest): Promise<PlanImport> {
  return unwrap(await desktop().importPlan(req));
}

export async function openGuide(req: GuideRequest): Promise<void> {
  return unwrap(await desktop().openGuide(req));
}

export async function syncGuide(req: GuideRequest): Promise<void> {
  return unwrap(await desktop().syncGuide(req));
}

export async function computeGuide(req: GuideRequest): Promise<GuideData> {
  return unwrap(await desktop().computeGuide(req));
}

export async function getGuide(): Promise<GuideData | null> {
  return unwrap(await desktop().getGuide());
}

export function onGuide(cb: (data: GuideData) => void): () => void {
  return desktop().onGuide(cb);
}

export async function guideSettings(): Promise<GuideSettings> {
  return unwrap(await desktop().guideSettings());
}

export function setGuideOpacity(opacity: number): void {
  void desktop().setGuideOpacity(opacity);
}

export function closeGuide(): void {
  void desktop().closeGuide();
}

export async function openPlanFile(): Promise<OpenedPlan | null> {
  return unwrap(await desktop().openPlanFile());
}

export async function upgrades(req: UpgradesRequest): Promise<UpgradeReport> {
  return unwrap(await desktop().upgrades(req));
}

export async function uniqueIdeas(req: { code: string; slot: string; mainSkill?: number }): Promise<UniqueIdeasReport> {
  return unwrap(await desktop().uniqueIdeas(req));
}

export async function compare(req: CompareRequest): Promise<BuildDiff> {
  return unwrap(await desktop().compare(req));
}

export async function bossCheck(req: AnalyzeRequest): Promise<BossCheck> {
  return unwrap(await desktop().bossCheck(req));
}

export async function transition(req: CompareRequest): Promise<TransitionReport> {
  return unwrap(await desktop().transition(req));
}

export async function tradeLeagues(server: TradeServer): Promise<TradeLeague[]> {
  return unwrap(await desktop().tradeLeagues(server));
}

export async function tradeSearch(req: TradeSearchRequest): Promise<TradeSearchResult> {
  return unwrap(await desktop().tradeSearch(req));
}

export async function tradeMore(req: TradeMoreRequest): Promise<TradeListing[]> {
  return unwrap(await desktop().tradeMore(req));
}

export async function tradeOpen(url: string): Promise<void> {
  return unwrap(await desktop().tradeOpen(url));
}

export async function tree(req: TreeRequest): Promise<TreeState> {
  return unwrap(await desktop().tree(req));
}

// Item check, custom items, waystones, sets, levelling, gear advice.
export async function evaluateItem(req: { code: string; mainSkill?: number; text: string; slot?: string }): Promise<ItemEvaluation> {
  return unwrap(await desktop().evaluateItem(req));
}

export async function mapCheck(req: { code: string; mainSkill?: number; text: string }): Promise<MapCheck> {
  return unwrap(await desktop().mapCheck(req));
}

export async function craftPlan(req: { code: string; mainSkill?: number; slot: string }): Promise<CraftPlan> {
  return unwrap(await desktop().craftPlan(req));
}

export async function itemMods(req: { code: string; mainSkill?: number; slot: string; base?: string; ilvl?: number }): Promise<ItemModPool> {
  return unwrap(await desktop().itemMods(req));
}

export async function selectSets(req: SelectSetsRequest): Promise<{ code: string; sets: BuildSets }> {
  return unwrap(await desktop().selectSets(req));
}

export async function levelingPlan(req: { code: string; mainSkill?: number; focus?: PlanFocus }): Promise<LevelingPlan> {
  return unwrap(await desktop().levelingPlan(req));
}

export async function jewelIdeas(req: { code: string; mainSkill?: number }): Promise<JewelIdeas> {
  return unwrap(await desktop().jewelIdeas(req));
}

export async function gearAdvice(req: { code: string; mainSkill?: number }): Promise<GearAdvice> {
  return unwrap(await desktop().gearAdvice(req));
}

export async function copyBuildCode(code: string): Promise<void> {
  unwrap(await desktop().copyBuildCode(code));
}

export async function openNinjaBuilds(req: { ascendancy?: string; skill?: string }): Promise<void> {
  unwrap(await desktop().openNinjaBuilds(req));
}

export async function setItemWatch(req: { enabled: boolean; code?: string; mainSkill?: number }): Promise<ItemWatchState> {
  return unwrap(await desktop().setItemWatch(req));
}

/** A feature ported from poe2brain (see desktop/src/brain.ts for the list). */
export async function brain<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  return unwrap(await desktop().brain(fn, args)) as T;
}
