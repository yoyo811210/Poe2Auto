// Runs in the sandboxed renderer before the page: exposes a narrow API as window.poe2auto.
import { contextBridge, ipcRenderer } from 'electron';
import type {
  AnalyzeRequest, AppUpdateStatus, BuildPlan, EngineStatus, CompareRequest, DesktopApi, UpgradesRequest, ExportPlanRequest, GuideData, GuideRequest, ImportPlanRequest, ItemPopupData, LibraryProgress, SaveTarget, TradeMoreRequest, TradeSearchRequest, TradeServer, TreeRequest,
} from '../../shared/types.ts';

const api: DesktopApi = {
  analyze: (req: AnalyzeRequest) => ipcRenderer.invoke('pob:analyze', req),
  sampleCode: () => ipcRenderer.invoke('pob:sample'),
  tree: (req: TreeRequest) => ipcRenderer.invoke('pob:tree', req),
  upgrades: (req: UpgradesRequest) => ipcRenderer.invoke('pob:upgrades', req),
  compare: (req: CompareRequest) => ipcRenderer.invoke('pob:compare', req),
  transition: (req: CompareRequest) => ipcRenderer.invoke('pob:transition', req),
  bossCheck: (req: AnalyzeRequest) => ipcRenderer.invoke('pob:bossCheck', req),
  exportPlan: (req: ExportPlanRequest) => ipcRenderer.invoke('plan:export', req),
  savePlan: (plan: BuildPlan, target: SaveTarget, overwrite?: boolean) => ipcRenderer.invoke('plan:save', plan, target, overwrite),
  importPlan: (req: ImportPlanRequest) => ipcRenderer.invoke('plan:import', req),
  openPlanFile: () => ipcRenderer.invoke('plan:open'),
  tradeLeagues: (server: TradeServer) => ipcRenderer.invoke('trade:leagues', server),
  tradeSearch: (req: TradeSearchRequest) => ipcRenderer.invoke('trade:search', req),
  tradeMore: (req: TradeMoreRequest) => ipcRenderer.invoke('trade:more', req),
  tradeOpen: (url: string) => ipcRenderer.invoke('trade:open', url),
  engineStatus: () => ipcRenderer.invoke('engine:status'),
  onEngineStatus: (cb: (s: EngineStatus) => void) => {
    const listener = (_e: Electron.IpcRendererEvent, s: EngineStatus) => cb(s);
    ipcRenderer.on('engine:status', listener);
    return () => { ipcRenderer.removeListener('engine:status', listener); };
  },
  checkUpdates: () => ipcRenderer.invoke('engine:check'),
  setAutoUpdate: (auto: boolean) => ipcRenderer.invoke('engine:auto', auto),
  useBundledEngine: () => ipcRenderer.invoke('engine:bundled'),
  artMap: () => ipcRenderer.invoke('art:map'),
  zhNames: () => ipcRenderer.invoke('names:zh'),
  setLang: (value: 'zh' | 'en') => ipcRenderer.invoke('app:setLang', value),
  setConfig: (cfg: Record<string, boolean | number | string>) => ipcRenderer.invoke('app:setConfig', cfg),
  configOptions: (code: string) => ipcRenderer.invoke('pob:configOptions', code),
  supportSuggestions: (req: { code: string; group: number }) => ipcRenderer.invoke('pob:supports', req),
  uniqueIdeas: (req: { code: string; slot: string; mainSkill?: number }) => ipcRenderer.invoke('pob:uniques', req),
  pobBuilds: () => ipcRenderer.invoke('pobBuilds:list'),
  loadPobBuild: (file: string) => ipcRenderer.invoke('pobBuilds:load', file),
  addPobFolder: () => ipcRenderer.invoke('pobBuilds:addFolder'),
  removePobFolder: (folder: string) => ipcRenderer.invoke('pobBuilds:removeFolder', folder),
  openPobApp: () => ipcRenderer.invoke('pobApp:open'),
  openPoe2db: () => ipcRenderer.invoke('poe2db:open'),
  clipboardBuildCode: () => ipcRenderer.invoke('clipboard:buildCode'),
  appUpdateStatus: () => ipcRenderer.invoke('appUpdate:status'),
  appUpdateCheck: () => ipcRenderer.invoke('appUpdate:check'),
  appUpdateDownload: () => ipcRenderer.invoke('appUpdate:download'),
  appUpdateInstall: () => ipcRenderer.invoke('appUpdate:install'),
  onAppUpdate: (cb: (s: AppUpdateStatus) => void) => {
    const listener = (_e: Electron.IpcRendererEvent, s: AppUpdateStatus) => cb(s);
    ipcRenderer.on('appUpdate:status', listener);
    return () => { ipcRenderer.removeListener('appUpdate:status', listener); };
  },
  exportReport: () => ipcRenderer.invoke('app:exportReport'),
  openLogs: () => ipcRenderer.invoke('app:openLogs'),
  logError: (message: string) => ipcRenderer.send('app:logError', message),
  library: () => ipcRenderer.invoke('library:get'),
  libraryCheck: () => ipcRenderer.invoke('library:check'),
  libraryUpdate: () => ipcRenderer.invoke('library:update'),
  libraryCancel: () => ipcRenderer.invoke('library:cancel'),
  onLibraryProgress: (cb: (p: LibraryProgress) => void) => {
    const listener = (_e: Electron.IpcRendererEvent, p: LibraryProgress) => cb(p);
    ipcRenderer.on('library:progress', listener);
    return () => { ipcRenderer.removeListener('library:progress', listener); };
  },
  fetchBuildLink: (text: string) => ipcRenderer.invoke('pob:fetchLink', text),
  onPobBuildsChanged:(cb: (files: string[]) => void) => {
    const listener = (_e: Electron.IpcRendererEvent, files: string[]) => cb(files);
    ipcRenderer.on('pobBuilds:changed', listener);
    return () => { ipcRenderer.removeListener('pobBuilds:changed', listener); };
  },
  planPassives: (req: { code: string; points: number; focus: string }) => ipcRenderer.invoke('pob:planPassives', req),
  treeEdit: (req: { code: string; toggle: number[]; mainSkill?: number }) => ipcRenderer.invoke('pob:treeEdit', req),
  openGuide: (req: GuideRequest) => ipcRenderer.invoke('guide:open', req),
  syncGuide: (req: GuideRequest) => ipcRenderer.invoke('guide:sync', req),
  getGuide: () => ipcRenderer.invoke('guide:get'),
  computeGuide: (req: GuideRequest) => ipcRenderer.invoke('guide:compute', req),
  onGuide: (cb: (data: GuideData) => void) => {
    const listener = (_e: Electron.IpcRendererEvent, data: GuideData) => cb(data);
    ipcRenderer.on('guide:data', listener);
    return () => { ipcRenderer.removeListener('guide:data', listener); };
  },
  guideSettings: () => ipcRenderer.invoke('guide:settings'),
  setGuideOpacity: (opacity: number) => ipcRenderer.invoke('guide:opacity', opacity),
  closeGuide: () => ipcRenderer.invoke('guide:close'),
  gamePlannerDir: () => ipcRenderer.invoke('plan:gameDir'),
  showInFolder: (file: string) => ipcRenderer.invoke('shell:showInFolder', file),
  evaluateItem: req => ipcRenderer.invoke('item:evaluate', req),
  mapCheck: req => ipcRenderer.invoke('item:mapCheck', req),
  itemMods: req => ipcRenderer.invoke('item:mods', req),
  craftPlan: req => ipcRenderer.invoke('item:craftPlan', req),
  selectSets: req => ipcRenderer.invoke('build:selectSets', req),
  levelingPlan: req => ipcRenderer.invoke('build:leveling', req),
  gearAdvice: req => ipcRenderer.invoke('build:gearAdvice', req),
  brain: (fn: string, args?: Record<string, unknown>) => ipcRenderer.invoke('brain:call', fn, args ?? {}),
  jewelIdeas: req => ipcRenderer.invoke('build:jewelIdeas', req),
  copyBuildCode: code => ipcRenderer.invoke('clipboard:copyBuildCode', code),
  openNinjaBuilds: req => ipcRenderer.invoke('ninja:builds', req),
  setItemWatch: req => ipcRenderer.invoke('itemWatch:set', req),
  getItemPopup: () => ipcRenderer.invoke('itemPopup:get'),
  onItemPopup: (cb: (data: ItemPopupData) => void) => {
    const listener = (_e: Electron.IpcRendererEvent, data: ItemPopupData) => cb(data);
    ipcRenderer.on('itemPopup:data', listener);
    return () => { ipcRenderer.removeListener('itemPopup:data', listener); };
  },
  closeItemPopup: () => ipcRenderer.invoke('itemPopup:close'),
  appVersion: __APP_VERSION__,
};

contextBridge.exposeInMainWorld('poe2auto', api);

// Injected by scripts/build-main.mjs from package.json.
declare const __APP_VERSION__: string;
