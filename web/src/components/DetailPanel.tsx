import { statLabel } from '../statLabels.ts';
import type { AnalyzeResult, Breakdown, ModSource } from '../../../shared/types.ts';
import { PobText, stripCodes } from '../pobText.tsx';
import { DAMAGE_TYPES, DAMAGE_COLORS, damageLabel, num, type DamageType } from '../format.ts';
import { getLang, t } from '../i18n.ts';
import { gemName, itemName, passiveName } from '../names.ts';

const DPS_KEYS = new Set(['FullDPS', 'CombinedDPS', 'TotalDPS', 'AverageHit', 'AverageDamage']);

/** Which entry of `sources` explains a given sidebar/breakdown key. */
export function sourceKeyFor(key: string): string | undefined {
  if (DPS_KEYS.has(key) || /^(MainHand|OffHand)\.(Physical|Fire|Cold|Lightning|Chaos)$/.test(key)
      || (DAMAGE_TYPES as readonly string[]).includes(key)) return 'Damage';
  if (key === 'PreEffectiveCritChance' || key === 'CritChance' || key.endsWith('.CritChance')) return 'CritChance';
  if (key === 'Speed' || key.endsWith('.Speed')) return 'Speed';
  if (key === 'CritMultiplier' || key.endsWith('.CritEffect')) return 'CritMultiplier';
  if (key === 'LifeUnreserved') return 'Life';
  return key;
}

const KIND_ZH: Record<string, [string, string]> = {
  Item: ['裝備', 'Item'], Tree: ['天賦', 'Passive'], Quest: ['任務', 'Quest'], Base: ['基礎', 'Base'], Skill: ['技能', 'Skill'],
  Strength: ['力量', 'Strength'], Dexterity: ['敏捷', 'Dexterity'], Intelligence: ['智慧', 'Intelligence'], Config: ['設定', 'Config'],
};

const TYPE_ZH: Record<'BASE' | 'INC' | 'MORE', [string, string]> = {
  BASE: ['固定值', 'Flat'], INC: ['增加 / 減少', 'Increased / reduced'], MORE: ['更多 / 更少', 'More / less'],
};

/** PoB's internal modifier names, as listed beside each bonus source. */
const MOD_NAME: Record<string, [string, string]> = {
  Life: ['生命', 'Life'], Mana: ['魔力', 'Mana'], EnergyShield: ['能量護盾', 'Energy Shield'], Spirit: ['精魂', 'Spirit'],
  Armour: ['護甲值', 'Armour'], Evasion: ['閃避值', 'Evasion'], Str: ['力量', 'Strength'], Dex: ['敏捷', 'Dexterity'], Int: ['智慧', 'Intelligence'],
  FireResist: ['火焰抗性', 'Fire resistance'], ColdResist: ['冰冷抗性', 'Cold resistance'], LightningResist: ['閃電抗性', 'Lightning resistance'],
  ChaosResist: ['混沌抗性', 'Chaos resistance'], ElementalResist: ['元素抗性', 'Elemental resistance'],
  Damage: ['傷害', 'Damage'], PhysicalDamage: ['物理傷害', 'Physical damage'], FireDamage: ['火焰傷害', 'Fire damage'], ColdDamage: ['冰冷傷害', 'Cold damage'],
  LightningDamage: ['閃電傷害', 'Lightning damage'], ChaosDamage: ['混沌傷害', 'Chaos damage'], ElementalDamage: ['元素傷害', 'Elemental damage'],
  Speed: ['速度', 'Speed'], CritChance: ['暴擊率', 'Critical hit chance'], CritMultiplier: ['暴擊傷害加成', 'Critical damage bonus'],
};

/** Name of the item, passive or skill a bonus comes from. */
function modSourceName(r: ModSource): string {
  if (r.kind === 'Item') return itemName({ name: r.source });
  if (r.kind === 'Tree') return passiveName(r.source).replace(/^Node /, t('天賦節點 ', 'Node '));
  if (r.kind === 'Skill') return gemName(r.source);
  return KIND_ZH[r.source] ? t(...KIND_ZH[r.source]) : r.source;
}

const damageType = (s?: string) => s && (DAMAGE_TYPES as readonly string[]).includes(s) ? damageLabel(s as DamageType) : s;

/** The notes PoB appends to its formula lines. */
const NOTES: Array<[RegExp, string]> = [
  [/\(base\)/g, '（基礎）'], [/\(increased\/reduced\)/g, '（增加／減少）'], [/\(more\/less\)/g, '（更多／更少）'],
  [/Portion of total damage:/g, '占總傷害：'],
];
const calcLine = (l: string) => getLang() === 'zh' ? NOTES.reduce((s, [re, to]) => s.replace(re, to), l) : l;

export function DetailPanel({ result, statKey }: { result: AnalyzeResult; statKey?: string }) {
  if (!statKey) {
    return (
      <div className="panel detail empty">
        <h3>{t('數值明細', 'Stat breakdown')}</h3>
        <p className="muted">{t('點選左邊任一數值或上方卡片，就會在這裡顯示它的計算過程與加成來源。', 'Click any stat on the left or a card above to see its calculation and sources of bonuses here.')}</p>
      </div>
    );
  }

  const label = labelFor(result, statKey);
  const main = result.breakdowns[statKey];
  const related: Array<{ key: string; title: string; color?: string; bd: Breakdown }> = [];
  if (DPS_KEYS.has(statKey)) {
    for (const dt of DAMAGE_TYPES) {
      const k = result.breakdowns[`MainHand.${dt}`] ? `MainHand.${dt}` : dt;
      const bd = result.breakdowns[k];
      // Only types that actually contribute (PoB adds a "Portion of total damage" line for those).
      if (bd?.lines.some(l => l.includes('Portion of total damage'))) {
        related.push({ key: k, title: t(`${damageLabel(dt)}傷害`, `${damageLabel(dt)} damage`), color: DAMAGE_COLORS[dt], bd });
      }
    }
    for (const [k, title] of [['MainHand.Speed', t('速度', 'Speed')], ['MainHand.CritEffect', t('暴擊期望', 'Crit effect')]] as const) {
      const bd = result.breakdowns[k];
      if (bd) related.push({ key: k, title, bd });
    }
  }
  const sources = result.sources[sourceKeyFor(statKey) ?? ''];

  return (
    <div className="panel detail">
      <h3>{label}</h3>
      {main && <BreakdownView bd={main} />}
      {related.map(r => (
        <section key={r.key} className="related">
          <h4 style={r.color ? { color: r.color } : undefined}>{r.title}</h4>
          <BreakdownView bd={r.bd} />
        </section>
      ))}
      {!main && related.length === 0 && !sources && <p className="muted">{t('PoB 沒有為這個數值提供明細。', 'PoB provides no breakdown for this stat.')}</p>}
      {sources && <SourcesView rows={sources} />}
      {!sources && sourceKeyFor(statKey) === 'Damage' && (
        <p className="hint">{t('這個技能目前沒有任何「增加 / 更多傷害」的詞綴，傷害完全來自武器與附加傷害。', 'This skill currently has no "increased / more damage" modifiers; its damage comes entirely from the weapon and added damage.')}</p>
      )}
    </div>
  );
}

// Keys the overview cards open that don't appear in PoB's sidebar.
const KEY_LABELS: Record<string, [string, string]> = {
  FullDPS: ['總 DPS', 'Total DPS'], CombinedDPS: ['總 DPS', 'Total DPS'], TotalEHP: ['有效生命（EHP）', 'Effective HP (EHP)'],
  Life: ['生命', 'Life'], EnergyShield: ['能量護盾', 'Energy Shield'], Mana: ['魔力', 'Mana'], Spirit: ['精魂', 'Spirit'],
};

function labelFor(result: AnalyzeResult, key: string): string {
  if (KEY_LABELS[key]) return t(...KEY_LABELS[key]);
  const row = result.sidebar.find(r => 'key' in r && r.key === key);
  if (row && 'label' in row) return stripCodes(statLabel(row.label)).replace(/[:：]$/, '');
  const m = key.match(/^MainHand\.(\w+)$/);
  if (m && (DAMAGE_TYPES as readonly string[]).includes(m[1])) {
    const dl = damageLabel(m[1] as DamageType);
    return t(`${dl}傷害`, `${dl} damage`);
  }
  return key;
}

function BreakdownView({ bd }: { bd: Breakdown }) {
  return (
    <>
      {bd.lines.length > 0 && (
        <ol className="calc-lines">
          {bd.lines.map((l, i) => <li key={i} className={l.startsWith('=') ? 'total' : ''}><PobText text={calcLine(l)} /></li>)}
        </ol>
      )}
      {bd.damageTypes && bd.damageTypes.length > 0 && (
        <table className="dtypes">
          <thead><tr><th>{t('來源', 'Source')}</th><th>{t('基礎', 'Base')}</th><th>{t('增加', 'Inc')}</th><th>{t('更多', 'More')}</th><th>{t('合計', 'Total')}</th></tr></thead>
          <tbody>
            {bd.damageTypes.map((d, i) => (
              <tr key={i}>
                <td>{damageType(d.source)}{d.convSrc ? <small className="muted"> ← {damageType(d.convSrc)}</small> : null}</td>
                <td>{d.base ?? ''}</td><td>{d.inc || ''}</td><td>{d.more || ''}</td><td><b>{d.total ?? ''}</b></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}

function SourcesView({ rows }: { rows: ModSource[] }) {
  const groups = (['BASE', 'INC', 'MORE'] as const)
    .map(type => ({ type, rows: rows.filter(r => r.type === type).sort((a, b) => Math.abs(b.value) - Math.abs(a.value)) }))
    .filter(g => g.rows.length > 0);
  return (
    <section className="sources">
      <h4>{t('加成來源', 'Bonus sources')}</h4>
      {groups.map(g => {
        const total = g.type === 'MORE'
          ? g.rows.reduce((acc, r) => acc * (1 + r.value / 100), 1)
          : g.rows.reduce((acc, r) => acc + r.value, 0);
        return (
          <div key={g.type} className="source-group">
            <div className="source-head">
              <span>{t(...TYPE_ZH[g.type])}</span>
              <span className="source-total">{g.type === 'MORE' ? `× ${num(total, 3)}` : fmtVal(g.type, total)}</span>
            </div>
            <table>
              <tbody>
                {g.rows.map((r, i) => (
                  <tr key={i}>
                    <td className={`val ${r.value < 0 ? 'neg' : 'pos'}`}>{fmtVal(r.type, r.value)}</td>
                    <td><span className={`kind kind-${r.kind.toLowerCase()}`}>{KIND_ZH[r.kind] ? t(...KIND_ZH[r.kind]) : r.kind}</span></td>
                    <td className="src">{r.source ? modSourceName(r) : '—'}</td>
                    <td className="modname muted">{MOD_NAME[r.name] ? t(...MOD_NAME[r.name]) : r.name}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      })}
    </section>
  );
}

function fmtVal(type: ModSource['type'], v: number): string {
  const sign = v >= 0 ? '+' : '';
  const n = Number.isInteger(v) ? String(v) : v.toFixed(1);
  return type === 'BASE' ? `${sign}${n}` : `${sign}${n}%`;
}
