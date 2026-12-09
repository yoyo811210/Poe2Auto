// Levelling route: the build's final tree in the order to take it, by character level, with the
// ascendancy trials and when each gem becomes usable. Also charms / flasks / jewel advice.
import { arrow } from '../format.ts';
import { useEffect, useState } from 'react';
import type { GearAdvice, JewelIdeas, LevelingPlan, PlanFocus } from '../../../shared/types.ts';
import { jewelIdeas, levelingPlan } from '../api.ts';
import { jewelEffect } from '../jewels.ts';
import { t, useLang } from '../i18n.ts';
import { baseName, gemName, modLine, passiveName, passiveTitle, uniqueName } from '../names.ts';
import { DefChanges } from './Survival.tsx';
import { Metric } from './UpgradesPanel.tsx';

function Pct({ v }: { v?: number }) {
  if (v === undefined || Math.abs(v) < 0.05) return <span className="faint">—</span>;
  return <span className={v > 0 ? 'pos' : 'neg'}>{arrow(v)}{v > 0 ? '+' : ''}{v.toFixed(1)}%</span>;
}

const BANDS = [[1, 12], [13, 24], [25, 36], [37, 48], [49, 60], [61, 72], [73, 84], [85, 100]] as const;

export function LevelingPanel({ code, mainSkill }: { code: string; mainSkill?: number }) {
  useLang();
  const [focus, setFocus] = useState<PlanFocus>('balanced');
  const [plan, setPlan] = useState<LevelingPlan>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function compute() {
    setBusy(true);
    setError(undefined);
    try { setPlan(await levelingPlan({ code, mainSkill, focus })); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  useEffect(() => { setPlan(undefined); }, [code, mainSkill]);

  return (
    <div className={`leveling ${busy ? 'loading' : ''}`}>
      <p className="muted small">
        {t('把這個配裝最後的天賦樹排成練功時的點法：每一步先點提升最多的（DPS／EHP 每點效益），並標出大約幾等可以點到。昇華依試煉順序、每次 2 點；寶石列出幾等能用。等級是估計值（任務給的天賦點依路線不同），裝備用的是目前的裝備，練功時實際數字會比較低。',
          'Your final tree in the order to take it while levelling: each step takes what gains the most per point (DPS / EHP), with the approximate character level. Ascendancy comes two points per trial; gems show when they can be used. Levels are estimates (quest points depend on your route) and the numbers use your current gear, so real levelling numbers are lower.')}
      </p>
      <div className="row">
        <label className="small">{t('優先', 'Priority')}{' '}
          <select value={focus} onChange={e => setFocus(e.target.value as PlanFocus)}>
            <option value="balanced">{t('攻守平衡', 'Balanced')}</option>
            <option value="dps">{t('傷害', 'Damage')}</option>
            <option value="defence">{t('防禦', 'Defence')}</option>
          </select>
        </label>
        <button className="primary" disabled={busy} onClick={() => void compute()}>{busy ? t('計算中…（約 5–20 秒）', 'Calculating… (5–20 s)') : t('排出練功路線', 'Plan the levelling route')}</button>
      </div>
      {error && <div className="error">{error}</div>}
      {plan && (
        <>
          <p className="faint small">{t('共 {p} 點天賦，約 {l} 等點完（{s} 秒）。', '{p} passive points, done around level {l} ({s}s).', { p: plan.totalPoints, l: plan.finalLevel, s: plan.seconds.toFixed(1) })}</p>
          <div className="leveling-grid">
            <div>
              <h3>{t('天賦順序', 'Passive order')}</h3>
              {BANDS.map(([lo, hi]) => {
                const steps = plan.steps.filter(s => s.level >= lo && s.level <= hi);
                if (!steps.length) return null;
                return (
                  <div key={lo} className="level-band">
                    <div className="level-band-head">{t('等級 {a}–{b}', 'Level {a}–{b}', { a: lo, b: hi })}</div>
                    <ol className="level-steps">
                      {steps.map((s, i) => (
                        <li key={i}>
                          <span className="level-badge">{t('{n} 級', 'Lv {n}', { n: s.level })}</span>
                          {s.target ? <b>{passiveTitle(s.target)}</b> : <span>{t('剩下的小天賦 {n} 點', '{n} remaining small passives', { n: s.cost })}</span>}
                          {s.path.length > 0 && s.target && <span className="faint small"> {t('（路上 {n} 點）', ' ({n} on the way)', { n: s.path.length })}</span>}
                          <span className="small"> DPS <Pct v={s.dpsPct} /> · EHP <Pct v={s.ehpPct} /></span>
                          {s.target?.stats?.length ? <div className="faint small">{s.target.stats.map(modLine).join(' / ')}</div> : null}
                          <DefChanges def={s.def} max={2} />
                        </li>
                      ))}
                    </ol>
                  </div>
                );
              })}
            </div>
            <div>
              <h3>{t('昇華', 'Ascendancy')}</h3>
              <ol className="level-steps">
                {plan.ascendancy.map(a => (
                  <li key={a.trial}>
                    <span className="level-badge">{t('約 {n} 級', '~Lv {n}', { n: a.level })}</span>
                    <b>{t('第 {n} 次試煉', 'Trial {n}', { n: a.trial })}</b>
                    <div className="small">{a.nodes.map(n => passiveTitle(n)).join(t('、', ', '))}</div>
                  </li>
                ))}
              </ol>
              <h3>{t('寶石', 'Gems')}</h3>
              <table className="up-table">
                <thead><tr><th>{t('寶石', 'Gem')}</th><th className="num">{t('幾等能用', 'Usable at')}</th><th className="num">{t('配裝的等級', 'Build level')}</th></tr></thead>
                <tbody>
                  {plan.gems.map((g, i) => (
                    <tr key={i}>
                      <td className={g.support ? 'gem-support' : 'gem-active'}>{gemName(g.name)}</td>
                      <td className="num">{t('{n} 級', 'Lv {n}', { n: g.availableAt })}</td>
                      <td className="num faint small">{g.support ? '' : t('{l} 級需角色 {c} 等', 'gem {l} at char {c}', { l: g.level, c: g.fullAt })}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="faint small">{t('輔助寶石依階級（I–V）估計開始掉落的等級。', 'Support gems: estimated from their tier (I–V).')}</p>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

const prio = (p: number) => (p >= 3 ? t('優先', 'First') : p === 2 ? t('建議', 'Suggested') : t('可選', 'Optional'));

/** Charms (ailments you are not immune to) and flasks. */
export function CharmsFlasks({ advice }: { advice: GearAdvice }) {
  useLang();
  return (
    <div className="gear-advice">
      {advice.equipped.length > 0 && (
        <p className="faint small">{t('目前：', 'Now: ')}{advice.equipped.map(e => `${baseName(e.base)}`).join(t('、', ', '))}</p>
      )}
      <h3>{t('護符', 'Charms')}</h3>
      <ul className="advice-list">
        {advice.charms.map((c, i) => <li key={i}><span className={`prio p${c.priority}`}>{prio(c.priority)}</span> <b>{baseName(c.name)}</b> <span className="small">{c.reason}</span></li>)}
        {advice.charms.length === 0 && <li className="faint">{t('異常狀態都免疫了，護符可以自由選。', 'Immune to the ailments: pick any charms.')}</li>}
      </ul>
      <h3>{t('藥劑', 'Flasks')}</h3>
      <ul className="advice-list">
        {advice.flasks.map((c, i) => <li key={i}><span className={`prio p${c.priority}`}>{prio(c.priority)}</span> <b>{c.name === 'Life Flask' ? t('生命藥劑', 'Life flask') : c.name === 'Mana Flask' ? t('魔力藥劑', 'Mana flask') : baseName(c.name)}</b> <span className="small">{c.reason}</span></li>)}
      </ul>
    </div>
  );
}

/** The jewel mods worth the most on this build (best tier of each). */
export function JewelMods({ advice }: { advice: GearAdvice }) {
  useLang();
  return (
    <div className="gear-advice">
      <h3>{t('珠寶該找的詞綴', 'Jewel mods worth the most')}</h3>
      <p className="faint small">
        {advice.jewelSockets > 0
          ? t('你點了 {n} 個珠寶插槽。', 'You have {n} jewel sockets allocated.', { n: advice.jewelSockets })
          : t('還沒點珠寶插槽；天賦樹上的插槽點了才能放珠寶。', 'No jewel socket allocated yet; take one on the tree to use jewels.')}
        {t('每條是該詞綴最高階的效果。', ' Each line is the best tier of that mod.')}
      </p>
      <ul className="up-list compact jewel-list">
        {advice.jewels.map((j, i) => (
          <li key={i} className="up-row">
            <div className="up-row-main">
              <span className="stat-mod">{j.lines.map(modLine).join(' / ')}</span>
              <span className="faint small">{j.jewels.map(baseName).join(t('、', ', '))}</span>
            </div>
            <Metric label="DPS" v={j.dpsPct ?? 0} max={Math.max(0, ...advice.jewels.map(x => x.dpsPct ?? 0))} kind="dps" />
            <Metric label="EHP" v={j.ehpPct ?? 0} max={Math.max(0, ...advice.jewels.map(x => x.ehpPct ?? 0))} kind="ehp" def={j.def} maxDef={2} />
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Special unique jewels (Split Personality, From Nothing, Controlled Metamorphosis, Megalomaniac,
 * Prism of Belief): each is tried on the build with part of the tree re-planned around it.
 * Slow (a few minutes), so it runs on request.
 */
export function JewelIdeasPanel({ code, mainSkill }: { code: string; mainSkill?: number }) {
  useLang();
  const [res, setRes] = useState<JewelIdeas>();
  const [error, setError] = useState<string>();
  const [running, setRunning] = useState(false);
  const [started, setStarted] = useState(0);
  const [, tick] = useState(0);
  useEffect(() => { setRes(undefined); setError(undefined); }, [code, mainSkill]);
  // Elapsed-time display while it runs (it takes minutes).
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => tick(n => n + 1), 1000);
    return () => clearInterval(id);
  }, [running]);
  const run = () => {
    setRunning(true); setError(undefined); setStarted(Date.now());
    jewelIdeas({ code, mainSkill }).then(setRes).catch(e => setError((e as Error).message)).finally(() => setRunning(false));
  };
  const elapsed = Math.floor((Date.now() - started) / 1000);
  const names = (list: string[]) => list.map(n => passiveName(n)).join(t('、', ', '));
  const maxD = Math.max(0, ...(res?.ideas ?? []).map(j => j.dpsPct));
  const maxE = Math.max(0, ...(res?.ideas ?? []).map(j => j.ehpPct));
  return (
    <div className="jewel-ideas-panel">
      <h3>{t('特殊傳奇珠寶（改變天賦規劃）', 'Special unique jewels (they change the tree plan)')}</h3>
      <p className="faint small">{t(
        '人格分裂、從無到有、受控的蛻變能讓天賦不用連線就點到；妄想症直接給核心天賦；信仰棱鏡加技能等級。逐一插上你的配裝，並把最弱的幾點天賦改點到珠寶開放的位置，看值不值得。',
        'Split Personality, From Nothing and Controlled Metamorphosis let the tree reach passives without a path; Megalomaniac grants notables; Prism of Belief adds skill levels. Each is tried on your build, moving your weakest points to what the jewel opens up.')}</p>
      {!res && (
        <button className="ghost small jewel-ideas-run" disabled={running} onClick={run}>
          {running
            ? t('試算中…已 {m}:{s}（通常 1–4 分鐘；其他分頁同時在算會更久）', 'Working… {m}:{s} (usually 1–4 min; longer while other tabs are calculating)', { m: Math.floor(elapsed / 60), s: String(elapsed % 60).padStart(2, '0') })
            : t('試算特殊珠寶', 'Try special jewels')}
        </button>
      )}
      {error && <div className="error">{error}</div>}
      {res && (
        <>
          {res.replan && (
            <div className="jewel-replan small">
              <b>{t('先看這個：不用珠寶，只把最弱的 {n} 點天賦重新分配，就能 ', 'First: without any jewel, re-planning your weakest {n} points gives ', { n: res.replan.points })}
                <span className="pos">DPS {res.replan.dpsPct >= 0 ? '+' : ''}{Math.round(res.replan.dpsPct)}%</span>
                {Math.abs(res.replan.ehpPct) >= 0.5 && <span className={res.replan.ehpPct > 0 ? 'pos' : 'neg'}>{' '}EHP {res.replan.ehpPct > 0 ? '+' : ''}{Math.round(res.replan.ehpPct)}%</span>}</b>
              <div className="tree-change">
                {res.replan.removed.length > 0 && <div><span className="rem">{t('拿掉：', 'Remove: ')}</span>{names(res.replan.removed)}</div>}
                {res.replan.added.length > 0 && <div><span className="add">{t('改點：', 'Take: ')}</span>{names(res.replan.added)}</div>}
              </div>
            </div>
          )}
          {res.ideas.length === 0 ? <p className="muted small">{t('這個配裝插特殊珠寶沒有明顯好處。', 'None of the special jewels clearly helps this build.')}</p> : (
            <ul className="jewel-ideas">
              {res.ideas.map((j, i) => (
                <li key={i} className="jewel-idea">
                  <div>
                    <b className="unique">{uniqueName(j.name)}</b>
                    <div className="small">{jewelEffect(j)}</div>
                    <div className="faint small">{j.socketCost ? t('需要多點 {n} 點走到珠寶插槽。', 'Takes {n} points to reach a jewel socket.', { n: j.socketCost }) : t('用你已點的珠寶插槽。', 'Uses a jewel socket you already have.')}</div>
                    {(j.removed.length > 0 || j.added.length > 0) && (
                      <div className="tree-change small">
                        {j.removed.length > 0 && <div><span className="rem">{t('拿掉：', 'Remove: ')}</span>{names(j.removed)}</div>}
                        {j.added.length > 0 && <div><span className="add">{t('改點：', 'Take: ')}</span>{names(j.added)}</div>}
                      </div>
                    )}
                  </div>
                  <Metric label="DPS" v={j.dpsPct} max={maxD} kind="dps" />
                  <Metric label="EHP" v={j.ehpPct} max={maxE} kind="ehp" def={j.def} maxDef={2} />
                </li>
              ))}
            </ul>
          )}
          <p className="faint small">{t('數字是「插珠寶並改點」比「只改點同樣點數」多出來的部分，所以不會把重新分配本身的好處算在珠寶上。', 'Numbers are jewel + re-plan versus re-planning the same points without it, so the jewel is not credited for the re-plan itself.')}</p>
          {res.timeLost && <TimeLostList tl={res.timeLost} />}
        </>
      )}
    </div>
  );
}

/** Time-Lost jewels: radius mods that work on the passives around the socket, best first. */
function TimeLostList({ tl }: { tl: NonNullable<JewelIdeas['timeLost']> }) {
  if (tl.sockets === 0) return <p className="muted small time-lost">{t('時迭珠寶：你沒有空的已點珠寶插槽，沒辦法試算。', 'Time-Lost jewels: no free allocated jewel socket to try them in.')}</p>;
  const maxD = Math.max(0, ...tl.mods.map(m => m.dpsPct));
  const maxE = Math.max(0, ...tl.mods.map(m => m.ehpPct));
  return (
    <div className="time-lost">
      <h4>{t('時迭珠寶（範圍詞綴）', 'Time-Lost jewels (radius mods)')}</h4>
      <p className="faint small">{t('時迭珠寶的詞綴作用在插槽範圍內已點的天賦上（例如「範圍內的核心天賦也給予…」），所以要看插在哪裡。以下是每條詞綴最高階、範圍 {r}，插在你 {n} 個空插槽裡最好的那個的效果。', 'Time-Lost jewel mods work on the allocated passives in radius ("Notable Passive Skills in Radius also grant…"), so the socket matters. Each mod at its best tier, radius {r}, in the best of your {n} free sockets.', { r: tl.radius ?? 'Medium', n: tl.sockets })}</p>
      {tl.mods.length === 0 ? <p className="muted small">{t('沒有明顯有用的詞綴（插槽附近已點的天賦太少）。', 'No mod clearly helps (few allocated passives near your sockets).')}</p> : (
        <ul className="jewel-ideas">
          {tl.mods.map((m, i) => (
            <li key={i} className="jewel-idea">
              <div>
                <span className="stat-mod">{m.lines.map(modLine).join(' / ')}</span>
                <div className="faint small">{m.bases.map(b => baseName(b)).join(t('、', ', '))}</div>
              </div>
              <Metric label="DPS" v={m.dpsPct} max={maxD} kind="dps" />
              <Metric label="EHP" v={m.ehpPct} max={maxE} kind="ehp" def={m.def} maxDef={2} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
