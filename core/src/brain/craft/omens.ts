// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
// Omen catalogue (auto_target.py list_crafting_omens): every Patch 0.5.5 omen with its solver
// modelling status, a reason, the Taiwan name and a price.
import { bi, nameBi, zhName, round } from './text.ts';
import { normKey } from './catalog.ts';
import { DEFAULT_LEAGUE, sharedPoolEngine } from './planner.ts';
import { getReferenceCraftingPrices } from './prices.ts';
import type { ModPoolEngine } from './pool.ts';
import type { PriceInput } from './prices.ts';
import type { Bi } from './text.ts';
import type { LeverEntry } from './types.ts';

export const POE2_PATCH = '0.5.5';

const OPERATOR_LABEL: Record<string, string> = {
  alchemy: 'Orb of Alchemy',
  regal: 'Regal Orb',
  exalt: 'Exalted Orb',
  annul: 'Orb of Annulment',
  chaos: 'Chaos Orb',
  perfect_essence_or_alloy: 'Perfect/Corrupted Essence or Verisium Alloy',
  desecration_bone: 'Desecration Bone',
};
const OPERATOR_LABEL_ZH: Record<string, string> = {
  perfect_essence_or_alloy: '完美／腐化精髓或 Verisium 合金',
  desecration_bone: '褻瀆骨頭',
};

export interface CraftOmenEntry {
  leverId: string;
  name: string;
  /** Official Taiwan name (null when the database has none). */
  zhName: string | null;
  modeled: boolean;
  isActiveInPatch: boolean;
  compatibleOperators: string[];
  reason: Bi;
  /** In-game effect text (English only in the database). */
  description: string;
  priceExalted: number | null;
}

export interface CraftOmenCatalogReport {
  patch: string;
  league: string;
  priceSource: string;
  totalOmens: number;
  modeledCount: number;
  unmodeledCount: number;
  omens: CraftOmenEntry[];
}

function opLabel(op: string): Bi {
  const en = OPERATOR_LABEL[op] ?? op;
  return { en, zh: OPERATOR_LABEL_ZH[op] ?? zhName(en) };
}

export function classifyOmenReason(lever: LeverEntry, ops: readonly string[]): [boolean, Bi] {
  if (ops.length) {
    const labels = ops.map(opLabel);
    const en = labels.map(l => l.en).join(', ');
    const zh = labels.map(l => l.zh).join('、');
    const effect = lever.description.replace(/\n/g, ' ').trim();
    if (effect) return [true, bi(`Modeled with ${en}: ${effect}`, `已納入計算（搭配${zh}）：${effect}`)];
    return [true, bi(`Modeled in crafting MDP with ${en}.`, `已納入製作計算（搭配${zh}）。`)];
  }
  if (!lever.isActiveDropInPatch) {
    return [false, bi(
      'Removed/legacy in Patch 0.5.5 (phased out in Patch 0.4/0.5; excluded from active crafting solver).',
      '0.5.5 版已移除／舊版預兆（於 0.4／0.5 版淘汰；不納入製作計算）。',
    )];
  }
  const d = lever.description.toLowerCase();
  const lid = lever.leverId;
  if (d.includes('vaal orb') || d.includes('corrupting') || d.includes('sanctif') || ['omen_of_corruption', 'omen_of_putrefaction', 'omen_of_sanctification'].includes(lid)) {
    return [false, bi(
      'Vaal/corrupt-only or Sanctification terminal outcome omen (outside affix-pool MDP).',
      '瓦爾／汙染（corrupt）或聖化的終局預兆（不在詞綴池計算範圍內）。',
    )];
  }
  if (d.includes('divine orb') || lid === 'omen_of_the_blessed') {
    return [false, bi(
      'Divine Orb roll/implicit omen (affix-tier MDP does not model Divine roll ranges).',
      '神聖石數值／固定詞綴預兆（詞綴階級計算不處理神聖石數值範圍）。',
    )];
  }
  if (d.includes('orb of chance') || lid === 'omen_of_chance' || lid === 'omen_of_the_ancients') {
    return [false, bi(
      'Orb of Chance Unique-chancing omen (not modeled in rare-item affix crafting MDP).',
      '機會石賭傳奇的預兆（不在稀有物品詞綴製作計算內）。',
    )];
  }
  if (d.includes('waystone') || lid.startsWith('omen_of_chaotic_')) {
    return [false, bi('Waystone-only Chaos crafting omen (outside equipment affix crafting MDP).', '僅限換界石的混沌石預兆（不在裝備詞綴製作計算內）。')];
  }
  if (d.includes('logbook') || lid.endsWith('_saga')) {
    return [false, bi('Expedition Logbook encounter/biome omen (non-crafting mapping utility).', '探險日誌遭遇／地形預兆（非製作用途）。')];
  }
  if (d.includes('when you die') || d.includes('low life')) {
    return [false, bi('Non-crafting survival/combat trigger omen.', '非製作用的生存／戰鬥觸發預兆（survival）。')];
  }
  return [false, bi('Non-crafting mapping/vendor/encounter utility omen.', '非製作用的地圖／商人／遭遇預兆。')];
}

export interface CraftOmensOptions {
  league?: string;
  /** Live prices (exalted); missing ones fall back to the bundled reference table. */
  prices?: PriceInput | null;
  includeLegacy?: boolean;
  engine?: ModPoolEngine;
}

/** List every Patch 0.5.5 crafting omen with modelled status, reason (zh/en) and price. Fast (< 20 ms). */
export function listCraftingOmens(opts: CraftOmensOptions = {}): CraftOmenCatalogReport {
  const engine = opts.engine ?? sharedPoolEngine();
  const includeLegacy = opts.includeLegacy ?? true;
  const opsByOmen = new Map<string, string[]>();
  for (const spec of engine.kernel.operatorsById.values()) {
    for (const omenId of spec.compatibleOmens) {
      let l = opsByOmen.get(omenId);
      if (!l) opsByOmen.set(omenId, (l = []));
      if (!l.includes(spec.kind)) l.push(spec.kind);
    }
  }
  const levers = engine.listLevers('omen', !includeLegacy);
  const ref = new Map<string, number>();
  for (const [k, v] of Object.entries(getReferenceCraftingPrices())) if (v >= 0) ref.set(normKey(k), v);
  const live = opts.prices == null ? null : typeof opts.prices === 'function' ? opts.prices : (k: string) => (opts.prices as Record<string, number>)[k];
  let liveHits = 0;
  const entries: CraftOmenEntry[] = levers.map(lv => {
    const ops = [...(opsByOmen.get(lv.leverId) ?? [])].sort();
    const [modeled, reason] = classifyOmenReason(lv, ops);
    let price: number | undefined;
    if (live) {
      for (const k of [lv.name, lv.leverId, normKey(lv.name)]) {
        const v = live(k);
        if (v != null && Number.isFinite(v) && v >= 0) {
          price = v;
          liveHits++;
          break;
        }
      }
    }
    price ??= ref.get(lv.leverId) ?? ref.get(normKey(lv.name));
    const zh = nameBi(lv.name).zh;
    return {
      leverId: lv.leverId, name: lv.name, zhName: zh !== lv.name ? zh : null, modeled, isActiveInPatch: lv.isActiveDropInPatch,
      compatibleOperators: ops, reason, description: lv.description.replace(/\n/g, ' ').trim(),
      priceExalted: price !== undefined ? round(Math.max(0, price), 3) : null,
    };
  });
  entries.sort((a, b) => {
    const ka = a.modeled ? 0 : a.isActiveInPatch ? 1 : 2;
    const kb = b.modeled ? 0 : b.isActiveInPatch ? 1 : 2;
    if (ka !== kb) return ka - kb;
    const na = a.name.toLowerCase();
    const nb = b.name.toLowerCase();
    return na < nb ? -1 : na > nb ? 1 : 0;
  });
  const modeled = entries.filter(e => e.modeled).length;
  return {
    patch: POE2_PATCH, league: opts.league ?? DEFAULT_LEAGUE, priceSource: liveHits > 0 ? 'live_prices' : 'reference_crafting_prices',
    totalOmens: entries.length, modeledCount: modeled, unmodeledCount: entries.length - modeled, omens: entries,
  };
}
