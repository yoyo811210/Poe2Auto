// 工具箱: offline / market tools that don't need a build loaded (knowledge base, waystone / tablet /
// relic regexes, loot filter workshop…). When a build is analysed, its numbers are passed in so the
// tools can tailor their output.
// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
import { Icon, type IconName } from '../Icons.tsx';
import { useEffect, useState } from 'react';
import { t, useLang } from '../../i18n.ts';
import { KnowledgeTab } from './KnowledgeTab.tsx';
import { RegexTab } from './RegexTab.tsx';
import { FilterTab } from './FilterTab.tsx';
import { CraftTab } from './CraftTab.tsx';
import { EconTab } from './EconTab.tsx';
import type { ToolboxBuild } from './types.ts';
import { CurrencyPicker, CurrencyProvider } from './currency.tsx';
import './toolbox.css';

export type ToolboxTab = 'kb' | 'regex' | 'craft' | 'econ' | 'filter';

const TABS: Array<{ id: ToolboxTab; icon: IconName; zh: string; en: string; hint: [string, string] }> = [
  { id: 'kb', icon: 'kb', zh: '知識庫', en: 'Knowledge', hint: ['機制、寶石、傳奇、基底、昇華、天梯', 'Mechanics, gems, uniques, bases, ascendancies, ladder'] },
  { id: 'regex', icon: 'regex', zh: '正則・碑牌・聖物', en: 'Regex · Tablets · Relics', hint: ['倉庫搜尋正則、換界石避雷、碑牌規劃、聖物祭壇排版', 'Stash regexes, waystone safety, tablet plans, relic altar packing'] },
  { id: 'craft', icon: 'solver', zh: '做裝求解', en: 'Craft solver', hint: ['最佳做裝步驟、成本分位數、手上這件下一步、利潤掃描', 'Optimal crafting policy, cost percentiles, next step for your item, profit scan'] },
  { id: 'econ', icon: 'prices', zh: '物價與搬磚', en: 'Prices & flipping', hint: ['通貨物價、市場掃描、首領期望值、刷圖策略、套利、物品估價與倉庫分類', 'Currency prices, market scan, boss EV, farming, arbitrage, price check and stash triage'] },
  { id: 'filter', icon: 'filter', zh: '過濾器工坊', en: 'Filter workshop', hint: ['產生、換風格、檢查、修復並安裝物品過濾器', 'Generate, restyle, validate, heal and install loot filters'] },
];

export function ToolboxDialog({ onClose, build, initial = 'kb' }: { onClose: () => void; build?: ToolboxBuild; initial?: ToolboxTab }) {
  useLang();
  const [tab, setTab] = useState<ToolboxTab>(initial);
  // Tabs keep their state while you switch between them.
  const [seen, setSeen] = useState<Set<ToolboxTab>>(() => new Set([initial]));
  useEffect(() => { setSeen(s => (s.has(tab) ? s : new Set(s).add(tab))); }, [tab]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <CurrencyProvider>
    <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal toolbox" role="dialog" aria-label={t('工具箱', 'Toolbox')}>
        <header>
          <h3>{t('工具箱', 'Toolbox')}</h3>
          <button className="icon" onClick={onClose} aria-label={t('關閉', 'Close')}>✕</button>
        </header>
        <nav className="tb-tabs">
          {TABS.map(x => (
            <button key={x.id} className={`tb-tab ${tab === x.id ? 'active' : ''}`} onClick={() => setTab(x.id)} title={t(...x.hint)}>
              <span className="tb-tab-icon" aria-hidden><Icon name={x.icon} /></span>{t(x.zh, x.en)}
            </button>
          ))}
        </nav>
        <CurrencyPicker />
        <div className="tb-body">
          {seen.has('kb') && <div hidden={tab !== 'kb'}><KnowledgeTab /></div>}
          {seen.has('regex') && <div hidden={tab !== 'regex'}><RegexTab build={build} /></div>}
          {seen.has('craft') && <div hidden={tab !== 'craft'}><CraftTab build={build} /></div>}
          {seen.has('econ') && <div hidden={tab !== 'econ'}><EconTab build={build} /></div>}
          {seen.has('filter') && <div hidden={tab !== 'filter'}><FilterTab build={build} /></div>}
        </div>
        <p className="faint small tb-credit">{t('資料與演算法移植自 poe2brain（lifan-builds，GPL-3.0）。', 'Data and algorithms ported from poe2brain by lifan-builds (GPL-3.0).')}</p>
      </div>
    </div>
    </CurrencyProvider>
  );
}
