// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
// Exiled-Exchange-2 data bundle (trade/ee2_bundle.py), loaded from data/brain/ee2.
import { dataFile, ndjson } from '../db.ts';

export interface Ee2Matcher { string?: string; advanced?: string; negate?: boolean; value?: number; oils?: string }
export interface Ee2Stat {
  ref: string;
  id?: string;
  better?: number;
  inverted?: boolean;
  dp?: boolean;
  matchers?: Ee2Matcher[];
  trade?: { ids?: Record<string, string[]>; option?: boolean; inverted?: boolean };
  fromAreaMods?: boolean;
  anointment?: string;
}
export interface Ee2Item {
  name: string;
  refName: string;
  namespace: string;
  craftable?: { category?: string };
  unique?: { base: string };
  tradeTag?: string;
  augment?: Array<{ tradeId?: string[]; [k: string]: unknown }>;
  [k: string]: unknown;
}

export interface Ee2Bundle {
  stats: Ee2Stat[];
  items: Ee2Item[];
  remnants: { recipes?: Record<string, number[]>; rewards?: Array<Record<string, unknown>> };
  statByMatchStr: Map<string, Array<[Ee2Stat, Ee2Matcher]>>;
  statByRef: Map<string, Ee2Stat>;
  itemsByName: Map<string, Ee2Item[]>;
  itemsByAnyName: Map<string, Ee2Item[]>;
  baseItemNamesDesc: string[];
  tradeTagByName: Map<string, string>;
  augmentByTradeId: Map<string, Ee2Item[]>;
  officialStatsByDomain: Map<string, Map<string, string[]>>;
  officialStatsFlat: Array<[string, string, string]>;
}

const push = <K, V>(m: Map<K, V[]>, k: K, v: V): void => {
  const a = m.get(k);
  if (a) a.push(v); else m.set(k, [v]);
};

export function loadEe2Bundle(): Ee2Bundle {
  const stats = ndjson<Ee2Stat>('ee2/ee2_stats.ndjson');
  const statByMatchStr = new Map<string, Array<[Ee2Stat, Ee2Matcher]>>();
  const statByRef = new Map<string, Ee2Stat>();
  for (const st of stats) {
    statByRef.set(st.ref, st);
    for (const m of st.matchers ?? []) {
      if (m.string) push(statByMatchStr, m.string, [st, m] as [Ee2Stat, Ee2Matcher]);
      if (m.advanced && m.advanced !== m.string) push(statByMatchStr, m.advanced, [st, m] as [Ee2Stat, Ee2Matcher]);
    }
  }
  const items = ndjson<Ee2Item>('ee2/ee2_items.ndjson');
  const itemsByName = new Map<string, Ee2Item[]>();
  const itemsByAnyName = new Map<string, Ee2Item[]>();
  const baseNames = new Set<string>();
  const tradeTagByName = new Map<string, string>();
  const augmentByTradeId = new Map<string, Ee2Item[]>();
  for (const it of items) {
    const ns = it.namespace ?? 'ITEM';
    for (const keyName of new Set([it.name ?? '', it.refName ?? ''])) {
      if (!keyName) continue;
      push(itemsByName, `${ns}\u0000${keyName}`, it);
      push(itemsByAnyName, keyName, it);
      if (ns === 'ITEM' && it.craftable?.category !== 'Currency') baseNames.add(keyName);
      if (it.tradeTag) {
        tradeTagByName.set(keyName, it.tradeTag);
        tradeTagByName.set(keyName.toLowerCase(), it.tradeTag);
      }
    }
    for (const aug of it.augment ?? []) for (const tid of aug.tradeId ?? []) push(augmentByTradeId, tid, it);
  }
  const baseItemNamesDesc = [...baseNames].sort((a, b) => b.length - a.length);
  const remnants = dataFile<Ee2Bundle['remnants']>('ee2/ee2_remnants.json');
  const officialStatsByDomain = new Map<string, Map<string, string[]>>();
  const officialStatsFlat: Array<[string, string, string]> = [];
  const rawOff = dataFile<Record<string, Array<{ id: string; text: string }>>>('ee2/trade2_official_stats.json');
  for (const [dom, entries] of Object.entries(rawOff)) {
    const domMap = new Map<string, string[]>();
    for (const ent of entries) {
      push(domMap, ent.text, ent.id);
      officialStatsFlat.push([dom, ent.id, ent.text]);
    }
    officialStatsByDomain.set(dom, domMap);
  }
  return { stats, items, remnants, statByMatchStr, statByRef, itemsByName, itemsByAnyName, baseItemNamesDesc, tradeTagByName, augmentByTradeId, officialStatsByDomain, officialStatsFlat };
}

let defaultBundle: Ee2Bundle | undefined;
export function ee2(): Ee2Bundle {
  defaultBundle ??= loadEe2Bundle();
  return defaultBundle;
}

export function findItem(b: Ee2Bundle, name: string, namespace?: string): Ee2Item[] {
  if (namespace) return b.itemsByName.get(`${namespace}\u0000${name}`) ?? [];
  return b.itemsByAnyName.get(name) ?? [];
}

export function extractMagicBaseType(b: Ee2Bundle, magicName: string): string | null {
  let cleaned = magicName;
  for (const prefix of ['Superior ', 'Exceptional ']) if (cleaned.startsWith(prefix)) cleaned = cleaned.slice(prefix.length);
  const candidates = [cleaned];
  if (cleaned.includes('Precursor Tablet')) candidates.push(cleaned.replace('Precursor Tablet', 'Tablet'));
  for (const probe of candidates) {
    for (const base of b.baseItemNamesDesc) {
      const idx = probe.indexOf(base);
      if (idx !== -1) {
        const beforeOk = idx === 0 || probe[idx - 1] === ' ';
        const end = idx + base.length;
        const afterOk = end === probe.length || probe[end] === ' ';
        if (beforeOk && afterOk) return base;
      }
    }
  }
  return null;
}
