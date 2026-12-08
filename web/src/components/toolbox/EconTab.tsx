// 物價與搬磚: currency prices, market scan, boss EV, farming strategy, arbitrage / compounding ladder,
// item price check and stash-dump triage. All the work happens in the main process (econ.* brain calls);
// every call downloads public data (poe2scout, or the official trade site) and only runs on a button press.
// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
import { Money, useCurrency } from './currency.tsx';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { brain } from '../../api.ts';
import { itemArt } from '../../art.ts';
import { getLang, t, useLang } from '../../i18n.ts';
import { itemName, modLine } from '../../names.ts';
import { ItemIcon } from '../Art.tsx';
import type { Bilingual, ToolboxBuild } from './types.ts';
import './econ.css';

// ---------- Shapes returned by the econ.* calls (minimal local copies of core/src/brain/econ) ----------

type Realm = 'intl' | 'tw';
interface League { id: string; shortName: string | null; isCurrent: boolean; divineExalted: number | null; chaosExalted: number | null; chaosPerDivine: number | null }
interface Quote { id: string; name: string; category: string; league: string; exalted: number; chaos: number | null; divine: number | null; volumePrimary: number | null; change7dPct: number | null; source: string; baseType?: string | null }
interface RefRates { chaosExalted: number; divineExalted: number }
type PriceResult = ({ kind: 'rates'; league: string; chaosPerDivine: number } & RefRates) | ({ kind: 'quote' } & Quote & { referenceRates: RefRates });
interface HistoryPoint { timestamp: string; priceExalted: number; quantity: number | null }

type OppKind = 'high_volume_mover' | 'cross_source_spread' | 'chanceable_unique' | 'high_value_meta';
interface MarketOpp {
  id: string; name: string; category: string; kind: OppKind; exalted: number; divine: number | null; volumeDivine: number | null;
  change7dPct: number | null; spreadPct: number | null; isChanceable: boolean | null; baseType: string | null; rationale: Bilingual;
}
interface ScanResult { league: string; category: string | null; minVolumeDivine: number; divineExalted: number; chaosExalted: number; count: number; opportunities: MarketOpp[] }

interface BossTicket { name: string; nameZh: string | null; quantity: number; unitExalted: number | null; unitDivine: number | null }
interface BossDrop { name: string; nameZh: string | null; exalted: number | null; divine: number | null; isVariableRoll: boolean; pricingNote: Bilingual }
interface BossEnc {
  id: string; name: Bilingual; entryTickets: BossTicket[]; entryCostExalted: number | null; entryCostDivine: number | null; chaseDrops: BossDrop[];
  topStandardDrop: string | null; topStandardDropDivine: number | null; jackpotToTicketRatio: number | null; variance: string; strategyTip: Bilingual;
}
interface BossResult { league: string; divineExalted: number; encounters: BossEnc[] }

type Stage = 'day1' | 'early' | 'mid' | 'endgame';
type Focus = 'balanced' | 'steady' | 'jackpot' | 'speed';
interface MarketRow { id: string; name: string; category: string; exalted: number; divine: number; volumeDivine: number | null; change7dPct?: number | null }
interface FarmStrategy {
  rank: number; id: string; name: Bilingual; category: string; score: number; marketScore: number; buildFitScore: number | null;
  recommendedStages: Stage[]; variance: string; atlasMaster: string; atlasMasterNodes: string[]; tabletSetup: Bilingual; waystoneTierPlan: Bilingual;
  iirGuidance: Bilingual; creatorArchetype: Bilingual;
  marketSummary: { pricedCount: number; liquidCount: number; totalVolumeDivine: number; volumeWeightedChange7dPct: number | null; medianLiquidDivine: number; p90LiquidDivine: number };
  inputItems: MarketRow[]; estimatedInputCostExalted: number | null; estimatedInputCostDivine: number | null; headlinePayouts: MarketRow[];
  topPayoutItem: string | null; topPayoutDivine: number | null; fitReasons: Bilingual[]; buildWarnings: Bilingual[]; executionSteps: Bilingual[];
}
interface FarmProfile { ascendancy: string | null; effectiveDps: number; totalEhp: number; physMaxHit: number; movementSpeedMod: number; itemRarityPct: number; chaosImmune: boolean }
interface FarmResult { patch: string; league: string; divineExalted: number; stage: Stage; focus: Focus; budgetExalted: number | null; buildProfile: FarmProfile | null; strategies: FarmStrategy[]; globalRules: Bilingual[] }

type Mechanism = 'order_book_spread' | 'triangular_cycle' | 'cross_denomination' | 'deterministic_conversion' | 'fragment_set_assembly';
interface ArbOpp {
  id: string; title: Bilingual; mechanism: Mechanism; executableInHideout: boolean; isDeterministic: boolean; inputs: string[]; outputs: string[];
  inputCostExalted: number; outputValueExalted: number; grossProfitExalted: number; grossProfitDivine: number; roiPct: number;
  unitsTradedPerCycle: number; goldPerCycleEst: number; profitExPer10kGold: number; minLegVolumeDivine: number; primaryDenomination: string;
  steps: Bilingual[]; riskNotes: Bilingual[];
}
interface OrderBook {
  pair: string; baseCurrency: string; quoteCurrency: string; bestBidQuotePerBase: number | null; bestAskQuotePerBase: number | null;
  bidStock: number; askStock: number; crossedTakerProfitPct: number | null; makerSpreadPct: number | null; flags: string[];
}
interface Trap { kind: string; itemOrPair: string; naiveApparentSpreadPct: number | null; trueExecutableSpreadPct: number | null; explanation: Bilingual }
interface ArbScan {
  kind: 'scan'; league: string; divineExalted: number; chaosExalted: number; chaosPerDivine: number; maxInvestmentDivine: number | null; maxGoldPerCycle: number | null;
  opportunities: ArbOpp[]; orderBooks: OrderBook[]; trapWarnings: Trap[]; executionRules: Bilingual[];
}
interface Rung {
  rungIndex: number; opportunityId: string; title: Bilingual; mechanism: Mechanism; isDeterministic: boolean; unitCostExalted: number; unitProfitExalted: number;
  unitGoldEst: number; cyclesExecuted: number; startingBankrollExalted: number; startingBankrollDivine: number; endingBankrollExalted: number;
  endingBankrollDivine: number; goldSpentOnRung: number; remainingGoldAfterRung: number; profitExPer10kGold: number; steps: Bilingual[]; rationale: Bilingual;
}
interface Ladder {
  kind: 'ladder'; league: string; divineExalted: number; startingExalted: number; startingDivine: number; goldBudget: number; targetDivine: number;
  finalBankrollExalted: number; finalBankrollDivine: number; totalProfitExalted: number; totalProfitDivine: number; totalGoldSpent: number; remainingGold: number;
  targetReached: boolean; estimatedExtraGoldNeeded: number; rungs: Rung[]; skippedHighCapitalOrGoldPlays: Bilingual[]; strategyNotes: Bilingual[];
}
type ArbResult = ArbScan | Ladder;

interface ParsedMod { rawText: string; domain: string; affixSide: string | null; displayTier: number | null }
interface ParsedItem {
  itemClass: string | null; rarity: string; name: string | null; baseType: string; itemLevel: number | null; quality: number; identified: boolean;
  corrupted: boolean; fractured: boolean; sanctified: boolean; mirrored: boolean; runeSockets: number; waystoneTier: number | null; gemLevel: number | null;
  totalDps: number | null; spirit: number | null; mods: ParsedMod[]; sourceLang: 'en' | 'zh'; untranslatedLines: string[];
}
interface Listing {
  listingId: string; itemName: string | null; baseType: string; itemLevel: number | null; corrupted: boolean; priceAmount: number; priceCurrency: string;
  priceExalted: number; saleType: 'securable' | 'whisper' | 'unknown'; fee: number | null; accountName: string; online: boolean; modLines: string[];
}
interface PriceCheck {
  league: string; tradeUrl: string | null; totalMatches: number; estimatedExalted: number | null; estimatedDivine: number | null;
  recommendedMarketValueExalted: number | null; priceBasis: string; securableMedianGoldFee: number | null;
  distribution: { countTotal: number; countDeduplicated: number; countSecurable: number; countWhisper: number; minExalted: number | null; p25Exalted: number | null; medianExalted: number | null; p75Exalted: number | null; securableMinExalted: number | null; securableMedianExalted: number | null };
  listings: Listing[]; fixerWarnings: Bilingual[]; queryStrategy: string | null; matchedFilters: string[]; droppedFilters: string[]; relaxationSteps: number;
}

type Bucket = 'sell_instant' | 'craft_finish_ev' | 'high_variance_id_or_unveil' | 'salvage_or_vendor';
interface TriageEntry {
  index: number; itemLabel: string; itemClass: string | null; rarity: string; baseType: string; bucket: Bucket; stackSize: number;
  unitExalted: number | null; estimatedTotalExalted: number | null; estimatedTotalDivine: number | null; securableMinExalted: number | null;
  priceSource: string; openPrefixes: number; openSuffixes: number; recommendedNextStep: Bilingual; rationale: Bilingual; tradeUrl: string | null; fixerWarnings: Bilingual[];
}
interface TriageReport { league: string; totalItems: number; totalEstimatedExalted: number; totalEstimatedDivine: number | null; countsByBucket: Record<Bucket, number>; entries: TriageEntry[]; summaryNotes: Bilingual[] }

// ---------- Helpers ----------

const bi = (b?: Bilingual | null): string => (b ? (getLang() === 'en' ? b.en : b.zh) || b.en || b.zh : '');
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
// Typed numbers: full-width digits from a Chinese input method count too (number fields would reject them).
const num = (raw: string): number | undefined => {
  const s = raw.replace(/[０-９．]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/[,，\s]/g, '');
  const v = Number(s);
  return s !== '' && Number.isFinite(v) && v >= 0 ? v : undefined;
};
/** English game name -> display name (Chinese when the UI is 中文 and the name is known). */
const nm = (en?: string | null, zh?: string | null): string => (!en ? '' : getLang() === 'en' ? en : zh || itemName({ name: en }));

/** Amount, rounded for reading. */
function amt(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return '—';
  const a = Math.abs(v);
  if (a >= 1000) return Math.round(v).toLocaleString();
  if (a >= 100) return v.toFixed(0);
  if (a >= 10) return v.toFixed(1);
  if (a >= 0.1) return v.toFixed(2);
  return a === 0 ? '0' : v.toPrecision(2);
}
const pct = (v: number | null | undefined, signed = true): string =>
  v == null || !Number.isFinite(v) ? '—' : `${signed && v > 0 ? '+' : ''}${Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(1)}%`;
const gold = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? '—' : Math.round(v).toLocaleString());

function Icon({ name, base, scale = 0.6 }: { name: string; base?: string | null; scale?: number }) {
  const art = itemArt({ title: name, base: base || name });
  return art ? <ItemIcon art={art} label={nm(name)} scale={scale} className="ec-ico" /> : null;
}
/**
 * "12.3 [Divine Orb]": amounts are given in `unit` and shown in the currency picked at the top of the toolbox.
 * `keep` shows them as given (exchange rates, a quote in one currency); `alt` marks a second figure of the same
 * amount in another currency, dropped once both would read the same.
 */
function Cur({ v, unit = 'ex', scale = 0.42, keep, alt }: { v: number | null | undefined; unit?: 'ex' | 'div' | 'chaos' | 'gold'; scale?: number; keep?: boolean; alt?: boolean }) {
  if (alt) return null;
  if (unit !== 'gold' && !keep) return <Money v={v} from={unit} scale={scale} />;
  const base = unit === 'div' ? 'Divine Orb' : unit === 'chaos' ? 'Chaos Orb' : unit === 'gold' ? 'Gold' : 'Exalted Orb';
  const word = unit === 'div' ? t('神聖石', 'Divine') : unit === 'chaos' ? t('混沌石', 'Chaos') : unit === 'gold' ? t('金幣', 'Gold') : t('崇高石', 'Exalted');
  const art = itemArt({ base });
  return (
    <span className="ec-cur" title={word}>
      {unit === 'gold' ? gold(v) : amt(v)}
      {art ? <ItemIcon art={art} label={word} scale={scale} className="ec-ico" /> : <small>{word}</small>}
    </span>
  );
}
function Chg({ v }: { v: number | null | undefined }) {
  if (v == null || !Number.isFinite(v)) return <span className="tb-pill">—</span>;
  return <span className={`tb-pill ${v > 0 ? 'good' : v < 0 ? 'bad' : ''}`}>{pct(v)}</span>;
}

interface Ctx { realm: Realm; ensureLeague: () => Promise<string | undefined> }

/** Runs an econ call on demand (adding realm + league); keeps the last result while re-running. */
function useRun<T>(fn: string, ctx: Ctx, o: { offline?: boolean } = {}) {
  const [state, setState] = useState<{ data?: T; error?: string; loading: boolean }>({ loading: false });
  const seq = useRef(0);
  const offline = !!o.offline;
  const run = useCallback((args: Record<string, unknown>) => {
    const id = ++seq.current;
    setState(s => ({ data: s.data, loading: true }));
    (offline ? Promise.resolve(undefined) : ctx.ensureLeague())
      .then(league => brain<T>(fn, { ...args, realm: ctx.realm, ...(league ? { league } : {}) }))
      .then(
        data => { if (id === seq.current) setState({ data, loading: false }); },
        e => { if (id === seq.current) setState({ error: errText(e), loading: false }); },
      );
  }, [fn, ctx, offline]);
  const clear = useCallback(() => { seq.current++; setState({ loading: false }); }, []);
  return { ...state, run, clear };
}

function Status({ loading, error, what }: { loading: boolean; error?: string; what?: string }) {
  if (error) return <p className="ec-error">⚠ {error}</p>;
  if (loading) return <span className="ec-loading">{what ?? t('下載資料中…', 'Fetching…')}</span>;
  return null;
}
function Notes({ list, warn }: { list?: Bilingual[]; warn?: boolean }) {
  if (!list?.length) return null;
  return <ul className={warn ? 'ec-warnings' : 'ec-notes'}>{list.map((w, i) => <li key={i}>{bi(w)}</li>)}</ul>;
}
const NET_SCOUT = (): string => t('會下載 poe2scout 的公開物價資料（約 15 分鐘快取）。', 'Downloads public price data from poe2scout (cached ~15 min).');
const NET_TRADE = (): string => t('會連線到官方交易網站；程式會自動限速，遇到速率限制時請稍候再試。', 'Contacts the official trade site; the app rate-limits requests — if you hit the limit, wait a moment and retry.');
function Net({ trade }: { trade?: boolean }) {
  return <p className="ec-faint">⇅ {trade ? `${NET_SCOUT()} ${NET_TRADE()}` : NET_SCOUT()}</p>;
}
function Stat({ k, children, sub, cls = '' }: { k: string; children: ReactNode; sub?: ReactNode; cls?: string }) {
  return (
    <div className="ec-stat">
      <span className="ec-stat-k">{k}</span>
      <span className={`ec-stat-v ${cls}`}>{children}</span>
      {sub != null && <span className="ec-stat-sub">{sub}</span>}
    </div>
  );
}

// ---------- 1. 通貨物價 ----------

const PRICE_CATS: Array<[string, string, string]> = [
  ['', '全部分類', 'All categories'], ['currency', '通貨', 'Currency'], ['essences', '精髓', 'Essences'], ['ritual', '預兆', 'Omens'],
  ['abyss', '深淵骨頭', 'Abyss bones'], ['ultimatum', '魂核', 'Soul cores'], ['runes', '符文', 'Runes'], ['breach', '裂痕', 'Breach'],
  ['delirium', '譫妄', 'Delirium'], ['fragments', '碎片', 'Fragments'], ['uncutgems', '未切割寶石', 'Uncut gems'],
  ['lineagesupportgems', '血脈輔助寶石', 'Lineage supports'], ['precursortablets', '先驅石板', 'Precursor tablets'],
  ['unique', '傳奇（全部）', 'Uniques (all)'], ['accessory', '傳奇飾品', 'Unique accessories'], ['armour', '傳奇護甲', 'Unique armour'],
  ['weapon', '傳奇武器', 'Unique weapons'], ['flask', '傳奇藥劑', 'Unique flasks'], ['jewel', '傳奇珠寶', 'Unique jewels'],
];
const EXAMPLE_QUERIES: Array<[string, string]> = [
  ['Divine Orb', '神聖石'], ['Chaos Orb', '混沌石'], ['Orb of Annulment', '剝離石'], ['Omen of Whittling', '削切之兆'], ['Fracturing Orb', '破裂石'], ['Mirror of Kalandra', '卡蘭德的魔鏡'],
];
const CAT_LABEL = (c: string) => { const r = PRICE_CATS.find(x => x[0] === c); return r ? t(r[1], r[2]) : c; };

function Sparkline({ points }: { points: HistoryPoint[] }) {
  const pts = useMemo(() => points.filter(p => p.priceExalted > 0).sort((a, b) => (a.timestamp < b.timestamp ? -1 : a.timestamp > b.timestamp ? 1 : 0)), [points]);
  if (pts.length < 2) return <p className="ec-faint">{t('歷史資料不足。', 'Not enough history.')}</p>;
  const cur = useCurrency();
  const W = 320, H = 64, P = 3;
  const vals = pts.map(p => cur.show(p.priceExalted));
  const lo = Math.min(...vals), hi = Math.max(...vals);
  const span = hi - lo || hi || 1;
  const xy = vals.map((v, i) => [P + (i / (vals.length - 1)) * (W - 2 * P), H - P - ((v - lo) / span) * (H - 2 * P)] as const);
  const line = xy.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const area = `${line} L${xy[xy.length - 1][0].toFixed(1)},${H - P} L${P},${H - P} Z`;
  const up = vals[vals.length - 1] >= vals[0];
  const first = pts[0].timestamp.slice(0, 10), last = pts[pts.length - 1].timestamp.slice(0, 10);
  return (
    <div className="ec-spark">
      <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-label={t('價格走勢', 'Price history')}>
        <path d={area} className={`ec-spark-area ${up ? 'up' : 'down'}`} />
        <path d={line} className={`ec-spark-line ${up ? 'up' : 'down'}`} />
      </svg>
      <div className="ec-spark-axis">
        <span>{first}</span>
        <span>{t('低 {a} · 高 {b} {u}', 'low {a} · high {b} {u}', { a: amt(lo), b: amt(hi), u: cur.word })}</span>
        <span>{last}</span>
      </div>
    </div>
  );
}

function PricePane({ ctx }: { ctx: Ctx }) {
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const [sugs, setSugs] = useState<Quote[]>([]);
  const [open, setOpen] = useState(false);
  const r = useRun<PriceResult>('econ.price', ctx);
  const hist = useRun<HistoryPoint[]>('econ.history', ctx);
  const cur = useCurrency();
  const [rates, setRates] = useState<(RefRates & { league?: string }) | null>(null);
  const skipSuggest = useRef(false);
  const ctxRef = useRef(ctx);
  ctxRef.current = ctx;

  // Live suggestions: 400 ms after typing stops, 2+ characters.
  useEffect(() => {
    const text = q.trim();
    if (skipSuggest.current) { skipSuggest.current = false; return; }
    if (text.length < 2) { setSugs([]); return; }
    let alive = true;
    const c = ctxRef.current;
    const timer = setTimeout(() => {
      c.ensureLeague()
        .then(league => brain<Quote[]>('econ.search', { query: text, category: cat || undefined, limit: 8, realm: c.realm, ...(league ? { league } : {}) }))
        .then(list => { if (alive) { setSugs(list); setOpen(true); } }, () => { if (alive) setSugs([]); });
    }, 400);
    return () => { alive = false; clearTimeout(timer); };
  }, [q, cat]);

  const data = r.data;
  useEffect(() => {
    if (!data) return;
    if (data.kind === 'rates') cur.setRates({ chaosExalted: data.chaosExalted, divineExalted: data.divineExalted, live: true });
    else cur.setRates({ ...data.referenceRates, live: true });
    if (data.kind === 'rates') setRates({ chaosExalted: data.chaosExalted, divineExalted: data.divineExalted, league: data.league });
    else setRates({ ...data.referenceRates, league: data.league });
  }, [data]);

  const lookup = (query: string, category = cat) => {
    if (!query.trim()) return;
    setOpen(false);
    hist.clear();
    r.run({ query: query.trim(), category: category || undefined });
  };
  const pick = (s: Quote) => { skipSuggest.current = true; setQ(nm(s.name)); setSugs([]); lookup(s.name, s.category); };

  const quote = data?.kind === 'quote' ? data : null;
  // History follows each fresh quote (not a realm / league switch on its own).
  const histRun = useRef(hist.run);
  histRun.current = hist.run;
  const quoteId = quote?.id;
  useEffect(() => { if (quoteId) histRun.current({ id: quoteId }); }, [quoteId, data]);

  return (
    <div className="ec-pane">
      <div className="tb-card">
        <div className="tb-row ec-search-row">
          <div className="ec-search">
            <input className="tb-input" value={q} placeholder={t('通貨／預兆／精髓／傳奇名稱（中英皆可）', 'Currency / omen / essence / unique name')}
              onChange={e => { skipSuggest.current = false; setQ(e.target.value); }} onFocus={() => sugs.length && setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)}
              onKeyDown={e => { if (e.key === 'Enter') lookup(q); if (e.key === 'Escape') setOpen(false); }} />
            {open && sugs.length > 0 && (
              <ul className="ec-suggest" role="listbox">
                {sugs.map(s => (
                  <li key={`${s.category}:${s.id}`} role="option" aria-selected={false} onMouseDown={e => { e.preventDefault(); pick(s); }}>
                    <Icon name={s.name} base={s.baseType} scale={0.4} />
                    <span className="ec-suggest-name">{nm(s.name)}{getLang() !== 'en' && nm(s.name) !== s.name && <small> {s.name}</small>}</span>
                    <span className="ec-suggest-cat">{CAT_LABEL(s.category)}</span>
                    <Cur v={s.exalted} />
                  </li>
                ))}
              </ul>
            )}
          </div>
          <select className="tb-input" value={cat} onChange={e => setCat(e.target.value)}>
            {PRICE_CATS.map(([v, zh, en]) => <option key={v} value={v}>{t(zh, en)}</option>)}
          </select>
          <button className="primary ec-run" disabled={!q.trim() || r.loading} onClick={() => lookup(q)}>{t('查價', 'Look up')}</button>
          <button className="ec-btn" disabled={r.loading} onClick={() => { hist.clear(); r.run({ query: 'rates' }); }}>{t('只看匯率', 'Rates only')}</button>
        </div>
        <div className="tb-row ec-examples">
          {EXAMPLE_QUERIES.map(([en, zh]) => (
            <span key={en} className="tb-pill" onClick={() => { skipSuggest.current = true; setQ(getLang() === 'en' ? en : zh); lookup(en); }}>
              <Icon name={en} scale={0.32} />{getLang() === 'en' ? en : zh}
            </span>
          ))}
        </div>
        <Net />
      </div>

      {rates && (
        <div className="ec-rates">
          <span className="ec-rate"><Icon name="Divine Orb" scale={0.45} />1 {t('神聖石', 'Divine')} = <Cur v={rates.divineExalted} keep /></span>
          <span className="ec-rate"><Icon name="Chaos Orb" scale={0.45} />1 {t('混沌石', 'Chaos')} = <Cur v={rates.chaosExalted} keep /></span>
          {rates.chaosExalted > 0 && <span className="ec-rate">1 {t('神聖石', 'Divine')} = <Cur v={rates.divineExalted / rates.chaosExalted} unit="chaos" keep /></span>}
          {rates.league && <span className="ec-faint">{rates.league}</span>}
        </div>
      )}

      <Status loading={r.loading} error={r.error} />

      {quote && (
        <div className="tb-card ec-quote">
          <div className="ec-quote-head">
            <Icon name={quote.name} base={quote.baseType} scale={1} />
            <div className="ec-quote-name">
              <h4>{nm(quote.name)}</h4>
              {getLang() !== 'en' && nm(quote.name) !== quote.name && <span className="ec-faint">{quote.name}</span>}
              <span className="tb-row"><span className="tb-pill">{CAT_LABEL(quote.category)}</span><span className="ec-faint">{quote.league}</span></span>
            </div>
          </div>
          <div className="ec-stats">
            <Stat k={t('崇高石', 'Exalted')} cls="gold"><Cur v={quote.exalted} scale={0.55} keep /></Stat>
            <Stat k={t('神聖石', 'Divine')}><Cur v={quote.divine ?? (quote.referenceRates.divineExalted > 0 ? quote.exalted / quote.referenceRates.divineExalted : null)} unit="div" scale={0.55} keep /></Stat>
            {quote.chaos != null && <Stat k={t('混沌石', 'Chaos')}><Cur v={quote.chaos} unit="chaos" scale={0.55} keep /></Stat>}
            <Stat k={t('7 日變化', '7-day change')}><Chg v={quote.change7dPct} /></Stat>
            <Stat k={t('掛單量（換算{u}）', 'Listed volume (in {u})', { u: cur.word })} sub={t('掛單深度估計，非成交量', 'listing-depth estimate, not traded volume')}>
              {quote.volumePrimary != null ? <Cur v={quote.volumePrimary} unit="div" scale={0.55} /> : '—'}
            </Stat>
          </div>
          <div className="ec-hist">
            <span className="ec-stat-k">{t('近期走勢', 'Recent trend')}</span>
            {hist.data ? <Sparkline points={hist.data} /> : <Status loading={hist.loading} error={hist.error} what={t('載入歷史價格…', 'Loading history…')} />}
          </div>
        </div>
      )}
      {!data && !r.loading && !r.error && <p className="tb-empty">{t('輸入名稱後按「查價」，或點上面的範例。', 'Type a name and press "Look up", or click an example above.')}</p>}
    </div>
  );
}

// ---------- 2. 市場掃描 ----------

const KIND: Record<OppKind, [string, string, string]> = {
  high_volume_mover: ['高流動波動', 'Liquid mover', 'gold'], cross_source_spread: ['跨來源價差', 'Cross-source spread', 'gold'],
  chanceable_unique: ['可用機會石', 'Chanceable unique', 'good'], high_value_meta: ['熱門高價傳奇', 'Meta chase unique', ''],
};

function ScanPane({ ctx }: { ctx: Ctx }) {
  const [cat, setCat] = useState('');
  const cur = useCurrency();
  const [minVol, setMinVol] = useState('');
  const r = useRun<ScanResult>('econ.scan', ctx);
  const d = r.data;
  return (
    <div className="ec-pane">
      <div className="tb-card">
        <div className="tb-row ec-inputs">
          <label className="ec-field">{t('分類', 'Category')}
            <select className="tb-input" value={cat} onChange={e => setCat(e.target.value)}>
              {PRICE_CATS.map(([v, zh, en]) => <option key={v} value={v}>{t(zh, en)}</option>)}
            </select>
          </label>
          <label className="ec-field">{t('最低掛單量（{u}）', 'Min. volume ({u})', { u: cur.word })}
            <input className="tb-input ec-num" type="text" inputMode="decimal" min={0} value={minVol} onChange={e => setMinVol(e.target.value)} placeholder={amt(cur.show(5, 'div'))} />
          </label>
          <button className="primary ec-run" disabled={r.loading} onClick={() => r.run({ category: cat || undefined, minVolumeDivine: num(minVol) != null ? cur.toUnit(num(minVol)!, 'div') : 5, limit: 40 })}>{t('掃描市場', 'Scan market')}</button>
        </div>
        <p className="ec-faint">{t('找出 7 日波動 ±10% 以上的高流動商品，以及可用機會石轉出、或流通量高的高價傳奇。', 'Finds liquid items that moved ±10% or more in 7 days, plus chanceable and liquid high-value uniques.')}</p>
        <Net />
      </div>
      <Status loading={r.loading} error={r.error} />
      {d && (
        <div className="tb-card">
          <div className="ec-head">
            <h4>{t('{n} 筆機會', '{n} opportunities', { n: d.count })}</h4>
            <span className="ec-faint">{d.league} · 1 {t('神聖石', 'Divine')} = <Cur v={d.divineExalted} keep /></span>
          </div>
          {d.opportunities.length === 0 ? <p className="tb-empty">{t('目前沒有符合條件的項目；試著降低最低掛單量。', 'Nothing matches right now; try a lower minimum volume.')}</p> : (
            <div className="ec-table-wrap">
              <table className="ec-table">
                <thead><tr>
                  <th>{t('物品', 'Item')}</th><th>{t('類型', 'Type')}</th><th className="n">{t('價格', 'Price')}</th>
                  <th className="n">{t('掛單量', 'Volume')}</th><th className="n">{t('7 日', '7d')}</th><th>{t('說明', 'Why')}</th>
                </tr></thead>
                <tbody>
                  {d.opportunities.map(o => (
                    <tr key={`${o.kind}:${o.id}`}>
                      <td><span className="ec-item"><Icon name={o.name} base={o.baseType} scale={0.45} /><span>{nm(o.name)}<br /><small className="ec-faint">{CAT_LABEL(o.category)}</small></span></span></td>
                      <td><span className={`tb-pill ${KIND[o.kind][2]}`}>{t(KIND[o.kind][0], KIND[o.kind][1])}</span></td>
                      <td className="n"><Cur v={o.exalted} /></td>
                      <td className="n">{o.volumeDivine != null ? <Cur v={o.volumeDivine} unit="div" /> : '—'}</td>
                      <td className="n"><Chg v={o.change7dPct} /></td>
                      <td className="ec-why">{bi(o.rationale)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
      {!d && !r.loading && !r.error && <p className="tb-empty">{t('選擇分類後按「掃描市場」。', 'Pick a category and press "Scan market".')}</p>}
    </div>
  );
}

// ---------- 3. 首領期望值 ----------

const BOSSES: Array<[string, string, string]> = [
  ['', '全部首領', 'All encounters'],
  ['arbiter_of_ash', '灰燼仲裁者', 'Arbiter of Ash'], ['xesht_breach', '賽西特（裂痕）', 'Xesht (Breach)'], ['simulacrum_kosis', '幻像（寇西斯）', 'Simulacrum (Kosis)'],
  ['king_in_the_mists', '迷霧之王', 'The King in the Mists'], ['olroth_expedition', '歐洛斯（探險）', 'Olroth (Expedition)'],
  ['sekhema_zarokh', '時光者札洛克', 'Zarokh, the Temporal'], ['trial_of_chaos', '試煉大師（混沌試煉）', 'The Trialmaster'],
];
const VARIANCE: Record<string, [string, string, string]> = {
  low: ['低變異', 'Low variance', 'good'], medium: ['中變異', 'Medium variance', 'gold'], high: ['高變異', 'High variance', 'bad'],
};
function Variance({ v }: { v: string }) {
  const x = VARIANCE[v];
  return <span className={`tb-pill ${x?.[2] ?? ''}`}>{x ? t(x[0], x[1]) : v}</span>;
}

function BossPane({ ctx }: { ctx: Ctx }) {
  const [enc, setEnc] = useState('');
  const r = useRun<BossResult>('econ.boss', ctx);
  const d = r.data;
  return (
    <div className="ec-pane">
      <div className="tb-card">
        <div className="tb-row ec-inputs">
          <label className="ec-field">{t('首領', 'Encounter')}
            <select className="tb-input" value={enc} onChange={e => setEnc(e.target.value)}>
              {BOSSES.map(([v, zh, en]) => <option key={v} value={v}>{t(zh, en)}</option>)}
            </select>
          </label>
          <button className="primary ec-run" disabled={r.loading} onClick={() => r.run({ encounter: enc || undefined })}>{t('計算期望值', 'Compute EV')}</button>
        </div>
        <p className="ec-faint">{t('入場成本與追求掉落都以目前市價計；掉落價格是底價，不含機率加權，實際收益依掉落率而定。', 'Entry cost and chase drops use current market prices; drop prices are floor prices with no drop-rate weighting — actual returns depend on drop rates.')}</p>
        <Net />
      </div>
      <Status loading={r.loading} error={r.error} />
      {d && (
        <>
          <p className="ec-faint">{d.league} · 1 {t('神聖石', 'Divine')} = <Cur v={d.divineExalted} keep /></p>
          <div className="ec-grid">
            {d.encounters.map(e => {
              const net = e.topStandardDropDivine != null && e.entryCostDivine != null ? e.topStandardDropDivine - e.entryCostDivine : null;
              return (
                <div key={e.id} className="tb-card ec-boss">
                  <div className="ec-head">
                    <h4>{bi(e.name)}</h4>
                    <Variance v={e.variance} />
                  </div>
                  <div className="ec-sub">{t('入場', 'Entry')}</div>
                  <ul className="ec-list">
                    {e.entryTickets.map(tk => (
                      <li key={tk.name}><Icon name={tk.name} scale={0.4} /><span className="ec-grow">{nm(tk.name, tk.nameZh)} × {tk.quantity}</span>{tk.unitExalted != null ? <Cur v={tk.unitExalted} /> : <span className="ec-faint">{t('無報價', 'no quote')}</span>}</li>
                    ))}
                  </ul>
                  <div className="ec-sub">{t('追求掉落（底價）', 'Chase drops (floor)')}</div>
                  <ul className="ec-list">
                    {e.chaseDrops.map(dr => (
                      <li key={dr.name} title={bi(dr.pricingNote)}>
                        <Icon name={dr.name} scale={0.4} />
                        <span className="ec-grow">{nm(dr.name, dr.nameZh)}{dr.isVariableRoll && <span className="tb-pill gold ec-tag">{t('詞綴浮動', 'variable roll')}</span>}</span>
                        {dr.divine != null ? <Cur v={dr.divine} unit="div" /> : <span className="ec-faint">{t('無報價', 'no quote')}</span>}
                      </li>
                    ))}
                  </ul>
                  <div className="ec-stats">
                    <Stat k={t('入場成本', 'Entry cost')} >{e.entryCostDivine != null ? <Cur v={e.entryCostDivine} unit="div" /> : '—'}</Stat>
                    <Stat k={t('最高掉落 − 入場', 'Top drop − entry')} cls={net == null ? '' : net >= 0 ? 'pos' : 'neg'} sub={t('非機率加權', 'not drop-weighted')}>{net != null ? <Cur v={net} unit="div" /> : '—'}</Stat>
                    <Stat k={t('大獎／門票倍數', 'Jackpot / ticket')}>{e.jackpotToTicketRatio != null ? `×${e.jackpotToTicketRatio}` : '—'}</Stat>
                  </div>
                  <p className="ec-tip">{bi(e.strategyTip)}</p>
                </div>
              );
            })}
          </div>
        </>
      )}
      {!d && !r.loading && !r.error && <p className="tb-empty">{t('選擇首領（或全部）後按「計算期望值」。', 'Pick an encounter (or all) and press "Compute EV".')}</p>}
    </div>
  );
}

// ---------- 4. 刷圖策略 ----------

const STAGES: Array<[Stage, string, string]> = [['day1', '開季首日', 'Day 1'], ['early', '賽季初期', 'Early league'], ['mid', '賽季中期', 'Mid league'], ['endgame', '終局', 'Endgame']];
const FOCUSES: Array<[Focus, string, string]> = [['balanced', '平衡', 'Balanced'], ['steady', '穩定收入', 'Steady income'], ['jackpot', '拚大獎', 'Jackpot'], ['speed', '速度', 'Speed']];
const stageLabel = (s: Stage) => { const x = STAGES.find(y => y[0] === s); return x ? t(x[1], x[2]) : s; };

/** PoB output -> the numbers the farming scorer reads. */
function farmStats(b: ToolboxBuild): Record<string, unknown> {
  const s = b.stats ?? {};
  const pick = (...keys: string[]) => { for (const k of keys) { const v = s[k]; if (typeof v === 'number' && Number.isFinite(v) && v > 0) return v; } return 0; };
  return {
    effectiveDps: pick('CombinedDPS', 'TotalDPS', 'FullDPS'), totalEhp: pick('TotalEHP'), physMaxHit: pick('PhysicalMaximumHitTaken'),
    life: pick('Life'), energyShield: pick('EnergyShield'), lifeUnreserved: pick('LifeUnreserved', 'Life'),
    movementSpeedMod: pick('EffectiveMovementSpeedMod') || 1,
    // Only when it is obvious (the keystone); otherwise the scorer assumes not immune.
    chaosImmune: (b.keystones ?? []).some(k => /chaos inoculation/i.test(k)),
    className: b.className ?? null, ascendancyName: b.ascendancyName ?? null,
  };
}

function FarmPane({ ctx, build }: { ctx: Ctx; build?: ToolboxBuild }) {
  const [stage, setStage] = useState<Stage>('early');
  const [focus, setFocus] = useState<Focus>('balanced');
  const [budget, setBudget] = useState('');
  const cur = useCurrency();
  const hasBuild = !!build && Object.keys(build.stats ?? {}).length > 0;
  const [useBuild, setUseBuild] = useState(true);
  const r = useRun<FarmResult>('econ.farming', ctx);
  const d = r.data;
  const go = () => {
    const b = num(budget);
    r.run({ stage, focus, budget: b ? cur.toUnit(b) : undefined, buildStats: hasBuild && useBuild && build ? farmStats(build) : undefined });
  };
  return (
    <div className="ec-pane">
      <div className="tb-card">
        <div className="tb-row ec-inputs">
          <label className="ec-field">{t('賽季階段', 'League stage')}
            <select className="tb-input" value={stage} onChange={e => setStage(e.target.value as Stage)}>
              {STAGES.map(([v, zh, en]) => <option key={v} value={v}>{t(zh, en)}</option>)}
            </select>
          </label>
          <label className="ec-field">{t('偏好', 'Focus')}
            <select className="tb-input" value={focus} onChange={e => setFocus(e.target.value as Focus)}>
              {FOCUSES.map(([v, zh, en]) => <option key={v} value={v}>{t(zh, en)}</option>)}
            </select>
          </label>
          <label className="ec-field">{t('預算（選填）', 'Budget (optional)')}
            <span className="tb-row ec-tight">
              <input className="tb-input ec-num" type="text" inputMode="decimal" min={0} value={budget} onChange={e => setBudget(e.target.value)} placeholder={t('例：500', 'e.g. 500')} />
              <span className="ec-faint">{cur.word}</span>
            </span>
          </label>
          {hasBuild && (
            <label className="ec-check"><input type="checkbox" checked={useBuild} onChange={e => setUseBuild(e.target.checked)} />{t('依目前配裝', 'Use current build')}</label>
          )}
          <button className="primary ec-run" disabled={r.loading} onClick={go}>{t('排出策略', 'Rank strategies')}</button>
        </div>
        {hasBuild && useBuild && build && (
          <p className="ec-faint">{t('會把配裝的 DPS、有效生命、物理最大承受、生命／能量護盾與移動速度一起納入評分。', 'Scores in the build\'s DPS, EHP, physical max hit, life / energy shield and movement speed.')}
            {' '}{[build.ascendancyName || build.className, build.mainSkill].filter(Boolean).join(' · ')}</p>
        )}
        <Net />
      </div>
      <Status loading={r.loading} error={r.error} />
      {d && (
        <>
          <p className="ec-faint">
            {t('版本 {p} · {l} · {s} · 1 神聖石 = {d} 崇高石', 'Patch {p} · {l} · {s} · 1 Divine = {d} Exalted', { p: d.patch, l: d.league, s: stageLabel(d.stage), d: amt(d.divineExalted) })}
            {d.budgetExalted != null && <> · {t('預算', 'budget')} <Cur v={d.budgetExalted} /></>}
          </p>
          {d.buildProfile && (
            <div className="ec-stats">
              <Stat k="DPS">{amt(d.buildProfile.effectiveDps)}</Stat>
              <Stat k={t('有效生命', 'EHP')}>{amt(d.buildProfile.totalEhp)}</Stat>
              <Stat k={t('物理最大承受', 'Phys max hit')}>{amt(d.buildProfile.physMaxHit)}</Stat>
              <Stat k={t('移動速度', 'Move speed')}>{`${d.buildProfile.movementSpeedMod.toFixed(2)}x`}</Stat>
            </div>
          )}
          {d.strategies.map(s => (
            <div key={s.id} className="tb-card ec-strat">
              <div className="ec-head">
                <span className="ec-rank">{s.rank}</span>
                <div className="ec-grow">
                  <h4>{bi(s.name)}</h4>
                  <span className="tb-row ec-tags">
                    <span className="tb-pill gold">{t('總分 {n}', 'Score {n}', { n: s.score })}</span>
                    <span className="tb-pill">{t('市場 {n}', 'Market {n}', { n: s.marketScore })}</span>
                    {s.buildFitScore != null && <span className={`tb-pill ${s.buildFitScore >= 60 ? 'good' : s.buildFitScore < 40 ? 'bad' : ''}`}>{t('配裝契合 {n}', 'Build fit {n}', { n: s.buildFitScore })}</span>}
                    <Variance v={s.variance} />
                    {s.recommendedStages.map(st => <span key={st} className="tb-pill">{stageLabel(st)}</span>)}
                  </span>
                </div>
              </div>
              <div className="ec-stats">
                <Stat k={t('投入成本估計', 'Est. input cost')} >
                  {s.estimatedInputCostDivine != null ? <Cur v={s.estimatedInputCostDivine} unit="div" /> : '—'}
                </Stat>
                <Stat k={t('主要產出', 'Top payout')} sub={s.topPayoutItem ? nm(s.topPayoutItem) : undefined}>{s.topPayoutDivine != null ? <Cur v={s.topPayoutDivine} unit="div" /> : '—'}</Stat>
                <Stat k={t('相關市場', 'Market depth')} sub={t('{a} 項有流動性／{b} 項有報價', '{a} liquid / {b} priced', { a: s.marketSummary.liquidCount, b: s.marketSummary.pricedCount })}>
                  <Cur v={s.marketSummary.totalVolumeDivine} unit="div" />
                </Stat>
                <Stat k={t('7 日趨勢', '7-day trend')}><Chg v={s.marketSummary.volumeWeightedChange7dPct} /></Stat>
              </div>
              <dl className="ec-dl">
                <dt>{t('異界大師', 'Atlas master')}</dt><dd>{s.atlasMaster}{s.atlasMasterNodes.length > 0 && <span className="ec-faint"> · {s.atlasMasterNodes.join(t('、', ', '))}</span>}</dd>
                <dt>{t('石板', 'Tablets')}</dt><dd>{bi(s.tabletSetup)}</dd>
                <dt>{t('換界石', 'Waystones')}</dt><dd>{bi(s.waystoneTierPlan)}</dd>
                <dt>{t('物品稀有度', 'Item rarity')}</dt><dd>{bi(s.iirGuidance)}</dd>
                <dt>{t('參考打法', 'Archetype')}</dt><dd>{bi(s.creatorArchetype)}</dd>
              </dl>
              {(s.inputItems.length > 0 || s.headlinePayouts.length > 0) && (
                <div className="ec-cols">
                  {s.inputItems.length > 0 && <div><div className="ec-sub">{t('入場／投入', 'Inputs')}</div><RowList rows={s.inputItems} /></div>}
                  {s.headlinePayouts.length > 0 && <div><div className="ec-sub">{t('主要產出', 'Headline payouts')}</div><RowList rows={s.headlinePayouts} /></div>}
                </div>
              )}
              {s.fitReasons.length > 0 && <Notes list={s.fitReasons} />}
              <Notes list={s.buildWarnings} warn />
              <details className="ec-details">
                <summary>{t('執行步驟', 'Steps')}</summary>
                <ol>{s.executionSteps.map((x, i) => <li key={i}>{bi(x)}</li>)}</ol>
              </details>
            </div>
          ))}
          <div className="tb-card"><h4>{t('通用原則', 'General rules')}</h4><Notes list={d.globalRules} /></div>
        </>
      )}
      {!d && !r.loading && !r.error && <p className="tb-empty">{t('選擇階段與偏好後按「排出策略」。', 'Pick a stage and focus, then press "Rank strategies".')}</p>}
    </div>
  );
}
function RowList({ rows }: { rows: MarketRow[] }) {
  return (
    <ul className="ec-list">
      {rows.map(x => <li key={x.id}><Icon name={x.name} scale={0.4} /><span className="ec-grow">{nm(x.name)}</span><Cur v={x.divine} unit="div" /></li>)}
    </ul>
  );
}

// ---------- 5. 套利搬磚 ----------

const MECH: Record<Mechanism, [string, string]> = {
  order_book_spread: ['掛單價差', 'Order-book spread'], triangular_cycle: ['三角循環', 'Triangular cycle'], cross_denomination: ['跨幣別', 'Cross-denomination'],
  deterministic_conversion: ['固定兌換', 'Deterministic conversion'], fragment_set_assembly: ['碎片組套', 'Fragment set assembly'],
};
const mech = (m: Mechanism) => (MECH[m] ? t(MECH[m][0], MECH[m][1]) : m);

function ArbPane({ ctx }: { ctx: Ctx }) {
  const [mode, setMode] = useState<'scan' | 'ladder'>('scan');
  const [budget, setBudget] = useState('');
  const [goldCap, setGoldCap] = useState('');
  const [minRoi, setMinRoi] = useState('5');
  const [live, setLive] = useState(false);
  const cur = useCurrency();
  const [start, setStart] = useState('');
  const [goldBudget, setGoldBudget] = useState('80000');
  const [target, setTarget] = useState('');
  const r = useRun<ArbResult>('econ.arbitrage', ctx);
  const d = r.data;
  const go = () => {
    if (mode === 'scan') r.run({ budget: num(budget) ? cur.toUnit(num(budget)!) : undefined, gold: num(goldCap), minRoiPct: num(minRoi), liveBooks: live });
    else r.run({ startingExalted: num(start) ? cur.toUnit(num(start)!) : 250, goldBudget: num(goldBudget) ?? 80000, targetDivine: num(target) ? cur.toUnit(num(target)!, 'div') : 50 });
  };
  return (
    <div className="ec-pane">
      <div className="tb-card">
        <div className="tb-subtabs ec-mode">
          <button className={mode === 'scan' ? 'active' : ''} onClick={() => setMode('scan')}>{t('套利掃描', 'Arbitrage scan')}</button>
          <button className={mode === 'ladder' ? 'active' : ''} onClick={() => setMode('ladder')}>{t('滾雪球', 'Compounding ladder')}</button>
        </div>
        {mode === 'scan' ? (
          <div className="tb-row ec-inputs">
            <label className="ec-field">{t('資金（{u}，選填）', 'Capital ({u}, optional)', { u: cur.word })}
              <input className="tb-input ec-num-w" type="text" inputMode="decimal" min={0} value={budget} onChange={e => setBudget(e.target.value)} placeholder={t('不限', 'any')} />
            </label>
            <label className="ec-field">{t('每輪金幣上限（選填）', 'Gold per cycle (optional)')}
              <input className="tb-input ec-num-w" type="text" inputMode="decimal" min={0} value={goldCap} onChange={e => setGoldCap(e.target.value)} placeholder={t('不限', 'any')} />
            </label>
            <label className="ec-field">{t('最低報酬率 %', 'Min. ROI %')}
              <input className="tb-input ec-num" type="text" inputMode="decimal" min={0} value={minRoi} onChange={e => setMinRoi(e.target.value)} />
            </label>
            <label className="ec-check"><input type="checkbox" checked={live} onChange={e => setLive(e.target.checked)} />{t('讀取即時掛單（官方交易網站）', 'Live order books (trade site)')}</label>
            <button className="primary ec-run" disabled={r.loading} onClick={go}>{t('掃描套利', 'Scan')}</button>
          </div>
        ) : (
          <div className="tb-row ec-inputs">
            <label className="ec-field">{t('起始本金（{u}）', 'Starting bankroll ({u})', { u: cur.word })}
              <input className="tb-input ec-num-w" type="text" inputMode="decimal" min={0} value={start} onChange={e => setStart(e.target.value)} placeholder={amt(cur.show(250))} />
            </label>
            <label className="ec-field">{t('金幣預算', 'Gold budget')}
              <input className="tb-input ec-num-w" type="text" inputMode="decimal" min={0} value={goldBudget} onChange={e => setGoldBudget(e.target.value)} />
            </label>
            <label className="ec-field">{t('目標金額（{u}）', 'Target ({u})', { u: cur.word })}
              <input className="tb-input ec-num-w" type="text" inputMode="decimal" min={0} value={target} onChange={e => setTarget(e.target.value)} placeholder={amt(cur.show(50, 'div'))} />
            </label>
            <button className="primary ec-run" disabled={r.loading} onClick={go}>{t('排出階梯', 'Build ladder')}</button>
          </div>
        )}
        <p className="ec-faint">{mode === 'scan'
          ? t('在市集（通貨交換）中找出扣除金幣手續費後仍有估計利潤的買賣路線。', 'Finds Currency Exchange routes with an estimated profit after gold fees.')
          : t('用有限的金幣，從小額本金一步步換到目標金額的估計路線；利潤為估計值，實際成交價會變動。', 'Estimated route that grows a small bankroll toward a target within a gold budget; profits are estimates and fills will vary.')}</p>
        <Net trade={mode === 'scan' && live} />
      </div>
      <Status loading={r.loading} error={r.error} what={mode === 'scan' && live ? t('讀取掛單中（受速率限制，可能需要一些時間）…', 'Reading order books (rate limited, may take a while)…') : undefined} />
      {d?.kind === 'scan' && <ArbScanView d={d} />}
      {d?.kind === 'ladder' && <LadderView d={d} />}
      {!d && !r.loading && !r.error && <p className="tb-empty">{mode === 'scan' ? t('設定條件後按「掃描套利」。', 'Set your limits and press "Scan".') : t('設定本金、金幣與目標後按「排出階梯」。', 'Set bankroll, gold and target, then press "Build ladder".')}</p>}
    </div>
  );
}

function ArbScanView({ d }: { d: ArbScan }) {
  return (
    <>
      <p className="ec-faint">{d.league} · 1 {t('神聖石', 'Divine')} = <Cur v={d.divineExalted} keep /> · 1 {t('混沌石', 'Chaos')} = <Cur v={d.chaosExalted} keep /></p>
      {d.opportunities.length === 0 && <p className="tb-empty">{t('目前沒有超過門檻的路線。', 'No routes above the threshold right now.')}</p>}
      <div className="ec-grid">
        {d.opportunities.map(o => (
          <div key={o.id} className="tb-card ec-arb">
            <div className="ec-head">
              <span className="ec-pair">{o.inputs.slice(0, 2).map(n => <Icon key={n} name={n} scale={0.45} />)}<span className="ec-arrow">→</span>{o.outputs.slice(0, 2).map(n => <Icon key={n} name={n} scale={0.45} />)}</span>
              <h4 className="ec-grow">{bi(o.title)}</h4>
            </div>
            <span className="tb-row ec-tags">
              <span className="tb-pill gold">{mech(o.mechanism)}</span>
              {o.isDeterministic && <span className="tb-pill good">{t('固定結果', 'Deterministic')}</span>}
              {o.executableInHideout && <span className="tb-pill">{t('藏身處可完成', 'Hideout-only')}</span>}
            </span>
            <div className="ec-stats">
              <Stat k={t('估計利潤／輪', 'Est. profit / cycle')} cls={o.grossProfitExalted >= 0 ? 'pos' : 'neg'}><Cur v={o.grossProfitExalted} /></Stat>
              <Stat k={t('報酬率', 'ROI')} cls="gold">{pct(o.roiPct, false)}</Stat>
              <Stat k={t('投入', 'Input')}><Cur v={o.inputCostExalted} /></Stat>
              <Stat k={t('金幣／輪', 'Gold / cycle')}><Cur v={o.goldPerCycleEst} unit="gold" /></Stat>
              <Stat k={t('每 1 萬金幣利潤', 'Profit / 10k gold')}><Cur v={o.profitExPer10kGold} /></Stat>
              <Stat k={t('最薄一腿掛單量', 'Thinnest leg volume')}><Cur v={o.minLegVolumeDivine} unit="div" /></Stat>
            </div>
            <ol className="ec-steps">{o.steps.map((s, i) => <li key={i}>{bi(s)}</li>)}</ol>
            <Notes list={o.riskNotes} warn />
          </div>
        ))}
      </div>
      {d.orderBooks.length > 0 && (
        <div className="tb-card">
          <h4>{t('即時掛單', 'Live order books')}</h4>
          <div className="ec-table-wrap">
            <table className="ec-table">
              <thead><tr><th>{t('交易對', 'Pair')}</th><th className="n">{t('最佳買價', 'Best bid')}</th><th className="n">{t('最佳賣價', 'Best ask')}</th><th className="n">{t('價差', 'Spread')}</th><th className="n">{t('直接吃單利潤', 'Taker profit')}</th><th>{t('註記', 'Flags')}</th></tr></thead>
              <tbody>
                {d.orderBooks.map(b => (
                  <tr key={b.pair}>
                    <td><span className="ec-item"><Icon name={b.baseCurrency} scale={0.35} />{nm(b.baseCurrency)} / {nm(b.quoteCurrency)}</span></td>
                    <td className="n">{amt(b.bestBidQuotePerBase)} <small className="ec-faint">×{b.bidStock}</small></td>
                    <td className="n">{amt(b.bestAskQuotePerBase)} <small className="ec-faint">×{b.askStock}</small></td>
                    <td className="n">{pct(b.makerSpreadPct, false)}</td>
                    <td className="n">{b.crossedTakerProfitPct != null ? pct(b.crossedTakerProfitPct) : '—'}</td>
                    <td className="ec-faint">{b.flags.join(', ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {d.trapWarnings.length > 0 && (
        <div className="tb-card">
          <h4>{t('看起來有賺、其實沒有', 'Apparent spreads that are not real')}</h4>
          <ul className="ec-warnings">
            {d.trapWarnings.map((w, i) => (
              <li key={i}><b>{w.itemOrPair}</b>{w.naiveApparentSpreadPct != null && ` · ${t('表面', 'apparent')} ${pct(w.naiveApparentSpreadPct)}`}{w.trueExecutableSpreadPct != null && ` → ${t('實際', 'real')} ${pct(w.trueExecutableSpreadPct)}`} — {bi(w.explanation)}</li>
            ))}
          </ul>
        </div>
      )}
      {d.executionRules.length > 0 && <div className="tb-card"><h4>{t('執行原則', 'Execution rules')}</h4><Notes list={d.executionRules} /></div>}
    </>
  );
}

function LadderView({ d }: { d: Ladder }) {
  const progress = d.targetDivine > 0 ? Math.min(1, d.finalBankrollDivine / d.targetDivine) : 0;
  return (
    <>
      <div className="tb-card">
        <div className="ec-head">
          <h4>{t('滾雪球階梯', 'Compounding ladder')}</h4>
          <span className={`tb-pill ${d.targetReached ? 'good' : 'gold'}`}>{d.targetReached ? t('估計可達標', 'Target reached (est.)') : t('金幣不足以達標', 'Gold runs out first')}</span>
          <span className="ec-faint">{d.league}</span>
        </div>
        <div className="ec-stats">
          <Stat k={t('起始', 'Start')}><Cur v={d.startingExalted} /></Stat>
          <Stat k={t('估計結束', 'Est. end')} cls="gold"><Cur v={d.finalBankrollDivine} unit="div" /></Stat>
          <Stat k={t('估計利潤', 'Est. profit')} cls={d.totalProfitExalted >= 0 ? 'pos' : 'neg'}><Cur v={d.totalProfitDivine} unit="div" /></Stat>
          <Stat k={t('金幣花費', 'Gold spent')} sub={t('剩 {n}', '{n} left', { n: gold(d.remainingGold) })}><Cur v={d.totalGoldSpent} unit="gold" /></Stat>
          {!d.targetReached && d.estimatedExtraGoldNeeded > 0 && <Stat k={t('還需金幣（估計）', 'Extra gold needed (est.)')} cls="neg"><Cur v={d.estimatedExtraGoldNeeded} unit="gold" /></Stat>}
        </div>
        <div className="ec-progress" title={`${Math.round(progress * 100)}%`}>
          <span style={{ width: `${progress * 100}%` }} />
          <small>{t('目標', 'Target')} <Cur v={d.targetDivine} unit="div" /></small>
        </div>
      </div>
      {d.rungs.length === 0 && <p className="tb-empty">{t('找不到可用的路線。', 'No usable routes found.')}</p>}
      <ol className="ec-ladder">
        {d.rungs.map(g => (
          <li key={g.rungIndex} className="tb-card">
            <div className="ec-head">
              <span className="ec-rank">{g.rungIndex}</span>
              <h4 className="ec-grow">{bi(g.title)}</h4>
              <span className="tb-pill gold">{mech(g.mechanism)}</span>
              {g.isDeterministic && <span className="tb-pill good">{t('固定結果', 'Deterministic')}</span>}
            </div>
            <div className="ec-stats">
              <Stat k={t('本金', 'Bankroll')} sub={<>→ <Cur v={g.endingBankrollExalted} /></>}><Cur v={g.startingBankrollExalted} /></Stat>
              <Stat k={t('次數', 'Cycles')}>{g.cyclesExecuted.toLocaleString()}</Stat>
              <Stat k={t('每次利潤', 'Profit / unit')}><Cur v={g.unitProfitExalted} /></Stat>
              <Stat k={t('金幣花費', 'Gold spent')} sub={t('剩 {n}', '{n} left', { n: gold(g.remainingGoldAfterRung) })}><Cur v={g.goldSpentOnRung} unit="gold" /></Stat>
              <Stat k={t('每 1 萬金幣利潤', 'Profit / 10k gold')}><Cur v={g.profitExPer10kGold} /></Stat>
            </div>
            <p className="ec-tip">{bi(g.rationale)}</p>
            {g.steps.length > 0 && <ol className="ec-steps">{g.steps.map((s, i) => <li key={i}>{bi(s)}</li>)}</ol>}
          </li>
        ))}
      </ol>
      {d.skippedHighCapitalOrGoldPlays.length > 0 && <div className="tb-card"><h4>{t('略過的路線', 'Skipped routes')}</h4><Notes list={d.skippedHighCapitalOrGoldPlays} /></div>}
      {d.strategyNotes.length > 0 && <div className="tb-card"><h4>{t('說明', 'Notes')}</h4><Notes list={d.strategyNotes} /></div>}
    </>
  );
}

// ---------- 6. 物品估價 ----------

const RARITY: Record<string, [string, string]> = {
  normal: ['普通', 'Normal'], magic: ['魔法', 'Magic'], rare: ['稀有', 'Rare'], unique: ['傳奇', 'Unique'], gem: ['寶石', 'Gem'], currency: ['通貨', 'Currency'], quest: ['任務', 'Quest'],
};
const rarity = (r: string) => (RARITY[r] ? t(RARITY[r][0], RARITY[r][1]) : r);
function basisLabel(b: string): string {
  if (b === 'securable_median') return t('即時購買掛單中位數', 'Instant-buyout median');
  if (b === 'securable_single') return t('單筆即時購買掛單', 'Single instant-buyout listing');
  if (b === 'whisper_iqr_mean') return t('私訊掛單中段平均', 'Whisper listings (IQR mean)');
  if (b.startsWith('economy:')) return t('通貨市價（poe2scout）', 'Market price (poe2scout)');
  return t('資料不足', 'Not enough data');
}

function ParsedView({ p }: { p: ParsedItem }) {
  const title = p.rarity === 'unique' && p.name ? p.name : p.baseType;
  return (
    <div className="tb-card ec-parsed">
      <div className="ec-quote-head">
        <Icon name={title} base={p.baseType} scale={0.8} />
        <div className="ec-quote-name">
          <h4 className={`ec-r-${p.rarity}`}>{p.rarity === 'unique' && p.name ? nm(p.name) : p.name ? `${p.name}，${nm(p.baseType)}` : nm(p.baseType)}</h4>
          <span className="tb-row ec-tags">
            <span className="tb-pill">{rarity(p.rarity)}</span>
            {p.itemClass && <span className="tb-pill">{p.itemClass}</span>}
            {p.itemLevel != null && <span className="tb-pill">{t('物等 {n}', 'ilvl {n}', { n: p.itemLevel })}</span>}
            {p.quality > 0 && <span className="tb-pill">{t('品質 {n}%', 'Q{n}%', { n: p.quality })}</span>}
            {p.waystoneTier != null && <span className="tb-pill">{t('換界石 T{n}', 'Waystone T{n}', { n: p.waystoneTier })}</span>}
            {p.gemLevel != null && <span className="tb-pill">{t('等級 {n}', 'Level {n}', { n: p.gemLevel })}</span>}
            {p.runeSockets > 0 && <span className="tb-pill">{t('{n} 個插槽', '{n} sockets', { n: p.runeSockets })}</span>}
            {!p.identified && <span className="tb-pill gold">{t('未鑑定', 'Unidentified')}</span>}
            {p.corrupted && <span className="tb-pill bad">{t('已汙染', 'Corrupted')}</span>}
            {p.fractured && <span className="tb-pill gold">{t('破裂', 'Fractured')}</span>}
            {p.sanctified && <span className="tb-pill gold">{t('聖化', 'Sanctified')}</span>}
            {p.mirrored && <span className="tb-pill gold">{t('鏡像', 'Mirrored')}</span>}
            {p.totalDps != null && <span className="tb-pill">DPS {amt(p.totalDps)}</span>}
            {p.spirit != null && <span className="tb-pill">{t('精魂 {n}', 'Spirit {n}', { n: p.spirit })}</span>}
          </span>
        </div>
      </div>
      {p.mods.length > 0 && (
        <ul className="ec-mods">
          {p.mods.map((m, i) => (
            <li key={i} className={`ec-mod-${m.domain}`}>
              {modLine(m.rawText)}
              {m.displayTier != null && <span className="ec-faint"> T{m.displayTier}</span>}
              {m.affixSide && ['prefix', 'suffix'].includes(m.affixSide) && <span className="ec-faint"> · {m.affixSide === 'prefix' ? t('前綴', 'prefix') : t('後綴', 'suffix')}</span>}
            </li>
          ))}
        </ul>
      )}
      {p.untranslatedLines.length > 0 && (
        <p className="ec-faint">{t('有 {n} 行中文無法對應，估價時會略過：', '{n} Chinese line(s) could not be translated and are ignored:', { n: p.untranslatedLines.length })} {p.untranslatedLines.slice(0, 4).join('；')}</p>
      )}
    </div>
  );
}

function Distribution({ d }: { d: PriceCheck }) {
  const cur = useCurrency();
  const prices = d.listings.map(l => l.priceExalted).filter(x => x > 0);
  if (!prices.length) return null;
  const lo = Math.min(...prices), hi = Math.max(...prices);
  const log = hi / Math.max(lo, 1e-6) > 20;
  const pos = (v: number) => {
    if (hi === lo) return 50;
    return log ? ((Math.log(v) - Math.log(lo)) / (Math.log(hi) - Math.log(lo))) * 100 : ((v - lo) / (hi - lo)) * 100;
  };
  const mark = (v: number | null, label: string) => v != null && v >= lo && v <= hi && <span className="ec-dist-mark" style={{ left: `${pos(v)}%` }} title={`${label} ${amt(cur.show(v))} ${cur.word}`}><small>{label}</small></span>;
  return (
    <div className="ec-dist">
      <div className="ec-dist-track">
        {d.listings.filter(l => l.priceExalted > 0).map(l => (
          <span key={l.listingId} className={`ec-dist-dot ${l.saleType === 'securable' || l.fee != null ? 'sec' : ''}`} style={{ left: `${pos(l.priceExalted)}%` }}
            title={`${amt(cur.show(l.priceExalted))} ${cur.word} · ${l.accountName}`} />
        ))}
        {mark(d.distribution.medianExalted, t('中位', 'median'))}
        {mark(d.estimatedExalted, t('估價', 'est.'))}
      </div>
      <div className="ec-spark-axis"><span>{amt(cur.show(lo))}</span><span>{log ? t('對數刻度 · {u}', 'log scale · {u}', { u: cur.word }) : cur.word}</span><span>{amt(cur.show(hi))}</span></div>
      <div className="tb-row ec-legend"><span><i className="ec-dist-dot sec" /> {t('即時購買', 'Instant buyout')}</span><span><i className="ec-dist-dot" /> {t('私訊交易', 'Whisper')}</span></div>
    </div>
  );
}

function PriceCheckPane({ ctx }: { ctx: Ctx }) {
  const [text, setText] = useState('');
  const [secOnly, setSecOnly] = useState(true);
  const parse = useRun<ParsedItem>('econ.parse', ctx, { offline: true });
  const pc = useRun<PriceCheck>('econ.priceCheck', ctx);
  const d = pc.data;
  const go = () => { parse.run({ itemText: text }); pc.run({ itemText: text, securableOnly: secOnly }); };
  return (
    <div className="ec-pane">
      <div className="tb-card">
        <textarea className="tb-textarea" value={text} onChange={e => setText(e.target.value)}
          placeholder={t('在遊戲中把滑鼠移到物品上按 Ctrl+C（Ctrl+Alt+C 可帶詞綴階級），貼到這裡。國際服或台服文字皆可。', 'Hover an item in game, press Ctrl+C (Ctrl+Alt+C adds mod tiers) and paste here. Either client language works.')} />
        <div className="tb-row ec-inputs">
          <label className="ec-check"><input type="checkbox" checked={secOnly} onChange={e => setSecOnly(e.target.checked)} />{t('只看可即時購買的掛單', 'Instant-buyout listings only')}</label>
          <button className="ec-btn" disabled={!text.trim() || parse.loading} onClick={() => parse.run({ itemText: text })}>{t('只解析（不連線）', 'Parse only (offline)')}</button>
          <button className="primary ec-run" disabled={!text.trim() || pc.loading} onClick={go}>{t('估價', 'Price check')}</button>
        </div>
        <Net trade />
      </div>
      {parse.error && !pc.error && <Status loading={false} error={parse.error} />}
      {parse.data && <ParsedView p={parse.data} />}
      <Status loading={pc.loading} error={pc.error} what={t('查詢交易網站中（受速率限制）…', 'Querying the trade site (rate limited)…')} />
      {d && (
        <div className="tb-card">
          <div className="ec-head">
            <h4>{t('估價', 'Estimate')}</h4>
            <span className="tb-pill gold">{basisLabel(d.priceBasis)}</span>
            {d.tradeUrl && <a className="ec-link" href={d.tradeUrl} target="_blank" rel="noreferrer">{t('在交易網站開啟 ↗', 'Open on trade site ↗')}</a>}
          </div>
          <div className="ec-stats">
            <Stat k={t('估計價格', 'Estimate')} cls="gold">
              {d.estimatedExalted != null ? <Cur v={d.estimatedExalted} scale={0.55} /> : '—'}
            </Stat>
            {d.recommendedMarketValueExalted != null && d.recommendedMarketValueExalted !== d.estimatedExalted && (
              <Stat k={t('建議市價', 'Suggested market value')}><Cur v={d.recommendedMarketValueExalted} /></Stat>
            )}
            <Stat k={t('可比較掛單', 'Comparables')} sub={t('即時 {a} · 私訊 {b} · 共 {c} 筆符合', '{a} instant · {b} whisper · {c} matches', { a: d.distribution.countSecurable, b: d.distribution.countWhisper, c: d.totalMatches })}>
              {d.distribution.countDeduplicated}
            </Stat>
            <Stat k={t('最低／中位', 'Min / median')} sub={d.distribution.p25Exalted != null ? `P25 ${amt(d.distribution.p25Exalted)} · P75 ${amt(d.distribution.p75Exalted)}` : undefined}>
              {amt(d.distribution.minExalted)} / {amt(d.distribution.medianExalted)}
            </Stat>
            {d.securableMedianGoldFee != null && <Stat k={t('即時購買金幣手續費（中位）', 'Instant-buyout gold fee (median)')}><Cur v={d.securableMedianGoldFee} unit="gold" /></Stat>}
          </div>
          <Distribution d={d} />
          <Notes list={d.fixerWarnings} warn />
          {(d.queryStrategy || d.matchedFilters.length > 0 || d.droppedFilters.length > 0) && (
            <details className="ec-details">
              <summary>{t('查詢條件（放寬 {n} 次）', 'Query ladder ({n} relaxation steps)', { n: d.relaxationSteps })}</summary>
              {d.queryStrategy && <p className="ec-faint">{d.queryStrategy}</p>}
              {d.matchedFilters.length > 0 && <p><b>{t('採用：', 'Kept: ')}</b>{d.matchedFilters.map(modLine).join('；')}</p>}
              {d.droppedFilters.length > 0 && <p><b>{t('放寬掉：', 'Dropped: ')}</b>{d.droppedFilters.map(modLine).join('；')}</p>}
            </details>
          )}
          {d.listings.length > 0 && (
            <details className="ec-details">
              <summary>{t('掛單明細（{n}）', 'Listings ({n})', { n: d.listings.length })}</summary>
              <div className="ec-table-wrap">
                <table className="ec-table">
                  <thead><tr><th className="n">{t('價格', 'Price')}</th><th>{t('方式', 'Type')}</th><th className="n">{t('金幣', 'Gold')}</th><th>{t('物品', 'Item')}</th><th className="n">{t('物等', 'ilvl')}</th><th>{t('賣家', 'Seller')}</th></tr></thead>
                  <tbody>
                    {d.listings.slice(0, 40).map(l => (
                      <tr key={l.listingId} title={l.modLines.map(modLine).join('\n')}>
                        <td className="n"><Cur v={l.priceExalted} />{l.priceCurrency !== 'exalted' && <small className="ec-faint"> ({amt(l.priceAmount)} {nm(l.priceCurrency)})</small>}</td>
                        <td>{l.saleType === 'securable' || l.fee != null ? <span className="tb-pill good">{t('即時購買', 'Instant')}</span> : <span className="tb-pill">{t('私訊', 'Whisper')}</span>}</td>
                        <td className="n">{l.fee != null ? gold(l.fee) : '—'}</td>
                        <td>{l.itemName ? `${l.itemName}，` : ''}{nm(l.baseType)}{l.corrupted && <span className="tb-pill bad ec-tag">{t('汙染', 'Corr.')}</span>}</td>
                        <td className="n">{l.itemLevel ?? '—'}</td>
                        <td className="ec-faint">{l.online ? '● ' : '○ '}{l.accountName}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          )}
        </div>
      )}
      {!d && !parse.data && !pc.loading && !pc.error && <p className="tb-empty">{t('貼上物品文字後按「估價」。', 'Paste an item and press "Price check".')}</p>}
    </div>
  );
}

// ---------- 7. 倉庫分類 ----------

const BUCKETS: Array<[Bucket, string, string, string, string]> = [
  ['sell_instant', '直接賣', 'Sell', 'good', 'Divine Orb'],
  ['craft_finish_ev', '做完再賣', 'Finish crafting', 'gold', 'Exalted Orb'],
  ['high_variance_id_or_unveil', '鑑定／揭露後再看', 'Identify / unveil first', 'gold', 'Scroll of Wisdom'],
  ['salvage_or_vendor', '拆解或賣商店', 'Salvage / vendor', '', "Artificer's Orb"],
];

function TriagePane({ ctx }: { ctx: Ctx }) {
  const [text, setText] = useState('');
  const cur = useCurrency();
  const [minEx, setMinEx] = useState('');
  const [live, setLive] = useState(false);
  const r = useRun<TriageReport>('econ.triage', ctx);
  const d = r.data;
  const count = useMemo(() => text.replace(/\r/g, '').split(/\n{2,}(?=(?:Item Class|物品種類):)/).filter(x => x.trim()).length, [text]);
  return (
    <div className="ec-pane">
      <div className="tb-card">
        <textarea className="tb-textarea ec-tall" value={text} onChange={e => setText(e.target.value)}
          placeholder={t('對每件物品按 Ctrl+C，依序貼在這裡（每件之間空一行），最多 60 件。', 'Ctrl+C each item and paste them here one after another (blank line between items), up to 60.')} />
        <div className="tb-row ec-inputs">
          <span className="ec-faint">{text.trim() ? t('約 {n} 件', '~{n} items', { n: count }) : ''}</span>
          <label className="ec-field">{t('值得賣的門檻（{u}）', 'Worth selling from ({u})', { u: cur.word })}
            <input className="tb-input ec-num" type="text" inputMode="decimal" min={0} value={minEx} onChange={e => setMinEx(e.target.value)} placeholder={amt(cur.show(5))} />
          </label>
          <label className="ec-check"><input type="checkbox" checked={live} onChange={e => setLive(e.target.checked)} />{t('裝備查詢交易網站', 'Look up gear on the trade site')}</label>
          <button className="primary ec-run" disabled={!text.trim() || r.loading} onClick={() => r.run({ text, minExalted: num(minEx) != null ? cur.toUnit(num(minEx)!) : 5, liveTrade: live })}>{t('分類', 'Sort')}</button>
        </div>
        <Net trade={live} />
      </div>
      <Status loading={r.loading} error={r.error} what={live ? t('逐件查價中（受速率限制，件數多時需要一些時間）…', 'Pricing each item (rate limited; many items take a while)…') : undefined} />
      {d && (
        <>
          <div className="ec-stats">
            <Stat k={t('物品數', 'Items')}>{d.totalItems}</Stat>
            <Stat k={t('估計總值', 'Est. total')} cls="gold"><Cur v={d.totalEstimatedExalted} scale={0.55} /></Stat>
            {BUCKETS.map(([b, zh, en, cls]) => <Stat key={b} k={t(zh, en)} cls={cls === 'good' ? 'pos' : ''}>{d.countsByBucket[b] ?? 0}</Stat>)}
          </div>
          <Notes list={d.summaryNotes} />
          {BUCKETS.map(([b, zh, en, cls, art]) => {
            const list = d.entries.filter(e => e.bucket === b);
            if (!list.length) return null;
            return (
              <div key={b} className={`tb-card ec-bucket ${cls}`}>
                <div className="ec-head"><Icon name={art} scale={0.5} /><h4>{t(zh, en)}</h4><span className="tb-pill">{list.length}</span></div>
                <ul className="ec-entries">
                  {list.map(e => (
                    <li key={e.index}>
                      <Icon name={e.itemLabel} base={e.baseType} scale={0.45} />
                      <div className="ec-grow">
                        <div className="ec-entry-top">
                          <b className={`ec-r-${e.rarity}`}>{nm(e.itemLabel)}</b>
                          {e.stackSize > 1 && <span className="ec-faint">×{e.stackSize}</span>}
                          {e.itemClass && <span className="ec-faint">{e.itemClass}</span>}
                          {(e.openPrefixes > 0 || e.openSuffixes > 0) && <span className="tb-pill">{t('空 {p} 前／{s} 後', '{p}P / {s}S open', { p: e.openPrefixes, s: e.openSuffixes })}</span>}
                          <span className="ec-grow" />
                          {e.estimatedTotalExalted != null ? <Cur v={e.estimatedTotalExalted} /> : <span className="ec-faint">{t('無報價', 'no price')}</span>}
                          {e.tradeUrl && <a className="ec-link" href={e.tradeUrl} target="_blank" rel="noreferrer">↗</a>}
                        </div>
                        <div className="ec-next">→ {bi(e.recommendedNextStep)}</div>
                        <div className="ec-faint">{bi(e.rationale)}</div>
                        <Notes list={e.fixerWarnings} warn />
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </>
      )}
      {!d && !r.loading && !r.error && <p className="tb-empty">{t('貼上多件物品後按「分類」，會分成直接賣、做完再賣、鑑定後再看、拆解或賣商店。', 'Paste several items and press "Sort" to bucket them into sell, finish crafting, identify first, and salvage.')}</p>}
    </div>
  );
}

// ---------- Tab shell ----------

type Sub = 'price' | 'scan' | 'boss' | 'farm' | 'arb' | 'check' | 'triage';
const SUBS: Array<[Sub, string, string]> = [
  ['price', '通貨物價', 'Prices'], ['scan', '市場掃描', 'Market scan'], ['boss', '首領期望值', 'Boss EV'], ['farm', '刷圖策略', 'Farming'],
  ['arb', '套利搬磚', 'Arbitrage'], ['check', '物品估價', 'Price check'], ['triage', '倉庫分類', 'Stash triage'],
];

function storedRealm(): Realm {
  try {
    const v = JSON.parse(localStorage.getItem('poe2auto:trade') ?? '{}') as { server?: string };
    if (v.server === 'tw' || v.server === 'intl') return v.server;
  } catch { /* storage unavailable */ }
  return getLang() === 'zh' ? 'tw' : 'intl';
}
function storedTradeLeague(): string {
  try { const v = JSON.parse(localStorage.getItem('poe2auto:trade') ?? '{}') as { league?: unknown }; return typeof v.league === 'string' ? v.league : ''; } catch { return ''; }
}
function pickLeague(list: League[]): string {
  const mine = storedTradeLeague();
  if (mine && list.some(l => l.id === mine)) return mine;
  const softcore = (l: League) => !/^(hc|ssf|hardcore)\b/i.test(l.id) && !/\b(ssf|hardcore)\b/i.test(l.id);
  return (list.find(l => l.isCurrent && softcore(l)) ?? list.find(l => l.isCurrent) ?? list[0])?.id ?? '';
}

export function EconTab({ build }: { build?: ToolboxBuild }) {
  useLang();
  const [sub, setSub] = useState<Sub>('price');
  const [seen, setSeen] = useState<Set<Sub>>(() => new Set(['price']));
  useEffect(() => { setSeen(s => (s.has(sub) ? s : new Set(s).add(sub))); }, [sub]);

  const [realm, setRealm] = useState<Realm>(storedRealm);
  const [leagues, setLeagues] = useState<League[] | null>(null);
  const [league, setLeague] = useState('');
  const [leagueErr, setLeagueErr] = useState<string>();
  const [leagueLoading, setLeagueLoading] = useState(false);
  const leagueRef = useRef('');
  const pending = useRef<Promise<string | undefined> | null>(null);

  const chooseLeague = (v: string) => { leagueRef.current = v; setLeague(v); };
  // The league list comes from poe2scout too, so it is fetched with the first button press (or ↻).
  const loadLeagues = useCallback((force = false): Promise<string | undefined> => {
    if (pending.current && !force) return pending.current;
    setLeagueLoading(true);
    setLeagueErr(undefined);
    pending.current = brain<League[]>('econ.leagues', {}).then(
      list => {
        setLeagues(list);
        if (!leagueRef.current || !list.some(l => l.id === leagueRef.current)) { const p = pickLeague(list); leagueRef.current = p; setLeague(p); }
        setLeagueLoading(false);
        return leagueRef.current || undefined;
      },
      e => { setLeagueErr(errText(e)); setLeagueLoading(false); return leagueRef.current || undefined; },
    );
    return pending.current;
  }, []);
  const ensureLeague = useCallback(() => (leagueRef.current ? Promise.resolve(leagueRef.current) : loadLeagues()), [loadLeagues]);
  const ctx = useMemo<Ctx>(() => ({ realm, ensureLeague }), [realm, ensureLeague]);

  return (
    <div className="ec">
      <div className="ec-top">
        <div className="tb-subtabs">
          {SUBS.map(([id, zh, en]) => <button key={id} className={sub === id ? 'active' : ''} onClick={() => setSub(id)}>{t(zh, en)}</button>)}
        </div>
        <div className="tb-row ec-realm">
          <select className="tb-input" value={realm} onChange={e => setRealm(e.target.value as Realm)} title={t('交易伺服器', 'Trade server')}>
            <option value="tw">{t('台服', 'Taiwan')}</option>
            <option value="intl">{t('國際服', 'International')}</option>
          </select>
          <select className="tb-input" value={league} onChange={e => chooseLeague(e.target.value)} title={t('賽季', 'League')}>
            {!leagues && <option value="">{league || t('目前賽季', 'Current league')}</option>}
            {leagues?.map(l => <option key={l.id} value={l.id}>{l.id}{l.isCurrent ? '' : t('（舊）', ' (old)')}</option>)}
          </select>
          <button className="ec-btn ec-icon" disabled={leagueLoading} onClick={() => void loadLeagues(true)} title={t('重新載入賽季清單', 'Reload league list')}>↻</button>
          {leagueErr && <span className="ec-error" title={leagueErr}>⚠ {t('賽季清單載入失敗', 'League list failed')}</span>}
        </div>
      </div>
      {seen.has('price') && <div hidden={sub !== 'price'}><PricePane ctx={ctx} /></div>}
      {seen.has('scan') && <div hidden={sub !== 'scan'}><ScanPane ctx={ctx} /></div>}
      {seen.has('boss') && <div hidden={sub !== 'boss'}><BossPane ctx={ctx} /></div>}
      {seen.has('farm') && <div hidden={sub !== 'farm'}><FarmPane ctx={ctx} build={build} /></div>}
      {seen.has('arb') && <div hidden={sub !== 'arb'}><ArbPane ctx={ctx} /></div>}
      {seen.has('check') && <div hidden={sub !== 'check'}><PriceCheckPane ctx={ctx} /></div>}
      {seen.has('triage') && <div hidden={sub !== 'triage'}><TriagePane ctx={ctx} /></div>}
      <p className="ec-faint ec-foot">{t('所有數字皆為依公開市場資料計算的估計值（期望值、估計利潤），實際成交價會隨市場變動。', 'All figures are estimates computed from public market data (expected values, estimated profit); actual fills move with the market.')}</p>
    </div>
  );
}
