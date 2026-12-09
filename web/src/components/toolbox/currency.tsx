// The toolbox's display currency. The crafting and market engines price everything in Exalted Orbs;
// the player picks which orb amounts are shown (and typed) in — Exalted Orbs lose value as a league
// goes on, so most players think in Divine or Chaos Orbs later.
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { brain } from '../../api.ts';
import { itemArt } from '../../art.ts';
import { t } from '../../i18n.ts';
import { FixedArt, ItemIcon } from '../Art.tsx';

export type CurUnit = 'ex' | 'div' | 'chaos';
export interface Rates { divineExalted: number; chaosExalted: number; live?: boolean }

const KEY = 'poe2auto:toolbox-currency';
const BASE: Record<CurUnit, string> = { ex: 'Exalted Orb', div: 'Divine Orb', chaos: 'Chaos Orb' };
export const UNITS: Array<[CurUnit, string, string]> = [['div', '神聖石', 'Divine'], ['chaos', '混沌石', 'Chaos'], ['ex', '崇高石', 'Exalted']];
export const unitWord = (u: CurUnit) => { const x = UNITS.find(y => y[0] === u)!; return t(x[1], x[2]); };

function storedUnit(): CurUnit {
  try { const v = localStorage.getItem(KEY); if (v === 'ex' || v === 'div' || v === 'chaos') return v; } catch { /* storage unavailable */ }
  return 'div';
}

interface Ctx { unit: CurUnit; setUnit: (u: CurUnit) => void; rates: Rates; setRates: (r: Rates) => void; refresh: (live: boolean) => Promise<void>; loading: boolean }
// Bundled reference rates until the engine answers.
const CurrencyCtx = createContext<Ctx>({ unit: 'div', setUnit: () => {}, rates: { divineExalted: 450, chaosExalted: 12 }, setRates: () => {}, refresh: async () => {}, loading: false });

export function CurrencyProvider({ children }: { children: ReactNode }) {
  const [unit, setUnitState] = useState<CurUnit>(storedUnit);
  const [rates, setRatesState] = useState<Rates>({ divineExalted: 450, chaosExalted: 12 });
  const [loading, setLoading] = useState(false);
  const setUnit = useCallback((u: CurUnit) => { setUnitState(u); try { localStorage.setItem(KEY, u); } catch { /* ignore */ } }, []);
  const setRates = useCallback((r: Rates) => { if (r.divineExalted > 0 && r.chaosExalted > 0) setRatesState(r); }, []);
  const refresh = useCallback(async (live: boolean) => {
    setLoading(true);
    try { setRates(await brain<Rates>('craft.rates', { livePrices: live })); } catch { /* keep the old rates */ } finally { setLoading(false); }
  }, [setRates]);
  useEffect(() => { void refresh(false); }, [refresh]);
  const value = useMemo(() => ({ unit, setUnit, rates, setRates, refresh, loading }), [unit, setUnit, rates, setRates, refresh, loading]);
  return <CurrencyCtx.Provider value={value}>{children}</CurrencyCtx.Provider>;
}

/** Converters between Exalted Orbs (what the engines use) and the chosen unit. */
export function useCurrency() {
  const c = useContext(CurrencyCtx);
  const perUnit = (u: CurUnit) => (u === 'div' ? c.rates.divineExalted : u === 'chaos' ? c.rates.chaosExalted : 1);
  return {
    ...c,
    /** Amount in `from` units -> the chosen unit. */
    show: (v: number, from: CurUnit = 'ex') => (v * perUnit(from)) / perUnit(c.unit),
    /** Amount typed in the chosen unit -> `to` units (Exalted by default). */
    toUnit: (v: number, to: CurUnit = 'ex') => (v * perUnit(c.unit)) / perUnit(to),
    word: unitWord(c.unit),
    base: BASE[c.unit],
  };
}

/** Amount rounded for reading. */
export function amt(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return '—';
  const a = Math.abs(v);
  if (a >= 1000) return Math.round(v).toLocaleString();
  if (a >= 100) return v.toFixed(0);
  if (a >= 10) return v.toFixed(1);
  if (a >= 0.1) return v.toFixed(2);
  return a === 0 ? '0' : v.toPrecision(2);
}

/** An amount (given in `from` units) shown in the chosen currency with its icon. */
export function Money({ v, from = 'ex', scale = 0.42, plain }: { v: number | null | undefined; from?: CurUnit; scale?: number; plain?: boolean }) {
  const c = useCurrency();
  const shown = v == null || !Number.isFinite(v) ? v : c.show(v, from);
  if (plain) return <>{amt(shown)}</>;
  const art = itemArt({ base: c.base });
  return (
    <span className="ec-cur" title={c.word}>
      {amt(shown)}
      {art ? <ItemIcon art={art} label={c.word} scale={scale} className="ec-ico" /> : <small> {c.word}</small>}
    </span>
  );
}

/** The currency picker shown at the top of the toolbox. */
export function CurrencyPicker() {
  const c = useCurrency();
  return (
    <div className="tb-currency">
      <label>{t('計價', 'Prices in')}
        <FixedArt src={itemArt({ base: c.base })?.src} label={c.word} size={18} />
        <select className="tb-input" value={c.unit} onChange={e => c.setUnit(e.target.value as CurUnit)}>
          {UNITS.map(([u, zh, en]) => <option key={u} value={u}>{t(zh, en)}</option>)}
        </select>
      </label>
      <span className="faint small" title={c.rates.live ? t('即時匯率（poe2scout）', 'Live rates (poe2scout)') : t('內建參考匯率', 'Bundled reference rates')}>
        1 {unitWord('div')} ≈ {amt(c.rates.divineExalted / c.rates.chaosExalted)} {unitWord('chaos')} ≈ {amt(c.rates.divineExalted)} {unitWord('ex')}
        {c.rates.live ? '' : t('（參考值）', ' (reference)')}
      </span>
      <button className="ghost small" disabled={c.loading} onClick={() => void c.refresh(true)} title={t('從 poe2scout 下載公開的即時匯率', 'Download live rates from poe2scout')}>
        {c.loading ? t('更新中…', 'Updating…') : t('更新匯率', 'Update rates')}
      </button>
    </div>
  );
}
