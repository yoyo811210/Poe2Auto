// Header badge for the game-data engine (PoB version) with the update controls.
import { useEffect, useRef, useState } from 'react';
import type { EngineStatus } from '../../../shared/types.ts';
import { t } from '../i18n.ts';
import { AppVersionRow } from './AppUpdate.tsx';

function useEngineStatus(): EngineStatus | undefined {
  const [s, setS] = useState<EngineStatus>();
  useEffect(() => {
    const api = window.poe2auto;
    if (!api?.engineStatus) return;
    void api.engineStatus().then(r => { if (r.ok) setS(r.value); });
    return api.onEngineStatus(setS);
  }, []);
  return s;
}

const DOT_ICON: Record<string, string> = { ok: '✔', busy: 'ⓘ', bad: '✖', new: 'ⓘ' };
const busyStates =new Set<EngineStatus['state']>(['checking', 'downloading', 'testing']);

function when(ms?: number): string {
  if (!ms) return t('從未', 'never');
  return new Date(ms).toLocaleString(document.documentElement.lang || undefined, { dateStyle: 'short', timeStyle: 'short' });
}

function stateText(s: EngineStatus): string {
  switch (s.state) {
    case 'checking': return t('檢查更新中…', 'Checking for updates…');
    case 'downloading': return s.progress
      ? t('下載 PoB {v}：{d}/{n}', 'Downloading PoB {v}: {d}/{n}', { v: s.latest, d: s.progress.done, n: s.progress.total })
      : t('下載中…', 'Downloading…');
    case 'testing': return t('測試新版 PoB {v}…', 'Testing PoB {v}…', { v: s.latest });
    case 'updated': return t('已更新到 PoB {v}，之後的計算都用新資料', 'Updated to PoB {v}; calculations now use the new data', { v: s.version });
    case 'latest': return t('已是最新版', 'Up to date');
    case 'failed': return t('更新失敗，繼續使用目前版本', 'Update failed; still using the current version');
    default: return s.auto ? t('會自動檢查更新', 'Checks for updates automatically') : t('自動更新已關閉', 'Automatic updates are off');
  }
}

export function EngineBadge() {
  const s = useEngineStatus();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string>();
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, [open]);

  if (!s) return null;
  const api = window.poe2auto!;
  const busy = busyStates.has(s.state);
  const act = async (fn: () => Promise<{ ok: boolean; error?: string }>) => {
    setError(undefined);
    const r = await fn();
    if (!r.ok) setError(r.error);
  };
  const dot = busy ? 'busy' : s.state === 'failed' ? 'bad' : s.state === 'updated' ? 'new' : 'ok';

  return (
    <div className="engine" ref={ref}>
      <button className="engine-badge" onClick={() => setOpen(o => !o)} aria-expanded={open}
        title={t('遊戲資料（Path of Building）版本與更新', 'Game data (Path of Building) version and updates')}>
        <span className={`engine-dot ${dot}`} aria-hidden="true">{DOT_ICON[dot]}</span>
        PoB {s.version}
        {busy && s.state === 'downloading' && s.progress ? ` · ${Math.round((s.progress.done / Math.max(1, s.progress.total)) * 100)}%` : ''}
      </button>
      {open && (
        <div className="engine-panel">
          <AppVersionRow />
          <div className="engine-row"><b>{t('遊戲資料版本', 'Game data version')}</b><span>PoB {s.version}{s.usingUpdate ? t('（已更新）', ' (updated)') : t('（內建）', ' (bundled)')}</span></div>
          {s.latest && <div className="engine-row"><span className="muted">{t('GitHub 最新版', 'Newest on GitHub')}</span><span>{s.latest}</span></div>}
          <div className="engine-row"><span className="muted">{t('上次檢查', 'Last checked')}</span><span>{when(s.lastCheck)}</span></div>
          {s.art && <div className="engine-row"><span className="muted">{t('物品圖示資料', 'Item art data')}</span><span>{s.art.generated}</span></div>}
          <p className={`engine-state ${s.state}`}>{stateText(s)}</p>
          {s.error && <p className="engine-error small">{s.error}</p>}
          {error && <p className="engine-error small">{error}</p>}
          <label className="engine-auto small">
            <input type="checkbox" checked={s.auto} onChange={e => void act(() => api.setAutoUpdate(e.target.checked))} />
            {t('自動檢查並套用新版（每 6 小時）', 'Check and apply new versions automatically (every 6 hours)')}
          </label>
          <div className="engine-actions">
            <button className="ghost small" disabled={busy} onClick={() => void act(() => api.checkUpdates())}>
              {busy ? t('處理中…', 'Working…') : t('立即檢查', 'Check now')}
            </button>
            {s.usingUpdate && (
              <button className="link small" disabled={busy} onClick={() => void act(() => api.useBundledEngine())}>
                {t('改回內建版本 {v}', 'Go back to bundled {v}', { v: s.bundledVersion })}
              </button>
            )}
          </div>
          <p className="faint small">
            {t('新版會先用範例配裝自我測試，通過才會換上；失敗會自動退回。資料來源：Path of Building 的 GitHub 發行版、RePoE2。',
              'A new version is self-tested on a sample build before it is used, and rolled back if anything fails. Sources: Path of Building releases on GitHub, RePoE2.')}
          </p>
        </div>
      )}
    </div>
  );
}
