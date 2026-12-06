// Special unique jewels in words: what each one lets the tree do (variants from the engine).
import type { SpecialJewel } from '../../shared/types.ts';
import { t } from './i18n.ts';
import { classLabel, gemName, passiveName, uniqueName } from './names.ts';

const RING_ZH: Record<string, string> = {
  'Very Small': '極小', Small: '小', 'Medium-Small': '中小', Medium: '中', 'Medium-Large': '中大', Large: '大', 'Very Large': '極大', Massive: '巨大',
};

export function jewelTitle(j: Pick<SpecialJewel, 'name'>): string {
  return uniqueName(j.name);
}

/** One sentence: what the jewel does in this build. */
export function jewelEffect(j: Pick<SpecialJewel, 'name' | 'variant' | 'notables'>): string {
  const v = j.variant ?? '';
  switch (j.name) {
    case 'Split Personality':
      return t('可以從{c}的起點開始點天賦：遠處的核心天賦不用一路點過去。', 'Lets you allocate from the {c} starting point: far notables without walking there.', { c: classLabel(v) });
    case 'From Nothing':
      return t('「{k}」周圍的天賦不用連線就能點。', 'Passives around “{k}” can be allocated without a connection.', { k: passiveName(v) });
    case 'Controlled Metamorphosis':
      return t('插槽周圍{r}環內的天賦不用連線就能點（代價：元素抗性約 −12%）。', 'Passives in the {r} ring around its socket need no connection (cost: about −12% elemental resistances).', { r: t(RING_ZH[v] ?? v, v) });
    case 'Megalomaniac':
      return t('直接給三個核心天賦：{n}（要找有這三個天賦的版本）。', 'Grants three notables: {n} (look for one with these three).', { n: (j.notables ?? []).map(n => passiveName(n)).join('、') });
    case 'Prism of Belief':
      return t('{s} 技能等級 +2（實際 +1～+3）。', '+2 to the level of {s} (rolls +1 to +3).', { s: gemName(v) });
    default:
      return '';
  }
}
