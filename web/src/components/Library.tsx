// Build library: guide archetypes, engine-made auto builds (every damage skill on a fitting
// ascendancy) and skill baselines, all composed by the PoB engine. Pick keywords (projectile,
// cold…) to narrow it down and get recommendations; open one to see its full tree, gear, skills
// and supports; load it to analyse it (your own build stays one click away).
import { useEffect, useMemo, useState } from 'react';
import { breakdownMatters, DpsBreakdownView } from './DpsBreakdown.tsx';
import type { AnalyzeResult, DamageSource, GuideData, LibraryCheck, LibraryEntryView, LibraryProgress, LibraryView } from '../../../shared/types.ts';
import { CheckBadges, SurvivalChecks } from './Survival.tsx';
import { t, useLang } from '../i18n.ts';
import { Portrait } from './Portrait.tsx';
import { baseName, classLabel, gemName, itemName, modLine, passiveName, passiveTitle, slotLabel, uniqueName, areaName, monsterName } from '../names.ts';
import { jewelEffect } from '../jewels.ts';
import { libNote } from '../libNote.ts';
import { analyze, computeGuide, copyBuildCode } from '../api.ts';
import { gemArt, itemArt } from '../art.ts';
import { GemHint, GemIcon, ItemHint, ItemIcon, rarityClass } from './Art.tsx';
import { PassiveTreePanel, type TreeOrderMark } from './PassiveTree.tsx';

type Scenario = 'boss' | 'mapping';
type Kind = 'builds' | 'archetype' | 'auto' | 'skill';

// The dialog is only offered in the desktop app.
const api = () => window.poe2auto!;
// PoB computed a damage number for this build (some minion/trigger set-ups come out as 0).
// Triggered skills PoB cannot time (Starfall from The Stars Answer, Elemental Storm…) come out
// with no use rate (Speed 0) and "DPS" = one hit: that is not damage per second, so not ranked.
const hitOnly = (e: LibraryEntryView) => !((e.stats.Speed ?? 0) > 0) && !((e.stats.FullDPS ?? 0) > 0) && !((e.stats.MinionDPS ?? 0) > 0) && !((e.stats.DotDPS ?? 0) > 0) && (e.stats.CombinedDPS ?? 0) > 0;
const hasDps = (e: LibraryEntryView, s: Scenario) => (e.scenarios[s]?.dps ?? 0) > 0 && !hitOnly(e);
// A build without a DPS number still worth listing: guide builds, and auto builds whose damage
// PoB misses (minions, totems, triggers). Other auto builds at 0 are utility skills (curses,
// Meditate…), not damage builds, so they are left out.
const unrankable = (e: LibraryEntryView, ks?: Set<string>) =>
  e.kind === 'archetype' || hitOnly(e) || (e.kind === 'auto' && !ks?.has('curse') && ['minion', 'totem', 'trigger'].some(k => ks?.has(k)));
const fmt = (n: number) =>(n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : n >= 1e4 ? `${(n / 1e3).toFixed(1)}k` : Math.round(n).toLocaleString());

/** Keyword chips, grouped. Labels [zh, en]. */
const KEYWORDS: Array<{ group: [string, string]; items: Array<[string, string, string]> }> = [
  { group: ['類型', 'Type'], items: [['attack', '攻擊', 'Attack'], ['spell', '法術', 'Spell'], ['minion', '召喚', 'Minion']] },
  { group: ['元素', 'Element'], items: [['fire', '火焰', 'Fire'], ['cold', '冰冷', 'Cold'], ['lightning', '閃電', 'Lightning'], ['chaos', '混沌', 'Chaos'], ['physical', '物理', 'Physical']] },
  {
    group: ['玩法', 'Style'], items: [
      ['projectile', '投射物', 'Projectile'], ['melee', '近戰', 'Melee'], ['area', '範圍', 'Area'], ['slam', '猛擊', 'Slam'], ['strike', '打擊', 'Strike'],
      ['chaining', '連鎖', 'Chaining'], ['nova', '新星', 'Nova'], ['channelling', '引導', 'Channelling'], ['totem', '圖騰', 'Totem'], ['trigger', '觸發', 'Trigger'],
      ['grenade', '榴彈', 'Grenade'], ['curse', '詛咒', 'Curse'], ['shapeshift', '變身', 'Shapeshift'], ['companion', '同伴', 'Companion'], ['warcry', '戰吼', 'Warcry'],
    ],
  },
  {
    group: ['傷害方式', 'Damage'], items: [
      ['crit', '暴擊', 'Crit'], ['dot', '持續傷害', 'Damage over time'], ['poison', '中毒', 'Poison'], ['bleed', '流血', 'Bleed'], ['ignite', '點燃', 'Ignite'],
    ],
  },
  { group: ['防禦', 'Defence'], items: [['life', '生命', 'Life'], ['es', '能量護盾', 'Energy shield'], ['armour', '護甲', 'Armour'], ['evasion', '閃避', 'Evasion']] },
  {
    group: ['武器', 'Weapon'], items: [
      ['sword', '劍', 'Sword'], ['dagger', '匕首', 'Dagger'], ['claw', '爪', 'Claw'], ['bow', '弓', 'Bow'], ['crossbow', '十字弓', 'Crossbow'],
      ['spear', '長矛', 'Spear'], ['quarterstaff', '武杖', 'Quarterstaff'], ['mace', '錘', 'Mace'], ['talisman', '魔符', 'Talisman'],
      ['wand', '法杖', 'Wand'], ['staff', '長杖', 'Staff'], ['sceptre', '權杖', 'Sceptre'],
    ],
  },
];
const KEYWORD_LABEL = new Map(KEYWORDS.flatMap(g => g.items.map(([k, zh, en]) => [k, [zh, en] as [string, string]])));

/** Keywords of an entry (older libraries have none stored: derive the basics from the template). */
function keywordsOf(e: LibraryEntryView): Set<string> {
  if (e.keywords?.length) return new Set(e.keywords);
  const tpl = e.template;
  const out = new Set<string>([tpl.damage, ...(tpl.tags ?? [])]);
  if (tpl.element) out.add(tpl.element);
  if (tpl.tags?.includes('coc')) out.add('trigger');
  const life = e.stats.Life ?? 0, es = e.stats.EnergyShield ?? 0;
  if (es >= life * 0.6) out.add('es');
  if (life >= es * 0.6) out.add('life');
  const def = (tpl.defence ?? '').toLowerCase();
  if (def.includes('armour')) out.add('armour');
  if (def.includes('evasion')) out.add('evasion');
  if (tpl.weapon?.type === 'Bow') out.add('bow');
  if (tpl.weapon?.type === 'Crossbow') out.add('crossbow');
  if (tpl.weapon?.type === 'Spear') out.add('spear');
  const w = tpl.weapon?.type;
  if (w?.includes('Sword')) out.add('sword');
  if (w === 'Dagger') out.add('dagger');
  if (w === 'Claw') out.add('claw');
  return out;
}

function progressText(p: LibraryProgress): string {
  const cur = (id?: string) => (!id ? '' : ` · ${id.startsWith('skill:') || id.startsWith('auto:') ? gemName(id.replace(/^\w+:/, '')) : id}`);
  if (p.phase === 'reference') return t('檢查 PoB 計算是否改變… {d}/{n}', 'Checking whether PoB’s calculation changed… {d}/{n}', { d: p.done, n: p.total });
  if (p.phase === 'compose') return t('重算中 {d}/{n}', 'Recomputing {d}/{n}', { d: p.done, n: p.total }) + cur(p.current);
  return t('準備中…', 'Starting…');
}

const KIND_LABEL: Record<LibraryEntryView['kind'], [string, string]> = {
  archetype: ['攻略流派', 'Guide build'], auto: ['自動組合', 'Auto build'], skill: ['技能基準', 'Skill baseline'],
};

const SOURCE_LABEL: Record<DamageSource['kind'], [string, string]> = {
  support: ['輔助', 'Support'], buff: ['增益', 'Buff'], ascendancy: ['昇華', 'Ascendancy'], keystone: ['基石', 'Keystone'],
  notable: ['天賦', 'Notable'], unique: ['傳奇', 'Unique'], jewel: ['珠寶', 'Jewel'],
};

/** Display name of a damage source in the UI language. */
function sourceName(d: DamageSource): string {
  if (d.kind === 'support' || d.kind === 'buff') return gemName(d.name);
  if (d.kind === 'unique' || d.kind === 'jewel') return uniqueName(d.name);
  return passiveName(d.name, d.id);
}

const quoted = (name: string) => t('「{x}」', ' "{x}"', { x: name });

/** Short line for the list: the three biggest damage sources. */
function sourcesLine(e: LibraryEntryView): string {
  const top = (e.damageSources ?? []).slice(0, 3);
  if (!top.length) return '';
  return t('傷害來自：', 'Damage from: ') + top.map(d => `${t(...SOURCE_LABEL[d.kind])}${quoted(sourceName(d))}`).join(t('、', ', '));
}

const ELEMENT_ZH: Record<string, [string, string]> = {
  fire: ['火焰', 'fire'], cold: ['冰冷', 'cold'], lightning: ['閃電', 'lightning'], chaos: ['混沌', 'chaos'], physical: ['物理', 'physical'],
};
const STYLE_ZH: Array<[string, string, string]> = [
  ['projectile', '投射物', 'projectiles'], ['chaining', '連鎖', 'chaining'], ['area', '範圍', 'area'], ['melee', '近戰', 'melee'], ['totem', '圖騰', 'totems'],
  ['trigger', '觸發', 'triggers'], ['channelling', '引導', 'channelling'], ['grenade', '榴彈', 'grenades'], ['companion', '同伴', 'a companion'], ['shapeshift', '變身', 'shapeshifting'],
];

/** A few sentences on how the build deals damage, from its skills, keywords and damage sources. */
function describeBuild(e: LibraryEntryView, kws: Set<string>): string[] {
  const tpl = e.template;
  const main = tpl.skills.find(s => s.main)?.gems[0] ?? tpl.skills[0]?.gems[0] ?? '';
  const el = tpl.element && ELEMENT_ZH[tpl.element];
  const kind = tpl.damage === 'minion' ? t('召喚', 'minion') : tpl.damage === 'spell' ? t('法術', 'spell') : t('攻擊', 'attack');
  const styles = STYLE_ZH.filter(([k]) => kws.has(k)).slice(0, 3).map(([, zh, en]) => t(zh, en));
  const out: string[] = [];
  out.push(t('以「{s}」為主力的{el}{k}流派{st}。', 'A {el} {k} build around {s}{st}.', {
    s: gemName(main), el: el ? t(...el) : '', k: kind,
    st: styles.length ? t('（{x}）', ' ({x})', { x: styles.join(t('、', ', ')) }) : '',
  }));
  const how: string[] = [];
  if (kws.has('crit')) how.push(t('高暴擊', 'high critical strike chance'));
  if (kws.has('poison')) how.push(t('疊中毒', 'stacking poison'));
  if (kws.has('bleed')) how.push(t('流血', 'bleeding'));
  if (kws.has('ignite')) how.push(t('點燃', 'ignite'));
  if (kws.has('dot') && !kws.has('poison') && !kws.has('bleed') && !kws.has('ignite')) how.push(t('持續傷害', 'damage over time'));
  if (how.length) out.push(t('主要靠{x}打傷害。', 'Damage comes mostly from {x}.', { x: how.join(t('、', ', ')) }));
  const src = (e.damageSources ?? []).slice(0, 4);
  if (src.length) {
    out.push(t('少了這些傷害掉最多：', 'What it loses most without: ') + src.map(d => `${t(...SOURCE_LABEL[d.kind])}${quoted(sourceName(d))}${t('（−{p}%）', ' (−{p}%)', { p: Math.round(d.pct) })}`).join(t('、', ', ')) + t('。', '.'));
  }
  if (e.jewels?.length) out.push(t('特殊珠寶：', 'Special jewels: ') + e.jewels.map(j => uniqueName(j.name)).join(t('、', ', ')) + t('（見下方）。', ' (see below).'));
  return out;
}

export function LibraryDialog({ onPick, onClose, busy, onGoal, mine }: {
  onPick: (code: string, name: string) => void; onClose: () => void; busy?: boolean;
  /** The user's own build (corrected DPS in its combat settings, EHP), to compare each entry with. */
  mine?: { dps: number; ehp: number };
  /** Set the entry as the build to work towards (shown when the user has a build of their own). */
  onGoal?: (e: LibraryEntryView, name: string) => void;
}) {
  const lang = useLang();
  const [view, setView] = useState<LibraryView>();
  const [check, setCheck] = useState<LibraryCheck>();
  const [error, setError] = useState<string>();
  const [kind, setKind] = useState<Kind>('builds');
  const [scenario, setScenario] = useState<Scenario>('boss');
  const [query, setQuery] = useState('');
  const [cls, setCls] = useState('');
  const [asc, setAsc] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [detail, setDetail] = useState<LibraryEntryView>();
  const [progress, setProgress] = useState<LibraryProgress | null>(null);
  const [note, setNote] = useState<string>();
  const [limit, setLimit] = useState(40);

  const load = async () => {
    const r = await api().library();
    if (r.ok) { setView(r.value); setProgress(r.value.running); } else setError(r.error);
    const c = await api().libraryCheck();
    if (c.ok) setCheck(c.value);
  };
  useEffect(() => { void load(); }, []);
  useEffect(() => api().onLibraryProgress(p => setProgress(p.phase === 'done' && p.total === 0 ? null : p)), []);
  useEffect(() => { setLimit(40); }, [kind, scenario, query, cls, asc, picked]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { if (detail) setDetail(undefined); else onClose(); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [detail, onClose]);

  async function update() {
    setNote(undefined);
    setError(undefined);
    const r = await api().libraryUpdate();
    if (!r.ok) { setError(r.error); return; }
    const s = r.value;
    setNote(s.cancelled
      ? t('已停止；已算好的結果都保存了，下次會從剩下的繼續。', 'Stopped; finished results are saved and the next update continues with the rest.')
      : t('完成：重算 {c} 個、沿用 {k} 個，{m} 分鐘。', 'Done: {c} recomputed, {k} reused, {m} min.', { c: s.composed, k: s.kept, m: s.minutes })
        + (s.failed ? t('（{f} 個失敗）', ' ({f} failed)', { f: s.failed }) : ''));
    await load();
  }

  const name = (e: LibraryEntryView) => (e.kind !== 'archetype' ? gemName(e.name.en) : lang === 'en' ? e.name.en : e.name.zh);
  const all = useMemo(() => (view?.entries ?? []).filter(e => !e.error && e.code), [view]);
  const kw = useMemo(() => new Map(all.map(e => [e.id, keywordsOf(e)])), [all]);
  const ofKind = (e: LibraryEntryView) => (kind === 'builds' ? e.kind !== 'skill' : e.kind === kind);
  const matchesText = (e: LibraryEntryView, q: string) => !q || [e.name.zh, e.name.en, e.template.class, e.template.ascendancy ?? '', classLabel(e.template.class), classLabel(e.template.ascendancy), name(e),
    ...(e.uniques ?? []), ...[...(kw.get(e.id) ?? [])].flatMap(k => KEYWORD_LABEL.get(k) ?? [k])].some(s => s.toLowerCase().includes(q));
  // Everything but the keyword chips (the chip counts are computed against this).
  const base = useMemo(() => {
    const q = query.trim().toLowerCase();
    // Builds whose DPS PoB cannot compute (some minion, trigger or totem set-ups) stay listed, but
    // unranked; skill baselines without damage (curses, auras…) are left out.
    return all.filter(e => ofKind(e) && (hasDps(e, scenario) || unrankable(e, kw.get(e.id))) && (!cls || e.template.class === cls) && matchesText(e, q));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all, kind, scenario, query, cls, lang, kw]);
  const matching = useMemo(() => base.filter(e => (!asc || e.template.ascendancy === asc) && picked.every(k => kw.get(e.id)?.has(k))), [base, asc, picked, kw]);
  const rows = useMemo(() => matching.filter(e => hasDps(e, scenario))
    .sort((a, b) => b.scenarios[scenario].dps - a.scenarios[scenario].dps), [matching, scenario]);
  const unranked = useMemo(() => matching.filter(e => !hasDps(e, scenario)), [matching, scenario]);
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of base) {
      const ks = kw.get(e.id)!;
      if (!picked.every(k => ks.has(k))) continue;
      if (!asc || e.template.ascendancy === asc) for (const k of ks) m.set(k, (m.get(k) ?? 0) + 1);
      if (e.template.ascendancy) m.set(`asc:${e.template.ascendancy}`, (m.get(`asc:${e.template.ascendancy}`) ?? 0) + 1);
    }
    return m;
  }, [base, asc, picked, kw]);
  // Every ascendancy in the library (by class), for the ascendancy chips.
  const ascendancies = useMemo(() => {
    const m = new Map<string, string>();
    for (const e of all) if (e.template.ascendancy) m.set(e.template.ascendancy, e.template.class);
    return [...m].sort((a, b) => a[1].localeCompare(b[1]) || a[0].localeCompare(b[0])).map(([a]) => a);
  }, [all]);
  const classes = useMemo(() => [...new Set(all.filter(ofKind).map(e => e.template.class))].sort(), [all, kind]); // eslint-disable-line react-hooks/exhaustive-deps
  const top = rows[0]?.scenarios[scenario].dps || 1;
  const failed = (view?.entries ?? []).filter(e => e.error).length;
  const running = !!progress;
  const toggle = (k: string) => setPicked(p => (p.includes(k) ? p.filter(x => x !== k) : [...p, k]));

  // Recommendations among what matches: most damage, toughest, best balance of both.
  const picks = useMemo(() => {
    if (rows.length < 3) return [];
    const maxD = Math.max(...rows.map(e => e.scenarios[scenario].dps)), maxE = Math.max(...rows.map(e => e.scenarios[scenario].ehp));
    const best = (score: (e: LibraryEntryView) => number, skip: string[]) => rows.filter(e => !skip.includes(e.id)).sort((a, b) => score(b) - score(a))[0];
    const dps = best(e => e.scenarios[scenario].dps, []);
    const tank = best(e => e.scenarios[scenario].ehp, [dps.id]);
    const balanced = best(e => Math.sqrt((e.scenarios[scenario].dps / maxD) * (e.scenarios[scenario].ehp / maxE)), [dps.id, tank?.id ?? '']);
    return [
      { label: t('傷害最高', 'Most damage'), e: dps },
      { label: t('攻守平衡', 'Balanced'), e: balanced },
      { label: t('最耐打', 'Toughest'), e: tank },
    ].filter(p => p.e);
  }, [rows, scenario]);

  const pick = (e: LibraryEntryView) => { onPick(e.code, name(e)); onClose(); };

  return (
    <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal library-modal" role="dialog" aria-modal="true" aria-labelledby="library-title">
        <header>
          <h3 id="library-title">{t('流派庫', 'Build library')}</h3>
          <button className="icon" onClick={onClose} aria-label={t('關閉', 'Close')}>✕</button>
        </header>

        {detail ? (
          <LibraryDetail entry={detail} name={name(detail)} scenario={scenario} busy={busy} onBack={() => setDetail(undefined)} onPick={() => pick(detail)}
            onGoal={onGoal ? () => { onGoal(detail, name(detail)); onClose(); } : undefined}
            kws={kw.get(detail.id) ?? new Set()}
            others={all.filter(e => e.id !== detail.id && e.kind !== 'skill' && mainGem(e) === mainGem(detail) && (e.scenarios[scenario]?.dps ?? 0) > 0)
              .sort((a, b) => b.scenarios[scenario].dps - a.scenarios[scenario].dps).slice(0, 8)}
            onOpen={setDetail} />
        ) : (
          <>
            <div className="library-bar">
              <div className="seg">
                {(['builds', 'archetype', 'auto', 'skill'] as Kind[]).map(k => (
                  <button key={k} className={`${k === 'skill' ? 'library-skills-tab ' : ''}${kind === k ? 'active' : ''}`} onClick={() => setKind(k)}>
                    {k === 'builds' ? t('全部流派', 'All builds') : t(...KIND_LABEL[k])}
                  </button>
                ))}
              </div>
              <div className="seg">
                <button className={scenario === 'boss' ? 'active' : ''} onClick={() => setScenario('boss')}>{t('打王', 'Bossing')}</button>
                <button className={scenario === 'mapping' ? 'active' : ''} onClick={() => setScenario('mapping')}>{t('打圖', 'Mapping')}</button>
              </div>
              <select value={cls} onChange={e => setCls(e.target.value)} aria-label={t('職業', 'Class')}>
                <option value="">{t('全部職業', 'All classes')}</option>
                {classes.map(c => <option key={c} value={c}>{classLabel(c)}</option>)}
              </select>
              <input className="pob-search" value={query} onChange={e => setQuery(e.target.value)} placeholder={t('搜尋技能、昇華、傳奇…', 'Search skill, ascendancy, unique…')} />
            </div>

            <div className="kw-groups">
              {KEYWORDS.map(g => (
                <div key={g.group[0]} className="kw-group">
                  <span className="kw-group-label">{t(...g.group)}</span>
                  {g.items.map(([k, zh, en]) => {
                    const on = picked.includes(k);
                    const n = counts.get(k) ?? 0;
                    return (
                      <button key={k} className={`kw-chip ${on ? 'on' : ''}`} disabled={!on && n === 0} onClick={() => toggle(k)} aria-pressed={on}>
                        {t(zh, en)}{!on && <span className="kw-count">{n}</span>}
                      </button>
                    );
                  })}
                </div>
              ))}
              <div className="kw-group kw-asc">
                <span className="kw-group-label">{t('昇華', 'Ascendancy')}</span>
                {ascendancies.map(a => {
                  const on = asc === a;
                  const n = counts.get(`asc:${a}`) ?? 0;
                  return (
                    <button key={a} className={`kw-chip ${on ? 'on' : ''}`} disabled={!on && n === 0} onClick={() => setAsc(on ? '' : a)} aria-pressed={on}>
                      {classLabel(a)}{!on && <span className="kw-count">{n}</span>}
                    </button>
                  );
                })}
              </div>
              {(picked.length > 0 || asc) && <button className="link small kw-clear" onClick={() => { setPicked([]); setAsc(''); }}>{t('清除關鍵字', 'Clear keywords')}</button>}
            </div>

            {error && <div className="error">{error}</div>}
            {!view ? <p className="muted">{t('讀取中…', 'Loading…')}</p>
              : rows.length + unranked.length === 0 ? (
                <p className="muted library-empty">{view.source === 'none'
                  ? t('還沒有流派庫。按下方「更新」讓電腦計算（第一次需要比較久，可以掛著跑）。', 'No library yet. Click “Update” below to compute it (the first run takes a while; you can leave it running).')
                  : t('沒有符合的流派，少選一個關鍵字試試。', 'Nothing matches; try one keyword fewer.')}</p>
              ) : (
                <>
                  {picks.length > 0 && (
                    <div className="lib-picks">
                      {picks.map(p => {
                        const s = p.e.scenarios[scenario];
                        return (
                          <button key={p.label} className="lib-pick" onClick={() => setDetail(p.e)}>
                            <span className="lib-pick-label">{p.label}</span>
                            <Portrait ascendancy={p.e.template.ascendancy} cls={p.e.template.class} size={44} />
                            <b>{name(p.e)}</b>
                            <span className="muted small">{classLabel(p.e.template.ascendancy || p.e.template.class)}</span>
                            <span className="lib-pick-nums"><span>DPS <b>{fmt(s.dps)}</b></span><span>EHP <b>{fmt(s.ehp)}</b></span></span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                  {mine && mine.dps > 0 && <p className="small lib-mine">{t('你的配裝：DPS {d}、EHP {e}（目前戰鬥設定）。每列右邊是這個流派是你的幾倍。', 'Your build: DPS {d}, EHP {e} (current combat settings). Each row shows how many times yours it is.', { d: fmt(mine.dps), e: fmt(mine.ehp) })}</p>}
                  <p className="faint small library-count">{t('符合 {n} 個，依{s} DPS 排序', '{n} match, by {s} DPS', { n: rows.length, s: scenario === 'boss' ? t('打王', 'bossing') : t('打圖', 'mapping') })}</p>
                  <ol className="library-list">
                    {rows.slice(0, limit).map((e, i) => {
                      const s = e.scenarios[scenario];
                      const tpl = e.template;
                      const ks = [...(kw.get(e.id) ?? [])].filter(k => KEYWORD_LABEL.has(k) && !['life', 'es', 'armour', 'evasion'].includes(k)).slice(0, 6);
                      return (
                        <li key={e.id} className="library-row">
                          <span className="library-rank">{i + 1}</span>
                          <div className="library-main">
                            <div className="library-name">
                              <Portrait ascendancy={tpl.ascendancy} cls={tpl.class} />
                              <button className="library-open" onClick={() => setDetail(e)}><b>{name(e)}</b></button>
                              <span className="muted small">{classLabel(tpl.ascendancy || tpl.class)}</span>
                              <span className={`lib-kind ${e.kind}`}>{t(...KIND_LABEL[e.kind])}</span>
                              <CheckBadges checks={e.checks} />
                            </div>
                            <div className="library-tags">
                              {ks.map(k => <span key={k} className={`kw-tag ${picked.includes(k) ? 'on' : ''} el-${k}`}>{t(...KEYWORD_LABEL.get(k)!)}</span>)}
                              {!!e.uniques?.length && <span className="faint small library-uniques">{e.uniques.slice(0, 2).map(u => itemName({ name: u, title: u, rarity: 'UNIQUE' })).join(t('、', ', '))}</span>}
                              {!!e.jewels?.length && <span className="small library-jewels">◆ {e.jewels.map(j => uniqueName(j.name)).join(t('、', ', '))}</span>}
                            </div>
                            {sourcesLine(e) && <div className="faint small library-how">{sourcesLine(e)}</div>}
                            <div className="library-bar-dps"><span style={{ width: `${Math.max(2, (s.dps / top) * 100)}%` }} /></div>
                          </div>
                          <div className="library-num">
                            <b>{fmt(s.dps)}</b>
                            <span className="faint small">{scenario === 'boss' ? t('打王', 'Boss') : t('打圖', 'Map')} {s.fullDps ? t('完整 DPS', 'Full DPS') : 'DPS'}</span>
                            {breakdownMatters(s.pobDps, s.dps) && <span className="faint small lib-pob" title={t('PoB 自己算出的數字（未經 Poe2Auto 修正）', "PoB's own number (before Poe2Auto's corrections)")}>PoB {fmt(s.pobDps!)}</span>}
                          </div>
                          <div className="library-num lib-other">
                            {(() => { const o = e.scenarios[scenario === 'boss' ? 'mapping' : 'boss']; return o ? <b>{fmt(o.dps)}</b> : <b className="faint">—</b>; })()}
                            <span className="faint small">{scenario === 'boss' ? t('打圖', 'Map') : t('打王', 'Boss')}</span>
                          </div>
                          <div className="library-num">
                            <b>{fmt(s.ehp)}</b>
                            <span className="faint small">EHP</span>
                          </div>
                          {mine && mine.dps > 0 && (
                            <div className="library-num lib-vs" title={t('和你的配裝比（你的數字用目前的戰鬥設定）', 'Compared with your build (yours uses its current combat settings)')}>
                              <b className={s.dps >= mine.dps ? 'up' : 'down'}>×{(s.dps / mine.dps).toFixed(s.dps / mine.dps >= 10 ? 0 : 1)}</b>
                              <span className="faint small">{t('你的 DPS', 'your DPS')}</span>
                            </div>
                          )}
                          <div className="library-actions">
                            <button className="ghost small library-detail-btn" onClick={() => setDetail(e)}>{t('詳細', 'Details')}</button>
                            <button className="primary small library-load" disabled={busy} onClick={() => pick(e)}>{t('載入分析', 'Analyse')}</button>
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                  {rows.length > limit && <button className="ghost small library-more" onClick={() => setLimit(l => l + 60)}>{t('顯示更多（還有 {n} 個）', 'Show more ({n} left)', { n: rows.length - limit })}</button>}
                  {unranked.length > 0 && (
                    <div className="library-unranked">
                      <h4>{t('DPS 無法計算（{n} 個，不參與排名）', 'DPS not computable ({n}, not ranked)', { n: unranked.length })}</h4>
                      <p className="faint small">{t('PoB 算不出這些流派的主要傷害（例如部分召喚物、觸發或特殊機制），所以不和其他流派比 DPS。不代表它們弱；EHP、天賦與裝備仍可參考。',
                        'PoB cannot compute the main damage of these builds (some minions, triggers or special mechanics), so they are not ranked by DPS. That does not make them weak; EHP, passives and gear still apply.')}</p>
                      <ul className="library-list">
                        {unranked.map(e => (
                          <li key={e.id} className="library-row unranked">
                            <span className="library-rank">—</span>
                            <div className="library-main">
                              <div className="library-name">
                                <Portrait ascendancy={e.template.ascendancy} cls={e.template.class} />
                                <button className="library-open" onClick={() => setDetail(e)}><b>{name(e)}</b></button>
                                <span className="muted small">{classLabel(e.template.ascendancy || e.template.class)}</span>
                                <span className={`lib-kind ${e.kind}`}>{t(...KIND_LABEL[e.kind])}</span>
                                <CheckBadges checks={e.checks} />
                              </div>
                              {!!e.jewels?.length && <div className="library-tags"><span className="small library-jewels">◆ {e.jewels.map(j => uniqueName(j.name)).join(t('、', ', '))}</span></div>}
                            </div>
                            <div className="library-num">
                              <b className="faint">{hitOnly(e) ? fmt(e.stats.AverageHit ?? e.stats.CombinedDPS ?? 0) : t('無法計算', 'n/a')}</b>
                              <span className="faint small">{hitOnly(e) ? t('單次命中', 'per hit') : 'DPS'}</span>
                            </div>
                            <div className="library-num">
                              <b>{fmt(e.scenarios[scenario]?.ehp ?? 0)}</b>
                              <span className="faint small">EHP</span>
                            </div>
                            <div className="library-actions">
                              <button className="ghost small library-detail-btn" onClick={() => setDetail(e)}>{t('詳細', 'Details')}</button>
                              <button className="primary small library-load" disabled={busy} onClick={() => pick(e)}>{t('載入分析', 'Analyse')}</button>
                            </div>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </>
              )}
            <p className="faint small library-explain">
              {kind === 'skill'
                ? t('技能基準：每個技能只配標準裝備和 5 個自動挑的輔助，不點天賦、不選昇華，用來看技能本身的底子。', 'Skill baseline: each skill on standard gear with 5 auto-picked supports, no passives or ascendancy: the skill’s own baseline.')
                : t('攻略流派依攻略網站的玩法組成；自動組合是 PoB 引擎把每個傷害技能配上適合的職業和昇華，自己點天賦、挑輔助組出來的。全部用同一套標準裝備（中後期稀有裝、抗性補滿），數字適合互相比較，實際強度看你的裝備。',
                  'Guide builds follow build guides; auto builds are every damage skill put on a fitting class and ascendancy, with passives and supports picked by the PoB engine. All use the same standard gear (mid-endgame rares, resists capped): good for comparing, real strength depends on your gear.')}
            </p>
            {failed > 0 && <p className="faint small">{t('{n} 個沒有算成功，下次更新會重試。', '{n} could not be computed; the next update retries them.', { n: failed })}</p>}
          </>
        )}

        <footer className="library-footer">
          <span className="faint small">
            {view && view.source !== 'none' && t('PoB {v} 計算 · {d}', 'Computed with PoB {v} · {d}', { v: view.pobVersion, d: view.updatedAt.slice(0, 10) })}
            {check && check.pending > 0 && !running && (
              <> · <b className="library-pending">{check.libraryVersion && check.pobVersion !== check.libraryVersion
                ? t('PoB 已更新到 {v}，{n} 個結果受影響需要重算', 'PoB is now {v}; {n} results are affected', { v: check.pobVersion, n: check.pending })
                : t('{n} 個結果待計算', '{n} results to compute', { n: check.pending })}</b></>
            )}
            {check && check.pending === 0 && check.engineChanged && !running && <> · {t('PoB 計算程式有變，更新時會先做參考檢查', 'PoB’s calculation code changed; an update checks reference builds first')}</>}
            {note && <> · {note}</>}
          </span>
          {running ? (
            <>
              <span className="small library-progress">{progressText(progress!)}</span>
              <button className="ghost small" onClick={() => void api().libraryCancel()}>{t('停止', 'Stop')}</button>
            </>
          ) : (
            <button className="primary small library-update" disabled={!check || (check.pending === 0 && !check.engineChanged)} onClick={() => void update()}
              title={t('只重算 PoB 更新後受影響的部分；其餘沿用', 'Only recomputes what a PoB update affected; the rest is reused')}>
              {t('更新', 'Update')}
            </button>
          )}
        </footer>
      </div>
    </div>
  );
}

type DetailTab = 'build' | 'tree';

const mainGem = (e: LibraryEntryView) => e.template.skills.find(s => s.main)?.gems[0] ?? e.template.skills[0]?.gems[0];

/** One library build in full: numbers, skills with supports, gear with mods, passives in order. */
function LibraryDetail({ entry, name, scenario, busy, onBack, onPick, onGoal, kws, others, onOpen }: {
  entry: LibraryEntryView; name: string; scenario: Scenario; busy?: boolean; onBack: () => void; onPick: () => void; onGoal?: () => void;
  kws: Set<string>; others: LibraryEntryView[]; onOpen: (e: LibraryEntryView) => void;
}) {
  const lang = useLang();
  const [res, setRes] = useState<AnalyzeResult>();
  const [guide, setGuide] = useState<GuideData>();
  const [error, setError] = useState<string>();
  const [tab, setTab] = useState<DetailTab>('build');
  const [copied, setCopied] = useState(false);
  const [treeFocus, setTreeFocus] = useState<{ ids: number[]; seq: number }>();
  const showOnTree = (id: number) => setTreeFocus(f => ({ ids: [id], seq: (f?.seq ?? 0) + 1 }));
  useEffect(() => {
    let cancelled = false;
    setRes(undefined); setGuide(undefined); setError(undefined); setTreeFocus(undefined);
    (async () => {
      try {
        const r = await analyze({ code: entry.code });
        if (cancelled) return;
        setRes(r);
        const g = await computeGuide({ code: entry.code, mainSkill: r.info.mainSocketGroup, title: name });
        if (!cancelled) setGuide(g);
      } catch (e) { if (!cancelled) setError((e as Error).message); }
    })();
    return () => { cancelled = true; };
  }, [entry.code]); // eslint-disable-line react-hooks/exhaustive-deps

  const tpl = entry.template;
  const s = entry.scenarios[scenario];
  const o = res?.overview ?? {};
  const n = (k: string) => (typeof o[k] === 'number' ? (o[k] as number) : 0);
  const big = guide?.steps.filter(st => st.target && (st.target.kind === 'keystone' || st.target.kind === 'notable')) ?? [];
  const keystones = big.filter(st => st.target!.kind === 'keystone');
  const notables = big.filter(st => st.target!.kind === 'notable');
  const asc = guide?.ascendancySteps.filter(st => st.target) ?? [];
  const smallCount = guide ? guide.passiveCount - big.length : 0;
  // Numbers on the tree: keystones and notables in the order to take them, ascendancy as A1, A2…
  const orderNo = new Map(big.map((st, i) => [st.target!.id, i + 1]));
  const order: TreeOrderMark[] = [
    ...big.map((st, i) => ({ id: st.target!.id, label: String(i + 1) })),
    ...asc.map((st, i) => ({ id: st.target!.id, label: `A${i + 1}`, asc: true })),
  ];

  return (
    <div className="library-detail-view">
      <div className="lib-detail-head">
        <button className="link lib-back" onClick={onBack}>← {t('回到列表', 'Back to the list')}</button>
        <div className="lib-detail-title">
          <h2>{name}</h2>
          <span className="muted">{classLabel(tpl.ascendancy || tpl.class)} · {classLabel(tpl.class)}</span>
          <span className={`lib-kind ${entry.kind}`}>{t(...KIND_LABEL[entry.kind])}</span>
        </div>
        <div className="lib-detail-actions">
          <button className="ghost small" onClick={() => { void copyBuildCode(entry.code).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); }); }}>
            {copied ? t('已複製 ✔', 'Copied ✔') : t('複製 PoB 分享碼', 'Copy PoB code')}
          </button>
          {onGoal && <button className="ghost library-goal" disabled={busy} onClick={onGoal}
            title={t('把這個流派當成你要練到的目標：目標頁會列出從你現在的配裝一步一步換過去的順序', 'Work towards this build: the Goal page lists the steps from your current build, one piece at a time')}>
            {t('設為目標', 'Set as goal')}</button>}
          <button className="primary library-load" disabled={busy} onClick={onPick}>{t('載入分析', 'Analyse this build')}</button>
        </div>
      </div>
      <p className="faint small">{t('載入後可以隨時按「回到我的配裝」切回你自己的角色。', 'After loading, “Back to my build” switches back to your own character at any time.')}</p>

      <div className="lib-stats">
        <div><span>{t('打王 DPS', 'Boss DPS')}</span>{hasDps(entry, 'boss') ? <b>{fmt(entry.scenarios.boss!.dps)}</b> : <b className="faint lib-na">{hitOnly(entry) ? t('單次 {n}', '{n} per hit', { n: fmt(entry.stats.AverageHit ?? entry.stats.CombinedDPS ?? 0) }) : t('無法計算', 'n/a')}</b>}</div>
        <div><span>{t('打圖 DPS', 'Map DPS')}</span>{hasDps(entry, 'mapping') ? <b>{fmt(entry.scenarios.mapping!.dps)}</b> : <b className="faint lib-na">{t('無法計算', 'n/a')}</b>}</div>
        <div><span>EHP</span><b>{fmt(s?.ehp ?? 0)}</b></div>
        <div><span>{t('生命', 'Life')}</span><b className="life">{fmt(entry.stats.Life ?? 0)}</b></div>
        <div><span>{t('能量護盾', 'Energy shield')}</span><b className="es">{fmt(entry.stats.EnergyShield ?? 0)}</b></div>
        <div><span>{t('抗性', 'Resists')}</span><b className="lib-res">
          <i className="fire">{Math.round(entry.stats.FireResist ?? 0)}</i>/<i className="cold">{Math.round(entry.stats.ColdResist ?? 0)}</i>/<i className="lightning">{Math.round(entry.stats.LightningResist ?? 0)}</i>/<i className="chaos">{Math.round(entry.stats.ChaosResist ?? 0)}</i>
        </b></div>
      </div>
      {(['boss', 'mapping'] as const).some(k => breakdownMatters(entry.scenarios[k]?.pobDps, entry.scenarios[k]?.dps ?? 0)) && (
        <div className="lib-breakdowns">
          {(['boss', 'mapping'] as const).map(k => {
            const sc = entry.scenarios[k];
            if (!sc || sc.pobDps === undefined) return null;
            return <DpsBreakdownView key={k} title={k === 'boss' ? t('打王', 'Bossing') : t('打圖', 'Mapping')} pob={sc.pobDps} final={sc.dps} steps={sc.steps ?? []} />;
          })}
        </div>
      )}

      <div className="seg lib-detail-tabs">
        <button className={tab === 'build' ? 'active' : ''} onClick={() => setTab('build')}>{t('配置', 'Build')}</button>
        <button className={tab === 'tree' ? 'active' : ''} onClick={() => setTab('tree')}>{t('天賦樹', 'Passive tree')}</button>
      </div>

      {error && <div className="error">{error}</div>}
      {tab === 'tree' ? (
        <div className="lib-tree"><PassiveTreePanel code={entry.code} mainSkill={res?.info.mainSocketGroup} order={order} focus={treeFocus} /></div>
      ) : !res ? <p className="muted">{t('PoB 正在載入這個配裝…', 'PoB is loading this build…')}</p> : (
        <div className="lib-detail-grid">
          <section className="lib-sec">
            <h4>{t('這個流派怎麼打傷害', 'How this build deals damage')}</h4>
            <div className="lib-how">
              {describeBuild(entry, kws).map((line, i) => <p key={i}>{line}</p>)}
              {tpl.notes && <p className="lib-notes">{lang === 'en' ? tpl.notes.en : tpl.notes.zh}</p>}
              {/* How PoB was made to compute the damage (companion beast picked, main sub-skill switched). */}
              {(entry.warnings ?? []).filter(w => /^(同伴：|幽魂：|主技能改算|血統輔助：|Companion: |Spectre: |Main skill set to|Lineage support: )/.test(w)).map((w, i) => <p key={`w${i}`} className="faint small lib-calc-note">ⓘ {libNote(w, lang !== 'en', { gem: gemName, monster: monsterName })}</p>)}
              {hitOnly(entry) && <p className="faint small lib-calc-note">ⓘ {t('PoB 只算出單次命中 {n}，沒有算出它每秒觸發幾次，所以不能當 DPS 排名。', 'PoB computes one hit of {n} but not how often it triggers, so it is not ranked by DPS.', { n: fmt(entry.stats.AverageHit ?? entry.stats.CombinedDPS ?? 0) })}</p>}
              {!hasDps(entry, scenario) && !hitOnly(entry) && <p className="faint small lib-calc-note">ⓘ {t('PoB 算不出這個流派的主要傷害，所以 DPS 顯示「無法計算」、不參與排名。載入分析後可按「poe.ninja 同類配裝」，看實際有沒有人玩到高等。',
                'PoB cannot compute this build\'s main damage, so DPS shows n/a and it is not ranked. After loading it, “Similar on poe.ninja” shows whether people play it at high level.')}</p>}
            </div>
            {!!entry.damageSources?.length && (
              <ul className="lib-sources">
                {entry.damageSources.slice(0, 8).map((d, i) => (
                  <li key={i}>
                    <span className={`lib-src-kind k-${d.kind}`}>{t(...SOURCE_LABEL[d.kind])}</span>
                    <span className="lib-src-name">{sourceName(d)}</span>
                    <span className="lib-src-bar"><span style={{ width: `${Math.min(100, d.pct)}%` }} /></span>
                    <span className="lib-src-pct">−{Math.round(d.pct)}%</span>
                  </li>
                ))}
              </ul>
            )}
            {!!entry.damageSources?.length && <p className="faint small">{t('長條：拿掉這一項，DPS 會掉多少。', 'Bars: how much DPS drops without it.')}</p>}
            {entry.pets && entry.pets.options.length > 0 && <PetsSection pets={entry.pets} />}
          {!!entry.jewels?.length && (
              <>
                <h4>{t('特殊珠寶', 'Special jewels')}</h4>
                <ul className="lib-jewels">
                  {entry.jewels.map((j, i) => (
                    <li key={i}>
                      <b className="unique">{uniqueName(j.name)}</b>
                      <span className="lib-jewel-gain">{j.dpsPct >= 0.5 && <span className="pos">DPS +{Math.round(j.dpsPct)}%</span>}{Math.abs(j.ehpPct) >= 0.5 && <span className={j.ehpPct > 0 ? 'pos' : 'neg'}> EHP {j.ehpPct > 0 ? '+' : ''}{Math.round(j.ehpPct)}%</span>}</span>
                      <div className="small">{jewelEffect(j)}</div>
                      {j.added.length > 0 && <div className="faint small">{t('因此多點了：', 'So the tree also takes: ')}{j.added.map(n => passiveName(n)).join(t('、', ', '))}</div>}
                    </li>
                  ))}
                </ul>
              </>
            )}
            <h4>{t('技能與輔助寶石', 'Skills and supports')}</h4>
            {!guide ? <p className="muted small">{t('讀取中…', 'Loading…')}</p> : (
              <ul className="lib-skills">
                {guide.skills.map(sk => (
                  <li key={sk.index} className={sk.main ? 'main' : ''}>
                    <GemIcon src={gemArt(sk.gameId)} name={sk.name} size={38} badge={sk.level} hint={<GemHint name={sk.name} level={sk.level} />} />
                    <div>
                      <b className="gem-active">{gemName(sk.name)}</b>{sk.main && <span className="lib-main-tag">{t('主技能', 'Main')}</span>}
                      <div className="lib-supports">
                        {sk.supports.map((g, i) => (
                          <span key={i} className="lib-support">
                            <GemIcon src={gemArt(g.gameId)} name={g.name} size={24} hint={<GemHint name={g.name} level={g.level} support />} />
                            <span className="small">{gemName(g.name)}</span>
                          </span>
                        ))}
                        {sk.supports.length === 0 && <span className="faint small">{t('沒有輔助寶石', 'No supports')}</span>}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {!!entry.buffs?.length && <p className="small"><span className="muted">{t('光環／增益：', 'Buffs: ')}</span>{entry.buffs.map(gemName).join(t('、', ', '))}</p>}

            <h4>{t('天賦', 'Passives')}</h4>
            {!guide ? <p className="muted small">{t('讀取中…', 'Loading…')}</p> : (
              <>
                {asc.length > 0 && (
                  <div className="lib-passive-row"><span className="muted small">{t('昇華', 'Ascendancy')}</span>
                    <div className="lib-chips">{asc.map((st, i) => <button key={st.key} className="lib-node asc" title={st.target!.stats.join('\n')} onClick={() => showOnTree(st.target!.id)}><i className="lib-no asc">A{i + 1}</i>{passiveTitle(st.target!)}</button>)}</div></div>
                )}
                {keystones.length > 0 && (
                  <div className="lib-passive-row"><span className="muted small">{t('基石', 'Keystones')}</span>
                    <div className="lib-chips">{keystones.map(st => <button key={st.key} className="lib-node keystone" title={st.target!.stats.join('\n')} onClick={() => showOnTree(st.target!.id)}><i className="lib-no">{orderNo.get(st.target!.id)}</i>{passiveTitle(st.target!)}</button>)}</div></div>
                )}
                <div className="lib-tree-mini"><PassiveTreePanel code={entry.code} mainSkill={res?.info.mainSocketGroup} order={order} focus={treeFocus} compact /></div>
                <div className="lib-passive-row"><span className="muted small">{t('核心天賦（照點的順序）', 'Notables (in order)')}</span>
                  <ol className="lib-notables">{notables.map(st => (
                    <li key={st.key} title={st.target!.stats.join('\n')} className="pickable" onClick={() => showOnTree(st.target!.id)}><i className="lib-no">{orderNo.get(st.target!.id)}</i><b>{passiveTitle(st.target!)}</b>
                      <span className="faint small"> {st.target!.stats.slice(0, 2).map(modLine).join(' · ')}</span></li>
                  ))}</ol></div>
                <p className="faint small">{t('共 {n} 點天賦（另有 {s} 點小天賦與屬性點）。樹上的數字是建議的點法順序（照練功時走得到的順序排），A1、A2… 是昇華；點清單裡的天賦會在樹上定位。', '{n} passives in all ({s} small and attribute nodes). The numbers on the tree are the order to take them (as you reach them while levelling), A1, A2… the ascendancy; click a passive in the list to find it on the tree.', { n: guide.passiveCount, s: Math.max(0, smallCount) })}</p>
              </>
            )}
            {!!tpl.keystones?.length && !keystones.length && <p className="small"><b>{t('核心天賦：', 'Keystones: ')}</b>{tpl.keystones.map(k => passiveName(k)).join(t('、', ', '))}</p>}
          </section>

          <section className="lib-sec">
            <h4>{t('裝備', 'Gear')}</h4>
            <ul className="lib-gear">
              {res.items.map(it => (
                <li key={it.slot} className="lib-gear-row">
                  <ItemIcon art={itemArt({ base: it.base, title: it.title, rarity: it.rarity })} label={it.name} scale={0.55} className={rarityClass(it.rarity)}
                    hint={<ItemHint name={it.name} rarity={it.rarity} base={it.base} sub={slotLabel(it.slot)} lines={it.mods} />} />
                  <div>
                    <span className="faint small">{slotLabel(it.slot)}</span>
                    <div className={rarityClass(it.rarity)}>{it.title?.startsWith('Composed') ? baseName(it.base) : itemName(it)}</div>
                    {!!it.mods?.length && <div className="faint small lib-mods">{it.mods.slice(0, 6).map(modLine).join(' · ')}{it.mods.length > 6 ? ' …' : ''}</div>}
                  </div>
                </li>
              ))}
            </ul>
            {entry.gearFixes.length > 0 && <p className="faint small">{t('標準裝備另補了 {n} 條（屬性／抗性／精魂／魔力／回復），讓這個配裝能正常運作。', 'The standard gear got {n} extra lines (attributes / resists / spirit / mana / recovery) so the build works.', { n: entry.gearFixes.length })}</p>}
            {!!tpl.uniques?.length && (
              <ul className="small lib-why">{tpl.uniques.map(u => <li key={u.name}><b className="unique">{itemName({ name: u.name, title: u.name, rarity: 'UNIQUE' })}</b>{u.why && <span className="faint"> — {u.why}</span>}</li>)}</ul>
            )}
            {!!res.checks?.length && (<><h4>{t('生存與可玩性', 'Survival and playability')}</h4><SurvivalChecks checks={res.checks} compactView /></>)}
            {!!tpl.sources?.length && <p className="faint small">{t('參考：', 'Based on: ')}{tpl.sources.map(u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } }).filter((x, i, a) => a.indexOf(x) === i).join(t('、', ', '))}</p>}
            {n('Life') > 0 && <p className="faint small">{t('等級 {l}', 'Level {l}', { l: res.info.level })}</p>}
            {others.length > 0 && (
              <>
                <h4>{t('同技能的其他昇華', 'Same skill, other ascendancies')}</h4>
                <ul className="lib-others">
                  <li className="current"><b>{classLabel(tpl.ascendancy || tpl.class)}</b><span>{fmt(entry.scenarios[scenario]?.dps ?? 0)}</span><span className="faint">EHP {fmt(entry.scenarios[scenario]?.ehp ?? 0)}</span><span className="faint small">{t('目前', 'This one')}</span></li>
                  {others.map(o => (
                    <li key={o.id}>
                      <button className="link" onClick={() => onOpen(o)}>{classLabel(o.template.ascendancy || o.template.class)}</button>
                      <span>{fmt(o.scenarios[scenario]?.dps ?? 0)}</span>
                      <span className="faint">EHP {fmt(o.scenarios[scenario]?.ehp ?? 0)}</span>
                      <span className={`lib-kind ${o.kind}`}>{t(...KIND_LABEL[o.kind])}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

/** Capturable pets: which one the build uses, and how the others compare (and where to catch them). */
function PetsSection({ pets }: { pets: NonNullable<LibraryEntryView['pets']> }) {
  const top = Math.max(...pets.options.map(o => o.dps), 1);
  return (
    <section className="lib-sec lib-pets">
      <h4>{pets.kind === 'companion' ? t('要抓的同伴（Tame Beast）', 'Companion to capture (Tame Beast)') : t('要綁定的幽魂（Summon Spectre）', 'Spectre to bind (Summon Spectre)')}</h4>
      <p className="faint small">{pets.kind === 'companion'
        ? t('同伴是用 Tame Beast 打倒稀有野獸抓來的，抓到哪一隻傷害會差很多。下面是 PoB 在這個配裝上試算的前幾名（整個配裝的 DPS），數字用的是第一名。', 'The companion is a rare beast you capture with Tame Beast, and which one changes the damage a lot. These are the best few PoB measured on this build (whole-build DPS); the numbers above use the first.')
        : t('幽魂是用 Summon Spectre 綁定打倒的怪物，綁哪一種傷害會差很多。下面是 PoB 在這個配裝上試算的前幾名（整個配裝的 DPS），數字用的是第一名。', 'The spectre is a monster you bind with Summon Spectre, and which one changes the damage a lot. These are the best few PoB measured on this build (whole-build DPS); the numbers above use the first.')}</p>
      <table className="up-table lib-pet-table">
        <thead><tr><th>{t('寵物', 'Pet')}</th><th className="num">DPS</th><th className="num">{t('精魂', 'Spirit')}</th><th>{t('哪裡抓', 'Where')}</th></tr></thead>
        <tbody>
          {pets.options.map(o => (
            <tr key={o.name} className={o.name === pets.picked ? 'current' : undefined}>
              <td><b>{monsterName(o.name)}</b>{o.name === pets.picked && <span className="faint small"> · {t('這個配裝用的', 'used here')}</span>}</td>
              <td className="num">{fmt(o.dps)}<div className="lib-pet-bar"><span style={{ width: `${Math.max(3, (o.dps / top) * 100)}%` }} /></div></td>
              <td className="num">{Math.round(o.reservation)}</td>
              <td className="small">{o.where.length ? o.where.map(areaName).join(t('、', ', ')) : <span className="faint">{t('PoB 沒有資料', 'not in PoB data')}</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="faint small">{t('只列 PoB 資料裡有出沒地點的怪物（頭目和特殊事件的怪物通常抓不到，不列入）。', 'Only monsters PoB lists a spawn area for (bosses and event monsters usually cannot be caught).')}</p>
    </section>
  );
}
