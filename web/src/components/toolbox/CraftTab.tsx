// 做裝求解: optimal crafting policy (exact expected cost + p50/p80/p95), "what next" for an item in hand,
// single-step odds, item-level sweet spots, the omen catalogue and the craft-for-profit scan.
// All the work happens in the main process (craft.* brain calls).
// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { brain } from '../../api.ts';
import { amt, CurrencyPicker, CurrencyProvider, Money, useCurrency } from './currency.tsx';
import { itemArt } from '../../art.ts';
import { getLang, t, useLang } from '../../i18n.ts';
import { ItemIcon } from '../Art.tsx';
import type { Bilingual, ToolboxBuild } from './types.ts';
import './toolbox.css';
import './craft.css';

// ---------- Shapes returned by the craft.* calls (minimal local copies of core/src/brain/craft) ----------

interface WeightsInfo { communityEstimated: boolean; source: string; note: Bilingual }
interface ActionEval {
  leverId: string; actionLabel: Bilingual; stepCostExalted: number | null; hitProbability: number;
  expectedAttemptsToHit: number | null; expectedCostToHitExalted: number | null;
  eligiblePoolWeight: number; targetWeight: number; notes: Bilingual | null; collateralProbability: number;
}
interface PolicyStep {
  stepIndex: number; whenState: Bilingual; recommendedAction: Bilingual; leverIds: string[];
  stepCostExalted: number; transitionProbability: number; onMiss: string; onMissText: Bilingual;
}
interface TradeVsCraft {
  recommendation: 'buy' | 'craft' | 'tie' | 'craft_only'; marketPriceExalted: number | null; expectedCraftExalted: number;
  savingsExalted: number | null; tradeUrl: string | null; rationale: Bilingual;
}
interface PlanResult {
  baseType: string; baseTypeText: Bilingual; itemLevel: number; league: string; targetDescriptions: string[];
  baseCostExalted: number; expectedCostExalted: number; expectedCostDivine: number | null;
  /** Targets left out because this base cannot roll them (embedded solver only). */
  droppedTargets?: string[];
  p50CostExalted: number; p80CostExalted: number; p95CostExalted: number; successProbabilityPerBase: number | null;
  policySteps: PolicyStep[]; candidateActions: ActionEval[]; tradeVsCraft: TradeVsCraft | null; warnings: Bilingual[];
  usedFallbackPrices: boolean; weights: WeightsInfo; timingMs: number; priceSource: string;
}
type StopLoss = 'already_complete' | 'continue' | 'sell_or_restart' | 'buy_finished';
interface NextOption {
  leverName: string; omenName: string | null; actionLabel: Bilingual; leverId: string; actionCostEx: number; hitProbability: number;
  collateralBrickProb: number; expectedStepCostEx: number | null; missCostEx: number | null; expectedTotalCostEx: number | null;
  eligiblePoolWeight: number; targetWeight: number; isRecoveryStep: boolean; notes: Bilingual;
}
interface NextReport {
  baseType: string; baseTypeText: Bilingual; itemLevel: number; rarity: string;
  prefixCount: number; suffixCount: number; maxPrefixes: number; maxSuffixes: number; openPrefixes: number; openSuffixes: number;
  hasFractured: boolean; hasDesecrated: boolean; existingMods: string[]; matchedTargets: string[]; missingTargets: string[];
  options: NextOption[]; recommendedOption: NextOption | null; stopLossVerdict: StopLoss; estimatedRemainingCostEx: number | null;
  freshCraftCostEx: number | null; buyPriceEx: number | null; baseCostEx: number; stopLossRationale: Bilingual;
  priceSource: string; warnings: Bilingual[]; weights: WeightsInfo;
}
interface OddsResult {
  baseType: string; baseTypeText: Bilingual; ilvl: number; priceSource: string; assumedRarity: string; targets: string[];
  primary: ActionEval | null; evaluations: ActionEval[]; weights: WeightsInfo;
}
interface DilutionTrap { familyId: string; affixSide: string; statText: string; unlockIlvl: number; avoidedWeight: number; tierCount: number }
interface Breakpoint {
  ilvl: number; eligiblePoolWeight: number; targetWeight: number; hitProbabilityPct: number; expectedAttempts: number | null;
  newlyUnlockedDilutionFamilies: string[]; newlyUnlockedDilutionWeight: number;
}
interface SweetspotReport {
  baseType: string; baseTypeText: Bilingual; baseDropLevel: number; leverName: string; leverNameText: Bilingual; leverMinModLevelFloor: number;
  targetDescriptions: string[]; affixSidesEvaluated: string[]; unlockIlvl: number; optimalIlvl: number; optimalHitProbabilityPct: number;
  optimalExpectedAttempts: number | null; ilvl82HitProbabilityPct: number | null; ilvl84HitProbabilityPct: number | null;
  improvementVsIlvl82Pct: number | null; improvementVsIlvl84Pct: number | null; dilutionTrapsAvoided: DilutionTrap[];
  breakpoints: Breakpoint[]; warnings: Bilingual[]; weights: WeightsInfo;
}
interface OmenEntry {
  leverId: string; name: string; zhName: string | null; modeled: boolean; isActiveInPatch: boolean; compatibleOperators: string[];
  reason: Bilingual; description: string; priceExalted: number | null;
}
interface OmenReport { patch: string; league: string; priceSource: string; totalOmens: number; modeledCount: number; unmodeledCount: number; omens: OmenEntry[] }
interface RecipeStep { stepIndex: number; stageKind: string; action: string; actionText: Bilingual; instruction: string; stepUnitCostEx: number; stepHitProbability: number; expectedStageCostEx: number; onMiss: string }
interface ProfitEval {
  rank: number; recipeId: string; name: string; budgetTier: string; effectiveBudgetTier: string; archetype: string;
  baseType: string; baseTypeText: Bilingual; ilvl: number; divineRateEx: number; unitBaseCostEx: number; expectedBasesUsed: number;
  baseCostEx: number; expectedCraftCostEx: number; expectedCostExalted: number; expectedCostDivine: number;
  p50Ex: number; p80Ex: number; p95Ex: number; exitPriceEx: number; exitPriceDivine: number;
  expectedProfitEx: number; profitDivine: number; expectedRoiPct: number; successProbabilityPerBase: number;
  competitionLevel: 'low' | 'medium' | 'high'; marginTier: 'high_margin' | 'solid' | 'thin' | 'negative';
  executionSteps: RecipeStep[]; warnings: Bilingual[];
}
interface ProfitReport {
  divineRateEx: number; priceSource: string; totalRecipesEvaluated: number; profitableCount: number;
  evaluations: ProfitEval[]; priceAnomaliesSanitized: string[]; weights: WeightsInfo; timingMs: number;
}

// ---------- Helpers ----------

const bi = (b?: Bilingual | null): string => (b ? (getLang() === 'en' ? b.en : b.zh) || b.en || b.zh : '');
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
// Typed numbers: full-width digits from a Chinese input method count too (number fields would reject them).
const num = (raw: string): number | undefined => {
  const s = raw.replace(/[０-９．]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/[,，\s]/g, '');
  const v = Number(s);
  return s !== '' && Number.isFinite(v) && v >= 0 ? v : undefined;
};

/** Exalted amount, rounded for reading. */
function ex(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return '—';
  const a = Math.abs(v);
  const s = a >= 1000 ? Math.round(v).toLocaleString() : a >= 100 ? v.toFixed(0) : a >= 10 ? v.toFixed(1) : v.toFixed(2);
  return s;
}
/** Probability (0..1) as a percentage with enough digits for tiny odds. */
/** Exalted amount -> "12.3 神聖石" in the toolbox's display currency. */
function useMoney() {
  const c = useCurrency();
  return (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? '—' : `${amt(c.show(v))} ${c.word}`);
}

function prob(p: number | null | undefined): string {
  if (p == null || !Number.isFinite(p)) return '—';
  const x = p * 100;
  if (x >= 99.95) return '100%';
  if (x >= 10) return `${x.toFixed(1)}%`;
  if (x >= 1) return `${x.toFixed(2)}%`;
  if (x >= 0.01) return `${x.toFixed(3)}%`;
  return x > 0 ? `${x.toExponential(1)}%` : '0%';
}
const oneIn = (p: number | null | undefined) => (p && p > 0 && p < 1 ? t('約 1/{n}', '~1 in {n}', { n: Math.round(1 / p).toLocaleString() }) : '');

/** Reference prices unless the result says the prices came from somewhere live. */
function priceNote(source?: string): string {
  if (!source || /fallback|reference/i.test(source)) return t('價格為 0.5.5 版參考價格（非即時市價）。', 'Prices are Patch 0.5.5 reference prices (not live).');
  return t('價格來源：{s}。', 'Price source: {s}.', { s: source });
}
function Faint({ weights, source, noPrices }: { weights?: WeightsInfo; source?: string; noPrices?: boolean }) {
  return (
    <p className="cr-faint">
      {weights?.communityEstimated !== false && t('詞綴權重為社群推估數值，並非官方資料；機率與成本僅供參考。', 'Mod weights are community estimates, not official data; odds and costs are estimates.')}
      {!noPrices && ` ${priceNote(source)}`}
    </p>
  );
}

/** First game item named in an action label ("Exalted Orb + Omen of …" -> "Exalted Orb"). */
const leverOf = (label?: Bilingual | null) => (label?.en ?? '').split(' + ')[0].trim();
function CurrencyIcon({ name, scale = 0.62 }: { name: string; scale?: number }) {
  const art = itemArt({ base: name });
  return art ? <ItemIcon art={art} label={name} scale={scale} className="cr-cur" /> : null;
}
function ActionLabel({ label }: { label: Bilingual }) {
  return <span className="cr-action"><CurrencyIcon name={leverOf(label)} /><span>{bi(label)}</span></span>;
}

// 用即時物價（poe2scout）: remembered; when on, every craft.* call asks for live prices.
const LIVE_KEY = 'poe2auto:craftLivePrices';
let livePrices = (() => { try { return localStorage.getItem(LIVE_KEY) === '1'; } catch { return false; } })();

/** Runs a brain call on demand; keeps the last result while re-running. */
function useRun<T>(fn: string) {
  const [state, setState] = useState<{ data?: T; error?: string; loading: boolean }>({ loading: false });
  const seq = useRef(0);
  const run = useCallback((args: Record<string, unknown>) => {
    const id = ++seq.current;
    setState(s => ({ data: s.data, loading: true }));
    brain<T>(fn, livePrices ? { ...args, livePrices: true } : args).then(
      data => { if (id === seq.current) setState({ data, loading: false }); },
      e => { if (id === seq.current) setState({ error: errText(e), loading: false }); },
    );
  }, [fn]);
  return { ...state, run };
}

function Status({ loading, error }: { loading: boolean; error?: string }) {
  if (error) return <p className="cr-error">⚠ {error}</p>;
  if (loading) return <span className="cr-loading">{t('計算中…', 'Working…')}</span>;
  return null;
}

function Warnings({ list }: { list?: Bilingual[] }) {
  if (!list?.length) return null;
  return <ul className="cr-warnings">{list.map((w, i) => <li key={i}>{bi(w)}</li>)}</ul>;
}

// ---------- Inputs: base, targets, examples ----------

interface Target { query: string; maxTier: number | null }
const targetArgs = (list: Target[]) => list.map(x => (x.maxTier ? { query: x.query, maxTier: x.maxTier } : x.query));
/** "T2 Spell Damage" -> {query: "Spell Damage", maxTier: 2}. */
function parseTarget(s: string, tier: number | null): Target | null {
  const text = s.trim();
  if (!text) return null;
  const m = /^t(\d{1,2})\s+(.+)$/i.exec(text);
  if (m) return { query: m[2].trim(), maxTier: tier ?? Number(m[1]) };
  return { query: text, maxTier: tier };
}

interface Example { base: string; zh: string; targets: Target[] }
const EXAMPLES: Example[] = [
  { base: 'Attuned Wand', zh: '調和法杖', targets: [{ query: 'Spell Damage', maxTier: 2 }, { query: 'Increased Cast Speed', maxTier: 2 }] },
  { base: 'Siphoning Wand', zh: '虹吸法杖', targets: [{ query: 'Spell Damage', maxTier: 1 }, { query: 'Cast Speed', maxTier: 2 }] },
  { base: 'Paralysing Staff', zh: '麻木長杖', targets: [{ query: '+5 to Level of all Spell Skills', maxTier: null }, { query: 'Cast Speed', maxTier: 3 }] },
  { base: 'Gemini Bow', zh: '雙子之弓', targets: [{ query: 'Attack Speed', maxTier: 1 }, { query: 'Critical Hit Chance', maxTier: 3 }] },
  { base: 'Vile Robe', zh: '惡毒長袍', targets: [{ query: 'increased Energy Shield', maxTier: 1 }, { query: 'maximum Life', maxTier: 2 }] },
  { base: 'Sekhema Sandals', zh: '絲克瑪便鞋', targets: [{ query: 'Movement Speed', maxTier: 1 }, { query: 'maximum Energy Shield', maxTier: 2 }] },
  { base: 'Amethyst Ring', zh: '紫晶戒指', targets: [{ query: 'Cast Speed', maxTier: 1 }, { query: 'Lightning Resistance', maxTier: 2 }] },
  { base: 'Solar Amulet', zh: '日耀項鍊', targets: [{ query: 'maximum Energy Shield', maxTier: 2 }] },
];

const LEVERS = [
  'Orb of Transmutation', 'Greater Orb of Transmutation', 'Perfect Orb of Transmutation',
  'Orb of Augmentation', 'Greater Orb of Augmentation', 'Perfect Orb of Augmentation',
  'Orb of Alchemy', 'Regal Orb', 'Greater Regal Orb', 'Perfect Regal Orb',
  'Exalted Orb', 'Greater Exalted Orb', 'Perfect Exalted Orb',
  'Chaos Orb', 'Greater Chaos Orb', 'Perfect Chaos Orb',
  'Orb of Annulment', 'Fracturing Orb', 'Gnawed Jawbone', 'Preserved Jawbone', 'Ancient Jawbone', 'Ancient Rib',
];
const LEVER_ZH: Record<string, string> = {
  'Orb of Transmutation': '蛻變石', 'Greater Orb of Transmutation': '高階蛻變石', 'Perfect Orb of Transmutation': '完美蛻變石',
  'Orb of Augmentation': '增幅石', 'Greater Orb of Augmentation': '高階增幅石', 'Perfect Orb of Augmentation': '完美增幅石',
  'Orb of Alchemy': '點金石', 'Regal Orb': '富豪石', 'Greater Regal Orb': '高階富豪石', 'Perfect Regal Orb': '完美富豪石',
  'Exalted Orb': '崇高石', 'Greater Exalted Orb': '高階崇高石', 'Perfect Exalted Orb': '完美崇高石',
  'Chaos Orb': '混沌石', 'Greater Chaos Orb': '高階混沌石', 'Perfect Chaos Orb': '完美混沌石',
  'Orb of Annulment': '無效石', 'Fracturing Orb': '破裂石', 'Gnawed Jawbone': '破碎的顎骨', 'Preserved Jawbone': '保存良好的顎骨',
  'Ancient Jawbone': '古老的顎骨', 'Ancient Rib': '古老的肋骨',
};

function BaseInput({ base, setBase, ilvl, setIlvl, extraBases }: {
  base: string; setBase: (v: string) => void; ilvl: string; setIlvl: (v: string) => void; extraBases: string[];
}) {
  const art = itemArt({ base: base.trim() });
  const listId = useId();
  const known = useMemo(() => [...new Set([...EXAMPLES.map(e => e.base), ...extraBases])], [extraBases]);
  return (
    <div className="tb-row cr-base">
      <span className="cr-base-art">{art ? <ItemIcon art={art} label={base} scale={0.7} /> : <span className="cr-base-blank">?</span>}</span>
      <label className="cr-field cr-grow">{t('基底', 'Base')}
        <input className="tb-input" list={listId} value={base} onChange={e => setBase(e.target.value)}
          placeholder={t('例：Attuned Wand 或 調和法杖', 'e.g. Attuned Wand')} />
      </label>
      <datalist id={listId}>
        {known.map(b => <option key={b} value={b}>{EXAMPLES.find(e => e.base === b)?.zh ?? ''}</option>)}
      </datalist>
      <label className="cr-field">{t('物品等級', 'Item level')}
        <input className="tb-input cr-num" type="text" inputMode="decimal" min={1} max={100} value={ilvl} onChange={e => setIlvl(e.target.value)} />
      </label>
    </div>
  );
}

function TargetEditor({ targets, setTargets }: { targets: Target[]; setTargets: (v: Target[]) => void }) {
  const [text, setText] = useState('');
  const [tier, setTier] = useState('');
  const add = () => {
    const tg = parseTarget(text, num(tier) ? Math.round(num(tier)!) : null);
    if (!tg || targets.length >= 6) return;
    setTargets([...targets, tg]);
    setText('');
  };
  return (
    <div className="cr-targets">
      <div className="tb-row">
        <label className="cr-field cr-grow">{t('目標詞綴', 'Target modifiers')}
          <input className="tb-input" value={text} onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') add(); }}
            placeholder={t('詞綴文字，例：Spell Damage、Cast Speed、T1 Attack Speed', 'Mod text, e.g. Spell Damage, Cast Speed, T1 Attack Speed')} />
        </label>
        <label className="cr-field">{t('最差可接受階級', 'Worst acceptable tier')}
          <input className="tb-input cr-num" type="text" inputMode="decimal" min={1} max={20} value={tier} placeholder={t('不限', 'any')} onChange={e => setTier(e.target.value)} />
        </label>
        <button className="cr-btn" onClick={add} disabled={!text.trim() || targets.length >= 6}>{t('加入', 'Add')}</button>
      </div>
      <div className="cr-chips">
        {targets.length === 0 && <span className="cr-faint">{t('尚未加入目標詞綴（最多 6 個）。', 'No targets yet (up to 6).')}</span>}
        {targets.map((x, i) => (
          <span key={i} className="cr-chip">
            <span className="cr-chip-text">{x.query}</span>
            <span className="cr-chip-tier" title={t('最差可接受階級（T1 最好；空白＝不限）', 'Worst acceptable tier (T1 is best; blank = any)')}>
              ≤T<input type="text" inputMode="decimal" min={1} max={20} value={x.maxTier ?? ''} placeholder="–"
                onChange={e => { const v = num(e.target.value); setTargets(targets.map((y, j) => (j === i ? { ...y, maxTier: v ? Math.round(v) : null } : y))); }} />
            </span>
            <button className="cr-chip-x" onClick={() => setTargets(targets.filter((_, j) => j !== i))} aria-label={t('移除', 'Remove')}>✕</button>
          </span>
        ))}
      </div>
    </div>
  );
}

function ExamplePicker({ onPick }: { onPick: (e: Example) => void }) {
  return (
    <div className="tb-row cr-examples">
      <span className="cr-faint">{t('範例：', 'Examples:')}</span>
      {EXAMPLES.map(e => (
        <button key={e.base} className="tb-pill" onClick={() => onPick(e)} title={e.targets.map(x => `${x.maxTier ? `T${x.maxTier} ` : ''}${x.query}`).join(' + ')}>
          {t(e.zh, e.base)}
        </button>
      ))}
    </div>
  );
}

// ---------- 1. 做裝規劃 ----------

function PercentileBar({ plan }: { plan: PlanResult }) {
  const m = useMoney();
  const max = Math.max(plan.p95CostExalted, plan.expectedCostExalted, 1e-9);
  const rows: Array<[string, number, string]> = [
    ['p50', plan.p50CostExalted, t('一半的情況下花費不超過', 'Half the time it costs at most')],
    [t('期望', 'mean'), plan.expectedCostExalted, t('平均花費', 'Average cost')],
    ['p80', plan.p80CostExalted, t('80% 的情況下花費不超過', '80% of the time it costs at most')],
    ['p95', plan.p95CostExalted, t('95% 的情況下花費不超過', '95% of the time it costs at most')],
  ];
  return (
    <div className="cr-pbar">
      {rows.map(([k, v, hint]) => (
        <div key={k} className="cr-pbar-row" title={hint}>
          <span className="cr-pbar-k">{k}</span>
          <span className="cr-pbar-track"><span className={`cr-pbar-fill ${k === 'p95' ? 'hot' : ''}`} style={{ width: `${Math.max(2, (v / max) * 100)}%` }} /></span>
          <span className="cr-pbar-v">{m(v)}</span>
        </div>
      ))}
    </div>
  );
}

const VERDICT_PLAN: Record<TradeVsCraft['recommendation'], [string, string, string]> = {
  craft: ['自己做', 'Craft it', 'good'],
  buy: ['直接買', 'Buy it', 'bad'],
  tie: ['差不多', 'About even', 'gold'],
  craft_only: ['只能自己做', 'Craft (no market price)', 'gold'],
};

function PlanView({ plan }: { plan: PlanResult }) {
  const m = useMoney();
  const tvc = plan.tradeVsCraft;
  return (
    <>
      <div className="tb-card">
        <div className="cr-head">
          <CurrencyIcon name={plan.baseType} scale={0.8} />
          <div>
            <h4>{bi(plan.baseTypeText)} <span className="cr-faint">{t('物品等級 {n}', 'ilvl {n}', { n: plan.itemLevel })}</span></h4>
            <div className="cr-targets-out">{plan.targetDescriptions.map((d, i) => <span key={i} className="tb-pill gold">{d}</span>)}</div>
            {plan.droppedTargets?.length ? <p className="cr-faint">{t('這個底材擲不出、已略過：{l}', 'Left out (this base cannot roll them): {l}', { l: plan.droppedTargets.join(t('、', ', ')) })}</p> : null}
          </div>
        </div>
        <div className="cr-stats">
          <div className="cr-stat">
            <span className="cr-stat-k">{t('期望成本', 'Expected cost')}</span>
            <span className="cr-stat-v"><Money v={plan.expectedCostExalted} scale={0.5} /></span>
          </div>
          <div className="cr-stat">
            <span className="cr-stat-k">{t('每個基底成功率', 'Success per base')}</span>
            <span className="cr-stat-v">{prob(plan.successProbabilityPerBase)}</span>
            <span className="cr-stat-sub">{oneIn(plan.successProbabilityPerBase)}</span>
          </div>
          {plan.baseCostExalted > 0 && <div className="cr-stat">
            <span className="cr-stat-k">{t('基底成本', 'Base cost')}</span>
            <span className="cr-stat-v"><Money v={plan.baseCostExalted} scale={0.5} /></span>
          </div>}
          <div className="cr-stat cr-stat-wide">
            <span className="cr-stat-k">{t('花費分佈', 'Cost spread')}</span>
            <PercentileBar plan={plan} />
          </div>
        </div>
      </div>

      {tvc && (
        <div className={`tb-card cr-verdict ${VERDICT_PLAN[tvc.recommendation][2]}`}>
          <h4>{t('買成品還是自己做', 'Buy or craft')}</h4>
          <div className="tb-row">
            <span className={`tb-pill ${VERDICT_PLAN[tvc.recommendation][2]} cr-big-pill`}>{t(VERDICT_PLAN[tvc.recommendation][0], VERDICT_PLAN[tvc.recommendation][1])}</span>
            {tvc.marketPriceExalted != null && <span className="cr-faint">{t('市價 {a} · 自己做 {b}', 'Market {a} · craft {b}', { a: m(tvc.marketPriceExalted), b: m(tvc.expectedCraftExalted) })}</span>}
            {tvc.savingsExalted != null && <span className={`tb-pill ${tvc.savingsExalted >= 0 ? 'good' : 'bad'}`}>{t('差額 {n}', 'Difference {n}', { n: m(tvc.savingsExalted) })}</span>}
          </div>
          <p className="cr-rationale">{bi(tvc.rationale)}</p>
        </div>
      )}

      <div className="tb-card">
        <h4>{t('最佳做裝步驟', 'Optimal policy')}</h4>
        {plan.policySteps.length === 0
          ? <p className="tb-empty">{t('沒有需要的步驟（物品已達成目標）。', 'No steps needed (the item already meets the targets).')}</p>
          : <ol className="cr-steps">
              {plan.policySteps.map(s => (
                <li key={s.stepIndex}>
                  <span className="cr-step-n">{s.stepIndex}</span>
                  <div className="cr-step-body">
                    <div className="cr-step-when">{bi(s.whenState)}</div>
                    <div className="cr-step-do">→ <ActionLabel label={s.recommendedAction} />
                      <span className="cr-faint">{t('每次 {c} · 成功 {p}', '{c} each · success {p}', { c: m(s.stepCostExalted), p: prob(s.transitionProbability) })}</span>
                    </div>
                    {s.transitionProbability < 1 && <div className="cr-step-miss">{t('失敗時：', 'On a miss: ')}{bi(s.onMissText)}</div>}
                  </div>
                </li>
              ))}
            </ol>}
      </div>

      {plan.candidateActions.length > 0 && (
        <div className="tb-card">
          <h4>{t('第一步可選的動作', 'Candidate first actions')}</h4>
          <OddsTable rows={plan.candidateActions} />
        </div>
      )}
      <Warnings list={plan.warnings} />
      <Faint weights={plan.weights} source={plan.priceSource} />
    </>
  );
}

function OddsTable({ rows }: { rows: ActionEval[] }) {
  const m = useMoney();
  return (
    <div className="cr-table-wrap">
      <table className="cr-table">
        <thead><tr>
          <th>{t('動作', 'Action')}</th><th>{t('每次花費', 'Cost / try')}</th><th>{t('命中機率', 'Hit chance')}</th>
          <th>{t('期望次數', 'Expected tries')}</th><th>{t('期望花費', 'Expected cost')}</th><th>{t('誤刪風險', 'Collateral')}</th><th>{t('備註', 'Notes')}</th>
        </tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={`${r.leverId}-${i}`} className={i === 0 ? 'best' : ''}>
              <td><ActionLabel label={r.actionLabel} /></td>
              <td className="n">{m(r.stepCostExalted)}</td>
              <td className="n">{prob(r.hitProbability)}</td>
              <td className="n">{r.expectedAttemptsToHit == null ? '—' : ex(r.expectedAttemptsToHit)}</td>
              <td className="n">{m(r.expectedCostToHitExalted)}</td>
              <td className="n">{r.collateralProbability > 0 ? <span className="cr-neg">{prob(r.collateralProbability)}</span> : '0%'}</td>
              <td className="cr-notes">{bi(r.notes)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

interface Spec { base: string; setBase: (v: string) => void; ilvl: string; setIlvl: (v: string) => void; targets: Target[]; setTargets: (v: Target[]) => void; extraBases: string[] }

function SpecInputs({ spec, children }: { spec: Spec; children?: ReactNode }) {
  return (
    <div className="tb-card cr-inputs">
      <ExamplePicker onPick={e => { spec.setBase(e.base); spec.setTargets(e.targets); }} />
      <BaseInput base={spec.base} setBase={spec.setBase} ilvl={spec.ilvl} setIlvl={spec.setIlvl} extraBases={spec.extraBases} />
      <TargetEditor targets={spec.targets} setTargets={spec.setTargets} />
      {children}
    </div>
  );
}

function PlanPane({ spec, lenient }: { spec: Spec; lenient?: boolean }) {
  const cur = useCurrency();
  const [buy, setBuy] = useState('');
  const [baseCost, setBaseCost] = useState('');
  const [item, setItem] = useState('');
  const [showItem, setShowItem] = useState(false);
  const r = useRun<PlanResult>('craft.plan');
  const ready = (spec.base.trim() || item.trim()) && spec.targets.length > 0;
  const go = () => r.run({
    base: spec.base.trim() || undefined, ilvl: num(spec.ilvl), target: targetArgs(spec.targets),
    buyExalted: num(buy) != null ? cur.toUnit(num(buy)!) : undefined, baseCostExalted: num(baseCost) != null ? cur.toUnit(num(baseCost)!) : undefined, itemText: showItem && item.trim() ? item : undefined, lenient,
  });
  return (
    <div className="cr-pane">
      <SpecInputs spec={spec}>
        <div className="tb-row">
          <label className="cr-field">{t('成品市價（{u}，選填）', 'Market price ({u}, optional)', { u: cur.word })}
            <input className="tb-input cr-num-w" type="text" inputMode="decimal" min={0} step="any" value={buy} onChange={e => setBuy(e.target.value)} />
          </label>
          <label className="cr-field">{t('基底成本（{u}，選填）', 'Base cost ({u}, optional)', { u: cur.word })}
            <input className="tb-input cr-num-w" type="text" inputMode="decimal" min={0} step="any" value={baseCost} onChange={e => setBaseCost(e.target.value)} placeholder="0" />
          </label>
          <label className="cr-check"><input type="checkbox" checked={showItem} onChange={e => setShowItem(e.target.checked)} />{t('從手上的物品開始', 'Start from an item I have')}</label>
        </div>
        {showItem && <textarea className="tb-textarea" value={item} onChange={e => setItem(e.target.value)}
          placeholder={t('貼上物品（遊戲內 Ctrl+C，中文或英文皆可）', 'Paste the item (Ctrl+C in game, Chinese or English)')} />}
        <div className="tb-row">
          <button className="primary cr-run" disabled={!ready || r.loading} onClick={go}>{t('計算最佳步驟', 'Plan the craft')}</button>
          <Status loading={r.loading} error={r.error} />
        </div>
      </SpecInputs>
      {r.data ? <PlanView plan={r.data} /> : !r.loading && !r.error && <p className="tb-empty">{t('選一個基底、加入目標詞綴，再按「計算最佳步驟」。', 'Pick a base, add targets, then press "Plan the craft".')}</p>}
    </div>
  );
}

// ---------- 2. 手上這件 ----------

const VERDICT_NEXT: Record<StopLoss, [string, string, string]> = {
  already_complete: ['已完成', 'Already done', 'good'],
  continue: ['繼續', 'Keep going', 'gold'],
  sell_or_restart: ['賣掉或重來', 'Sell or restart', 'bad'],
  buy_finished: ['直接買成品', 'Buy the finished item', 'bad'],
};

function NextPane({ spec }: { spec: Spec }) {
  const cur = useCurrency();
  const m = useMoney();
  const [item, setItem] = useState('');
  const [buy, setBuy] = useState('');
  const r = useRun<NextReport>('craft.next');
  const d = r.data;
  const options = useMemo(() => {
    if (!d) return [];
    // Zero-collateral options first, otherwise the engine's order.
    return d.options.map((o, i) => [o, i] as const).sort((a, b) => (a[0].collateralBrickProb > 0 ? 1 : 0) - (b[0].collateralBrickProb > 0 ? 1 : 0) || a[1] - b[1]).map(x => x[0]);
  }, [d]);
  return (
    <div className="cr-pane">
      <div className="tb-card cr-inputs">
        <textarea className="tb-textarea" value={item} onChange={e => setItem(e.target.value)}
          placeholder={t('貼上手上這件物品（遊戲內 Ctrl+C，中文或英文皆可）', 'Paste your item (Ctrl+C in game, Chinese or English)')} />
        <TargetEditor targets={spec.targets} setTargets={spec.setTargets} />
        <div className="tb-row">
          <label className="cr-field">{t('成品市價（{u}，選填）', 'Market price ({u}, optional)', { u: cur.word })}
            <input className="tb-input cr-num-w" type="text" inputMode="decimal" min={0} value={buy} onChange={e => setBuy(e.target.value)} placeholder={t('例：300', 'e.g. 300')} />
          </label>
          <button className="primary cr-run" disabled={!item.trim() || !spec.targets.length || r.loading}
            onClick={() => r.run({ itemText: item, target: targetArgs(spec.targets), buyExalted: num(buy) != null ? cur.toUnit(num(buy)!) : undefined })}>{t('下一步怎麼做', 'What next?')}</button>
          <Status loading={r.loading} error={r.error} />
        </div>
      </div>
      {d ? (
        <>
          <div className={`tb-card cr-verdict ${VERDICT_NEXT[d.stopLossVerdict][2]}`}>
            <div className="cr-head">
              <CurrencyIcon name={d.baseType} scale={0.8} />
              <div>
                <h4>{bi(d.baseTypeText)} <span className="cr-faint">{t('物品等級 {n}', 'ilvl {n}', { n: d.itemLevel })} · {t('前綴 {a}/{b}', 'prefixes {a}/{b}', { a: d.prefixCount, b: d.maxPrefixes })} · {t('後綴 {a}/{b}', 'suffixes {a}/{b}', { a: d.suffixCount, b: d.maxSuffixes })}</span></h4>
                <div className="tb-row">
                  <span className={`tb-pill ${VERDICT_NEXT[d.stopLossVerdict][2]} cr-big-pill`}>{t(VERDICT_NEXT[d.stopLossVerdict][0], VERDICT_NEXT[d.stopLossVerdict][1])}</span>
                  {d.estimatedRemainingCostEx != null && <span className="cr-faint">{t('剩餘約 {n}', '~{n} to finish', { n: m(d.estimatedRemainingCostEx) })}</span>}
                  {d.freshCraftCostEx != null && <span className="cr-faint">{t('重做約 {n}', '~{n} from scratch', { n: m(d.freshCraftCostEx) })}</span>}
                  {d.buyPriceEx != null && <span className="cr-faint">{t('市價 {n}', 'market {n}', { n: m(d.buyPriceEx) })}</span>}
                </div>
              </div>
            </div>
            <p className="cr-rationale">{bi(d.stopLossRationale)}</p>
            <div className="cr-mods">
              {d.matchedTargets.map((m, i) => <span key={`m${i}`} className="tb-pill good">✓ {m}</span>)}
              {d.missingTargets.map((m, i) => <span key={`x${i}`} className="tb-pill">○ {m}</span>)}
              {d.hasFractured && <span className="tb-pill gold">{t('有破裂詞綴', 'Fractured')}</span>}
              {d.hasDesecrated && <span className="tb-pill gold">{t('有褻瀆詞綴', 'Desecrated')}</span>}
            </div>
          </div>
          {options.length > 0 && (
            <div className="tb-card">
              <h4>{t('可選的下一步', 'Next-step options')}</h4>
              <div className="cr-table-wrap">
                <table className="cr-table">
                  <thead><tr>
                    <th>#</th><th>{t('動作', 'Action')}</th><th>{t('每次花費', 'Cost / try')}</th><th>{t('命中機率', 'Hit chance')}</th>
                    <th>{t('誤刪風險', 'Collateral')}</th><th>{t('期望總成本', 'Expected total')}</th><th>{t('備註', 'Notes')}</th>
                  </tr></thead>
                  <tbody>
                    {options.map((o, i) => (
                      <tr key={`${o.leverId}-${i}`} className={d.recommendedOption && o.leverId === d.recommendedOption.leverId ? 'best' : ''}>
                        <td className="n">{i + 1}</td>
                        <td><ActionLabel label={o.actionLabel} />{o.isRecoveryStep && <span className="tb-pill gold cr-tag">{t('修補', 'Repair')}</span>}</td>
                        <td className="n">{m(o.actionCostEx)}</td>
                        <td className="n">{prob(o.hitProbability)}</td>
                        <td className="n">{o.collateralBrickProb > 0 ? <span className="cr-neg">{prob(o.collateralBrickProb)}</span> : <span className="cr-pos">0%</span>}</td>
                        <td className="n">{m(o.expectedTotalCostEx)}</td>
                        <td className="cr-notes">{bi(o.notes)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
          {d.existingMods.length > 0 && <details className="cr-details"><summary>{t('讀到的詞綴', 'Mods read from the item')}</summary><ul>{d.existingMods.map((m, i) => <li key={i}>{m}</li>)}</ul></details>}
          <Warnings list={d.warnings} />
          <Faint weights={d.weights} source={d.priceSource} />
        </>
      ) : !r.loading && !r.error && <p className="tb-empty">{t('貼上物品、設定目標詞綴，就能看到該繼續、停手還是直接買。', 'Paste an item and set targets to see whether to continue, stop, or buy.')}</p>}
    </div>
  );
}

// ---------- 3. 單步機率 ----------

function OddsPane({ spec, omens }: { spec: Spec; omens: OmenEntry[] }) {
  const [lever, setLever] = useState('Exalted Orb');
  const [omen, setOmen] = useState('');
  const [item, setItem] = useState('');
  const [useItem, setUseItem] = useState(false);
  const r = useRun<OddsResult>('craft.odds');
  const omenChoices = omens.filter(o => o.modeled && o.isActiveInPatch);
  const ready = spec.base.trim() || (useItem && item.trim());
  return (
    <div className="cr-pane">
      <SpecInputs spec={spec}>
        <div className="tb-row">
          <span className="cr-base-art"><CurrencyIcon name={lever || 'Exalted Orb'} scale={0.7} /></span>
          <label className="cr-field">{t('通貨', 'Currency')}
            <select className="tb-input" value={lever} onChange={e => setLever(e.target.value)}>
              <option value="">{t('全部可用動作', 'Every legal action')}</option>
              {LEVERS.map(l => <option key={l} value={l}>{t(LEVER_ZH[l] ?? l, l)}</option>)}
            </select>
          </label>
          <label className="cr-field cr-grow">{t('預兆（選填）', 'Omen (optional)')}
            <select className="tb-input" value={omen} onChange={e => setOmen(e.target.value)}>
              <option value="">{t('不使用', 'None')}</option>
              {omenChoices.map(o => <option key={o.leverId} value={o.name}>{t(o.zhName ?? o.name, o.name)}</option>)}
            </select>
          </label>
          <label className="cr-check"><input type="checkbox" checked={useItem} onChange={e => setUseItem(e.target.checked)} />{t('套用在手上的物品', 'Apply to an item I have')}</label>
        </div>
        {useItem && <textarea className="tb-textarea" value={item} onChange={e => setItem(e.target.value)}
          placeholder={t('貼上物品（遊戲內 Ctrl+C）；沒貼就用全新基底', 'Paste the item (Ctrl+C in game); blank = a fresh base')} />}
        <p className="cr-faint">{t('沒有目標詞綴時，會列出這個基底各 T1 詞綴的機率。', 'With no targets, the odds of each T1 mod on the base are listed.')}</p>
        <div className="tb-row">
          <button className="primary cr-run" disabled={!ready || r.loading} onClick={() => r.run({
            base: spec.base.trim() || undefined, ilvl: num(spec.ilvl), lever: lever || undefined, omen: omen || undefined,
            target: targetArgs(spec.targets), itemText: useItem && item.trim() ? item : undefined,
          })}>{t('計算機率', 'Compute odds')}</button>
          <Status loading={r.loading} error={r.error} />
        </div>
      </SpecInputs>
      {r.data ? (
        <div className="tb-card">
          <div className="cr-head">
            <CurrencyIcon name={r.data.baseType} scale={0.7} />
            <div>
              <h4>{bi(r.data.baseTypeText)} <span className="cr-faint">{t('物品等級 {n}', 'ilvl {n}', { n: r.data.ilvl })} · {t('假設稀有度：{r}', 'assumed rarity: {r}', { r: rarityText(r.data.assumedRarity) })}</span></h4>
            </div>
          </div>
          {r.data.evaluations.length ? <OddsTable rows={r.data.evaluations} /> : <p className="tb-empty">{t('這個組合沒有可用的動作。', 'No legal action for this combination.')}</p>}
          <Faint weights={r.data.weights} source={r.data.priceSource} />
        </div>
      ) : !r.loading && !r.error && <p className="tb-empty">{t('選擇基底與通貨，按「計算機率」。', 'Pick a base and a currency, then press "Compute odds".')}</p>}
    </div>
  );
}
const rarityText = (r: string) => t(({ normal: '普通', magic: '魔法', rare: '稀有', unique: '傳奇' } as Record<string, string>)[r] ?? r, r);

// ---------- 4. 物等甜蜜點 ----------

function SweetPane({ spec }: { spec: Spec }) {
  const r = useRun<SweetspotReport>('craft.sweetspot');
  const d = r.data;
  return (
    <div className="cr-pane">
      <SpecInputs spec={spec}>
        <p className="cr-faint">{t('找出擲崇高石時，哪個物品等級能讓目標詞綴最不被稀釋（不用填物品等級）。', 'Finds the item level where Exalted Orb rolls are least diluted for your targets (item level is ignored).')}</p>
        <div className="tb-row">
          <button className="primary cr-run" disabled={!spec.base.trim() || !spec.targets.length || r.loading}
            onClick={() => r.run({ base: spec.base.trim(), target: targetArgs(spec.targets) })}>{t('找甜蜜點', 'Find the sweet spot')}</button>
          <Status loading={r.loading} error={r.error} />
        </div>
      </SpecInputs>
      {d ? (
        <>
          <div className="tb-card">
            <div className="cr-head">
              <CurrencyIcon name={d.baseType} scale={0.8} />
              <div>
                <h4>{bi(d.baseTypeText)} <span className="cr-faint">{t('使用 {l}', 'with {l}', { l: bi(d.leverNameText) })}</span></h4>
                <div className="cr-targets-out">{d.targetDescriptions.map((x, i) => <span key={i} className="tb-pill gold">{x}</span>)}</div>
              </div>
            </div>
            <div className="cr-stats">
              <div className="cr-stat"><span className="cr-stat-k">{t('最佳物品等級', 'Best item level')}</span><span className="cr-stat-v gold">{d.optimalIlvl}</span>
                <span className="cr-stat-sub">{t('目標從物品等級 {n} 起出現', 'targets unlock at ilvl {n}', { n: d.unlockIlvl })}</span></div>
              <div className="cr-stat"><span className="cr-stat-k">{t('每次命中', 'Hit per roll')}</span><span className="cr-stat-v">{d.optimalHitProbabilityPct.toFixed(2)}%</span>
                <span className="cr-stat-sub">{d.optimalExpectedAttempts != null ? t('期望 {n} 次', '~{n} tries', { n: ex(d.optimalExpectedAttempts) }) : ''}</span></div>
              {d.improvementVsIlvl82Pct != null && <div className="cr-stat"><span className="cr-stat-k">{t('比物品等級 82 好', 'Better than ilvl 82')}</span><span className="cr-stat-v">{d.improvementVsIlvl82Pct >= 0 ? '+' : ''}{d.improvementVsIlvl82Pct.toFixed(1)}%</span></div>}
              {d.improvementVsIlvl84Pct != null && <div className="cr-stat"><span className="cr-stat-k">{t('比物品等級 84 好', 'Better than ilvl 84')}</span><span className="cr-stat-v">{d.improvementVsIlvl84Pct >= 0 ? '+' : ''}{d.improvementVsIlvl84Pct.toFixed(1)}%</span></div>}
            </div>
          </div>
          <div className="tb-card">
            <h4>{t('各物品等級的命中率', 'Hit chance by item level')}</h4>
            <div className="cr-table-wrap">
              <table className="cr-table">
                <thead><tr><th>{t('物品等級', 'Item level')}</th><th>{t('命中機率', 'Hit chance')}</th><th>{t('期望次數', 'Expected tries')}</th><th>{t('詞綴池權重', 'Pool weight')}</th><th>{t('新解鎖的稀釋詞綴', 'Newly unlocked dilution')}</th></tr></thead>
                <tbody>
                  {d.breakpoints.map(b => (
                    <tr key={b.ilvl} className={b.ilvl === d.optimalIlvl ? 'best' : ''}>
                      <td className="n">{b.ilvl}{b.ilvl === d.optimalIlvl && <span className="tb-pill good cr-tag">{t('最佳', 'best')}</span>}</td>
                      <td className="n">{b.hitProbabilityPct.toFixed(2)}%</td>
                      <td className="n">{b.expectedAttempts == null ? '—' : ex(b.expectedAttempts)}</td>
                      <td className="n">{b.eligiblePoolWeight.toLocaleString()}</td>
                      <td className="cr-notes">{b.newlyUnlockedDilutionFamilies.join(', ')}{b.newlyUnlockedDilutionWeight ? ` (+${b.newlyUnlockedDilutionWeight.toLocaleString()})` : ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {d.dilutionTrapsAvoided.length > 0 && <details className="cr-details"><summary>{t('停在最佳物品等級可避開的詞綴（{n}）', 'Mods avoided by staying at the best item level ({n})', { n: d.dilutionTrapsAvoided.length })}</summary>
              <ul>{d.dilutionTrapsAvoided.map((x, i) => <li key={i}>{x.statText} <span className="cr-faint">{t('{s} · 物品等級 {n} 解鎖 · 權重 {w}', '{s} · unlocks at {n} · weight {w}', { s: x.affixSide === 'prefix' ? t('前綴', 'prefix') : t('後綴', 'suffix'), n: x.unlockIlvl, w: x.avoidedWeight })}</span></li>)}</ul>
            </details>}
          </div>
          <Warnings list={d.warnings} />
          <Faint weights={d.weights} noPrices />
        </>
      ) : !r.loading && !r.error && <p className="tb-empty">{t('選擇基底與目標詞綴，按「找甜蜜點」。', 'Pick a base and targets, then press "Find the sweet spot".')}</p>}
    </div>
  );
}

// ---------- 5. 預兆 ----------

function OmensPane({ data, loading, error }: { data?: OmenReport; loading: boolean; error?: string }) {
  const [q, setQ] = useState('');
  const [onlyModeled, setOnlyModeled] = useState(true);
  if (!data) return <div className="cr-pane"><Status loading={loading} error={error} /></div>;
  const needle = q.trim().toLowerCase();
  const list = data.omens.filter(o => (!onlyModeled || o.modeled) && (!needle || `${o.name} ${o.zhName ?? ''} ${o.description}`.toLowerCase().includes(needle)));
  return (
    <div className="cr-pane">
      <div className="tb-row">
        <input className="tb-input cr-grow" value={q} onChange={e => setQ(e.target.value)} placeholder={t('搜尋預兆（中文或英文）', 'Search omens')} />
        <label className="cr-check"><input type="checkbox" checked={onlyModeled} onChange={e => setOnlyModeled(e.target.checked)} />{t('只看已納入計算的', 'Modelled only')}</label>
        <span className="cr-faint">{t('共 {a} 個 · 已納入計算 {b} 個', '{a} omens · {b} modelled', { a: data.totalOmens, b: data.modeledCount })}</span>
      </div>
      {list.length === 0 ? <p className="tb-empty">{t('沒有符合的預兆。', 'No matching omens.')}</p> : (
        <div className="tb-grid">
          {list.map(o => (
            <div key={o.leverId} className={`tb-card cr-omen ${o.isActiveInPatch ? '' : 'legacy'}`}>
              <div className="cr-omen-head">
                <CurrencyIcon name={o.name} scale={0.7} />
                <div className="cr-omen-name">
                  <b>{getLang() === 'en' ? o.name : o.zhName ?? o.name}</b>
                  {getLang() !== 'en' && o.zhName && <span className="cr-faint">{o.name}</span>}
                </div>
                {o.priceExalted != null && <span className="cr-omen-price"><Money v={o.priceExalted} /></span>}
              </div>
              <div className="tb-row cr-omen-tags">
                {o.modeled ? <span className="tb-pill good">{t('已納入計算', 'Modelled')}</span> : <span className="tb-pill">{t('未納入計算', 'Not modelled')}</span>}
                {!o.isActiveInPatch && <span className="tb-pill bad">{t('已移除', 'Removed')}</span>}
              </div>
              <p className="cr-omen-reason">{bi(o.reason)}</p>
            </div>
          ))}
        </div>
      )}
      <p className="cr-faint">{priceNote(data.priceSource)}</p>
    </div>
  );
}

// ---------- 6. 利潤掃描 ----------

const MARGIN: Record<ProfitEval['marginTier'], [string, string, string]> = {
  high_margin: ['高利潤', 'High margin', 'good'], solid: ['穩定', 'Solid', 'good'], thin: ['利潤薄', 'Thin', 'gold'], negative: ['虧本', 'Loss', 'bad'],
};
const COMPETITION: Record<ProfitEval['competitionLevel'], [string, string]> = { low: ['競爭低', 'low competition'], medium: ['競爭中', 'medium competition'], high: ['競爭高', 'high competition'] };

function ProfitPane() {
  const cur = useCurrency();
  const money = useMoney();
  const [budget, setBudget] = useState('');
  const [sort, setSort] = useState<'profit' | 'roi'>('profit');
  const r = useRun<ProfitReport>('craft.profit');
  const d = r.data;
  const list = useMemo(() => (d ? [...d.evaluations].sort((a, b) => (sort === 'roi' ? b.expectedRoiPct - a.expectedRoiPct : b.expectedProfitEx - a.expectedProfitEx)) : []), [d, sort]);
  const div = (v: number) => (d ? (v / d.divineRateEx).toFixed(2) : '');
  return (
    <div className="cr-pane">
      <div className="tb-card cr-inputs">
        <div className="tb-row">
          <label className="cr-field">{t('預算上限（{u}，選填）', 'Max budget ({u}, optional)', { u: cur.word })}
            <input className="tb-input cr-num-w" type="text" inputMode="decimal" min={0} value={budget} onChange={e => setBudget(e.target.value)} placeholder={t('不限', 'any')} />
          </label>
          <button className="primary cr-run" disabled={r.loading} onClick={() => r.run({ maxBudgetDivine: num(budget) != null ? cur.toUnit(num(budget)!, 'div') : undefined })}>{t('掃描配方', 'Scan recipes')}</button>
          <Status loading={r.loading} error={r.error} />
          {d && <span className="tb-row cr-sort">{t('排序：', 'Sort:')}
            <button className={`tb-pill ${sort === 'profit' ? 'gold' : ''}`} onClick={() => setSort('profit')}>{t('利潤', 'Profit')}</button>
            <button className={`tb-pill ${sort === 'roi' ? 'gold' : ''}`} onClick={() => setSort('roi')}>ROI</button>
          </span>}
        </div>
        {d && <p className="cr-faint">{t('評估 {a} 個配方，{b} 個有利潤', '{a} recipes evaluated, {b} profitable', { a: d.totalRecipesEvaluated, b: d.profitableCount })}</p>}
      </div>
      {d ? (
        list.length === 0 ? <p className="tb-empty">{t('這個預算內沒有配方。', 'No recipe fits this budget.')}</p> : (
          <>
            {list.map((e, i) => {
              const m = MARGIN[e.marginTier];
              return (
                <div key={e.recipeId} className="tb-card cr-recipe">
                  <div className="cr-head">
                    <span className="cr-rank">{i + 1}</span>
                    <CurrencyIcon name={e.baseType} scale={0.8} />
                    <div className="cr-grow">
                      <h4>{e.name}</h4>
                      <div className="tb-row">
                        <span className="cr-faint">{bi(e.baseTypeText)} · {t('物品等級 {n}', 'ilvl {n}', { n: e.ilvl })} · {e.archetype}</span>
                        <span className={`tb-pill ${m[2]}`}>{t(m[0], m[1])}</span>
                        <span className="tb-pill">{t(...COMPETITION[e.competitionLevel])}</span>
                      </div>
                    </div>
                  </div>
                  <div className="cr-stats">
                    <div className="cr-stat"><span className="cr-stat-k">{t('期望成本', 'Expected cost')}</span><span className="cr-stat-v"><Money v={e.expectedCostExalted} /></span>
                      <span className="cr-stat-sub">{t('基底 {b} + 做裝 {c}', 'bases {b} + craft {c}', { b: money(e.baseCostEx), c: money(e.expectedCraftCostEx) })}</span></div>
                    <div className="cr-stat"><span className="cr-stat-k">{t('售價', 'Sell price')}</span><span className="cr-stat-v"><Money v={e.exitPriceEx} /></span></div>
                    <div className="cr-stat"><span className="cr-stat-k">{t('期望利潤', 'Expected profit')}</span>
                      <span className={`cr-stat-v ${e.expectedProfitEx >= 0 ? 'pos' : 'neg'}`}><Money v={e.expectedProfitEx} /></span>
                      <span className="cr-stat-sub">ROI {e.expectedRoiPct.toFixed(0)}%</span></div>
                    <div className="cr-stat"><span className="cr-stat-k">{t('成本 p50 / p80 / p95', 'Cost p50 / p80 / p95')}</span>
                      <span className="cr-stat-v cr-small">{div(e.p50Ex)} / {div(e.p80Ex)} / {div(e.p95Ex)}</span>
                      <span className="cr-stat-sub">{t('每個基底成功 {p}', 'success per base {p}', { p: prob(e.successProbabilityPerBase) })}</span></div>
                  </div>
                  {e.executionSteps.length > 0 && <details className="cr-details"><summary>{t('做法（{n} 步）', 'How ({n} steps)', { n: e.executionSteps.length })}</summary>
                    <ol className="cr-recipe-steps">{e.executionSteps.map(s => (
                      <li key={s.stepIndex}><ActionLabel label={s.actionText} /> <span className="cr-faint">{t('每次 {c} · 成功 {p} · 期望 {e}', '{c} each · success {p} · expected {e}', { c: money(s.stepUnitCostEx), p: prob(s.stepHitProbability), e: money(s.expectedStageCostEx) })}</span>
                        {getLang() === 'en' && s.instruction && <div className="cr-faint">{s.instruction}</div>}</li>
                    ))}</ol>
                  </details>}
                  <Warnings list={e.warnings} />
                </div>
              );
            })}
            <Faint weights={d.weights} source={d.priceSource} />
          </>
        )
      ) : !r.loading && !r.error && <p className="tb-empty">{t('按「掃描配方」，列出目前最賺的做裝配方。', 'Press "Scan recipes" to rank the most profitable crafting recipes.')}</p>}
    </div>
  );
}

// ---------- Shell ----------

type Sub = 'plan' | 'next' | 'odds' | 'sweet' | 'omens' | 'profit';
const SUBS: Array<[Sub, string, string]> = [
  ['plan', '做裝規劃', 'Plan'], ['next', '手上這件', 'Next step'], ['odds', '單步機率', 'Odds'],
  ['sweet', '物等甜蜜點', 'Sweet spot'], ['omens', '預兆', 'Omens'], ['profit', '利潤掃描', 'Profit'],
];

export function CraftTab({ build }: { build?: ToolboxBuild }) {
  useLang();
  const [sub, setSub] = useState<Sub>('plan');
  const [seen, setSeen] = useState<Set<Sub>>(() => new Set(['plan']));
  useEffect(() => { setSeen(s => (s.has(sub) ? s : new Set(s).add(sub))); }, [sub]);

  // Base, item level and targets are shared by the plan / next / odds / sweet-spot tabs.
  const [base, setBase] = useState(EXAMPLES[0].base);
  const [ilvl, setIlvl] = useState('82');
  const [targets, setTargets] = useState<Target[]>(EXAMPLES[0].targets);
  const extraBases = useMemo(() => build?.equippedBases ?? [], [build]);
  const spec: Spec = { base, setBase, ilvl, setIlvl, targets, setTargets, extraBases };

  // Omen catalogue: loaded once, used by the omen tab and the odds tab's omen picker.
  const omens = useRun<OmenReport>('craft.omens');
  const omenRun = omens.run;
  const needOmens = seen.has('omens') || seen.has('odds');
  const [live, setLive] = useState(livePrices);
  const toggleLive = (on: boolean) => {
    livePrices = on;
    try { localStorage.setItem(LIVE_KEY, on ? '1' : '0'); } catch { /* storage unavailable */ }
    setLive(on);
  };
  useEffect(() => { if (needOmens) omenRun({}); }, [needOmens, omenRun, live]);

  return (
    <div className="cr">
      <div className="tb-subtabs">
        {SUBS.map(([id, zh, en]) => <button key={id} className={sub === id ? 'active' : ''} onClick={() => setSub(id)}>{t(zh, en)}</button>)}
        <label className="cr-check" style={{ marginLeft: 'auto', alignSelf: 'center', paddingBottom: 0 }} title={t('會下載 poe2scout 的公開物價資料', 'Downloads public price data from poe2scout')}>
          <input type="checkbox" checked={live} onChange={e => toggleLive(e.target.checked)} />{t('用即時物價（poe2scout）', 'Use live prices (poe2scout)')}
        </label>
      </div>
      {seen.has('plan') && <div hidden={sub !== 'plan'}><PlanPane spec={spec} /></div>}
      {seen.has('next') && <div hidden={sub !== 'next'}><NextPane spec={spec} /></div>}
      {seen.has('odds') && <div hidden={sub !== 'odds'}><OddsPane spec={spec} omens={omens.data?.omens ?? []} /></div>}
      {seen.has('sweet') && <div hidden={sub !== 'sweet'}><SweetPane spec={spec} /></div>}
      {seen.has('omens') && <div hidden={sub !== 'omens'}><OmensPane data={omens.data} loading={omens.loading} error={omens.error} /></div>}
      {seen.has('profit') && <div hidden={sub !== 'profit'}><ProfitPane /></div>}
    </div>
  );
}

/**
 * The crafting solver for one item of a build (used on the crafting guide page): base, item level and
 * the item's mods are filled in; the player can still edit them before planning.
 */
export function CraftSolver({ base, ilvl, targets }: { base: string; ilvl?: number; targets: string[] }) {
  useLang();
  const key = `${base}|${ilvl ?? ''}|${targets.join('|')}`;
  const init = (): Target[] => targets.slice(0, 6).map(q => ({ query: q, maxTier: null }));
  const [b, setB] = useState(base);
  const [lv, setLv] = useState(String(ilvl ?? 82));
  const [tg, setTg] = useState<Target[]>(init);
  // A different slot or build: start again from its item.
  const last = useRef(key);
  useEffect(() => {
    if (last.current === key) return;
    last.current = key;
    setB(base); setLv(String(ilvl ?? 82)); setTg(init());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const spec: Spec = { base: b, setBase: setB, ilvl: lv, setIlvl: setLv, targets: tg, setTargets: setTg, extraBases: [] };
  return (
    <CurrencyProvider>
      <div className="cr cr-embedded">
        <CurrencyPicker />
        <PlanPane key={key} spec={spec} lenient />
      </div>
    </CurrencyProvider>
  );
}
