// Audit sections used by the check-up page: PoB's panel vs sustainable numbers and what inflates them,
// hardcore risks, rune / soul core balancing, skill / Spirit contributions and passives to give back.
// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
import { useEffect, useState, type ReactNode } from 'react';
import type { AuditNote, AuditResult, InsightsResult, RuneResult } from '../../../shared/brainTypes.ts';
import { brain } from '../api.ts';
import { compact } from '../format.ts';
import { t, useLang } from '../i18n.ts';
import { baseName, gemName, modLine, passiveName, passiveTitle, slotLabel } from '../names.ts';
import { GROUPS } from './SettingsPanel.tsx';
// Every PoB combat setting's label in Chinese, for settings the panel above does not list.
import zhConfig from '../../../shared/zh-config-labels.json';
const CONFIG_ZH = (zhConfig as unknown as { labels: Record<string, string> }).labels;

const CONFIG_LABEL = new Map(GROUPS.flatMap(g => g.opts.map(o => [o.key, [o.zh, o.en] as [string, string]])));
export const SEVERITY: Record<string, [string, string]> = {
  critical: ['致命', 'Critical'], high: ['高', 'High'], medium: ['中', 'Medium'], info: ['提示', 'Info'],
};
const OBJECTIVES: Array<[RuneResult['objective'], string, string]> = [
  ['gaps', '只補缺口', 'Fill gaps only'], ['balanced', '平衡', 'Balanced'], ['dps', '傷害優先', 'Damage first'], ['ehp', '防禦優先', 'Defence first'],
];

export function culpritLabel(c: AuditResult['culprits'][number]): string {
  if (c.category === 'flask' || c.category === 'charm') {
    const [slot, ...rest] = c.label.split(': ');
    return `${slotLabel(slot)}${t('：', ': ')}${baseName(rest.join(': '))}${t('（開著）', ' (active)')}`;
  }
  const known = CONFIG_LABEL.get(c.key);
  if (known) return t(...known);
  const zh = c.key ? CONFIG_ZH[c.key]?.replace(/[？：]$/, '') : undefined;
  return zh ? t(zh, c.label) : c.label;
}

/** A note's text with the gem / setting names inside it in the UI language. */
export function noteText(n: AuditNote, a?: AuditResult): string {
  let s = n.text;
  for (const term of n.terms ?? []) {
    const c = term.culprit ? a?.culprits.find(x => x.id === term.culprit) : undefined;
    const shown = term.gem ? gemName(term.en) : c ? culpritLabel(c) : term.en;
    if (shown !== term.en) s = s.split(term.en).join(shown);
  }
  return s;
}

/** Rune / soul core name ("None" = an empty socket). */
const runeName = (en: string) => (en === 'None' ? t('空孔', 'empty') : baseName(en));

export const pct = (v: number) => `${v > 0 ? '+' : ''}${Math.abs(v) >= 10 ? v.toFixed(0) : v.toFixed(1)}%`;

/** One brain call: reruns when `deps` change; `enabled` false waits (for the slow, on-request ones). */
export function useBrain<T>(fn: string, args: Record<string, unknown>, deps: unknown[], enabled = true) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    setData(undefined);
    setError(undefined);
    brain<T>(fn, args).then(d => { if (!cancelled) setData(d); }).catch(e => { if (!cancelled) setError((e as Error).message); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, enabled]);
  return { data, error };
}

/** What inflates PoB's panel numbers, and the other notes of the audit. */
export function InflationSection({ a }: { a: AuditResult }) {
  useLang();
  const shown = a.culprits.filter(c => Math.abs(c.dpsInflationPct) >= 0.5 || Math.abs(c.ehpInflationPct) >= 0.5);
  return (
    <div className="brain-audit">
      <p className="faint small">{t('把樂觀的戰鬥設定（敵人狀態、充能球、近期擊殺、開著的藥劑／護符、自訂詞綴、改過的敵人抗性…）逐項關掉並改用巔峰首領，量出每項讓 DPS／EHP 灌水多少，再全部一起關掉，得到可持續的數字。',
        'Switches off each optimistic setting (enemy conditions, charges, killed recently, active flasks / charms, custom mods, edited enemy resistances…) and uses a pinnacle boss, measuring how much each inflates DPS / EHP, then all together for the sustainable numbers.')}</p>
      <h4>{t('灌水來源', 'What inflates the numbers')}</h4>
      {shown.length === 0
        ? <p className="faint small">{t('沒有找到灌水的設定。', 'No inflating settings found.')}</p>
        : (
          <table className="audit-table small">
            <thead><tr><th>{t('設定', 'Setting')}</th><th>DPS</th><th>EHP</th></tr></thead>
            <tbody>
              {shown.map(c => (
                <tr key={c.id}>
                  <td>{culpritLabel(c)}</td>
                  <td className={c.dpsInflationPct > 0 ? 'neg' : ''}>{pct(c.dpsInflationPct)}</td>
                  <td className={c.ehpInflationPct > 0 ? 'neg' : ''}>{pct(c.ehpInflationPct)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      {a.warnings.length > 0 && (
        <>
          <h4>{t('注意', 'Warnings')}</h4>
          <ul className="audit-list">{a.warnings.map((w, i) => <li key={i}>{noteText(w, a)}</li>)}</ul>
        </>
      )}
      {a.higherGroups.length > 0 && (
        <p className="small">{t('另一個技能群組的可持續 DPS 高很多：', 'Another skill group does far more sustainable DPS: ')}
          {a.higherGroups.map(g => `${gemName(g.skill)} ${compact(g.dps)}`).join(t('、', ', '))}</p>
      )}
      {a.weaponSwap && (
        <p className="small">{t('另一組武器：DPS {d}、EHP {e}', 'Other weapon set: DPS {d}, EHP {e}', { d: compact(a.weaponSwap.dps), e: compact(a.weaponSwap.ehp) })}
          {a.weaponSwap.warnings.map((w, i) => <span key={i} className="neg"> · {w}</span>)}</p>
      )}
    </div>
  );
}

/** Hardcore risks, worst first. */
export function HcRiskList({ a }: { a: AuditResult }) {
  useLang();
  return a.hc.risks.length === 0
    ? <p className="ok small">{t('沒有發現明顯風險。', 'No obvious risks found.')}</p>
    : <ul className="audit-list">{a.hc.risks.map((r, i) => <li key={i}><span className={`sev sev-${r.severity}`}>{t(...SEVERITY[r.severity])}</span> {r.text}</li>)}</ul>;
}

/** Rune / soul core balancing (on request: it tries every rune in every socket). */
export function RuneSection({ code, mainSkill }: { code: string; mainSkill?: number }) {
  useLang();
  const [objective, setObjective] = useState<RuneResult['objective']>('gaps');
  const [on, setOn] = useState(false);
  const runes = useBrain<RuneResult>('runes', { code, mainSkill, objective }, [code, mainSkill, objective], on);
  return (
    <section className="panel rune-section">
      <h3>{t('符文與靈魂核心配平', 'Runes & soul cores')}</h3>
      <p className="faint small">{t('每個符文孔都試過所有放得進去的符文與靈魂核心（每種效果取你等級能用的最高階），先補抗性到上限、混沌抗性到 60%、屬性需求，再依目標提升 DPS／EHP；全部由 PoB 實際計算。沒有孔的裝備假設有一般數量的孔（胸甲 2、頭盔／手套／鞋子 1、武器 2）。',
        'Every rune socket is tried with every rune and soul core that fits (best tier per effect at your level): resistances to cap, chaos to 60% and attribute requirements first, then the objective; all measured by PoB. Gear without sockets is assumed to have the usual number (body 2, helmet / gloves / boots 1, weapon 2).')}</p>
      <div className="seg">
        {OBJECTIVES.map(([k, zh, en]) => <button key={k} className={objective === k ? 'on' : ''} onClick={() => { setObjective(k); setOn(true); }}>{t(zh, en)}</button>)}
        {!on && <button className="primary" onClick={() => setOn(true)}>{t('開始配平', 'Optimise')}</button>}
      </div>
      {runes.error && <div className="error">{runes.error}</div>}
      {on && !runes.data && !runes.error && <p className="muted small">{t('試算中（約 5–20 秒）…', 'Trying runes (about 5–20 s)…')}</p>}
      {runes.data && (
        runes.data.changes.length === 0
          ? <p className="faint small">{t('目前的符文已經是最好的（或沒有可用的孔）。', 'Your runes are already the best choice (or there are no sockets).')}</p>
          : (
            <>
              <ul className="audit-list small">
                {runes.data.changes.map((c, i) => (
                  <li key={i}><b>{slotLabel(c.slot)}</b> #{c.socket}{t('：', ': ')}{runeName(c.from)} → <b>{runeName(c.to)}</b>{c.assumedSocket && <span className="faint">{t('（假設的孔）', ' (assumed socket)')}</span>}</li>
                ))}
              </ul>
              <p className="small">DPS {compact(runes.data.before.dps)} → <b>{compact(runes.data.after.dps)}</b> · EHP {compact(runes.data.before.ehp)} → <b>{compact(runes.data.after.ehp)}</b> ·{' '}
                {t('抗性', 'Res')} {runes.data.after.res.fire}/{runes.data.after.res.cold}/{runes.data.after.res.lightning}/{runes.data.after.res.chaos}%
                {runes.data.before.attrShort > 0 && <> · {t('屬性缺口', 'Attribute gap')} {runes.data.before.attrShort} → {runes.data.after.attrShort}</>}</p>
            </>
          )
      )}
    </section>
  );
}

/** Skill / support / Spirit / passive analysis, started on request and shared by two sections. */
export function useInsights(code: string, mainSkill?: number) {
  const [on, setOn] = useState(false);
  useEffect(() => { setOn(false); }, [code, mainSkill]);
  const r = useBrain<InsightsResult>('insights', { code, mainSkill }, [code, mainSkill], on);
  return { ...r, on, start: () => setOn(true) };
}
export type Insights = ReturnType<typeof useInsights>;

function InsightsGate({ ins, children }: { ins: Insights; children: (d: InsightsResult) => ReactNode }) {
  if (!ins.on) return <button className="primary" onClick={ins.start}>{t('開始分析', 'Analyse')}</button>;
  if (ins.error) return <div className="error">{ins.error}</div>;
  if (!ins.data) return <p className="muted small">{t('計算中…', 'Calculating…')}</p>;
  return <>{children(ins.data)}</>;
}

/** Each skill group and each support of the main skill switched off once; Spirit knapsack; weapon-set passives. */
export function SkillInsights({ ins }: { ins: Insights }) {
  useLang();
  return (
    <div className="insights">
      <p className="faint small">{t('每個技能群組和主技能的每個輔助都關掉一次量貢獻；有保留精魂的技能用 0/1 背包挑出精魂內最值得開的組合。',
        'Each skill group and each support of the main skill is switched off once to measure it; Spirit-reserving skills go through a 0/1 knapsack for the best set within your Spirit.')}</p>
      <InsightsGate ins={ins}>{d => (
        <>
          <h4>{t('技能群組的貢獻', 'Skill group contributions')}</h4>
          <table className="audit-table small">
            <thead><tr><th>{t('技能', 'Skill')}</th><th>DPS</th><th>EHP</th><th>{t('精魂', 'Spirit')}</th></tr></thead>
            <tbody>{d.groups.map(g => (
              <tr key={g.index}><td>{gemName(g.name)}{g.main && <span className="faint">{t('（主技能）', ' (main)')}</span>}</td>
                <td>{g.main ? '—' : pct(g.dpsPct)}</td><td>{pct(g.ehpPct)}</td><td>{g.spiritCost || ''}</td></tr>
            ))}</tbody>
          </table>
          {d.supports.length > 0 && (
            <>
              <h4>{t('主技能的輔助（貢獻少的在前）', 'Main skill supports (weakest first)')}</h4>
              <ul className="audit-list small">{d.supports.map(s => <li key={s.name}>{gemName(s.name)} <b className={s.dpsPct < 3 ? 'neg' : ''}>{pct(s.dpsPct)}</b> DPS</li>)}</ul>
            </>
          )}
          {d.spirit && (
            <>
              <h4>{t('精魂分配（{u}/{m}）', 'Spirit ({u}/{m})', { u: d.spirit.used, m: d.spirit.max })}</h4>
              <ul className="audit-list small">{d.spirit.groups.map(g => (
                <li key={g.index}><span className={g.keep ? 'ok' : 'neg'}>{g.keep ? t('保留', 'Keep') : t('關掉', 'Drop')}</span> {gemName(g.name)} · {g.cost} {t('精魂', 'Spirit')} · DPS {pct(g.dpsPct)} · EHP {pct(g.ehpPct)}</li>
              ))}</ul>
            </>
          )}
          <h4>{t('武器組天賦', 'Weapon-set passives')}</h4>
          <p className="small">{t('組 1：{a}/{l}　組 2：{b}/{l}', 'Set 1: {a}/{l}   Set 2: {b}/{l}', { a: d.weaponSets.set1, b: d.weaponSets.set2, l: d.weaponSets.limit })}</p>
          {d.weaponSets.notes.map((n, i) => <p key={i} className="faint small">{n}</p>)}
        </>
      )}</InsightsGate>
    </div>
  );
}

/** Passives that cost the least to give back (to spend elsewhere). */
export function PruneList({ ins }: { ins: Insights }) {
  useLang();
  const sign = (v: number) => (Math.abs(v) < 0.05 ? '0%' : `${v > 0 ? '−' : '+'}${Math.abs(v).toFixed(1)}%`);
  return (
    <div className="insights">
      <h4>{t('可以洗掉的天賦（幾乎沒在幫你）', 'Passives you could respec (barely helping you)')}</h4>
      <p className="faint small">{t('引擎把每個天賦（連同只為了走到它而點的路徑）逐一拿掉重算，下面是拿掉後 DPS 和 EHP 掉最少的。掉 0% 代表這些點數目前等於白花：洗掉後把點數拿去點上面「附近值得點的天賦」，通常能換到更多提升。洗點要花金幣，先確認不是為了屬性需求、移動速度或還沒算進去的效果才點的。',
        'Each passive (with the path taken only to reach it) is removed and the build recalculated; these lose the least DPS and EHP. A 0% loss means those points currently do nothing for you: respec them into the passives worth taking above, which usually gains more. Respeccing costs gold, so first check they were not taken for attribute requirements, movement speed or effects the numbers do not cover.')}</p>
      <InsightsGate ins={ins}>{d => (
        <table className="up-table prune-table small">
          <thead><tr>
            <th>{t('天賦', 'Passive')}</th><th className="num">{t('點數', 'Points')}</th>
            <th className="num">{t('拿掉後 DPS', 'DPS if removed')}</th><th className="num">{t('拿掉後 EHP', 'EHP if removed')}</th><th>{t('注意', 'Note')}</th>
          </tr></thead>
          <tbody>{d.prune.slice(0, 10).map(p => (
            <tr key={p.id}>
              <td><b>{passiveTitle({ name: p.name, id: p.id, kind: p.kind === 'Notable' ? 'notable' : 'normal', stats: p.stats })}</b>
                {p.stats?.length ? <div className="faint">{p.stats.map(modLine).join('；')}</div> : null}</td>
              <td className="num">{p.points}{p.points > 1 && <span className="faint">{t('（含路徑）', ' (with path)')}</span>}</td>
              <td className={`num ${p.dpsLossPct >= 0.05 ? 'neg' : ''}`}>{sign(p.dpsLossPct)}</td>
              <td className={`num ${p.ehpLossPct >= 0.05 ? 'neg' : ''}`}>{sign(p.ehpLossPct)}</td>
              <td className="faint">{p.attributes ? t('有給屬性：洗掉前確認裝備和寶石的需求還夠', 'Gives attributes: check gear and gem requirements still hold') : p.dpsLossPct < 0.05 && p.ehpLossPct < 0.05 ? t('目前沒有作用', 'No effect right now') : ''}</td>
            </tr>
          ))}</tbody>
        </table>
      )}</InsightsGate>
    </div>
  );
}
