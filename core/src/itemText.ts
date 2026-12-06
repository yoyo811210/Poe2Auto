// Item text copied in game (Ctrl+C on an item) -> English text Path of Building can parse.
// English text is passed through (PoB reads the game's copy format itself). Text from the
// Taiwan client is translated line by line: labels, base / unique names (zh-names.json) and
// mod lines (the English <-> Chinese trade stat patterns, "#" for numbers).
import type { ZhNames } from './zhNames.ts';

export interface ItemTextResult {
  /** English text in the game's copy format. */
  text: string;
  lang: 'en' | 'zh';
  rarity?: string;
  name?: string;
  base?: string;
  /** Waystones / tablets: checked against the build instead of equipped. */
  isWaystone: boolean;
  /** Lines that could not be translated (left out). */
  dropped: string[];
}

const SEP = '--------';
const CJK = /[㐀-鿿]/;

/** True if the text looks like an item copied in game (English or Chinese client). */
export function looksLikeItemText(text: unknown): text is string {
  if (typeof text !== 'string' || text.length > 20000) return false;
  const t = text.replace(/\r/g, '').trimStart();
  return /^(Item Class|物品種類):/.test(t) && t.includes(SEP) && /^(Rarity|稀有度):/m.test(t);
}

const RARITY_ZH: Record<string, string> = { '中': 'Normal', '普通': 'Normal', '魔法': 'Magic', '稀有': 'Rare', '傳奇': 'Unique', '寶石': 'Gem', '通貨': 'Currency' };

// "label: value" property lines of the Taiwan client.
const LABEL_ZH: Array<[RegExp, string]> = [
  [/^物品等級:\s*/, 'Item Level: '],
  [/^品質:\s*/, 'Quality: '],
  [/^插槽:\s*/, 'Sockets: '],
  [/^護甲值:\s*/, 'Armour: '],
  [/^護甲:\s*/, 'Armour: '],
  [/^閃避值:\s*/, 'Evasion Rating: '],
  [/^能量護盾:\s*/, 'Energy Shield: '],
  [/^精魂:\s*/, 'Spirit: '],
  [/^格擋機率:\s*/, 'Block chance: '],
  [/^護符欄位:\s*/, 'Charm Slots: '],
  [/^換界石階級:\s*/, 'Waystone Tier: '],
  [/^地圖 階級:\s*/, 'Map Tier: '],
];

const TAG_KIND: Array<[RegExp, string]> = [
  [/^(implicit|固定詞綴|固定|隱性)$/i, ' (implicit)'],
  [/^(rune|符文)$/i, ' (rune)'],
  [/^(enchant|附魔|汙染附魔)$/i, ' (enchant)'],
  [/^(crafted|已工藝|desecrated|已褻瀆|fractured|已破裂)$/i, ''],
];

interface StatPattern { re: RegExp; en: string }
let cache: { zh: ZhNames; stats: StatPattern[]; bases: Map<string, string>; uniques: Map<string, string>; basesByLen: Array<[string, string]> } | undefined;

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function tables(zh: ZhNames) {
  if (cache?.zh === zh) return cache;
  const stats: StatPattern[] = [];
  for (const [en, z] of zh.stats ?? []) {
    if (!z.includes('#') && !CJK.test(z)) continue;
    // Pseudo stats ("+#% total to Fire Resistance") are trade-site sums, not item text.
    if (/\btotal\b|^\(pseudo\)/i.test(en)) continue;
    // "#" matches a number with an optional sign. Spaces are dropped on both sides: the client
    // puts them around numbers, the patterns mostly don't.
    const src = esc(z.replace(/\s+/g, '')).replace(/#/g, '([+-]?\\d+(?:\\.\\d+)?)');
    try { stats.push({ re: new RegExp(`^${src}$`), en: en.trim() }); } catch { /* skip odd patterns */ }
  }
  // Longest pattern first: "+#% to Fire Resistance" before "#% to Fire Resistance"-like prefixes.
  stats.sort((a, b) => b.re.source.length - a.re.source.length);
  const bases = new Map(Object.entries(zh.bases).map(([en, z]) => [z, en]));
  const uniques = new Map(Object.entries(zh.uniques).map(([en, z]) => [z, en]));
  const basesByLen = [...bases.entries()].sort((a, b) => b[0].length - a[0].length);
  cache = { zh, stats, bases, uniques, basesByLen };
  return cache;
}

/** Fills the English pattern with the numbers matched from the Chinese line. */
function fill(en: string, nums: string[]): string {
  let i = 0;
  return en.replace(/([+-]?)#/g, (_m, sign: string) => {
    const n = nums[i++] ?? '0';
    return sign ? sign + n.replace(/^[+-]/, '') : n;
  });
}

/** One Chinese mod line -> English, or undefined. */
export function translateModLine(line: string, zh: ZhNames): string | undefined {
  const timeless = timelessLine(line);
  if (timeless) return timeless;
  const { stats } = tables(zh);
  const s = line.replace(/\s+/g, '');
  for (const p of stats) {
    const m = s.match(p.re);
    if (m) return fill(p.en, m.slice(1));
  }
  return undefined;
}

/**
 * Timeless jewels (Undying Hate): the Taiwan text names the Abyssal lord in Chinese and gives the
 * seed number; the English line PoB reads is "Glorifying the defilement of N souls in tribute to
 * <lord>". The lords' Chinese names come from the official translation of their uniques
 * (阿姆那姆的邪眼 = Amanamu's Gaze, …).
 */
const ABYSS_LORDS: Array<[string, string]> = [['阿姆那姆', 'Amanamu'], ['骷髏馬克', 'Kulemak'], ['柯戈', 'Kurgal'], ['特克羅德', 'Tecrod'], ['烏拉曼', 'Ulaman']];
export function timelessLine(line: string): string | undefined {
  const s = line.replace(/\s+/g, '');
  const lord = ABYSS_LORDS.find(([zh]) => s.includes(zh));
  const num = /(\d[\d,]*)/.exec(s)?.[1]?.replace(/,/g, '');
  if (lord && num && /靈魂|魂/.test(s)) return `Glorifying the defilement of ${num} souls in tribute to ${lord[1]}`;
  if (/範圍內.*天賦.*深淵.*征服|被深淵.*征服/.test(s)) return 'Passives in radius are Conquered by the Abyssals';
  return undefined;
}

/** Strips Ctrl+Alt+C extras: "{ Prefix Modifier … }" headers and "(10-15)" roll ranges. */
function cleanAdvanced(lines: string[]): string[] {
  return lines
    .filter(l => !/^\{.*\}$/.test(l.trim()))
    .map(l => l.replace(/(\d)\((?:[+-]?\d+(?:\.\d+)?)[-–](?:[+-]?\d+(?:\.\d+)?)\)/g, '$1'));
}

export function toEnglishItemText(raw: string, zh?: ZhNames): ItemTextResult {
  const lines = cleanAdvanced(raw.replace(/\r/g, '').split('\n').map(l => l.trimEnd()));
  const isZh = /^物品種類:/.test(lines.find(l => l.trim()) ?? '');
  const isWaystone = lines.some(l => /^(Waystone Tier|換界石階級|Map Tier|地圖 階級):/.test(l.trim()));
  if (!isZh) {
    const rarity = lines.find(l => l.startsWith('Rarity: '))?.slice(8).trim();
    const sepAt = lines.indexOf(SEP);
    const head = lines.slice(0, sepAt < 0 ? lines.length : sepAt).filter(l => l && !/^(Item Class|Rarity):/.test(l));
    return {
      text: lines.join('\n'), lang: 'en', rarity, isWaystone, dropped: [],
      name: head.length > 1 ? head[0] : undefined, base: head[head.length - 1],
    };
  }
  if (!zh) throw new Error('Chinese item text needs the zh name tables');
  const t = tables(zh);
  const out: string[] = [];
  const dropped: string[] = [];
  let rarity = 'Rare';
  let name: string | undefined;
  let base: string | undefined;
  // Header: class, rarity, then name / base lines until the first separator.
  let i = 0;
  const header: string[] = [];
  for (; i < lines.length && lines[i] !== SEP; i++) {
    const l = lines[i].trim();
    if (!l) continue;
    if (l.startsWith('物品種類:')) continue;
    const r = l.match(/^稀有度:\s*(.+)$/);
    if (r) { rarity = RARITY_ZH[r[1].trim()] ?? 'Rare'; continue; }
    header.push(l);
  }
  const baseOf = (s: string): string | undefined => {
    const plain = s.replace(/^(精良的|卓越|異常的|相異的|幻影的)\s*/, '');
    if (t.bases.has(plain)) return t.bases.get(plain);
    for (const [z, en] of t.basesByLen) if (plain.includes(z)) return en; // magic: affixes around the base
    return undefined;
  };
  out.push(`Rarity: ${rarity}`);
  if (rarity === 'Unique') {
    name = t.uniques.get(header[0]) ?? header[0];
    base = header[1] ? baseOf(header[1]) : undefined;
    if (!t.uniques.has(header[0])) dropped.push(header[0]);
    out.push(name);
    if (base) out.push(base);
  } else if (rarity === 'Rare') {
    name = 'Rare Item';
    base = baseOf(header[header.length - 1] ?? '');
    out.push(name);
    if (base) out.push(base);
  } else {
    base = baseOf(header[header.length - 1] ?? '');
    if (base) out.push(base);
  }
  if (!base) dropped.push(header[header.length - 1] ?? '');
  // Sections: properties, requirements, mods.
  let inRequirements = false;
  for (; i < lines.length; i++) {
    const l = lines[i].trim();
    if (l === SEP) { out.push(SEP); inRequirements = false; continue; }
    if (!l) continue;
    if (l === '需求:' || l === '需求') { inRequirements = true; continue; }
    const lvl = l.match(/^(?:需求:\s*)?等級:?\s*(\d+)/);
    if (lvl && (inRequirements || l.startsWith('需求'))) { out.push(`Requires: Level ${lvl[1]}`); continue; }
    if (inRequirements || l.startsWith('需求:')) continue; // attribute requirements come from the base
    if (l === '已汙染') { out.push('Corrupted'); continue; }
    if (l === '已複製') { out.push('Mirrored'); continue; }
    if (l === '未鑑定' || /^未鑑定/.test(l)) { out.push('Unidentified'); continue; }
    const label = LABEL_ZH.find(([re]) => re.test(l));
    if (label) {
      out.push(label[1] + l.replace(label[0], '').replace(/\s*\(.*\)\s*$/, ''));
      continue;
    }
    // Mod line, maybe tagged "(implicit)" / "(符文)".
    let body = l;
    let tag = '';
    const tm = l.match(/^(.*?)\s*\(([^()]+)\)$/);
    if (tm) {
      const kind = TAG_KIND.find(([re]) => re.test(tm[2].trim()));
      if (kind) { body = tm[1]; tag = kind[1]; }
    }
    if (!CJK.test(body)) { out.push(body + tag); continue; }
    const en = translateModLine(body, zh);
    if (en) out.push(en + tag);
    else dropped.push(l);
  }
  return { text: out.join('\n'), lang: 'zh', rarity, name, base, isWaystone, dropped };
}
