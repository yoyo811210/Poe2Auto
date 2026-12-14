import { useState } from 'react';
import type { AnalyzeResult } from '../../../shared/types.ts';
import { PobText } from '../pobText.tsx';
import { sourceKeyFor } from './DetailPanel.tsx';
import { t } from '../i18n.ts';
import { statLabel } from '../statLabels.ts';
import { firstRows, STAT_PREVIEW_ROWS } from '../format.ts';

/** PoB's own sidebar list, row for row. Rows with a breakdown or mod sources are clickable. */
export function StatList({ result, selected, onSelect }: {
  result: AnalyzeResult;
  selected?: string;
  onSelect: (key: string) => void;
}) {
  const [all, setAll] = useState(false);
  const rows = all ? result.sidebar : firstRows(result.sidebar, STAT_PREVIEW_ROWS);
  const hidden = result.sidebar.filter(r => !('sep' in r)).length - rows.filter(r => !('sep' in r)).length;
  return (
    <div className="panel statlist">
      <h3>{t('屬性', 'Stats')}</h3>
      <ul>
        {rows.map((row, i) => {
          if ('sep' in row) return <li key={i} className="sep" />;
          if ('note' in row) return <li key={i} className="note"><PobText text={statLabel(row.label)} /></li>;
          const key = row.key;
          const clickable = !!key && (!!result.breakdowns[key] || !!result.sources[sourceKeyFor(key) ?? '']);
          return (
            <li key={i}>
              <button
                className={`stat-row ${clickable ? 'clickable' : ''} ${key && key === selected ? 'active' : ''}`}
                disabled={!clickable}
                onClick={() => key && onSelect(key)}
              >
                <span className="stat-label"><PobText text={statLabel(row.label)} /></span>
                <span className="stat-value"><PobText text={row.value} /></span>
              </button>
            </li>
          );
        })}
      </ul>
      {(hidden > 0 || all) && (
        <button className="ghost small statlist-toggle" aria-expanded={all} onClick={() => setAll(a => !a)}>
          {all ? t('收合屬性', 'Show fewer stats') : t('顯示全部屬性（還有 {n} 行）', 'Show all stats ({n} more)', { n: hidden })}
        </button>
      )}
    </div>
  );
}
