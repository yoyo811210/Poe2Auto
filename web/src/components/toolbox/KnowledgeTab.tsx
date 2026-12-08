// 知識庫: search across mechanics / gems / uniques / bases / ascendancies, mechanic explainers (PoE1 traps
// vs PoE2 live rules), ascendancy browser with patch diffs, the official ladder meta, spectres and quests.
// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { brain } from '../../api.ts';
import { gemArt, itemArt } from '../../art.ts';
import { t, useLang } from '../../i18n.ts';
import { classLabel, gemName, modLine, passiveName, rangedModLine } from '../../names.ts';
import { GemIcon, ItemIcon } from '../Art.tsx';
import { Portrait } from '../Portrait.tsx';
import type { ToolboxBuild } from './types.ts';
import './knowledge.css';

// ---- result shapes (mirrors of core/src/brain/knowledge; web cannot import core) ----------------

interface KRecord { id: string; kind: string; title: string; zh: string | null; summary: string; category: string | null; metadata: Record<string, unknown> }
interface SearchResult { count: number; results: KRecord[] }
interface Fact {
  slug: string; title: string; category: string | null; poe1_trap: string; poe2_live_rule: string; formula_expr: string | null;
  source_ref: string; patch_verified: string;
  zh: { title: string | null; poe1_trap: string | null; poe2_live_rule: string | null; formula_expr: string | null };
  glossary: Array<{ en: string; zh: string }>;
}
interface Keyword { id: string; term: string; category: string; definition: string; zh: string | null }
interface Mechanic { topic: string; patch: string; facts: Fact[]; keywords: Keyword[]; trap_warnings: string[] }
interface Gem {
  id: string; name: string; zh: string | null; gem_kind: string; spirit_cost: number | null; description: string | null; tags: string[];
  stat_lines: string[]; cast_time: number | null; crit_chance: number | null; cooldown: number | null; mana_cost_l20: number | null;
  spirit_reservation_l20: number | null; recommended_supports: string[]; spirit_energy_rule: string | null; warning: string | null;
}
interface Affix { mod_id: string; affix_side: string; affix_name: string; display_tier: number; required_level: number; stat_text: string }
interface Base {
  name: string; zh: string | null; item_class: string; drop_level: number; max_prefixes: number; max_suffixes: number; implicits: string[];
  properties: Record<string, unknown>; ilvl: number; is_poe1_base_trap: boolean; is_stale_prefix_trap: boolean; warning: string | null;
  suggested_bases: string[]; top_prefixes: Affix[]; top_suffixes: Affix[];
}
interface Unique {
  name: string; zh: string | null; base_type: string; base_type_zh: string | null; item_class: string | null; implicits: string[];
  explicits: string[]; req_level: number | null; is_live_poe2: boolean;
}
interface ChoiceOption { node_id: number; name: string; zh: string | null; stats: string[]; granted_skills: string[] }
interface Notable {
  node_id: number; name: string; zh: string | null; stats: string[]; granted_skills: string[]; is_multiple_choice: boolean;
  choice_options: ChoiceOption[]; prereq_notables: string[]; min_points: number | null;
}
interface GrantedSkill { name: string; skill_id: string; description: string; cooldown: number | null; constant_stats: string[] }
interface PatchDiff {
  prev_tree: string; is_new_in_patch: boolean; added_notables: string[]; removed_notables: string[];
  modified_notables: Array<{ name: string; prev_stats: string[]; curr_stats: string[] }>; unchanged_count: number;
}
interface AscSummary { name: string; zh: string | null; class_name: string; replaced_by_ascendancy: string | null; replaces_ascendancy: string | null; notable_count: number; archetype_summary: string }
interface AscDetail extends AscSummary {
  base_str: number; base_dex: number; base_int: number; meta_archetypes: string[]; notables: Notable[];
  granted_skill_details: GrantedSkill[]; patch_diff: PatchDiff | null;
}
interface AscInspection { matched_kind: 'ascendancy' | 'class'; class_name: string; primary: AscDetail | null; ascendancies: AscDetail[] }
interface ClassSummary { name: string; zh: string | null; ascendancies: AscSummary[] }
interface AscList { classes: ClassSummary[] }
type Tier = 'S' | 'A' | 'B' | 'C';
interface AscShare { ascendancy_name: string; zh: string | null; class_name: string; share_pct: number; character_count: number }
interface TierEntry {
  rank: number; ascendancy_name: string; zh: string | null; class_name: string; tier: Tier; composite_score: number;
  sc_share_pct: number; hc_share_pct: number; ssf_share_pct: number; bossing_tier: Tier; mapping_tier: Tier; hc_viability_tier: Tier;
}
interface LadderSnap { league_name: string; total_characters: number; sampled_characters: number; ascendancy_shares: AscShare[]; unlisted_share_pct: number }
interface Ladder { league: string; top_n: number; primary_mode: LadderSnap; ascendancy_rankings: TierEntry[]; source_notes: string[] }

// ---- helpers -------------------------------------------------------------------------------------

function useBrain<T>(fn: string, args: Record<string, unknown>, deps: unknown[], enabled = true) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    setData(undefined);
    setError(undefined);
    if (!enabled) { setLoading(false); return; }
    let cancelled = false;
    setLoading(true);
    brain<T>(fn, args)
      .then(d => { if (!cancelled) setData(d); })
      .catch(e => { if (!cancelled) setError((e as Error).message); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, enabled]);
  return { data, error, loading };
}

function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => { const id = setTimeout(() => setV(value), ms); return () => clearTimeout(id); }, [value, ms]);
  return v;
}

const KIND: Record<string, [string, string]> = {
  mechanic_fact: ['機制', 'Mechanic'], keyword: ['關鍵字', 'Keyword'], gem: ['寶石', 'Gem'], unique: ['傳奇', 'Unique'],
  base_item: ['基底', 'Base'], ascendancy: ['昇華', 'Ascendancy'], class: ['職業', 'Class'], augment: ['符文', 'Augment'],
  crafting_lever: ['做裝手段', 'Crafting'], mod_tier: ['詞綴', 'Affix'], runeforge_recipe: ['符文鍛造', 'Runeforge'],
  spectre: ['幽魂', 'Spectre'], quest_reward: ['任務獎勵', 'Quest reward'], passive: ['天賦', 'Passive'],
};
const kindLabel = (k: string) => (KIND[k] ? t(...KIND[k]) : k);

const CATEGORIES: Array<[string, string, string]> = [
  ['', '全部類別', 'All categories'], ['mechanic', '機制', 'Mechanics'], ['keyword', '關鍵字', 'Keywords'], ['gem', '寶石', 'Gems'],
  ['unique', '傳奇', 'Uniques'], ['base', '基底', 'Bases'], ['augment', '符文／靈魂核心', 'Runes / soul cores'],
  ['crafting_lever', '做裝手段', 'Crafting'], ['runeforge', '符文鍛造', 'Runeforge'], ['ascendancy', '昇華', 'Ascendancies'], ['class', '職業', 'Classes'],
];

/** zh title first, English small underneath (only in Chinese mode and when different). */
function Title({ zh, en, extra }: { zh?: string | null; en: string; extra?: ReactNode }) {
  const main = t(zh || en, en);
  return (
    <div className="kb-title">
      <b>{main}</b>
      {main !== en && <span className="faint small">{en}</span>}
      {extra}
    </div>
  );
}

const Status = ({ loading, error }: { loading?: boolean; error?: string }) => (
  <>
    {error && <div className="error">{error}</div>}
    {loading && <p className="muted small">{t('查詢中…', 'Looking up…')}</p>}
  </>
);

const Lines = ({ lines, ranged }: { lines: string[]; ranged?: boolean }) => (
  lines.length ? <ul className="kb-lines">{lines.map((l, i) => <li key={i}>{ranged ? rangedModLine(l) : modLine(l)}</li>)}</ul> : null
);

const verLabel = (v: string) => v.replace(/_/g, '.');
const pct = (v: number) => `${v >= 10 ? v.toFixed(0) : v.toFixed(1)}%`;

// ---- page ----------------------------------------------------------------------------------------

type Sub = 'search' | 'mech' | 'asc' | 'ladder' | 'other';
const SUBS: Array<[Sub, string, string]> = [
  ['search', '搜尋', 'Search'], ['mech', '機制解說', 'Mechanics'], ['asc', '昇華', 'Ascendancies'], ['ladder', '天梯', 'Ladder'], ['other', '其他', 'Other'],
];

export function KnowledgeTab(_props: { build?: ToolboxBuild }) {
  useLang();
  const [sub, setSub] = useState<Sub>('search');
  return (
    <div className="kb">
      <div className="tb-subtabs">
        {SUBS.map(([id, zh, en]) => <button key={id} className={sub === id ? 'active' : ''} onClick={() => setSub(id)}>{t(zh, en)}</button>)}
      </div>
      <div hidden={sub !== 'search'}><SearchPane /></div>
      <div hidden={sub !== 'mech'}><MechanicsPane /></div>
      <div hidden={sub !== 'asc'}><AscendancyPane /></div>
      <div hidden={sub !== 'ladder'}><LadderPane /></div>
      <div hidden={sub !== 'other'}><OtherPane /></div>
    </div>
  );
}

// ---- 搜尋 ----------------------------------------------------------------------------------------

const OPENABLE = new Set(['gem', 'unique', 'base_item', 'ascendancy', 'class', 'mechanic_fact']);

function SearchPane() {
  const [query, setQuery] = useState('');
  const [cat, setCat] = useState('');
  const [open, setOpen] = useState<KRecord>();
  const q = useDebounced(query.trim());
  const res = useBrain<SearchResult>('kb.search', { query: q, category: cat || undefined, limit: 30 }, [q, cat], q.length > 0);

  return (
    <>
      <div className="tb-row kb-searchbar">
        <input className="tb-input kb-grow" autoFocus value={query} onChange={e => setQuery(e.target.value)}
          placeholder={t('輸入中文或英文，例如：能量護盾、電球、獵首、Titan', 'Chinese or English, e.g. energy shield, Spark, Headhunter, Titan')} />
        <select className="tb-input" value={cat} onChange={e => setCat(e.target.value)}>
          {CATEGORIES.map(([v, zh, en]) => <option key={v} value={v}>{t(zh, en)}</option>)}
        </select>
      </div>
      <div className={`kb-split ${open ? 'has-detail' : ''}`}>
        <div>
          <Status loading={res.loading} error={res.error} />
          {!q && <p className="tb-empty">{t('輸入關鍵字開始搜尋；可以點開寶石、傳奇、基底、昇華與機制看詳細資料。', 'Type to search; gems, uniques, bases, ascendancies and mechanics open a detail view.')}</p>}
          {res.data && !res.data.results.length && <p className="tb-empty">{t('找不到符合的結果。', 'No matches.')}</p>}
          {res.data?.results.map(r => {
            const openable = OPENABLE.has(r.kind);
            const active = open?.kind === r.kind && open.id === r.id;
            return (
              <div key={`${r.kind}:${r.id}`} className={`tb-card kb-result ${openable ? 'openable' : ''} ${active ? 'active' : ''}`}
                onClick={openable ? () => setOpen(r) : undefined} role={openable ? 'button' : undefined}>
                <Title zh={r.zh} en={r.title} extra={<span className={`tb-pill ${openable ? 'gold' : ''}`}>{kindLabel(r.kind)}</span>} />
                <p className="kb-summary">{r.summary}</p>
              </div>
            );
          })}
        </div>
        {open && (
          <div className="kb-detail-col">
            <div className="tb-card kb-detail">
              <button className="icon kb-close" onClick={() => setOpen(undefined)} aria-label={t('關閉', 'Close')}>✕</button>
              <RecordDetail rec={open} />
            </div>
          </div>
        )}
      </div>
    </>
  );
}

function RecordDetail({ rec }: { rec: KRecord }) {
  switch (rec.kind) {
    case 'gem': return <GemDetail name={rec.title} />;
    case 'unique': return <UniqueDetail name={rec.title} />;
    case 'base_item': return <BaseDetail name={rec.title} />;
    case 'ascendancy': case 'class': return <AscLookup name={rec.title} />;
    case 'mechanic_fact': return <FactLookup slug={rec.id} />;
    default: return null;
  }
}

function GemDetail({ name }: { name: string }) {
  const { data: g, error, loading } = useBrain<Gem>('kb.gem', { name }, [name]);
  if (!g) return <Status loading={loading} error={error} />;
  const nums: Array<[string, string]> = [];
  if (g.spirit_cost) nums.push([t('精魂', 'Spirit'), String(g.spirit_cost)]);
  if (g.spirit_reservation_l20) nums.push([t('精魂保留（20 級）', 'Spirit reserved (L20)'), String(g.spirit_reservation_l20)]);
  if (g.mana_cost_l20) nums.push([t('魔力消耗（20 級）', 'Mana cost (L20)'), String(g.mana_cost_l20)]);
  if (g.cast_time) nums.push([t('施放時間', 'Cast time'), `${g.cast_time}s`]);
  if (g.crit_chance) nums.push([t('暴擊率', 'Crit chance'), `${g.crit_chance}%`]);
  if (g.cooldown) nums.push([t('冷卻', 'Cooldown'), `${g.cooldown}s`]);
  return (
    <>
      <div className="kb-head">
        <GemIcon src={gemArt(g.id)} name={g.name} size={44} />
        <Title zh={g.zh} en={g.name} extra={<span className="tb-pill gold">{g.gem_kind}</span>} />
      </div>
      {g.warning && <div className="kb-box trap">{g.warning}</div>}
      {g.tags.length > 0 && <div className="kb-chips">{g.tags.map(x => <span key={x} className="tb-pill">{x}</span>)}</div>}
      {nums.length > 0 && <dl className="kb-dl">{nums.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
      {g.description && <p className="kb-summary">{g.description}</p>}
      <Lines lines={g.stat_lines} />
      {g.spirit_energy_rule && <p className="faint small">{g.spirit_energy_rule}</p>}
      {g.recommended_supports.length > 0 && (
        <>
          <h5>{t('推薦輔助', 'Recommended supports')}</h5>
          <div className="kb-chips">{g.recommended_supports.map(s => <span key={s} className="tb-pill good">{gemName(s)}</span>)}</div>
        </>
      )}
    </>
  );
}

function UniqueDetail({ name }: { name: string }) {
  const { data: u, error, loading } = useBrain<Unique>('kb.unique', { name }, [name]);
  if (!u) return <Status loading={loading} error={error} />;
  return (
    <>
      <div className="kb-head">
        <ItemIcon art={itemArt({ title: u.name, base: u.base_type })} label={u.name} scale={0.8} />
        <div>
          <Title zh={u.zh} en={u.name} />
          <span className="muted small">{t(u.base_type_zh || u.base_type, u.base_type)}{u.req_level ? ` · ${t('需求等級', 'Req. level')} ${u.req_level}` : ''}</span>
          {!u.is_live_poe2 && <span className="tb-pill bad">{t('目前版本無法取得', 'Not obtainable in the live patch')}</span>}
        </div>
      </div>
      <div className="kb-mods">
        <Lines lines={u.implicits} ranged />
        {u.implicits.length > 0 && u.explicits.length > 0 && <hr />}
        <Lines lines={u.explicits} ranged />
      </div>
    </>
  );
}

function BaseDetail({ name }: { name: string }) {
  const { data: b, error, loading } = useBrain<Base>('kb.base', { name }, [name]);
  if (!b) return <Status loading={loading} error={error} />;
  const props = Object.entries(b.properties).filter(([, v]) => typeof v === 'number' || typeof v === 'string');
  return (
    <>
      <div className="kb-head">
        <ItemIcon art={itemArt({ base: b.name })} label={b.name} scale={0.8} />
        <div>
          <Title zh={b.zh} en={b.name} />
          <span className="muted small">{b.item_class} · {t('掉落等級', 'Drop level')} {b.drop_level} · {t('前綴', 'Prefixes')} {b.max_prefixes} / {t('後綴', 'Suffixes')} {b.max_suffixes}</span>
        </div>
      </div>
      {b.warning && <div className="kb-box trap">{b.warning}</div>}
      {props.length > 0 && <dl className="kb-dl">{props.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{String(v)}</dd></div>)}</dl>}
      <Lines lines={b.implicits} />
      {b.suggested_bases.length > 0 && <p className="small">{t('建議基底：', 'Suggested bases: ')}{b.suggested_bases.join(t('、', ', '))}</p>}
      <AffixList title={t(`前綴（物品等級 ${b.ilvl}）`, `Prefixes (ilvl ${b.ilvl})`)} list={b.top_prefixes} />
      <AffixList title={t(`後綴（物品等級 ${b.ilvl}）`, `Suffixes (ilvl ${b.ilvl})`)} list={b.top_suffixes} />
    </>
  );
}

const AffixList = ({ title, list }: { title: string; list: Affix[] }) => (list.length ? (
  <>
    <h5>{title}</h5>
    <ul className="kb-affixes">
      {list.map(a => (
        <li key={a.mod_id}><span className="tb-pill">T{a.display_tier}</span> {modLine(a.stat_text)} <span className="faint small">{a.affix_name} · {t('{n} 級', 'Lv {n}', { n: a.required_level })}</span></li>
      ))}
    </ul>
  </>
) : null);

function FactLookup({ slug }: { slug: string }) {
  const { data, error, loading } = useBrain<Mechanic>('kb.mechanic', { topic: slug, limit: 3 }, [slug]);
  if (!data) return <Status loading={loading} error={error} />;
  const f = data.facts.find(x => x.slug === slug) ?? data.facts[0];
  return f ? <FactView fact={f} /> : <p className="tb-empty">{t('找不到這條機制。', 'Mechanic not found.')}</p>;
}

function AscLookup({ name }: { name: string }) {
  const { data, error, loading } = useBrain<AscInspection>('kb.ascendancy', { name }, [name]);
  if (!data) return <Status loading={loading} error={error} />;
  if (data.primary) return <AscView a={data.primary} />;
  return (
    <>
      <Title zh={classLabel(data.class_name)} en={data.class_name} />
      {data.ascendancies.map(a => <div key={a.name} className="kb-asc-mini"><Portrait ascendancy={a.name} size={30} /><Title zh={a.zh} en={a.name} /><p className="small">{a.archetype_summary}</p></div>)}
    </>
  );
}

// ---- 機制解說 --------------------------------------------------------------------------------------

const TOPICS: Array<[string, string]> = [
  ['能量護盾', 'Energy Shield'], ['暴擊', 'Critical'], ['格擋', 'Block'], ['閃避', 'Evasion'], ['護甲', 'Armour'],
  ['異常狀態', 'Ailments'], ['精魂', 'Spirit'], ['抗性', 'Resistances'], ['召喚物', 'Minions'], ['穿透', 'Penetration'],
];

function MechanicsPane() {
  const [topic, setTopic] = useState('');
  const q = useDebounced(topic.trim());
  const mech = useBrain<Mechanic>('kb.mechanic', { topic: q, limit: 6 }, [q], q.length > 0);
  const kws = useBrain<Keyword[]>('kb.keywords', { term: q, limit: 10 }, [q], q.length > 0);
  const keywords = [...(mech.data?.keywords ?? []), ...(kws.data ?? [])].filter((k, i, all) => all.findIndex(x => x.id === k.id) === i);

  return (
    <>
      <div className="tb-row">
        <input className="tb-input kb-grow" value={topic} onChange={e => setTopic(e.target.value)} placeholder={t('機制主題，例如：能量護盾、流血、冰緩', 'Topic, e.g. energy shield, bleeding, chill')} />
      </div>
      <div className="kb-chips kb-topics">
        {TOPICS.map(([zh, en]) => <button key={en} className={`tb-pill ${topic === t(zh, en) ? 'gold' : ''}`} onClick={() => setTopic(t(zh, en))}>{t(zh, en)}</button>)}
      </div>
      <Status loading={mech.loading} error={mech.error} />
      {!q && <p className="tb-empty">{t('選一個主題，看 PoE2 現行規則與常見的 PoE1 誤解。', 'Pick a topic to see the live PoE2 rule and the common PoE1 misconception.')}</p>}
      {mech.data && !mech.data.facts.length && !keywords.length && <p className="tb-empty">{t('沒有找到相關機制。', 'No mechanics found.')}</p>}
      {mech.data?.facts.map(f => <div key={f.slug} className="tb-card"><FactView fact={f} /></div>)}
      {keywords.length > 0 && (
        <div className="tb-card">
          <h4>{t('遊戲關鍵字', 'Game keywords')}</h4>
          <dl className="kb-keywords">
            {keywords.map(k => (
              <div key={k.id}>
                <dt><Title zh={k.zh} en={k.term} extra={<span className="tb-pill">{k.category}</span>} /></dt>
                <dd>{k.definition}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </>
  );
}

function FactView({ fact: f }: { fact: Fact }) {
  const formula = f.zh.formula_expr ?? f.formula_expr;
  return (
    <div className="kb-fact">
      <Title zh={f.zh.title} en={f.title} extra={f.category ? <span className="tb-pill">{f.category}</span> : undefined} />
      <div className="kb-box trap"><span className="kb-box-label">{t('PoE1 陷阱', 'PoE1 trap')}</span>{t(f.zh.poe1_trap ?? f.poe1_trap, f.poe1_trap)}</div>
      <div className="kb-box live"><span className="kb-box-label">{t('PoE2 現行規則', 'PoE2 live rule')}</span>{t(f.zh.poe2_live_rule ?? f.poe2_live_rule, f.poe2_live_rule)}</div>
      {formula && <pre className="kb-formula">{formula}</pre>}
      {f.glossary.length > 0 && (
        <div className="kb-chips">{f.glossary.map(g => <span key={g.en} className="tb-pill kb-gloss">{g.en} → <b>{g.zh}</b></span>)}</div>
      )}
      <p className="faint small kb-source">{f.source_ref} · {t('驗證版本', 'Verified')} {f.patch_verified}</p>
    </div>
  );
}

// ---- 昇華 ----------------------------------------------------------------------------------------

function AscendancyPane() {
  const list = useBrain<AscList>('kb.ascendancy', {}, []);
  const versions = useBrain<string[]>('kb.treeVersions', {}, []);
  const [sel, setSel] = useState<string>();
  const [diff, setDiff] = useState('');
  const older = (versions.data ?? []).slice(0, -1).reverse();
  const detail = useBrain<AscInspection>('kb.ascendancy', { name: sel, diffFrom: diff || undefined }, [sel, diff], !!sel);

  return (
    <>
      <Status loading={list.loading} error={list.error} />
      <div className="kb-classes">
        {list.data?.classes.map(c => (
          <div key={c.name} className="kb-class">
            <div className="kb-class-head"><Portrait cls={c.name} size={26} /><b>{t(c.zh || c.name, c.name)}</b></div>
            <div className="kb-asc-list">
              {c.ascendancies.map(a => (
                <button key={a.name} className={`kb-asc-btn ${sel === a.name ? 'active' : ''}`} onClick={() => setSel(a.name)}
                  title={a.replaced_by_ascendancy ? t(`已由 ${a.replaced_by_ascendancy} 取代`, `Replaced by ${a.replaced_by_ascendancy}`) : a.archetype_summary}>
                  <Portrait ascendancy={a.name} size={40} />
                  <span>{t(a.zh || a.name, a.name)}</span>
                  {a.replaced_by_ascendancy && <span className="faint small">{t('舊版', 'Legacy')}</span>}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
      {sel && (
        <div className="tb-card kb-asc-detail">
          <div className="tb-row kb-diff-row">
            <label className="small muted">{t('與舊版比較', 'Compare with older tree')}</label>
            <select className="tb-input" value={diff} onChange={e => setDiff(e.target.value)}>
              <option value="">{t('不比較', 'No comparison')}</option>
              {older.map(v => <option key={v} value={v}>{verLabel(v)}</option>)}
            </select>
          </div>
          <Status loading={detail.loading} error={detail.error} />
          {detail.data?.primary && <AscView a={detail.data.primary} />}
        </div>
      )}
      {!sel && list.data && <p className="tb-empty">{t('點一個昇華查看天賦、選項與賦予技能。', 'Pick an ascendancy to see its notables, choices and granted skills.')}</p>}
    </>
  );
}

function AscView({ a }: { a: AscDetail }) {
  return (
    <div className="kb-asc">
      <div className="kb-head">
        <Portrait ascendancy={a.name} size={64} />
        <div>
          <Title zh={a.zh} en={a.name} extra={<span className="tb-pill">{classLabel(a.class_name)}</span>} />
          <span className="faint small">{t('力量', 'Str')} {a.base_str} · {t('敏捷', 'Dex')} {a.base_dex} · {t('智慧', 'Int')} {a.base_int}</span>
          {a.replaced_by_ascendancy && <span className="tb-pill bad">{t(`已由 ${a.replaced_by_ascendancy} 取代`, `Replaced by ${a.replaced_by_ascendancy}`)}</span>}
        </div>
      </div>
      {a.archetype_summary && <p className="kb-summary">{a.archetype_summary}</p>}
      {a.meta_archetypes.length > 0 && <div className="kb-chips">{a.meta_archetypes.map(m => <span key={m} className="tb-pill gold">{m}</span>)}</div>}
      {a.patch_diff && <DiffView d={a.patch_diff} />}
      <h5>{t('天賦', 'Notables')}</h5>
      <div className="tb-grid">
        {a.notables.map(n => (
          <div key={n.node_id} className="kb-notable">
            <Title zh={n.zh || passiveName(n.name, n.node_id)} en={n.name} extra={n.min_points ? <span className="tb-pill">{t(`${n.min_points} 點`, `${n.min_points} pts`)}</span> : undefined} />
            <Lines lines={n.stats} />
            {n.choice_options.length > 0 && (
              <div className="kb-choices">
                <span className="faint small">{t('擇一：', 'Choose one:')}</span>
                {n.choice_options.map(o => (
                  <div key={o.node_id} className="kb-choice"><b>{t(o.zh || o.name, o.name)}</b><Lines lines={o.stats} /></div>
                ))}
              </div>
            )}
            {n.prereq_notables.length > 0 && <p className="faint small">{t('前置：', 'Requires: ')}{n.prereq_notables.map(p => passiveName(p)).join(t('、', ', '))}</p>}
          </div>
        ))}
      </div>
      {a.granted_skill_details.length > 0 && (
        <>
          <h5>{t('賦予技能', 'Granted skills')}</h5>
          {a.granted_skill_details.map(s => (
            <div key={s.skill_id} className="kb-notable">
              <Title zh={gemName(s.name)} en={s.name} extra={s.cooldown ? <span className="tb-pill">{t('冷卻', 'Cooldown')} {s.cooldown}s</span> : undefined} />
              {s.description && <p className="kb-summary">{s.description}</p>}
              <Lines lines={s.constant_stats} />
            </div>
          ))}
        </>
      )}
    </div>
  );
}

function DiffView({ d }: { d: PatchDiff }) {
  const none = !d.added_notables.length && !d.removed_notables.length && !d.modified_notables.length;
  return (
    <div className="kb-diff">
      <h5>{t(`與 ${verLabel(d.prev_tree)} 比較`, `Compared with ${verLabel(d.prev_tree)}`)}</h5>
      {d.is_new_in_patch && <p className="small"><span className="tb-pill good">{t('本版本新增的昇華', 'New this patch')}</span></p>}
      {none && !d.is_new_in_patch && <p className="faint small">{t('天賦沒有變動。', 'No notable changes.')}</p>}
      {d.added_notables.map(n => <div key={n} className="kb-diff-line add">＋ {passiveName(n)}</div>)}
      {d.removed_notables.map(n => <div key={n} className="kb-diff-line del">－ {passiveName(n)}</div>)}
      {d.modified_notables.map(m => (
        <div key={m.name} className="kb-diff-mod">
          <b>{passiveName(m.name)}</b>
          {m.prev_stats.filter(s => !m.curr_stats.includes(s)).map(s => <div key={`p${s}`} className="kb-diff-line del">－ {modLine(s)}</div>)}
          {m.curr_stats.filter(s => !m.prev_stats.includes(s)).map(s => <div key={`c${s}`} className="kb-diff-line add">＋ {modLine(s)}</div>)}
        </div>
      ))}
      {!none && <p className="faint small">{t(`另有 ${d.unchanged_count} 個天賦未變動。`, `${d.unchanged_count} notables unchanged.`)}</p>}
    </div>
  );
}

// ---- 天梯 ----------------------------------------------------------------------------------------

const TIER_CLASS: Record<Tier, string> = { S: 'gold', A: 'good', B: '', C: 'bad' };

function LadderPane() {
  const [data, setData] = useState<Ladder>();
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(false);
  const load = (forceRefresh: boolean) => {
    setLoading(true);
    setError(undefined);
    brain<Ladder>('kb.ladder', { forceRefresh })
      .then(setData)
      .catch(e => setError((e as Error).message))
      .finally(() => setLoading(false));
  };
  const snap = data?.primary_mode;
  const maxShare = Math.max(1, ...(snap?.ascendancy_shares.map(s => s.share_pct) ?? []));
  const tiers = (['S', 'A', 'B', 'C'] as Tier[]).map(tier => [tier, data?.ascendancy_rankings.filter(r => r.tier === tier) ?? []] as const);

  return (
    <>
      <div className="tb-row">
        <button className="primary" disabled={loading} onClick={() => load(!!data)}>
          {loading ? t('讀取中…', 'Loading…') : data ? t('重新讀取', 'Reload') : t('讀取官方天梯', 'Load the official ladder')}
        </button>
        <span className="faint small">{t('會連線到 GGG 的公開天梯（pathofexile.com）抓取前段角色資料；只在你按下按鈕時連線。', "Fetches the public GGG ladder (pathofexile.com); only connects when you press the button.")}</span>
      </div>
      {error && <div className="error">{error}</div>}
      {snap && (
        <div className="kb-ladder">
          <div className="tb-card">
            <h4>{t('昇華佔比', 'Ascendancy share')}</h4>
            <p className="faint small">{snap.league_name} · {t(`取樣前 ${snap.sampled_characters} 名（共 ${snap.total_characters}）`, `Top ${snap.sampled_characters} of ${snap.total_characters}`)}</p>
            <div className="kb-bars">
              {snap.ascendancy_shares.map(s => (
                <div key={s.ascendancy_name} className="kb-bar-row">
                  <Portrait ascendancy={s.ascendancy_name} cls={s.class_name} size={24} />
                  <span className="kb-bar-name">{t(s.zh || s.ascendancy_name, s.ascendancy_name)}</span>
                  <span className="kb-bar"><span style={{ width: `${(s.share_pct / maxShare) * 100}%` }} /></span>
                  <span className="kb-bar-val">{pct(s.share_pct)} <span className="faint">({s.character_count})</span></span>
                </div>
              ))}
            </div>
          </div>
          <div className="tb-card">
            <h4>{t('昇華強度排名', 'Ascendancy tiers')}</h4>
            {tiers.filter(([, list]) => list.length).map(([tier, list]) => (
              <div key={tier} className="kb-tier">
                <span className={`kb-tier-badge tier-${tier}`}>{tier}</span>
                <div className="kb-tier-list">
                  {list.map(r => (
                    <div key={r.ascendancy_name} className="kb-tier-item" title={t(`綜合分數 ${r.composite_score.toFixed(1)}`, `Composite ${r.composite_score.toFixed(1)}`)}>
                      <Portrait ascendancy={r.ascendancy_name} cls={r.class_name} size={36} />
                      <div>
                        <b>{t(r.zh || r.ascendancy_name, r.ascendancy_name)}</b>
                        <div className="kb-tier-sub">
                          <span className={`tb-pill ${TIER_CLASS[r.bossing_tier]}`}>{t('打王', 'Boss')} {r.bossing_tier}</span>
                          <span className={`tb-pill ${TIER_CLASS[r.mapping_tier]}`}>{t('刷圖', 'Map')} {r.mapping_tier}</span>
                          <span className={`tb-pill ${TIER_CLASS[r.hc_viability_tier]}`}>{t('專家', 'HC')} {r.hc_viability_tier}</span>
                        </div>
                        <span className="faint small">SC {pct(r.sc_share_pct)} · HC {pct(r.hc_share_pct)} · SSF {pct(r.ssf_share_pct)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
          {data.source_notes.length > 0 && <ul className="faint small kb-notes">{data.source_notes.map((n, i) => <li key={i}>{n}</li>)}</ul>}
        </div>
      )}
    </>
  );
}

// ---- 其他 ----------------------------------------------------------------------------------------

const REWARD_KIND: Record<string, [string, string]> = {
  permanent_stat: ['永久屬性', 'Permanent stat'], skill_points: ['天賦點', 'Skill points'], choice: ['擇一獎勵', 'Choice'],
};

function OtherPane() {
  const [query, setQuery] = useState('');
  const q = useDebounced(query.trim());
  const spectres = useBrain<KRecord[]>('kb.spectres', { query: q, limit: 20 }, [q], q.length > 0);
  const [act, setAct] = useState(1);
  const quests = useBrain<KRecord[]>('kb.quests', { act: act || undefined }, [act]);

  return (
    <div className="kb-other">
      <div className="tb-card">
        <h4>{t('幽魂／夥伴', 'Spectres / companions')}</h4>
        <div className="tb-row"><input className="tb-input kb-grow" value={query} onChange={e => setQuery(e.target.value)} placeholder={t('怪物名稱（中文或英文）', 'Monster name (Chinese or English)')} /></div>
        <Status loading={spectres.loading} error={spectres.error} />
        {spectres.data && !spectres.data.length && <p className="tb-empty">{t('找不到符合的怪物。', 'No matching monsters.')}</p>}
        <ul className="kb-list">
          {spectres.data?.map(s => {
            const m = s.metadata as { spectre_spirit?: number; companion_spirit_pct?: number; spawn_locations?: string[] };
            return (
              <li key={s.id}>
                <Title zh={s.zh} en={s.title} extra={s.category ? <span className="tb-pill">{s.category}</span> : undefined} />
                <span className="small">{t('幽魂精魂', 'Spectre spirit')} {m.spectre_spirit ?? '—'} · {t('夥伴', 'Companion')} {m.companion_spirit_pct ?? '—'}%</span>
                {m.spawn_locations?.length ? <span className="faint small"> · {m.spawn_locations.slice(0, 4).join(t('、', ', '))}</span> : null}
              </li>
            );
          })}
        </ul>
      </div>
      <div className="tb-card">
        <h4>{t('任務獎勵', 'Quest rewards')}</h4>
        <div className="tb-row">
          <select className="tb-input" value={act} onChange={e => setAct(Number(e.target.value))}>
            <option value={0}>{t('全部章節', 'All acts')}</option>
            {[1, 2, 3, 4, 5, 6].map(n => <option key={n} value={n}>{t(`第 ${n} 章`, `Act ${n}`)}</option>)}
          </select>
        </div>
        <Status loading={quests.loading} error={quests.error} />
        <ul className="kb-list">
          {quests.data?.map(r => {
            const m = r.metadata as { act?: number; area?: string; area_level?: number; source?: string; reward_kind?: string; options?: string[] };
            const kind = m.reward_kind && REWARD_KIND[m.reward_kind];
            const reward = r.summary.replace(/^[^:]*:\s*/, '');
            return (
              <li key={r.id}>
                <div className="kb-title">
                  <b>{t(`第 ${m.act} 章`, `Act ${m.act}`)}・{m.area}</b>
                  <span className="faint small">{m.source} · {t('{n} 級', 'Lv {n}', { n: m.area_level })}</span>
                  {kind && <span className={`tb-pill ${m.reward_kind === 'choice' ? 'gold' : 'good'}`}>{t(...kind)}</span>}
                </div>
                {m.options?.length
                  ? <ul className="kb-lines">{m.options.map(o => <li key={o}>{o.split('; ').map(modLine).join('；')}</li>)}</ul>
                  : <span className="small">{reward.split('; ').map(modLine).join('；')}</span>}
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
