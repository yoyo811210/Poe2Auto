import type { ReactNode } from 'react';

/** 優先序:數字越小越優先。1 錯誤 > 2 需要玩家動作 > 3 狀態 > 4 資訊(docs/ui-optimization-plan.md P0-3)。 */
export type NoticePriority = 1 | 2 | 3 | 4;
export interface Notice { key: string; priority: NoticePriority; node: ReactNode }

/** 排序後取最高優先的一條;其餘的折成「還有 N 則提示」。同優先序維持傳入順序。 */
export function splitNotices(list: Notice[]): { top?: Notice; rest: Notice[] } {
  const sorted = list.map((n, i) => ({ n, i })).sort((a, b) => a.n.priority - b.n.priority || a.i - b.i).map(x => x.n);
  return { top: sorted[0], rest: sorted.slice(1) };
}
