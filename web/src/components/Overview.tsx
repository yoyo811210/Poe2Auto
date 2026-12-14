import type { CSSProperties } from 'react';
import type { AnalyzeResult } from '../../../shared/types.ts';
import { bigNum, compact, num, DAMAGE_TYPES, DAMAGE_COLORS, damageLabel, type DamageType } from '../format.ts';
import { t } from '../i18n.ts';
import { SurvivalChecks, checkText } from './Survival.tsx';
import { Icon, type IconName } from './Icons.tsx';
import { breakdownMatters, stepLabel } from './DpsBreakdown.tsx';
import { topTodos, type Todo } from '../todo.ts';

const RES_CAP = 75;
const RESISTS = [
  { key: 'FireResist', type: 'Fire', color: DAMAGE_COLORS.Fire },
  { key: 'ColdResist', type: 'Cold', color: DAMAGE_COLORS.Cold },
  { key: 'LightningResist', type: 'Lightning', color: DAMAGE_COLORS.Lightning },
  { key: 'ChaosResist', type: 'Chaos', color: DAMAGE_COLORS.Chaos },
] as const;

/** Damage share per type, parsed from PoB's "Portion of total damage: N%" breakdown lines. */
export function damageSplit(r: AnalyzeResult): Array<{ type: DamageType; pct: number }> {
  const res: Array<{ type: DamageType; pct: number }> = [];
  for (const dt of DAMAGE_TYPES) {
    const bd = r.breakdowns[`MainHand.${dt}`] ?? r.breakdowns[dt];
    const line = bd?.lines.find(l => l.includes('Portion of total damage'));
    const m = line?.match(/([\d.]+)%/);
    if (m) res.push({ type: dt, pct: Number(m[1]) });
  }
  return res;
}

type GoPage = 'checkup' | 'items' | 'skills' | 'tree';

/** 每種檢查沒過時,最適合去哪一頁處理。 */
const GO: Partial<Record<string, GoPage>> = { attributes: 'items', spirit: 'skills', mana: 'skills', hitChance: 'tree' };
const GO_LABEL: Record<GoPage, [string, string]> = {
  checkup: ['前往體檢與加強', 'Open check-up'], items: ['前往裝備', 'Open gear'], skills: ['前往技能', 'Open skills'], tree: ['前往天賦樹', 'Open passive tree'],
};

/** 合併的抗性項:一行列出各缺多少;其他項沿用檢查清單的文字。 */
function todoText({ check, resists }: Todo): { title: string; value: string; hint?: string } {
  if (!resists) return checkText(check);
  const parts = resists.map(r => {
    const el = r.id.replace('Resist', '');
    return t('{e}差 {n}%', '{e} {n}% short', { e: damageLabel((el[0].toUpperCase() + el.slice(1)) as DamageType), n: Math.round((r.target ?? 0) - (r.value ?? 0)) });
  });
  return {
    title: t('元素抗性', 'Elemental resistances'),
    value: parts.join(t('、', ', ')),
    hint: t('抗性不足，元素傷害會多吃很多；戒指、項鍊、腰帶、鞋子最容易補。', 'Elemental damage hurts a lot more while short. Rings, amulet, belt and boots are the easiest places to add resistance.'),
  };
}

export function Overview({ result, onSelect, onGo }: { result: AnalyzeResult; onSelect: (key: string) => void; onGo: (page: GoPage) => void }) {
  const o = result.overview;
  const minion = !o.FullDPS && !o.CombinedDPS && !o.TotalDPS && !!o.MinionDPS;
  const dpsKey = o.FullDPS ? 'FullDPS' : o.CombinedDPS ? 'CombinedDPS' : minion ? 'MinionDPS' : 'TotalDPS';
  const split = damageSplit(result);
  // The same DPS everywhere (overview, compare, check-up): Poe2Auto's sustained number, with PoB's
  // raw number (what PoB and poe.ninja show) next to it and each correction in the tooltip.
  const bd = result.archetype?.dpsBreakdown;
  const dps = bd?.final ?? ((o.FullDPS as number) || (o.CombinedDPS as number) || (o.TotalDPS as number) || (o.MinionDPS as number) || 0);
  const showBd = !!bd && breakdownMatters(bd.pob, bd.final);
  const bdTitle = showBd ? [
    t('PoB 原始 DPS {v}（同 PoB／poe.ninja）', 'Raw PoB DPS {v} (as PoB / poe.ninja)', { v: compact(bd!.pob) }),
    ...bd!.steps.map(st => `${st.delta < 0 ? '−' : '+'}${compact(Math.abs(st.delta))}  ${stepLabel(st.key)}`),
    t('= 可持續 DPS {v}（Poe2Auto，目前戰鬥設定）', '= sustained DPS {v} (Poe2Auto, current combat settings)', { v: compact(bd!.final) }),
  ].join('\n') : undefined;

  const todo = topTodos(result.checks ?? []);

  type Card = { key: string; label: string; value: string; accent: string; sub?: string };
  const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  // The four headline cards. A number PoB could not work out shows "—", never 0.
  const lifeEs = isNum(o.Life) || isNum(o.EnergyShield) ? Number(o.Life ?? 0) + Number(o.EnergyShield ?? 0) : undefined;
  const elemental = RESISTS.slice(0, 3).filter(r => isNum(o[r.key]));
  const weakest = elemental.length ? elemental.reduce((m, r) => (Number(o[r.key]) < Number(o[m.key]) ? r : m)) : undefined;
  const topItem = todo[0];
  const topText = topItem ? todoText(topItem) : undefined;
  const main: Card[] = [
    { key: dpsKey, label: minion ? t('召喚物 DPS', 'Minion DPS') : showBd ? t('可持續 DPS（Poe2Auto）', 'Sustained DPS (Poe2Auto)') : t('總 DPS', 'Total DPS'),
      value: dps > 0 ? bigNum(dps) : '—', accent: 'var(--gold)', sub: dps > 0 ? undefined : t('PoB 沒算出傷害（沒有主技能或技能不造成傷害）', 'PoB found no damage (no main skill, or it deals none)') },
    { key: 'Life', label: t('生命／護盾', 'Life / ES'), value: lifeEs === undefined ? '—' : bigNum(lifeEs), accent: 'var(--life)',
      sub: lifeEs === undefined ? t('PoB 沒有提供生命與護盾', 'PoB gave no life or ES') : t('生命 {l}・護盾 {e}', 'Life {l} · ES {e}', { l: num(o.Life), e: num(o.EnergyShield) }) },
    { key: weakest?.key ?? 'FireResist', label: t('最弱抗性', 'Weakest resistance'), value: weakest ? `${num(o[weakest.key])}%` : '—', accent: weakest && Number(o[weakest.key]) < RES_CAP ? 'var(--neg, #e0592e)' : 'var(--text)',
      sub: weakest ? `${damageLabel(weakest.type)}${Number(o[weakest.key]) < RES_CAP ? t('・離上限 {n}% 還差 {d}%', ' · {d}% below the {n}% cap', { n: RES_CAP, d: Math.round(RES_CAP - Number(o[weakest.key])) }) : t('・已達上限', ' · at cap')}` : t('PoB 沒有提供抗性', 'PoB gave no resistances') },
    { key: 'problem', label: t('最大問題', 'Biggest problem'), value: topText ? topText.title : result.checks?.length ? t('沒有', 'None') : '—', accent: topItem?.check.status === 'bad' ? 'var(--neg, #e0592e)' : 'var(--text)',
      sub: topText ? topText.value : result.checks?.length ? t('體檢全部通過', 'All checks pass') : t('沒有體檢資料', 'No check-up data') },
  ];
  const more: Card[] = [
    { key: 'TotalEHP', label: t('有效生命（EHP）', 'Effective HP (EHP)'), value: compact(o.TotalEHP), accent: 'var(--text)' },
    { key: 'Life', label: t('生命', 'Life'), value: num(o.Life), accent: 'var(--life)' },
    { key: 'EnergyShield', label: t('能量護盾', 'Energy Shield'), value: num(o.EnergyShield), accent: 'var(--es)' },
    // Armour and evasion beside the pools: at a glance, what the build relies on to survive.
    { key: 'Armour', label: t('護甲', 'Armour'), value: num(o.Armour), accent: 'var(--armour)' },
    { key: 'Evasion', label: t('閃避值', 'Evasion'), value: num(o.Evasion), accent: 'var(--evasion)',
      sub: Number(o.EvadeChance) > 0 ? t('閃避機率 {p}%', '{p}% chance to evade', { p: Math.round(Number(o.EvadeChance)) }) : undefined },
    { key: 'Mana', label: t('魔力', 'Mana'), value: num(o.Mana), accent: 'var(--mana)' },
    { key: 'Spirit', label: t('精魂', 'Spirit'), value: num(o.Spirit), accent: 'var(--spirit)' },
  ];

  const card = (c: Card) => (
    <button key={c.label} className="card" onClick={() => (c.key === 'problem' ? onGo('checkup') : onSelect(c.key))} style={{ '--accent': c.accent } as CSSProperties}
      title={c.key === dpsKey ? bdTitle : c.key === 'TotalEHP' ? t('有效生命（EHP）：把抗性、護甲、閃避、格擋等防禦都算進去後，角色總共承受得住多少傷害。', 'Effective HP (EHP): how much damage the character can take once resistances, armour, evasion, block and other defences are counted.') : undefined}>
      <span className="card-label">{c.label}</span>
      <span className="card-value">{c.value}</span>
      {c.key === dpsKey && showBd && (
        <span className="card-sub">{t('PoB 原始 {p}（同 PoB／poe.ninja）', 'Raw PoB {p} (as PoB / poe.ninja)', { p: compact(bd!.pob) })}</span>
      )}
      {c.sub && <span className="card-sub">{c.sub}</span>}
    </button>
  );

  return (
    <section className="overview">
      <div className="cards">
        {main.map(card)}
      </div>

      <div className="panel todo todo-one">
        {topItem && topText ? (
          <>
            <span><b>{t('最該先處理：', 'Fix first: ')}</b>{topText.title} <span className="todo-value">{topText.value}</span></span>
            <button className="primary" onClick={() => onGo('checkup')}>{t('去體檢', 'Go to check-up')}</button>
          </>
        ) : (
          <>
            <span><Icon name="checkup" size={20} /> {t('生存與可玩性檢查都通過了。', 'All survival and playability checks pass.')}</span>
            <button className="primary" onClick={() => onGo('checkup')}>{t('去體檢', 'Go to check-up')}</button>
          </>
        )}
      </div>

      <details className="overview-more">
        <summary>{t('詳細數值與檢查', 'Detailed numbers and checks')}</summary>
        <div className="cards">{more.map(card)}</div>

      <div className="overview-row">
        <div className="panel resists">
          <h3>{t('抗性', 'Resistances')}</h3>
          {RESISTS.map(r => {
            const v = Number(o[r.key] ?? 0);
            const over = Number(o[`${r.key}OverCap`] ?? 0);
            const capped = v >= RES_CAP;
            const width = Math.max(0, Math.min(100, ((v + 100) / (RES_CAP + 100)) * 100));
            return (
              <button key={r.key} className="resist" onClick={() => onSelect(r.key)}>
                <span className="resist-label"><Icon name={r.type.toLowerCase() as IconName} size={16} color={r.color} />{damageLabel(r.type)}</span>
                <span className="resist-bar">
                  <span className="resist-fill" style={{ width: `${width}%`, background: r.color }} />
                  <span className="resist-zero" style={{ left: `${(100 / (RES_CAP + 100)) * 100}%` }} />
                </span>
                <span className={`resist-value ${v < 0 ? 'neg' : capped ? 'cap' : ''}`}>
                  {v}%{over > 0 && <small> (+{over})</small>}
                </span>
              </button>
            );
          })}
        </div>

        <div className="panel split">
          <h3>{t('傷害組成', 'Damage breakdown')}</h3>
          {split.length === 0 ? (
            <p className="muted">{t('這個技能沒有可拆解的命中傷害。', 'This skill has no hit damage to break down.')}</p>
          ) : (
            <>
              <div className="split-bar">
                {split.map(s => (
                  <span key={s.type} style={{ width: `${s.pct}%`, background: DAMAGE_COLORS[s.type] }} title={`${damageLabel(s.type)} ${s.pct}%`} />
                ))}
              </div>
              <ul className="split-legend">
                {split.map(s => (
                  <li key={s.type}>
                    <button onClick={() => onSelect(`MainHand.${s.type}` in result.breakdowns ? `MainHand.${s.type}` : s.type)}>
                      <i style={{ background: DAMAGE_COLORS[s.type] }} />
                      {damageLabel(s.type)} <b>{s.pct}%</b>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
          <dl className="mini-stats">
            <div><dt>{t('平均傷害', 'Average hit')}</dt><dd>{compact(o.AverageHit ?? o.AverageDamage)}</dd></div>
            <div><dt>{t('速度', 'Speed')}</dt><dd>{num(o.Speed, 2)}/s</dd></div>
            <div><dt>{t('暴擊率', 'Crit chance')}</dt><dd>{num(o.CritChance, 2)}%</dd></div>
            <div><dt>{t('暴擊倍率', 'Crit multiplier')}</dt><dd>{num(Number(o.CritMultiplier ?? 0) * 100)}%</dd></div>
          </dl>
        </div>
      </div>

      {result.checks && result.checks.length > 0 && (
        <div className="panel">
          <h3>{t('生存與可玩性檢查', 'Survival & playability checks')}</h3>
          <p className="faint small">{t('不只看一個 EHP 數字：逐項列出抗性、最大可承受一擊、生命池、減傷、回復，以及魔力、精魂、屬性、命中夠不夠。', 'Not just one EHP number: resistances, biggest hit, pool, mitigation, recovery, and whether mana, spirit, attributes and accuracy are enough.')}</p>
          <SurvivalChecks checks={result.checks} />
        </div>
      )}
      </details>
    </section>
  );
}
