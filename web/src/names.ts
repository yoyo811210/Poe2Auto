// Chinese (Taiwan server) names for item bases, uniques and gems. The engine (PoB) only knows
// English names, so the UI translates them for display when the language is 中文.
// Bundled map from scripts/update-zh-names.mjs; the desktop app hands over its daily refresh.
import zhNames from '../../shared/zh-names.json';
// Every passive's Chinese name, from the game data (scripts/update-passive-names.mjs).
import zhPassives from '../../shared/zh-passives.json';
const allPassives = zhPassives as unknown as { ids: Record<string, string>; names: Record<string, string> };
// Effect texts from the game's stat descriptions (same script): fills what the trade texts lack.
import zhStatDesc from '../../shared/zh-stat-desc.json';
const gameStats = (zhStatDesc as unknown as { stats: Array<[string, string]> }).stats;
import { getLang } from './i18n.ts';
// Every gem's in-game description, English and Chinese (scripts/update-gem-text.mjs).
import gemTextData from '../../shared/gem-text.json';
const gemTexts = (gemTextData as unknown as { gems: Record<string, { en?: string; zh?: string; zhName?: string }> }).gems;

interface ZhLookup {
  bases: Record<string, string>; uniques: Record<string, string>; gems: Record<string, string>;
  stats?: Array<[string, string]>; passiveIds?: Record<string, string>; passives?: Record<string, string>;
}
let map = zhNames as unknown as ZhLookup;
// Every base and unique name from the official game data (scripts/update-zh-game-names.mjs): used
// where the trade-site names above have none (bases and runes added in newer patches).
import zhGameNames from '../../shared/zh-game-names.json';
const game = zhGameNames as unknown as {
  bases: Record<string, string>; uniques: Record<string, string>;
  monsters: Record<string, string>; areas: Record<string, string>; labels: Record<string, string>;
};
// PoB sometimes drops diacritics ("Mjolner" for "Mjölner"): match those too.
const plain = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '');
let gamePlain: { bases: Record<string, string>; uniques: Record<string, string> } | undefined;
function gameName(kind: 'bases' | 'uniques', en: string): string | undefined {
  const direct = game[kind][en];
  if (direct) return direct;
  gamePlain ??= {
    bases: Object.fromEntries(Object.entries(game.bases).map(([k, v]) => [plain(k), v])),
    uniques: Object.fromEntries(Object.entries(game.uniques).map(([k, v]) => [plain(k), v])),
  };
  return gamePlain[kind][plain(en)];
}
const zhBase = (en: string): string | undefined => map.bases[en] ?? gameName('bases', en);
const zhUnique = (en: string): string | undefined => map.uniques[en] ?? gameName('uniques', en);

export function setZhNames(next: unknown): void {
  const m = next as Partial<ZhLookup> | null | undefined;
  if (m && m.bases && m.uniques && m.gems) map = m as ZhLookup;
}

const zh = () => getLang() === 'zh';

/** Skill / support gem name. PoB support names sometimes end in " Support". */
const GEM_ALIAS: Record<string, [string, string]> = { 'Tamed Companion': ['Tame Beast', '（同伴）'], 'Summon Spectre': ['Bind Spectre', '（幽魂）'] };

export function gemName(en?: string): string {
  if (!en) return '';
  if (!zh()) return en;
  const base = en.replace(/ Support$/, '');
  const found = map.gems[en] ?? map.gems[base] ?? gemTexts[en]?.zhName ?? gemTexts[base]?.zhName;
  if (found) return found;
  // PoB's names for the companion / spectre a gem summons: the official name of that gem.
  const via = GEM_ALIAS[en];
  if (via) { const z = gemTexts[via[0]]?.zhName ?? map.gems[via[0]]; if (z) return `${z}${via[1]}`; }
  return en;
}

/** The gem's in-game description in the UI language (falls back to English). */
const classNames = (gemTextData as unknown as { classes?: Record<string, string> }).classes ?? {};

/** Class or ascendancy name in the UI language (official names from the game data). */
export function classLabel(en?: string | null): string {
  if (!en) return '';
  return zh() ? classNames[en] ?? en : en;
}

export function gemText(en?: string): string | undefined {
  if (!en) return undefined;
  const g = gemTexts[en] ?? gemTexts[en.replace(/ Support$/, '')];
  if (!g) return undefined;
  return zh() ? g.zh ?? g.en : g.en;
}

export function baseName(en?: string): string {
  if (!en) return '';
  return zh() ? zhBase(en) ?? en : en;
}

export function uniqueName(en?: string): string {
  if (!en) return '';
  return zh() ? zhUnique(en) ?? en : en;
}

/**
 * Display name of an item. Uniques get their Chinese name; rares keep their random name
 * (it can't be translated) followed by the Chinese base.
 */
export function itemName(it: { name?: string; title?: string; base?: string; rarity?: string }): string {
  const name = it.name ?? '';
  if (!zh()) return name;
  const rarity = (it.rarity ?? '').toUpperCase();
  const u = (rarity === 'UNIQUE' || rarity === 'RELIC') && it.title ? zhUnique(it.title) : undefined;
  if (u) return u;
  const b = it.base ? zhBase(it.base) : undefined;
  if (it.base && b) {
    if (it.title && it.title !== it.base) return `${it.title}，${b}`;
    return name.replace(it.base, b).replace(', ', '，');
  }
  // Plans: "Title, Base" or "Base" strings without separate fields.
  const parts = name.split(', ');
  if (parts.length === 2) {
    const [title, base] = parts;
    const tu = zhUnique(title);
    if (tu) return tu;
    const tb = zhBase(base);
    if (tb) return `${title}，${tb}`;
  }
  return zhUnique(name) ?? zhBase(name) ?? name;
}

/** Monster name (companions, spectres); English when the game data has none. */
export function monsterName(en: string): string {
  return zh() ? game.monsters[en] ?? en : en;
}

/** Spawn area as PoB writes it: "Keth (Act 2)", "Mesa (Map)" or "Found in Maps". */
export function areaName(en: string): string {
  if (!zh()) return en;
  if (en === 'Found in Maps') return '異界中可遇到';
  const [, name, where] = /^(.*?)\s*(?:\((Act \d+|Map)\))?$/.exec(en) ?? [];
  const found = name ? game.areas[name] : undefined;
  const suffix = !where ? '' : where === 'Map' ? '（異界）' : `（第 ${where.slice(4)} 章）`;
  return `${found ?? name ?? en}${suffix}`;
}

/** Item property line from the international trade site: "Physical Damage: 10-20". */
export function propLine(line: string): string {
  if (!zh()) return line;
  const [, label, rest] = /^([^:]+)(:.*)?$/.exec(line) ?? [];
  const found = label ? game.labels[label.trim()] : undefined;
  return found ? `${found}${rest ?? ''}` : line;
}

const SLOT_ZH: Record<string, string> = {
  'Weapon 1': '主手', 'Weapon 2': '副手', 'Weapon 1 Swap': '主手（切換）', 'Weapon 2 Swap': '副手（切換）',
  Helmet: '頭盔', 'Body Armour': '胸甲', Gloves: '手套', Boots: '鞋子', Amulet: '項鍊',
  'Ring 1': '戒指 1', 'Ring 2': '戒指 2', 'Ring 3': '戒指 3', Belt: '腰帶',
  'Flask 1': '藥劑 1', 'Flask 2': '藥劑 2', 'Charm 1': '護身符 1', 'Charm 2': '護身符 2', 'Charm 3': '護身符 3',
};

/** Gear slot label (PoB slot names are English). */
export function slotLabel(slot?: string): string {
  if (!slot) return '';
  return zh() ? SLOT_ZH[slot] ?? slot.replace(/^Jewel/, '珠寶') : slot;
}

// ---------------------------------------------------------------------------
// Mod / stat lines: PoB writes English ("+80 to Accuracy Rating"); the game's own Chinese text is
// looked up by pattern (numbers -> "#") and the numbers are put back in order.
// ---------------------------------------------------------------------------
const NUM = /[+-]?\d+(?:\.\d+)?/g;
const norm = (s: string) => s.replace(/[+-]?#/g, '#').replace(/\s+/g, ' ').trim().toLowerCase();
let statIndex: { src: ZhLookup; map: Map<string, string> } | undefined;

function statMap(): Map<string, string> {
  if (statIndex?.src === map) return statIndex.map;
  const m = new Map<string, string>();
  for (const [en, zhText] of [...(map.stats ?? []), ...gameStats]) {
    const k = norm(en);
    if (!m.has(k)) m.set(k, zhText);
  }
  statIndex = { src: map, map: m };
  return m;
}

/** Chinese text for one mod line, or the line itself when no translation is known. */
export function modLine(line: string): string {
  if (!zh() || !line) return line;
  const nums = line.match(NUM) ?? [];
  const template = line.replace(NUM, '#');
  const m = statMap();
  const hit = m.get(norm(template)) ?? m.get(norm(template.replace(/\s*\([^)]*\)\s*$/, '')));
  if (!hit) {
    const granted = /^Grants Skill: (.+)$/.exec(line);
    return granted ? `賦予技能: ${gemName(granted[1])}` : line;
  }
  let i = 0;
  // "#" takes the next number; "{i}" / "{+i}" (Chinese word order differs) takes number i.
  return hit.replace(/([+-]?)#|\{(\+?)(\d+)\}/g, (_all, sign: string | undefined, plus: string | undefined, idx: string | undefined) => {
    const n = idx !== undefined ? nums[Number(idx)] ?? '#' : nums[i++] ?? '#';
    const s = idx !== undefined ? plus : sign;
    return s ? s + n.replace(/^[+-]/, '') : n;
  }).trim();
}

export const modLines = (lines?: string[]) => (lines ?? []).map(modLine);

/** Like modLine, for lines with roll ranges as on the unique list ("+(60-80) to maximum Life"). */
export function rangedModLine(line: string): string {
  if (!zh() || !line.includes('(')) return modLine(line);
  const ranges: string[] = [];
  const marked = line.replace(/\((-?\d+(?:\.\d+)?)-(-?\d+(?:\.\d+)?)\)/g, (_all, a: string, b: string) => {
    ranges.push(`(${a}-${b})`);
    return String(90001 + ranges.length - 1);
  });
  if (!ranges.length) return modLine(line);
  return modLine(marked).replace(/9000\d/g, m => ranges[Number(m) - 90001] ?? m);
}

/** Passive node name: notables by node id or English name. */
export function passiveName(en: string, id?: number | string): string {
  if (!zh()) return en;
  const key = id !== undefined ? String(id) : undefined;
  return (key && (allPassives.ids[key] ?? map.passiveIds?.[key])) || allPassives.names[en] || map.passives?.[en] || en;
}

/** Title for a passive node: its Chinese name, or for small nodes without one, their first stat. */
export function passiveTitle(node: { name: string; id?: number | string; kind?: string; stats?: string[] }): string {
  const name = passiveName(node.name, node.id);
  if (name !== node.name || !zh()) return name;
  const first = node.stats?.[0];
  if ((node.kind === 'normal' || node.kind === 'attribute') && first && modLine(first) !== first) return modLine(first);
  return name;
}
