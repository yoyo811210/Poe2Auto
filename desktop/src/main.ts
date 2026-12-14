// Electron main process: owns the PoB engine workers and serves the React UI.
import { app, BrowserWindow, clipboard, dialog, ipcMain, screen, shell } from 'electron';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { inflateSync } from 'node:zlib';
import { BUILD_LINK_HOSTS, PobPool, UserError, cleanBuildCode, friendlyError, parseBuildLink, planFileName, serializePlan, unsupportedBuildLink, validatePlan } from '../../core/src/index.ts';
import type {
  AnalyzeRequest, AnalyzeResult, BossCheck, BuildDiff, TransitionReport, BuildPlan, CompareRequest, UpgradeReport, UpgradesRequest, ExportPlanRequest, GuideData, GuideRequest, ImportPlanRequest, IpcResult, OpenedPlan, PlanExport,
  PlanImport, SaveResult, SaveTarget, TradeListing, TradeMoreRequest, TradeSearchRequest, TradeSearchResult, TradeServer, TreeRequest, TreeState,
} from '../../shared/types.ts';
import { runSmokeTest } from './smoke.ts';
import { handleArtScheme, registerArtScheme } from './art.ts';
import { isTradeServer, tradeLeagues, tradeStatsZh, tradeUrl } from './trade.ts';
import { COUNT_MODS, anonymousBody, apiFetch, apiSearch, normaliseListing, searchBody, zhNames } from './tradeApi.ts';
import { TRADE_HOSTS } from '../../core/src/trade.ts';
import { AppUpdater } from './updater.ts';
import { listPobBuilds, pobFolders, readPobBuild } from '../../core/src/pobBuilds.ts';
import { watchPobFolders } from './pobWatch.ts';
import { LibraryService } from './library.ts';
import { AppSelfUpdater } from './appUpdate.ts';
import { exportReport, initLog, logDir, logFromRenderer } from './log.ts';
import { registerItemIpc, type ItemsService } from './items.ts';
import { registerBrainIpc } from './brain.ts';
import { brainExtras } from './brainExtras.ts';

// dist/main.cjs lives in desktop/dist during development.
const REPO = path.resolve(__dirname, '../..');
const paths = app.isPackaged
  ? {
      engine: path.join(process.resourcesPath, 'engine'),
      web: path.join(process.resourcesPath, 'web', 'index.html'),
      sample: path.join(process.resourcesPath, 'fixtures', 'sample-build.txt'),
      icon: path.join(process.resourcesPath, 'icon.png'),
      library: path.join(process.resourcesPath, 'library', 'library.json'),
      templates: path.join(process.resourcesPath, 'library', 'archetypes.json'),
      day0: path.join(process.resourcesPath, 'library', 'day0.json'),
      brain: path.join(process.resourcesPath, 'brain'),
    }
  : {
      engine: path.join(REPO, 'engine'),
      web: path.join(REPO, 'web', 'dist', 'index.html'),
      sample: path.join(REPO, 'core', 'fixtures', 'sample-build.txt'),
      icon: path.join(REPO, 'desktop', 'build', 'icon.png'),
      library: path.join(REPO, 'shared', 'library', 'library.json'),
      templates: path.join(REPO, 'shared', 'archetypes.json'),
      day0: path.join(REPO, 'shared', 'day0', 'day0.json'),
      brain: path.join(REPO, 'data', 'brain'),
    };

const DEV_URL = process.env.POE2AUTO_DEV_URL;

// Smoke tests get a throwaway profile (localStorage, window settings, single-instance lock)
// inside their temp documents folder, so they never touch the user's data or clash with a running app.
if (process.env.POE2AUTO_SMOKE && process.env.POE2AUTO_DOCUMENTS) {
  app.setPath('userData', path.join(process.env.POE2AUTO_DOCUMENTS, 'profile'));
}
initLog();
const WORKERS = Math.max(1, Number(process.env.POB_WORKERS ?? 2));

let pool: PobPool | undefined;
let updater: AppUpdater | undefined;
let selfUpdater: AppSelfUpdater | undefined;
let items: ItemsService | undefined;

// UI language, set by the renderer; engine messages and dialogs follow it.
let lang: 'zh' | 'en' = 'zh';
const L = (zh: string, en: string) => (lang === 'en' ? en : zh);
let win: BrowserWindow | undefined;

/** A skill group number from the renderer, or undefined. */
const skillIndex = (v: unknown): number | undefined => (Number.isInteger(v) && (v as number) > 0 && (v as number) < 500 ? v as number : undefined);

async function handle<T>(fn: () => Promise<T>): Promise<IpcResult<T>> {
  try {
    return { ok: true, value: await fn() };
  } catch (err) {
    console.error(err);
    return { ok: false, error: friendlyError(err as Error, lang) };
  }
}

function registerIpc(p: PobPool): void {
  ipcMain.handle('pob:analyze', (_e, req: AnalyzeRequest) => handle(async () => {
    if (typeof req?.code !== 'string' || req.code.length < 10) throw new Error(typeof req?.code === 'string' && req.code.trim() ? 'bad json: code too short' : 'bad json: empty build code');
    return p.call<AnalyzeResult>('analyze', { code: cleanBuildCode(req.code), mainSkill: skillIndex(req.mainSkill) });
  }));
  ipcMain.handle('pob:tree', (_e, req: TreeRequest) => handle(async () => {
    if (typeof req?.code !== 'string' || req.code.length < 10) throw new Error('bad json: empty build code');
    return p.call<TreeState>('tree', { code: cleanBuildCode(req.code), layoutKey: typeof req.layoutKey === 'string' ? req.layoutKey : undefined });
  }));
  ipcMain.handle('pob:upgrades', (_e, req: UpgradesRequest) => handle(async () => {
    if (typeof req?.code !== 'string' || req.code.length < 10) throw new Error('bad json: empty build code');
    const maxDistance = Math.min(15, Math.max(1, Number(req.maxDistance) || 10));
    return p.call<UpgradeReport>('upgrades', { code: cleanBuildCode(req.code), mainSkill: skillIndex(req.mainSkill), maxDistance });
  }));
  ipcMain.handle('pob:compare', (_e, req: CompareRequest) => handle(async () => {
    if (typeof req?.code !== 'string' || typeof req?.targetCode !== 'string') throw new Error('bad json: empty build code');
    return p.call<BuildDiff>('compare', { code: cleanBuildCode(req.code), targetCode: cleanBuildCode(req.targetCode) });
  }));
  ipcMain.handle('pob:transition', (_e, req: CompareRequest) => handle(async () => {
    if (typeof req?.code !== 'string' || typeof req?.targetCode !== 'string') throw new Error('bad json: empty build code');
    return p.call<TransitionReport>('transition', { code: cleanBuildCode(req.code), targetCode: cleanBuildCode(req.targetCode) });
  }));
  ipcMain.handle('pob:bossCheck', (_e, req: AnalyzeRequest) => handle(async () => {
    if (typeof req?.code !== 'string') throw new Error('bad json: empty build code');
    return p.call<BossCheck>('boss_check', { code: cleanBuildCode(req.code), mainSkill: skillIndex(req.mainSkill) });
  }));
  ipcMain.handle('pob:sample', () => handle(async () => fs.readFileSync(paths.sample, 'utf8').trim()));

  ipcMain.handle('plan:export', (_e, req: ExportPlanRequest) => handle(async () => {
    if (typeof req?.code !== 'string' || req.code.length < 10) throw new Error('bad json: empty build code');
    const meta = {
      name: String(req.meta?.name ?? '').slice(0, 200),
      author: String(req.meta?.author ?? '').slice(0, 100),
      description: String(req.meta?.description ?? '').slice(0, 5000),
      link: String(req.meta?.link ?? '').slice(0, 500),
    };
    const res = await p.call<PlanExport>('export_plan', { code: cleanBuildCode(req.code), mainSkill: skillIndex(req.mainSkill), meta });
    const problems = validatePlan(res.plan);
    if (problems.length) throw new UserError(L('產生的檔案不符合官方格式：', 'The generated file does not match the official format: ') + problems.slice(0, 3).join('; '));
    return res;
  }));

  ipcMain.handle('plan:import', (_e, req: ImportPlanRequest) => handle(async () => {
    if (typeof req?.json !== 'string' || !req.json.trim()) throw new UserError(L('檔案是空的', 'The file is empty'));
    if (req.json.length > MAX_PLAN_BYTES) throw new UserError(L('檔案太大，不像是 .build 檔', 'File is too large to be a .build file'));
    const baseCode = typeof req.baseCode === 'string' && req.baseCode.length >= 10 ? cleanBuildCode(req.baseCode) : undefined;
    return p.call<PlanImport>('import_plan', { json: req.json, baseCode });
  }));

  ipcMain.handle('plan:open', () => handle(() => openPlanFile()));

  ipcMain.handle('trade:leagues', (_e, server: unknown) => handle(async () => {
    if (!isTradeServer(server)) throw new Error('bad server');
    return tradeLeagues(server);
  }));
  ipcMain.handle('trade:search', (_e, req: TradeSearchRequest) => handle(async () => {
    if (typeof req?.code !== 'string' || req.code.length < 10) throw new Error('bad json: empty build code');
    if (!isTradeServer(req.server)) throw new Error('bad server');
    const unique = typeof req.unique === 'string' && req.unique.trim() ? req.unique.trim().slice(0, 100) : undefined;
    const slot = typeof req.slot === 'string' ? req.slot.slice(0, 50) : undefined;
    if (!unique && !slot) throw new Error('bad json: no slot');
    const status = (['available', 'securable', 'online', 'any'] as const).find(v => v === req.status) ?? 'available';
    const leagues = await tradeLeagues(req.server);
    const league = typeof req.league === 'string' && req.league ? req.league : leagues[0].id;
    const code = cleanBuildCode(req.code);
    const r = await p.call<Omit<TradeSearchResult, 'url' | 'league'> & { query: unknown }>('trade_query', {
      code, mainSkill: skillIndex(req.mainSkill), slot, unique, status,
      focus: req.focus, levelCap: req.levelCap !== false,
    });
    const { query, ...rest } = r as typeof r & { query: any };
    if (r.kind === 'unique' && req.server === 'tw') {
      // The Taiwan site searches by Chinese names.
      const zh = zhNames(updater?.zhNames());
      const zhName = zh.uniques[String(query.name)];
      if (!zhName) {
        throw new UserError(L(`找不到「${query.name}」的中文名稱，請在市集手動搜尋。`, `No Chinese name is known for "${query.name}"; search for it manually.`));
      }
      query.name = zhName;
      if (query.type) query.type = zh.bases[String(query.type)] ?? undefined;
      rest.name = zhName;
    }
    if (lang === 'zh' && rest.mods?.length) {
      const zhStats = await tradeStatsZh();
      rest.mods = rest.mods.map(m => ({ ...m, text: zhStats.get(m.id)?.replace(/\n/g, ' / ') ?? m.text }));
    }
    const priceMax = Number(req.priceMax) > 0 ? Math.min(Number(req.priceMax), 1e6) : undefined;
    const currency = (['exalted', 'divine', 'chaos', 'exalted_divine', 'any'] as const).find(v => v === req.priceCurrency) ?? 'exalted';
    const body = searchBody(query, r.kind, priceMax, currency);
    const url = tradeUrl(req.server, league, body.query);
    const result: TradeSearchResult = { ...rest, url, league };
    if (req.previewOnly) return result;
    if (req.open) {
      // The smoke test checks the link but never opens the user's browser.
      if (!process.env.POE2AUTO_SMOKE) await shell.openExternal(url);
      return result;
    }
    if (process.env.POE2AUTO_SMOKE && !process.env.POE2AUTO_SMOKE_TRADE && !(globalThis as any).__smoke429?.()) {
      (globalThis as any).__smokeSearchCount = ((globalThis as any).__smokeSearchCount ?? 0) + 1; // smoke test counts presses; no request leaves the app
      return { ...result, total: 0, listings: [], pending: [] };
    }
    let countMin: number | undefined;
    let found;
    if (r.kind === 'weighted') {
      // Anonymous searches cannot use weights: at least 3 (then 2) of the top mods instead.
      countMin = 3;
      found = await apiSearch(req.server, league, anonymousBody(body, countMin), lang);
      if (found.total === 0) found = await apiSearch(req.server, league, anonymousBody(body, countMin = 2), lang);
    } else {
      found = await apiSearch(req.server, league, body, lang);
    }
    const evalSlot = r.kind === 'weighted' ? slot : undefined;
    const first = found.result.slice(0, 20);
    const own = ownOf(req);
    const listings = [
      ...await fetchListings(req.server, found.id, first.slice(0, 10), code, skillIndex(req.mainSkill), evalSlot, own),
      ...await fetchListings(req.server, found.id, first.slice(10, 20), code, skillIndex(req.mainSkill), evalSlot, own),
    ];
    return { ...result, total: found.total, searchId: found.id, pending: found.result.slice(20, 100), listings, countMin, countMods: r.kind === 'weighted' ? Math.min(COUNT_MODS, r.filterCount ?? COUNT_MODS) : undefined };
  }));
  ipcMain.handle('trade:more', (_e, req: TradeMoreRequest) => handle(async () => {
    if (!isTradeServer(req?.server) || typeof req.searchId !== 'string' || !Array.isArray(req.ids)) throw new Error('bad json');
    if (typeof req.code !== 'string' || req.code.length < 10) throw new Error('bad json: empty build code');
    const slot = typeof req.slot === 'string' ? req.slot.slice(0, 50) : undefined;
    return fetchListings(req.server, req.searchId, req.ids.map(String).slice(0, 10), cleanBuildCode(req.code), skillIndex(req.mainSkill), slot, ownOf(req));
  }));
  ipcMain.handle('trade:open', (_e, url: unknown) => handle(async () => {
    if (typeof url !== 'string' || !Object.values(TRADE_HOSTS).some(h => url.startsWith(h + '/trade2/'))) throw new Error('bad url');
    if (!process.env.POE2AUTO_SMOKE) await shell.openExternal(url);
  }));

  /** Fetch listings, then ask PoB what each would do to the build in that slot. */
  /** Goal searches: the user's own build, to try each listing on it too. */
  function ownOf(req: { ownCode?: unknown; ownMainSkill?: unknown }): { code: string; mainSkill?: number } | undefined {
    return typeof req.ownCode === 'string' && req.ownCode.length > 10 ? { code: cleanBuildCode(req.ownCode), mainSkill: skillIndex(req.ownMainSkill) } : undefined;
  }

  async function fetchListings(server: TradeServer, searchId: string, ids: string[], code: string, mainSkill: number | undefined, slot?: string,
    own?: { code: string; mainSkill?: number }): Promise<TradeListing[]> {
    const raw = await apiFetch(server, searchId, ids, lang);
    const norm = raw.map(x => normaliseListing(x, server, updater?.artMap(), updater?.zhNames())).filter(x => x !== undefined);
    const listings = norm.map(n => n.listing);
    if (slot && norm.length) {
      try {
        const ev = await p.call<{ results: TradeListing['eval'][] }>('trade_evaluate', {
          code, mainSkill, slot, translate: server === 'tw', items: norm.map(n => n.engineItem),
        });
        ev.results.forEach((e, i) => { if (listings[i] && e) listings[i].eval = e; });
        if (own) {
          const ev2 = await p.call<{ results: TradeListing['eval'][] }>('trade_evaluate', {
            code: own.code, mainSkill: own.mainSkill, slot, translate: server === 'tw', items: norm.map(n => n.engineItem),
          });
          ev2.results.forEach((e, i) => { if (listings[i] && e) listings[i].evalOwn = e; });
        }
      } catch (err) {
        console.warn('trade_evaluate failed:', err);
      }
    }
    return listings;
  }

  // Combat settings (enemy / your conditions): sent with every engine request.
  ipcMain.handle('app:setConfig', (_e, value: unknown) => {
    const cfg: Record<string, boolean | number | string> = {};
    if (value && typeof value === 'object') {
      for (const [k, v] of Object.entries(value as Record<string, unknown>).slice(0, 80)) {
        if (!/^[a-zA-Z]{3,40}$/.test(k)) continue;
        if (typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v)) || (typeof v === 'string' && v.length <= 20)) cfg[k] = v;
      }
    }
    p.defaults.config = cfg;
  });
  ipcMain.handle('pob:supports', (_e, req: { code?: unknown; group?: unknown }) => handle(async () => {
    if (typeof req?.code !== 'string' || req.code.length < 10) throw new Error('bad json: empty build code');
    // Minion builds still take ~20 s and the call may wait behind another one: allow 3 minutes.
    return p.call('support_suggestions', { code: cleanBuildCode(req.code), group: Number(req.group) || undefined, limit: 10 }, { timeoutMs: 180_000 });
  }));
  ipcMain.handle('pob:uniques', (_e, req: { code?: unknown; slot?: unknown; mainSkill?: unknown }) => handle(async () => {
    if (typeof req?.code !== 'string' || req.code.length < 10) throw new Error('bad json: empty build code');
    const slot = typeof req.slot === 'string' && /^[A-Za-z0-9 ]{3,20}$/.test(req.slot) ? req.slot : '';
    const mainSkill = Number.isInteger(skillIndex(req.mainSkill)) ? skillIndex(req.mainSkill) : undefined;
    return p.call('unique_ideas', { code: cleanBuildCode(req.code), slot, mainSkill, limit: 30 });
  }));
  // Path of Building (PoE2) save files on this computer (read-only).
  const pobFoldersFile = () => path.join(app.getPath('userData'), 'pob-folders.json');
  const userPobFolders = (): string[] => {
    try { const v = JSON.parse(fs.readFileSync(pobFoldersFile(), 'utf8')); return Array.isArray(v) ? v.filter((x: unknown) => typeof x === 'string') : []; } catch { return []; }
  };
  const saveUserPobFolders = (list: string[]) => fs.writeFileSync(pobFoldersFile(), JSON.stringify(list));
  const currentPobFolders = () => pobFolders(process.env.POE2AUTO_DOCUMENTS || app.getPath('documents'), userPobFolders());
  ipcMain.handle('pobBuilds:list', () => handle(async () => {
    const folders = currentPobFolders();
    return { folders, builds: listPobBuilds(folders) };
  }));
  ipcMain.handle('pobBuilds:load', (_e, file: unknown) => handle(async () => {
    if (typeof file !== 'string') throw new UserError(L('沒有指定檔案', 'No file given'));
    try { return readPobBuild(file, currentPobFolders()); } catch (err) {
      const m = (err as Error).message;
      throw new UserError(/too large/i.test(m) ? L('這個存檔太大了。', 'The build file is too large.')
        : /Not a Path of Building/i.test(m) ? L('這不是 Path of Building (PoE2) 的存檔。', 'Not a Path of Building (PoE2) build.')
          : /Not a build file/i.test(m) ? L('這個檔案不在 Path of Building 的存檔資料夾裡。', 'Not a build file in a Path of Building folder.')
            : /ENOENT/i.test(m) ? L('找不到這個存檔（可能被移動或刪除了）。', 'The build file is gone (moved or deleted).') : m);
    }
  }));
  ipcMain.handle('pobBuilds:addFolder', () => handle(async () => {
    const r = await dialog.showOpenDialog({ title: L('選擇 Path of Building 的配裝資料夾', 'Choose a Path of Building build folder'), properties: ['openDirectory'] });
    if (r.canceled || !r.filePaths[0]) return false;
    saveUserPobFolders([...new Set([...userPobFolders(), r.filePaths[0]])]);
    pobWatch.refresh();
    return true;
  }));
  ipcMain.handle('pobBuilds:removeFolder', (_e, folder: unknown) => handle(async () => {
    if (typeof folder !== 'string') return false;
    saveUserPobFolders(userPobFolders().filter(f => f !== folder));
    pobWatch.refresh();
    return true;
  }));
  // Share links PoB can import (pobb.in, Maxroll, Pastebin, Rentry): download the raw build code.
  ipcMain.handle('pob:fetchLink', (_e, text: unknown) => handle(async () => {
    if (typeof text !== 'string' || text.length > 500) throw new UserError(L('不是分享連結', 'Not a share link'));
    const other = unsupportedBuildLink(text);
    if (other) throw new UserError(L(`${other} 的這種頁面不能直接讀取：請在那個頁面按「Copy to Clipboard」／「匯出 PoB」複製分享碼，回到這裡就會自動偵測（或直接貼上）。`, `This ${other} page cannot be read directly: use "Copy to Clipboard" / "Export to PoB" there; back here the code is picked up from the clipboard (or paste it).`));
    const link = parseBuildLink(text);
    if (!link) throw new UserError(L('不支援這個網址。可用 pobb.in、Maxroll、Pastebin、Rentry 的 PoB 分享連結，或直接貼分享碼。', 'Unsupported link. Use a pobb.in, Maxroll, Pastebin or Rentry PoB link, or paste the build code.'));
    const res = await fetch(link.rawUrl, { headers: { 'User-Agent': `Poe2Auto/${app.getVersion()}` }, signal: AbortSignal.timeout(15000) });
    const host = new URL(res.url || link.rawUrl).hostname.replace(/^www\./, '');
    if (!BUILD_LINK_HOSTS.includes(host)) throw new UserError(L('連結被轉到其他網站，已停止讀取。', 'The link redirected to another site; stopped.'));
    if (!res.ok) throw new UserError(L(`連結讀不到：${link.site} 回應 ${res.status}，連結可能已失效或被刪除。請回到原頁面確認連結還開得起來，或改貼分享碼本身。`, `The link could not be read: ${link.site} answered ${res.status}; it may have expired or been deleted. Check it still opens in a browser, or paste the build code itself.`));
    const body = (await res.text()).slice(0, 4 * 1024 * 1024).trim();
    const code = cleanBuildCode(body);
    if (!/^[A-Za-z0-9+/=_-]{20,}$/.test(code)) throw new UserError(L(`連結讀不到分享碼：${link.site} 的內容不是 PoB 分享碼。請確認連結指向 PoB (PoE2) 的配裝，或改貼分享碼本身。`, `The link has no build code: ${link.site} did not return a PoB build code. Check the link points to a PoB (PoE2) build, or paste the code itself.`));
    return { code, site: link.site };
  }));
  // poe2db's account page: log in there (international or Taiwan server, poe2db's own GGG login),
  // pick a character and copy its PoB code. Opened in the user's browser; nothing is sent from here.
  ipcMain.handle('poe2db:open', () => handle(async () => { await shell.openExternal('https://poe2db.tw/tw/account'); return true; }));
  // A PoB build code on the clipboard (checked only when the window regains focus after the user
  // opened poe2db; the text never leaves this computer).
  ipcMain.handle('clipboard:buildCode', () => handle(async () => {
    const text = (await clipboard.readText()).trim();
    if (text.length < 100 || text.length > 4 * 1024 * 1024) return undefined;
    const code = cleanBuildCode(text);
    if (!/^[A-Za-z0-9+/=_-]+$/.test(code)) return undefined;
    try {
      const head = inflateSync(Buffer.from(code.replace(/-/g, '+').replace(/_/g, '/'), 'base64')).subarray(0, 4096).toString('utf8');
      return /<PathOfBuilding2\b/.test(head) ? code : undefined;
    } catch { return undefined; }
  }));
  // Start Path of Building (PoE2) from its usual install folders, or open its download page.
  ipcMain.handle('pobApp:open', () => handle(async () => {
    const roots = [process.env.APPDATA, process.env.LOCALAPPDATA, process.env.ProgramFiles, process.env['ProgramFiles(x86)']].filter((x): x is string => !!x);
    const names = ['Path of Building Community (PoE2)', 'Path of Building (PoE2)', 'Path of Building-PoE2', 'PathOfBuilding-PoE2'];
    for (const root of roots) for (const dir of names) {
      const exe = path.join(root, dir, 'Path of Building-PoE2.exe');
      if (fs.existsSync(exe)) { const err = await shell.openPath(exe); if (!err) return 'launched'; }
    }
    await shell.openExternal('https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/releases');
    return 'download';
  }));
  // Tell the windows when PoB saves a build (e.g. after importing a character with PoB's own login),
  // so the list and the build analysed from that file update without a manual refresh.
  const pobWatch = watchPobFolders(
    () => currentPobFolders().filter(f => f.exists).map(f => f.path),
    files => { for (const w of BrowserWindow.getAllWindows()) w.webContents.send('pobBuilds:changed', files); },
  );
  app.on('before-quit', () => pobWatch.close());
  const library = new LibraryService(
    {
      bundled: paths.library, templates: paths.templates, day0: paths.day0, engineDir: paths.engine,
      user: path.join(app.getPath('userData'), 'library.json'),
    },
    () => pool,
    () => updater?.activeSrc(),
    progress => { for (const w of BrowserWindow.getAllWindows()) w.webContents.send('library:progress', progress); },
  );
  ipcMain.handle('appUpdate:status', () => handle(async () => selfUpdater!.get()));
  ipcMain.handle('appUpdate:check', () => handle(() => selfUpdater!.check()));
  ipcMain.handle('appUpdate:download', () => handle(() => selfUpdater!.download()));
  ipcMain.handle('appUpdate:install', () => handle(async () => { selfUpdater!.install(() => app.quit()); return true; }));
  ipcMain.handle('library:get', () => handle(async () => library.view()));
  ipcMain.handle('library:check', () => handle(() => library.check()));
  ipcMain.handle('library:update', () => handle(() => library.update()));
  ipcMain.handle('library:cancel', () => handle(async () => library.cancel()));

  ipcMain.handle('pob:planPassives', (_e, req: { code?: unknown; points?: unknown; focus?: unknown }) => handle(async () => {
    if (typeof req?.code !== 'string' || req.code.length < 10) throw new Error('bad json: empty build code');
    const points = Math.min(40, Math.max(1, Math.round(Number(req.points) || 10)));
    const focus = req.focus === 'dps' || req.focus === 'defence' ? req.focus : 'balanced';
    return p.call('plan_passives', { code: cleanBuildCode(req.code), points, focus });
  }));
  ipcMain.handle('pob:treeEdit', (_e, req: { code?: unknown; toggle?: unknown; mainSkill?: unknown }) => handle(async () => {
    if (typeof req?.code !== 'string' || req.code.length < 10) throw new Error('bad json: empty build code');
    const toggle = Array.isArray(req.toggle) ? req.toggle.map(Number).filter(n => Number.isInteger(n) && n > 0).slice(0, 500) : [];
    const mainSkill = Number.isInteger(skillIndex(req.mainSkill)) ? skillIndex(req.mainSkill) : undefined;
    return p.call('tree_edit', { code: cleanBuildCode(req.code), toggle, mainSkill });
  }));
  ipcMain.handle('pob:configOptions', (_e, code: unknown) => handle(async () => {
    if (typeof code !== 'string' || code.length < 10) throw new Error('bad json: empty build code');
    return p.call<{ values: Record<string, boolean | number | string> }>('config_options', { code: cleanBuildCode(code), config: {} });
  }));

  ipcMain.handle('app:setLang', (_e, value: unknown) => {
    lang = value === 'en' ? 'en' : 'zh';
    p.defaults.lang = lang;
  });

  // Engine data updates (see updater.ts).
  ipcMain.handle('engine:status', () => handle(async () => updater!.get()));
  // Problem report: saved where the user chooses; they decide whether to send it to anyone.
  ipcMain.handle('app:exportReport', () => handle(async () => {
    const engine = updater?.get();
    const appUpdate = selfUpdater?.get();
    return exportReport(win, { engine, appUpdate, workers: WORKERS }, lang);
  }));
  ipcMain.handle('app:openLogs', () => handle(async () => { await shell.openPath(logDir()); }));
  ipcMain.on('app:logError', (_e, message: unknown) => logFromRenderer(message));
  ipcMain.handle('engine:check', () => handle(() => updater!.check(true)));
  ipcMain.handle('engine:auto', (_e, auto: unknown) => handle(async () => updater!.setAuto(auto !== false)));
  ipcMain.handle('engine:bundled', () => handle(() => updater!.useBundled()));
  ipcMain.handle('art:map', () => handle(async () => updater?.artMap() ?? null));
  ipcMain.handle('names:zh', () => handle(async () => updater?.zhNames() ?? null));

  ipcMain.handle('plan:gameDir', () => handle(async () => gamePlannerDir()));

  // Guide window. `open` creates/focuses it; `sync` only refreshes it if it's already open.
  ipcMain.handle('guide:open', (_e, req: GuideRequest) => handle(async () => {
    const data = await computeGuide(p, req);
    guideData = data;
    showGuideWindow();
    guideWin?.webContents.send('guide:data', data);
  }));
  ipcMain.handle('guide:sync', (_e, req: GuideRequest) => handle(async () => {
    if (!guideWin || guideWin.isDestroyed()) return;
    guideData = await computeGuide(p, req);
    guideWin.webContents.send('guide:data', guideData);
  }));
  ipcMain.handle('guide:get', () => handle(async () => guideData ?? null));
  // Guide data for any build without opening the window (library build details).
  ipcMain.handle('guide:compute', (_e, req: GuideRequest) => handle(async () => computeGuide(p, req)));
  ipcMain.handle('guide:settings', () => handle(async () => ({ opacity: guideSettings().opacity })));
  ipcMain.handle('guide:opacity', (e, value: number) => {
    const opacity = Math.min(1, Math.max(0.3, Number(value) || 1));
    BrowserWindow.fromWebContents(e.sender)?.setOpacity(opacity);
    saveGuideSettings({ opacity });
  });
  ipcMain.handle('guide:close', e => { BrowserWindow.fromWebContents(e.sender)?.close(); });

  ipcMain.handle('plan:save', (_e, plan: BuildPlan, target: SaveTarget, overwrite?: boolean) =>
    handle(() => savePlan(plan, target, overwrite === true)));

  ipcMain.handle('shell:showInFolder', (_e, file: string) => {
    // Only reveal files this app writes.
    if (typeof file === 'string' && file.toLowerCase().endsWith('.build') && fs.existsSync(file)) shell.showItemInFolder(file);
  });
}

/**
 * The folder PoE2 watches for *.build files. Uses the real Documents path (handles OneDrive
 * redirection). Returns null when PoE2's documents folder doesn't exist (game not installed / never run).
 */
function gamePlannerDir(): string | null {
  // POE2AUTO_DOCUMENTS lets the smoke test point at a temp folder instead of the real game folder.
  const docs = process.env.POE2AUTO_DOCUMENTS || app.getPath('documents');
  const poe2 = path.join(docs, 'My Games', 'Path of Exile 2');
  if (!fs.existsSync(poe2)) return null;
  return path.join(poe2, 'BuildPlanner');
}

const MAX_PLAN_BYTES = 2 * 1024 * 1024;

async function openPlanFile(): Promise<OpenedPlan | null> {
  const dir = gamePlannerDir();
  const opts: Electron.OpenDialogOptions = {
    title: L('匯入 Build Planner 檔案', 'Import Build Planner file'),
    defaultPath: dir && fs.existsSync(dir) ? dir : app.getPath('documents'),
    filters: [{ name: 'PoE2 Build Planner', extensions: ['build'] }, { name: L('所有檔案', 'All files'), extensions: ['*'] }],
    properties: ['openFile'],
  };
  const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
  const file = r.filePaths[0];
  if (r.canceled || !file) return null;
  if (fs.statSync(file).size > MAX_PLAN_BYTES) throw new UserError(L('檔案太大，不像是 .build 檔', 'File is too large to be a .build file'));
  return { path: file, json: fs.readFileSync(file, 'utf8') };
}

async function savePlan(plan: BuildPlan, target: SaveTarget, overwrite: boolean): Promise<SaveResult> {
  const problems = validatePlan(plan);
  if (problems.length) throw new UserError(L('檔案不符合官方格式：', 'The file does not match the official format: ') + problems.slice(0, 3).join('; '));
  const fileName = planFileName(plan.name);
  let file: string;
  if (target === 'game') {
    const dir = gamePlannerDir();
    if (!dir) throw new UserError(L('找不到 PoE2 的文件資料夾（文件\\My Games\\Path of Exile 2）。請先啟動過一次遊戲，或改用「另存新檔」。', 'PoE2\'s documents folder (Documents\\My Games\\Path of Exile 2) was not found. Start the game once, or use "Save as…" instead.'));
    fs.mkdirSync(dir, { recursive: true });
    file = path.join(dir, fileName);
    if (fs.existsSync(file) && !overwrite) return { saved: false, reason: 'exists', path: file };
  } else {
    const opts = {
      title: L('匯出 Build Planner 檔案', 'Export Build Planner file'),
      defaultPath: path.join(gamePlannerDir() ?? app.getPath('documents'), fileName),
      filters: [{ name: 'PoE2 Build Planner', extensions: ['build'] }],
    };
    const r = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts);
    if (r.canceled || !r.filePath) return { saved: false, reason: 'cancelled' };
    file = r.filePath.toLowerCase().endsWith('.build') ? r.filePath : `${r.filePath}.build`;
  }
  // Write to a temp file then rename, so the game's file watcher never sees a half-written file.
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, serializePlan(plan), 'utf8');
  fs.renameSync(tmp, file);
  return { saved: true, path: file };
}

// ---------------------------------------------------------------------------
// Always-on-top guide window: a read-only checklist to keep beside the game
// (game must run windowed / borderless; nothing touches the game client).
// ---------------------------------------------------------------------------
let guideWin: BrowserWindow | undefined;
let guideData: GuideData | undefined;

type StoredGuideSettings = { opacity: number; bounds?: Electron.Rectangle };
const guideSettingsFile = () => path.join(app.getPath('userData'), 'guide-window.json');

function guideSettings(): StoredGuideSettings {
  try {
    const s = JSON.parse(fs.readFileSync(guideSettingsFile(), 'utf8'));
    return { opacity: typeof s.opacity === 'number' ? s.opacity : 1, bounds: s.bounds };
  } catch {
    return { opacity: 1 };
  }
}

function saveGuideSettings(patch: Partial<StoredGuideSettings>): void {
  try {
    fs.writeFileSync(guideSettingsFile(), JSON.stringify({ ...guideSettings(), ...patch }));
  } catch (err) {
    console.warn('could not save guide settings', err);
  }
}

/** Keep the saved position only if it's still on a connected screen. */
function visibleBounds(b?: Electron.Rectangle): Electron.Rectangle | undefined {
  if (!b) return undefined;
  const onScreen = screen.getAllDisplays().some(d => {
    const a = d.workArea;
    return b.x < a.x + a.width - 40 && b.x + b.width > a.x + 40 && b.y >= a.y - 10 && b.y < a.y + a.height - 40;
  });
  return onScreen ? b : undefined;
}

async function computeGuide(p: PobPool, req: GuideRequest): Promise<GuideData> {
  if (typeof req?.code !== 'string' || req.code.length < 10) throw new Error('bad json: empty build code');
  const g = await p.call<Omit<GuideData, 'id' | 'title' | 'gearIsTarget'>>('guide', {
    code: cleanBuildCode(req.code), mainSkill: skillIndex(req.mainSkill),
  });
  const ids = g.steps.flatMap(s => [...s.path, ...(s.target ? [s.target] : [])]).map(n => n.id).sort((a, b) => a - b);
  const id = createHash('sha1').update(`${g.class}|${g.ascendancy}|${ids.join(',')}`).digest('hex').slice(0, 16);
  const targets = Array.isArray(req.targets) && req.targets.length > 0 ? req.targets : undefined;
  return {
    ...g,
    id,
    title: String(req.title || g.ascendancy || g.class || 'Build').slice(0, 200),
    gear: targets ?? g.gear,
    gearIsTarget: !!targets,
  };
}

function showGuideWindow(): void {
  if (guideWin && !guideWin.isDestroyed()) {
    if (guideWin.isMinimized()) guideWin.restore();
    guideWin.showInactive();
    return;
  }
  const settings = guideSettings();
  const bounds = visibleBounds(settings.bounds);
  const w = new BrowserWindow({
    icon: paths.icon,
    width: bounds?.width ?? 380,
    height: bounds?.height ?? 720,
    x: bounds?.x,
    y: bounds?.y,
    minWidth: 280,
    minHeight: 240,
    frame: false,
    alwaysOnTop: true,
    backgroundColor: '#0e0d0b',
    title: L('Poe2Auto 攻略', 'Poe2Auto Guide'),
    show: false,
    ...SMOKE_WINDOW,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  // 'screen-saver' keeps it above borderless-fullscreen games too.
  w.setAlwaysOnTop(true, 'screen-saver');
  w.setOpacity(settings.opacity);
  if (process.env.POE2AUTO_SMOKE) hideSmokeWindow(w);
  w.once('ready-to-show', () => w.showInactive());
  w.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  w.webContents.on('will-navigate', e => e.preventDefault());
  const remember = () => { if (!w.isDestroyed() && !w.isMinimized()) saveGuideSettings({ bounds: w.getBounds() }); };
  w.on('moved', remember);
  w.on('resized', remember);
  w.on('closed', () => { guideWin = undefined; });
  if (DEV_URL) w.loadURL(`${DEV_URL}#guide`);
  else w.loadFile(paths.web, { hash: 'guide' });
  guideWin = w;
}

/** Smoke-test windows are created off-screen and out of the taskbar, so they never appear at all. */
const SMOKE_WINDOW: Electron.BrowserWindowConstructorOptions = process.env.POE2AUTO_SMOKE
  ? { x: -32000, y: -32000, skipTaskbar: true, focusable: false }
  : {};

/** Smoke-test windows: off-screen, out of the taskbar, no focus, no real mouse / keyboard input. */
function hideSmokeWindow(w: BrowserWindow): void {
  w.setFocusable(false);
  w.setIgnoreMouseEvents(true);
  w.setSkipTaskbar(true);
  w.setPosition(-32000, -32000);
}

function createWindow(): BrowserWindow {
  const w = new BrowserWindow({
    icon: paths.icon,
    width: 1400,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    backgroundColor: '#0e0d0b',
    title: 'Poe2Auto',
    autoHideMenuBar: true,
    show: false,
    ...SMOKE_WINDOW,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      // Smoke runs while other windows cover the app: keep painting (canvas uses requestAnimationFrame).
      backgroundThrottling: !process.env.POE2AUTO_SMOKE,
    },
  });
  if (process.env.POE2AUTO_SMOKE) {
    // Smoke runs on a visible window while the user keeps working: never take focus or real
    // mouse / keyboard input (a stray click once switched pages mid-test, another reopened a dialog).
    // It is also placed far off-screen and kept out of the taskbar, so it never covers anything;
    // it is still "shown", so it keeps painting for screenshots.
    hideSmokeWindow(w);
    w.once('ready-to-show', () => w.showInactive());
  } else {
    w.once('ready-to-show', () => w.show());
  }
  // Links open in the user's browser, never inside the app.
  w.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  w.webContents.on('will-navigate', (e, url) => {
    if (DEV_URL && url.startsWith(DEV_URL)) return;
    e.preventDefault();
  });
  if (DEV_URL) w.loadURL(DEV_URL);
  else w.loadFile(paths.web);
  return w;
}

registerArtScheme();

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });

  app.whenReady().then(() => {
    handleArtScheme();
    updater = new AppUpdater({
      engineDir: paths.engine,
      bundledPob: path.join(paths.engine, 'PathOfBuilding-PoE2'),
      sampleCode: () => fs.readFileSync(paths.sample, 'utf8').trim(),
      pool: () => pool,
      broadcast: s => { for (const w of BrowserWindow.getAllWindows()) w.webContents.send('engine:status', s); },
      // Smoke tests never download anything.
      offline: !!process.env.POE2AUTO_SMOKE,
    });
    pool = new PobPool({
      engineDir: paths.engine,
      srcDir: updater.activeSrc(),
      size: WORKERS,
      onLog: line => { if (/error|traceback/i.test(line)) console.warn('[pob]', line); },
    });
    selfUpdater = new AppSelfUpdater({
      broadcast: s => { for (const w of BrowserWindow.getAllWindows()) w.webContents.send('appUpdate:status', s); },
      offline: !!process.env.POE2AUTO_SMOKE,
    });
    selfUpdater.schedule();
    updater.verifyStartup().catch(err => console.error('PoB engine failed to start:', err));
    updater.schedule();
    registerIpc(pool);
    items = registerItemIpc({
      pool: () => pool, zh: () => updater?.zhNames(), lang: () => lang, handle,
      preload: path.join(__dirname, 'preload.cjs'), web: paths.web, devUrl: DEV_URL, icon: paths.icon,
    });
    registerBrainIpc({ pool: () => pool, handle, lang: () => lang, dataDir: paths.brain, extra: brainExtras({
      lang: () => lang, engineDir: paths.engine, zh: () => updater?.zhNames(),
      // Smoke tests use their temp Documents folder and never touch the real game folder.
      filterDir: () => {
        if (process.env.POE2AUTO_SMOKE && !process.env.POE2AUTO_DOCUMENTS) return undefined;
        return path.join(process.env.POE2AUTO_DOCUMENTS || app.getPath('documents'), 'My Games', 'Path of Exile 2');
      },
      fetchText: async url => {
        const res = await fetch(url, { headers: { 'User-Agent': `Poe2Auto/${app.getVersion()}` }, signal: AbortSignal.timeout(30_000) });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return await res.text();
      },
    }) });
    win = createWindow();
    // The guide and the item popup are companions: closing the main window closes them too.
    win.on('closed', () => { if (guideWin && !guideWin.isDestroyed()) guideWin.close(); items?.close(); });

    const smokeOut = process.env.POE2AUTO_SMOKE;
    if (smokeOut) {
      runSmokeTest(win, smokeOut, paths.sample, items, async () => { await pool?.close(); }).then(code => app.exit(code));
    }
  });

  app.on('window-all-closed', () => app.quit());

  let closing = false;
  app.on('before-quit', e => {
    if (closing || !pool) return;
    closing = true;
    e.preventDefault();
    // A long calculation would hold 'quit' back: don't wait for it more than 2 s.
    const p = pool;
    Promise.race([p.close(), new Promise(r => setTimeout(r, 2000))]).finally(() => { p.kill(); app.exit(0); });
  });
}
