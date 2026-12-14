// Market tab: pick a gear slot (or a unique from a plan), see what the build has there now and
// which attributes it should look for (weights from PoB), then search the official trade site
// from inside the app: listings come back with picture, price and what each does to the build.
import { arrow } from '../format.ts';
import { CurrencyIcon, Price } from './Currency.tsx';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type {
  Archetype, BuildGoal, ItemInfo, TradeFocus, TradeLeague, TradeListing, TradePriceCurrency, TradeSearchResult, TradeServer, TradeStatus,
} from '../../../shared/types.ts';
import { tradeLeagues, tradeMore, tradeOpen, tradeSearch } from '../api.ts';
import { itemArt } from '../art.ts';
import { getLang, t } from '../i18n.ts';
import { ItemHint, FixedArt, ItemIcon, rarityClass, tip } from './Art.tsx';
import { baseName, itemName, modLine, slotLabel, uniqueName, propLine } from '../names.ts';
import { asList, changeLine, keyStats } from '../outputStats.ts';
import { AUTO_WAIT_S, COOLDOWN_MS, advancedChanges, createCoalescer, rateLimitWait, secondsLeft } from '../tradeGuard.ts';
import { bestCombo, clearPicks, gain, mainCurrency, togglePick, usePicks, valuePerCost } from '../shortlist.ts';
export { slotLabel };

// ---------------------------------------------------------------------------
// Settings (remembered)
// ---------------------------------------------------------------------------
export interface TradeSettings {
  server: TradeServer;
  /** '' = always the newest league. */
  league: string;
  focus: TradeFocus;
  levelCap: boolean;
  /** 0 = no cap. */
  priceMax: number;
  priceCurrency: TradePriceCurrency;
  status: TradeStatus;
}

const KEY = 'poe2auto:trade';
const ADV_KEY = 'poe2auto:trade-advanced';
const DEFAULTS: TradeSettings = { server: 'intl', league: '', focus: 'balanced', levelCap: true, priceMax: 0, priceCurrency: 'exalted', status: 'available' };
const listeners = new Set<() => void>();

function load(): TradeSettings {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<TradeSettings>;
    return {
      // First use: the Taiwan site for the Chinese UI.
      server: v.server === 'tw' || (v.server === undefined && getLang() === 'zh') ? 'tw' : 'intl',
      league: typeof v.league === 'string' ? v.league : '',
      focus: v.focus === 'dps' || v.focus === 'defence' ? v.focus : 'balanced',
      levelCap: v.levelCap !== false,
      priceMax: typeof v.priceMax === 'number' && v.priceMax > 0 ? v.priceMax : 0,
      priceCurrency: (['exalted', 'divine', 'chaos', 'exalted_divine', 'any'] as const).find(c => c === v.priceCurrency) ?? 'exalted',
      status: v.status === 'securable' || v.status === 'online' || v.status === 'any' ? v.status : 'available',
    };
  } catch {
    return DEFAULTS;
  }
}

let settings = load();

function update(patch: Partial<TradeSettings>): void {
  settings = { ...settings, ...patch };
  try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* storage unavailable */ }
  listeners.forEach(fn => fn());
}

export function useTradeSettings(): TradeSettings {
  return useSyncExternalStore(fn => { listeners.add(fn); return () => listeners.delete(fn); }, () => settings);
}

const leagueCache = new Map<TradeServer, Promise<TradeLeague[]>>();
function leaguesFor(server: TradeServer): Promise<TradeLeague[]> {
  let p = leagueCache.get(server);
  if (!p) {
    p = tradeLeagues(server).catch(() => []);
    leagueCache.set(server, p);
  }
  return p;
}

// ---------------------------------------------------------------------------
// "Find on trade" buttons elsewhere jump to the market tab with the target picked.
// ---------------------------------------------------------------------------
export interface TradeTarget { slot?: string; unique?: string; label: string; code?: string }

let requested: TradeTarget | undefined;
let navigate: (() => void) | undefined;
const targetListeners = new Set<() => void>();

/** App registers how to switch to the market tab. */
export function onTradeNavigate(fn: () => void): () => void {
  navigate = fn;
  return () => { if (navigate === fn) navigate = undefined; };
}

export function requestTrade(target: TradeTarget): void {
  requested = target;
  targetListeners.forEach(fn => fn());
  navigate?.();
}

function useRequestedTarget(): TradeTarget | undefined {
  return useSyncExternalStore(fn => { targetListeners.add(fn); return () => targetListeners.delete(fn); }, () => requested);
}

export function TradeButton({ target, unique }: { target: TradeTarget; unique?: boolean }) {
  return (
    <button className="trade-btn" onClick={() => requestTrade(target)}
      title={unique ? t('在市集分頁搜尋這件傳奇', 'Search this unique in the Market tab') : t('在市集分頁依你的配裝搜尋這個欄位', 'Search this slot in the Market tab, weighted by your build')}>
      {unique ? t('市集找這件', 'Find on trade') : t('市集找替代', 'Find upgrade')}
    </button>
  );
}

// ---------------------------------------------------------------------------
// Market tab
// ---------------------------------------------------------------------------
export const TRADE_SLOT_ORDER = ['Weapon 1', 'Weapon 2', 'Helmet', 'Body Armour', 'Gloves', 'Boots', 'Amulet', 'Ring 1', 'Ring 2', 'Belt'];

const CURRENCY: Record<string, [string, string]> = {
  exalted: ['崇高石', 'Exalted'], divine: ['神聖石', 'Divine'], chaos: ['混沌石', 'Chaos'],
  aug: ['增幅石', 'Augmentation'], transmute: ['蛻變石', 'Transmutation'], regal: ['富豪石', 'Regal'],
  alch: ['點金石', 'Alchemy'], annul: ['無效石', 'Annulment'], vaal: ['瓦爾寶珠', 'Vaal'], mirror: ['卡蘭德魔鏡', 'Mirror'],
};
export const currencyName = (c: string) => (CURRENCY[c] ? t(CURRENCY[c][0], CURRENCY[c][1]) : c);

const pct = (v?: number) => (v === undefined ? '' : `${arrow(v)}${v > 0 ? '+' : ''}${v.toFixed(1)}%`);

function ago(iso?: string): string {
  if (!iso) return '';
  const mins = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  if (!Number.isFinite(mins)) return '';
  if (mins < 60) return t('{n} 分鐘前', '{n} min ago', { n: mins });
  const h = Math.round(mins / 60);
  if (h < 48) return t('{n} 小時前', '{n} h ago', { n: h });
  return t('{n} 天前', '{n} d ago', { n: Math.round(h / 24) });
}

// International listings are in English: show Chinese names when the UI is in Chinese.
const listingType = (l: TradeListing) => (l.base && baseName(l.base) !== l.base ? baseName(l.base) : l.typeLine);
const listingName = (l: TradeListing) => (l.name ? (l.rarity === 'UNIQUE' ? uniqueName(l.name) : l.name) : listingType(l));

type SortBy = 'site' | 'overall' | 'dps' | 'ehp' | 'price' | 'value' | 'goal';

/**
 * One number for "how good is this item for this build": DPS and EHP, plus resistances it brings
 * towards the cap, the build's key stats (crit for crit / Cast on Critical builds, ES for ES
 * builds…) and a big penalty when it leaves attribute requirements unmet.
 */
function overallScore(l: TradeListing, keys: Set<string>): number {
  const e = l.eval;
  if (!e?.ok) return -Infinity;
  let score = (e.dpsPct ?? 0) + 0.5 * (e.ehpPct ?? 0);
  for (const c of asList(e.changes)) {
    const d = c.after - c.before;
    if (/^(Fire|Cold|Lightning)Resist$/.test(c.key)) score += 0.4 * d;
    else if (c.key === 'ChaosResist') score += 0.15 * d;
    else if (keys.has(c.key) && c.before !== 0) score += 0.25 * (d / Math.abs(c.before)) * 100;
  }
  const [before, after] = e.attrShort ?? [0, 0];
  if (after > before) score -= 25 + (after - before);
  else if (after < before) score += 10;
  return score;
}

function ListingChanges({ l, keys }: { l: TradeListing; keys: Set<string> }) {
  const list = asList(l.eval?.changes);
  const [before, after] = l.eval?.attrShort ?? [0, 0];
  if (!list.length && after === before) return null;
  return (
    <ul className="listing-changes">
      {after > before && <li className="down warn">{t('屬性需求不足（差 {n}），裝上後部分裝備或寶石會失效', 'Attribute requirements unmet ({n} short): some gear or gems stop working', { n: after })}</li>}
      {after < before && <li className="up">{t('補足屬性需求（差 {a} → {b}）', 'Fixes attribute requirements ({a} → {b} short)', { a: before, b: after })}</li>}
      {[...list].sort((a, b) => Number(keys.has(b.key)) - Number(keys.has(a.key))).map(c => {
        const x = changeLine(c);
        return (
          <li key={c.key} className={`${c.better ? 'up' : 'down'} ${keys.has(c.key) ? 'key' : ''}`} title={keys.has(c.key) ? t('這個配裝的重點屬性', 'A key stat for this build') : undefined}>
            {x.label} <b>{x.diff}</b> <span className="faint">（{x.detail}）</span>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * How close a listing gets to the goal build's own item in the searched slot (1 = as good).
 * The goal item's worth is base − blank (slot emptied); a listing is worth base·(1+pct) − blank.
 * DPS and EHP are weighted by how much of each the goal item carries.
 */
export function goalCloseness(l: TradeListing, v?: TradeSearchResult['slotValue']): number | undefined {
  if (!v || !l.eval?.ok) return undefined;
  const part = (base: number, blank: number, p?: number) => {
    const worth = base - blank;
    if (!(worth > base * 0.01) || p === undefined) return undefined;
    return { w: worth / base, c: (base * (1 + p / 100) - blank) / worth };
  };
  const parts = [part(v.baseDps, v.blankDps, l.eval.dpsPct), part(v.baseEhp, v.blankEhp, l.eval.ehpPct)]
    .filter((x): x is { w: number; c: number } => !!x);
  if (!parts.length) return undefined;
  const w = parts.reduce((a, x) => a + x.w, 0);
  return parts.reduce((a, x) => a + x.c * x.w, 0) / w;
}
const goalTier = (c?: number) => (c === undefined ? 0 : c >= 0.9 ? 3 : c >= 0.6 ? 2 : 1);

export function MarketPanel({ code, mainSkill, items, archetype, goal }: { code: string; mainSkill?: number; items: ItemInfo[]; archetype?: Archetype; goal?: BuildGoal }) {
  const keys = useMemo(() => keyStats(archetype?.tags ?? []), [archetype]);
  const s = useTradeSettings();
  const requestedTarget = useRequestedTarget();
  const bySlot = useMemo(() => new Map(items.map(i => [i.slot, i])), [items]);
  const [target, setTarget] = useState<TradeTarget>(() => requestedTarget ?? { slot: 'Helmet', label: 'Helmet' });
  const [leagues, setLeagues] = useState<TradeLeague[]>([]);
  const [preview, setPreview] = useState<TradeSearchResult>();
  const [previewBusy, setPreviewBusy] = useState(false);
  const [result, setResult] = useState<TradeSearchResult>();
  const [listings, setListings] = useState<TradeListing[]>([]);
  const [pending, setPending] = useState<string[]>([]);
  const [busy, setBusy] = useState<'search' | 'more'>();
  const [error, setError] = useState<string>();
  const [sortBy, setSortBy] = useState<SortBy>('overall');
  const [copied, setCopied] = useState<string>();
  const [priceText, setPriceText] = useState(s.priceMax ? String(s.priceMax) : '');
  const seq = useRef(0);
  // Advanced settings: folded by default, remembered.
  const [advOpen, setAdvOpen] = useState(() => { try { return localStorage.getItem(ADV_KEY) === '1'; } catch { return false; } });
  const toggleAdv = () => setAdvOpen(o => { try { localStorage.setItem(ADV_KEY, o ? '0' : '1'); } catch { /* storage unavailable */ } return !o; });
  // Press guards (spec §3.5): one request per press, 2 s cooldown, official rate-limit countdown.
  const [coalesce] = useState(() => createCoalescer());
  const [cooldownUntil, setCooldownUntil] = useState(0);
  const [limit, setLimit] = useState<{ until: number; auto: boolean; secs: number }>();
  const [now, setNow] = useState(() => Date.now());
  const retryRef = useRef<(() => void) | undefined>(undefined);
  const cooling = secondsLeft(cooldownUntil, now);
  const limitLeft = limit ? secondsLeft(limit.until, now) : 0;
  const blocked = !!busy || cooling > 0 || !!limit;
  useEffect(() => {
    if (!cooldownUntil && !limit) return;
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [cooldownUntil, limit]);
  useEffect(() => {
    if (!limit || limitLeft > 0) return;
    const auto = limit.auto;
    const retry = retryRef.current;
    retryRef.current = undefined;
    setLimit(undefined);
    if (auto) retry?.();
  }, [limit, limitLeft]);
  /** A failed request: rate-limit notices become a countdown (≤10 s continues once, longer waits do not), other errors show as text. */
  const fail = (e: unknown, retry?: () => void) => {
    const msg = (e as Error).message;
    const w = rateLimitWait(msg);
    if (w === undefined) { setError(msg); return; }
    const t0 = Date.now();
    setNow(t0); setError(undefined);
    retryRef.current = retry;
    setLimit({ until: t0 + w * 1000, auto: !!retry && w <= AUTO_WAIT_S, secs: w });
  };
  const startCooldown = () => { const t0 = Date.now(); setNow(t0); setCooldownUntil(t0 + COOLDOWN_MS); };

  useEffect(() => { if (requestedTarget) setTarget(requestedTarget); }, [requestedTarget]);

  useEffect(() => {
    let cancelled = false;
    setLeagues([]);
    void leaguesFor(s.server).then(l => { if (!cancelled) setLeagues(l); });
    return () => { cancelled = true; };
  }, [s.server]);

  // Goal mode: search with the goal build's weights (what the finished build wants in this slot),
  // then show how close each listing gets and what it does for your build now.
  const goalUsable = !!goal?.code && goal.code !== code;
  const [goalOn, setGoalOn] = useState(goalUsable);
  useEffect(() => { setGoalOn(goalUsable); }, [goalUsable]);
  const useGoalCode = goalOn && goalUsable && !target.code && !target.unique;
  const searchCode = target.code ?? (useGoalCode ? goal!.code : code);
  const own = searchCode !== code ? { ownCode: code, ownMainSkill: mainSkill } : {};
  const request = () => ({
    ...own,
    code: searchCode, mainSkill: searchCode !== code ? undefined : mainSkill, slot: target.slot, unique: target.unique,
    server: s.server, league: s.league || undefined, focus: s.focus, levelCap: s.levelCap,
    priceMax: s.priceMax || undefined, priceCurrency: s.priceCurrency, status: s.status,
  });

  // Target attributes: PoB's weights for the slot (no request to the trade site).
  useEffect(() => {
    const my = ++seq.current;
    setResult(undefined); setListings([]); setPending([]); setError(undefined); setPreview(undefined);
    if (!searchCode) return;
    setPreviewBusy(true);
    void tradeSearch({ ...request(), previewOnly: true })
      .then(r => { if (seq.current === my) setPreview(r); })
      .catch(e => { if (seq.current === my) setError((e as Error).message); })
      .finally(() => { if (seq.current === my) setPreviewBusy(false); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchCode, target.slot, target.unique, s.focus, s.levelCap, s.server]);

  const search = (isRetry = false): Promise<void> => coalesce(JSON.stringify(request()) + (isRetry ? '#retry' : ''), async () => {
    const my = ++seq.current;
    setBusy('search'); setError(undefined); setListings([]); setPending([]);
    try {
      const r = await tradeSearch(request());
      if (seq.current !== my) return;
      setResult(r); setPreview(r);
      setSortBy(r.kind === 'weighted' ? (r.slotValue && searchCode !== code ? 'goal' : s.focus === 'defence' ? 'ehp' : 'dps') : 'site');
      setListings(r.listings ?? []); setPending(r.pending ?? []);
    } catch (e) {
      if (seq.current === my) fail(e, isRetry ? undefined : () => void search(true));
    } finally {
      if (seq.current === my) { setBusy(undefined); startCooldown(); }
    }
  });

  const more = (isRetry = false): Promise<void> => coalesce(`more:${result?.searchId}:${pending.length}` + (isRetry ? '#retry' : ''), async () => {
    if (!result?.searchId || !pending.length) return;
    const my = seq.current;
    setBusy('more'); setError(undefined);
    try {
      const next = await tradeMore({
        ...own,
        code: searchCode, mainSkill: searchCode !== code ? undefined : mainSkill, server: s.server,
        slot: result.kind === 'weighted' ? target.slot : undefined, searchId: result.searchId, ids: pending.slice(0, 10),
      });
      if (seq.current !== my) return;
      setListings(l => [...l, ...next]); setPending(p => p.slice(10));
    } catch (e) {
      if (seq.current === my) fail(e, isRetry ? undefined : () => void more(true));
    } finally {
      if (seq.current === my) { setBusy(undefined); startCooldown(); }
    }
  });

  const openSite = async () => {
    try {
      const url = result?.url ?? (await tradeSearch({ ...request(), previewOnly: true })).url;
      await tradeOpen(url);
    } catch (e) { setError((e as Error).message); }
  };

  const copy = (id: string, text: string) => {
    void navigator.clipboard.writeText(text).then(() => { setCopied(id); setTimeout(() => setCopied(c => (c === id ? undefined : c)), 1500); });
  };

  const cur = useMemo(() => mainCurrency(listings), [listings]);
  const sorted = useMemo(() => {
    if (sortBy === 'site') return listings;
    if (sortBy === 'goal') {
      const c = (l: TradeListing) => goalCloseness(l, result?.slotValue);
      return [...listings].sort((a, b) => (goalTier(c(b)) - goalTier(c(a))) || ((a.price?.amount ?? Infinity) - (b.price?.amount ?? Infinity)));
    }
    const key = (l: TradeListing) => sortBy === 'overall' ? overallScore(l, keys) : sortBy === 'dps' ? l.eval?.dpsPct ?? -Infinity : sortBy === 'ehp' ? l.eval?.ehpPct ?? -Infinity
      : sortBy === 'value' ? (l.price?.currency === cur ? valuePerCost(l, s.focus) ?? -Infinity : -Infinity)
      : -(l.price?.amount ?? Infinity);
    return [...listings].sort((a, b) => key(b) - key(a));
  }, [listings, sortBy, cur, s.focus, keys, result]);
  const picks = usePicks();
  const pickSlot = target.unique ? `unique:${target.unique}` : target.slot ?? '';
  const picked = (l: TradeListing) => picks.some(p => p.slot === pickSlot && p.listing.id === l.id);

  const current = target.slot ? bySlot.get(target.slot) ?? preview?.currentItem : undefined;
  const knownLeague = !s.league || leagues.some(l => l.id === s.league);
  const commitPrice = (text: string) => {
    const n = Number(text);
    update({ priceMax: Number.isFinite(n) && n > 0 ? n : 0 });
  };

  const advLabels: Record<string, string> = {
    server: s.server === 'tw' ? t('台服', 'Taiwan') : t('國際服', 'International'),
    league: s.league, focus: s.focus === 'dps' ? t('只看 DPS', 'DPS only') : t('只看防禦', 'Defence only'),
    levelCap: t('不限等級', 'No level limit'),
  };
  const advSummary = advancedChanges(s, getLang() === 'zh' ? 'tw' : 'intl').map(k => advLabels[k]).join(' · ');

  return (
    <div className="market">
      <aside className="market-slots">
        {TRADE_SLOT_ORDER.map(slot => {
          const it = bySlot.get(slot);
          const active = !target.unique && target.slot === slot && !target.code;
          return (
            <button key={slot} className={`market-slot ${active ? 'active' : ''}`} onClick={() => setTarget({ slot, label: slot })}>
              <ItemIcon art={it ? itemArt({ base: it.base, title: it.title, rarity: it.rarity }) : undefined} label={it?.name ?? '—'} scale={0.75}
                className={rarityClass(it?.rarity)} hint={it ? <ItemHint name={it.name} rarity={it.rarity} base={it.base} lines={it.mods} /> : slotLabel(slot)} />
              <span>
                <b>{slotLabel(slot)}</b>
                <span className={`small ${it ? rarityClass(it.rarity) : 'faint'}`} title={it ? itemName(it) : undefined}>{it ? itemName(it) : t('（空）', '(empty)')}</span>
              </span>
            </button>
          );
        })}
        {(target.unique || target.code) && (
          <button className="market-slot active">
            <span><b>{target.unique ? t('傳奇', 'Unique') : t('目標', 'Target')}</b><span className="small rarity-unique">{target.unique ? uniqueName(target.unique) : slotLabel(target.slot ?? '')}</span></span>
          </button>
        )}
      </aside>

      <div className="market-main">
        <div className="trade-bar trade-main-bar">
          <label className="trade-field">
            <span>{t('上架狀態', 'Listing status')}</span>
            <select aria-label={t('上架狀態', 'Listing status')} value={s.status} onChange={e => update({ status: e.target.value as TradeStatus })}>
              <option value="available">{t('可直購或在線', 'Instant buyout or online')}</option>
              <option value="securable">{t('只要可直購', 'Instant buyout only')}</option>
              <option value="online">{t('賣家在線', 'Seller online')}</option>
              <option value="any">{t('全部', 'Any')}</option>
            </select>
          </label>
          <span className="trade-price">
            {t('最高價格', 'Max price')}
            <input type="number" min={0} step="any" inputMode="decimal" aria-label={t('最高價格', 'Max price')} placeholder={t('不限', 'any')}
              value={priceText} onChange={e => { setPriceText(e.target.value); commitPrice(e.target.value); }}
              onKeyDown={e => { if (e.key === 'Enter' && !blocked && searchCode) void search(); }} />
            {s.priceCurrency !== 'any' && s.priceCurrency.split('_').map(c => <FixedArt key={c} src={itemArt({ base: c === 'divine' ? 'Divine Orb' : c === 'chaos' ? 'Chaos Orb' : 'Exalted Orb' })?.src} label={currencyName(c)} size={18} />)}
            <select aria-label={t('幣別', 'Currency')} value={s.priceCurrency} onChange={e => update({ priceCurrency: e.target.value as TradePriceCurrency })}>
              <option value="exalted">{t('崇高石', 'Exalted Orb')}</option>
              <option value="divine">{t('神聖石', 'Divine Orb')}</option>
              <option value="chaos">{t('混沌石', 'Chaos Orb')}</option>
              <option value="exalted_divine">{t('崇高或神聖石', 'Exalted or Divine')}</option>
              <option value="any">{t('任何通貨（換算崇高石）', 'Any currency (exalted equivalent)')}</option>
            </select>
          </span>
          <label className="trade-field">
            <span>{t('排序', 'Sort')}</span>
            <select className="market-sort" aria-label={t('排序', 'Sort')} value={sortBy} onChange={e => setSortBy(e.target.value as SortBy)}>
              {result?.slotValue && searchCode !== code && <option value="goal">{t('依接近目標程度，再依價格', 'By closeness to goal, then price')}</option>}
              <option value="site">{result?.kind === 'unique' ? t('依價格（市集）', 'By price (site)') : t('依最重要詞綴（市集）', 'By top mod (site)')}</option>
              <option value="overall">{t('依綜合評估（配裝重點、抗性、屬性需求）', 'Overall (build focus, resistances, requirements)')}</option>
              <option value="dps">{t('依 DPS 提升', 'By DPS gain')}</option>
              <option value="ehp">{t('依有效生命（EHP）提升', 'By EHP gain')}</option>
              <option value="price">{t('依價格數字', 'By price number')}</option>
              <option value="value">{t('依 CP 值（提升 ÷ 價格）', 'By value (gain ÷ price)')}</option>
            </select>
          </label>
          <button className="primary market-search-btn" disabled={blocked || !searchCode} onClick={() => void search()}>
            {busy === 'search' ? t('搜尋中…', 'Searching…') : cooling > 0 ? t('再搜尋（{n}）', 'Search again ({n})', { n: cooling }) : t('搜尋市集', 'Search trade')}
          </button>
        </div>
        <div className="trade-adv">
          <button className="link trade-adv-toggle" aria-expanded={advOpen} onClick={toggleAdv}>{t('進階', 'Advanced')} {advOpen ? '▴' : '▾'}</button>
          {!advOpen && advSummary && <span className="faint small trade-adv-summary">{t('進階：', 'Advanced: ')}{advSummary}</span>}
        </div>
        {advOpen && (
          <div className="trade-bar trade-adv-bar">
            <select aria-label={t('伺服器', 'Server')} value={s.server} onChange={e => update({ server: e.target.value as TradeServer, league: '' })}>
              <option value="intl">{t('國際服（Steam）', 'International (Steam)')}</option>
              <option value="tw">{t('台服', 'Taiwan')}</option>
            </select>
            <select aria-label={t('聯盟', 'League')} value={knownLeague ? s.league : ''} onChange={e => update({ league: e.target.value })}>
              <option value="">{leagues[0] ? t('最新：{name}', 'Newest: {name}', { name: leagues[0].text }) : t('最新聯盟', 'Newest league')}</option>
              {leagues.map(l => <option key={l.id} value={l.id}>{l.text}</option>)}
            </select>
            <select aria-label={t('優先', 'Focus')} value={s.focus} onChange={e => update({ focus: e.target.value as TradeFocus })}>
              <option value="balanced">{t('綜合（DPS + 防禦）', 'Balanced (DPS + defence)')}</option>
              <option value="dps">{t('只看 DPS', 'DPS only')}</option>
              <option value="defence">{t('只看防禦（生命池、抗性、減傷）', 'Defence only (pool, resists, mitigation)')}</option>
            </select>
            <label className="small">
              <input type="checkbox" checked={s.levelCap} onChange={e => update({ levelCap: e.target.checked })} />
              {t('只找現在等級能裝的', 'Only items I can equip now')}
            </label>
          </div>
        )}

        {goalUsable && !target.code && !target.unique && (
          <label className="market-goal small">
            <input type="checkbox" checked={goalOn} onChange={e => setGoalOn(e.target.checked)} />
            {t('以目標「{name}」的裝備找（含稍弱的過渡裝）', 'Search for the goal "{name}" gear (incl. slightly weaker stepping stones)', { name: goal!.name })}
          </label>
        )}
        {useGoalCode && (
          <p className="faint small">
            {t('目標屬性依目標配裝計算。每件會標示「達到目標裝備的幾成」：接近目標 ≥ 90%、過渡 60–90%；並列出它裝在你現在的配裝上的變化。',
              'Weights come from the goal build. Each listing shows how close it gets to the goal item (near goal ≥ 90%, stepping stone 60–90%) and what it does for your build now.')}
          </p>
        )}
        <div className="market-compare">
          <section className="market-card">
            <h3>{t('目前裝備', 'Current item')}</h3>
            {target.unique ? <p className="muted small">{t('搜尋計畫中的傳奇：{name}', 'Searching the planned unique: {name}', { name: uniqueName(target.unique) })}</p>
              : current ? (
                <div className="market-item">
                  <ItemIcon art={itemArt({ base: current.base, title: current.title, rarity: current.rarity })} label={current.name} className={rarityClass(current.rarity)} />
                  <div>
                    <div className={rarityClass(current.rarity)}><b>{itemName(current)}</b></div>
                    {current.base && current.base !== current.name && <div className="muted small">{baseName(current.base)}</div>}
                    <ul className="mod-lines">{(current.mods ?? []).map((m, i) => <li key={i}>{modLine(m)}</li>)}</ul>
                  </div>
                </div>
              ) : <p className="muted small">{t('這個欄位目前沒有裝備。', 'Nothing equipped in this slot.')}</p>}
          </section>
          <section className="market-card">
            <h3>{t('目標屬性', 'Target attributes')}</h3>
            {previewBusy && <p className="muted small">{t('PoB 正在計算每條詞綴對你的價值…', 'PoB is weighing every mod for your build…')}</p>}
            {preview && preview.kind === 'weighted' && (
              <>
                <p className="faint small">
                  {t('依權重加總搜尋，共 {n} 條詞綴{lvl}。權重越高越值得找：', 'Weighted sum of {n} mods{lvl}. Higher weight = more valuable to you:', {
                    n: preview.filterCount,
                    lvl: preview.maxLevel ? t('，需求等級 ≤ {l}', ', required level ≤ {l}', { l: preview.maxLevel }) : '',
                  })}
                </p>
                <ol className="trade-mods">
                  {preview.mods.map(m => <li key={m.id}><span>{m.text}</span><span className="faint">×{m.weight.toFixed(2)}</span></li>)}
                </ol>
              </>
            )}
            {preview && preview.kind === 'unique' && <p className="small">{t('依名稱搜尋「{name}」，最便宜的排前面。', 'Searching "{name}" by name, cheapest first.', { name: uniqueName(preview.name) })}</p>}
          </section>
        </div>

        <div className="market-actions">
          <button onClick={() => void openSite()} disabled={!searchCode}>{t('在市集網站開啟', 'Open on trade site')}</button>
          {result?.total !== undefined && (
            <span className="muted small">
              {t('共 {n} 件符合，顯示 {m} 件', '{n} matches, showing {m}', { n: result.total, m: listings.length })}
            </span>
          )}
        </div>
        {limit && (
          <div className="trade-result trade-limit" role="status">
            {limit.auto
              ? t('官方限流中，約 {n} 秒後自動繼續（只會再試這一次）。', 'The trade site is rate-limiting us. Continuing automatically in about {n} s (one retry only).', { n: limitLeft })
              : t('官方要求等待約 {n} 秒（{m} 分）。這是 GGG 的限制，不是工具壞了。時間到後再按搜尋。', "The trade site asks us to wait about {n} s ({m} min). This is GGG's limit, not a bug in the tool. Press search again when the time is up.",
                { n: limitLeft, m: Math.max(1, Math.ceil(limitLeft / 60)) })}
          </div>
        )}
        {result?.countMin && (
          <p className="faint small">
            {t('市集未登入時不能用加權搜尋，所以這裡找「上面前 {m} 條詞綴中至少有 {k} 條」的物品，再由 PoB 算出每件對你的提升。完整加權搜尋請按「在市集網站開啟」（需登入）。',
              'Weighted searches need a trade-site login, so the app looks for items with at least {k} of the top {m} mods above, then PoB scores each one. For the full weighted search use "Open on trade site" (log in there).',
              { m: result.countMods, k: result.countMin })}
          </p>
        )}
        {error && <div className="trade-result error">{error}</div>}
        {result && listings.length === 0 && !busy && !error && (
          <p className="muted trade-empty">{t('這個條件沒有找到物品。可以試試：提高最高價格、改成「全部」上架狀態。', 'Nothing found for these filters. Try: a higher max price, or set listing status to “Any”.')}</p>
        )}

        <div className="listing-grid">
          {sorted.map(l => (
            <article key={l.id} className="listing">
              <div className="listing-icon">
                <ItemIcon art={l.art ? { src: `poe2art://img/${l.art.path}.webp`, w: l.art.w, h: l.art.h } : undefined}
                  label={l.typeLine} className={rarityClass(l.rarity)} scale={l.art && l.art.h > 3 ? 0.8 : 1} />
              </div>
              <div className="listing-body">
                <div className="listing-head">
                  <span className={rarityClass(l.rarity)}><b>{listingName(l)}</b>{l.name && <span className="muted small"> {listingType(l)}</span>}</span>
                  {l.price && <span className="listing-price"><Price amount={l.price.amount} currency={l.price.currency} name={currencyName(l.price.currency)} /></span>}
                </div>
                {l.eval && (l.eval.ok
                  ? <div className="listing-eval">
                    <span className={(l.eval.dpsPct ?? 0) >= 0 ? 'up' : 'down'}>DPS {pct(l.eval.dpsPct)}</span>
                    <span className={(l.eval.ehpPct ?? 0) >= 0 ? 'up' : 'down'}>EHP {pct(l.eval.ehpPct)}</span>
                    {!!l.eval.life && <span className={l.eval.life >= 0 ? 'up' : 'down'}>{t('生命', 'Life')} {l.eval.life > 0 ? '+' : ''}{Math.round(l.eval.life)}</span>}
                    {valuePerCost(l, s.focus) !== undefined && l.price && (
                      <span className="faint" {...tip(t('依目前「優先」設定的提升 ÷ 價格', 'Gain for the current focus ÷ price'))}>
                        {t('每 1 {c} {v}', '{v} per {c}', { c: currencyName(l.price.currency), v: pct(valuePerCost(l, s.focus)) })}
                      </span>
                    )}
                  </div>
                  : <div className="listing-eval faint small" {...tip(l.eval.error ?? '')}>{t('PoB 無法評估這件', 'PoB could not evaluate this item')}</div>)}
                <ul className="mod-lines listing-keymods">
                  {l.mods.slice(0, 2).map((m, i) => <li key={i} className={`mod-${m.kind}`}>{modLine(m.text)}</li>)}
                </ul>
                <div className="listing-foot">
                  <span className="faint small">{l.online ? t('● 在線 ', '● Online ') : t('離線 ', 'Offline ')}{l.seller}{l.indexed ? ` · ${ago(l.indexed)}` : ''}</span>
                  <span className="listing-btns">
                    {l.whisper && <button className="ghost small" onClick={() => copy(`w${l.id}`, l.whisper!)} title={t('複製密語文字，到遊戲內貼上送出', 'Copy the whisper text, paste it in game')}>{copied === `w${l.id}` ? t('已複製', 'Copied') : t('密語', 'Whisper')}</button>}
                    <button className="ghost small" onClick={() => copy(`c${l.id}`, `${listingName(l)}${l.price ? ` — ${l.price.amount} ${currencyName(l.price.currency)}` : ''}`)}
                      title={t('複製物品名稱與價格', 'Copy item name and price')}>{copied === `c${l.id}` ? t('已複製', 'Copied') : t('複製', 'Copy')}</button>
                  </span>
                </div>
                <details className="listing-more">
                  <summary>{t('詳細', 'Details')}</summary>
                  {searchCode !== code && <GoalBadge l={l} v={result?.slotValue} />}
                  {l.eval?.ok && <ListingChanges l={l} keys={keys} />}
                  <div className="faint small">
                    {[l.ilvl && t('物品等級 {n}', 'iLvl {n}', { n: l.ilvl }), l.levelReq && t('需求等級 {n}', 'Req. level {n}', { n: l.levelReq }),
                      l.quality && t('品質 {n}%', 'Quality {n}%', { n: l.quality }), ...l.props.filter(p => /\d/.test(p)).map(propLine)].filter(Boolean).join(' · ')}
                  </div>
                  <ul className="mod-lines">
                    {l.mods.map((m, i) => <li key={i} className={`mod-${m.kind}`}>{modLine(m.text)}</li>)}
                    {l.corrupted && <li className="mod-corrupted">{t('已汙染', 'Corrupted')}</li>}
                  </ul>
                  {l.eval?.ok && l.price && (
                    <button className={`link ${picked(l) ? 'picked' : ''}`} onClick={() => togglePick(pickSlot, l)}>
                      {picked(l) ? t('✓ 已加入預算組合', '✓ In budget combo') : t('加入預算組合', 'Add to budget combo')}
                    </button>
                  )}
                </details>
              </div>
            </article>
          ))}
        </div>
        {pending.length > 0 && (
          <div className="market-actions">
            <button disabled={blocked} onClick={() => void more()}>{busy === 'more' ? t('載入中…', 'Loading…') : cooling > 0 ? t('再看 10 筆（{n}）', 'Show 10 more ({n})', { n: cooling }) : t('再看 10 筆', 'Show 10 more')}</button>
          </div>
        )}
        {picks.length > 0 && <BudgetCombo focus={s.focus} copy={copy} copied={copied} />}
        {result && <p className="faint small">{searchCode !== code
          ? t('價格與資料來自官方市集；上面的 DPS／EHP 是裝在目標配裝上的變化，「你現在」是裝在你目前配裝上的變化（PoB 計算）。',
            'Prices and items from the official trade site; DPS / EHP above are on the goal build, "your build now" is on your current build (PoB).')
          : t('價格與資料來自官方市集；DPS／有效生命（EHP）變化由 PoB 以你目前的配裝計算。', 'Prices and items from the official trade site; DPS / EHP changes computed by PoB for your current build.')}</p>}
      </div>
    </div>
  );
}

/** Goal search: closeness to the goal item and the effect on your build now. */
function GoalBadge({ l, v }: { l: TradeListing; v?: TradeSearchResult['slotValue'] }) {
  const c = goalCloseness(l, v);
  const tier = goalTier(c);
  const o = l.evalOwn;
  return (
    <div className="listing-goal small">
      {c !== undefined && (
        <span className={`goal-tier goal-tier-${tier}`} {...tip(t('這件裝在目標配裝上，提供目標裝備價值的幾成（DPS 與 EHP 依目標裝備各自的貢獻加權）',
          'Share of the goal item\'s worth this listing gives on the goal build (DPS and EHP weighted by what the goal item contributes)'))}>
          {tier === 3 ? t('接近目標', 'Near goal') : tier === 2 ? t('過渡', 'Stepping stone') : t('太弱', 'Too weak')} {Math.round(Math.max(0, c) * 100)}%
        </span>
      )}
      {o && (o.ok
        ? <span className="faint">{t('你現在：', 'Your build now: ')}
          <span className={(o.dpsPct ?? 0) >= 0 ? 'up' : 'down'}>DPS {pct(o.dpsPct)}</span>{' '}
          <span className={(o.ehpPct ?? 0) >= 0 ? 'up' : 'down'}>EHP {pct(o.ehpPct)}</span></span>
        : <span className="faint">{t('你現在：PoB 無法評估', 'Your build now: could not evaluate')}</span>)}
    </div>
  );
}

/** Picks the best set of shortlisted items (one per slot) that fits a total budget. */
function BudgetCombo({ focus, copy, copied }: { focus: TradeSettings['focus']; copy: (id: string, text: string) => void; copied?: string }) {
  const picks = usePicks();
  const currencies = useMemo(() => [...new Set(picks.map(p => p.listing.price?.currency).filter((c): c is string => !!c))], [picks]);
  const [currency, setCurrency] = useState<string>();
  const [budgetText, setBudgetText] = useState('');
  const cur = currency && currencies.includes(currency) ? currency : mainCurrency(picks.map(p => p.listing)) ?? 'exalted';
  const budget = Number(budgetText);
  const combo = useMemo(() => (budget > 0 ? bestCombo(picks, budget, cur, focus) : undefined), [picks, budget, cur, focus]);
  const label = (slot: string) => (slot.startsWith('unique:') ? uniqueName(slot.slice(7)) : slotLabel(slot));
  const slots = new Set(picks.map(p => p.slot)).size;
  return (
    <section className="market-card budget-combo">
      <div className="support-head">
        <h3>{t('預算組合', 'Budget combo')}</h3>
        <button className="link small" onClick={clearPicks}>{t('清空', 'Clear')}</button>
      </div>
      <p className="faint small">
        {t('已加入 {n} 件（{s} 個欄位）。在各欄位搜尋後按「加入預算組合」，輸入總預算，會挑出每個欄位最多一件、總價不超過預算且提升最多的組合。',
          '{n} items in {s} slots. Add listings from each slot\'s search, enter a total budget, and the best set (at most one per slot) within it is picked.',
          { n: picks.length, s: slots })}
      </p>
      <div className="trade-bar">
        <span className="trade-price">
          {t('總預算', 'Total budget')}
          <input type="number" min={0} step="any" value={budgetText} placeholder="0" onChange={e => setBudgetText(e.target.value)} />
          <CurrencyIcon currency={cur} name={currencyName(cur)} />
          <select value={cur} onChange={e => setCurrency(e.target.value)}>
            {(currencies.length ? currencies : ['exalted']).map(c => <option key={c} value={c}>{currencyName(c)}</option>)}
          </select>
        </span>
      </div>
      {combo && (combo.chosen.length === 0 ? <p className="muted small">{t('預算內買不起任何一件會提升的物品。', 'Nothing that helps fits the budget.')}</p> : (
        <>
          <table className="up-table">
            <thead><tr><th>{t('欄位', 'Slot')}</th><th>{t('物品', 'Item')}</th><th className="num">{t('價格', 'Price')}</th><th className="num">DPS</th><th className="num">EHP</th><th /></tr></thead>
            <tbody>
              {combo.chosen.map(p => (
                <tr key={p.slot + p.listing.id}>
                  <td>{label(p.slot)}</td>
                  <td className={rarityClass(p.listing.rarity)}>{listingName(p.listing)}</td>
                  <td className="num"><Price amount={p.listing.price!.amount} currency={p.listing.price!.currency} name={currencyName(p.listing.price!.currency)} /></td>
                  <td className="num">{pct(p.listing.eval?.dpsPct)}</td>
                  <td className="num">{pct(p.listing.eval?.ehpPct)}</td>
                  <td>{p.listing.whisper && <button className="link small" onClick={() => copy(p.listing.id, p.listing.whisper!)}>{copied === p.listing.id ? t('已複製', 'Copied') : t('複製密語', 'Copy whisper')}</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="small">
            {t('總價 {c} {cur}，預估提升 {g}', 'Total {c} {cur}, estimated gain {g}', { c: Math.round(combo.cost * 100) / 100, cur: currencyName(cur), g: pct(combo.gain) })}
            <span className="faint">{t('（各件提升直接相加，實際會略有差異）', ' (gains are added up per item; the real total differs a little)')}</span>
          </p>
        </>
      ))}
      {combo && combo.skipped > 0 && <p className="faint small">{t('有 {n} 件不是用 {cur} 標價或沒有提升，沒有算進去。', '{n} items priced in another currency or without a gain were left out.', { n: combo.skipped, cur: currencyName(cur) })}</p>}
    </section>
  );
}
