import { useEffect, useRef, useState } from 'react';
import type { PlanExport, PlanMeta, SaveTarget } from '../../../shared/types.ts';
import { exportPlan, gamePlannerDir, savePlan, showInFolder } from '../api.ts';
import { t, tx } from '../i18n.ts';

type Status =
  | { kind: 'idle' }
  | { kind: 'saving' }
  | { kind: 'confirmOverwrite'; path: string }
  | { kind: 'saved'; path: string; target: SaveTarget }
  | { kind: 'error'; message: string };

/** Exports the analyzed build to the official PoE2 Build Planner format (*.build). */
export function ExportDialog({ code, mainSkill, onClose }: {
  code: string;
  mainSkill: number;
  onClose: () => void;
}) {
  const [meta, setMeta] = useState<PlanMeta>({ name: '', author: '', description: '' });
  const [preview, setPreview] = useState<PlanExport>();
  const [gameDir, setGameDir] = useState<string | null>();
  const [status, setStatus] = useState<Status>({ kind: 'idle' });
  const nameRef = useRef<HTMLInputElement>(null);

  // Initial preview with defaults (also gives us the default name).
  useEffect(() => {
    let alive = true;
    exportPlan({ code, mainSkill, meta: {} })
      .then(p => {
        if (!alive) return;
        setPreview(p);
        setMeta(m => ({ ...m, name: m.name || p.plan.name }));
        nameRef.current?.select();
      })
      .catch(e => alive && setStatus({ kind: 'error', message: (e as Error).message }));
    gamePlannerDir().then(d => alive && setGameDir(d)).catch(() => alive && setGameDir(null));
    return () => { alive = false; };
  }, [code, mainSkill]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  async function save(target: SaveTarget, overwrite = false) {
    setStatus({ kind: 'saving' });
    try {
      const { plan } = await exportPlan({ code, mainSkill, meta });
      const r = await savePlan(plan, target, overwrite);
      if (r.saved) setStatus({ kind: 'saved', path: r.path, target });
      else if (r.reason === 'exists') setStatus({ kind: 'confirmOverwrite', path: r.path });
      else setStatus({ kind: 'idle' });
    } catch (e) {
      setStatus({ kind: 'error', message: (e as Error).message });
    }
  }

  const busy = status.kind === 'saving' || !preview;
  const field = (key: keyof PlanMeta) => ({
    value: meta[key] ?? '',
    onChange: (e: { target: { value: string } }) => { setMeta(m => ({ ...m, [key]: e.target.value })); if (status.kind !== 'saving') setStatus({ kind: 'idle' }); },
  });

  return (
    <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="export-title">
        <header>
          <h3 id="export-title">{t('匯出到 PoE2 Build Planner', 'Export to PoE2 Build Planner')}</h3>
          <button className="icon" onClick={onClose} aria-label={t('關閉', 'Close')}>✕</button>
        </header>

        <p className="muted small">
          {tx(
            <>產生官方 <code>.build</code> 檔，遊戲內的 Build Planner、poe.ninja 與 Mobalytics 都使用這個格式。</>,
            <>Generates an official <code>.build</code> file, the format used by the in-game Build Planner, poe.ninja and Mobalytics.</>,
          )}
        </p>

        <div className="form">
          <label>{t('名稱', 'Name')}<input ref={nameRef} {...field('name')} maxLength={100} placeholder={t('Build 名稱', 'Build name')} /></label>
          <label>{t('作者', 'Author')}<input {...field('author')} maxLength={60} placeholder={t('（選填）', '(optional)')} /></label>
          <label>{t('說明', 'Description')}<textarea {...field('description')} rows={3} maxLength={2000} placeholder={t('（選填）會顯示在遊戲內的 build 說明', '(optional) Shown as the build description in game')} /></label>
        </div>

        {preview && (
          <div className="export-summary">
            <div><b>{preview.counts.passives}</b><span>{t('天賦點', 'Passives')}</span></div>
            <div><b>{preview.counts.skills}</b><span>{t('技能組', 'Skill sets')}</span></div>
            <div><b>{preview.counts.items}</b><span>{t('裝備提示', 'Item hints')}</span></div>
            <div><b>{preview.plan.ascendancy ?? '—'}</b><span>{t('昇華', 'Ascendancy')}</span></div>
          </div>
        )}

        {preview && preview.warnings.length > 0 && (
          <details className="export-warnings">
            <summary>{t('格式限制與略過的項目（{n}）', 'Format limits and skipped items ({n})', { n: preview.warnings.length })}</summary>
            <ul>{preview.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
          </details>
        )}

        {status.kind === 'error' && <div className="error">{status.message}</div>}

        {status.kind === 'confirmOverwrite' && (
          <div className="confirm">
            {t('遊戲資料夾裡已經有同名的檔案：', 'A file with the same name already exists in the game folder: ')}<code>{status.path}</code>
            <div className="row">
              <button className="primary" onClick={() => save('game', true)}>{t('覆蓋', 'Overwrite')}</button>
              <button className="ghost small" onClick={() => setStatus({ kind: 'idle' })}>{t('取消', 'Cancel')}</button>
            </div>
          </div>
        )}

        {status.kind === 'saved' && (
          <div className="success">
            {status.target === 'game'
              ? tx(<>已送進遊戲！在 PoE2 打開 Build Planner 就會看到「{meta.name}」。</>, <>Sent to the game! Open the Build Planner in PoE2 to find "{meta.name}".</>)
              : tx(<>已儲存。</>, <>Saved.</>)}
            <div className="path"><code>{status.path}</code></div>
            <button className="link" onClick={() => showInFolder(status.path)}>{t('在檔案總管中顯示', 'Show in file explorer')}</button>
          </div>
        )}

        <footer>
          <button className="ghost small" disabled={busy || !meta.name?.trim()} onClick={() => save('dialog')}>{t('另存新檔…', 'Save as…')}</button>
          <button
            className="primary"
            disabled={busy || !meta.name?.trim() || gameDir === null}
            title={gameDir === null ? t('找不到 PoE2 的文件資料夾，請先啟動過一次遊戲', 'PoE2 documents folder not found. Launch the game at least once first.') : gameDir ?? ''}
            onClick={() => save('game')}
          >
            {status.kind === 'saving' ? t('匯出中…', 'Exporting…') : t('送進遊戲', 'Send to game')}
          </button>
        </footer>
        {gameDir === null && <p className="muted small">{t('找不到 PoE2 的文件資料夾，只能使用「另存新檔」。', 'PoE2 documents folder not found; only "Save as" is available.')}</p>}
      </div>
    </div>
  );
}
