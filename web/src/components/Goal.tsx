// Goal page: what build the player has now, the build they work towards (a stronger version of the
// same build, or another build), and the route there one piece at a time.
import { useEffect, useMemo, useState } from 'react';
import type { AnalyzeResult, BossCheck, BuildGoal, LibraryEntryView, SurvivalCheck, TransitionReport, TransitionStep } from '../../../shared/types.ts';
import { bossCheck, transition } from '../api.ts';
import { arrow, damageLabel, type DamageType } from '../format.ts';
import { t, useLang } from '../i18n.ts';
import { classLabel, gemName, itemName, slotLabel } from '../names.ts';
import { ARCHETYPE_LABEL } from '../outputStats.ts';
import { checkText } from './Survival.tsx';

const GOAL_KEY = 'poe2auto.goal';

export function loadGoal(): BuildGoal | undefined {
  try {
    const g = JSON.parse(localStorage.getItem(GOAL_KEY) ?? '') as BuildGoal;
    return g && typeof g.code === 'string' && g.code.length > 10 ? g : undefined;
  } catch { return undefined; }
}

export function storeGoal(g: BuildGoal | undefined): void {
  try {
    if (g) localStorage.setItem(GOAL_KEY, JSON.stringify(g));
    else localStorage.removeItem(GOAL_KEY);
  } catch { /* storage full or blocked: the goal lasts this session only */ }
}

const fmt = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : n >= 1e4 ? `${(n / 1e3).toFixed(1)}k` : Math.round(n).toLocaleString());
const pct = (p?: number) => (p === undefined || !Number.isFinite(p) ? '' : `${arrow(p)}${p >= 0 ? '+' : ''}${p.toFixed(Math.abs(p) < 10 ? 1 : 0)}%`);
const mainGem = (e: LibraryEntryView) => e.template.skills.find(s => s.main)?.gems[0] ?? e.template.skills[0]?.gems[0];
const entryName = (e: LibraryEntryView) => (e.kind !== 'archetype' ? gemName(e.name.en) : t(e.name.zh, e.name.en));
const ascOf = (e: LibraryEntryView) => e.template.ascendancy || e.template.class;
const checkTitle = (id: string) => checkText({ id, status: 'bad', group: 'survival' } as SurvivalCheck).title;

/** 'Title, Base' from the engine; the library's rare items are all titled 'Composed <slot>'. */
function gearName(full: string, rarity?: string): string {
  const [title, base] = full.split(', ');
  if (/^Composed /.test(title) && base) return t('稀有 {b}', 'Rare {b}', { b: itemName({ name: base, base }) });
  return itemName({ name: title, base, rarity });
}

function stepLabel(s: TransitionStep): string {
  switch (s.kind) {
    case 'tree': return t('天賦樹（含昇華與珠寶）', 'Passive tree (with ascendancy and jewels)');
    case 'skills': return t('技能與輔助寶石', 'Skills and support gems');
    case 'treeSkills': return t('天賦樹＋技能一起換', 'Passive tree and skills together');
    default: return `${slotLabel(s.slot)}${t('：', ': ')}${s.name ? gearName(s.name, s.rarity) : t('拿掉', 'remove')}`;
  }
}

export function GoalPanel({ result, ownCode, goal, onGoal, onOpenLibrary, onPreview, planCode, planName }: {
  result: AnalyzeResult;
  ownCode: string;
  goal?: BuildGoal;
  onGoal: (g: BuildGoal | undefined) => void;
  /** Opens the library to pick a goal. */
  onOpenLibrary: () => void;
  /** Analyse a code without replacing the user's own build. */
  onPreview: (code: string, name: string) => void;
  /** An imported .build plan, offered as a goal. */
  planCode?: string;
  planName?: string;
}) {
  useLang();
  const [entries, setEntries] = useState<LibraryEntryView[]>();
  const [mode, setMode] = useState<'advance' | 'switch'>(goal?.mode ?? 'advance');
  const [paste, setPaste] = useState('');
  const [route, setRoute] = useState<TransitionReport>();
  const [routeErr, setRouteErr] = useState<string>();
  const [routeBusy, setRouteBusy] = useState(false);

  useEffect(() => {
    void window.poe2auto?.library().then(r => { if (r.ok) setEntries(r.value.entries.filter(e => !e.error && e.code)); });
  }, []);

  const info = result.info;
  const asc = info.ascendancy && info.ascendancy !== 'None' ? info.ascendancy : info.class;
  const main = info.mainSkill ?? info.skills.find(g => g.index === info.mainSocketGroup)?.gems.find(g => !g.support)?.name;

  // Library builds with the same main skill (same ascendancy first), strongest against bosses first.
  const sameSkill = useMemo(() => (entries ?? [])
    .filter(e => main && mainGem(e) === main && (e.scenarios.boss?.dps ?? 0) > 0)
    .sort((a, b) => Number(ascOf(b) === asc) - Number(ascOf(a) === asc) || b.scenarios.boss.dps - a.scenarios.boss.dps), [entries, main, asc]);
  const closest = sameSkill.find(e => ascOf(e) === asc) ?? sameSkill[0];

  useEffect(() => {
    if (!goal) { setRoute(undefined); return; }
    let live = true;
    setRouteBusy(true); setRouteErr(undefined); setRoute(undefined);
    transition({ code: ownCode, targetCode: goal.code })
      .then(r => { if (live) setRoute(r); })
      .catch(e => { if (live) setRouteErr((e as Error).message); })
      .finally(() => { if (live) setRouteBusy(false); });
    return () => { live = false; };
  }, [goal?.code, ownCode]);

  const setFromEntry = (e: LibraryEntryView, m: 'advance' | 'switch') =>
    onGoal({ mode: m, name: entryName(e) + ' · ' + classLabel(ascOf(e)), code: e.code, libraryId: e.id, forCode: ownCode });

  return (
    <div className="goal">
      <section className="goal-now">
        <h3>{t('你目前的配裝', 'Your current build')}</h3>
        <div className="goal-now-line">
          <b>{main ? gemName(main) : t('（沒有主技能）', '(no main skill)')}</b> · {classLabel(asc)} · {t('等級 {n}', 'Level {n}', { n: info.level })}
          {result.archetype?.tags.map(tag => <span key={tag} className="tag">{t(...ARCHETYPE_LABEL[tag])}</span>)}
        </div>
        {entries && (closest
          ? <div className="muted small">{t('流派庫裡最接近的：', 'Closest in the library: ')}<b>{entryName(closest)} · {classLabel(ascOf(closest))}</b>
              {' '}{t('（打王 DPS {d}，EHP {e}）', '(boss DPS {d}, EHP {e})', { d: fmt(closest.scenarios.boss.dps), e: fmt(closest.scenarios.boss.ehp) })}</div>
          : <div className="muted small">{t('流派庫裡沒有用同一個主技能的流派。', 'No library build uses the same main skill.')}</div>)}
      </section>

      <BossReadiness code={ownCode} mainSkill={info.mainSocketGroup} entries={entries} />

      <section className="goal-pick">
        <h3>{t('目標', 'Goal')}</h3>
        <div className="seg">
          <button className={mode === 'advance' ? 'active' : ''} onClick={() => setMode('advance')}>{t('進階現在的配裝', 'Advance this build')}</button>
          <button className={mode === 'switch' ? 'active' : ''} onClick={() => setMode('switch')}>{t('換到別的配裝', 'Switch to another build')}</button>
        </div>
        {mode === 'advance' ? (
          sameSkill.length ? (
            <table className="goal-cands">
              <thead><tr><th>{t('流派', 'Build')}</th><th>{t('打王 DPS', 'Boss DPS')}</th><th>EHP</th><th /></tr></thead>
              <tbody>
                {sameSkill.slice(0, 8).map(e => (
                  <tr key={e.id} className={goal?.libraryId === e.id ? 'on' : ''}>
                    <td>{entryName(e)} · {classLabel(ascOf(e))}{ascOf(e) !== asc && <span className="faint small"> {t('（不同昇華）', '(other ascendancy)')}</span>}</td>
                    <td>{fmt(e.scenarios.boss.dps)}</td>
                    <td>{fmt(e.scenarios.boss.ehp)}</td>
                    <td><button className="ghost small" onClick={() => setFromEntry(e, 'advance')}>{goal?.libraryId === e.id ? t('目前目標', 'Current goal') : t('設為目標', 'Set as goal')}</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <p className="muted small">{entries ? t('流派庫沒有同技能的流派可以當進階目標；可以改用「換到別的配裝」，或貼上別人的 PoB 分享碼。', 'The library has no build with this skill to advance to; use "Switch to another build" or paste someone\'s PoB code.') : t('讀取流派庫…', 'Loading the library…')}</p>
        ) : (
          <div className="goal-switch">
            <button className="ghost" onClick={onOpenLibrary}>{t('從流派庫挑…', 'Pick from the library…')}</button>
            {planCode && <button className="ghost" onClick={() => onGoal({ mode: 'switch', name: planName || t('匯入的規劃', 'Imported plan'), code: planCode, forCode: ownCode })}>
              {t('用匯入的規劃「{n}」', 'Use the imported plan "{n}"', { n: planName || '.build' })}</button>}
            <div className="goal-paste">
              <input value={paste} onChange={e => setPaste(e.target.value)} placeholder={t('或貼上目標的 PoB 分享碼', 'Or paste the goal\'s PoB code')} />
              <button className="ghost" disabled={paste.trim().length < 20}
                onClick={() => { onGoal({ mode: 'switch', name: t('貼上的配裝', 'Pasted build'), code: paste.trim(), forCode: ownCode }); setPaste(''); }}>{t('設為目標', 'Set as goal')}</button>
            </div>
          </div>
        )}
      </section>

      {goal && (
        <section className="goal-route">
          <div className="goal-route-head">
            <h3>{t('目標：{n}', 'Goal: {n}', { n: goal.name })}</h3>
            <button className="ghost small" onClick={() => onPreview(goal.code, goal.name)}>{t('看目標的完整配裝', 'Open the goal build')}</button>
            <button className="link small" onClick={() => onGoal(undefined)}>{t('清除目標', 'Clear goal')}</button>
          </div>
          {routeBusy && <p className="muted">{t('PoB 正在逐步把目標的天賦、技能、裝備換到你的配裝上試算…', 'PoB is moving the goal\'s tree, skills and gear onto your build one piece at a time…')}</p>}
          {routeErr && <div className="error">{routeErr}</div>}
          {route && <RouteView route={route} onPreview={onPreview} />}
        </section>
      )}
    </div>
  );
}

function RouteView({ route: r, onPreview }: { route: TransitionReport; onPreview: (code: string, name: string) => void }) {
  const row = (label: string, n: TransitionReport['start']) => (
    <tr><td>{label}</td><td>{fmt(n.dps)}</td><td>{fmt(n.ehp)}</td><td>{fmt(n.life)}{n.es > 0 ? ` / ${fmt(n.es)}` : ''}</td>
      <td className="small">{n.bad.length ? n.bad.map(checkTitle).join(t('、', ', ')) : '✔'}</td></tr>
  );
  return (
    <>
      <p className="muted small">{t('數字都是對終局首領算的，用你的等級和戰鬥設定。', 'All numbers are against a pinnacle boss, at your level and combat settings.')}</p>
      <table className="goal-sum">
        <thead><tr><th /><th>{t('打王 DPS', 'Boss DPS')}</th><th>EHP</th><th>{t('生命 / 護盾', 'Life / ES')}</th><th>{t('不及格的檢查', 'Failing checks')}</th></tr></thead>
        <tbody>
          {row(t('你現在', 'You now'), r.start)}
          {row(t('照順序全部換完', 'After every step'), r.final)}
          {row(t('目標原本的數字', 'The goal as published'), r.target)}
        </tbody>
      </table>
      <ul className="goal-facts small">
        {!r.sameMainSkill && r.targetMainSkill && <li>{t('主技能會從 {a} 換成 {b}。', 'Main skill changes from {a} to {b}.', { a: gemName(r.mainSkill), b: gemName(r.targetMainSkill) })}</li>}
        {!r.respec.sameClass && <li>{t('目標是不同職業：天賦樹要重練一隻角色，或靠人格分裂之類的珠寶。', 'The goal is another class: a new character (or a jewel such as Split Personality) is needed for its tree.')}</li>}
        {r.respec.sameClass && !r.respec.sameAscendancy && <li>{t('目標是不同昇華：昇華要重新選。', 'The goal uses another ascendancy.')}</li>}
        {(r.respec.refund > 0 || r.respec.add > 0) && <li>{t('天賦要洗掉 {a} 點、改點 {b} 點。', 'Refund {a} passives and allocate {b}.', { a: r.respec.refund, b: r.respec.add })}</li>}
        {r.kept.length > 0 && <li>{t('已經跟目標一樣：', 'Already matching: ')}{r.kept.map(k => slotLabel(k.slot)).join(t('、', ', '))}</li>}
        {r.final.dps < r.target.dps * 0.9 && <li>{t('全部換完還是比目標原本的數字低，多半是等級或戰鬥設定不同。', 'Still below the goal\'s own numbers after every step: usually a level or combat-setting difference.')}</li>}
      </ul>
      {r.steps.length === 0
        ? <p>{t('你的配裝已經跟目標一樣。', 'Your build already matches the goal.')}</p>
        : (
          <>
            <h4>{t('建議順序（每一步挑「現在換最有感」的）', 'Suggested order (each step is the one that helps most right now)')}</h4>
            <ol className="goal-steps">
              {r.steps.map((s, i) => (
                <li key={i} className={s.worse ? 'worse' : ''}>
                  <div className="goal-step-what"><b>{stepLabel(s)}</b>{s.from && <span className="faint small"> {t('（換掉 {n}）', '(replaces {n})', { n: gearName(s.from) })}</span>}</div>
                  <div className="goal-step-num small">
                    DPS {fmt(s.dps)} <span className={(s.dpsPct ?? 0) >= 0 ? 'pos' : 'neg'}>{pct(s.dpsPct)}</span>
                    {' · '}EHP {fmt(s.ehp)} <span className={(s.ehpPct ?? 0) >= 0 ? 'pos' : 'neg'}>{pct(s.ehpPct)}</span>
                    {s.bad.length > 0 && <span className="neg"> · {s.bad.map(checkTitle).join(t('、', ', '))}</span>}
                    {s.warnings > 0 && <span className="faint"> · {t('有 {n} 個 PoB 警告（需求不足等）', '{n} PoB warnings (requirements…)', { n: s.warnings })}</span>}
                  </div>
                  {s.risky && <div className="neg small">{t('這一步會讓你比較容易死（EHP 下降或多了不及格的檢查），換之前先確認其他防禦。', 'This step makes you easier to kill (less EHP or a new failing check): shore up defences first.')}</div>}
                  {s.worse && <div className="faint small">{t('單換這步會變弱：可以留到後面，或等搭配的天賦／技能一起換。', 'This step alone makes you weaker: leave it for later or do it together with the tree / skills it needs.')}</div>}
                </li>
              ))}
            </ol>
            {r.finalCode && <button className="ghost small" onClick={() => onPreview(r.finalCode!, t('全部換完的配裝', 'After every step'))}>{t('看全部換完的配裝', 'Open the build after every step')}</button>}
          </>
        )}
    </>
  );
}

/** Share of values in `list` below `v` (0–100). */
function percentile(list: number[], v: number): number {
  if (!list.length) return 0;
  return list.filter(x => x < v).length / list.length * 100;
}

/**
 * Boss readiness, relative: your boss DPS, EHP and smallest max hit against a pinnacle boss, ranked
 * among the finished library builds (which are composed to beat endgame bosses). Absolute time-to-kill
 * is not shown: the bosses' real life pools are not known reliably from the game data.
 */
function BossReadiness({ code, mainSkill, entries }: { code: string; mainSkill?: number; entries?: LibraryEntryView[] }) {
  const [m, setM] = useState<BossCheck>();
  const [err, setErr] = useState<string>();
  useEffect(() => {
    let live = true;
    setM(undefined); setErr(undefined);
    bossCheck({ code, mainSkill }).then(r => { if (live) setM(r); }).catch(e => { if (live) setErr((e as Error).message); });
    return () => { live = false; };
  }, [code, mainSkill]);
  const lib = useMemo(() => {
    const ok = (entries ?? []).filter(e => (e.scenarios.boss?.dps ?? 0) > 0);
    return {
      dps: ok.map(e => e.scenarios.boss.dps),
      ehp: ok.map(e => e.scenarios.boss.ehp),
      hit: ok.map(e => e.checks?.find(c => c.id === 'maxHit')?.value ?? 0).filter(v => v > 0),
    };
  }, [entries]);
  const title = <h3>{t('打終局首領的準備度', 'Ready for endgame bosses?')}</h3>;
  if (err) return <section className="goal-boss">{title}<p className="error small">{err}</p></section>;
  if (!m || !entries) return <section className="goal-boss">{title}<p className="muted small">{t('計算中…', 'Working it out…')}</p></section>;
  const rows: Array<{ label: string; v: number; list: number[]; tip: string }> = [
    { label: t('打王 DPS', 'Boss DPS'), v: m.dps, list: lib.dps, tip: t('不含敵人死亡才觸發的傷害', 'without on-kill damage') },
    { label: 'EHP', v: m.ehp, list: lib.ehp, tip: t('有效生命', 'effective hit pool') },
    { label: t('最大可承受一擊', 'Max hit'), v: m.maxHit ?? 0, list: lib.hit, tip: m.maxHitType ? t('最弱的傷害類型：{x}', 'weakest damage type: {x}', { x: damageLabel(m.maxHitType as DamageType) }) : '' },
  ];
  const level = (p: number) => (p >= 50 ? 'ok' : p >= 20 ? 'warn' : 'bad');
  const weakest = rows.reduce((a, b) => (percentile(b.list, b.v) < percentile(a.list, a.v) ? b : a));
  return (
    <section className="goal-boss">
      {title}
      <p className="muted small">{t('用 PoB 對終局首領的設定計算，再跟流派庫 {n} 個為打王配好的完成配裝比較（百分位：贏過幾 % 的流派庫配裝）。',
        "Computed with PoB's pinnacle boss settings, then ranked against {n} finished library builds made to beat bosses (percentile: share of library builds you beat).", { n: lib.dps.length })}</p>
      <table className="goal-sum">
        <thead><tr><th /><th>{t('你的數字', 'Yours')}</th><th>{t('流派庫中位數', 'Library median')}</th><th>{t('百分位', 'Percentile')}</th></tr></thead>
        <tbody>
          {rows.map(r => {
            const p = percentile(r.list, r.v);
            const med = [...r.list].sort((a, b) => a - b)[Math.floor(r.list.length / 2)] ?? 0;
            return <tr key={r.label}><td title={r.tip}>{r.label}</td><td>{fmt(r.v)}</td><td>{fmt(med)}</td><td className={`boss-${level(p)}`}>{p.toFixed(0)}%</td></tr>;
          })}
        </tbody>
      </table>
      {m.bad.length > 0 && <p className="warn-text small">{t('還沒過的生存檢查：{x}（先處理這些，終局首領的大招才不會秒殺你）', 'Failing survival checks: {x} (fix these first so boss slams do not one-shot you)', { x: m.bad.map(checkTitle).join(t('、', ', ')) })}</p>}
      <p className="small">{percentile(weakest.list, weakest.v) >= 50
        ? t('三項都在流派庫一半以上，可以開始挑戰終局首領；想更穩就照下面的目標路線繼續強化。', 'All three are above half the library: you can start on the endgame bosses; follow the goal route below to make it safer.')
        : t('最需要補強的是「{x}」。設定目標後，下面的路線會依序告訴你先換什麼。', 'The weakest point is "{x}". Set a goal and the route below tells you what to change first.', { x: weakest.label })}</p>
      <p className="faint small">{t('不顯示「幾秒打死」：遊戲資料裡首領的真實血量還無法可靠取得，所以只做相對比較。', "No time-to-kill: the bosses' real life pools cannot be read reliably from the game data yet, so this is a relative comparison only.")}</p>
    </section>
  );
}
