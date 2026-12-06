// Poe2Auto's own updates (GitHub Releases): a banner when a new version is out, and the
// version row with "check now" in the engine panel.
import { useEffect, useState } from 'react';
import type { AppUpdateStatus } from '../../../shared/types.ts';
import { t } from '../i18n.ts';

export function useAppUpdate(): AppUpdateStatus | undefined {
  const [s, setS] = useState<AppUpdateStatus>();
  useEffect(() => {
    const api = window.poe2auto;
    if (!api?.appUpdateStatus) return;
    void api.appUpdateStatus().then(r => { if (r.ok) setS(r.value); });
    return api.onAppUpdate(setS);
  }, []);
  return s;
}

const mb = (n?: number) => (n ? `${(n / 1024 / 1024).toFixed(0)} MB` : '');

export function AppUpdateBanner() {
  const s = useAppUpdate();
  const [hidden, setHidden] = useState<string>();
  const [error, setError] = useState<string>();
  const [notes, setNotes] = useState(false);
  if (!s || !s.latest || hidden === s.latest) return null;
  if (!['available', 'downloading', 'ready', 'installing'].includes(s.state) && !(s.state === 'error' && s.latest)) return null;
  const api = window.poe2auto!;
  const run = async (fn: () => Promise<{ ok: boolean; error?: string }>) => {
    setError(undefined);
    const r = await fn();
    if (!r.ok) setError(r.error);
  };
  const pct = s.progress ? Math.round((s.progress.done / Math.max(1, s.progress.total)) * 100) : 0;
  return (
    <div className="pob-source app-update">
      <b>{t('Poe2Auto 有新版本 {v}', 'Poe2Auto {v} is available', { v: s.latest })}</b>
      <span className="faint small">{t('目前 {v}', 'you have {v}', { v: s.current })}</span>
      {s.notes && <button className="link small" onClick={() => setNotes(n => !n)}>{notes ? t('收起更新內容', 'Hide notes') : t('更新內容', 'What’s new')}</button>}
      {s.state === 'downloading' && <span className="small">{t('下載中 {p}%', 'Downloading {p}%', { p: pct })}</span>}
      {s.state === 'installing' && <span className="small">{t('安裝中，程式會自動重新開啟…', 'Installing; the app restarts by itself…')}</span>}
      {s.state === 'error' && <span className="engine-error small">{t('更新失敗：', 'Update failed: ')}{s.error}</span>}
      {error && <span className="engine-error small">{error}</span>}
      {(s.state === 'available' || s.state === 'error') && (
        s.installed
          ? <button className="primary small app-update-download" onClick={() => void run(() => api.appUpdateDownload())}>{t('下載更新（{n}）', 'Download ({n})', { n: mb(s.size) })}</button>
          : <button className="primary small" onClick={() => void run(() => api.appUpdateDownload())}
              title={t('這份程式不是用安裝檔裝的，請到發行頁下載新的安裝檔', 'This copy was not installed with the installer; get the new installer from the release page')}>
              {t('前往下載頁', 'Open download page')}
            </button>
      )}
      {s.state === 'ready' && (
        <button className="primary small" onClick={() => void run(() => api.appUpdateInstall())}>{t('立即安裝並重新開啟', 'Install and restart')}</button>
      )}
      {s.state !== 'installing' && s.state !== 'downloading' && <button className="link small" onClick={() => setHidden(s.latest)}>{t('稍後', 'Later')}</button>}
      {notes && s.notes && <pre className="app-update-notes small">{s.notes}</pre>}
    </div>
  );
}

/** Version row for the engine panel. */
export function AppVersionRow() {
  const s = useAppUpdate();
  const [busy, setBusy] = useState(false);
  if (!s) return null;
  const text = s.state === 'checking' ? t('檢查中…', 'Checking…')
    : s.state === 'latest' ? t('已是最新版', 'Up to date')
      : s.latest && s.state !== 'error' ? t('有新版 {v}', '{v} available', { v: s.latest })
        : s.state === 'error' ? t('無法檢查', 'Could not check') : '';
  return (
    <div className="engine-row app-version">
      <b>Poe2Auto {s.current}</b>
      <span>
        <span className="faint small">{text} </span>
        <button className="link small" disabled={busy || s.state === 'checking'}
          onClick={async () => { setBusy(true); try { await window.poe2auto!.appUpdateCheck(); } finally { setBusy(false); } }}>
          {t('檢查程式更新', 'Check for app update')}
        </button>
      </span>
    </div>
  );
}
