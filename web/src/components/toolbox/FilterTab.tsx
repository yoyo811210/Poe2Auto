// 過濾器工坊: generate a loot filter (or restyle NeverSink's / your own), preview it, install it into
// the game's filter folder (never overwriting), and validate / heal any filter text.
// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
import { useEffect, useRef, useState } from 'react';
import { brain } from '../../api.ts';
import { getLang, t, useLang } from '../../i18n.ts';
import type { Bilingual, ToolboxBuild } from './types.ts';
import './filter.css';

// ---- minimal mirrors of the main-process results (web can't import core) ----

interface ThemePreset {
  id: string; name: Bilingual; description: Bilingual; minContrastRatio?: number;
  sPlusStyle: { fontSize: number; textHex: string; borderHex: string; backgroundHex: string; contrastRatio: number };
}
interface Presets {
  patch: string;
  defaultLeague: string;
  visualThemes: ThemePreset[];
  strictnessTiers: Array<{ id: string; label: Bilingual; minCurrencyEx?: number; minEndgameWaystoneTier?: number; hideEndgameUntieredRares?: boolean; hideCampaignClutter?: boolean }>;
  soundStyles: Array<{ id: string; name: Bilingual; description: Bilingual }>;
}
interface Diagnostic {
  severity: 'error' | 'warning'; code: string; group: string; message: Bilingual; line: number;
  blockIndex: number | null; suggestion: Bilingual | null;
}
interface Report {
  valid: boolean; patch: string; totalBlocks: number; showBlocks: number; hideBlocks: number;
  errorCount: number; warningCount: number; diagnostics: Diagnostic[];
}
interface Group { id: string; label: Bilingual; diagnostics: Diagnostic[] }
interface CvdAudit {
  themeId: string; cvdSafe: boolean; minDeuteranopiaDeltaE: number; minProtanopiaDeltaE: number; minTritanopiaDeltaE: number;
  distinctMinimapShapeCount: number; duplicateMinimapShapes: string[]; redGreenConflicts: string[];
}
interface MakeResult {
  id: string;
  result: {
    filterName: string; patch: string; league: string | null; strictness: string; themeId: string; soundPackId: string | null;
    validation: Report; economyTieredItems: number; healedBasetypes: string[]; injectedOverrideBlocks: number;
  };
  lines: number; bytes: number; themeId: string | null; cvdAudit: CvdAudit | null; soundPackId: string | null;
  files: Array<{ name: string; bytes: number }>;
  previewHtml: string | null;
}
interface FolderInfo { dir: string | null; exists: boolean }
interface InstallResult {
  targetDir: string; filterFileName: string; soundPackId: string | null; written: string[];
  renamedFilter: boolean; renamedSoundPack: boolean; errors: number;
}
interface HealResult {
  valid: boolean; patch: string; healedText: string; fixesApplied: string[]; healedBasetypes: string[];
  prunedBlocks: number; originalErrorCount: number; validation: Report;
}

const loc = (b: Bilingual | null | undefined) => (b ? (getLang() === 'en' ? b.en : b.zh) : '');
const kb = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

const GROUP_LABELS: Array<[string, string, string]> = [
  ['syntax', '語法與關鍵字', 'Syntax & keywords'],
  ['legacy', 'PoE1 殘留條件', 'PoE1 leftovers'],
  ['gamedata', '類別與基底', 'Classes & base types'],
  ['condition', '條件數值', 'Condition values'],
  ['style', '外觀樣式', 'Visual style'],
  ['sound', '音效', 'Sounds'],
  ['structure', '區塊順序與 Continue', 'Block order & Continue'],
];

const CVD_OPTIONS: Array<[string, string, string]> = [
  ['', '不特別處理', 'No adjustment'],
  ['true', '色盲友善（通用）', 'Colour-blind safe (general)'],
  ['deuteranopia', '綠色盲（Deuteranopia）', 'Deuteranopia (green-blind)'],
  ['protanopia', '紅色盲（Protanopia）', 'Protanopia (red-blind)'],
  ['tritanopia', '藍黃色盲（Tritanopia）', 'Tritanopia (blue-yellow)'],
];

type Mode = 'generate' | 'neversink' | 'mine';

function buildArg(b: ToolboxBuild) {
  const s = b.stats ?? {};
  return {
    className: b.className, ascendancyName: b.ascendancyName, level: b.level, mainSkill: b.mainSkill,
    equippedBases: b.equippedBases ?? [],
    armour: s.Armour, evasion: s.Evasion, energyShield: s.EnergyShield,
    fireResist: s.FireResist, coldResist: s.ColdResist, lightningResist: s.LightningResist, chaosResist: s.ChaosResist,
  };
}

async function copyText(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }
}

function saveText(text: string, fileName: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName.endsWith('.filter') ? fileName : `${fileName}.filter`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** <input type=file accept=.filter> read as UTF-8 text. */
function FilePick({ onText, label }: { onText: (text: string, name: string) => void; label?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  const [err, setErr] = useState<string>();
  return (
    <>
      <button type="button" className="ghost small" onClick={() => ref.current?.click()}>{label ?? t('選擇 .filter 檔…', 'Pick a .filter file…')}</button>
      <input
        ref={ref} type="file" accept=".filter,text/plain" hidden
        onChange={e => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          if (f.size > 4_000_000) { setErr(t('檔案太大（超過 4 MB）。', 'File too large (over 4 MB).')); return; }
          setErr(undefined);
          const r = new FileReader();
          r.onload = () => onText(String(r.result ?? ''), f.name);
          r.onerror = () => setErr(t('讀取檔案失敗。', 'Could not read the file.'));
          r.readAsText(f, 'utf-8');
        }}
      />
      {err && <span className="small neg">{err}</span>}
    </>
  );
}

function ValidationPill({ r }: { r: Report }) {
  if (r.errorCount === 0 && r.warningCount === 0) return <span className="tb-pill good">{t('檢查通過', 'Valid')}</span>;
  return (
    <>
      {r.errorCount > 0 && <span className="tb-pill bad">{t('{n} 個錯誤', '{n} errors', { n: r.errorCount })}</span>}
      {r.warningCount > 0 && <span className="tb-pill gold">{t('{n} 個警告', '{n} warnings', { n: r.warningCount })}</span>}
      {r.errorCount === 0 && <span className="tb-pill good">{t('可以載入', 'Loads fine')}</span>}
    </>
  );
}

// ======================================================================= main

export function FilterTab({ build }: { build?: ToolboxBuild }) {
  useLang();
  const [sub, setSub] = useState<'make' | 'check'>('make');
  const [presets, setPresets] = useState<Presets>();
  const [presetsErr, setPresetsErr] = useState<string>();
  useEffect(() => {
    brain<Presets>('filter.presets', {}).then(setPresets).catch(e => setPresetsErr(errMsg(e)));
  }, []);

  return (
    <div className="flt">
      <div className="tb-subtabs">
        <button className={sub === 'make' ? 'active' : ''} onClick={() => setSub('make')}>{t('產生', 'Generate')}</button>
        <button className={sub === 'check' ? 'active' : ''} onClick={() => setSub('check')}>{t('檢查與修復', 'Validate & heal')}</button>
      </div>
      <div hidden={sub !== 'make'}>
        {presetsErr && <div className="error">{presetsErr}</div>}
        {!presets && !presetsErr && <p className="tb-empty">{t('載入中…', 'Loading…')}</p>}
        {presets && <MakePanel presets={presets} build={build} />}
      </div>
      <div hidden={sub !== 'check'}><CheckPanel /></div>
    </div>
  );
}

// ======================================================================= 產生

function MakePanel({ presets, build }: { presets: Presets; build?: ToolboxBuild }) {
  const [mode, setMode] = useState<Mode>('generate');
  const [strictness, setStrictness] = useState('semi_strict');
  const [theme, setTheme] = useState('forbidden_abyss');
  const [look, setLook] = useState('');
  const [sound, setSound] = useState(''); // '' = auto, 'none', or a style id
  const [warm, setWarm] = useState(false);
  const [cvd, setCvd] = useState('');
  const [name, setName] = useState('');
  const [useBuild, setUseBuild] = useState(true);
  const [baseOnly, setBaseOnly] = useState(true);
  const [source, setSource] = useState('');
  const [sourceName, setSourceName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [res, setRes] = useState<MakeResult>();

  const restyle = mode !== 'generate';
  const canRun = !busy && (mode !== 'mine' || source.trim().length > 0);

  async function run() {
    setBusy(true);
    setError(undefined);
    try {
      const args: Record<string, unknown> = {
        mode: restyle ? 'restyle' : 'generate',
        strictness, theme: theme || undefined, look: look.trim() || undefined,
        cvdSafe: cvd === '' ? undefined : cvd === 'true' ? true : cvd,
        soundStyle: sound || undefined, warmNightMode: warm,
        filterName: name.trim() || undefined,
        build: build && useBuild ? buildArg(build) : undefined,
      };
      if (restyle) args.baseOnly = baseOnly;
      if (mode === 'mine') { args.sourceText = source; args.sourceName = sourceName || undefined; }
      setRes(await brain<MakeResult>('filter.make', args));
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <section className="tb-card">
        <h4>{t('來源', 'Source')}</h4>
        <div className="flt-seg" role="radiogroup">
          {([
            ['generate', '全新產生', 'Generate from scratch'],
            ['neversink', '以 NeverSink 為底換風格', 'Restyle NeverSink'],
            ['mine', '以我的過濾器為底', 'Restyle my filter'],
          ] as Array<[Mode, string, string]>).map(([id, zh, en]) => (
            <button key={id} role="radio" aria-checked={mode === id} className={mode === id ? 'active' : ''} onClick={() => { setMode(id); if (id === 'generate' && theme === 'none') setTheme('forbidden_abyss'); }}>{t(zh, en)}</button>
          ))}
        </div>
        {mode === 'neversink' && (
          <p className="faint small">{t('會從 GitHub 下載對應嚴格度的 NeverSink 過濾器，再套上你選的外觀與音效。需要網路連線。',
            "Downloads NeverSink's filter for the chosen strictness from GitHub, then applies your look and sounds. Needs an internet connection.")}</p>
        )}
        {mode === 'mine' && (
          <div className="flt-source">
            <div className="tb-row">
              <FilePick onText={(txt, n) => { setSource(txt); setSourceName(n); }} />
              {sourceName && <span className="small muted">{sourceName}</span>}
              {source && <span className="small faint">{t('{n} 行', '{n} lines', { n: source.split('\n').length })}</span>}
            </div>
            <textarea className="tb-textarea" placeholder={t('或直接貼上過濾器內容…', 'Or paste the filter text…')} value={source}
              onChange={e => { setSource(e.target.value); if (!e.target.value) setSourceName(''); }} spellCheck={false} />
          </div>
        )}
        {restyle && (
          <label className="flt-check">
            <input type="checkbox" checked={baseOnly} onChange={e => setBaseOnly(e.target.checked)} />
            {t('保留原本的顯示／隱藏規則，只換外觀與音效', 'Keep the base show / hide rules, only change the look and sounds')}
          </label>
        )}
      </section>

      <section className="tb-card">
        <h4>{t('嚴格度', 'Strictness')}</h4>
        <div className="flt-seg">
          {presets.strictnessTiers.map(s => (
            <button key={s.id} className={strictness === s.id ? 'active' : ''} onClick={() => setStrictness(s.id)}
              title={s.minCurrencyEx !== undefined ? t('通貨門檻 {c} ex、換界石 T{w} 以上', 'Currency ≥ {c} ex, waystones T{w}+', { c: s.minCurrencyEx, w: s.minEndgameWaystoneTier }) : undefined}>
              {loc(s.label)}
            </button>
          ))}
        </div>
        {mode === 'mine' && <p className="faint small">{t('以你的過濾器為底時，嚴格度只影響新加入的規則。', 'With your own filter as the base, strictness only affects the rules that get added.')}</p>}
      </section>

      <section className="tb-card">
        <h4>{t('外觀主題', 'Visual theme')}</h4>
        <div className="flt-themes">
          {restyle && (
            <button className={`flt-theme ${theme === 'none' ? 'active' : ''}`} onClick={() => setTheme('none')}>
              <span className="flt-plate flt-plate-keep">{t('原本配色', 'Original colours')}</span>
              <b>{t('保留原樣', 'Keep as is')}</b>
              <span className="faint small">{t('不改基底過濾器的顏色。', "Leave the base filter's colours alone.")}</span>
            </button>
          )}
          {presets.visualThemes.map(th => {
            const s = th.sPlusStyle;
            return (
              <button key={th.id} className={`flt-theme ${theme === th.id ? 'active' : ''}`} onClick={() => setTheme(th.id)}>
                <span className="flt-plate" style={{ color: s.textHex, borderColor: s.borderHex, background: s.backgroundHex }}
                  title={t('S+ 掉落樣式・對比 {r}:1', 'S+ drop style · contrast {r}:1', { r: s.contrastRatio.toFixed(1) })}>
                  {t('神聖石', 'Divine Orb')}
                </span>
                <b>{loc(th.name)}</b>
                <span className="faint small">{loc(th.description)}</span>
              </button>
            );
          })}
        </div>
        <label className="flt-field">
          <span>{t('想要的樣子', 'The look you want')}</span>
          <input className="tb-input" value={look} onChange={e => setLook(e.target.value)} maxLength={400}
            placeholder={t('例如：色盲友善、深夜模式、語音提示', 'e.g. colour-blind safe, night mode, voice callouts')} />
        </label>
        <p className="faint small">{t('用文字描述會在選定的主題上再調整；留空就照主題原樣。', 'A description tweaks the chosen theme further; leave it empty to use the theme as is.')}</p>
      </section>

      <section className="tb-card">
        <h4>{t('音效與其他', 'Sounds & more')}</h4>
        <div className="flt-form">
          <label className="flt-field">
            <span>{t('音效風格', 'Sound style')}</span>
            <select className="tb-input" value={sound} onChange={e => setSound(e.target.value)}>
              <option value="">{t('自動（依描述決定）', 'Auto (from the description)')}</option>
              <option value="none">{t('不要自訂音效', 'No custom sounds')}</option>
              {presets.soundStyles.map(s => <option key={s.id} value={s.id}>{loc(s.name)}</option>)}
            </select>
            {sound && sound !== 'none' && <span className="faint small">{loc(presets.soundStyles.find(s => s.id === sound)?.description)}</span>}
          </label>
          <label className="flt-field">
            <span>{t('色盲友善', 'Colour vision')}</span>
            <select className="tb-input" value={cvd} onChange={e => setCvd(e.target.value)}>
              {CVD_OPTIONS.map(([v, zh, en]) => <option key={v} value={v}>{t(zh, en)}</option>)}
            </select>
          </label>
          <label className="flt-field">
            <span>{t('過濾器名稱', 'Filter name')}</span>
            <input className="tb-input" value={name} onChange={e => setName(e.target.value)} maxLength={60}
              placeholder={restyle ? `Poe2Auto_NeverSink_${strictness}` : `Poe2Auto_${strictness}`} />
          </label>
        </div>
        <label className="flt-check">
          <input type="checkbox" checked={warm} onChange={e => setWarm(e.target.checked)} />
          {t('暖色深夜模式（音效較柔和、少刺耳高頻）', 'Warm night mode (softer sounds, fewer harsh highs)')}
        </label>
        {build && (
          <label className="flt-check">
            <input type="checkbox" checked={useBuild} onChange={e => setUseBuild(e.target.checked)} />
            {t('依目前配裝標示裝備基底', 'Highlight item bases for the current build')}
            <span className="faint small">{[build.ascendancyName || build.className, build.mainSkill].filter(Boolean).join('・')}</span>
          </label>
        )}
        <div className="tb-row flt-go">
          <button className="primary" disabled={!canRun} onClick={run}>
            {busy ? t('產生中…', 'Working…') : restyle ? t('換風格', 'Restyle') : t('產生過濾器', 'Generate filter')}
          </button>
          {mode === 'mine' && !source.trim() && <span className="faint small">{t('先貼上或選擇一個過濾器。', 'Paste or pick a filter first.')}</span>}
        </div>
        {error && <div className="error">{error}</div>}
      </section>

      {res && <ResultCard key={res.id} res={res} />}
    </>
  );
}

function ResultCard({ res }: { res: MakeResult }) {
  const [msg, setMsg] = useState<string>();
  const [err, setErr] = useState<string>();
  const [confirm, setConfirm] = useState<FolderInfo | null>(null);
  const [installing, setInstalling] = useState(false);
  const [installed, setInstalled] = useState<InstallResult>();
  const v = res.result.validation;
  const filterFile = res.files.find(f => f.name.toLowerCase().endsWith('.filter'));
  const soundFiles = res.files.filter(f => f !== filterFile);
  const soundDir = soundFiles.length ? soundFiles[0]!.name.split('/')[0] : null;

  async function act(fn: () => Promise<void>) {
    setErr(undefined);
    setMsg(undefined);
    try { await fn(); } catch (e) { setErr(errMsg(e)); }
  }
  const copy = () => act(async () => { await copyText(await brain<string>('filter.text', { id: res.id })); setMsg(t('已複製到剪貼簿。', 'Copied to the clipboard.')); });
  const save = () => act(async () => { saveText(await brain<string>('filter.text', { id: res.id }), res.result.filterName); });
  const openFolder = () => act(async () => { await brain('filter.openFolder', {}); });
  const askInstall = () => act(async () => { setInstalled(undefined); setConfirm(await brain<FolderInfo>('filter.folder', {})); });
  async function install() {
    setInstalling(true);
    await act(async () => {
      setInstalled(await brain<InstallResult>('filter.install', { id: res.id, name: res.result.filterName }));
      setConfirm(null);
    });
    setInstalling(false);
  }

  const cvd = res.cvdAudit;
  return (
    <>
      <section className="tb-card flt-result">
        <h4>{t('結果', 'Result')}</h4>
        <div className="flt-stats">
          <div><span className="faint small">{t('名稱', 'Name')}</span><b>{res.result.filterName}</b></div>
          <div><span className="faint small">{t('行數', 'Lines')}</span><b>{res.lines.toLocaleString()}</b></div>
          <div><span className="faint small">{t('大小', 'Size')}</span><b>{kb(res.bytes)}</b></div>
          <div><span className="faint small">{t('區塊', 'Blocks')}</span><b>{v.totalBlocks}</b><span className="faint small">{t('顯示 {s}・隱藏 {h}', 'show {s} · hide {h}', { s: v.showBlocks, h: v.hideBlocks })}</span></div>
          <div><span className="faint small">{t('檢查', 'Check')}</span><span className="tb-row"><ValidationPill r={v} /></span></div>
        </div>
        {(res.result.economyTieredItems > 0 || res.result.injectedOverrideBlocks > 0 || res.result.healedBasetypes.length > 0) && (
          <p className="small muted">
            {res.result.economyTieredItems > 0 && <>{t('依價值分級 {n} 種物品。', '{n} items tiered by value. ', { n: res.result.economyTieredItems })} </>}
            {res.result.injectedOverrideBlocks > 0 && <>{t('加入 {n} 個新區塊。', '{n} blocks added. ', { n: res.result.injectedOverrideBlocks })} </>}
            {res.result.healedBasetypes.length > 0 && <>{t('自動修正基底名稱 {n} 個。', '{n} base names fixed.', { n: res.result.healedBasetypes.length })}</>}
          </p>
        )}

        {cvd && (
          <div className="flt-cvd">
            <div className="tb-row">
              <b>{t('色盲檢查', 'Colour-blind check')}</b>
              <span className={`tb-pill ${cvd.cvdSafe ? 'good' : 'bad'}`}>{cvd.cvdSafe ? t('分得清楚', 'Distinguishable') : t('有些等級難分辨', 'Some tiers look alike')}</span>
            </div>
            <div className="flt-cvd-grid small">
              <span>{t('綠色盲 最小色差', 'Deuteranopia min ΔE')} <b>{cvd.minDeuteranopiaDeltaE.toFixed(1)}</b></span>
              <span>{t('紅色盲 最小色差', 'Protanopia min ΔE')} <b>{cvd.minProtanopiaDeltaE.toFixed(1)}</b></span>
              <span>{t('藍黃色盲 最小色差', 'Tritanopia min ΔE')} <b>{cvd.minTritanopiaDeltaE.toFixed(1)}</b></span>
              <span>{t('小地圖圖示形狀', 'Minimap icon shapes')} <b>{cvd.distinctMinimapShapeCount}</b></span>
            </div>
            {cvd.redGreenConflicts.length > 0 && <p className="small neg">{t('紅綠衝突：', 'Red / green clashes: ')}{cvd.redGreenConflicts.join(', ')}</p>}
            {cvd.duplicateMinimapShapes.length > 0 && <p className="small faint">{t('重複的圖示形狀：', 'Repeated icon shapes: ')}{cvd.duplicateMinimapShapes.join(', ')}</p>}
          </div>
        )}

        <div className="flt-files">
          <span className="faint small">{t('檔案', 'Files')}</span>
          {filterFile && <div className="flt-file"><code>{filterFile.name}</code><span className="faint small">{kb(filterFile.bytes)}</span></div>}
          {soundDir && (
            <div className="flt-file"><code>{soundDir}/</code>
              <span className="faint small">{t('{n} 個音效檔・{s}', '{n} sound files · {s}', { n: soundFiles.length, s: kb(soundFiles.reduce((a, f) => a + f.bytes, 0)) })}</span>
            </div>
          )}
        </div>

        <div className="tb-row flt-actions">
          <button className="primary small" onClick={askInstall} disabled={installing}>{t('安裝到遊戲', 'Install to game')}</button>
          <button className="ghost small" onClick={copy}>{t('複製內容', 'Copy text')}</button>
          <button className="ghost small" onClick={save}>{t('另存檔案', 'Save as file')}</button>
          <button className="ghost small" onClick={openFolder}>{t('開啟過濾器資料夾', 'Open filter folder')}</button>
          {msg && <span className="small ok">{msg}</span>}
        </div>
        {err && <div className="error">{err}</div>}

        {confirm && (
          <div className="flt-confirm">
            {confirm.dir && confirm.exists ? (
              <>
                <p>{t('將寫入以下資料夾（不會覆蓋任何現有檔案，同名時會自動改名）：', 'Will write into this folder (nothing is overwritten; clashing names are renamed):')}</p>
                <code className="flt-path">{confirm.dir}</code>
                <ul className="small">
                  {filterFile && <li><code>{filterFile.name}</code></li>}
                  {soundDir && <li><code>{soundDir}/</code> {t('（{n} 個音效檔）', '({n} sound files)', { n: soundFiles.length })}</li>}
                </ul>
                <div className="tb-row">
                  <button className="primary small" onClick={install} disabled={installing}>{installing ? t('安裝中…', 'Installing…') : t('確定安裝', 'Install')}</button>
                  <button className="ghost small" onClick={() => setConfirm(null)} disabled={installing}>{t('取消', 'Cancel')}</button>
                </div>
              </>
            ) : (
              <>
                <p className="neg">{t('找不到遊戲的過濾器資料夾，請先啟動過一次遊戲。', 'The game filter folder was not found. Start the game once first.')}</p>
                {confirm.dir && <code className="flt-path">{confirm.dir}</code>}
                <p className="small faint">{t('你也可以用「另存檔案」手動放到該資料夾。', 'You can also use “Save as file” and put it there yourself.')}</p>
                <button className="ghost small" onClick={() => setConfirm(null)}>{t('關閉', 'Close')}</button>
              </>
            )}
          </div>
        )}

        {installed && (
          <div className="flt-installed">
            <p><span className="tb-pill good">{t('已安裝', 'Installed')}</span> <code>{installed.filterFileName}</code></p>
            <p className="small">{t('進遊戲後到「選項 → 遊戲 → 物品過濾器」選擇它即可。', 'In game, pick it under Options → Game → Item Filter.')}</p>
            {installed.renamedFilter && <p className="small gold">{t('資料夾裡已有同名過濾器，所以改名為 {f}。', 'A filter with that name already existed, so it was saved as {f}.', { f: installed.filterFileName })}</p>}
            {installed.renamedSoundPack && installed.soundPackId && <p className="small gold">{t('音效資料夾已存在，改用 {d}。', 'The sound folder already existed; using {d} instead.', { d: installed.soundPackId })}</p>}
            {installed.errors > 0 && <p className="small neg">{t('安裝前的檢查仍有 {n} 個錯誤，遊戲可能無法載入。', 'The pre-install check still found {n} errors; the game may refuse it.', { n: installed.errors })}</p>}
            <p className="faint small">{t('共寫入 {n} 個檔案到 {d}', '{n} files written to {d}', { n: installed.written.length, d: installed.targetDir })}</p>
          </div>
        )}
      </section>

      {v.diagnostics.length > 0 && (
        <section className="tb-card">
          <h4>{t('檢查細節', 'Check details')}</h4>
          <Diagnostics groups={groupLocal(v)} />
        </section>
      )}

      {res.previewHtml ? (
        <section className="tb-card">
          <h4>{t('預覽', 'Preview')}</h4>
          <iframe className="flt-preview" sandbox="allow-scripts" srcDoc={res.previewHtml} title={t('過濾器預覽', 'Filter preview')} />
        </section>
      ) : (
        <p className="faint small">{t('保留原本配色時沒有預覽。', 'No preview when the original colours are kept.')}</p>
      )}
    </>
  );
}

function groupLocal(r: Report): Group[] {
  return GROUP_LABELS.map(([id, zh, en]) => ({ id, label: { zh, en }, diagnostics: r.diagnostics.filter(d => d.group === id) }));
}

// ======================================================================= diagnostics

const PER_GROUP = 150;

function Diagnostics({ groups }: { groups: Group[] }) {
  const [open, setOpen] = useState<Set<string>>(() => new Set(groups.filter(g => g.diagnostics.some(d => d.severity === 'error')).map(g => g.id)));
  const [all, setAll] = useState<Set<string>>(new Set());
  const toggle = (id: string) => setOpen(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  return (
    <div className="flt-groups">
      {groups.map(g => {
        const errs = g.diagnostics.filter(d => d.severity === 'error').length;
        const warns = g.diagnostics.length - errs;
        const isOpen = open.has(g.id) && g.diagnostics.length > 0;
        const shown = all.has(g.id) ? g.diagnostics : g.diagnostics.slice(0, PER_GROUP);
        return (
          <div key={g.id} className={`flt-group ${isOpen ? 'open' : ''}`}>
            <button className="flt-group-head" onClick={() => toggle(g.id)} disabled={!g.diagnostics.length}>
              <span className="flt-caret" aria-hidden>{g.diagnostics.length ? (isOpen ? '▾' : '▸') : '·'}</span>
              <b>{loc(g.label)}</b>
              <span className="flt-spacer" />
              {errs > 0 && <span className="tb-pill bad">{t('{n} 錯誤', '{n} errors', { n: errs })}</span>}
              {warns > 0 && <span className="tb-pill gold">{t('{n} 警告', '{n} warnings', { n: warns })}</span>}
              {!g.diagnostics.length && <span className="tb-pill good">{t('沒問題', 'OK')}</span>}
            </button>
            {isOpen && (
              <ul className="flt-diags">
                {shown.map((d, i) => (
                  <li key={i}>
                    <span className={`tb-pill ${d.severity === 'error' ? 'bad' : 'gold'}`}>{d.severity === 'error' ? t('錯誤', 'Error') : t('警告', 'Warning')}</span>
                    <span className="flt-line">{t('第 {n} 行', 'Line {n}', { n: d.line })}</span>
                    <span className="flt-msg">
                      {loc(d.message)}
                      {d.suggestion && <span className="flt-sugg">→ {loc(d.suggestion)}</span>}
                    </span>
                  </li>
                ))}
                {g.diagnostics.length > shown.length && (
                  <li><button className="link small" onClick={() => setAll(s => new Set(s).add(g.id))}>{t('顯示其餘 {n} 項', 'Show {n} more', { n: g.diagnostics.length - shown.length })}</button></li>
                )}
              </ul>
            )}
          </div>
        );
      })}
    </div>
  );
}

function ReportSummary({ r }: { r: Report }) {
  return (
    <div className="tb-row flt-summary">
      <ValidationPill r={r} />
      <span className="small muted">{t('{b} 個區塊（顯示 {s}・隱藏 {h}）', '{b} blocks (show {s} · hide {h})', { b: r.totalBlocks, s: r.showBlocks, h: r.hideBlocks })}</span>
      <span className="small faint">{t('依 {p} 版規則', 'Rules for patch {p}', { p: r.patch })}</span>
    </div>
  );
}

// ======================================================================= 檢查與修復

function CheckPanel() {
  const [text, setText] = useState('');
  const [fileName, setFileName] = useState('');
  const [busy, setBusy] = useState<'validate' | 'heal' | null>(null);
  const [error, setError] = useState<string>();
  const [checked, setChecked] = useState<{ report: Report; groups: Group[] }>();
  const [healed, setHealed] = useState<HealResult>();
  const [msg, setMsg] = useState<string>();

  async function run(kind: 'validate' | 'heal') {
    setBusy(kind);
    setError(undefined);
    setMsg(undefined);
    try {
      if (kind === 'validate') { setChecked(await brain<{ report: Report; groups: Group[] }>('filter.validate', { text })); setHealed(undefined); }
      else { setHealed(await brain<HealResult>('filter.heal', { text })); setChecked(undefined); }
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(null);
    }
  }

  const empty = !text.trim();
  return (
    <>
      <section className="tb-card">
        <h4>{t('過濾器內容', 'Filter text')}</h4>
        <p className="faint small">{t('貼上或選擇一個 .filter 檔，檢查它在目前版本能不能正常載入；修復會自動改正常見問題（舊版條件、改名的基底、錯誤的數值…）。',
          'Paste or pick a .filter file to check whether it loads in the current patch; healing fixes common problems (old conditions, renamed bases, bad values…).')}</p>
        <div className="tb-row">
          <FilePick onText={(txt, n) => { setText(txt); setFileName(n); setChecked(undefined); setHealed(undefined); }} />
          {fileName && <span className="small muted">{fileName}</span>}
          {text && <span className="small faint">{t('{n} 行', '{n} lines', { n: text.split('\n').length })}</span>}
        </div>
        <textarea className="tb-textarea flt-big" placeholder={t('在這裡貼上過濾器內容…', 'Paste the filter text here…')} value={text} spellCheck={false}
          onChange={e => { setText(e.target.value); if (!e.target.value) setFileName(''); }} />
        <div className="tb-row flt-go">
          <button className="primary" disabled={empty || !!busy} onClick={() => run('validate')}>{busy === 'validate' ? t('檢查中…', 'Checking…') : t('檢查', 'Validate')}</button>
          <button className="ghost small" disabled={empty || !!busy} onClick={() => run('heal')}>{busy === 'heal' ? t('修復中…', 'Healing…') : t('自動修復', 'Heal')}</button>
        </div>
        {error && <div className="error">{error}</div>}
      </section>

      {checked && (
        <section className="tb-card">
          <h4>{t('檢查結果', 'Validation')}</h4>
          <ReportSummary r={checked.report} />
          <Diagnostics key={checked.report.diagnostics.length} groups={checked.groups} />
        </section>
      )}

      {healed && (
        <>
          <section className="tb-card">
            <h4>{t('修復結果', 'Healing')}</h4>
            <p className="small muted">{t('原本 {a} 個錯誤，修復後 {b} 個。', '{a} errors before, {b} after.', { a: healed.originalErrorCount, b: healed.validation.errorCount })}</p>
            {healed.fixesApplied.length === 0 && healed.healedBasetypes.length === 0 && healed.prunedBlocks === 0
              ? <p className="tb-empty">{t('沒有需要修復的地方。', 'Nothing needed fixing.')}</p>
              : (
                <>
                  {healed.fixesApplied.length > 0 && (
                    <>
                      <h5 className="flt-h5">{t('套用的修正（{n}）', 'Fixes applied ({n})', { n: healed.fixesApplied.length })}</h5>
                      <ul className="flt-list small">{healed.fixesApplied.slice(0, 300).map((f, i) => <li key={i}>{f}</li>)}</ul>
                      {healed.fixesApplied.length > 300 && <p className="faint small">{t('…還有 {n} 項', '…and {n} more', { n: healed.fixesApplied.length - 300 })}</p>}
                    </>
                  )}
                  {healed.healedBasetypes.length > 0 && (
                    <>
                      <h5 className="flt-h5">{t('修正的基底名稱（{n}）', 'Base names fixed ({n})', { n: healed.healedBasetypes.length })}</h5>
                      <div className="flt-tags">{healed.healedBasetypes.map((b, i) => <code key={i}>{b}</code>)}</div>
                    </>
                  )}
                  {healed.prunedBlocks > 0 && <p className="small gold">{t('移除了 {n} 個無法修復的區塊。', '{n} unfixable blocks were removed.', { n: healed.prunedBlocks })}</p>}
                </>
              )}
            <div className="tb-row flt-actions">
              <button className="primary small" onClick={async () => { await copyText(healed.healedText); setMsg(t('已複製修復後內容。', 'Healed text copied.')); }}>{t('複製修復後內容', 'Copy healed text')}</button>
              <button className="ghost small" onClick={() => saveText(healed.healedText, fileName ? fileName.replace(/\.filter$/i, '') + '_healed' : 'healed')}>{t('另存檔案', 'Save as file')}</button>
              <button className="ghost small" onClick={() => { setText(healed.healedText); setFileName(fileName ? fileName.replace(/\.filter$/i, '') + '_healed.filter' : ''); setMsg(t('已放回上方編輯區。', 'Put back into the editor above.')); }}>{t('放回編輯區', 'Load into editor')}</button>
              {msg && <span className="small ok">{msg}</span>}
            </div>
          </section>
          <section className="tb-card">
            <h4>{t('修復後的檢查', 'Validation after healing')}</h4>
            <ReportSummary r={healed.validation} />
            <Diagnostics key={healed.healedText.length} groups={groupLocal(healed.validation)} />
          </section>
        </>
      )}
    </>
  );
}
