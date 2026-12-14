// 第一次使用的導覽(P2-1):半透明遮罩 + 框出對象 + 一句話,共 3 步,可略過。
import { useEffect, useLayoutEffect, useState } from 'react';
import { t } from '../i18n.ts';

const STEPS: Array<{ sel: string; zh: string; en: string; missingZh: string; missingEn: string }> = [
  { sel: '.source-menu', zh: '「來源▾」:匯入 .build、PoB 存檔、poe2db 角色、流派庫，都從這裡開始。', en: '“Source ▾”: import a .build, a PoB save, a poe2db character or a library build from here.',
    missingZh: '', missingEn: '' },
  { sel: '.side-nav', zh: '左側導覽:所有頁面都在這裡。看不到舊功能？展開最下面的「更多」。', en: 'The left menu holds every page. Missing an old feature? Open “More” at the bottom.',
    missingZh: '', missingEn: '' },
  { sel: '.more-menu', zh: '「⋯ 更多」:匯出 .build、置頂攻略、poe.ninja 同類配裝。', en: '“⋯ More”: export .build, overlay guide, similar builds on poe.ninja.',
    missingZh: '載入配裝後，角色列右側會出現「⋯ 更多」:匯出 .build、置頂攻略、poe.ninja 同類配裝。', missingEn: 'After you load a build, “⋯ More” appears on the character row: export .build, overlay guide, poe.ninja.' },
];

export function Tour({ onDone }: { onDone: () => void }) {
  const [step, setStep] = useState(0);
  const [rect, setRect] = useState<DOMRect | undefined>();
  const s = STEPS[step];
  useLayoutEffect(() => {
    const measure = () => {
      const el = document.querySelector(s.sel);
      const r = el?.getBoundingClientRect();
      setRect(r && r.width > 0 && r.height > 0 ? r : undefined);
    };
    document.querySelector(s.sel)?.scrollIntoView({ block: 'nearest' });
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [step, s.sel]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onDone(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onDone]);
  const last = step === STEPS.length - 1;
  const pad = 6;
  // 說明卡放在對象下方;下方放不下(或沒有對象)就置中。
  const card: React.CSSProperties = rect && rect.bottom + 180 < window.innerHeight
    ? { top: rect.bottom + pad + 8, left: Math.max(8, Math.min(rect.left, window.innerWidth - 340)) }
    : rect && rect.top > 200 ? { top: Math.max(8, rect.top - 190), left: Math.max(8, Math.min(rect.left, window.innerWidth - 340)) }
    : { top: '40%', left: 'calc(50% - 160px)' };
  return (
    <div className="tour" role="dialog" aria-modal="true" aria-labelledby="tour-title">
      {rect
        ? <div className="tour-hole" style={{ top: rect.top - pad, left: rect.left - pad, width: rect.width + pad * 2, height: rect.height + pad * 2 }} />
        : <div className="tour-dim" />}
      <div className="tour-card" style={card}>
        <div className="faint small" id="tour-title">{t('介面有調整，3 步看完', 'The layout changed — 3 quick steps')} · {step + 1}/{STEPS.length}</div>
        <p>{rect ? t(s.zh, s.en) : t(s.missingZh || s.zh, s.missingEn || s.en)}</p>
        <div className="tour-actions">
          <button className="link small tour-skip" onClick={onDone}>{t('略過', 'Skip')}</button>
          <button className="primary tour-next" onClick={() => (last ? onDone() : setStep(step + 1))}>{last ? t('完成', 'Done') : t('下一步', 'Next')}</button>
        </div>
      </div>
    </div>
  );
}
