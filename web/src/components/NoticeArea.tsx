import { useState, type ReactNode } from 'react';
import { t } from '../i18n.ts';

/** 優先序:數字越小越優先。1 錯誤 > 2 需要玩家動作 > 3 狀態 > 4 資訊(docs/ui-optimization-plan.md P0-3)。 */
export type NoticePriority = 1 | 2 | 3 | 4;
export interface Notice { key: string; priority: NoticePriority; node: ReactNode }

/** 排序後取最高優先的一條;其餘的折成「還有 N 則提示」。同優先序維持傳入順序。 */
export function splitNotices(list: Notice[]): { top?: Notice; rest: Notice[] } {
  const sorted = list.map((n, i) => ({ n, i })).sort((a, b) => a.n.priority - b.n.priority || a.i - b.i).map(x => x.n);
  return { top: sorted[0], rest: sorted.slice(1) };
}

/** 載入後的提示區:同一時間只顯示 1 條完整橫幅,其餘折疊,展開後才逐條列出。 */
export function NoticeArea({ notices }: { notices: Notice[] }) {
  const [open, setOpen] = useState(false);
  const { top, rest } = splitNotices(notices);
  if (!top) return null;
  return (
    <div className="notice-area">
      <div key={top.key} className="notice-top">{top.node}</div>
      {rest.length > 0 && (
        <button type="button" className="link notice-more" aria-expanded={open} onClick={() => setOpen(o => !o)}>
          {open
            ? t('收起其他提示', 'Hide other notices')
            : t('還有 {n} 則提示', '{n} more notice(s)', { n: rest.length })}
        </button>
      )}
      {open && rest.map(n => <div key={n.key} className="notice-extra">{n.node}</div>)}
    </div>
  );
}
