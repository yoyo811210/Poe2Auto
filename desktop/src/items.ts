// Item check (items copied in game), waystone check, mod pools, build sets, levelling plan,
// gear advice, and the item watch: while it is on, an item the user copies in game (Ctrl+C,
// the game's own feature) is checked against the current build and shown in a small
// always-on-top popup. Nothing is sent to the game and no keys are pressed for the user; the
// clipboard text never leaves this computer.
import { BrowserWindow, clipboard, ipcMain, screen, shell } from 'electron';
import type { PobPool } from '../../core/src/index.ts';
import { UserError, cleanBuildCode } from '../../core/src/index.ts';
import { looksLikeItemText, toEnglishItemText } from '../../core/src/itemText.ts';
import type { ZhNames } from '../../core/src/zhNames.ts';
import type {
  BuildSets, CraftPlan, GearAdvice, IpcResult, JewelIdeas, ItemEvaluation, ItemModPool, ItemPopupData, ItemWatchState, LevelingPlan, MapCheck, SelectSetsRequest,
} from '../../shared/types.ts';
import bundledZh from '../../shared/zh-names.json';
import { tradeLeagues } from './trade.ts';

export interface ItemsService {
  smokePopup(text: string, code: string): Promise<BrowserWindow | undefined>;
  close(): void;
}

export interface ItemsContext {
  pool: () => PobPool | undefined;
  zh: () => unknown;
  lang: () => 'zh' | 'en';
  handle: <T>(fn: () => Promise<T>) => Promise<IpcResult<T>>;
  preload: string;
  web: string;
  devUrl?: string;
  icon: string;
}

const skillIndex = (v: unknown): number | undefined => (Number.isInteger(v) && (v as number) > 0 && (v as number) < 500 ? v as number : undefined);

function needCode(code: unknown): string {
  if (typeof code !== 'string' || code.length < 10) throw new Error('bad json: empty build code');
  return cleanBuildCode(code);
}

/** The Chinese tables with mod patterns (the refreshed copy, or the bundled one). */
export function zhTables(current: unknown): ZhNames {
  const z = current as ZhNames | null;
  return z && z.bases && z.uniques && Array.isArray(z.stats) && z.stats.length > 100 ? z : bundledZh as unknown as ZhNames;
}

const MAX_ITEM_TEXT = 20000;

/** Registers the IPC handlers; the returned close() stops the watch and closes the popup. */
export function registerItemIpc(ctx: ItemsContext): ItemsService {
  const L = (zh: string, en: string) => (ctx.lang() === 'en' ? en : zh);
  const pool = () => {
    const p = ctx.pool();
    if (!p) throw new Error('engine not ready');
    return p;
  };

  function translate(text: unknown) {
    if (typeof text !== 'string' || !text.trim()) throw new UserError(L('沒有物品文字。在遊戲裡指著物品按 Ctrl+C，再貼到這裡。', 'No item text. Hover an item in game, press Ctrl+C and paste it here.'));
    if (text.length > MAX_ITEM_TEXT) throw new UserError(L('文字太長，不像是一件物品。', 'Too long to be an item.'));
    const t = text.replace(/\r/g, '');
    // Text that is not from the game (e.g. PoB's own item text) goes to PoB as-is.
    if (!looksLikeItemText(t)) return { text: t, lang: 'en' as const, isWaystone: /Waystone Tier:/.test(t), dropped: [] as string[] };
    return toEnglishItemText(t, zhTables(ctx.zh()));
  }

  async function evaluate(code: string, mainSkill: number | undefined, text: unknown, slot?: string): Promise<ItemEvaluation> {
    const tr = translate(text);
    const res = await pool().call<ItemEvaluation>('item_evaluate', { code, mainSkill, text: tr.text, slot });
    return { ...res, lang: tr.lang, dropped: tr.dropped };
  }

  async function mapCheck(code: string, mainSkill: number | undefined, text: unknown): Promise<MapCheck> {
    const tr = translate(text);
    const res = await pool().call<MapCheck>('map_check', { code, mainSkill, text: tr.text });
    return { ...res, lang: tr.lang, dropped: tr.dropped };
  }

  ipcMain.handle('item:evaluate', (_e, req: { code?: unknown; mainSkill?: unknown; text?: unknown; slot?: unknown }) => ctx.handle(async () => {
    const slot = typeof req?.slot === 'string' && /^[A-Za-z0-9 ]{3,30}$/.test(req.slot) ? req.slot : undefined;
    return evaluate(needCode(req?.code), skillIndex(req?.mainSkill), req?.text, slot);
  }));
  ipcMain.handle('item:mapCheck', (_e, req: { code?: unknown; mainSkill?: unknown; text?: unknown }) => ctx.handle(async () =>
    mapCheck(needCode(req?.code), skillIndex(req?.mainSkill), req?.text)));
  ipcMain.handle('item:mods', (_e, req: { code?: unknown; mainSkill?: unknown; slot?: unknown; base?: unknown; ilvl?: unknown }) => ctx.handle(async () => {
    const slot = typeof req?.slot === 'string' && /^[A-Za-z0-9 ]{3,30}$/.test(req.slot) ? req.slot : '';
    const base = typeof req?.base === 'string' && req.base.length < 80 ? req.base : undefined;
    const ilvl = Math.min(100, Math.max(1, Math.round(Number(req?.ilvl) || 82)));
    return pool().call<ItemModPool>('item_mods', { code: needCode(req?.code), mainSkill: skillIndex(req?.mainSkill), slot, base, ilvl });
  }));
  ipcMain.handle('item:craftPlan', (_e, req: { code?: unknown; mainSkill?: unknown; slot?: unknown }) => ctx.handle(async () => {
    const slot = typeof req?.slot === 'string' && /^[A-Za-z0-9 ]{3,30}$/.test(req.slot) ? req.slot : '';
    return pool().call<CraftPlan>('craft_plan', { code: needCode(req?.code), mainSkill: skillIndex(req?.mainSkill), slot });
  }));
  ipcMain.handle('build:selectSets', (_e, req: SelectSetsRequest) => ctx.handle(async () => {
    const int = (v: unknown) => (Number.isInteger(v) && (v as number) > 0 && (v as number) < 100 ? v as number : undefined);
    return pool().call<{ code: string; sets: BuildSets }>('select_sets', {
      code: needCode(req?.code), mainSkill: skillIndex(req?.mainSkill),
      tree: int(req?.tree), itemSet: int(req?.itemSet), skillSet: int(req?.skillSet),
      weaponSet2: typeof req?.weaponSet2 === 'boolean' ? req.weaponSet2 : undefined,
    });
  }));
  ipcMain.handle('build:leveling', (_e, req: { code?: unknown; mainSkill?: unknown; focus?: unknown }) => ctx.handle(async () => {
    const focus = req?.focus === 'dps' || req?.focus === 'defence' ? req.focus : 'balanced';
    return pool().call<LevelingPlan>('leveling_plan', { code: needCode(req?.code), mainSkill: skillIndex(req?.mainSkill), focus });
  }));
  ipcMain.handle('build:gearAdvice', (_e, req: { code?: unknown; mainSkill?: unknown }) => ctx.handle(async () =>
    pool().call<GearAdvice>('gear_advice', { code: needCode(req?.code), mainSkill: skillIndex(req?.mainSkill) })));
  // Slow: every special jewel re-plans part of the tree (minutes, not seconds). The work is split in
  // two halves of about equal cost, run at the same time on different workers, and merged.
  ipcMain.handle('build:jewelIdeas', (_e, req: { code?: unknown; mainSkill?: unknown }) => ctx.handle(async () => {
    const args = { code: needCode(req?.code), mainSkill: skillIndex(req?.mainSkill) };
    const [a, b] = await Promise.all([
      pool().call<JewelIdeas>('jewel_ideas', { ...args, jewels: ['Split Personality', 'Megalomaniac', 'Prism of Belief'], extras: false }, { timeoutMs: 900_000 }),
      pool().call<JewelIdeas>('jewel_ideas', { ...args, jewels: ['From Nothing', 'Controlled Metamorphosis'] }, { timeoutMs: 900_000 }),
    ]);
    return { ...b, ideas: [...a.ideas, ...b.ideas].sort((x, y) => y.gain - x.gain) };
  }));
  ipcMain.handle('clipboard:copyBuildCode', (_e, code: unknown) => ctx.handle(async () => {
    const c = needCode(code);
    if (!/^[A-Za-z0-9+/=_-]+$/.test(c)) throw new UserError(L('不是 PoB 分享碼。', 'Not a PoB build code.'));
    // Smoke tests never touch the real clipboard.
    if (!process.env.POE2AUTO_SMOKE) clipboard.writeText(c);
    lastClipboard = c;
    return true;
  }));
  // poe.ninja's own build list (opened in the browser; nothing is fetched from here).
  ipcMain.handle('ninja:builds', (_e, req: { ascendancy?: unknown; skill?: unknown }) => ctx.handle(async () => {
    const q = new URLSearchParams();
    if (typeof req?.ascendancy === 'string' && /^[A-Za-z' -]{2,40}$/.test(req.ascendancy)) q.set('class', req.ascendancy);
    if (typeof req?.skill === 'string' && /^[A-Za-z' :-]{2,60}$/.test(req.skill)) q.set('skills', req.skill);
    // The newest challenge league (its trade id, e.g. "Forbidden Rites" -> "forbiddenrites"); the Chinese UI opens the zh-tw pages.
    let league = '';
    try { league = (await tradeLeagues('intl'))[0]?.id.toLowerCase().replace(/[^a-z0-9]/g, '') ?? ''; } catch { /* offline: league picker */ }
    const url = `https://poe.ninja/${ctx.lang() === 'zh' ? 'zh-tw/' : ''}poe2/builds${league ? `/${league}` : ''}${q.size ? `?${q}` : ''}`;
    if (!process.env.POE2AUTO_SMOKE) await shell.openExternal(url);
  }));

  // ---------------------------------------------------------------------------
  // Item watch + popup.
  // ---------------------------------------------------------------------------
  let watch: { code?: string; mainSkill?: number } | undefined;
  let timer: NodeJS.Timeout | undefined;
  let lastClipboard = '';
  let popup: BrowserWindow | undefined;
  let popupData: ItemPopupData | null = null;
  let hideTimer: NodeJS.Timeout | undefined;
  let busy = false;

  const state = (): ItemWatchState => ({ enabled: !!watch, hasBuild: !!watch?.code });

  async function onClipboard(text: string, build = watch) {
    if (!build?.code || busy) return;
    busy = true;
    try {
      const tr = translate(text);
      const data: ItemPopupData = tr.isWaystone
        ? { kind: 'map', result: await mapCheck(build.code, build.mainSkill, text), at: Date.now() }
        : { kind: 'item', result: await evaluate(build.code, build.mainSkill, text), at: Date.now() };
      showPopup(data);
    } catch (err) {
      showPopup({ kind: 'error', error: err instanceof UserError ? err.message : String((err as Error).message ?? err).replace(/^[^\n]*?\.lua:\d+: /, '').replace(/^!/, ''), at: Date.now() });
    } finally {
      busy = false;
    }
  }

  async function poll() {
    let text = '';
    try { text = await clipboard.readText(); } catch { return; }
    if (text === lastClipboard) return;
    lastClipboard = text;
    if (looksLikeItemText(text)) void onClipboard(text);
  }

  ipcMain.handle('itemWatch:set', (_e, req: { enabled?: unknown; code?: unknown; mainSkill?: unknown }) => ctx.handle(async () => {
    // Smoke tests never read the real clipboard.
    if (req?.enabled === true && !process.env.POE2AUTO_SMOKE) {
      const code = typeof req.code === 'string' && req.code.length >= 10 ? cleanBuildCode(req.code) : undefined;
      if (!watch) {
        // Don't pop up for whatever was already on the clipboard.
        try { lastClipboard = await clipboard.readText(); } catch { lastClipboard = ''; }
        timer = setInterval(() => { void poll(); }, 600);
      }
      watch = { code, mainSkill: skillIndex(req.mainSkill) };
    } else {
      watch = undefined;
      if (timer) clearInterval(timer);
      timer = undefined;
    }
    return state();
  }));
  ipcMain.handle('itemPopup:get', () => ctx.handle(async () => popupData));
  ipcMain.handle('itemPopup:close', () => { popup?.hide(); });

  function showPopup(data: ItemPopupData) {
    popupData = data;
    const w = popupWindow();
    // Next to the mouse (where the item was), kept on that screen.
    const cursor = screen.getCursorScreenPoint();
    const area = screen.getDisplayNearestPoint(cursor).workArea;
    const [width, height] = w.getSize();
    const x = Math.min(Math.max(area.x, cursor.x + 24), area.x + area.width - width);
    const y = Math.min(Math.max(area.y, cursor.y - 40), area.y + area.height - height);
    // Smoke runs keep every window off-screen.
    if (process.env.POE2AUTO_SMOKE) w.setPosition(-32000, -32000);
    else w.setPosition(Math.round(x), Math.round(y));
    if (!w.webContents.isLoading()) w.webContents.send('itemPopup:data', data);
    w.showInactive();
    if (hideTimer) clearTimeout(hideTimer);
    hideTimer = setTimeout(() => { if (popup && !popup.isDestroyed() && !popup.isFocused()) popup.hide(); }, 20000);
  }

  function popupWindow(): BrowserWindow {
    if (popup && !popup.isDestroyed()) return popup;
    const w = new BrowserWindow({
      icon: ctx.icon,
      width: 400,
      height: 460,
      frame: false,
      resizable: true,
      alwaysOnTop: true,
      skipTaskbar: true,
      show: false,
      ...(process.env.POE2AUTO_SMOKE ? { x: -32000, y: -32000, focusable: false } : {}),
      backgroundColor: '#0e0d0b',
      title: L('Poe2Auto 物品檢查', 'Poe2Auto item check'),
      webPreferences: { preload: ctx.preload, contextIsolation: true, sandbox: true, nodeIntegration: false },
    });
    w.setAlwaysOnTop(true, 'screen-saver');
    w.webContents.setWindowOpenHandler(({ url }) => {
      if (/^https?:\/\//.test(url)) shell.openExternal(url);
      return { action: 'deny' };
    });
    w.webContents.on('will-navigate', e => e.preventDefault());
    w.webContents.on('did-finish-load', () => { if (popupData) w.webContents.send('itemPopup:data', popupData); });
    w.on('closed', () => { popup = undefined; });
    if (ctx.devUrl) w.loadURL(`${ctx.devUrl}#itempopup`);
    else w.loadFile(ctx.web, { hash: 'itempopup' });
    popup = w;
    return w;
  }

  return {
    /** Smoke test: show the popup for this text without the clipboard; resolves with the window once it has drawn. */
    async smokePopup(text: string, code: string) {
      await onClipboard(text, { code: cleanBuildCode(code) });
      const w = popup;
      if (!w) return undefined;
      if (w.webContents.isLoading()) await new Promise<void>(r => w.webContents.once('did-finish-load', () => r()));
      await new Promise(r => setTimeout(r, 800));
      return w;
    },
    close() {
      if (timer) clearInterval(timer);
      timer = undefined;
      watch = undefined;
      if (popup && !popup.isDestroyed()) popup.destroy();
    },
  };
}

