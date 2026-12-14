import { buildWarning, isWarningInfo } from './statLabels.ts';
import { Icon, type IconName } from './components/Icons.tsx';
import { useEffect, useRef, useState } from 'react';
import type { AnalyzeResult, GuideRequest, ItemInfo } from '../../shared/types.ts';
import { analyze, importPlan, openGuide, openPlanFile, sampleCode, syncGuide } from './api.ts';
import { Overview } from './components/Overview.tsx';
import { StatList } from './components/StatList.tsx';
import { DetailPanel } from './components/DetailPanel.tsx';
import { ItemsPanel, SkillsPanel } from './components/GearPanels.tsx';
import { ExportDialog } from './components/ExportDialog.tsx';
import { PlanBanner, TargetGearPanel, type LoadedPlan } from './components/PlanPanel.tsx';
import { MissingPanel } from './components/UpgradesPanel.tsx';
import { EngineBadge } from './components/EngineStatus.tsx';
import { PassiveTreePanel } from './components/PassiveTree.tsx';
import { MarketPanel, onTradeNavigate } from './components/Trade.tsx';
import { TooltipLayer } from './components/Art.tsx';
import { getLang, setLang, t, tx, useLang } from './i18n.ts';
import { classLabel, gemName } from './names.ts';
import { useCombatConfig, useConfigVersion } from './settings.ts';
import { SettingsPanel } from './components/SettingsPanel.tsx';
import { ToolSettings } from './components/ToolSettings.tsx';
import { ToastHost } from './components/Toast.tsx';
import { Tour } from './components/Tour.tsx';
import { getTourSeen, recordRecent, setTourSeen, useRecent, useShowRecent } from './prefs.ts';
import { ComparePanel } from './components/ComparePanel.tsx';
import { PobBuildList, PobBuildsDialog, PobCharacterHelp } from './components/PobBuilds.tsx';
import { LibraryDialog } from './components/Library.tsx';
import { AboutDialog } from './components/About.tsx';
import { AppUpdateBanner } from './components/AppUpdate.tsx';
import { ItemCheckPanel, useItemWatchSync } from './components/ItemCheck.tsx';
import { WorkshopPanel } from './components/Workshop.tsx';
import { CraftPage } from './components/CraftPage.tsx';
import { CheckupPanel } from './components/Checkup.tsx';
import { ToolboxDialog } from './components/toolbox/Toolbox.tsx';
import type { ToolboxBuild } from './components/toolbox/types.ts';
import { Portrait } from './components/Portrait.tsx';
import { LevelingPanel } from './components/Leveling.tsx';
import { SetsBar } from './components/SetsBar.tsx';
import { PopMenu, type PopItem } from './components/PopMenu.tsx';
import { GoalPanel, loadGoal, storeGoal } from './components/Goal.tsx';
import type { BuildGoal } from '../../shared/types.ts';
import { copyBuildCode, openNinjaBuilds } from './api.ts';
import { NoticeArea } from './components/NoticeArea.tsx';
import type { Notice } from './notices.ts';

const LAST_CODE_KEY = 'poe2auto:lastCode';
// The user's own build (their gear); plans get applied on top of it.
const OWN_CODE_KEY = 'poe2auto:ownCode';

function loadStored(key: string): string {
  try { return localStorage.getItem(key) ?? ''; } catch { return ''; }
}
const POB_SOURCE_KEY = 'poe2auto:pobSource';
interface PobSource { file: string; name: string; code: string }

function store(key: string, value: string): void {
  try { localStorage.setItem(key, value); } catch { /* storage unavailable */ }
}

/** 中 / EN toggle; the choice is shared with the guide window. */
export function LangSwitch() {
  const lang = useLang();
  return (
    <div className="lang-switch" role="group" aria-label="Language">
      <button className={lang === 'zh' ? 'active' : ''} onClick={() => setLang('zh')}>中</button>
      <button className={lang === 'en' ? 'active' : ''} onClick={() => setLang('en')}>EN</button>
    </div>
  );
}

type Tab = 'settings' | 'compare' | 'overview' | 'skills' | 'items' | 'tree' | 'market' | 'targets' | 'checkup' | 'missing' | 'check' | 'workshop' | 'leveling' | 'goal' | 'craft';

export function App() {
  useLang();
  const [code, setCode] = useState(() => loadStored(LAST_CODE_KEY));
  const [result, setResult] = useState<AnalyzeResult>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<string>();
  const [tab, setTab] = useState<Tab>('overview');
  // The code the current result was computed from (the textbox may have been edited since).
  const [analyzedCode, setAnalyzedCode] = useState('');
  // The user's own build numbers, kept while a library build is being looked at.
  const [mine, setMine] = useState<{ dps: number; ehp: number }>();
  const [exporting, setExporting] = useState(false);
  const [ownCode, setOwnCode] = useState(() => loadStored(OWN_CODE_KEY) || loadStored(LAST_CODE_KEY));
  useEffect(() => {
    if (!result || !ownCode || analyzedCode !== ownCode) return;
    const o = result.overview;
    const dps = result.archetype?.dpsBreakdown?.final ?? ((o.FullDPS as number) || (o.CombinedDPS as number) || (o.MinionDPS as number) || 0);
    setMine({ dps, ehp: (o.TotalEHP as number) || 0 });
  }, [result, ownCode, analyzedCode]);
  const [ownItems, setOwnItems] = useState<ItemInfo[]>();
  const [plan, setPlan] = useState<LoadedPlan>();
  const [dragging, setDragging] = useState(false);
  const [pobOpen, setPobOpen] = useState(false);
  const [toolboxOpen, setToolboxOpen] = useState(false);
  // The PoB save the analysed build was read from: reloaded at start-up and whenever PoB saves it again.
  const [pobSource, setPobSource] = useState<PobSource | undefined>(() => { try { return JSON.parse(loadStored(POB_SOURCE_KEY)) as PobSource; } catch { return undefined; } });
  const [pobNote, setPobNote] = useState<string>();
  const [libraryOpen, setLibraryOpen] = useState(false);
  // A library build on screen instead of the user's own (which stays in ownCode).
  const [libPreview, setLibPreview] = useState<{ name: string }>();
  // The build the player works towards (kept between runs).
  const [goal, setGoalState] = useState<BuildGoal | undefined>(() => loadGoal());
  const setGoal = (g: BuildGoal | undefined) => { setGoalState(g); storeGoal(g); };
  const preview = (c: string, name: string) => { setPlan(undefined); setLibPreview({ name }); setCode(c); setTab('overview'); void run(undefined, c, true); };
  const [aboutOpen, setAboutOpen] = useState(false);
  const [toolSettingsOpen, setToolSettingsOpen] = useState(false);
  // 第一次開新版:自動出現 3 步導覽;設定 → 說明可重播。
  const [tourOpen, setTourOpen] = useState(() => !getTourSeen());
  const finishTour = () => { setTourSeen(true); setTourOpen(false); };
  useEffect(() => { recordRecent(tab); }, [tab]);
  // 面板從頂列下緣開始:量頂列高度(換行、縮放時會變)。
  const topbarRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = topbarRef.current;
    if (!el) return;
    const measure = () => document.documentElement.style.setProperty('--topbar-h', `${Math.round(el.getBoundingClientRect().bottom)}px`);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // Newest analysis request: an older one finishing later must not overwrite it.
  const runSeq = useRef(0);
  const codeInput = useRef<HTMLTextAreaElement>(null);
  const [pobStale, setPobStale] = useState(false);
  // Engine messages (warnings, errors) come in the UI language: re-analyse when it changes.
  const uiLang = getLang();
  const analysedLang = useRef(uiLang);
  useEffect(() => {
    if (uiLang === analysedLang.current) return;
    analysedLang.current = uiLang;
    if (analyzedCode && !busy) void run(result?.info.mainSocketGroup, analyzedCode, analyzedCode !== ownCode);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uiLang]);
  const rememberPob = (s: PobSource | undefined) => { setPobSource(s); store(POB_SOURCE_KEY, s ? JSON.stringify(s) : ''); };
  const openPobCode = (c: string, name: string, file: string) => { rememberPob({ file, name, code: c }); setPobStale(false); setPobNote(undefined); setCode(c); void run(undefined, c); };
  /** Re-reads the PoB save and analyses it (keeps the selected main skill when it still exists). */
  async function reloadPob(src: PobSource, why: 'start' | 'saved' | 'manual') {
    const r = await window.poe2auto?.loadPobBuild(src.file);
    if (!r) return;
    if (!r.ok) { setPobNote(t('讀不到 PoB 存檔「{n}」：{e}', 'Could not read the PoB save "{n}": {e}', { n: src.name, e: r.error })); return; }
    rememberPob({ ...src, code: r.value });
    setPobStale(false);
    setCode(r.value);
    await run(why === 'start' ? undefined : result?.info.mainSocketGroup, r.value);
    const time = new Date().toLocaleTimeString(document.documentElement.lang || undefined, { hour: '2-digit', minute: '2-digit' });
    setPobNote(why === 'saved' ? t('PoB 存檔已更新，{h} 自動重新分析。', 'The PoB save changed; re-analysed at {h}.', { h: time }) : undefined);
  }

  /** fromPlan: the code came from an imported plan, not the user's own build. */
  async function run(mainSkill?: number, codeOverride?: string, fromPlan = false) {
    let c = codeOverride ?? code;
    if (!c.trim()) {
      // 空碼:告訴玩家原因與下一步(輸入框本來就是空的,沒有東西會被清掉)
      setError(t('輸入框是空的，沒有東西可以分析。請貼上 Path of Building (PoE2) 的分享碼或 pobb.in 連結，或按「試用範例配裝」。', 'The box is empty, so there is nothing to analyse. Paste a Path of Building (PoE2) code or a pobb.in link, or press "Try a sample build".'));
      return;
    }
    const seq = ++runSeq.current;
    const stale = () => seq !== runSeq.current;
    setBusy(true);
    setError(undefined);
    try {
      // A share link (pobb.in, Maxroll…): download the code behind it first.
      if (/^\s*https?:\/\//i.test(c) && window.poe2auto) {
        const r = await window.poe2auto.fetchBuildLink(c.trim());
        if (!r.ok) throw new Error(r.error);
        c = r.value.code;
        setCode(c);
      }
      const r = await analyze({ code: c, mainSkill });
      if (stale()) return;
      const isNewOwn = !fromPlan && c !== analyzedCode;
      if (!fromPlan) setLibPreview(undefined);
      setResult(r);
      setAnalyzedCode(c);
      store(LAST_CODE_KEY, c);
      if (isNewOwn || (!plan && !fromPlan)) {
        setOwnCode(c);
        setOwnItems(r.items);
        store(OWN_CODE_KEY, c);
        if (isNewOwn) setPlan(undefined);
        if (tab === 'targets' || tab === 'missing') setTab('skills');
      }
    } catch (e) {
      if (!stale()) setError((e as Error).message);
    } finally {
      if (!stale()) setBusy(false);
    }
  }

  async function loadPlan(json: string, fileName: string) {
    setBusy(true);
    setError(undefined);
    let data;
    try {
      data = await importPlan({ json });
    } catch (e) {
      setError(`${fileName}: ${(e as Error).message}`);
      setBusy(false);
      return;
    }
    setLibPreview(undefined);
    setPlan({ json, fileName, data, applied: false });
    setCode(data.code);
    setTab('targets');
    await run(undefined, data.code, true);
  }

  async function applyPlan() {
    if (!plan || !ownCode) return;
    setBusy(true);
    setError(undefined);
    try {
      const data = await importPlan({ json: plan.json, baseCode: ownCode });
      setPlan({ ...plan, data, applied: true });
      setCode(data.code);
      await run(undefined, data.code, true);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  async function pickPlanFile() {
    try {
      const f = await openPlanFile();
      if (f) await loadPlan(f.json, f.path.split(/[\\/]/).pop() ?? f.path);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  useEffect(() => onTradeNavigate(() => setTab('market')), []);

  // poe2db: open its account page; when the window gets focus again (for 15 minutes), offer the
  // PoB code the user copied there ("Copy to Clipboard" on a character page).
  const [clipCode, setClipCode] = useState<string>();
  const poe2dbSince = useRef(0);
  const offered = useRef(new Set<string>());
  const openPoe2db = () => { poe2dbSince.current = Date.now(); void window.poe2auto?.openPoe2db(); };
  useEffect(() => {
    const onFocus = async () => {
      if (!window.poe2auto || Date.now() - poe2dbSince.current > 15 * 60 * 1000) return;
      const r = await window.poe2auto.clipboardBuildCode();
      if (r.ok && r.value && !offered.current.has(r.value)) { offered.current.add(r.value); setClipCode(r.value); }
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, []);

  // Start-up: the last build came from a PoB save, so read that file again (it may have changed).
  const reloadPobRef = useRef(reloadPob);
  reloadPobRef.current = reloadPob;
  useEffect(() => {
    if (pobSource && pobSource.code === loadStored(LAST_CODE_KEY)) void reloadPobRef.current(pobSource, 'start');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // PoB saved the file we are showing: re-analyse it, unless an imported plan is on screen.
  const pobLive = !!pobSource && analyzedCode === pobSource.code;
  const pobState = useRef({ pobSource, pobLive, plan, busy });
  pobState.current = { pobSource, pobLive, plan, busy };
  useEffect(() => window.poe2auto?.onPobBuildsChanged(files => {
    const { pobSource: src, pobLive: live, plan: pl, busy: b } = pobState.current;
    if (!src || !live || !files.some(f => f.toLowerCase() === src.file.toLowerCase())) return;
    if (pl || b) setPobStale(true); else void reloadPobRef.current(src, 'saved');
  }), []);

  // Combat settings changed: recalculate the current build (panels remount via the key below).
  const configVersion = useConfigVersion();
  const combatConfig = useCombatConfig();
  const firstConfig = useRef(configVersion);
  useEffect(() => {
    if (configVersion === firstConfig.current || !analyzedCode) return;
    void run(result?.info.mainSocketGroup, analyzedCode, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [configVersion]);

  // Drag a *.build file anywhere onto the window. Electron would otherwise try to navigate to it.
  const loadPlanRef = useRef(loadPlan);
  loadPlanRef.current = loadPlan;
  useEffect(() => {
    let depth = 0;
    const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes('Files');
    const onEnter = (e: DragEvent) => { if (hasFiles(e)) { depth++; setDragging(true); } };
    const onLeave = (e: DragEvent) => { if (hasFiles(e) && --depth <= 0) { depth = 0; setDragging(false); } };
    const onOver = (e: DragEvent) => { e.preventDefault(); };
    const onDrop = (e: DragEvent) => {
      e.preventDefault();
      depth = 0;
      setDragging(false);
      const file = e.dataTransfer?.files[0];
      if (!file) return;
      if (file.size > 2 * 1024 * 1024) { setError(`${file.name}: ${t('檔案太大，不像是 .build 檔', 'File is too large to be a .build file')}`); return; }
      file.text().then(text => loadPlanRef.current(text, file.name), err => setError(String(err)));
    };
    window.addEventListener('dragenter', onEnter);
    window.addEventListener('dragleave', onLeave);
    window.addEventListener('dragover', onOver);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onEnter);
      window.removeEventListener('dragleave', onLeave);
      window.removeEventListener('dragover', onOver);
      window.removeEventListener('drop', onDrop);
    };
  }, []);

  const info = result?.info;
  const mainSkill = info?.skills.find(g => g.index === info.mainSocketGroup)?.gems.find(g => !g.support)?.name;
  // Grouped in the side nav: the build itself, ways to make it stronger, and tools.
  // 導覽(P0-2):常駐 9 項(我的配裝 5 + 變強 3 + 換流派 1),其餘收進「更多▾」。
  type NavPage = { id: Tab; icon: IconName; label: string; legacy?: string; count?: number };
  const mainPages: NavPage[] = [
    { id: 'overview', icon: 'overview', label: t('總覽', 'Overview') },
    { id: 'skills', icon: 'skills', label: t('技能', 'Skills') },
    { id: 'items', icon: 'items', label: t('裝備', 'Gear') },
    { id: 'tree', icon: 'tree', label: t('天賦樹', 'Passive tree') },
    { id: 'settings', icon: 'settings', label: t('戰鬥設定', 'Combat settings'), count: Object.keys(combatConfig).length || undefined },
  ];
  const improvePages: NavPage[] = [
    { id: 'checkup', icon: 'checkup', label: t('體檢與加強', 'Check-up') },
    { id: 'market', icon: 'market', label: t('換裝備', 'Swap gear'), legacy: t('原：市集', 'was: Market') },
    { id: 'craft', icon: 'craft', label: t('做裝', 'Crafting') },
  ];
  const morePages: NavPage[] = [
    { id: 'check', icon: 'check', label: t('物品檢查', 'Item check') },
    { id: 'leveling', icon: 'leveling', label: t('練功路線', 'Levelling') },
    { id: 'compare', icon: 'compare', label: t('比較', 'Compare') },
    { id: 'workshop', icon: 'workshop', label: t('裝備工坊', 'Workshop') },
  ];
  // 「換流派」單一常駐項目,內含 3 個子分頁;沒有目標時灰色+🔒。
  const SWITCH_TABS: Tab[] = ['goal', 'targets', 'missing'];
  const inSwitch = SWITCH_TABS.includes(tab);
  const hasTarget = !!goal || !!plan;
  const switchLocked = !hasTarget && !inSwitch;
  const switchSubs: Array<{ id: Tab; label: string; enabled: boolean; why: string }> = [
    { id: 'goal', label: t('目標與路線', 'Goal & route'), enabled: !!ownCode, why: t('先載入你自己的配裝', 'Load your own build first') },
    { id: 'targets', label: t('目標裝備', 'Target gear'), enabled: !!plan, why: t('先匯入 .build 規劃檔', 'Import a .build plan first') },
    { id: 'missing', label: t('還缺什麼', 'What’s missing'), enabled: !!plan && !!ownCode, why: t('先匯入 .build 規劃檔並載入你自己的配裝', 'Import a .build plan and load your own build first') },
  ];
  const [moreOpen, setMoreOpen] = useState(false);
  const [switchHint, setSwitchHint] = useState(false);
  const moreShown = moreOpen || morePages.some(p => p.id === tab);
  const switchHintText = t('換流派——先在流派庫選一個「設為目標」才能使用', 'Switch build — pick one in the Library and press “Set as goal” first');
  const pageTitle = (id: Tab): string => [...mainPages, ...improvePages, ...morePages].find(p => p.id === id)?.label
    ?? (SWITCH_TABS.includes(id) ? t('換流派', 'Switch build') : '');

  // The analysed build as the toolbox sees it (regexes and filters tailor themselves to it).
  const toolboxBuild = (): ToolboxBuild | undefined => {
    if (!result || !info) return undefined;
    const stats: Record<string, number> = {};
    for (const [k, v] of Object.entries(result.overview)) if (typeof v === 'number' && Number.isFinite(v)) stats[k] = v;
    const main = info.skills.find(g => g.index === info.mainSocketGroup);
    return {
      className: info.class, ascendancyName: info.ascendancy && info.ascendancy !== 'None' ? info.ascendancy : undefined, level: info.level,
      mainSkill: info.mainSkill ?? main?.gems[0]?.name,
      skills: [...new Set(info.skills.filter(g => g.enabled).flatMap(g => g.gems.map(x => x.name)))],
      keystones: [], stats,
      equippedBases: [...new Set(result.items.map(i => i.base).filter((b): b is string => !!b))],
    };
  };

  const guideRequest = (): GuideRequest | undefined => analyzedCode && info ? {
    code: analyzedCode,
    mainSkill: info.mainSocketGroup,
    title: plan?.data.name || undefined,
    targets: plan?.data.targets.length ? plan.data.targets : undefined,
  } : undefined;

  // Keep the guide window (if open) showing whatever is analyzed here.
  useEffect(() => {
    const req = guideRequest();
    if (req) syncGuide(req).catch(() => { /* guide closed or engine busy; next change retries */ });
  }, [analyzedCode, info?.mainSocketGroup, plan]);

  // 頂列「來源▾」:桌面版才有的來源(PoB 存檔、poe2db、流派庫)在網頁版不列出,而不是列出後報錯。
  const buildFileInput = useRef<HTMLInputElement>(null);
  const desktopApp = !!window.poe2auto;
  const sourceItems: PopItem[] = [
    { key: 'import', label: t('匯入 .build', 'Import .build'), desc: t('開啟遊戲 Build Planner 匯出的規劃檔（也可以直接拖進視窗）', 'Open a game Build Planner file (or drop it onto the window)'),
      onClick: () => { if (desktopApp) void pickPlanFile(); else buildFileInput.current?.click(); } },
    ...(desktopApp ? [
      { key: 'pob', label: t('PoB 存檔', 'PoB saves'), desc: t('開啟這台電腦上 Path of Building 存的配裝', 'Open a build saved by Path of Building on this computer'), onClick: () => setPobOpen(true) },
      { key: 'poe2db', label: t('poe2db 角色', 'poe2db character'), desc: t('在瀏覽器開 poe2db 帳號頁，複製角色的 PoB 碼後回到這裡', 'Open your poe2db account in the browser, copy a character\'s PoB code, come back here'), onClick: openPoe2db },
      { key: 'library', label: t('流派庫', 'Library'), desc: t('引擎組好的流派與技能排行，可直接載入分析', 'Ranked builds and skills composed by the engine; load one to analyse'), onClick: () => setLibraryOpen(true) },
    ] : []),
  ];

  // 角色列「⋯更多」:poe.ninja 同類配裝、置頂攻略(桌面版)、匯出 .build。
  const moreItems: PopItem[] = !info ? [] : [
    ...(desktopApp ? [
      { key: 'ninja', label: t('poe.ninja 同類配裝', 'Similar on poe.ninja'), desc: t('在瀏覽器看天梯上同昇華、同技能的人怎麼配', 'Open poe.ninja: what ladder players with this ascendancy and skill use'),
        onClick: () => void openNinjaBuilds({ ascendancy: info.ascendancy && info.ascendancy !== 'None' ? info.ascendancy : info.class, skill: mainSkill }).catch(e => setError((e as Error).message)) },
      { key: 'guide', label: t('置頂攻略', 'Overlay guide'), desc: t('開一個永遠在最上層的小視窗，照著點天賦、插寶石（遊戲需用視窗或無邊框模式）', 'A small always-on-top window to follow while allocating passives and socketing gems (game windowed or borderless)'), onClick: () => void showGuide() },
    ] : []),
    { key: 'export', label: t('匯出 .build', 'Export .build'), desc: t('存成遊戲 Build Planner 可匯入的規劃檔', 'Save a plan the game\'s Build Planner can import'), onClick: () => setExporting(true) },
  ];

  // Items copied in game are checked against whatever is analysed here.
  useItemWatchSync(analyzedCode, info?.mainSocketGroup);
  const [copied, setCopied] = useState(false);
  async function copyCode() {
    try { await copyBuildCode(analyzedCode); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch (e) { setError((e as Error).message); }
  }

  async function showGuide() {
    const req = guideRequest();
    if (!req) return;
    try { await openGuide(req); } catch (e) { setError((e as Error).message); }
  }

  // 提示區(P0-3):同一時間只顯示優先序最高的 1 條,其餘折成「還有 N 則提示」。
  const notices: Notice[] = [];
  if (error) notices.push({ key: 'error', priority: 1, node: <div className="error" role="alert">✖ {error}</div> });
  if (clipCode) notices.push({ key: 'clip', priority: 2, node: (
    <div className="pob-source stale clip-offer">
      <span className="small">⚠ {t('剪貼簿裡有 PoB 分享碼（從 poe2db 複製的角色？）', 'There is a PoB build code on the clipboard (a character copied from poe2db?)')}</span>
      <button className="ghost small" disabled={busy} onClick={() => { const c = clipCode; setClipCode(undefined); rememberPob(undefined); setCode(c); void run(undefined, c); }}>{t('分析這個角色', 'Analyse it')}</button>
      <button className="link small" onClick={() => setClipCode(undefined)}>{t('不用', 'Dismiss')}</button>
    </div>) });
  if (pobSource && (pobLive || pobStale || pobNote)) notices.push({ key: 'pob', priority: pobStale ? 2 : 4, node: (
    <div className={`pob-source ${pobStale ? 'stale' : ''}`}>
      <span className="muted small">{t('來源：PoB 存檔', 'Source: PoB save')}</span>
      <b title={pobSource.file}>{pobSource.name}</b>
      {pobStale
        ? <span className="small">⚠ {t('PoB 存檔已更新。', 'The PoB save has changed.')}</span>
        : pobNote ? <span className="faint small">ⓘ {pobNote}</span>
          : <span className="faint small">ⓘ {t('在 PoB 存檔後會自動重新分析', 'Re-analysed automatically when PoB saves it')}</span>}
      <button className="ghost small" disabled={busy} onClick={() => void reloadPob(pobSource, 'manual')}>{pobStale ? t('重新分析', 'Re-analyse') : t('重新讀取', 'Reload')}</button>
    </div>) });
  if (result && info && plan) notices.push({ key: 'plan', priority: 3, node: (
    <PlanBanner
      plan={plan}
      busy={busy}
      canApply={!!ownCode}
      onApply={applyPlan}
      onRestore={() => { setPlan(undefined); setCode(ownCode); setTab('overview'); void run(undefined, ownCode, true); }}
      onClose={() => { setPlan(undefined); if (tab === 'targets' || tab === 'missing') setTab('overview'); }}
    />) });
  if (result && info && libPreview) notices.push({ key: 'preview', priority: 3, node: (
    <div className="preview-banner">
      <span className="preview-badge">{t('流派庫', 'Library')}</span>
      <div>
        <b>{libPreview.name}</b>
        <div className="faint small">ⓘ {t('正在看流派庫的配裝，你自己的配裝沒有被取代。', 'You are looking at a library build; your own build is kept.')}</div>
      </div>
      <button className="ghost small" disabled={busy} onClick={() => setLibraryOpen(true)}>{t('換一個配裝', 'Pick another')}</button>
      {ownCode && <button className="ghost small back-own-btn" disabled={busy}
        onClick={() => { setLibPreview(undefined); setCode(ownCode); setTab('overview'); void run(undefined, ownCode, true); }}>{t('回到我的配裝', 'Back to my build')}</button>}
    </div>) });
  if (result && tab === 'overview' && result.warnings.length > 0) notices.push({ key: 'warnings', priority: 4, node: (
    <ul className="warnings">
      {result.warnings.map((w, i) => (isWarningInfo(w) ? <li key={i} className="warning-info">ⓘ {buildWarning(w)}</li> : <li key={i}>⚠ {buildWarning(w)}</li>))}
    </ul>) });
  const noticeArea = <NoticeArea notices={notices} />;

  // 左側導覽。尚未載入配裝時也顯示精簡導覽:只有「做裝」可點(做裝求解不需要配裝)。
  // 首頁「貼分享碼」:能讀剪貼簿就直接貼進輸入框(不自動分析),讀不到就把游標移到輸入框。
  const pasteCode = async () => {
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (text) setCode(text);
    } catch { /* clipboard not readable: the user pastes by hand */ }
    codeInput.current?.focus();
  };
  const loaded = !!(result && info);
  // 「換流派」未載入配裝或沒有目標時灰色+🔒;點了顯示說明(aria-disabled,不用 disabled,才點得到)。
  const switchShowLock = (!loaded || switchLocked) && !inSwitch;
  const switchHintShown = !loaded
    ? t('換流派——先載入你的配裝,再到流派庫選一個「設為目標」', 'Switch build — load your build first, then pick one in the Library and press “Set as goal”')
    : hasTarget ? t('換流派——先載入你自己的配裝（或匯入 .build 規劃檔）才能用', 'Switch build — load your own build (or import a .build plan) first')
      : switchHintText;
  const navBtn = (p: NavPage) => {
    const usable = loaded || p.id === 'craft';
    return (
      <button key={p.id} className={`${p.id}-tab ${tab === p.id ? 'active' : ''}`} disabled={!usable} onClick={() => setTab(p.id)} title={p.label}
        aria-current={tab === p.id ? 'page' : undefined}>
        <span className="side-nav-icon" aria-hidden><Icon name={p.icon} /></span>
        <span className="side-nav-label">{p.label}{p.legacy && <small className="side-nav-legacy">{p.legacy}</small>}</span>
        {p.count !== undefined && <span className="side-nav-count">{p.count}</span>}
      </button>
    );
  };
  // 最近用過(P2-2):最近 3 個開過的頁面(不含總覽),沒有紀錄或關閉時整區不顯示。
  const recentIds = useRecent();
  const showRecent = useShowRecent();
  const recentLabel = (id: string): string => switchSubs.find(s => s.id === id)?.label ?? pageTitle(id as Tab);
  const recentUsable = (id: string): boolean => {
    const sub = switchSubs.find(s => s.id === id);
    return sub ? loaded && sub.enabled : loaded || id === 'craft';
  };
  const recentItems = showRecent ? recentIds.filter(id => recentLabel(id)) : [];
  const recentNav = recentItems.length > 0 && (
    <div className="side-nav-recent" role="group" aria-label={t('最近用過', 'Recent')}>
      <div className="side-nav-recent-title">{t('最近用過', 'Recent')}</div>
      {recentItems.map(id => (
        <button key={id} className={`recent-item recent-${id}`} disabled={!recentUsable(id)} title={recentLabel(id)} onClick={() => setTab(id as Tab)}
          aria-current={tab === id ? 'page' : undefined}>
          <span className="side-nav-icon" aria-hidden><Icon name={id as IconName} /></span>
          <span className="side-nav-label">{recentLabel(id)}</span>
        </button>
      ))}
    </div>
  );
  const sideNav = (
    <nav className={`side-nav ${loaded ? '' : 'compact'}`} aria-label={t('頁面', 'Pages')}>
      {recentNav}
      <div className="side-nav-group" aria-hidden>{t('我的配裝', 'My build')}</div>
      {mainPages.map(navBtn)}
      <div className="side-nav-group" aria-hidden>{t('變強', 'Get stronger')}</div>
      {improvePages.map(navBtn)}
      <button className={`switch-tab ${inSwitch ? 'active' : ''} ${switchShowLock ? 'locked' : ''}`}
        title={switchShowLock ? switchHintShown : t('換流派', 'Switch build')} aria-disabled={switchShowLock || undefined}
        onClick={() => {
          const firstSub = switchSubs.find(s => s.enabled);
          if (!inSwitch && (switchShowLock || !firstSub)) { setSwitchHint(h => !h); return; }
          setSwitchHint(false);
          setTab(inSwitch ? tab : firstSub!.id);
        }}>
        <span className="side-nav-icon" aria-hidden><Icon name="goal" /></span>
        <span className="side-nav-label">{t('換流派', 'Switch build')}</span>
        {switchShowLock && <span className="side-nav-lock" aria-hidden>🔒</span>}
      </button>
      {switchHint && !inSwitch && <div className="side-nav-hint small" role="note">{switchHintShown}</div>}
      <button className="side-nav-more" disabled={!loaded} aria-expanded={moreShown} onClick={() => setMoreOpen(o => !o)}>
        <span className="side-nav-label">{t('更多', 'More')} {moreShown ? '▴' : '▾'}</span>
      </button>
      {moreShown && morePages.map(navBtn)}
    </nav>
  );

  return (
    <div className="app">
      <TooltipLayer />
      {dragging && <div className="drop-overlay"><div>{t('放開以匯入 .build 規劃檔', 'Drop to import the .build plan')}</div></div>}

      <header className="topbar" ref={topbarRef}>
        <div className="brand">
          <span className="brand-mark">◆</span> Poe2Auto <span className="brand-sub">{t('配裝分析', 'Build analyzer')}</span>
        </div>
        <form className="import" onSubmit={e => { e.preventDefault(); if (code.trim()) void run(); }}>
          <textarea
            ref={codeInput}
            value={code}
            onChange={e => setCode(e.target.value)}
            placeholder={t('貼上 PoB 分享碼或分享連結（pobb.in、Maxroll…）', 'Paste a PoB build code or share link (pobb.in, Maxroll…)')}
            rows={1}
            spellCheck={false}
          />
          <button type="submit" className="primary analyze-btn" disabled={busy || !code.trim()}
            title={code.trim() ? undefined : t('先貼上分享碼', 'Paste a build code first')}>
            {busy ? t('計算中…', 'Calculating…') : t('分析', 'Analyze')}
          </button>
          {!code.trim() && !busy && <span className="faint small analyze-hint">{t('先貼上分享碼', 'Paste a build code first')}</span>}
          <PopMenu className="source-menu" label={<>{t('來源', 'Source')} ▾</>} disabled={busy} items={sourceItems} />
          {window.poe2auto && (
            <button type="button" className="ghost small toolbox-btn" onClick={() => setToolboxOpen(true)}
              title={t('知識庫、倉庫正則、碑牌與聖物、過濾器工坊…不必先載入配裝', 'Knowledge base, stash regexes, tablets and relics, loot filter workshop… no build needed')}>
              {t('工具箱', 'Toolbox')}
            </button>
          )}
          <input ref={buildFileInput} type="file" accept=".build,application/json" hidden
            onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) f.text().then(text => void loadPlan(text, f.name), err => setError(String(err))); }} />
        </form>
        <LangSwitch />
        <EngineBadge />
        <button type="button" className="ghost small gear-btn" onClick={() => setToolSettingsOpen(o => !o)} aria-haspopup="dialog" aria-expanded={toolSettingsOpen}
          aria-label={t('工具設定', 'Tool settings')} title={t('工具設定（外觀、導覽、關於）', 'Tool settings (appearance, tour, about)')}>⚙</button>
      </header>
      <ToastHost />
      {tourOpen && <Tour onDone={finishTour} />}
      {toolSettingsOpen && <ToolSettings onClose={() => setToolSettingsOpen(false)} onReplayTour={() => setTourOpen(true)} onAbout={() => setAboutOpen(true)} />}

      {window.poe2auto && <AppUpdateBanner />}
      {toolboxOpen && <ToolboxDialog onClose={() => setToolboxOpen(false)} build={toolboxBuild()} />}
      {pobOpen && <PobBuildsDialog busy={busy} onPick={openPobCode} onClose={() => setPobOpen(false)} />}
      {aboutOpen && <AboutDialog onClose={() => setAboutOpen(false)} />}
      {libraryOpen && <LibraryDialog busy={busy} onClose={() => setLibraryOpen(false)} mine={mine}
        onPick={(c, name) => preview(c, name)}
        onGoal={ownCode ? (e, name) => {
          const asc = e.template.ascendancy || e.template.class;
          setGoal({ mode: 'switch', name: `${name} · ${classLabel(asc)}`, code: e.code, libraryId: e.id, forCode: ownCode });
          if (analyzedCode !== ownCode) { setLibPreview(undefined); setCode(ownCode); void run(undefined, ownCode, true); }
          setTab('goal');
        } : undefined} />}
      {!result && noticeArea}

      {!result && tab === 'craft' && (
        <main className="workspace">
          {sideNav}
          <div className="workspace-body">
            <section className="panel tabs">
              <h2 className="page-title">{pageTitle('craft')}</h2>
              <CraftPage build={toolboxBuild()} />
            </section>
          </div>
        </main>
      )}

      {!result && tab !== 'craft' && (
        <main className="workspace">
        {sideNav}
        <div className="workspace-body"><div className="hero hero-home">
          <h1>{t('先載入你的配裝', 'Load your build first')}</h1>
          <div className="home-cards">
            <section className="home-card">
              <h2>{t('① 貼分享碼', '1 · Paste a code')}</h2>
              <p>{t('貼上 PoB 分享碼或連結。', 'Paste a PoB code or link.')}</p>
              <button className="primary" disabled={busy} onClick={() => void pasteCode()}>{t('貼上分享碼', 'Paste code')}</button>
            </section>
            <section className="home-card">
              <h2>{t('② 開啟 PoB 存檔', '2 · Open a PoB save')}</h2>
              <p>{window.poe2auto ? t('讀取你在 PoB 存的配裝。', 'Read a build you saved in PoB.') : t('桌面版才能讀取 PoB 存檔。', 'Desktop app only.')}</p>
              <button className="ghost" disabled={busy || !window.poe2auto} onClick={() => setPobOpen(true)}>{t('選擇存檔', 'Choose a save')}</button>
            </section>
            <section className="home-card">
              <h2>{t('③ 試用範例', '3 · Try a sample')}</h2>
              <p>{t('先看看工具怎麼用。', 'See how the tool works.')}</p>
              <button className="ghost" disabled={busy} onClick={async () => {
                try {
                  const c = await sampleCode();
                  setCode(c);
                  await run(undefined, c);
                } catch (e) {
                  setError((e as Error).message);
                }
              }}>{t('試用範例配裝', 'Try a sample build')}</button>
            </section>
          </div>
          <p className="faint small">{tx(<>也可以把 <code>.build</code> 規劃檔拖進視窗。</>, <>You can also drop a <code>.build</code> file onto the window.</>)}</p>
          <details className="home-more">
            <summary>{t('了解更多', 'Learn more')}</summary>
            <ol className="hero-steps">
              <li>{t('在 PoB 按「Import/Export Build → Generate」，把分享碼貼到上方。', 'In PoB click “Import/Export Build → Generate” and paste the code above.')}</li>
              <li>{t('看「總覽」和「體檢與加強」：哪裡最弱、下一步該做什麼。', 'Check “Overview” and “Check-up”: what is weakest and what to do next.')}</li>
              <li>{t('想換配裝：「來源▾」→「流派庫」挑一個「設為目標」，「換流派」會列出怎麼換過去。', 'Want another build? Source ▾ → Library → “Set as goal”; “Switch build” lists the steps.')}</li>
            </ol>
            <p className="muted small">{t('計算用 Path of Building (PoE2) 引擎；PoB 算錯或沒算的機制（觸發寶石、擊殺才觸發的傷害等）會另外修正，並標出和 PoB 面板的差額。', 'Calculations run on the Path of Building (PoE2) engine; mechanics PoB gets wrong or misses (meta gems, on-kill damage…) are corrected, with the difference from the PoB panel shown.')}</p>
            {window.poe2auto && <PobCharacterHelp />}
          </details>
        </div></div>
        </main>
      )}

      {result && info && (
        <main className={`workspace ${busy ? 'loading' : ''}`}>
          {sideNav}

          <div className="workspace-body">
            <section className="character">
              <Portrait ascendancy={info.ascendancy} cls={info.class} size={64} />
              <div className="char-info">
                <div className="char-class">{classLabel(info.ascendancy && info.ascendancy !== 'None' ? info.ascendancy : info.class)}</div>
                <div className="muted">
                  {t('等級 {level}', 'Level {level}', { level: info.level })} · {classLabel(info.class)} · {t('天賦 {n} 點', '{n} passives', { n: info.passives })}{info.ascendancyPassives ? ` · ${t('昇華 {n} 點', '{n} ascendancy', { n: info.ascendancyPassives })}` : ''}
                  {mainSkill && <> · {t('主技能', 'Main skill')} <b className="gem-active">{gemName(mainSkill)}</b></>}
                </div>
              </div>
              <div className="char-actions">
                <button className="ghost copy-code-btn" disabled={busy} onClick={() => void copyCode()}
                  title={t('複製這個配裝的 PoB 分享碼，可以貼到 PoB（Import/Export Build）或分享給別人', 'Copy this build\'s PoB code: paste it in PoB (Import/Export Build) or share it')}>
                  {copied ? t('已複製 ✔', 'Copied ✔') : t('複製分享碼', 'Copy code')}
                </button>
                <PopMenu className="more-menu" label={<>{t('⋯ 更多', '⋯ More')}</>} disabled={busy} align="right" items={moreItems} />
              </div>
            </section>

            {result.sets && <SetsBar sets={result.sets} code={analyzedCode} mainSkill={info.mainSocketGroup} busy={busy}
              onCode={c => { setCode(c); void run(info.mainSocketGroup, c); }} onError={setError} />}

            {noticeArea}

            {exporting && (
              <ExportDialog code={analyzedCode} mainSkill={info.mainSocketGroup} onClose={() => setExporting(false)} />
            )}

            {tab === 'overview' ? (
              <>
                <Overview result={result} onGo={setTab} onSelect={key => {
                  setSelected(key);
                  requestAnimationFrame(() => document.querySelector('.columns')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
                }} />
                <div className="columns">
                  <StatList result={result} selected={selected} onSelect={setSelected} />
                  <DetailPanel result={result} statKey={selected} />
                </div>
              </>
            ) : (
              <section className="panel tabs" key={tab === 'settings' ? tab : `${tab}-${configVersion}`}>
                <h2 className="page-title">{pageTitle(tab)}</h2>
                {inSwitch && (
                  <div className="tb-subtabs switch-subtabs" role="tablist">
                    {switchSubs.map(s => (
                      <button key={s.id} role="tab" className={`${s.id}-sub ${tab === s.id ? 'active' : ''}`} disabled={!s.enabled}
                        title={s.enabled ? undefined : s.why} onClick={() => setTab(s.id)}>{s.label}{!s.enabled && ' 🔒'}</button>
                    ))}
                  </div>
                )}
                {tab === 'goal' && ownCode
                  ? (analyzedCode === ownCode
                    ? <GoalPanel result={result} ownCode={ownCode} goal={goal} onGoal={setGoal} onOpenLibrary={() => setLibraryOpen(true)}
                        onPreview={preview} planCode={plan?.data.code} planName={plan?.data.name || plan?.fileName} />
                    : <p className="muted">{t('目標頁以你自己的配裝為準。', 'The goal page works from your own build.')}{' '}
                        <button className="ghost small" disabled={busy} onClick={() => { setLibPreview(undefined); setCode(ownCode); void run(undefined, ownCode, true); }}>{t('回到我的配裝', 'Back to my build')}</button></p>)
                  : tab === 'settings'
                  ? <SettingsPanel code={analyzedCode} busy={busy} />
                  : tab === 'compare'
                  ? <ComparePanel result={result} code={analyzedCode} configCount={Object.keys(combatConfig).length}
                      onLoad={c => { setCode(c); void run(undefined, c); }} />
                  : tab === 'targets' && plan
                  ? <TargetGearPanel plan={plan} ownItems={ownItems} tradeCode={ownCode || plan.data.code} />
                  : tab === 'missing' && plan && ownCode
                    ? <MissingPanel ownCode={ownCode} targetCode={plan.data.code} />
                    : tab === 'check'
                      ? <ItemCheckPanel code={analyzedCode} mainSkill={info.mainSocketGroup} />
                    : tab === 'workshop'
                      ? <WorkshopPanel code={analyzedCode} mainSkill={info.mainSocketGroup} />
                    : tab === 'craft'
                      ? <CraftPage code={analyzedCode} mainSkill={info.mainSocketGroup} goal={analyzedCode === ownCode ? goal : undefined} build={toolboxBuild()} />
                    : tab === 'leveling'
                      ? <LevelingPanel code={analyzedCode} mainSkill={info.mainSocketGroup} />
                    : tab === 'checkup'
                      ? <CheckupPanel code={analyzedCode} mainSkill={info.mainSocketGroup} overview={result.overview} archetype={result.archetype} onGo={setTab} />
                      : tab === 'market'
                        ? <MarketPanel code={analyzedCode} mainSkill={info.mainSocketGroup} items={result.items} archetype={result.archetype} goal={analyzedCode === ownCode ? goal : undefined} />
                        : tab === 'tree'
                          ? <PassiveTreePanel code={analyzedCode} targetCode={plan && analyzedCode === ownCode ? plan.data.code : undefined}
                              mainSkill={info.mainSocketGroup} onApply={c => { setCode(c); void run(info.mainSocketGroup, c); }} />
                          : tab === 'items'
                            ? <ItemsPanel result={result} />
                            : <SkillsPanel result={result} code={analyzedCode} busy={busy} onMainSkill={i => run(i, analyzedCode, true)} />}
              </section>
            )}
          </div>
        </main>
      )}
      <footer className="app-footer faint small">
        {t('本工具與 Grinding Gear Games 無關，也未獲其認可。', 'This product isn’t affiliated with or endorsed by Grinding Gear Games in any way.')}
        {' '}<button className="link small" onClick={() => setAboutOpen(true)}>{t('關於、授權與隱私', 'About, licences & privacy')}</button>
      </footer>
    </div>
  );
}
