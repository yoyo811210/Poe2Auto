// Sensitivity analysis sections (nearby passives, affix values, gear contribution) used by the check-up
// page, and the "what's missing" comparison against a target build.
import { arrow } from '../format.ts';
import { useEffect, useState } from 'react';
import type { BuildDiff, GuideNode, GuideStep, StatDelta, UpgradeReport } from '../../../shared/types.ts';
import { compare } from '../api.ts';
import { gemArt, itemArt } from '../art.ts';
import { GemHint, GemIcon, ItemHint, ItemIcon, rarityClass } from './Art.tsx';
import { t } from '../i18n.ts';
import { TradeButton } from './Trade.tsx';
import { DefChanges } from './Survival.tsx';
import { itemName, modLine, passiveTitle, slotLabel } from '../names.ts';

function Pct({ v }: { v: number }) {
  if (Math.abs(v) < 0.05) return <span className="faint">—</span>;
  return <span className={v > 0 ? 'pos' : 'neg'}>{arrow(v)}{v > 0 ? '+' : ''}{v.toFixed(1)}%</span>;
}

/** Bar scaled to the biggest value in the table. */
function Bar({ v, max, kind }: { v: number; max: number; kind: 'dps' | 'ehp' }) {
  const w = max > 0 ? Math.max(0, Math.min(100, (v / max) * 100)) : 0;
  return <span className="up-bar"><span className={`up-bar-fill ${kind}`} style={{ width: `${w}%` }} /></span>;
}

/** One number with its bar: percent change, optional per-point value and defence changes. */
export function Metric({ label, v, max, kind, per, def, maxDef = 3 }: { label: string; v: number; max: number; kind: 'dps' | 'ehp'; per?: number; def?: StatDelta['def']; maxDef?: number }) {
  return (
    <div className={`up-metric ${kind} ${Math.abs(v) < 0.05 ? 'none' : ''}`}>
      <div className="up-metric-top"><span className="up-metric-label">{label}</span><Pct v={v} /></div>
      <Bar v={v} max={max} kind={kind} />
      {per !== undefined && Math.abs(v) >= 0.05 && <span className="faint up-per">{t('每點 {v}%', '{v}% / pt', { v: (per > 0 ? '+' : '') + per.toFixed(1) })}</span>}
      <DefChanges def={def} max={maxDef} />
    </div>
  );
}

const maxOf = (xs: number[]) => Math.max(0, ...xs);

type Sort = 'value' | 'dps' | 'ehp';

const GROUP_ZH: Record<string, [string, string]> = {
  offence: ['輸出', 'Offence'], defence: ['防禦', 'Defence'], attribute: ['屬性', 'Attributes'],
};

/** Unallocated passives within reach, with what each (and its path) does. */
export function PassivesList({ report }: { report: UpgradeReport }) {
  const [sort, setSort] = useState<Sort>('value');
  const passives = [...report.passives].sort((a, b) =>
    sort === 'dps' ? b.dpsPct / b.cost - a.dpsPct / a.cost
      : sort === 'ehp' ? b.ehpPct / b.cost - a.ehpPct / a.cost
        : 0);
  return (
    <>
      <div className="up-toolbar">
        <p className="muted small">{t('還沒點、10 點內走得到的天賦。百分比是「連同路上的點一起點」之後的變化。', 'Unallocated passives reachable within 10 points. Percentages include the points on the way.')}</p>
        <label className="small up-sort">{t('排序', 'Sort')}
          <select value={sort} onChange={e => setSort(e.target.value as Sort)}>
            <option value="value">{t('每點綜合', 'Combined per point')}</option>
            <option value="dps">{t('每點 DPS', 'DPS per point')}</option>
            <option value="ehp">{t('每點 EHP', 'EHP per point')}</option>
          </select>
        </label>
      </div>
      {passives.length === 0 ? <p className="muted">{t('附近沒有會改變 DPS 或 EHP 的天賦。', 'No nearby passives change DPS or EHP.')}</p> : (
        <ul className="up-list">
          {passives.map((p, i) => (
            <li key={p.id} className="up-row" title={p.stats.join('\n')}>
              <div className="up-row-main">
                <div className="up-row-title">
                  {i < 3 ? <span className="up-rank">{i + 1}</span> : <span className={`node-dot ${p.kind}`} />}
                  <span className={`up-name ${p.kind}`}>{passiveTitle(p)}</span>
                  <span className="cost-chip">{t('{n} 點', '{n} pts', { n: p.cost })}</span>
                </div>
                <div className="faint small up-stats">{p.stats.map(modLine).join(' · ')}</div>
              </div>
              <Metric label="DPS" v={p.dpsPct} max={maxOf(passives.map(x => x.dpsPct))} kind="dps" per={p.dpsPct / p.cost} />
              <Metric label="EHP" v={p.ehpPct} max={maxOf(passives.map(x => x.ehpPct))} kind="ehp" per={p.ehpPct / p.cost} def={p.def} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** What one extra affix of each kind would do (measured on a belt). */
export function AffixValues({ report }: { report: UpgradeReport }) {
  const stats = [...report.stats].sort((a, b) => a.group.localeCompare(b.group) || (b.dpsPct + b.ehpPct) - (a.dpsPct + a.ehpPct));
  return (
    <>
      <p className="muted small">{t('在腰帶上多加一條詞綴時的變化，用來判斷換裝時該優先找哪種詞綴。沒效果的詞綴不列出。', 'Change when one extra affix is added to a belt, to show which affixes to prioritize when upgrading gear. Affixes with no effect are not listed.')}</p>
      <div className="stat-groups">
        {['offence', 'defence', 'attribute', ...new Set(stats.map(s => s.group))].filter((g, i, a) => a.indexOf(g) === i && stats.some(s => s.group === g)).map(group => {
          const list = stats.filter(s => s.group === group);
          return (
            <section key={group} className={`stat-group ${group}`}>
              <h4>{GROUP_ZH[group] ? t(...GROUP_ZH[group]) : group}<span className="faint small"> · {list.length}</span></h4>
              <ul className="up-list compact">
                {list.map(s => (
                  <li key={s.mod} className="up-row">
                    <div className="up-row-main"><span className="stat-mod">{modLine(s.mod)}</span></div>
                    <Metric label="DPS" v={s.dpsPct} max={maxOf(stats.map(x => x.dpsPct))} kind="dps" />
                    <Metric label="EHP" v={s.ehpPct} max={maxOf(stats.map(x => x.ehpPct))} kind="ehp" def={s.def} maxDef={2} />
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </>
  );
}

/** How much each equipped item adds; the weakest first (the best candidates to replace). */
export function GearContribution({ report }: { report: UpgradeReport }) {
  const gear = [...report.gear].sort((a, b) => (a.dpsPct + a.ehpPct) - (b.dpsPct + b.ehpPct));
  return (
    <>
      <p className="muted small">{t('拿掉這件裝備會少掉多少。貢獻最低的排最前面，最值得先換。', 'How much you lose by removing each item. The lowest contributions come first: the best candidates to replace.')}</p>
      <div className="gear-cards">
        {gear.map((g, i) => {
          const first = i < 2 && g.rarity !== 'UNIQUE';
          return (
            <div key={g.slot} className={`gear-card ${first ? 'replace-first' : ''}`}>
              <div className="gear-card-head">
                <ItemIcon art={itemArt({ base: g.base, title: g.title, rarity: g.rarity })} label={g.name} scale={0.55}
                  className={rarityClass(g.rarity)} hint={<ItemHint name={g.name} rarity={g.rarity} base={g.base} sub={g.slot} />} />
                <div className="gear-card-name">
                  <span className="faint small">{slotLabel(g.slot)}</span>
                  <b className={rarityClass(g.rarity)}>{itemName(g)}</b>
                </div>
                {first && <span className="replace-badge">{t('建議先換', 'Replace first')}</span>}
              </div>
              <Metric label={t('DPS 貢獻', 'DPS')} v={g.dpsPct} max={maxOf(gear.map(x => x.dpsPct))} kind="dps" />
              <Metric label={t('EHP 貢獻', 'EHP')} v={g.ehpPct} max={maxOf(gear.map(x => x.ehpPct))} kind="ehp" def={g.def} />
              {g.rarity === 'UNIQUE' && <div className="faint small" title={t('傳奇常是為了特殊效果而穿，PoB 不一定算得出來；低貢獻不代表該換', 'Uniques are often worn for an effect PoB may not model; a low number does not mean it should go')}>{t('傳奇：看特殊效果再決定', 'Unique: judge by its effect')}</div>}
              <div className="gear-card-foot"><TradeButton target={{ slot: g.slot, label: g.slot }} /></div>
            </div>
          );
        })}
      </div>
    </>
  );
}

function nodeText(n: GuideNode) {
  return n.kind === 'attribute' ? (n.stats[0] ?? n.name) : n.name;
}

function StepList({ steps }: { steps: GuideStep[] }) {
  return (
    <ol className="diff-steps">
      {steps.map(s => (
        <li key={s.key} className={s.disconnected ? 'disconnected' : ''}>
          {s.path.length > 0 && <span className="faint">{s.path.map(nodeText).join(' → ')} → </span>}
          {s.target ? <b className={`up-name ${s.target.kind}`}>{passiveTitle(s.target)}</b> : null}
          {s.disconnected && <span className="warn-text small">{t('（沒有連到你的天賦樹）', '(not connected to your passive tree)')}</span>}
        </li>
      ))}
    </ol>
  );
}

export function MissingPanel({ ownCode, targetCode }: { ownCode: string; targetCode: string }) {
  const [diff, setDiff] = useState<BuildDiff>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    let cancelled = false;
    setError(undefined);
    compare({ code: ownCode, targetCode })
      .then(d => { if (!cancelled) setDiff(d); })
      .catch(e => { if (!cancelled) setError((e as Error).message); });
    return () => { cancelled = true; };
  }, [ownCode, targetCode]);

  if (error) return <div className="error">{error}</div>;
  if (!diff) return <p className="muted">{t('比對中…', 'Comparing…')}</p>;

  const missingCount = diff.targetPassives - diff.matchedPassives;
  const skillProblems = diff.skills.filter(s => !s.ok);
  return (
    <div className="missing">
      {diff.warnings.length > 0 && <ul className="warnings">{diff.warnings.map((w, i) => <li key={i}>⚠ {w}</li>)}</ul>}
      <p className="muted">
        {t('天賦已符合 {a}/{b}', 'Passives matched: {a}/{b}', { a: diff.matchedPassives, b: diff.targetPassives })}
        {missingCount > 0 ? t('，還差 {n} 點', ', {n} still missing', { n: missingCount }) : t('，全部點齊了', ', all allocated')}
        {diff.extraPassives.length > 0 ? t('；多點了 {n} 點（目標沒有）', '; {n} extra not in the target', { n: diff.extraPassives.length }) : ''}{t('。', '.')}
      </p>

      {diff.missingSteps.length > 0 && (<><h4>{t('還沒點的天賦（照順序）', 'Passives still to allocate (in order)')}</h4><StepList steps={diff.missingSteps} /></>)}
      {diff.missingAscendancy.length > 0 && (<><h4>{t('還沒點的昇華', 'Ascendancy passives still to allocate')}</h4><StepList steps={diff.missingAscendancy} /></>)}

      <h4>{t('技能與寶石', 'Skills and gems')}</h4>
      {skillProblems.length === 0 ? <p className="muted">{t('技能和輔助寶石都符合。', 'Skills and support gems all match.')}</p> : (
        <ul className="diff-skills">
          {skillProblems.map(s => (
            <li key={s.name} className="diff-skill">
              <GemIcon src={gemArt(s.gameId)} name={s.name} size={36} badge={s.targetLevel} dim={!s.have}
                hint={<GemHint name={s.name} level={s.targetLevel} />} />
              {!s.have ? <span className="neg">{t('還沒有這個技能', 'Skill not yet obtained')}{s.targetLevel ? t('（目標 {n} 級）', ' (target level {n})', { n: s.targetLevel }) : ''}</span> : (
                <>
                  {(s.level ?? 0) < (s.targetLevel ?? 0) && <span className="muted">{t('等級', 'Level')} {s.level} → {s.targetLevel}</span>}
                  {s.missingSupports.length > 0 && (
                    <span className="diff-gems"><span className="neg">{t('缺', 'Missing')}</span>
                      {s.missingSupports.map((g, i) => <GemIcon key={i} src={gemArt(g.gameId)} name={g.name} size={28}
                        hint={<GemHint name={g.name} support />} />)}
                    </span>
                  )}
                  {s.extraSupports.length > 0 && (
                    <span className="diff-gems muted">{t('目前多插', 'Extra supports')}
                      {s.extraSupports.map((g, i) => <GemIcon key={i} src={gemArt(g.gameId)} name={g.name} size={24} dim
                        hint={<GemHint name={g.name} support />} />)}
                    </span>
                  )}
                </>
              )}
            </li>
          ))}
        </ul>
      )}

      {diff.extraPassives.length > 0 && (
        <details>
          <summary className="muted">{t('目標沒有、你多點的天賦（可考慮洗掉）', 'Passives you have that the target does not (consider respeccing)')}</summary>
          <p className="small">{diff.extraPassives.map(nodeText).join(t('、', ', '))}</p>
        </details>
      )}
    </div>
  );
}
