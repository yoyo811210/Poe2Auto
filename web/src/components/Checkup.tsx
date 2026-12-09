// 體檢與加強 (check-up): one page for "what should I improve". The audit (sustainable numbers, risks,
// bottlenecks), the upgrade analysis (passives, gear, affixes) and the charm / jewel advice are merged
// into (1) a few headline numbers, (2) one ordered to-do list and (3) details grouped by what you change.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { AuditResult } from '../../../shared/brainTypes.ts';
import type { Archetype, GearAdvice, UpgradeReport } from '../../../shared/types.ts';
import { gearAdvice, upgrades } from '../api.ts';
import { arrow, compact } from '../format.ts';
import { t, useLang } from '../i18n.ts';
import { baseName, gemName, itemName, modLine, passiveTitle, slotLabel } from '../names.ts';
import { ARCHETYPE_LABEL, archetypeAdvice } from '../outputStats.ts';
import { DpsNotes } from './Advice.tsx';
import { HcRiskList, InflationSection, noteText, PruneList, RuneSection, SkillInsights, useBrain, useInsights } from './BrainAudit.tsx';
import { CharmsFlasks, JewelIdeasPanel, JewelMods } from './Leveling.tsx';
import { UniqueIdeas } from './UniqueIdeas.tsx';
import { AffixValues, GearContribution, PassivesList } from './UpgradesPanel.tsx';

type Overview = Record<string, number | string | boolean>;
type Sub = 'numbers' | 'passives' | 'gear' | 'jewels' | 'charms' | 'skills';
type Cat = 'survival' | 'damage' | 'passives' | 'gear' | 'jewels' | 'charms' | 'skills';
type Level = 'urgent' | 'improve' | 'info';

const SUBS: Array<[Sub, string, string]> = [
  ['numbers', '數字與風險', 'Numbers & risks'], ['passives', '天賦', 'Passives'], ['gear', '裝備與符文', 'Gear & runes'],
  ['jewels', '珠寶', 'Jewels'], ['charms', '護符與藥劑', 'Charms & flasks'], ['skills', '技能與精魂', 'Skills & Spirit'],
];
const CAT: Record<Cat, [string, string]> = {
  survival: ['生存', 'Survival'], damage: ['傷害', 'Damage'], passives: ['天賦', 'Passives'], gear: ['裝備', 'Gear'],
  jewels: ['珠寶', 'Jewels'], charms: ['護符', 'Charms'], skills: ['技能', 'Skills'],
};
const LEVEL: Record<Level, [string, string]> = { urgent: ['優先', 'Fix first'], improve: ['建議', 'Suggested'], info: ['可選', 'Optional'] };
const RES: Array<[string, string, string]> = [['Fire', '火焰', 'Fire'], ['Cold', '冰冷', 'Cold'], ['Lightning', '閃電', 'Lightning']];
const ATTRS: Array<[string, string, string]> = [['Str', '力量', 'Strength'], ['Dex', '敏捷', 'Dexterity'], ['Int', '智慧', 'Intelligence']];
const HITS: Array<[string, string, string]> = [
  ['Physical', '物理', 'Physical'], ['Fire', '火焰', 'Fire'], ['Cold', '冰冷', 'Cold'], ['Lightning', '閃電', 'Lightning'], ['Chaos', '混沌', 'Chaos'],
];
// Audit bottleneck codes: which part of the build they are about, and where the details are.
const BOTTLENECK: Record<string, [Cat, Sub]> = {
  weapon_swap: ['gear', 'numbers'], thin_attributes: ['gear', 'gear'], low_chaos: ['survival', 'gear'], mana: ['skills', 'skills'],
  low_phys_hit: ['survival', 'numbers'], slow: ['gear', 'gear'], over_rarity: ['gear', 'gear'], inflation: ['damage', 'numbers'],
};

interface Todo {
  key: string;
  level: Level;
  cat: Cat;
  title: ReactNode;
  detail?: ReactNode;
  dps?: number;
  ehp?: number;
  /** Detail section, or another page of the app. */
  go?: Sub | 'tree' | 'skillsPage';
}

const num = (o: Overview, k: string) => (typeof o[k] === 'number' ? (o[k] as number) : 0);
const pct = (v: number) => `${arrow(v)}${v >= 0 ? '+' : ''}${Math.abs(v) >= 10 ? v.toFixed(0) : v.toFixed(1)}%`;
const value = (x: { dps?: number; ehp?: number }) => (x.dps ?? 0) + (x.ehp ?? 0) * 0.5;

function useLoad<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    let cancelled = false;
    setData(undefined);
    setError(undefined);
    fn().then(d => { if (!cancelled) setData(d); }).catch(e => { if (!cancelled) setError((e as Error).message); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return { data, error };
}

/** The to-do list: things that break the build first, then the biggest gains. */
function buildTodos(o: Overview, audit?: AuditResult, report?: UpgradeReport, advice?: GearAdvice): Todo[] {
  const urgent: Todo[] = [], improve: Todo[] = [], info: Todo[] = [];
  const add = (x: Todo) => (x.level === 'urgent' ? urgent : x.level === 'improve' ? improve : info).push(x);

  // Resistances and attribute requirements: the most common reasons a build dies or stops working.
  const missing = RES.map(([k, zh, en]) => ({ zh, en, miss: num(o, `Missing${k}Resist`) })).filter(r => r.miss > 0);
  if (missing.length) {
    const probe = report?.stats.find(s => /all Elemental Resistances/.test(s.mod));
    add({
      key: 'res', level: 'urgent', cat: 'survival', go: 'gear',
      title: t('元素抗性沒補滿：{l}', 'Elemental resistances below the cap: {l}', { l: missing.map(r => t('{n} 差 {m}%', '{n} −{m}%', { n: t(r.zh, r.en), m: r.miss })).join(t('、', ', ')) }),
      detail: t('換裝時找抗性詞綴（戒指、項鍊、腰帶、鞋子、手套最常見），或在「裝備與符文」用符文配平的「只補缺口」先補。', 'Look for resistances on new gear (rings, amulet, belt, boots, gloves), or fill the gap with runes under "Gear & runes".'),
      ehp: probe && probe.ehpPct > 0 ? probe.ehpPct : undefined,
    });
  }
  const short = ATTRS.map(([k, zh, en]) => ({ zh, en, d: num(o, `Req${k}`) - num(o, k) })).filter(a => a.d > 0);
  if (short.length) {
    add({
      key: 'attr', level: 'urgent', cat: 'gear', go: 'passives',
      title: t('屬性需求不足：{l}', 'Attribute requirements not met: {l}', { l: short.map(a => t('{n} 差 {d}', '{n} {d} short', { n: t(a.zh, a.en), d: a.d })).join(t('、', ', ')) }),
      detail: t('不足時對應的裝備或寶石不會生效。點屬性天賦，或找加屬性的裝備詞綴。', 'Gear or gems you do not meet the requirement for do not work. Take attribute passives or find attributes on gear.'),
    });
  }

  // Charms for ailments you are not immune to, and flasks.
  for (const c of advice?.charms ?? []) {
    if (c.priority < 2) continue;
    add({ key: `charm:${c.name}`, level: c.priority >= 3 ? 'urgent' : 'improve', cat: 'charms', go: 'charms', title: t('帶「{n}」', 'Use {n}', { n: baseName(c.name) }), detail: c.reason });
  }
  for (const f of advice?.flasks ?? []) {
    if (f.priority < 3) continue;
    const name = f.name === 'Life Flask' ? t('生命藥劑', 'Life flask') : f.name === 'Mana Flask' ? t('魔力藥劑', 'Mana flask') : baseName(f.name);
    add({ key: `flask:${f.name}`, level: 'improve', cat: 'charms', go: 'charms', title: t('藥劑：{n}', 'Flask: {n}', { n: name }), detail: f.reason });
  }

  // Hardcore risks (resistances are already above) and the audit's bottlenecks.
  // The same finding can come from both lists: keep one.
  const riskCodes = new Set((audit?.hc.risks ?? []).filter(r => r.severity === 'critical' || r.severity === 'high').map(r => r.code));
  const SAME_AS_RISK: Record<string, string> = { low_phys_hit: 'low_pinnacle_phys', low_chaos: 'low_chaos' };
  for (const r of audit?.hc.risks ?? []) {
    if (r.code.startsWith('uncapped_') || (r.severity !== 'critical' && r.severity !== 'high')) continue;
    if (r.code === 'attributes' && short.length) continue;
    if (r.code === 'low_chaos' && riskCodes.has('chaos_es')) continue;
    add({ key: `risk:${r.code}`, level: r.severity === 'critical' ? 'urgent' : 'improve', cat: 'survival', go: 'numbers', title: r.text });
  }
  for (const b of audit?.bottlenecks ?? []) {
    if (b.code === 'uncapped_res' || riskCodes.has(SAME_AS_RISK[b.code] ?? '') || (b.code === 'low_chaos' && riskCodes.has('chaos_es'))) continue;
    const [cat, go] = BOTTLENECK[b.code] ?? ['damage', 'numbers'];
    add({ key: `bn:${b.code}`, level: 'improve', cat, go, title: noteText(b, audit) });
  }
  if (num(o, 'ChaosResist') < 0 && !audit?.bottlenecks.some(b => b.code === 'low_chaos')) {
    add({ key: 'chaos', level: 'improve', cat: 'survival', go: 'gear', title: t('混沌抗性是負的（{c}%）', 'Chaos resistance is negative ({c}%)', { c: num(o, 'ChaosResist') }) });
  }

  // The weakest damage type when it is much weaker than the others.
  const hits = HITS.map(([k, zh, en]) => ({ zh, en, v: num(o, `${k}MaximumHitTaken`) })).filter(h => h.v > 0).sort((a, b) => a.v - b.v);
  if (hits.length > 1 && hits[hits.length - 1].v > hits[0].v * 1.5 && !audit?.bottlenecks.some(b => b.code === 'low_phys_hit' && hits[0].en === 'Physical')) {
    const low = hits[0];
    add({
      key: 'hit', level: 'improve', cat: 'survival', go: 'gear',
      title: t('最怕{n}傷害：最多扛一次 {v}', 'Weakest against {n}: you survive one hit of up to {v}', { n: t(low.zh, low.en), v: compact(low.v) }),
      detail: low.en === 'Physical' ? t('物理傷害靠護甲、閃避和生命來扛。', 'Physical hits are handled by armour, evasion and life.') : t('補{n}抗性或加生命／能量護盾最直接。', '{n} resistance or more life / energy shield helps most.', { n: t(low.zh, low.en) }),
    });
  }

  // Passives: the best value per point within reach.
  const passives = (report?.passives ?? []).map(p => ({ p, score: value({ dps: p.dpsPct, ehp: p.ehpPct }) / Math.max(1, p.cost) }))
    .filter(x => x.score > 0).sort((a, b) => b.score - a.score).slice(0, 3).map(x => x.p);
  if (passives.length) {
    const [p, ...more] = passives;
    add({
      key: 'passive', level: 'improve', cat: 'passives', go: 'passives', dps: p.dpsPct, ehp: p.ehpPct,
      title: t('下一個天賦點「{n}」（{c} 點）', 'Next passive: {n} ({c} pts)', { n: passiveTitle(p), c: p.cost }),
      detail: more.length ? t('接著：{l}', 'Then: {l}', { l: more.map(x => t('{n}（{c}）', '{n} ({c})', { n: passiveTitle(x), c: x.cost })).join(t('、', ', ')) }) : undefined,
    });
  }

  // Gear: the slot that adds the least, and the affixes to look for.
  const weakest = [...(report?.gear ?? [])].filter(g => g.rarity !== 'UNIQUE').sort((a, b) => value({ dps: a.dpsPct, ehp: a.ehpPct }) - value({ dps: b.dpsPct, ehp: b.ehpPct }))[0];
  if (weakest && report) {
    const off = report.stats.filter(s => s.group === 'offence' && s.dpsPct > 0).sort((a, b) => b.dpsPct - a.dpsPct).slice(0, 2);
    const def = report.stats.filter(s => s.group === 'defence' && s.ehpPct > 0).sort((a, b) => b.ehpPct - a.ehpPct).slice(0, 1);
    add({
      key: 'gear', level: 'improve', cat: 'gear', go: 'gear',
      title: t('最該先換：{s}（{n}）', 'Replace first: {s} ({n})', { s: slotLabel(weakest.slot), n: itemName(weakest) }),
      detail: [...off, ...def].length ? t('新裝備優先找：{l}', 'Look for: {l}', { l: [...off, ...def].map(s => modLine(s.mod)).join(t('、', ', ')) }) : undefined,
    });
  }

  // Jewels: a socket to take, or the best mod to look for.
  if (advice) {
    if (advice.jewelSockets === 0) {
      add({ key: 'jewel', level: 'info', cat: 'jewels', go: 'jewels', title: t('還沒點珠寶插槽：點一個就能放珠寶', 'No jewel socket allocated: take one to use jewels') });
    } else {
      const best = [...advice.jewels].sort((a, b) => value({ dps: b.dpsPct, ehp: b.ehpPct }) - value({ dps: a.dpsPct, ehp: a.ehpPct }))[0];
      if (best && value({ dps: best.dpsPct, ehp: best.ehpPct }) > 0) {
        add({ key: 'jewel', level: 'improve', cat: 'jewels', go: 'jewels', dps: best.dpsPct, ehp: best.ehpPct, title: t('珠寶找「{m}」', 'Jewels: look for {m}', { m: best.lines.map(modLine).join(' / ') }) });
      }
    }
  }

  add({ key: 'supports', level: 'info', cat: 'skills', go: 'skillsPage', title: t('看看輔助寶石有沒有更好的選擇', 'Check for better support gems'), detail: t('技能頁每個技能的「輔助建議」會逐一試插所有相容的輔助寶石。', 'Each skill on the skills page has "Support ideas": every compatible support is tried.') });

  // Within a level, measured gains first (biggest first), then the rest in the order above.
  const order = (xs: Todo[]) => [...xs.filter(x => value(x) > 0).sort((a, b) => value(b) - value(a)), ...xs.filter(x => !(value(x) > 0))];
  return [...order(urgent), ...order(improve), ...info];
}

function Gain({ x }: { x: Todo }) {
  return (
    <>
      {(x.dps ?? 0) >= 0.05 && <span className="ck-gain dps">DPS {pct(x.dps!)}</span>}
      {(x.ehp ?? 0) >= 0.05 && <span className="ck-gain ehp">EHP {pct(x.ehp!)}</span>}
    </>
  );
}

function ArchetypeNote({ a }: { a: Archetype }) {
  const triggered = a.tags.includes('coc') || a.tags.includes('trigger');
  return (
    <section className="advice-card ok">
      <header><h4>{t('你的配裝：{s}', 'Your build: {s}', { s: a.tags.map(x => t(...ARCHETYPE_LABEL[x])).join('・') })}</h4></header>
      <div className="advice-body">
        <ul>{archetypeAdvice(a.tags).map((line, i) => <li key={i}>{line}</li>)}</ul>
        {a.skills && a.skills.length > 1 && (
          <p className="small">{t('總 DPS 組成：', 'Total DPS is made of: ')}{a.skills.map(s => `${gemName(s.name)} ${compact(s.dps)}${s.onKill ? t('（敵人死亡才觸發）', ' (on kill)') : ''}`).join(t('、', ', '))}</p>
        )}
        {triggered && !a.fullDps && (
          <p className="warn-text small">{t('PoB 只算目前選的主技能。觸發流請在 PoB 技能頁把被觸發的技能勾選「Include in Full DPS」再存檔。', 'PoB only counts the selected main skill. For trigger builds, tick "Include in Full DPS" on the triggered skills in PoB and save.')}</p>
        )}
        <DpsNotes a={a} />
      </div>
    </section>
  );
}

function Pending({ error }: { error?: string }) {
  return error ? <div className="error">{error}</div> : <p className="muted small">{t('計算中…', 'Calculating…')}</p>;
}

export function CheckupPanel({ code, mainSkill, overview, archetype, onGo }: {
  code: string;
  mainSkill?: number;
  overview: Overview;
  archetype?: Archetype;
  onGo?: (tab: 'tree' | 'skills') => void;
}) {
  useLang();
  const audit = useBrain<AuditResult>('audit', { code, mainSkill }, [code, mainSkill]);
  const report = useLoad(() => upgrades({ code, mainSkill }), [code, mainSkill]);
  const advice = useLoad(() => gearAdvice({ code, mainSkill }), [code, mainSkill]);
  const ins = useInsights(code, mainSkill);
  const [sub, setSub] = useState<Sub>('numbers');
  const [all, setAll] = useState(false);
  const detailRef = useRef<HTMLDivElement>(null);

  const todos = useMemo(() => buildTodos(overview, audit.data, report.data, advice.data), [overview, audit.data, report.data, advice.data]);
  const loading = !audit.data || !report.data || !advice.data;
  const shown = all ? todos : todos.slice(0, 8);

  const go = (x: Todo['go']) => {
    if (!x) return;
    if (x === 'tree') return onGo?.('tree');
    if (x === 'skillsPage') return onGo?.('skills');
    setSub(x);
    requestAnimationFrame(() => detailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };

  const a = audit.data;
  const hits = HITS.map(([k, zh, en]) => ({ zh, en, v: num(overview, `${k}MaximumHitTaken`) })).filter(h => h.v > 0).sort((x, y) => x.v - y.v);
  const low = hits[0];

  return (
    <div className="checkup">
      <div className="ck-tiles">
        <div className="ck-tile">
          <span className="faint small">{t('可持續 DPS（巔峰首領）', 'Sustainable DPS (pinnacle)')}</span>
          {a ? <span className="ck-big">{a.raw.dps > a.sustainable.dps * 1.005 && <s className="faint">{compact(a.raw.dps)}</s>} <b className="gold">{compact(a.sustainable.dps)}</b></span> : <span className="muted">…</span>}
          {a && a.raw.dps > a.sustainable.dps * 1.005 && <span className="faint small">{t('刪除線是 PoB 面板的數字', 'Struck out: PoB’s panel number')}</span>}
        </div>
        <div className="ck-tile">
          <span className="faint small">EHP</span>
          {a ? <span className="ck-big">{a.raw.ehp > a.sustainable.ehp * 1.005 && <s className="faint">{compact(a.raw.ehp)}</s>} <b>{compact(a.sustainable.ehp)}</b></span> : <span className="muted">…</span>}
        </div>
        <div className="ck-tile">
          <span className="faint small">{t('巔峰首領', 'Pinnacle bosses')}</span>
          {a ? <b className={`ck-big ${a.hc.pinnacleReady ? 'ok' : 'neg'}`}>{a.hc.pinnacleReady ? t('可以挑戰', 'Ready') : t('有風險', 'Risky')}</b> : <span className="muted">…</span>}
        </div>
        <div className="ck-tile">
          <span className="faint small">{t('最怕的傷害', 'Weakest against')}</span>
          {low ? <span className="ck-big"><b>{t(low.zh, low.en)}</b> <span className="small">{t('一擊 {v}', 'one hit {v}', { v: compact(low.v) })}</span></span> : <span className="muted">—</span>}
        </div>
      </div>

      <section className="panel ck-todo">
        <h3>{t('該先做的事', 'What to do first')}</h3>
        <p className="faint small">
          {t('把體檢、提升建議、護符與珠寶的結論排成一張清單：先處理會出事的，再依提升幅度排。數字都是 PoB 用你的配裝實際算的。',
            'The audit, upgrade and charm / jewel findings in one list: what breaks the build first, then the biggest gains. Every number is calculated by PoB on your build.')}
          {loading && <span className="muted"> {t('（還在計算，清單會陸續補上）', '(still calculating; more items will appear)')}</span>}
        </p>
        {[audit.error, report.error, advice.error].filter(Boolean).map((e, i) => <div key={i} className="error">{e}</div>)}
        <ol className="ck-list">
          {shown.map(x => (
            <li key={x.key} className={`ck-item ${x.level}`}>
              <div className="ck-item-head">
                <span className={`ck-level ${x.level}`}>{t(...LEVEL[x.level])}</span>
                <span className={`ck-cat cat-${x.cat}`}>{t(...CAT[x.cat])}</span>
                <span className="ck-title">{x.title}</span>
                <Gain x={x} />
                {x.go && <button className="link small ck-go" onClick={() => go(x.go)}>{x.go === 'skillsPage' ? t('到技能頁 →', 'Skills page →') : t('看細節 →', 'Details →')}</button>}
              </div>
              {x.detail && <div className="ck-detail-text small">{x.detail}</div>}
            </li>
          ))}
        </ol>
        {todos.length > shown.length && <button className="ghost small" onClick={() => setAll(true)}>{t('顯示全部（{n} 項）', 'Show all ({n})', { n: todos.length })}</button>}
      </section>

      <div className="ck-detail" ref={detailRef}>
        <div className="up-views ck-subs">
          {SUBS.map(([k, zh, en]) => <button key={k} className={sub === k ? 'active' : ''} onClick={() => setSub(k)}>{t(zh, en)}</button>)}
        </div>
        <section className="panel">
          {sub === 'numbers' && (
            <>
              {archetype?.tags.length ? <ArchetypeNote a={archetype} /> : null}
              {a ? (
                <>
                  <h3>{t('PoB 數字灌水', 'How PoB’s numbers are inflated')}</h3>
                  <InflationSection a={a} />
                  <h3>{t('硬核風險', 'Hardcore risks')}</h3>
                  <HcRiskList a={a} />
                </>
              ) : <Pending error={audit.error} />}
            </>
          )}
          {sub === 'passives' && (
            <>
              <h3>{t('附近值得點的天賦', 'Passives worth taking nearby')}</h3>
              {report.data ? <PassivesList report={report.data} /> : <Pending error={report.error} />}
              {onGo && <p className="small"><button className="link small" onClick={() => onGo('tree')}>{t('到天賦樹試點 →', 'Try them on the tree →')}</button></p>}
              <PruneList ins={ins} />
              <p className="faint small">{t('「只把最弱的幾點天賦重新分配」的試算在「珠寶」分頁的特殊傳奇珠寶試算裡。', 'Re-planning your weakest points (no jewel) is part of the special jewel run under "Jewels".')}</p>
            </>
          )}
          {sub === 'gear' && (
            <>
              <h3>{t('裝備貢獻', 'Gear contribution')}</h3>
              {report.data ? <GearContribution report={report.data} /> : <Pending error={report.error} />}
              <h3>{t('詞綴價值', 'Affix value')}</h3>
              {report.data ? <AffixValues report={report.data} /> : <Pending error={report.error} />}
              <RuneSection code={code} mainSkill={mainSkill} />
              <h3>{t('傳奇裝備', 'Uniques')}</h3>
              <UniqueIdeas code={code} mainSkill={mainSkill} />
            </>
          )}
          {sub === 'jewels' && (
            <>
              {advice.data ? <JewelMods advice={advice.data} /> : <Pending error={advice.error} />}
              <JewelIdeasPanel code={code} mainSkill={mainSkill} />
            </>
          )}
          {sub === 'charms' && (advice.data ? <CharmsFlasks advice={advice.data} /> : <Pending error={advice.error} />)}
          {sub === 'skills' && (
            <>
              <h3>{t('技能、輔助與精魂', 'Skills, supports & Spirit')}</h3>
              <SkillInsights ins={ins} />
              {onGo && <p className="small"><button className="link small" onClick={() => onGo('skills')}>{t('到技能頁看輔助建議 →', 'Support ideas on the skills page →')}</button></p>}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
