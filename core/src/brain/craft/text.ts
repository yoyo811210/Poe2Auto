// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
// Bilingual (Traditional Chinese / English) text helpers and error types for the crafting module.
import { rows } from '../db.ts';

/** Human-readable text in both UI languages. */
export interface Bi {
  zh: string;
  en: string;
}

export function bi(en: string, zh: string): Bi {
  return { zh, en };
}

/** Same text in both languages (game ids, numbers, untranslated English names). */
export function same(text: string): Bi {
  return { zh: text, en: text };
}

export function joinBi(parts: readonly Bi[], sepEn: string, sepZh: string = sepEn): Bi {
  return { en: parts.map(p => p.en).join(sepEn), zh: parts.map(p => p.zh).join(sepZh) };
}

/** An error whose message is written for the user, in both languages. `message` is the English text. */
export class CraftError extends Error {
  text: Bi;
  constructor(text: Bi) {
    super(text.en);
    this.name = 'CraftError';
    this.text = text;
  }
}

/** A currency/omen that was removed from PoE2 (or never existed there, like PoE1 Scouring). */
export class RemovedLeverError extends CraftError {
  constructor(text: Bi) {
    super(text);
    this.name = 'RemovedLeverError';
  }
}

let zhByEn: Map<string, string> | undefined;
let enByZh: Map<string, string> | undefined;

function loadNames(): void {
  if (zhByEn) return;
  zhByEn = new Map();
  enByZh = new Map();
  const prio: Record<string, number> = { 'zh-TW': 0, 'zh-CN': 1, 'zh-TW-s': 2 };
  const best = new Map<string, number>();
  for (const r of rows<{ en_name: string; locale: string; zh_name: string; category: string }>(
    "SELECT en_name, locale, zh_name, category FROM entity_names WHERE category = 'base_item'",
  )) {
    const zh = (r.zh_name ?? '').trim();
    if (!zh) continue;
    if (!enByZh.has(zh)) enByZh.set(zh, r.en_name);
    const p = prio[r.locale] ?? 9;
    const prev = best.get(r.en_name);
    if (prev === undefined || p < prev) {
      best.set(r.en_name, p);
      zhByEn.set(r.en_name, zh);
    }
  }
}

/** Official Taiwan name of a base item / currency / omen / essence, or the English name when unknown. */
export function zhName(en: string): string {
  loadNames();
  return zhByEn!.get(en) ?? en;
}

/** Translate a Chinese base / currency name back to English (exact match), else return the input. */
export function enFromZh(text: string): string {
  if (!/[㐀-鿿]/.test(text)) return text;
  loadNames();
  return enByZh!.get(text.trim()) ?? text;
}

/** Bilingual name of a game entity. */
export function nameBi(en: string): Bi {
  return { en, zh: zhName(en) };
}

/** "Lever + Omen + Omen" action label. */
export function actionLabelBi(lever: string, omens: readonly string[] = []): Bi {
  return joinBi([nameBi(lever), ...omens.map(nameBi)], ' + ');
}

export const RARITY_ZH: Record<string, string> = {
  normal: '普通',
  magic: '魔法',
  rare: '稀有',
  unique: '傳奇',
};

export const SIDE_ZH: Record<string, string> = {
  prefix: '前綴',
  suffix: '後綴',
  any: '任意',
};

export function rarityBi(r: string): Bi {
  return { en: r.charAt(0).toUpperCase() + r.slice(1), zh: RARITY_ZH[r] ?? r };
}

/** Python-style `f"{x:.1%}"`. */
export function pct(x: number, digits = 1): string {
  return `${(x * 100).toFixed(digits)}%`;
}

/** Python-style round(x, n) (half away from zero; close enough for display values). */
export function round(x: number, n = 0): number {
  if (!Number.isFinite(x)) return x;
  const f = 10 ** n;
  return Math.round(x * f) / f;
}

/**
 * Mod weights come from community reverse-engineering (modsview / poe2db), not from GGG.
 * Every result that depends on them carries this so the UI can say so.
 */
export interface WeightsInfo {
  communityEstimated: true;
  source: string;
  note: Bi;
}

export const WEIGHTS_INFO: WeightsInfo = {
  communityEstimated: true,
  source: 'poe2brain mod_tiers (modsview community weights + weights_overrides, patch 0.5.5)',
  note: bi(
    'Mod weights are community-estimated (reverse-engineered), not official; odds and costs are estimates.',
    '詞綴權重為社群推估（逆向工程）數值，並非官方資料；機率與成本僅供參考。',
  ),
};
