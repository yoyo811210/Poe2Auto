// ⚙ 工具設定(P2-0):右側滑出 360px 面板,外觀 / 說明 / 關於三區。
// 和左側導覽的「戰鬥設定」是兩件事(那個管戰鬥條件),標題旁小字提醒。
import { useEffect } from 'react';
import { t } from '../i18n.ts';
import { setShowRecent, setTheme, useShowRecent, useTheme, type Theme } from '../prefs.ts';
import { useAppUpdate } from './AppUpdate.tsx';
import { toast } from './Toast.tsx';

const THEMES: Array<{ id: Theme; zh: string; en: string }> = [
  { id: 'dark', zh: '暗色(預設)', en: 'Dark (default)' },
  { id: 'contrast', zh: '高對比', en: 'High contrast' },
];

export function ToolSettings({ onClose, onReplayTour, onAbout }: { onClose: () => void; onReplayTour: () => void; onAbout: () => void }) {
  const theme = useTheme();
  const showRecent = useShowRecent();
  const upd = useAppUpdate();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const pick = (id: Theme) => {
    if (id === theme) return;
    setTheme(id);
    toast(id === 'contrast' ? t('已切換為高對比 ✔', 'Switched to high contrast ✔') : t('已切換為暗色 ✔', 'Switched to dark ✔'));
  };
  const version = upd?.current ?? window.poe2auto?.appVersion ?? '';
  return (
    <>
      {/* 遮罩從頂列下緣開始,不蓋住頂列;點外面關閉 */}
      <div className="drawer-backdrop" onMouseDown={onClose} />
      <aside className="drawer" role="dialog" aria-modal="true" aria-labelledby="tool-settings-title">
        <header>
          <div>
            <h3 id="tool-settings-title">{t('工具設定', 'Tool settings')}</h3>
            <div className="faint small">{t('戰鬥條件請到左側「戰鬥設定」', 'For combat conditions use “Combat settings” on the left')}</div>
          </div>
          <button className="icon" onClick={onClose} aria-label={t('關閉', 'Close')}>✕</button>
        </header>

        <section className="drawer-sec">
          <h4>{t('外觀', 'Appearance')}</h4>
          <div className="theme-cards" role="radiogroup" aria-label={t('主題', 'Theme')}>
            {THEMES.map(th => (
              <button key={th.id} type="button" role="radio" aria-checked={theme === th.id} className={`theme-card theme-${th.id} ${theme === th.id ? 'on' : ''}`} onClick={() => pick(th.id)}>
                <span className="theme-swatch" aria-hidden><i /><i /><i /></span>
                <span>{theme === th.id ? '✔ ' : ''}{t(th.zh, th.en)}</span>
              </button>
            ))}
          </div>
          <p className="faint small">{t('只改顏色，不會改變任何功能或資料。', 'Colours only; no feature or data changes.')}</p>
          <label className="drawer-check">
            <input type="checkbox" checked={showRecent} onChange={e => { setShowRecent(e.target.checked); toast(t('已儲存 ✔', 'Saved ✔')); }} />
            <span>{t('在左側顯示最近用過的 3 個頁面', 'Show the 3 most recent pages on the left')}</span>
          </label>
        </section>

        <section className="drawer-sec">
          <h4>{t('說明', 'Help')}</h4>
          <button className="ghost" onClick={() => { onClose(); onReplayTour(); }}>{t('重新看一次導覽', 'Replay the tour')}</button>
        </section>

        <section className="drawer-sec">
          <h4>{t('關於', 'About')}</h4>
          <p className="small">Poe2Auto {version}</p>
          <button className="link small" onClick={() => { onClose(); onAbout(); }}>{t('關於、授權與隱私', 'About, licences & privacy')}</button>
        </section>
      </aside>
    </>
  );
}
