// Builds saved by Path of Building (PoE2) on this computer: pick one to analyse it, no code copying.
// The app only reads PoB's save folders.
import { useEffect, useMemo, useState } from 'react';
import type { PobBuildEntry, PobBuildList } from '../../../shared/types.ts';
import { Portrait } from './Portrait.tsx';
import { t } from '../i18n.ts';
import { classLabel } from '../names.ts';

function ago(iso: string): string {
  const mins = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  if (mins < 60) return t('{n} 分鐘前', '{n} min ago', { n: mins });
  const h = Math.round(mins / 60);
  if (h < 48) return t('{n} 小時前', '{n} h ago', { n: h });
  return new Date(iso).toLocaleDateString();
}

/** List of PoB saves with search; calls onPick with the build code. */
export function PobBuildList({ onPick, busy, compact }: { onPick: (code: string, name: string, file: string) => void; busy?: boolean; compact?: boolean }) {
  const [data, setData] = useState<PobBuildList>();
  const [error, setError] = useState<string>();
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState<string>();

  const refresh = async () => {
    const r = await window.poe2auto?.pobBuilds();
    if (!r) return;
    if (r.ok) { setData(r.value); setError(undefined); } else setError(r.error);
  };
  useEffect(() => {
    void refresh();
    // PoB saved a build (e.g. a character it just imported): refresh the list.
    return window.poe2auto?.onPobBuildsChanged(() => { void refresh(); });
  }, []);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const all = data?.builds ?? [];
    const hit = q ? all.filter(b => `${b.folder}/${b.name} ${b.className ?? ''} ${b.ascendancy ?? ''}`.toLowerCase().includes(q)) : all;
    return compact ? hit.slice(0, 8) : hit;
  }, [data, query, compact]);

  const pick = async (b: PobBuildEntry) => {
    setLoading(b.file);
    const r = await window.poe2auto!.loadPobBuild(b.file);
    setLoading(undefined);
    if (r.ok) onPick(r.value, b.name, b.file); else setError(r.error);
  };
  const addFolder = async () => { const r = await window.poe2auto!.addPobFolder(); if (r.ok && r.value) await refresh(); };
  const removeFolder = async (p: string) => { await window.poe2auto!.removePobFolder(p); await refresh(); };

  if (!window.poe2auto) return null;
  const found = data?.folders.filter(f => f.exists) ?? [];
  return (
    <div className="pob-builds">
      {error && <div className="error">{error}</div>}
      {data && data.builds.length === 0 && (
        <p className="muted small">
          {found.length === 0
            ? t('找不到 Path of Building (PoE2) 的存檔資料夾。如果 PoB 的存檔在別的位置，按「加入資料夾」選擇它。', 'No Path of Building (PoE2) save folder was found. If PoB saves somewhere else, use "Add folder".')
            : t('PoB 存檔資料夾裡沒有 PoE2 的配裝。', 'The PoB save folder has no PoE2 builds.')}
        </p>
      )}
      {data && data.builds.length > 0 && (
        <>
          {!compact && <input type="search" className="pob-search" value={query} onChange={e => setQuery(e.target.value)} placeholder={t('搜尋配裝名稱、職業', 'Search name or class')} />}
          <ul className="pob-list">
            {shown.map(b => (
              <li key={b.file}>
                <button disabled={busy || !!loading} onClick={() => void pick(b)} title={b.file}>
                  <Portrait ascendancy={b.ascendancy} cls={b.className} size={32} />
                  <span className="pob-name">{b.folder && <span className="faint">{b.folder}/</span>}{b.name}</span>
                  <span className="muted small">
                    {[classLabel(b.ascendancy ?? b.className), b.level && t('等級 {n}', 'Lv {n}', { n: b.level })].filter(Boolean).join(' · ')}
                  </span>
                  <span className="faint small">{loading === b.file ? t('讀取中…', 'Loading…') : ago(b.modified)}</span>
                </button>
              </li>
            ))}
          </ul>
          {compact && data.builds.length > shown.length && <p className="faint small">{t('還有 {n} 個，請按上方「PoB 存檔」看全部。', '{n} more — use "PoB saves" at the top to see all.', { n: data.builds.length - shown.length })}</p>}
        </>
      )}
      {!compact && data && (
        <div className="pob-folders small">
          {data.folders.map(f => (
            <div key={f.path} className={f.exists ? '' : 'faint'}>
              {f.source === 'user' ? t('自訂', 'Added') : f.source === 'pob-settings' ? t('PoB 設定', 'PoB setting') : t('預設', 'Default')}{t('：', ': ')}<code>{f.path}</code>
              {!f.exists && t('（不存在）', ' (not found)')}
              {f.source === 'user' && <button className="link small" onClick={() => void removeFolder(f.path)}>{t('移除', 'Remove')}</button>}
            </div>
          ))}
          <button className="ghost small" onClick={() => void addFolder()}>{t('加入資料夾', 'Add folder')}</button>
          <span className="faint">{t('只會讀取這些資料夾裡的 .xml 存檔，不會修改。', 'Only .xml saves in these folders are read, never changed.')}</span>
        </div>
      )}
    </div>
  );
}

/** How to get your in-game character: PoB's own "Authorize with Path of Exile" import, then save. */
export function PobCharacterHelp({ open: initiallyOpen = false }: { open?: boolean }) {
  const [open, setOpen] = useState(initiallyOpen);
  const [note, setNote] = useState<string>();
  const launch = async () => {
    const r = await window.poe2auto?.openPobApp();
    if (r?.ok) setNote(r.value === 'launched'
      ? t('已開啟 Path of Building。', 'Path of Building is starting.')
      : t('這台電腦沒找到 Path of Building (PoE2)，已開啟官方下載頁。', 'Path of Building (PoE2) was not found, so its download page was opened.'));
  };
  if (!window.poe2auto) return null;
  return (
    <div className="pob-help">
      <button className="link small" onClick={() => setOpen(!open)}>
        {open ? '▾ ' : '▸ '}{t('讀取遊戲角色（透過 PoB 授權）', 'Load your in-game character (via PoB)')}
      </button>
      {open && (
        <>
          <ol className="small">
            <li>{t('在 PoB 按左上角「Import/Export Build」。', 'In PoB, click "Import/Export Build" (top left).')}</li>
            <li>{t('在「Character import」按「Authorize with Path of Exile」，在瀏覽器登入官方網站並同意（登入由 PoB 和 GGG 處理，Poe2Auto 不經手帳號）。', 'Under "Character import", click "Authorize with Path of Exile" and approve it in the browser (PoB and GGG handle the login; Poe2Auto never sees your account).')}</li>
            <li>{t('選伺服器按「Start」，選聯盟和角色，再按「Passive Tree and Jewels」和「Items and Skills」。', 'Pick the realm, press "Start", choose league and character, then click "Passive Tree and Jewels" and "Items and Skills".')}</li>
            <li>{t('按 Ctrl+S 存檔（第一次要取名字）。', 'Press Ctrl+S to save (name it the first time).')}</li>
            <li>{t('存檔會自動出現在下面的清單。之後在 PoB 重新匯入角色再存檔，Poe2Auto 會自動重新分析。', 'The save appears in the list below by itself. Re-import and save in PoB later and Poe2Auto re-analyses automatically.')}</li>
          </ol>
          <p className="small">{t('不想開 PoB 也可以：按上方「poe2db 角色」，在 poe2db 登入（國際服或台服）、選角色、按「Copy to Clipboard」，回到這裡會自動偵測分享碼。', 'Without PoB: click "poe2db character" at the top, log in on poe2db (international or Taiwan), pick a character and click "Copy to Clipboard"; back here the code is picked up.')}</p>
          <button className="ghost small" onClick={() => void launch()}>{t('開啟 Path of Building', 'Open Path of Building')}</button>
          {note && <span className="faint small"> {note}</span>}
        </>
      )}
    </div>
  );
}

export function PobBuildsDialog({ onPick, onClose, busy }: { onPick: (code: string, name: string, file: string) => void; onClose: () => void; busy?: boolean }) {
  return (
    <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal pob-modal" role="dialog" aria-modal="true" aria-labelledby="pob-title">
        <header>
          <h3 id="pob-title">{t('從 Path of Building 存檔開啟', 'Open a Path of Building save')}</h3>
          <button className="icon" onClick={onClose} aria-label={t('關閉', 'Close')}>✕</button>
        </header>
        <PobCharacterHelp />
        <PobBuildList onPick={(c, n, f) => { onPick(c, n, f); onClose(); }} busy={busy} />
      </div>
    </div>
  );
}
