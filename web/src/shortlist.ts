// Market shortlist: listings the user marked as candidates, per gear slot, and the best combination
// that fits a total budget (one item per slot). Kept in memory for the session only — trade
// listings go stale quickly.
import { useSyncExternalStore } from 'react';
import type { TradeListing } from '../../shared/types.ts';

export type Focus = 'balanced' | 'dps' | 'defence';
export interface Pick { slot: string; listing: TradeListing }

let picks: Pick[] = [];
const listeners = new Set<() => void>();
const emit = () => listeners.forEach(fn => fn());

export function togglePick(slot: string, listing: TradeListing): void {
  const has = picks.some(p => p.slot === slot && p.listing.id === listing.id);
  picks = has ? picks.filter(p => !(p.slot === slot && p.listing.id === listing.id)) : [...picks, { slot, listing }];
  emit();
}
export function clearPicks(): void { picks = []; emit(); }
export const usePicks = () => useSyncExternalStore(fn => { listeners.add(fn); return () => listeners.delete(fn); }, () => picks);

/** One number for "how much better": the same weights as the passive planner. */
export function gain(l: TradeListing, focus: Focus): number | undefined {
  if (!l.eval?.ok) return undefined;
  const d = l.eval.dpsPct ?? 0, e = l.eval.ehpPct ?? 0;
  return focus === 'dps' ? d : focus === 'defence' ? e : d + 0.5 * e;
}

/** Gain per 1 unit of the listing's currency (only meaningful when it improves the build). */
export function valuePerCost(l: TradeListing, focus: Focus): number | undefined {
  const g = gain(l, focus);
  const a = l.price?.amount;
  if (g === undefined || g <= 0 || !a || a <= 0) return undefined;
  return g / a;
}

/** The currency most listings use (value is only compared within one currency). */
export function mainCurrency(ls: TradeListing[]): string | undefined {
  const n = new Map<string, number>();
  for (const l of ls) if (l.price) n.set(l.price.currency, (n.get(l.price.currency) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0];
}

export interface Combo { chosen: Pick[]; cost: number; gain: number; skipped: number }

/**
 * Multiple-choice knapsack: at most one pick per slot, total price ≤ budget, maximise the summed
 * gain. Gains are added up per slot, so it is an estimate (PoB scored each item on its own).
 * Only picks priced in `currency` take part.
 */
export function bestCombo(all: Pick[], budget: number, currency: string, focus: Focus): Combo {
  const STEP = Math.max(0.1, budget / 20000); // price resolution (keeps the table small)
  const cap = Math.max(0, Math.floor(budget / STEP + 1e-9));
  const usable = all.filter(p => p.listing.price?.currency === currency && (gain(p.listing, focus) ?? 0) > 0);
  const skipped = all.length - usable.length;
  const slots = [...new Set(usable.map(p => p.slot))];
  // best[c] = [gain, picks] using cost ≤ c units.
  let best: Array<{ g: number; picks: Pick[] }> = Array.from({ length: cap + 1 }, () => ({ g: 0, picks: [] }));
  for (const slot of slots) {
    const options = usable.filter(p => p.slot === slot);
    const next = best.map(b => ({ ...b }));
    for (const o of options) {
      const c = Math.ceil(o.listing.price!.amount / STEP - 1e-9);
      const g = gain(o.listing, focus)!;
      for (let x = cap; x >= c; x--) {
        const cand = best[x - c].g + g;
        if (cand > next[x].g) next[x] = { g: cand, picks: [...best[x - c].picks, o] };
      }
    }
    best = next;
  }
  const top = best[cap] ?? { g: 0, picks: [] };
  return { chosen: top.picks, cost: top.picks.reduce((s, p) => s + p.listing.price!.amount, 0), gain: top.g, skipped };
}
