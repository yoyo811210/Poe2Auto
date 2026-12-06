import type { AnalyzeResult } from '../../../shared/types.ts';
import { PobText } from '../pobText.tsx';
import { sourceKeyFor } from './DetailPanel.tsx';
import { t } from '../i18n.ts';
import { statLabel } from '../statLabels.ts';

/** PoB's own sidebar list, row for row. Rows with a breakdown or mod sources are clickable. */
export function StatList({ result, selected, onSelect }: {
  result: AnalyzeResult;
  selected?: string;
  onSelect: (key: string) => void;
}) {
  return (
    <div className="panel statlist">
      <h3>{t('完整數值', 'All stats')}</h3>
      <ul>
        {result.sidebar.map((row, i) => {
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
    </div>
  );
}
