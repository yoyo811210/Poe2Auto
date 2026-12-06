// Item sets, skill sets, passive trees and the second weapon set of a PoB save: switching one
// asks the engine for a build code with that set active, which the app then analyses.
import type { BuildSets } from '../../../shared/types.ts';
import { selectSets } from '../api.ts';
import { t } from '../i18n.ts';

export function SetsBar({ sets, code, mainSkill, busy, onCode, onError }: {
  sets: BuildSets; code: string; mainSkill?: number; busy: boolean; onCode: (code: string) => void; onError: (e: string) => void;
}) {
  const pick = async (patch: { tree?: number; itemSet?: number; skillSet?: number; weaponSet2?: boolean }) => {
    try { onCode((await selectSets({ code, mainSkill, ...patch })).code); } catch (e) { onError((e as Error).message); }
  };
  const name = (s: { id: number; title?: string }, kind: string) => s.title || `${kind} ${s.id}`;
  const show = sets.trees.length > 1 || sets.itemSets.length > 1 || sets.skillSets.length > 1 || sets.hasSwap;
  if (!show) return null;
  return (
    <div className="sets-bar small">
      {sets.trees.length > 1 && (
        <label title={t('PoB 存檔裡的天賦樹', 'Passive trees in the save')}>{t('天賦樹', 'Tree')}{' '}
          <select disabled={busy} value={sets.trees.find(s => s.active)?.id} onChange={e => void pick({ tree: Number(e.target.value) })}>
            {sets.trees.map(s => <option key={s.id} value={s.id}>{name(s, t('天賦樹', 'Tree'))}</option>)}
          </select>
        </label>
      )}
      {sets.itemSets.length > 1 && (
        <label title={t('PoB 存檔裡的裝備組', 'Item sets in the save')}>{t('裝備組', 'Items')}{' '}
          <select disabled={busy} value={sets.itemSets.find(s => s.active)?.id} onChange={e => void pick({ itemSet: Number(e.target.value) })}>
            {sets.itemSets.map(s => <option key={s.id} value={s.id}>{name(s, t('裝備組', 'Item set'))}</option>)}
          </select>
        </label>
      )}
      {sets.skillSets.length > 1 && (
        <label title={t('PoB 存檔裡的技能組', 'Skill sets in the save')}>{t('技能組', 'Skills')}{' '}
          <select disabled={busy} value={sets.skillSets.find(s => s.active)?.id} onChange={e => void pick({ skillSet: Number(e.target.value) })}>
            {sets.skillSets.map(s => <option key={s.id} value={s.id}>{name(s, t('技能組', 'Skill set'))}</option>)}
          </select>
        </label>
      )}
      {sets.hasSwap && (
        <span className="weapon-sets" role="group" aria-label={t('武器組', 'Weapon set')}>
          {t('武器組', 'Weapons')}{' '}
          <button className={!sets.weaponSet2 ? 'active' : ''} disabled={busy} onClick={() => void pick({ weaponSet2: false })}>I</button>
          <button className={sets.weaponSet2 ? 'active' : ''} disabled={busy} onClick={() => void pick({ weaponSet2: true })}>II</button>
        </span>
      )}
    </div>
  );
}
