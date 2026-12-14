// Concrete survival / playability wording instead of the vague "坦度":
//  - SurvivalChecks: what the build lacks (a resistance, the biggest hit it survives, recovery, mana…)
//  - DefChanges: which defence numbers an "EHP +3%" actually comes from.
import type { DefChange, SurvivalCheck } from '../../../shared/types.ts';
import { arrow, compact, damageLabel, DAMAGE_COLORS, type DamageType } from '../format.ts';
import { t } from '../i18n.ts';
import { Icon, type IconName } from './Icons.tsx';

const PCT_KEYS = new Set(['FireResist', 'ColdResist', 'LightningResist', 'ChaosResist', 'BlockChance', 'SpellBlockChance',
  'DeflectChance', 'EvadeChance', 'PhysicalDamageReduction']);

const DEF_LABEL: Record<string, [string, string]> = {
  Life: ['生命', 'Life'], EnergyShield: ['能量護盾', 'Energy shield'], Mana: ['魔力', 'Mana'],
  Armour: ['護甲', 'Armour'], Evasion: ['閃避值', 'Evasion'],
  FireResist: ['火焰抗性', 'Fire res'], ColdResist: ['冰冷抗性', 'Cold res'], LightningResist: ['閃電抗性', 'Lightning res'],
  ChaosResist: ['混沌抗性', 'Chaos res'], BlockChance: ['格擋率', 'Block'], SpellBlockChance: ['法術格擋率', 'Spell block'],
  DeflectChance: ['偏斜率', 'Deflect'], EvadeChance: ['閃避機率', 'Evade chance'], PhysicalDamageReduction: ['物理減傷', 'Phys. reduction'],
};

const HIT_TYPES = ['Physical', 'Fire', 'Cold', 'Lightning', 'Chaos'];

export function defLabel(key: string): string {
  const m = key.match(/^(\w+?)MaximumHitTaken$/);
  if (m && HIT_TYPES.includes(m[1])) return t('可承受{d}一擊', 'Max {d} hit', { d: damageLabel(m[1] as DamageType) });
  const l = DEF_LABEL[key];
  return l ? t(l[0], l[1]) : key;
}

const sign = (v: number) => (v > 0 ? '+' : '') + compact(Math.round(v));

/** "火焰抗性 60%→75%" for percentages, "生命 +120" for pools. */
export function defText(c: DefChange): string {
  if (PCT_KEYS.has(c.key)) return `${defLabel(c.key)} ${Math.round(c.from)}%→${Math.round(c.to)}%`;
  return `${defLabel(c.key)} ${sign(c.to - c.from)}`;
}

/** Up to `max` defence changes, biggest-looking first; resist caps and max hits are what players act on. */
export function DefChanges({ def, max = 4 }: { def?: DefChange[]; max?: number }) {
  if (!def?.length) return null;
  const shown = def.slice(0, max);
  return (
    <span className="def-changes" title={def.map(defText).join('\n')}>
      {shown.map(c => (
        <span key={c.key} className={c.to >= c.from ? 'pos' : 'neg'}>{arrow(c.to - c.from)}{defText(c)}</span>
      ))}
      {def.length > max && <span className="faint">…</span>}
    </span>
  );
}

const hitType = (c: SurvivalCheck) => c.type ? damageLabel(c.type as DamageType) : '';

/** Title, current value and what to do, per check id. */
export function checkText(c: SurvivalCheck): { title: string; value: string; hint?: string } {
  const v = c.value ?? 0, tg = c.target ?? 0;
  switch (c.id) {
    case 'fireResist': case 'coldResist': case 'lightningResist': {
      const el = c.id.replace('Resist', '');
      const name = damageLabel((el[0].toUpperCase() + el.slice(1)) as DamageType);
      return {
        title: t('{e}抗性', '{e} resistance', { e: name }),
        value: `${Math.round(v)}% / ${Math.round(tg)}%`,
        hint: c.status === 'ok' ? undefined : t('還差 {n}%，{e}傷害會多吃很多；戒指、項鍊、腰帶、鞋子最容易補。', '{n}% short: {e} damage hurts a lot more. Rings, amulet, belt and boots are the easiest places to add it.', { n: Math.round(tg - v), e: name }),
      };
    }
    case 'chaosResist':
      return {
        title: t('混沌抗性', 'Chaos resistance'), value: `${Math.round(v)}%`,
        hint: c.status === 'ok' ? undefined : t('負的混沌抗性會讓混沌傷害（毒、部分首領技能）加重。', 'Negative chaos resistance makes chaos damage (poison, some boss skills) hit harder.'),
      };
    case 'maxHit':
      return {
        title: t('最大可承受一擊', 'Biggest hit you survive'),
        value: `${compact(v)} / ${compact(tg)}`,
        hint: c.status === 'ok'
          ? t('最弱的是{d}（{v}）。', 'Weakest: {d} ({v}).', { d: hitType(c), v: compact(v) })
          : t('最弱的是{d}傷害，只扛得住 {v}；首領大招可能一下秒殺。補{d}抗性／減傷，或加大生命、護盾。', 'Weakest against {d}: only {v}, so a boss slam can one-shot you. Add {d} resistance / mitigation, or more life or energy shield.', { d: hitType(c), v: compact(v) }),
      };
    case 'pool':
      return {
        title: t('生命池（生命＋護盾）', 'Health pool (life + ES)'),
        value: `${compact(v)} / ${compact(tg)}`,
        hint: c.status === 'ok' ? undefined : t('生命 {l}、能量護盾 {e}，總量偏低；被打幾下就會倒。', 'Life {l}, energy shield {e}: too low, a few hits will kill you.', { l: compact(c.life ?? 0), e: compact(c.es ?? 0) }),
      };
    case 'mitigation': {
      const parts = [
        (c.armour ?? 0) > 0 && t('物理減傷 {n}%', 'phys. reduction {n}%', { n: Math.round(c.armour!) }),
        (c.evade ?? 0) > 0 && t('閃避 {n}%', 'evade {n}%', { n: Math.round(c.evade!) }),
        (c.block ?? 0) > 0 && t('格擋 {n}%', 'block {n}%', { n: Math.round(c.block!) }),
        (c.deflect ?? 0) > 0 && t('偏斜 {n}%', 'deflect {n}%', { n: Math.round(c.deflect!) }),
      ].filter(Boolean) as string[];
      return {
        title: t('減傷手段', 'Mitigation'),
        value: parts.length ? parts.join(' · ') : t('沒有', 'none'),
        hint: c.status === 'ok' ? undefined : t('至少要有一項夠高（物理減傷 ≥25%、閃避 ≥35%、格擋或偏斜 ≥25%），不然每一下都是全額傷害。', 'Get at least one layer high enough (phys. reduction ≥25%, evade ≥35%, block or deflect ≥25%), or every hit lands in full.'),
      };
    }
    case 'recovery': {
      const parts = [
        (c.regen ?? 0) > 0 && t('再生 {n}/秒', 'regen {n}/s', { n: compact(c.regen) }),
        (c.leech ?? 0) > 0 && t('吸血 {n}/秒', 'leech {n}/s', { n: compact(c.leech) }),
        (c.esRecharge ?? 0) > 0 && t('護盾充能 {n}/秒', 'ES recharge {n}/s', { n: compact(c.esRecharge) }),
      ].filter(Boolean) as string[];
      return {
        title: t('回復速度', 'Recovery'),
        value: t('每秒 {n}% 生命池', '{n}% of pool per second', { n: v.toFixed(1) }) + (parts.length ? t('（{x}）', ' ({x})', { x: parts.join(t('、', ', ')) }) : ''),
        hint: c.status === 'ok' ? undefined : t('受傷後補不回來，只能靠藥劑；加生命再生、吸血或護盾充能。', 'You can’t recover between hits without flasks; add life regen, leech or ES recharge.'),
      };
    }
    case 'mana':
      return {
        title: t('魔力夠不夠用', 'Mana sustain'),
        value: (c.seconds == null ? t('回復跟得上消耗', 'regen keeps up') : t('一直施放可撐 {s} 秒', 'lasts {s}s casting non-stop', { s: Math.round(c.seconds) })) + t('（回復 {a}/秒、消耗 {b}/秒）', ' (regen {a}/s, cost {b}/s)', { a: compact(v), b: compact(tg) }),
        hint: c.status === 'ok' ? undefined : t('連續施放幾秒就沒魔，得一直喝藥劑；加魔力再生、魔力吸取、魔力上限，或降低技能消耗。', 'You run dry within seconds and live on flasks; add mana regen, mana leech, maximum mana or lower costs.'),
      };
    case 'spirit':
      return {
        title: t('精魂', 'Spirit'),
        value: t('剩 {n}', '{n} left', { n: Math.round(v) }),
        hint: c.status === 'ok' ? undefined : t('精魂不夠，有些光環／召喚物開不起來；換精魂裝或少開一個。', 'Not enough spirit: some auras / minions can’t be active. Get spirit gear or drop one.'),
      };
    case 'attributes': {
      const names: Record<string, [string, string]> = { Str: ['力量', 'Str'], Dex: ['敏捷', 'Dex'], Int: ['智慧', 'Int'] };
      const parts = Object.entries(c.short ?? {}).map(([k, n]) => t('{a}差 {n}', '{a} {n} short', { a: t(...(names[k] ?? [k, k])), n: Math.round(n) }));
      return {
        title: t('屬性需求', 'Attribute requirements'),
        value: parts.length ? parts.join(t('、', ', ')) : t('足夠', 'met'),
        hint: c.status === 'ok' ? undefined : t('屬性不夠的裝備或寶石會失效。', 'Gear and gems with unmet requirements don’t work.'),
      };
    }
    case 'hitChance':
      return {
        title: t('命中率', 'Hit chance'), value: `${Math.round(v)}% / ${Math.round(tg)}%`,
        hint: c.status === 'ok' ? undefined : t('常打不中，實際傷害會比 DPS 低；加命中值（手套、項鍊、天賦）。', 'You miss often, so real damage is lower than the DPS; add accuracy (gloves, amulet, passives).'),
      };
  }
  return { title: String(c.id), value: String(v) };
}

/** 抗性檢查列:元素圖示。 */
const ELEMENT: Partial<Record<string, [IconName, string]>> = {
  fireResist: ['fire', DAMAGE_COLORS.Fire], coldResist: ['cold', DAMAGE_COLORS.Cold],
  lightningResist: ['lightning', DAMAGE_COLORS.Lightning], chaosResist: ['chaos', DAMAGE_COLORS.Chaos],
};

const ICON = { ok: '✔', warn: '!', bad: '✖' } as const;

/** Survival + playability checklist. */
export function SurvivalChecks({ checks, compactView }: { checks?: SurvivalCheck[]; compactView?: boolean }) {
  if (!checks?.length) return null;
  const groups: Array<[SurvivalCheck['group'], string]> = [
    ['survival', t('生存', 'Survival')],
    ['play', t('玩得起來嗎', 'Playability')],
  ];
  return (
    <div className={`checks${compactView ? ' compact' : ''}`}>
      {groups.map(([g, label]) => {
        const list = checks.filter(c => c.group === g);
        if (!list.length) return null;
        return (
          <div key={g} className="check-group">
            <h4>{label}</h4>
            <ul>
              {list.map(c => {
                const x = checkText(c);
                const el = ELEMENT[c.id];
                // 進度條:-100% 到上限(混沌沒有目標值時用 75%)。
                const fill = el ? Math.max(0, Math.min(100, (((c.value ?? 0) + 100) / ((c.target || 75) + 100)) * 100)) : 0;
                return (
                  <li key={c.id} className={`check ${c.status}`} title={x.hint}>
                    <span className="check-icon">{ICON[c.status]}</span>
                    <span className="check-title">{el && <Icon name={el[0]} size={16} color={el[1]} />}{x.title}</span>
                    <span className="check-value">{x.value}</span>
                    {el && <span className="check-bar" aria-hidden><i style={{ width: `${fill}%`, background: el[1] }} /></span>}
                    {!compactView && x.hint && <span className="check-hint">{x.hint}</span>}
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </div>
  );
}

/** Small badge row: counts of problems (for lists). */
export function CheckBadges({ checks }: { checks?: SurvivalCheck[] }) {
  if (!checks?.length) return null;
  const bad = checks.filter(c => c.status === 'bad');
  const warn = checks.filter(c => c.status === 'warn');
  const tip = [...bad, ...warn].map(c => { const x = checkText(c); return `${ICON[c.status]} ${x.title}${t('：', ': ')}${x.value}`; }).join('\n');
  if (!bad.length && !warn.length) return <span className="check-badge ok" title={t('生存與可玩性檢查都通過', 'All survival and playability checks pass')}>✔ {t('生存沒問題', 'Survival OK')}</span>;
  return (
    <span className="check-badges" title={tip}>
      {bad.length > 0 && <span className="check-badge bad">✖ {bad.map(c => checkText(c).title).join(t('、', ', '))}</span>}
      {warn.length > 0 && <span className="check-badge warn">⚠ {warn.map(c => checkText(c).title).join(t('、', ', '))}</span>}
    </span>
  );
}
