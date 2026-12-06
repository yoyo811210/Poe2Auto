// Always-on-top, read-only build guide shown next to the game.
// Progress (which passive steps are done) is remembered per build in localStorage.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { GuideData, GuideNode, GuideStep } from '../../shared/types.ts';
import { gemArt } from './art.ts';
import { GemHint, GemIcon, TooltipLayer } from './components/Art.tsx';
import { TargetCard } from './components/PlanPanel.tsx';
import { setLang, t, useLang } from './i18n.ts';
import { classLabel, modLine, passiveTitle } from './names.ts';
import { closeGuide, getGuide, guideSettings, onGuide, setGuideOpacity } from './api.ts';

type Tab = 'passives' | 'skills' | 'gear';

const progressKey = (id: string) => `poe2auto:guide:${id}`;

function loadDone(id: string): Set<string> {
  try { return new Set(JSON.parse(localStorage.getItem(progressKey(id)) ?? '[]')); } catch { return new Set(); }
}
function saveDone(id: string, done: Set<string>): void {
  try { localStorage.setItem(progressKey(id), JSON.stringify([...done])); } catch { /* storage unavailable */ }
}

const stepPoints = (s: GuideStep) => s.path.length + (s.target ? 1 : 0);

export function GuideApp() {
  const lang = useLang();
  useEffect(() => { document.title = t('Poe2Auto 攻略', 'Poe2Auto guide'); }, [lang]);
  const [data, setData] = useState<GuideData | null>(null);
  const [error, setError] = useState<string>();
  const [tab, setTab] = useState<Tab>('passives');
  const [done, setDone] = useState<Set<string>>(new Set());
  const [hideDone, setHideDone] = useState(true);
  const [opacity, setOpacity] = useState(1);

  useEffect(() => {
    getGuide().then(setData, e => setError((e as Error).message));
    guideSettings().then(s => setOpacity(s.opacity), () => {});
    return onGuide(setData);
  }, []);

  useEffect(() => { if (data) setDone(loadDone(data.id)); }, [data?.id]);

  function toggle(key: string) {
    if (!data) return;
    const next = new Set(done);
    if (next.has(key)) next.delete(key); else next.add(key);
    setDone(next);
    saveDone(data.id, next);
  }

  function resetProgress() {
    if (!data || !confirm(t('清除這個 build 的進度？', 'Clear the progress for this build?'))) return;
    setDone(new Set());
    saveDone(data.id, new Set());
  }

  const allSteps = data ? [...data.steps, ...data.ascendancySteps] : [];
  const totalPoints = allSteps.reduce((n, s) => n + stepPoints(s), 0);
  const donePoints = allSteps.filter(s => done.has(s.key)).reduce((n, s) => n + stepPoints(s), 0);

  return (
    <div className="guide">
      <TooltipLayer />
      <header className="guide-bar">
        <div className="guide-title" title={data?.title}>
          <span className="brand-mark">◆</span> {data?.title ?? t('Poe2Auto 攻略', 'Poe2Auto guide')}
        </div>
        <input
          className="guide-opacity"
          type="range" min={0.3} max={1} step={0.05}
          value={opacity}
          title={t('透明度 {n}%', 'Opacity {n}%', { n: Math.round(opacity * 100) })}
          onChange={e => { const v = Number(e.target.value); setOpacity(v); setGuideOpacity(v); }}
        />
        <button className="guide-lang" onClick={() => setLang(lang === 'zh' ? 'en' : 'zh')}
          title={t('切換語言', 'Switch language')}>{lang === 'zh' ? 'EN' : '中'}</button>
        <button className="guide-close" onClick={closeGuide} aria-label={t('關閉', 'Close')} title={t('關閉', 'Close')}>✕</button>
      </header>

      {error && <div className="error">{error}</div>}
      {!data && !error && <p className="muted guide-empty">{t('在主視窗分析一個 build，再按「置頂攻略」。', 'Analyze a build in the main window, then click “Overlay guide”.')}</p>}

      {data && (
        <>
          <div className="guide-sub muted">
            {[classLabel(data.ascendancy ?? data.class), t('等級 {n}', 'Level {n}', { n: data.level }), t('天賦 {a}/{b}', 'Passives {a}/{b}', { a: donePoints, b: totalPoints })].join(' · ')}
          </div>
          <nav className="guide-tabs">
            <button className={tab === 'passives' ? 'active' : ''} onClick={() => setTab('passives')}>{t('天賦', 'Passives')}</button>
            <button className={tab === 'skills' ? 'active' : ''} onClick={() => setTab('skills')}>{t('技能', 'Skills')}</button>
            <button className={tab === 'gear' ? 'active' : ''} onClick={() => setTab('gear')}>
              {data.gearIsTarget ? t('目標裝備', 'Target gear') : t('裝備', 'Gear')}
            </button>
          </nav>
          <div className="guide-body-scroll">
            {tab === 'passives' && (
              <Passives data={data} done={done} hideDone={hideDone} onToggle={toggle}
                onHideDone={setHideDone} onReset={resetProgress} />
            )}
            {tab === 'skills' && <Skills data={data} />}
            {tab === 'gear' && <Gear data={data} />}
          </div>
        </>
      )}
    </div>
  );
}

function Passives({ data, done, hideDone, onToggle, onHideDone, onReset }: {
  data: GuideData;
  done: Set<string>;
  hideDone: boolean;
  onToggle: (key: string) => void;
  onHideDone: (v: boolean) => void;
  onReset: () => void;
}) {
  const nextRef = useRef<HTMLLIElement>(null);
  const firstOpen = useMemo(() => data.steps.find(s => !done.has(s.key))?.key, [data, done]);
  useEffect(() => { nextRef.current?.scrollIntoView({ block: 'nearest' }); }, [firstOpen]);

  let number = 0;
  const renderSteps = (steps: GuideStep[]) => steps.map(s => {
    number++;
    const isDone = done.has(s.key);
    if (isDone && hideDone) return null;
    return (
      <li key={s.key} ref={s.key === firstOpen ? nextRef : undefined}
        className={`guide-step ${isDone ? 'done' : ''} ${s.key === firstOpen ? 'next' : ''} ${s.disconnected ? 'disconnected' : ''}`}>
        <label>
          <input type="checkbox" checked={isDone} onChange={() => onToggle(s.key)} />
          <span className="guide-step-no">{number}</span>
          <div className="guide-step-body">
            {s.disconnected && <div className="small warn-text">{t('這些點沒有連到起點，PoB 不會計算', 'Not connected to the start; PoB ignores these')}</div>}
            {s.path.length > 0 && <SmallNodes nodes={s.path} />}
            {s.target && <NodeLine node={s.target} major />}
          </div>
        </label>
      </li>
    );
  });

  const remainingDone = [...data.steps, ...data.ascendancySteps].filter(s => done.has(s.key)).length;
  return (
    <div>
      <div className="guide-tools small">
        <label><input type="checkbox" checked={hideDone} onChange={e => onHideDone(e.target.checked)} /> {t('隱藏已完成', 'Hide done')}{remainingDone ? ` (${remainingDone})` : ''}</label>
        {done.size > 0 && <button className="link" onClick={onReset}>{t('清除進度', 'Reset progress')}</button>}
      </div>
      <ol className="guide-steps">{renderSteps(data.steps)}</ol>
      {data.ascendancySteps.length > 0 && (
        <>
          <h4 className="guide-h">{t('昇華', 'Ascendancy')}</h4>
          <ol className="guide-steps">{renderSteps(data.ascendancySteps)}</ol>
        </>
      )}
      {data.steps.length === 0 && data.ascendancySteps.length === 0 && <p className="muted">{t('這個 build 沒有點天賦。', 'This build has no passives allocated.')}</p>}
    </div>
  );
}

/** Runs of identical small nodes collapse to "Evasion ×3". */
function SmallNodes({ nodes }: { nodes: GuideNode[] }) {
  const groups: { node: GuideNode; count: number }[] = [];
  for (const n of nodes) {
    const last = groups[groups.length - 1];
    const sig = `${n.name}|${n.stats.join(';')}|${n.weaponSet ?? 0}`;
    if (last && `${last.node.name}|${last.node.stats.join(';')}|${last.node.weaponSet ?? 0}` === sig) last.count++;
    else groups.push({ node: n, count: 1 });
  }
  return (
    <div className="guide-smalls">
      {groups.map((g, i) => (
        <span key={i} className={`guide-chip ${g.node.kind}`} title={g.node.stats.join('\n')}>
          {g.node.kind === 'attribute' ? modLine(g.node.stats[0] ?? g.node.name) : passiveTitle(g.node)}
          {g.count > 1 && <b> ×{g.count}</b>}
          {g.node.weaponSet ? <span className="guide-ws">{t('武器{n}', 'Set {n}', { n: g.node.weaponSet })}</span> : null}
        </span>
      ))}
    </div>
  );
}

function NodeLine({ node, major }: { node: GuideNode; major?: boolean }) {
  return (
    <div className={`guide-node ${node.kind} ${major ? 'major' : ''}`}>
      <div className="guide-node-name">
        {passiveTitle(node)}
        {node.kind === 'keystone' && <span className="guide-kind">{t('基石', 'Keystone')}</span>}
        {node.kind === 'socket' && <span className="guide-kind">{t('珠寶槽', 'Jewel socket')}</span>}
        {node.weaponSet ? <span className="guide-ws">{t('武器{n}', 'Set {n}', { n: node.weaponSet })}</span> : null}
      </div>
      {node.stats.length > 0 && <ul>{node.stats.map((s, i) => <li key={i}>{modLine(s)}</li>)}</ul>}
    </div>
  );
}

function Skills({ data }: { data: GuideData }) {
  if (data.skills.length === 0) return <p className="muted">{t('沒有技能。', 'No skills.')}</p>;
  return (
    <div className="guide-skills">
      {data.skills.map(s => (
        <div key={s.index} className={`guide-skill ${s.main ? 'main' : ''}`}>
          <div className="gem-row">
            <GemIcon src={gemArt(s.gameId)} name={s.name} size={40} badge={s.level}
              hint={<GemHint name={s.name} level={s.level} quality={s.quality} />} />
            <span className="gem-supports">
              {s.supports.map((x, i) => (
                <GemIcon key={i} src={gemArt(x.gameId)} name={x.name} size={30}
                  badge={x.level && x.level > 1 ? x.level : undefined}
                  hint={<GemHint name={x.name} level={x.level} quality={x.quality} support />} />
              ))}
            </span>
            {s.main && <span className="tag guide-main-tag">{t('主技能', 'Main')}</span>}
          </div>
        </div>
      ))}
    </div>
  );
}

function Gear({ data }: { data: GuideData }) {
  if (data.gear.length === 0) return <p className="muted">{t('沒有裝備資料。', 'No gear data.')}</p>;
  return <div className="guide-gear">{data.gear.map((t, i) => <TargetCard key={i} target={t} />)}</div>;
}
