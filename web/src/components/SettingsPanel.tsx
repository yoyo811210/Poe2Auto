// Combat settings: who you fight and what state you / the enemy are in. Every option can stay on
// "build default" (whatever the imported PoB build had); changes recalculate everything.
import { useEffect, useState } from 'react';
import { t } from '../i18n.ts';
import { resetConfig, setConfigValue, useCombatConfig, type ConfigValue } from '../settings.ts';

type Opt =
  | { key: string; kind: 'check'; zh: string; en: string }
  | { key: string; kind: 'number'; zh: string; en: string; min?: number; max?: number; suffix?: string }
  | { key: string; kind: 'list'; zh: string; en: string; options: Array<[string, string, string]> };

export const GROUPS: Array<{ zh: string; en: string; opts: Opt[] }> = [
  {
    zh: '敵人', en: 'Enemy', opts: [
      { key: 'enemyIsBoss', kind: 'list', zh: '敵人類型', en: 'Enemy type', options: [
        ['None', '一般怪物', 'Normal enemy'], ['Boss', '一般 Boss', 'Standard boss'],
        ['Pinnacle', '守衛／巔峰 Boss', 'Guardian / pinnacle boss'], ['Uber', '強化巔峰 Boss', 'Uber pinnacle boss']] },
      { key: 'enemyLevel', kind: 'number', zh: '敵人等級', en: 'Enemy level', min: 1, max: 100 },
      { key: 'enemyFireResist', kind: 'number', zh: '火焰抗性', en: 'Fire resistance', min: -200, max: 100, suffix: '%' },
      { key: 'enemyColdResist', kind: 'number', zh: '冰冷抗性', en: 'Cold resistance', min: -200, max: 100, suffix: '%' },
      { key: 'enemyLightningResist', kind: 'number', zh: '閃電抗性', en: 'Lightning resistance', min: -200, max: 100, suffix: '%' },
      { key: 'enemyChaosResist', kind: 'number', zh: '混沌抗性', en: 'Chaos resistance', min: -200, max: 100, suffix: '%' },
      { key: 'enemyPhysicalReduction', kind: 'number', zh: '物理傷害減免', en: 'Physical damage reduction', min: 0, max: 90, suffix: '%' },
      { key: 'conditionEnemyRareOrUnique', kind: 'check', zh: '稀有或傳奇怪物', en: 'Rare or unique enemy' },
      { key: 'conditionEnemyMoving', kind: 'check', zh: '敵人在移動', en: 'Enemy is moving' },
    ],
  },
  {
    zh: '敵人狀態', en: 'Enemy conditions', opts: [
      { key: 'conditionEnemyShocked', kind: 'check', zh: '感電', en: 'Shocked' },
      { key: 'conditionEnemyIgnited', kind: 'check', zh: '點燃', en: 'Ignited' },
      { key: 'conditionEnemyChilled', kind: 'check', zh: '冰緩', en: 'Chilled' },
      { key: 'conditionEnemyFrozen', kind: 'check', zh: '冰凍', en: 'Frozen' },
      { key: 'conditionEnemyElectrocuted', kind: 'check', zh: '觸電', en: 'Electrocuted' },
      { key: 'conditionEnemyPoisoned', kind: 'check', zh: '中毒', en: 'Poisoned' },
      { key: 'conditionEnemyBleeding', kind: 'check', zh: '流血', en: 'Bleeding' },
      { key: 'conditionEnemyCursed', kind: 'check', zh: '受詛咒', en: 'Cursed' },
      { key: 'conditionEnemyStunned', kind: 'check', zh: '暈眩', en: 'Stunned' },
      { key: 'conditionEnemyArmourBroken', kind: 'check', zh: '護甲破碎', en: 'Armour broken' },
      { key: 'conditionEnemyFullLife', kind: 'check', zh: '滿血', en: 'On full life' },
      { key: 'conditionEnemyLowLife', kind: 'check', zh: '貧血', en: 'On low life' },
    ],
  },
  {
    zh: '你的狀態', en: 'Your conditions', opts: [
      { key: 'usePowerCharges', kind: 'check', zh: '使用暴擊球', en: 'Use power charges' },
      { key: 'useFrenzyCharges', kind: 'check', zh: '使用狂怒球', en: 'Use frenzy charges' },
      { key: 'useEnduranceCharges', kind: 'check', zh: '使用耐力球', en: 'Use endurance charges' },
      { key: 'multiplierRage', kind: 'number', zh: '盛怒層數', en: 'Rage', min: 0, max: 100 },
      { key: 'buffOnslaught', kind: 'check', zh: '猛攻', en: 'Onslaught' },
      { key: 'conditionFullLife', kind: 'check', zh: '滿血', en: 'On full life' },
      { key: 'conditionLowLife', kind: 'check', zh: '貧血', en: 'On low life' },
      { key: 'conditionLeeching', kind: 'check', zh: '正在偷取', en: 'Leeching' },
      { key: 'conditionUsingFlask', kind: 'check', zh: '藥劑效果中', en: 'Using a flask' },
      { key: 'conditionMoving', kind: 'check', zh: '移動中', en: 'Moving' },
      { key: 'conditionOnConsecratedGround', kind: 'check', zh: '站在奉獻地面', en: 'On consecrated ground' },
      { key: 'conditionKilledRecently', kind: 'check', zh: '近期有擊殺', en: 'Killed recently' },
      { key: 'conditionHitRecently', kind: 'check', zh: '近期有擊中', en: 'Hit recently' },
      { key: 'conditionCritRecently', kind: 'check', zh: '近期有暴擊', en: 'Crit recently' },
      { key: 'conditionUsedSkillRecently', kind: 'check', zh: '近期有使用技能', en: 'Used a skill recently' },
    ],
  },
];

const fmtDefault = (v: ConfigValue | undefined, opt: Opt): string => {
  if (opt.kind === 'check') return v ? t('是', 'Yes') : t('否', 'No');
  if (opt.kind === 'list') {
    const o = opt.options.find(x => x[0] === v);
    return o ? t(o[1], o[2]) : String(v ?? '—');
  }
  return v === undefined || v === false ? t('預設', 'default') : `${v}${opt.suffix ?? ''}`;
};

export function SettingsPanel({ code, busy }: { code: string; busy: boolean }) {
  const cfg = useCombatConfig();
  const [own, setOwn] = useState<Record<string, ConfigValue>>({});
  useEffect(() => {
    let cancelled = false;
    void window.poe2auto?.configOptions(code).then(r => { if (!cancelled && r.ok) setOwn(r.value.values); });
    return () => { cancelled = true; };
  }, [code]);
  const count = Object.keys(cfg).length;

  return (
    <div className="settings">
      <div className="settings-head">
        <p className="muted small">
          {t('這些設定會套用到所有計算（總覽、體檢與加強、市集評分…）。「依 build」表示沿用匯入的 PoB build 原本的設定。',
            'These settings apply to every calculation (overview, upgrades, market scores…). "Build" keeps the imported PoB build\'s own value.')}
        </p>
        <button className="ghost small" disabled={!count || busy} onClick={resetConfig}>
          {t('全部改回依 build（{n}）', 'Reset all to build ({n})', { n: count })}
        </button>
      </div>
      {GROUPS.map(g => (
        <section key={g.en} className="settings-group">
          <h3>{t(g.zh, g.en)}</h3>
          <div className="settings-grid">
            {g.opts.map(o => {
              const set = o.key in cfg;
              const v = cfg[o.key];
              const def = t('依 build（{v}）', 'Build ({v})', { v: fmtDefault(own[o.key], o) });
              return (
                <label key={o.key} className={`settings-row ${set ? 'changed' : ''}`}>
                  <span>{t(o.zh, o.en)}</span>
                  {o.kind === 'check' ? (
                    <select value={set ? (v ? 'yes' : 'no') : ''} disabled={busy}
                      onChange={e => setConfigValue(o.key, e.target.value === '' ? undefined : e.target.value === 'yes')}>
                      <option value="">{def}</option>
                      <option value="yes">{t('是', 'Yes')}</option>
                      <option value="no">{t('否', 'No')}</option>
                    </select>
                  ) : o.kind === 'list' ? (
                    <select value={set ? String(v) : ''} disabled={busy}
                      onChange={e => setConfigValue(o.key, e.target.value || undefined)}>
                      <option value="">{def}</option>
                      {o.options.map(([val, zh, en]) => <option key={val} value={val}>{t(zh, en)}</option>)}
                    </select>
                  ) : (
                    <NumberField value={set ? Number(v) : undefined} placeholder={def} min={o.min} max={o.max} disabled={busy}
                      onCommit={n => setConfigValue(o.key, n)} />
                  )}
                </label>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}

/** Commits on blur / Enter so typing doesn't recalculate on every key. */
function NumberField({ value, placeholder, min, max, disabled, onCommit }: {
  value?: number; placeholder: string; min?: number; max?: number; disabled?: boolean; onCommit: (n: number | undefined) => void;
}) {
  const [text, setText] = useState(value === undefined ? '' : String(value));
  useEffect(() => setText(value === undefined ? '' : String(value)), [value]);
  const commit = () => {
    if (text.trim() === '') { if (value !== undefined) onCommit(undefined); return; }
    let n = Number(text);
    if (!Number.isFinite(n)) { setText(value === undefined ? '' : String(value)); return; }
    if (min !== undefined) n = Math.max(min, n);
    if (max !== undefined) n = Math.min(max, n);
    if (n !== value) onCommit(n);
  };
  return (
    <input type="number" value={text} placeholder={placeholder} min={min} max={max} disabled={disabled}
      onChange={e => setText(e.target.value)} onBlur={commit} onKeyDown={e => { if (e.key === 'Enter') commit(); }} />
  );
}
