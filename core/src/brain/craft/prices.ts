// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
// Currency price book (planner.py PriceBook + reference_crafting_prices fallback).
import { rows } from '../db.ts';
import { normKey } from './catalog.ts';
import type { LeverEntry } from './types.ts';

/**
 * Live prices in exalted orbs. Either a lookup function (called with display names like
 * "Chaos Orb", lever ids like "chaos_orb", or normalized keys) or a plain name -> price map.
 * Anything it does not price falls back to the bundled reference_crafting_prices table.
 */
export type PriceInput = ((key: string) => number | undefined) | Readonly<Record<string, number>>;

let refCache: { items: Map<string, number>; categories: Record<string, number>; raw: Record<string, number> } | undefined;

function loadReference(): NonNullable<typeof refCache> {
  if (!refCache) {
    const items = new Map<string, number>();
    const categories: Record<string, number> = {};
    const raw: Record<string, number> = {};
    for (const r of rows<{ key: string; kind: string; exalted: number }>('SELECT key, kind, exalted FROM reference_crafting_prices')) {
      if (String(r.kind) === 'category') categories[String(r.key)] = Number(r.exalted);
      else {
        raw[String(r.key)] = Number(r.exalted);
        if (Number(r.exalted) > 0) items.set(normKey(String(r.key)), Number(r.exalted));
      }
    }
    refCache = { items, categories, raw };
  }
  return refCache;
}

/** The bundled Patch 0.5.5 reference prices (item name -> exalted). */
export function getReferenceCraftingPrices(): Record<string, number> {
  return { ...loadReference().raw };
}

export class PriceBook {
  private live: ((key: string) => number | undefined) | null;
  private table: Map<string, number>;
  categoryFloorsEx: Record<string, number>;
  divineRateEx: number | null;
  private staticFallback: boolean;
  /** Set when a price had to come from the reference table although live prices were given. */
  private fallbackHits = 0;

  private constructor(live: ((key: string) => number | undefined) | null, table: Map<string, number>, floors: Record<string, number>, staticFallback: boolean) {
    this.live = live;
    this.table = table;
    this.categoryFloorsEx = floors;
    this.staticFallback = staticFallback;
    const div = this.lookup('divine_orb', 'Divine Orb') ?? this.lookup('divine');
    this.divineRateEx = div && div > 0 ? div : null;
    this.fallbackHits = 0;
  }

  static build(prices?: PriceInput | null, useFallbackPrices = true): PriceBook {
    const table = new Map<string, number>();
    let floors: Record<string, number> = {};
    let staticFb = false;
    let live: ((key: string) => number | undefined) | null = null;
    if (useFallbackPrices) {
      const ref = loadReference();
      for (const [k, v] of ref.items) table.set(k, v);
      floors = { ...ref.categories };
      if (prices == null) staticFb = true;
      else if (typeof prices !== 'function' && Object.keys(prices).length < 10) staticFb = true;
    }
    if (typeof prices === 'function') live = prices;
    else if (prices) {
      for (const [k, v] of Object.entries(prices)) if (v != null && Number(v) > 0) table.set(normKey(k), Number(v));
    }
    if (!table.has('exalted_orb')) table.set('exalted_orb', 1);
    if (!table.has('exalted')) table.set('exalted', 1);
    return new PriceBook(live, table, floors, staticFb);
  }

  /** True when reference prices stood in for missing live quotes. */
  get usedFallback(): boolean {
    return this.staticFallback || this.fallbackHits > 0;
  }

  private lookup(key: string, displayName?: string): number | undefined {
    if (this.live) {
      for (const k of displayName ? [displayName, key] : [key]) {
        const v = this.live(k);
        if (v != null && Number.isFinite(v) && v > 0) return v;
      }
    }
    const v = this.table.get(key);
    if (v !== undefined && v > 0) {
      if (this.live && key !== 'exalted_orb' && key !== 'exalted') this.fallbackHits++;
      return v;
    }
    if (this.live && (key === 'exalted_orb' || key === 'exalted')) return 1;
    return undefined;
  }

  /** Price of a raw item name (crafting inputs that are not levers). */
  priceOfName(name: string): number | undefined {
    if (this.live) {
      for (const k of [name, normKey(name), name.toLowerCase().replace(/ /g, '-')]) {
        const v = this.live(k);
        if (v != null && Number.isFinite(v) && v > 0) return v;
      }
    }
    return this.lookup(normKey(name));
  }

  priceOf(lever: LeverEntry, useCategoryFallback = true): number | null {
    const direct = this.lookup(lever.leverId, lever.name) ?? this.lookup(normKey(lever.name));
    if (direct !== undefined && direct > 0) return direct;
    if (!useCategoryFallback || !Object.keys(this.categoryFloorsEx).length) return null;
    const f = this.categoryFloorsEx;
    if (lever.category === 'essence') {
      if (lever.name.startsWith('Lesser ')) return f['essence_lesser'] ?? null;
      if (lever.name.startsWith('Greater ')) return f['essence_greater'] ?? null;
      return f['essence_normal'] ?? null;
    }
    if (lever.category === 'perfect_or_corrupted_essence' || lever.category === 'alloy' || lever.category === 'liquid_emotion') {
      return f[lever.category] ?? null;
    }
    return null;
  }

  actionCost(lever: LeverEntry, omens: readonly LeverEntry[], useCategoryFallback = true): number | null {
    const base = this.priceOf(lever, useCategoryFallback);
    if (base === null || base <= 0) return null;
    let total = base;
    for (const om of omens) {
      const op = this.priceOf(om, useCategoryFallback);
      if (op === null || op <= 0) return null;
      total += op;
    }
    return total;
  }
}

/**
 * Crafting price map used by craft_next / profit scans: reference prices overlaid by live
 * quotes (build_sanitized_crafting_prices without the network part; live sanitizing of quotes
 * happens in the economy module before prices reach here).
 */
export function buildCraftingPrices(prices?: PriceInput | null): {
  lookup: (key: string) => number | undefined; divineEx: number; chaosEx: number; source: string;
} {
  const ref = loadReference().raw;
  const live = prices == null ? null : typeof prices === 'function' ? prices : (k: string) => (prices as Record<string, number>)[k];
  const get = (k: string): number | undefined => {
    const v = live?.(k);
    if (v != null && Number.isFinite(v) && v > 0) return v;
    const r = ref[k];
    return r !== undefined && r > 0 ? r : undefined;
  };
  return {
    lookup: get,
    divineEx: get('Divine Orb') ?? 1,
    chaosEx: get('Chaos Orb') ?? 1,
    source: live ? 'live_prices' : 'fallback_reference_0.5.5',
  };
}
