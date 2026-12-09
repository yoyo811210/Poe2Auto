// 總覽「最該處理的 3 件事」的排序與合併(純資料,不含畫面文字)。
import type { SurvivalCheck } from '../../shared/types.ts';

/** `resists` 有值時,代表火/冰/電抗性合併成的一件(check 是其中最嚴重的那個)。 */
export interface Todo { check: SurvivalCheck; resists?: SurvivalCheck[] }

const ELEMENTAL = new Set<SurvivalCheck['id']>(['fireResist', 'coldResist', 'lightningResist']);
/** 不足時裝備、寶石、光環直接失效,不論嚴重度都排最前(依此順序)。 */
const BLOCKERS: SurvivalCheck['id'][] = ['attributes', 'spirit'];

const rank = (c: SurvivalCheck): number => {
  const i = BLOCKERS.indexOf(c.id);
  return i >= 0 ? i : BLOCKERS.length + (c.status === 'bad' ? 0 : 1);
};

export function topTodos(checks: SurvivalCheck[], max = 3): Todo[] {
  const failed = checks.filter(c => c.status !== 'ok');
  const resists = failed.filter(c => ELEMENTAL.has(c.id));
  const worst = resists.find(c => c.status === 'bad') ?? resists[0];
  const todos: Todo[] = failed.filter(c => !ELEMENTAL.has(c.id) || c === worst)
    .map(check => check === worst && resists.length > 1 ? { check, resists } : { check });
  return todos.sort((a, b) => rank(a.check) - rank(b.check)).slice(0, max);
}
