// 「做裝」:導覽唯一的做裝入口,合併原「做裝指南」(依目前配裝)與工具箱「做裝求解」(自己指定基底與詞綴)。
// 兩邊內容原封不動沿用(CraftPanel / CraftTab),只是放進同一頁的兩個子分頁。
// 沒有載入配裝時只有「做裝求解」可用(它不需要配裝)。
import { useState } from 'react';
import type { BuildGoal } from '../../../shared/types.ts';
import { t, useLang } from '../i18n.ts';
import { CraftPanel } from './Craft.tsx';
import { CraftTab } from './toolbox/CraftTab.tsx';
import { CurrencyPicker, CurrencyProvider } from './toolbox/currency.tsx';
import type { ToolboxBuild } from './toolbox/types.ts';

export function CraftPage({ code, mainSkill, goal, build }: {
  /** 已載入配裝才有;沒有時只顯示做裝求解。 */
  code?: string; mainSkill?: number; goal?: BuildGoal; build?: ToolboxBuild;
}) {
  useLang();
  const hasBuild = !!code;
  const [sub, setSub] = useState<'guide' | 'solver'>(hasBuild ? 'guide' : 'solver');
  const active = hasBuild ? sub : 'solver';
  return (
    <div className="craft-page">
      <div className="tb-subtabs craft-page-tabs" role="tablist">
        <button role="tab" className={`craft-sub-guide ${active === 'guide' ? 'active' : ''}`} disabled={!hasBuild}
          title={hasBuild ? undefined : t('載入配裝後才能用', 'Load a build to use this')} onClick={() => setSub('guide')}>
          {t('依這個配裝做裝', 'Craft for this build')}{!hasBuild && ' 🔒'}
        </button>
        <button role="tab" className={`craft-sub-solver ${active === 'solver' ? 'active' : ''}`} onClick={() => setSub('solver')}>
          {t('做裝求解', 'Craft solver')}
        </button>
      </div>
      {hasBuild && <div hidden={active !== 'guide'}><CraftPanel code={code} mainSkill={mainSkill} goal={goal} /></div>}
      <div hidden={active !== 'solver'}>
        <CurrencyProvider>
          <CurrencyPicker />
          <CraftTab build={build} />
        </CurrencyProvider>
      </div>
    </div>
  );
}
