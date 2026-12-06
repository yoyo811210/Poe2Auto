import type { DpsStep } from '../../../shared/types.ts';
import { t } from '../i18n.ts';
import { compact } from '../format.ts';

// Labels for Poe2Auto's corrections to PoB's number (measured one at a time in the engine).
const STEP_LABEL: Record<DpsStep['key'], [string, string]> = {
  autoFull: ['把觸發技能的傷害也算進來（這個 build 沒勾「計入 Full DPS」，PoB／poe.ninja 只算主技能）', "Triggered skills' damage added (the build ticks no \"Include in Full DPS\", so PoB / poe.ninja count only the main skill)"],
  sustain: ['召喚物指令技能改算能持續施放的', "Minion's commanded skill replaced by one it can keep up"],
  rotation: ['召喚物輪流使用各個指令技能（冷卻好就用）', "Minion uses each commanded skill whenever it is ready"],
  meta: ['觸發寶石：實際觸發頻率與官方 −20% 傷害', 'Meta gem: real trigger rate and the official 20% less damage'],
  inex: ['無情暴擊：用實際的暴擊間隔', 'Inexorable Critical: real time between crits'],
  glory: ['澤菲的惡名：榮耀不夠，只能用部分次數', "Zerphi's Infamy: not enough Glory for every use"],
  il: ['煉獄軍團的點燃（PoB 沒算）', 'Infernal Legion ignite (PoB has none)'],
  apparition: ['深淵幻影的重放（PoB 沒算）', 'Abyssal Apparition recast (PoB has none)'],
  onKill: ['擊殺才觸發的傷害（打單隻王不會發生）', 'Damage that needs kills (never happens against one boss)'],
};

export function stepLabel(key: DpsStep['key']): string {
  return t(...STEP_LABEL[key]);
}

/** Do PoB's number and the corrected one differ enough to be worth showing? */
export function breakdownMatters(pob: number | undefined, final: number): boolean {
  return pob !== undefined && Math.abs(pob - final) > Math.max(1, Math.max(pob, final) * 0.02);
}

function pct(delta: number, base: number): string {
  if (base <= 0) return '';
  const p = (delta / base) * 100;
  return ` (${p > 0 ? '+' : ''}${Math.abs(p) >= 10 ? p.toFixed(0) : p.toFixed(1)}%)`;
}

/** PoB's panel DPS next to the corrected one, with each correction and how much it changed. */
export function DpsBreakdownView({ pob, final, steps, title }: { pob: number; final: number; steps: DpsStep[]; title?: string }) {
  return (
    <div className="dps-breakdown">
      {title && <div className="dps-bd-title">{title}</div>}
      <div className="dps-bd-pair">
        <div><span className="faint small">{t('PoB 原始 DPS（同 PoB／poe.ninja）', 'Raw PoB DPS (as PoB / poe.ninja)')}</span><b>{compact(pob)}</b></div>
        <span className="dps-bd-arrow">→</span>
        <div><span className="faint small">{t('可持續 DPS（Poe2Auto）', 'Sustained DPS (Poe2Auto)')}</span><b className="dps-bd-final">{compact(final)}</b></div>
      </div>
      {steps.length > 0 && (
        <ul className="dps-bd-steps small">
          {steps.map(s => (
            <li key={s.key}>
              <span className={s.delta < 0 ? 'neg' : 'pos'}>{s.delta < 0 ? '−' : '+'}{compact(Math.abs(s.delta))}{pct(s.delta, pob)}</span>
              <span>{t(...STEP_LABEL[s.key])}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
