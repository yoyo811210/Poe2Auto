// 正則・碑牌・聖物: waystone safety / juicing stash regexes, Precursor Tablet planning & inspection,
// and Sekhema Relic altar packing. All the work happens in the main process (rx.* brain calls).
// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { brain } from '../../api.ts';
import { itemArt } from '../../art.ts';
import { getLang, t, useLang } from '../../i18n.ts';
import { ItemIcon } from '../Art.tsx';
import type { Bilingual, ToolboxBuild } from './types.ts';
import './regex.css';

// ---------- Shapes returned by the rx.* calls (minimal local copies of core/src/brain/regex) ----------

interface CompiledRegex {
  purpose: string;
  regex: string;
  charLength: number;
  maxChars: number;
  withinClientLimit: boolean;
  tokens: string[];
  matchedTargetCount: number;
  totalTargets: number;
  falseNegatives: number;
  falsePositives: number;
  usageNote: Bilingual;
}
type Severity = 'brick' | 'dangerous' | 'annoying';
interface Hazard { hazardId: string; label: Bilingual; severity: Severity; reason: Bilingual; regexToken: string | null }
interface ReviveRule { modCount: number; revivesAvailable: number; rarityHint: Bilingual; warning: Bilingual | null }
interface WaystoneCheck {
  waystoneName: string; waystoneTier: number | null; modCount: number; revivesAvailable: number;
  waystoneDropChancePct: number | null; isBrick: boolean; brickModsHit: Bilingual[]; dangerousModsHit: Bilingual[];
  matchesBrickRegex: boolean; matchesJuicingRegex: boolean; reviveWarning: Bilingual | null;
}
interface WaystonePlan {
  detectedArchetypes: string[];
  hazards: Hazard[];
  brickRegex: CompiledRegex; safeRunnableRegex: CompiledRegex; juicingRegex: CompiledRegex; tabletRegex: CompiledRegex;
  vendorRegex: CompiledRegex | null; relicRegex: CompiledRegex | null; customStashRegex: CompiledRegex | null;
  reviveSchedule: ReviveRule[];
  atlasWarnings: Bilingual[];
  itemCheck: WaystoneCheck | null;
}
interface Presets { tablet: string[]; relic: string[]; vendor: string[]; labels: Record<string, Bilingual> }

interface TabletMod { modId: string; affixSide: 'prefix' | 'suffix'; affixName: string; statText: string; weight: number; rollProbabilityPct: number; valueTags: string[] }
interface MatchedTabletMod { rawText: string; matched: boolean; affixSide: 'prefix' | 'suffix' | null; affixName: string | null; canonicalStatText: string | null; rollProbabilityPct: number | null; rollQualityPct: number | null; valueTags: string[] }
type TabletVerdict = 'keep' | 'sell_high_value' | 'reroll';
interface TabletEval {
  itemName: string; resolvedBase: string; rarity: string; itemLevel: number | null; corrupted: boolean; canModify: boolean; usesRemaining: number | null;
  prefixCount: number; suffixCount: number; maxPrefixesForRarity: number; maxSuffixesForRarity: number; openPrefixSlots: number; openSuffixSlots: number;
  matchedMods: MatchedTabletMod[]; unmatchedExplicitLines: string[]; score: number; verdict: TabletVerdict; verdictReasons: Bilingual[]; actionHints: Bilingual[];
}
interface TabletInspect {
  tabletBase: string; zhName: string | null; maxPrefixes: number; maxSuffixes: number; implicitEffect: string; defaultUses: number;
  prefixes: TabletMod[]; suffixes: TabletMod[]; itemEvaluation: TabletEval | null; mapDeviceNotes: Bilingual[];
}
interface TabletSlot {
  slot: number; tabletBase: string; zhName: string | null; role: Bilingual; targetRarity: string;
  targetPrefixes: TabletMod[]; targetSuffixes: TabletMod[];
  anyTargetPrefixProbabilityPct: number; anyTargetSuffixProbabilityPct: number; combined1p1sProbabilityPct: number;
  expectedRolls1p1s: number | null; combined2p2sAtLeastOneEachPct: number; slotRegex: CompiledRegex;
}
interface TabletPlan {
  goal: string; budget: string; effectiveSlots: number; atlasMaster: string; atlasMasterNodes: Bilingual[];
  slots: TabletSlot[]; stashRegex: CompiledRegex; mapDeviceNotes: Bilingual[]; atlasSynergyNotes: Bilingual[]; warnings: Bilingual[];
}
interface TabletRegexReport {
  tablets: string[]; preset: string | null; wantRegex: CompiledRegex; avoidRegex: CompiledRegex | null; combinedRegex: string | null;
  charLength: number; withinClientLimit: boolean; matchedWantMods: TabletMod[]; matchedAvoidMods: TabletMod[]; unmatchedQueries: string[];
}

type RelicStatKey = 'maxHonourResBonus' | 'maxHonourPct' | 'merchantChoices' | 'merchantReducedPricesPct' | 'movementSpeedPct' | 'relicQuantityPct'
  | 'bossDamagePct' | 'monsterDamagePct' | 'honourRestoredPct' | 'defencesPct' | 'avoidAfflictionPct' | 'extraRoomsRevealed';
interface PlacedRelic {
  candidateId: string; name: string; relicBase: string; relicBaseZh: string | null; width: number; height: number; mods: string[];
  gridLabel: string; x: number; y: number; combined1p1sProbabilityPct: number | null;
}
interface UnplacedRelic { candidateId: string; name: string; relicBase: string; width: number; height: number; mods: string[]; reason: Bilingual }
type RelicTotals = Record<RelicStatKey, number> & { honourResistanceRaw: number; honourResistanceCapped: number; honourResistanceWasted: number; effectiveHonourResCap: number };
interface RelicPack {
  goal: string; altarPreset: string; cols: number; rows: number; totalCells: number; blockedCells: Array<[number, number]>;
  cellsUsed: number; cellsFree: number; honourResCap: number; objectiveScore: number; exactOptimal: boolean;
  totals: RelicTotals; placed: PlacedRelic[]; unplaced: UnplacedRelic[]; notes: Bilingual[];
}
interface ShapeOdds {
  relicBase: string; zhName: string | null; width: number; height: number; copiesInLoadout: number;
  targetPrefixStatTexts: string[]; targetSuffixStatTexts: string[];
  prefixAnyTierProbabilityPct: number; suffixAnyTierProbabilityPct: number; combined1p1sAnyTierPct: number;
  expectedRolls1p1s: number | null; prefixT1ProbabilityPct: number; suffixT1ProbabilityPct: number;
}
interface RelicPlan { packedAltar: RelicPack; shapeOdds: ShapeOdds[]; stashRegex: CompiledRegex; sekhemaNotes: Bilingual[] }

// ---------- Helpers ----------

const bi = (b?: Bilingual | null): string => (b ? (getLang() === 'en' ? b.en : b.zh) || b.en || b.zh : '');
const pct = (v: number | null | undefined, d = 1) => (v == null ? '—' : `${v.toFixed(v >= 10 ? Math.min(d, 1) : d)}%`);
const words = (s: string) => s.split(/[,，、;\n]/).map(x => x.trim()).filter(Boolean);
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Runs a brain call when `args` (or `trigger`) change, after `delay` ms. `args = null` skips. */
function useBrainCall<T>(fn: string, args: Record<string, unknown> | null, delay = 450, trigger = 0) {
  const key = args ? JSON.stringify(args) : null;
  const [state, setState] = useState<{ data?: T; error?: string; loading: boolean }>({ loading: false });
  useEffect(() => {
    if (key == null) return;
    let alive = true;
    const h = setTimeout(() => {
      setState(s => ({ ...s, loading: true }));
      brain<T>(fn, JSON.parse(key) as Record<string, unknown>).then(
        data => { if (alive) setState({ data, loading: false }); },
        e => { if (alive) setState(s => ({ data: s.data, error: errText(e), loading: false })); },
      );
    }, delay);
    return () => { alive = false; clearTimeout(h); };
  }, [fn, key, delay, trigger]);
  return state;
}

function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <button className={`rx-copy ${done ? 'done' : ''}`} onClick={() => {
      void navigator.clipboard.writeText(text).then(() => { setDone(true); clearTimeout(timer.current); timer.current = setTimeout(() => setDone(false), 1400); });
    }}>{done ? t('已複製', 'Copied') : t('複製', 'Copy')}</button>
  );
}

/** One stash-search regex: text, length (n/50), FN/FP, copy button and usage note. */
function RegexLine({ title, rx, raw, icon }: { title?: string; rx?: CompiledRegex | null; raw?: { regex: string; charLength: number; max?: number }; icon?: ReactNode }) {
  const regex = rx?.regex ?? raw?.regex ?? '';
  const len = rx?.charLength ?? raw?.charLength ?? regex.length;
  const max = rx?.maxChars ?? raw?.max ?? 50;
  return (
    <div className="rx-line">
      {title && <div className="rx-line-head">{icon}<b>{title}</b>
        {rx && <span className="rx-meta">
          {t('命中 {a}/{b}', 'hits {a}/{b}', { a: rx.matchedTargetCount, b: rx.totalTargets })}
          <span className={rx.falseNegatives ? 'warn' : ''}>FN {rx.falseNegatives}</span>
          <span className={rx.falsePositives ? 'warn' : ''}>FP {rx.falsePositives}</span>
        </span>}
      </div>}
      {regex
        ? <div className="tb-regex">
            <code>{regex}</code>
            <span className={`rx-len ${len > max ? 'over' : ''}`}>{len}/{max}</span>
            <CopyButton text={regex} />
          </div>
        : <div className="tb-regex rx-none"><code>{t('（沒有可用的正則）', '(no regex)')}</code></div>}
      {rx?.usageNote && <p className="rx-note">{bi(rx.usageNote)}</p>}
    </div>
  );
}

function Status({ loading, error }: { loading: boolean; error?: string }) {
  if (error) return <p className="rx-error">⚠ {error}</p>;
  if (loading) return <span className="rx-loading">{t('計算中…', 'Working…')}</span>;
  return null;
}

function Notes({ items, title }: { items?: Bilingual[]; title?: string }) {
  if (!items?.length) return null;
  return (
    <div className="rx-notes">
      {title && <b>{title}</b>}
      <ul>{items.map((n, i) => <li key={i}>{bi(n)}</li>)}</ul>
    </div>
  );
}

function presetLabel(p: Presets | undefined, id: string) {
  const l = p?.labels[id];
  return l ? bi(l) : id;
}

// ---------- Root ----------

type Sub = 'waystone' | 'tablet' | 'relic';

export function RegexTab({ build }: { build?: ToolboxBuild }) {
  useLang();
  const [sub, setSub] = useState<Sub>('waystone');
  const [presets, setPresets] = useState<Presets>();
  useEffect(() => { brain<Presets>('rx.presets', {}).then(setPresets, () => undefined); }, []);
  const SUBS: Array<[Sub, string, string]> = [['waystone', '換界石', 'Waystones'], ['tablet', '碑牌', 'Tablets'], ['relic', '聖物', 'Relics']];
  return (
    <div className="rx">
      <div className="tb-subtabs">
        {SUBS.map(([id, zh, en]) => <button key={id} className={sub === id ? 'active' : ''} onClick={() => setSub(id)}>{t(zh, en)}</button>)}
      </div>
      <div hidden={sub !== 'waystone'}><WaystonePane build={build} presets={presets} /></div>
      <div hidden={sub !== 'tablet'}><TabletPane presets={presets} /></div>
      <div hidden={sub !== 'relic'}><RelicPane /></div>
    </div>
  );
}

// ---------- 換界石 ----------

const SEVERITY: Record<Severity, [string, string, string]> = {
  brick: ['bad', '毀圖', 'Brick'], dangerous: ['gold', '危險', 'Dangerous'], annoying: ['', '麻煩', 'Annoying'],
};

function WaystonePane({ build, presets }: { build?: ToolboxBuild; presets?: Presets }) {
  useLang();
  const [minDrop, setMinDrop] = useState(120);
  const [minPack, setMinPack] = useState(20);
  const [includeDangerous, setIncludeDangerous] = useState(false);
  const [avoid, setAvoid] = useState('');
  const [want, setWant] = useState('');
  const [tabletPreset, setTabletPreset] = useState('');
  const [vendorPreset, setVendorPreset] = useState('');
  const [relicPreset, setRelicPreset] = useState('');
  const [stashWant, setStashWant] = useState('');
  const [stashAvoid, setStashAvoid] = useState('');
  const [itemText, setItemText] = useState('');

  const hasBuild = !!build && (Object.keys(build.stats ?? {}).length > 0 || !!build.className);
  const args: Record<string, unknown> = {
    minDrop, minPack, includeDangerous, avoid: words(avoid), want: words(want),
    tabletPreset: tabletPreset || undefined, vendorPreset: vendorPreset || undefined, relicPreset: relicPreset || undefined,
    stashWant: words(stashWant), stashAvoid: words(stashAvoid), itemText: itemText.trim() || undefined,
  };
  if (hasBuild && build) {
    args.stats = build.stats;
    args.context = { className: build.className, ascendancyName: build.ascendancyName, mainSkill: build.mainSkill, skills: build.skills, keystones: build.keystones };
  }
  const { data: plan, loading, error } = useBrainCall<WaystonePlan>('rx.waystone', args, 500);

  return (
    <div className="rx-pane">
      <div className="tb-card">
        <div className="rx-headline">
          <h4>{t('換界石避雷與加料', 'Waystone safety & juice')}</h4>
          {hasBuild
            ? <span className="tb-pill good">{t('已依目前配裝調整', 'Tuned to the loaded build')}</span>
            : <span className="tb-pill">{t('未載入配裝：使用通用設定', 'No build loaded: generic settings')}</span>}
          <Status loading={loading} error={error} />
        </div>
        <div className="tb-row rx-controls">
          <label>{t('換界石掉落 ≥', 'Waystone drop ≥')} <input className="tb-input rx-num" type="number" min={0} max={400} step={10} value={minDrop} onChange={e => setMinDrop(Number(e.target.value) || 0)} />%</label>
          <label>{t('怪物群大小 ≥', 'Pack size ≥')} <input className="tb-input rx-num" type="number" min={0} max={200} step={5} value={minPack} onChange={e => setMinPack(Number(e.target.value) || 0)} />%</label>
          <label className="rx-check"><input type="checkbox" checked={includeDangerous} onChange={e => setIncludeDangerous(e.target.checked)} />{t('「危險」詞綴也算磚頭', 'Treat "dangerous" mods as bricks')}</label>
        </div>
        <div className="tb-row rx-controls">
          <input className="tb-input rx-grow" placeholder={t('額外避開關鍵字（逗號分隔，如：反射、詛咒）', 'Extra avoid keywords (comma-separated)')} value={avoid} onChange={e => setAvoid(e.target.value)} />
          <input className="tb-input rx-grow" placeholder={t('額外想要關鍵字（逗號分隔）', 'Extra want keywords (comma-separated)')} value={want} onChange={e => setWant(e.target.value)} />
        </div>
        {plan?.detectedArchetypes.length ? (
          <div className="tb-row rx-archetypes"><span className="faint small">{t('偵測到的配裝特性：', 'Detected build traits:')}</span>{plan.detectedArchetypes.map(a => <span key={a} className="tb-pill gold">{a}</span>)}</div>
        ) : null}
      </div>

      {plan && (
        <>
          <div className="tb-card">
            <h4>{t('這個配裝要避開的詞綴', 'Mods this build should avoid')}</h4>
            {plan.hazards.length === 0
              ? <p className="tb-empty">{t('沒有偵測到特別危險的詞綴。', 'No build-specific hazards detected.')}</p>
              : <ul className="rx-hazards">
                  {plan.hazards.map(h => {
                    const [cls, zh, en] = SEVERITY[h.severity] ?? SEVERITY.annoying;
                    return (
                      <li key={h.hazardId}>
                        <span className={`tb-pill ${cls}`}>{t(zh, en)}</span>
                        <b>{bi(h.label)}</b>
                        {h.regexToken && <code className="rx-token">{h.regexToken}</code>}
                        <span className="rx-reason">{bi(h.reason)}</span>
                      </li>
                    );
                  })}
                </ul>}
          </div>

          <div className="tb-card">
            <h4>{t('倉庫搜尋正則', 'Stash search regexes')}</h4>
            <div className="rx-stack">
              <RegexLine title={t('避雷（磚頭）', 'Bricks')} rx={plan.brickRegex} />
              <RegexLine title={t('可安全跑', 'Safe to run')} rx={plan.safeRunnableRegex} />
              <RegexLine title={t('加料（掉落／怪群）', 'Juice (drops / pack size)')} rx={plan.juicingRegex} />
              <RegexLine title={t('碑牌', 'Tablets')} rx={plan.tabletRegex} />
              {plan.vendorRegex && <RegexLine title={t('商人', 'Vendor')} rx={plan.vendorRegex} />}
              {plan.relicRegex && <RegexLine title={t('聖物', 'Relics')} rx={plan.relicRegex} />}
              {plan.customStashRegex && <RegexLine title={t('自訂倉庫', 'Custom stash')} rx={plan.customStashRegex} />}
            </div>
            <div className="tb-row rx-controls rx-presets">
              <label>{t('碑牌預設', 'Tablet preset')}
                <select value={tabletPreset} onChange={e => setTabletPreset(e.target.value)}>
                  <option value="">{t('通用', 'Generic')}</option>
                  {presets?.tablet.map(p => <option key={p} value={p}>{presetLabel(presets, p)}</option>)}
                </select>
              </label>
              <label>{t('商人', 'Vendor')}
                <select value={vendorPreset} onChange={e => setVendorPreset(e.target.value)}>
                  <option value="">{t('不需要', 'None')}</option>
                  {presets?.vendor.map(p => <option key={p} value={p}>{presetLabel(presets, p)}</option>)}
                </select>
              </label>
              <label>{t('聖物', 'Relics')}
                <select value={relicPreset} onChange={e => setRelicPreset(e.target.value)}>
                  <option value="">{t('不需要', 'None')}</option>
                  {presets?.relic.map(p => <option key={p} value={p}>{presetLabel(presets, p)}</option>)}
                </select>
              </label>
            </div>
            <div className="tb-row rx-controls">
              <input className="tb-input rx-grow" placeholder={t('自訂倉庫：想要的詞綴（逗號分隔）', 'Custom stash: wanted mods (comma-separated)')} value={stashWant} onChange={e => setStashWant(e.target.value)} />
              <input className="tb-input rx-grow" placeholder={t('自訂倉庫：排除的詞綴', 'Custom stash: excluded mods')} value={stashAvoid} onChange={e => setStashAvoid(e.target.value)} />
            </div>
          </div>

          <div className="tb-card">
            <h4>{t('檢查一張換界石', 'Check a waystone')}</h4>
            <textarea className="tb-textarea" placeholder={t('貼上換界石（遊戲內 Ctrl+C）', 'Paste a waystone (Ctrl+C in game)')} value={itemText} onChange={e => setItemText(e.target.value)} />
            {itemText.trim() && !plan.itemCheck && !loading && <p className="faint small">{t('無法解析這段文字。', 'Could not parse this text.')}</p>}
            {plan.itemCheck && <WaystoneCheckView c={plan.itemCheck} />}
          </div>

          <div className="tb-grid rx-two">
            <div className="tb-card">
              <h4>{t('復活次數', 'Revives')}</h4>
              <table className="rx-table">
                <thead><tr><th>{t('詞綴數', 'Mods')}</th><th>{t('復活', 'Revives')}</th><th>{t('稀有度', 'Rarity')}</th><th>{t('提醒', 'Note')}</th></tr></thead>
                <tbody>
                  {plan.reviveSchedule.map(r => (
                    <tr key={r.modCount} className={r.revivesAvailable === 0 ? 'rx-row-bad' : ''}>
                      <td>{r.modCount}</td><td>{r.revivesAvailable}</td><td>{bi(r.rarityHint)}</td><td className="small">{bi(r.warning)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="tb-card">
              <h4>{t('輿圖提醒', 'Atlas notes')}</h4>
              <Notes items={plan.atlasWarnings} />
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function WaystoneCheckView({ c }: { c: WaystoneCheck }) {
  const art = itemArt({ base: c.waystoneTier ? `Waystone (Tier ${c.waystoneTier})` : 'Waystone (Tier 15)' });
  return (
    <div className="rx-check-result">
      <ItemIcon art={art} label={c.waystoneName} scale={0.9} />
      <div className="rx-check-body">
        <div className="tb-row">
          <b>{c.waystoneName}</b>
          {c.waystoneTier != null && <span className="tb-pill">{t('第 {n} 階', 'Tier {n}', { n: c.waystoneTier })}</span>}
          {c.isBrick ? <span className="tb-pill bad">{t('磚頭：別跑', 'Brick: do not run')}</span> : <span className="tb-pill good">{t('可以跑', 'Runnable')}</span>}
          {c.matchesJuicingRegex && <span className="tb-pill gold">{t('符合加料', 'Juicy')}</span>}
        </div>
        <div className="rx-kv">
          <span>{t('詞綴數', 'Mods')} <b>{c.modCount}</b></span>
          <span>{t('復活次數', 'Revives')} <b className={c.revivesAvailable === 0 ? 'neg' : ''}>{c.revivesAvailable}</b></span>
          <span>{t('換界石掉落', 'Waystone drop')} <b>{c.waystoneDropChancePct == null ? '—' : `+${c.waystoneDropChancePct}%`}</b></span>
        </div>
        {c.brickModsHit.length > 0 && <p className="rx-hit bad">{t('毀圖詞綴：', 'Brick mods: ')}{c.brickModsHit.map(bi).join(t('、', ', '))}</p>}
        {c.dangerousModsHit.length > 0 && <p className="rx-hit gold">{t('危險詞綴：', 'Dangerous mods: ')}{c.dangerousModsHit.map(bi).join(t('、', ', '))}</p>}
        {c.reviveWarning && <p className="rx-note">{bi(c.reviveWarning)}</p>}
      </div>
    </div>
  );
}

// ---------- 碑牌 ----------

const TABLET_GOALS: Array<[string, string, string]> = [
  ['currency', '通貨', 'Currency'], ['breach', '裂痕', 'Breach'], ['delirium', '譫妄', 'Delirium'], ['expedition', '探險', 'Expedition'],
  ['ritual', '祭祀', 'Ritual'], ['boss_rush', '首領速刷', 'Boss rush'], ['abyss', '深淵', 'Abyss'], ['temple', '神廟', 'Temple'],
  ['xp', '經驗值', 'XP'], ['ssf', '單人自給（SSF）', 'SSF'],
];
const TABLET_BASES: Array<[string, string, string]> = [
  ['Abyss_Tablet', '深淵碑牌', 'Abyss Tablet'], ['Breach_Tablet', '裂痕碑牌', 'Breach Tablet'], ['Delirium_Tablet', '譫妄碑牌', 'Delirium Tablet'],
  ['Expedition_Tablet', '探險碑牌', 'Expedition Tablet'], ['Irradiated_Tablet', '輻照碑牌', 'Irradiated Tablet'], ['Overseer_Tablet', '總督碑牌', 'Overseer Tablet'],
  ['Ritual_Tablet', '祭祀碑牌', 'Ritual Tablet'], ['Temple_Tablet', '神廟碑牌', 'Temple Tablet'],
];
const BUDGETS: Array<[string, string, string]> = [['starter', '入門', 'Starter'], ['mid', '中等', 'Mid'], ['juice', '重度加料', 'Juice']];
const VERDICT: Record<TabletVerdict, [string, string, string]> = {
  keep: ['good', '保留使用', 'Keep'], sell_high_value: ['gold', '高價值：可賣', 'High value: sell'], reroll: ['bad', '重洗', 'Reroll'],
};

const tabletName = (base: string, zh: string | null) => (getLang() === 'en' ? base : zh || base);

function TabletPane({ presets }: { presets?: Presets }) {
  useLang();
  const [mode, setMode] = useState<'plan' | 'inspect' | 'regex'>('plan');
  return (
    <div className="rx-pane">
      <div className="rx-modes">
        {([['plan', '規劃', 'Plan'], ['inspect', '檢查碑牌', 'Inspect'], ['regex', '自訂正則', 'Regex']] as const).map(([m, zh, en]) => (
          <button key={m} className={`tb-pill ${mode === m ? 'gold' : ''}`} onClick={() => setMode(m)}>{t(zh, en)}</button>
        ))}
      </div>
      <div hidden={mode !== 'plan'}><TabletPlanView /></div>
      <div hidden={mode !== 'inspect'}><TabletInspectView /></div>
      <div hidden={mode !== 'regex'}><TabletRegexView presets={presets} /></div>
    </div>
  );
}

function TabletPlanView() {
  useLang();
  const [goal, setGoal] = useState('currency');
  const [slots, setSlots] = useState(3);
  const [budget, setBudget] = useState('mid');
  const [avoidM, setAvoidM] = useState<string[]>([]);
  const { data, loading, error } = useBrainCall<{ report: TabletPlan }>('rx.tablet', { mode: 'plan', goal, slots, budget, avoidMechanics: avoidM }, 250);
  const plan = data?.report;
  return (
    <>
      <div className="tb-card">
        <div className="tb-row rx-controls">
          <label>{t('目標', 'Goal')}
            <select value={goal} onChange={e => setGoal(e.target.value)}>{TABLET_GOALS.map(([id, zh, en]) => <option key={id} value={id}>{t(zh, en)}</option>)}</select>
          </label>
          <label>{t('欄位', 'Slots')}
            <select value={slots} onChange={e => setSlots(Number(e.target.value))}>{[1, 2, 3].map(n => <option key={n} value={n}>{n}</option>)}</select>
          </label>
          <label>{t('預算', 'Budget')}
            <select value={budget} onChange={e => setBudget(e.target.value)}>{BUDGETS.map(([id, zh, en]) => <option key={id} value={id}>{t(zh, en)}</option>)}</select>
          </label>
          <Status loading={loading} error={error} />
        </div>
        <div className="tb-row rx-chips">
          <span className="faint small">{t('不想跑的機制：', 'Avoid mechanics:')}</span>
          {TABLET_BASES.map(([slug, zh, en]) => (
            <button key={slug} className={`tb-pill ${avoidM.includes(slug) ? 'bad' : ''}`}
              onClick={() => setAvoidM(a => (a.includes(slug) ? a.filter(x => x !== slug) : [...a, slug]))}>
              {t(zh.replace('碑牌', ''), en.replace(' Tablet', ''))}
            </button>
          ))}
        </div>
      </div>
      {plan && (
        <>
          <div className="tb-card">
            <h4>{t('合併正則（全部欄位）', 'Combined regex (all slots)')}</h4>
            <RegexLine rx={plan.stashRegex} />
            <p className="small faint">{t('輿圖大師：', 'Atlas master: ')}<b className="gold">{plan.atlasMaster}</b>{plan.atlasMasterNodes.length ? ` — ${plan.atlasMasterNodes.map(bi).join(t('、', ', '))}` : ''}</p>
            <Notes items={plan.warnings} />
          </div>
          <div className="tb-grid rx-slots">
            {plan.slots.map(s => (
              <div key={s.slot} className="tb-card rx-slot">
                <div className="rx-slot-head">
                  <ItemIcon art={itemArt({ base: s.tabletBase })} label={s.tabletBase} scale={0.8} />
                  <div>
                    <div className="faint small">{t('第 {n} 欄', 'Slot {n}', { n: s.slot })} · {s.targetRarity.startsWith('Magic') ? t('魔法（1 前綴 + 1 後綴）', 'Magic (1P+1S)') : t('稀有（2 前綴 + 2 後綴）', 'Rare (2P+2S)')}</div>
                    <b className="gold">{tabletName(s.tabletBase, s.zhName)}</b>
                    <div className="small">{bi(s.role)}</div>
                  </div>
                </div>
                <ModList title={t('目標前綴', 'Target prefixes')} mods={s.targetPrefixes} />
                <ModList title={t('目標後綴', 'Target suffixes')} mods={s.targetSuffixes} />
                <div className="rx-kv small">
                  <span>{t('任一前綴', 'Any prefix')} <b>{pct(s.anyTargetPrefixProbabilityPct)}</b></span>
                  <span>{t('任一後綴', 'Any suffix')} <b>{pct(s.anyTargetSuffixProbabilityPct)}</b></span>
                  <span>1P+1S <b>{pct(s.combined1p1sProbabilityPct, 2)}</b></span>
                  <span>{t('期望洗', 'Expected rolls')} <b>{s.expectedRolls1p1s == null ? '—' : s.expectedRolls1p1s}</b></span>
                  <span>2P+2S {t('各中一', '≥1 each')} <b>{pct(s.combined2p2sAtLeastOneEachPct)}</b></span>
                </div>
                <RegexLine rx={s.slotRegex} />
              </div>
            ))}
          </div>
          <div className="tb-grid rx-two">
            <div className="tb-card"><h4>{t('地圖裝置', 'Map device')}</h4><Notes items={plan.mapDeviceNotes} /></div>
            <div className="tb-card"><h4>{t('輿圖搭配', 'Atlas synergy')}</h4><Notes items={plan.atlasSynergyNotes} /></div>
          </div>
        </>
      )}
    </>
  );
}

function ModList({ title, mods }: { title: string; mods: TabletMod[] }) {
  if (!mods.length) return null;
  return (
    <div className="rx-mods">
      <div className="faint small">{title}</div>
      {mods.map(m => (
        <div key={m.modId} className="rx-mod">
          <span>{m.statText}</span>
          <span className="faint small">{m.affixName}</span>
          <span className="rx-roll">{pct(m.rollProbabilityPct, 2)}</span>
        </div>
      ))}
    </div>
  );
}

function TabletInspectView() {
  useLang();
  const [text, setText] = useState('');
  const [base, setBase] = useState('');
  const [req, setReq] = useState<{ args: Record<string, unknown>; n: number } | null>(null);
  const { data, loading, error } = useBrainCall<{ report: TabletInspect }>('rx.tablet', req?.args ?? null, 0, req?.n ?? 0);
  const r = data?.report;
  const ev = r?.itemEvaluation;
  const go = () => setReq(p => ({ args: { mode: 'inspect', itemText: text.trim() || undefined, tablet: base || undefined }, n: (p?.n ?? 0) + 1 }));
  return (
    <>
      <div className="tb-card">
        <textarea className="tb-textarea" placeholder={t('貼上碑牌（遊戲內 Ctrl+C）', 'Paste a tablet (Ctrl+C in game)')} value={text} onChange={e => setText(e.target.value)} />
        <div className="tb-row rx-controls">
          <label>{t('或只看基底詞綴池', 'Or just view a base\'s mod pool')}
            <select value={base} onChange={e => setBase(e.target.value)}>
              <option value="">—</option>
              {TABLET_BASES.map(([slug, zh, en]) => <option key={slug} value={slug}>{t(zh, en)}</option>)}
            </select>
          </label>
          <button className="primary" disabled={!text.trim() && !base} onClick={go}>{t('檢查', 'Inspect')}</button>
          <Status loading={loading} error={error} />
        </div>
      </div>
      {r && ev && (
        <div className="tb-card">
          <div className="rx-check-result">
            <ItemIcon art={itemArt({ base: r.tabletBase })} label={r.tabletBase} scale={0.9} />
            <div className="rx-check-body">
              <div className="tb-row">
                <b>{ev.itemName || tabletName(r.tabletBase, r.zhName)}</b>
                <span className={`tb-pill ${VERDICT[ev.verdict][0]}`}>{t(VERDICT[ev.verdict][1], VERDICT[ev.verdict][2])}</span>
                <span className="tb-pill gold">{t('分數 {s}', 'Score {s}', { s: ev.score })}</span>
                {ev.corrupted && <span className="tb-pill bad">{t('已汙染', 'Corrupted')}</span>}
              </div>
              <div className="rx-kv small">
                <span>{t('稀有度', 'Rarity')} <b>{ev.rarity}</b></span>
                {ev.itemLevel != null && <span>{t('物品等級', 'Item level')} <b>{ev.itemLevel}</b></span>}
                {ev.usesRemaining != null && <span>{t('剩餘次數', 'Uses left')} <b>{ev.usesRemaining}</b></span>}
                <span>{t('前綴', 'Prefixes')} <b>{ev.prefixCount}/{ev.maxPrefixesForRarity}</b></span>
                <span>{t('後綴', 'Suffixes')} <b>{ev.suffixCount}/{ev.maxSuffixesForRarity}</b></span>
                <span>{t('空前綴', 'Open prefixes')} <b>{ev.openPrefixSlots}</b></span>
                <span>{t('空後綴', 'Open suffixes')} <b>{ev.openSuffixSlots}</b></span>
              </div>
              <Notes items={ev.verdictReasons} title={t('理由', 'Reasons')} />
              <Notes items={ev.actionHints} title={t('下一步', 'Next steps')} />
            </div>
          </div>
          <table className="rx-table">
            <thead><tr><th>{t('詞綴', 'Mod')}</th><th>{t('位置', 'Side')}</th><th>{t('出現率', 'Roll chance')}</th><th>{t('數值品質', 'Roll quality')}</th><th>{t('標籤', 'Tags')}</th></tr></thead>
            <tbody>
              {ev.matchedMods.map((m, i) => (
                <tr key={i} className={m.matched ? '' : 'faint'}>
                  <td>{m.rawText}</td>
                  <td>{m.affixSide === 'prefix' ? t('前綴', 'Prefix') : m.affixSide === 'suffix' ? t('後綴', 'Suffix') : '—'}</td>
                  <td>{pct(m.rollProbabilityPct, 2)}</td>
                  <td>{pct(m.rollQualityPct, 0)}</td>
                  <td className="small faint">{m.valueTags.join(', ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {ev.unmatchedExplicitLines.length > 0 && <p className="small faint">{t('未辨識：', 'Unrecognised: ')}{ev.unmatchedExplicitLines.join(' / ')}</p>}
        </div>
      )}
      {r && !ev && (
        <div className="tb-card">
          <div className="rx-slot-head">
            <ItemIcon art={itemArt({ base: r.tabletBase })} label={r.tabletBase} scale={0.8} />
            <div>
              <b className="gold">{tabletName(r.tabletBase, r.zhName)}</b>
              <div className="small faint">{r.implicitEffect} · {t('{n} 次使用', '{n} uses', { n: r.defaultUses })} · {t('最多 {p} 前綴 / {s} 後綴', 'max {p} prefixes / {s} suffixes', { p: r.maxPrefixes, s: r.maxSuffixes })}</div>
            </div>
          </div>
          <div className="tb-grid rx-two">
            <ModList title={t('前綴池', 'Prefix pool')} mods={r.prefixes} />
            <ModList title={t('後綴池', 'Suffix pool')} mods={r.suffixes} />
          </div>
        </div>
      )}
      {r && <div className="tb-card"><Notes items={r.mapDeviceNotes} title={t('地圖裝置', 'Map device')} /></div>}
    </>
  );
}

function TabletRegexView({ presets }: { presets?: Presets }) {
  useLang();
  const [preset, setPreset] = useState('');
  const [tablet, setTablet] = useState('');
  const [want, setWant] = useState('');
  const [avoid, setAvoid] = useState('');
  const wantL = words(want), avoidL = words(avoid);
  const ready = !!preset || wantL.length > 0;
  const { data, loading, error } = useBrainCall<{ report: TabletRegexReport }>('rx.tablet', ready
    ? { mode: 'regex', preset: preset || undefined, tablets: tablet ? [tablet] : [], want: wantL, avoid: avoidL }
    : null, 500);
  const r = ready ? data?.report : undefined;
  return (
    <>
      <div className="tb-card">
        <div className="tb-row rx-controls">
          <label>{t('預設', 'Preset')}
            <select value={preset} onChange={e => setPreset(e.target.value)}>
              <option value="">{t('（不用預設）', '(none)')}</option>
              {presets?.tablet.map(p => <option key={p} value={p}>{presetLabel(presets, p)}</option>)}
            </select>
          </label>
          <label>{t('碑牌基底', 'Tablet base')}
            <select value={tablet} onChange={e => setTablet(e.target.value)}>
              <option value="">{t('全部', 'Any')}</option>
              {TABLET_BASES.map(([slug, zh, en]) => <option key={slug} value={slug}>{t(zh, en)}</option>)}
            </select>
          </label>
          <Status loading={loading} error={ready ? error : undefined} />
        </div>
        <div className="tb-row rx-controls">
          <input className="tb-input rx-grow" placeholder={t('想要的詞綴（逗號分隔，中英文皆可，如：怪物群大小, 稀有怪物）', 'Wanted mods (comma-separated, e.g. pack size, rare monsters)')} value={want} onChange={e => setWant(e.target.value)} />
          <input className="tb-input rx-grow" placeholder={t('要避開的詞綴', 'Mods to avoid')} value={avoid} onChange={e => setAvoid(e.target.value)} />
        </div>
        {!ready && <p className="tb-empty">{t('選一個預設或輸入想要的詞綴。', 'Pick a preset or type the mods you want.')}</p>}
      </div>
      {r && (
        <div className="tb-card">
          <h4>{t('碑牌正則', 'Tablet regex')}</h4>
          <div className="rx-stack">
            {r.combinedRegex && <RegexLine title={t('合併（想要 + 避開）', 'Combined (want + avoid)')} raw={{ regex: r.combinedRegex, charLength: r.charLength }} />}
            <RegexLine title={t('想要', 'Want')} rx={r.wantRegex} />
            {r.avoidRegex && <RegexLine title={t('避開', 'Avoid')} rx={r.avoidRegex} />}
          </div>
          <p className="small faint">{t('適用碑牌：', 'Tablets: ')}{r.tablets.join(t('、', ', '))}</p>
          {r.unmatchedQueries.length > 0 && <p className="rx-hit gold">{t('找不到的關鍵字：', 'Unmatched keywords: ')}{r.unmatchedQueries.join(t('、', ', '))}</p>}
          <div className="tb-grid rx-two">
            <ModList title={t('命中的想要詞綴', 'Matched wanted mods')} mods={r.matchedWantMods} />
            <ModList title={t('命中的避開詞綴', 'Matched avoided mods')} mods={r.matchedAvoidMods} />
          </div>
        </div>
      )}
    </>
  );
}

// ---------- 聖物 ----------

const RELIC_GOALS: Array<[string, string, string]> = [
  ['honour_cap', '榮譽抗性上限', 'Honour Resistance cap'], ['boss_carry', '首領輸出／代打', 'Boss carry'],
  ['quant_farm', '聖物數量', 'Relic quantity'], ['speed_run', '速刷', 'Speed run'], ['balanced', '均衡', 'Balanced'],
];
const ALTARS: Array<[string, string, string]> = [
  ['full', '完整祭壇 6×4', 'Full altar 6×4'], ['floor2', '第二層 4×4', 'Floor 2 4×4'], ['starter', '入門 4×3', 'Starter 4×3'],
];
const RELIC_STATS: Array<[RelicStatKey, string, string, string]> = [
  ['maxHonourResBonus', '最大榮譽抗性', 'Max Honour Res', '%'], ['maxHonourPct', '最大榮譽', 'Max Honour', '%'],
  ['merchantChoices', '商人額外選項', 'Merchant choices', ''], ['merchantReducedPricesPct', '商人降價', 'Merchant prices', '%'],
  ['movementSpeedPct', '移動速度', 'Movement speed', '%'], ['relicQuantityPct', '聖物數量', 'Relic quantity', '%'],
  ['bossDamagePct', '首領承受傷害', 'Boss damage taken', '%'], ['monsterDamagePct', '怪物承受傷害', 'Monster damage taken', '%'],
  ['honourRestoredPct', '榮譽恢復', 'Honour restored', '%'], ['defencesPct', '防禦', 'Defences', '%'],
  ['avoidAfflictionPct', '避免苦難', 'Avoid affliction', '%'], ['extraRoomsRevealed', '額外顯示房間', 'Extra rooms revealed', ''],
];
const RELIC_COLORS = ['#c8a24a', '#5aa0c8', '#b86ac8', '#5ec28a', '#d9784a', '#c85a7a', '#7a8ad9', '#a6b84a', '#4ab8b0', '#d9b04a', '#8a6ac8', '#c86a4a'];

function RelicPane() {
  useLang();
  const [mode, setMode] = useState<'plan' | 'pack'>('plan');
  const [goal, setGoal] = useState('honour_cap');
  const [altar, setAltar] = useState('full');
  const [cap, setCap] = useState(75);
  const [text, setText] = useState('');
  const [packReq, setPackReq] = useState<{ args: Record<string, unknown>; n: number } | null>(null);
  const planCall = useBrainCall<{ report: RelicPlan }>('rx.relic', mode === 'plan' ? { mode: 'plan', goal, altar, honourResCap: cap } : null, 300);
  const packCall = useBrainCall<{ report: RelicPack }>('rx.relic', packReq?.args ?? null, 0, packReq?.n ?? 0);
  const pack = () => setPackReq(p => ({ args: { mode: 'pack', goal, altar, honourResCap: cap, itemText: text }, n: (p?.n ?? 0) + 1 }));
  const plan = planCall.data?.report;
  const packed = mode === 'plan' ? plan?.packedAltar : packCall.data?.report;
  const status = mode === 'plan' ? planCall : packCall;

  return (
    <div className="rx-pane">
      <div className="rx-modes">
        <button className={`tb-pill ${mode === 'plan' ? 'gold' : ''}`} onClick={() => setMode('plan')}>{t('規劃理想祭壇', 'Plan an ideal altar')}</button>
        <button className={`tb-pill ${mode === 'pack' ? 'gold' : ''}`} onClick={() => setMode('pack')}>{t('排我的聖物', 'Pack my relics')}</button>
      </div>
      <div className="tb-card">
        <div className="tb-row rx-controls">
          <label>{t('目標', 'Goal')}
            <select value={goal} onChange={e => setGoal(e.target.value)}>{RELIC_GOALS.map(([id, zh, en]) => <option key={id} value={id}>{t(zh, en)}</option>)}</select>
          </label>
          <label>{t('祭壇', 'Altar')}
            <select value={altar} onChange={e => setAltar(e.target.value)}>{ALTARS.map(([id, zh, en]) => <option key={id} value={id}>{t(zh, en)}</option>)}</select>
          </label>
          <label>{t('榮譽抗性上限', 'Honour Res cap')} <input className="tb-input rx-num" type="number" min={0} max={90} value={cap} onChange={e => setCap(Math.max(0, Math.min(90, Number(e.target.value) || 0)))} />%</label>
          <Status loading={status.loading} error={status.error} />
        </div>
        {mode === 'pack' && (
          <>
            <textarea className="tb-textarea" placeholder={t('貼上聖物（每件在遊戲內 Ctrl+C，一起貼上）', 'Paste relics (Ctrl+C each in game, paste them together)')} value={text} onChange={e => setText(e.target.value)} />
            <div className="tb-row rx-controls"><button className="primary" disabled={!text.trim()} onClick={pack}>{t('排列', 'Pack')}</button></div>
          </>
        )}
      </div>

      {packed && <AltarView p={packed} />}

      {mode === 'plan' && plan && (
        <>
          <div className="tb-card">
            <h4>{t('聖物倉庫搜尋', 'Relic stash search')}</h4>
            <RegexLine rx={plan.stashRegex} />
          </div>
          <div className="tb-card">
            <h4>{t('各形狀洗出機率', 'Rolling odds per shape')}</h4>
            <table className="rx-table">
              <thead><tr>
                <th>{t('形狀', 'Shape')}</th><th>{t('數量', 'Copies')}</th><th>{t('目標前綴', 'Target prefixes')}</th><th>{t('目標後綴', 'Target suffixes')}</th>
                <th>{t('前綴', 'Prefix')}</th><th>{t('後綴', 'Suffix')}</th><th>1P+1S</th><th>{t('期望洗', 'Exp. rolls')}</th><th>T1 P/S</th>
              </tr></thead>
              <tbody>
                {plan.shapeOdds.map(s => (
                  <tr key={s.relicBase}>
                    <td><span className="rx-shape"><ItemIcon art={itemArt({ base: s.relicBase })} label={s.relicBase} scale={0.55} />{getLang() === 'en' ? s.relicBase : s.zhName ?? s.relicBase}<span className="faint small"> {s.width}×{s.height}</span></span></td>
                    <td>{s.copiesInLoadout}</td>
                    <td className="small">{s.targetPrefixStatTexts.join(' / ')}</td>
                    <td className="small">{s.targetSuffixStatTexts.join(' / ')}</td>
                    <td>{pct(s.prefixAnyTierProbabilityPct)}</td><td>{pct(s.suffixAnyTierProbabilityPct)}</td>
                    <td>{pct(s.combined1p1sAnyTierPct, 2)}</td><td>{s.expectedRolls1p1s ?? '—'}</td>
                    <td className="small">{pct(s.prefixT1ProbabilityPct)} / {pct(s.suffixT1ProbabilityPct)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="tb-card"><Notes items={plan.sekhemaNotes} title={t('瑟克瑪試煉提醒', 'Trial of the Sekhemas notes')} /></div>
        </>
      )}
    </div>
  );
}

function AltarView({ p }: { p: RelicPack }) {
  useLang();
  const tot = p.totals;
  const CELL = 58;
  return (
    <div className="tb-card">
      <div className="rx-headline">
        <h4>{t('聖物祭壇', 'Relic altar')}</h4>
        <span className="tb-pill">{t('已用 {u}/{n} 格', '{u}/{n} cells used', { u: p.cellsUsed, n: p.totalCells })}</span>
        <span className="tb-pill gold">{t('分數 {s}', 'Score {s}', { s: p.objectiveScore })}</span>
        {p.exactOptimal && <span className="tb-pill good">{t('最佳解', 'Optimal')}</span>}
      </div>
      <div className="rx-altar-wrap">
        <div className="rx-altar" style={{ gridTemplateColumns: `repeat(${p.cols}, ${CELL}px)`, gridTemplateRows: `repeat(${p.rows}, ${CELL}px)` }}>
          {Array.from({ length: p.cols * p.rows }, (_, i) => (
            <div key={`c${i}`} className="rx-cell" style={{ gridColumn: (i % p.cols) + 1, gridRow: Math.floor(i / p.cols) + 1 }} />
          ))}
          {p.blockedCells.map(([x, y]) => <div key={`b${x}-${y}`} className="rx-cell blocked" style={{ gridColumn: x + 1, gridRow: y + 1 }} />)}
          {p.placed.map((r, i) => {
            const color = RELIC_COLORS[i % RELIC_COLORS.length];
            return (
              <div key={r.candidateId} className="rx-relic" title={[r.name, ...r.mods].join('\n')}
                style={{ gridColumn: `${r.x + 1} / span ${r.width}`, gridRow: `${r.y + 1} / span ${r.height}`, ['--rc' as string]: color }}>
                <span className="rx-relic-label">{r.gridLabel}</span>
                <span className="rx-relic-name">{getLang() === 'en' ? r.relicBase : r.relicBaseZh ?? r.relicBase}</span>
                <span className="rx-relic-mods">{r.mods.join(' · ')}</span>
              </div>
            );
          })}
        </div>
        <div className="rx-totals">
          <div className="rx-total-main">
            <span>{t('榮譽抗性', 'Honour Resistance')}</span>
            <b className={tot.honourResistanceCapped >= tot.effectiveHonourResCap ? 'pos' : 'neg'}>{tot.honourResistanceCapped}% / {tot.effectiveHonourResCap}%</b>
          </div>
          <div className="rx-kv small">
            <span>{t('原始', 'Raw')} <b>{tot.honourResistanceRaw}%</b></span>
            <span>{t('浪費', 'Wasted')} <b className={tot.honourResistanceWasted > 0 ? 'gold' : ''}>{tot.honourResistanceWasted}%</b></span>
          </div>
          <table className="rx-table compact">
            <tbody>
              {RELIC_STATS.filter(([k]) => tot[k]).map(([k, zh, en, unit]) => (
                <tr key={k}><td>{t(zh, en)}</td><td className="num">{tot[k] > 0 ? '+' : ''}{tot[k]}{unit}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <ul className="rx-placed">
        {p.placed.map((r, i) => (
          <li key={r.candidateId}>
            <span className="rx-swatch" style={{ background: RELIC_COLORS[i % RELIC_COLORS.length] }}>{r.gridLabel}</span>
            <b>{r.name}</b> <span className="faint small">{r.width}×{r.height}</span>
            <span className="small"> — {r.mods.join(' · ')}</span>
            {r.combined1p1sProbabilityPct != null && <span className="faint small"> ({t('洗出機率', 'roll chance')} {pct(r.combined1p1sProbabilityPct, 2)})</span>}
          </li>
        ))}
      </ul>
      {p.unplaced.length > 0 && (
        <details className="rx-unplaced">
          <summary>{t('未放入的聖物（{n}）', 'Not placed ({n})', { n: p.unplaced.length })}</summary>
          <ul>{p.unplaced.map(u => <li key={u.candidateId}><b>{u.name}</b> <span className="faint small">{u.width}×{u.height}</span> — {bi(u.reason)}</li>)}</ul>
        </details>
      )}
      <Notes items={p.notes} />
    </div>
  );
}
