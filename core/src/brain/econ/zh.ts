// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
// Chinese clipboard / query normalisation (i18n/modifiers.py, i18n/catalog.py, i18n/resolver.py).
// poe2brain targets the mainland (Simplified) client. Poe2Auto users are on the Taiwan server, so this
// port adds: zh-TW nameplate lookups from entity_names, a Traditional->Simplified character table
// (derived from entity_names zh-TW vs zh-TW-s, like poe2brain's t2s_char_table) used before matching the
// Simplified zh_item_modifiers templates, and optional Taiwan stat patterns (shared/zh-names.json
// "stats", from Exiled-Exchange-2 cmn-Hant) which match Taiwan mod wording directly.
import { rows } from '../db.ts';
import type { ZhNames } from '../../zhNames.ts';
import { translateModLine } from '../../itemText.ts';
import { JEWEL_BASE_ZH_TO_EN, MAINLAND_UNIQUE_NAMES, ZH_ITEM_CLASS_MAP, ZH_RARITY_MAP, ZH_TO_EN_ALIASES } from './zhData.ts';

const CJK_RE = /[㐀-鿿豈-﫿]/;
const NUMBER_RE = /[+-]?\d+(?:\.\d+)?/g;
const TAGS_RE = /^(?:\{[^}\n]+\})*/;
const INLINE_MARKUP_RE = /\[(?:[^|\]]+\|)?([^\]]+)\]/g;
const GENDER_PREFIX_RE = /<<[^>]+>>/g;

export const containsCjk = (text: string): boolean => CJK_RE.test(text);

export function stripInlineMarkup(text: string): string {
  if (!text) return '';
  return text.replace(INLINE_MARKUP_RE, '$1').replace(GENDER_PREFIX_RE, '').split(/\s+/).filter(Boolean).join(' ');
}

/** Lookup key: full-width punctuation folded, whitespace removed. */
export const zhKey = (s: string): string => s.replace(/（/g, '(').replace(/）/g, ')').replace(/：/g, ':').replace(/\s+/g, '');

/** Taiwan item class names not in poe2brain's (mostly mainland) table. */
const TW_ITEM_CLASS_EXTRA: Record<string, string> = {
  '護符': 'Charms', '咒符': 'Charms', '生命藥劑': 'Life Flasks', '魔力藥劑': 'Mana Flasks',
  '單手劍': 'One Hand Swords', '雙手劍': 'Two Hand Swords', '單手斧': 'One Hand Axes', '雙手斧': 'Two Hand Axes',
  '單手錘': 'One Hand Maces', '雙手錘': 'Two Hand Maces', '爪': 'Claws', '匕首': 'Daggers', '矛': 'Spears', '長矛': 'Spears',
  '連枷': 'Flails', '十字弓': 'Crossbows', '盾': 'Shields', '換界石': 'Waystones', '項鍊': 'Amulets', '鞋子': 'Boots',
  '長靴': 'Boots', '頭盔': 'Helmets', '胸甲': 'Body Armours', '輕盾': 'Bucklers', '法器': 'Foci', '戰杖': 'Quarterstaves',
  '征戰杖': 'Quarterstaves', '後援寶石': 'Support Gems', '異界石板': 'Tablets', '符文': 'Runes', '魂核': 'Soul Cores',
  '預兆': 'Omens', '神像': 'Idols', '試煉硬幣': 'Trial Coins', '地圖碎片': 'Map Fragments', '裂痕石': 'Breachstones',
  '遺物': 'Relics', '聖物': 'Relics', '探險日誌': 'Expedition Logbooks', '未切割的技能寶石': 'Uncut Skill Gems',
  '未切割的精魂寶石': 'Uncut Spirit Gems', '未切割的輔助寶石': 'Uncut Support Gems', '可堆疊通貨': 'Stackable Currency',
};
const TW_RARITY_EXTRA: Record<string, string> = { '中': 'Normal', '一般': 'Normal', '普通': 'Normal' };

interface ZhCatalog {
  templates: Map<string, string>;
  canonicalZhToEn: Map<string, string>;
  buildNames: Map<string, Map<string, string>>;
  passiveZhToEn: Map<string, string>;
  /** zh-TW / zh-CN nameplate name (zhKey) -> English, for bases, uniques, currencies, gems. */
  nameToEn: Map<string, string>;
  /** English -> zh-TW display name. */
  enToTw: Map<string, string>;
  t2s: Map<string, string>;
  /** zh-TW names sorted longest first, for finding a base inside a magic item name. */
  twBasesDesc: Array<[string, string]>;
}

let catalog: ZhCatalog | undefined;

function zhCatalog(): ZhCatalog {
  if (catalog) return catalog;
  const templates = new Map<string, string>();
  for (const r of rows<{ zh_template: string; en_template: string }>('SELECT zh_template, en_template FROM zh_item_modifiers')) templates.set(String(r.zh_template), String(r.en_template));
  const candidates = new Map<string, Set<string>>();
  const addCand = (zh: string, en: string) => { const s = candidates.get(zh); if (s) s.add(en); else candidates.set(zh, new Set([en])); };
  const buildNames = new Map<string, Map<string, string>>();
  for (const r of rows<{ category: string; en_name: string; zh_name: string }>('SELECT category, en_name, zh_name FROM zh_build_names')) {
    let m = buildNames.get(r.category);
    if (!m) { m = new Map(); buildNames.set(r.category, m); }
    m.set(r.en_name, r.zh_name);
    addCand(r.zh_name, r.en_name);
  }
  const passiveZhToEn = new Map<string, string>();
  for (const [en, zh] of buildNames.get('passive') ?? []) if (!passiveZhToEn.has(zh)) passiveZhToEn.set(zh, en);
  const nameToEn = new Map<string, string>();
  const enToTw = new Map<string, string>();
  const variants = new Map<string, string[]>();
  const live = new Set(rows<{ name: string }>('SELECT name FROM uniques WHERE is_live_poe2 = 1').map(r => r.name));
  for (const r of rows<{ category: string; en_name: string; locale: string; zh_name: string }>('SELECT category, en_name, locale, zh_name FROM entity_names ORDER BY rowid')) {
    addCand(r.zh_name, r.en_name);
    if (r.category === 'passive' && !passiveZhToEn.has(r.zh_name)) passiveZhToEn.set(r.zh_name, r.en_name);
    if (['base_item', 'unique', 'currency', 'skill'].includes(r.category)) {
      if (r.category !== 'unique' || live.has(r.en_name)) {
        const k = zhKey(r.zh_name);
        if (!nameToEn.has(k)) nameToEn.set(k, r.en_name);
      }
    }
    if (r.locale === 'zh-TW' && !enToTw.has(r.en_name)) enToTw.set(r.en_name, r.zh_name);
    const vk = `${r.category}\u0000${r.en_name}\u0000${r.locale}`;
    const v = variants.get(vk);
    if (v) v.push(r.zh_name); else variants.set(vk, [r.zh_name]);
  }
  for (const [zh, en] of Object.entries(MAINLAND_UNIQUE_NAMES)) if (!nameToEn.has(zhKey(zh))) nameToEn.set(zhKey(zh), en);
  for (const [zh, en] of Object.entries(JEWEL_BASE_ZH_TO_EN)) if (!nameToEn.has(zhKey(zh))) nameToEn.set(zhKey(zh), en);
  const canonicalZhToEn = new Map<string, string>();
  for (const [zh, s] of candidates) if (s.size === 1) canonicalZhToEn.set(zh, [...s][0]);
  // Character-level Traditional -> Simplified table: zh-TW vs zh-TW-s (same name, Simplified script).
  const t2sChars = new Map<string, Set<string>>();
  for (const [vk, twList] of variants) {
    if (!vk.endsWith('\u0000zh-TW')) continue;
    const sList = variants.get(vk.slice(0, -'zh-TW'.length) + 'zh-TW-s') ?? [];
    for (let i = 0; i < Math.min(twList.length, sList.length); i++) {
      const tw = [...twList[i]], s = [...sList[i]];
      if (tw.length !== s.length) continue;
      for (let j = 0; j < tw.length; j++) {
        if (tw[j] === s[j]) continue;
        const set = t2sChars.get(tw[j]);
        if (set) set.add(s[j]); else t2sChars.set(tw[j], new Set([s[j]]));
      }
    }
  }
  const t2s = new Map<string, string>();
  for (const [c, set] of t2sChars) if (set.size === 1) t2s.set(c, [...set][0]);
  const twBasesDesc: Array<[string, string]> = [];
  for (const [vk, list] of variants) {
    const [cat, en, loc] = vk.split('\u0000');
    if (cat === 'base_item' && loc === 'zh-TW') for (const z of list) if (z.length >= 2) twBasesDesc.push([zhKey(z), en]);
  }
  twBasesDesc.sort((a, b) => b[0].length - a[0].length);
  catalog = { templates, canonicalZhToEn, buildNames, passiveZhToEn, nameToEn, enToTw, t2s, twBasesDesc };
  return catalog;
}

/** Traditional -> Simplified, character by character (only unambiguous characters are mapped). */
export function toSimplified(text: string): string {
  const { t2s } = zhCatalog();
  let out = '';
  for (const ch of text) out += t2s.get(ch) ?? ch;
  return out;
}

/** English game name -> Taiwan display name (entity_names zh-TW), or undefined. */
export function twName(en: string): string | undefined {
  return zhCatalog().enToTw.get(en);
}

/** Exact Chinese (Taiwan or mainland) item / unique / currency / gem name -> English. */
export function zhNameToEn(name: string, zhNames?: ZhNames): string | undefined {
  const s = name.trim();
  if (ZH_TO_EN_ALIASES[s]) return ZH_TO_EN_ALIASES[s];
  const cat = zhCatalog();
  const k = zhKey(s);
  const hit = cat.nameToEn.get(k);
  if (hit) return hit;
  if (zhNames) {
    for (const group of [zhNames.uniques, zhNames.bases, zhNames.gems]) {
      for (const [en, z] of Object.entries(group)) if (zhKey(z) === k) return en;
    }
  }
  const simp = toSimplified(s);
  if (simp !== s) {
    if (ZH_TO_EN_ALIASES[simp]) return ZH_TO_EN_ALIASES[simp];
    const h2 = cat.nameToEn.get(zhKey(simp));
    if (h2) return h2;
  }
  // Waystone (Tier N) / Uncut gem (Level N) names that are not in the table.
  const m = /^(.*?)\((階級|阶级|等級|等级)(\d+)\)$/.exec(k);
  if (m) {
    const head = zhNameToEn(m[1], zhNames);
    if (head) return `${head} (${m[2].startsWith('階') || m[2].startsWith('阶') ? 'Tier' : 'Level'} ${m[3]})`;
  }
  return undefined;
}

function findBaseInName(name: string): string | undefined {
  const k = zhKey(name);
  for (const [z, en] of zhCatalog().twBasesDesc) if (k.includes(z)) return en;
  return undefined;
}

// ---------------------------------------------------------------------------------------------
// canonical_item_modifier (Simplified templates)

const ZH_DMG_TYPES: Record<string, string> = { '物理': 'Physical', '火焰': 'Fire', '冰霜': 'Cold', '冰冷': 'Cold', '闪电': 'Lightning', '混沌': 'Chaos' };

const CN_CLIENT_MOD_PATTERNS: Array<[RegExp, (m: RegExpMatchArray) => string]> = [
  [/^具有 (\d+) 个咒符位$/, m => `Has ${m[1]} Charm Slot`],
  [/^(回复速度|充能次数)(提高|降低) (\d+)%$/, m => `${m[3]}% ${m[2] === '提高' ? 'increased' : 'reduced'} ${m[1] === '回复速度' ? 'Recovery rate' : 'Charges'}`],
  [/^(?:护符|咒符)每秒获得 (\d+(?:\.\d+)?) 次充能$/, m => `Charms gain ${m[1]} Charges per second`],
  [/^(\d+) 个毁面首领$/, m => `${m[1]} Broken Boss Faces`],
  [/^生命药剂回复总降 (\d+)%$/, m => `${m[1]}% less Life Flask Recovery`],
  [/^符文结界全满时，所有元素抗性上限 \+(\d+)%$/, m => `+${m[1]}% to all Maximum Elemental Resistances while on Full Runic Ward`],
  [/^若你近期内造成过暴击，则符文结界回复速度提高 (\d+)%$/, m => `${m[1]}% increased Runic Ward Recovery rate if you've dealt a Critical Hit Recently`],
  [/^你近期因击中失去的每 (\d+)% 符文结界上限，使符文结界再生率总增 (\d+)%，最多总增 (\d+)%$/, m => `${m[2]}% more Runic Ward Regeneration rate per ${m[1]}% of maximum Runic Ward lost to Hits Recently, up to ${m[3]}%`],
  [/^每消耗总计 (\d+) 点怒火，获得 (\d+) 点德鲁伊之力$/, m => `Gain ${m[2]} Druidic Prowess per ${m[1]} Rage Spent`],
  [/^赞颂以阿曼娜姆之名亵渎的 (\d+) 个灵魂 范围内的天赋被深渊抑制 渎灵会使物品不稳定。?$/, m => `Glorifying the defilement of ${m[1]} souls in tribute to Amanamu\nPassives in radius are Conquered by the Abyssals\nDesecration makes this item unstable`],
  [/^纪念 (\d+) 件(欧罗什|沃拉娜)世系值得传唱的事迹 范围内的天赋被卡古兰抑制$/, m => `Remembrancing ${m[1]} songworthy deeds by the line of ${m[2] === '欧罗什' ? 'Olroth' : 'Vorana'}\nPassives in radius are Conquered by the Kalguur`],
  [/^收集元素灌注时有 (\d+)% 的几率 ?额外获得一个同类型的元素灌注$/, m => `${m[1]}% chance to gain an additional Infusion of the same type when you Collect an Elemental Infusion`],
  [/^召唤生物技能的保留效能降低 (\d+)%$/, m => `${m[1]}% reduced Reservation Efficiency of Minion Skills`],
  [/^召唤生物获得相当于物理伤害 (\d+)% 的额外(火焰|冰霜|闪电|混沌)伤害$/, m => `Minions Gain ${m[1]}% of Physical Damage as Extra ${ZH_DMG_TYPES[m[2]]} Damage`],
  [/^每有一级玩家等级，\+(\d+) 闪避值$/, m => `Has +${m[1]} to Evasion Rating per player level`],
  [/^每有一级玩家等级，\+(\d+) (?:能量护盾上限|最大能量护盾)$/, m => `Has +${m[1]} to maximum Energy Shield per player level`],
  [/^每有一级玩家等级，\+(\d+) 护甲值?$/, m => `Has +${m[1]} to Armour per player level`],
  [/^全局闪避值[与和]能量护盾总增 (\d+)%$/, m => `${m[1]}% more Global Evasion Rating and Energy Shield`],
  [/^全局护甲[与和]能量护盾总增 (\d+)%$/, m => `${m[1]}% more Global Armour and Energy Shield`],
  [/^全局护甲[与和]闪避值?总增 (\d+)%$/, m => `${m[1]}% more Global Armour and Evasion Rating`],
  [/^全局护甲[、，,]闪避值?[与和]能量护盾总增 (\d+)%$/, m => `${m[1]}% more Global Armour, Evasion and Energy Shield`],
];

const INVERSE_POLARITY: Array<[string, string, string, string]> = [['降低', '提高', 'increased', 'reduced'], ['总降', '总增', 'more', 'less']];

function substitutePlaceholders(template: string, values: string[]): string {
  let idx = 0;
  return template.replace(/\+#|#/g, token => {
    const val = values[idx++] ?? '';
    if (token === '+#' && !val.startsWith('+') && !val.startsWith('-')) return '+' + val;
    return val;
  });
}

const spaceCamel = (s: string): string => s.replace(/(?!^)(?=[A-Z])/g, ' ');

function translateSpecialCnLine(text: string): string | null {
  const cat = zhCatalog();
  const legacy = /^\[LegacyOf([A-Za-z]+)\|[^\]]+\]\s*继承$/.exec(text);
  if (legacy) return `Legacy of ${spaceCamel(legacy[1])}`;
  const fn = /^(?:\[[^|\]]+\|([^\]]+)\]|([^[\]\s]+))范围内的天赋可以在\s*未连结至天赋树的情况下配置$/.exec(text);
  if (fn) {
    const zhKs = (fn[1] || fn[2] || '').trim();
    const enKs = cat.passiveZhToEn.get(zhKs) ?? ZH_TO_EN_ALIASES[zhKs];
    if (enKs) return `Passives in Radius of ${enKs} can be Allocated\nwithout being connected to your tree`;
  }
  const an = /^配置\s*(?:\[([^|\]]+)\|([^\]]+)\]|([^[\]]+))$/.exec(text);
  if (an) {
    const zhTarget = (an[2] || an[3] || '').trim();
    let en = cat.passiveZhToEn.get(zhTarget) ?? ZH_TO_EN_ALIASES[zhTarget];
    if (!en && an[1]?.startsWith('DeliriumAnoint_')) en = spaceCamel(an[1].slice('DeliriumAnoint_'.length));
    if (en) return `Allocates ${en}`;
  }
  const ks = /^\[([A-Za-z][A-Za-z0-9_']*)\|([^\]]+)\]$/.exec(text);
  if (ks) {
    const en = cat.passiveZhToEn.get(ks[2].trim()) ?? spaceCamel(ks[1]);
    if (cat.buildNames.get('passive')?.has(en)) return `Allocates ${en}`;
  }
  return null;
}

function combinations(n: number, k: number): number[][] {
  const out: number[][] = [];
  const rec = (start: number, acc: number[]) => {
    if (acc.length === k) { out.push([...acc]); return; }
    for (let i = start; i < n; i++) { acc.push(i); rec(i + 1, acc); acc.pop(); }
  };
  rec(0, []);
  return out;
}

function product<T>(lists: T[][]): T[][] {
  return lists.reduce<T[][]>((acc, l) => acc.flatMap(a => l.map(x => [...a, x])), [[]]);
}

/** Translate a whole Simplified-Chinese mod line to English via the official templates (or return it unchanged). */
export function canonicalItemModifier(line: string): string {
  if (!containsCjk(line)) return line;
  const tags = TAGS_RE.exec(line)?.[0] ?? '';
  const rawBody = line.slice(tags.length).split(/\s+/).filter(Boolean).join(' ');
  const special = translateSpecialCnLine(rawBody);
  if (special) return tags + special;
  const strippedBody = stripInlineMarkup(rawBody);
  if (!containsCjk(strippedBody)) return tags + strippedBody;
  for (const [zhPrefix, enPrefix] of [['羁绊：', 'Bonded: '], ['羁绊:', 'Bonded: '], ['范围内的核心天赋同时提供 ', 'Notable Passive Skills in Radius also grant '], ['范围内的小型天赋同时提供 ', 'Small Passive Skills in Radius also grant ']]) {
    if (strippedBody.startsWith(zhPrefix)) {
      const inner = canonicalItemModifier(strippedBody.slice(zhPrefix.length).trim());
      if (!containsCjk(inner)) return tags + enPrefix + inner;
    }
  }
  const text = strippedBody.replace(/(?<=\d)-(?=\d)/g, ' - ');
  const { templates } = zhCatalog();
  const direct = templates.get(text);
  if (direct) return tags + direct;
  const spanVariants: Array<Array<[number, number]>> = [];
  for (const roll of text.matchAll(NUMBER_RE)) {
    let start = roll.index ?? 0;
    const end = start + roll[0].length;
    if (start > 0 && '+-'.includes(text[start]) && /\d/.test(text[start - 1])) start += 1;
    const opts: Array<[number, number]> = [[start, end]];
    if (text[start] === '+') opts.push([start + 1, end]);
    spanVariants.push(opts);
  }
  if (spanVariants.length >= 1 && spanVariants.length <= 6) {
    const matches = new Set<string>();
    for (let arity = 1; arity <= spanVariants.length; arity++) {
      for (const indices of combinations(spanVariants.length, arity)) {
        for (const chosen of product(indices.map(i => spanVariants[i]))) {
          const parts: string[] = [];
          const values: string[] = [];
          let cursor = 0;
          for (const [s, e] of chosen) {
            parts.push(text.slice(cursor, s), '#');
            values.push(text.slice(s, e));
            cursor = e;
          }
          parts.push(text.slice(cursor));
          const tpl = templates.get(parts.join(''));
          if (tpl && (tpl.match(/#/g) ?? []).length === arity) matches.add(substitutePlaceholders(tpl, values));
        }
      }
    }
    if (matches.size === 1) return tags + [...matches][0];
  }
  for (const [re, build] of CN_CLIENT_MOD_PATTERNS) {
    const m = text.match(re);
    if (m) return tags + build(m);
  }
  for (const [zhNeg, zhPos, enPos, enNeg] of INVERSE_POLARITY) {
    if (strippedBody.includes(zhNeg)) {
      const posEn = canonicalItemModifier(strippedBody.replace(zhNeg, zhPos));
      const re = new RegExp(`\\b${enPos}\\b`, 'i');
      if (!containsCjk(posEn) && re.test(posEn)) {
        return tags + posEn.replace(re, w => (w[0] === w[0].toUpperCase() ? enNeg[0].toUpperCase() + enNeg.slice(1) : enNeg));
      }
    }
  }
  return line;
}

/** Taiwan wording -> mainland wording, used when the T->S table alone does not hit a template. */
const TW_TO_CN_VOCAB: Array<[RegExp, string]> = [
  [/增加/g, '提高'], [/減少|减少/g, '降低'], [/最大生命/g, '生命上限'], [/最大魔力/g, '魔力上限'], [/最大能量護盾|最大能量护盾/g, '能量护盾上限'],
  [/更多/g, '总增'], [/更少/g, '总降'],
  // "附加 5 至 10" (Taiwan) -> "附加 5 - 10" (mainland range form).
  [/(\d)\s*至\s*(?=[+-]?\d)/g, '$1 - '],
];

/** One Chinese mod line (Taiwan or mainland) -> English, or undefined when nothing matched. */
export function translateZhModLine(line: string, zhNames?: ZhNames): string | undefined {
  if (!containsCjk(line)) return line;
  if (zhNames) {
    const tw = translateModLine(line, zhNames);
    if (tw) return tw;
  }
  const first = canonicalItemModifier(line);
  if (!containsCjk(first)) return first;
  const simp = toSimplified(line);
  const second = canonicalItemModifier(simp);
  if (!containsCjk(second)) return second;
  // Taiwan puts the verb before the number ("增加 10% 移動速度"); mainland after ("移动速度提高 10%").
  let swapped = simp;
  for (const [re, rep] of TW_TO_CN_VOCAB) swapped = swapped.replace(re, rep);
  const verbFirst = /^(提高|降低|总增|总降)\s*([+-]?\d+(?:\.\d+)?%)\s*(.+)$/.exec(swapped);
  if (verbFirst) swapped = `${verbFirst[3]}${verbFirst[1]} ${verbFirst[2]}`;
  const third = canonicalItemModifier(swapped);
  if (!containsCjk(third)) return third;
  const plus = /^([+-]?\d+(?:\.\d+)?%?)\s*(.+)$/.exec(swapped);
  if (plus) {
    const fourth = canonicalItemModifier(`${plus[2]} ${plus[1]}`.trim());
    if (!containsCjk(fourth)) return fourth;
    const fifth = canonicalItemModifier(`${plus[1]} ${plus[2]}`);
    if (!containsCjk(fifth)) return fifth;
  }
  return undefined;
}

// ---------------------------------------------------------------------------------------------
// normalize_zh_item_clipboard

const INLINE_ROLL_ZH_RE = /((?<![\d)])[+-]?\d+(?:\.\d+)?)(\([+-]?\d+(?:\.\d+)?(?:-[+-]?\d+(?:\.\d+)?)?\))/g;

/** Translate a mod line while keeping Ctrl+Alt+C "(min-max)" rolls attached to their numbers. */
function translateWithRolls(body: string, zhNames?: ZhNames): string | undefined {
  const rolls: Array<[string, string]> = [];
  const clean = body.replace(INLINE_ROLL_ZH_RE, (_m, val: string, rng: string) => { rolls.push([val, rng]); return val; });
  const en = translateZhModLine(clean, zhNames);
  if (en === undefined || !rolls.length) return en;
  let i = 0;
  return en.replace(/[+-]?\d+(?:\.\d+)?/g, num => {
    if (i < rolls.length && num.replace(/^\+/, '') === rolls[i][0].replace(/^\+/, '')) return num + rolls[i++][1];
    return num;
  });
}

const TAG_MAP: Array<[RegExp, string]> = [
  [/^(破裂|已破裂|fractured)$/i, ' (fractured)'], [/^(褻瀆|亵渎|已褻瀆|desecrated)$/i, ' (desecrated)'],
  [/^(符文|rune|已加入符文|added rune)$/i, ' (rune)'], [/^(固定詞綴|固定词缀|固定|隱性|基底|implicit)$/i, ' (implicit)'],
  [/^(附魔|汙染附魔|污染附魔|enchant)$/i, ' (enchant)'], [/^(工藝|已工藝|工艺|crafted)$/i, ' (crafted)'],
];

function translateModHeader(line: string): string {
  return line
    .replace(/：/g, ':')
    .replace(/前綴|前缀/g, 'Prefix').replace(/後綴|后缀/g, 'Suffix')
    .replace(/固定/g, 'Implicit').replace(/傳奇|传奇/g, 'Unique')
    .replace(/破裂/g, 'Fractured ').replace(/褻瀆|亵渎/g, 'Desecrated ').replace(/工藝|工艺/g, 'Crafted ')
    .replace(/汙染強化|污染强化|腐化強化/g, 'Corruption Enhancement').replace(/強化|强化/g, 'Enhancement')
    .replace(/階級|阶级/g, 'Tier').replace(/等級|等级|階|阶/g, 'Rank')
    .replace(/詞綴|词缀|屬性|属性|修飾|修饰/g, ' Modifier')
    .replace(/[㐀-鿿]+(?=[^"]*(?:"[^"]*"[^"]*)*$)/g, '')
    .replace(/\s+/g, ' ').replace(/\{ /, '{ ').trim();
}

const PROP_LABELS: Array<[string[], string]> = [
  [['物品類別', '物品类别', '物品種類', '物品种类'], 'Item Class'],
  [['稀有度'], 'Rarity'],
  [['物品等級', '物品等级'], 'Item Level'],
  [['區域等級', '区域等级'], 'Area Level'],
  [['堆疊數量', '堆叠数量'], 'Stack Size'],
  [['品質', '品质'], 'Quality'],
  [['插槽'], 'Sockets'],
  [['能量護盾', '能量护盾'], 'Energy Shield'],
  [['護甲', '护甲', '護甲值', '护甲值'], 'Armour'],
  [['閃避值', '闪避值', '閃避', '闪避'], 'Evasion Rating'],
  [['精魂', '精魄'], 'Spirit'],
  [['格擋機率', '格挡几率', '格擋率'], 'Block chance'],
  [['護符欄位', '咒符栏位'], 'Charm Slots'],
  [['換界石階級', '引路石阶级', '地圖階級', '地图阶级'], 'Waystone Tier'],
  [['物理傷害', '物理伤害'], 'Physical Damage'],
  [['元素傷害', '元素伤害'], 'Elemental Damage'],
  [['火焰傷害', '火焰伤害'], 'Fire Damage'],
  [['冰冷傷害', '冰霜伤害', '冰冷伤害'], 'Cold Damage'],
  [['閃電傷害', '闪电伤害'], 'Lightning Damage'],
  [['混沌傷害', '混沌伤害'], 'Chaos Damage'],
  [['暴擊率', '暴擊機率', '暴击率', '暴击几率', '暴擊加成'], 'Critical Hit Chance'],
  [['每秒攻擊次數', '每秒攻击次数', '攻擊速度'], 'Attacks per Second'],
  [['裝填時間', '装填时间'], 'Reload Time'],
  [['復活次數', '可用復活次數', '复活次数'], 'Revives Available'],
];
const PROP_LABEL_MAP = new Map<string, string>();
for (const [keys, en] of PROP_LABELS) for (const k of keys) PROP_LABEL_MAP.set(k, en);

export interface ZhNormalizeResult { text: string; lang: 'en' | 'zh'; untranslated: string[] }

/**
 * Taiwan / mainland Ctrl+C text -> English Ctrl+C text the parser understands. Header labels, rarity,
 * item class and nameplate names are mapped; mod lines are translated when a template matches (lines
 * that do not match are kept and reported in `untranslated`).
 */
export function normalizeZhItemClipboard(rawText: string, zhNames?: ZhNames): ZhNormalizeResult {
  if (!rawText || !containsCjk(rawText)) return { text: rawText, lang: 'en', untranslated: [] };
  const out: string[] = [];
  const untranslated: string[] = [];
  let inHeader = true;
  let rarity = '';
  const lines = rawText.replace(/\r/g, '').split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const s = line.trim();
    if (s === '--------') { inHeader = false; out.push(s); continue; }
    if (!s) { out.push(line); continue; }
    if (!containsCjk(s)) { out.push(line); continue; }
    if (s.startsWith('{') && s.endsWith('}')) { out.push(translateModHeader(s)); continue; }
    const colon = s.replace('：', ':');
    const ci = colon.indexOf(':');
    if (ci > 0) {
      const compactK = colon.slice(0, ci).replace(/\s+/g, '');
      let val = colon.slice(ci + 1).trim();
      const label = PROP_LABEL_MAP.get(compactK);
      if (label === 'Item Class') { out.push(`Item Class: ${ZH_ITEM_CLASS_MAP[val] ?? TW_ITEM_CLASS_EXTRA[val] ?? val}`); continue; }
      if (label === 'Rarity') { rarity = ZH_RARITY_MAP[val] ?? TW_RARITY_EXTRA[val] ?? val; out.push(`Rarity: ${rarity}`); continue; }
      if (label === 'Quality') {
        val = val.replace(/\((?:已強化|已强化|增幅)\)|（(?:已強化|已强化|增幅)）/g, '(augmented)');
        const q = /^([^:]*?)品質\s*\(([^)]+)\)/.exec(compactK);
        out.push(q ? `Quality (${q[2]}): ${val}` : `Quality: ${val}`);
        continue;
      }
      if (label) { out.push(`${label}: ${val.replace(/（[^）]*）|\([^)]*\)/g, m => (containsCjk(m) ? '(augmented)' : m)).replace(/\s*至\s*/g, '-')}`); continue; }
      if (compactK === '需求') {
        // Taiwan: "需求:" then "等級: 40" / "力量: 50" lines in the same section.
        let req = val.replace(/等級|等级/g, 'Level').replace(/力量/g, 'Str').replace(/敏捷/g, 'Dex').replace(/智慧|智力/g, 'Int');
        if (!req) {
          const parts: string[] = [];
          while (i + 1 < lines.length) {
            const nx = lines[i + 1].trim().replace('：', ':');
            const m = /^(等級|等级|力量|敏捷|智慧|智力)\s*:\s*(\d+)/.exec(nx);
            if (!m) break;
            i++;
            parts.push(m[1] === '等級' || m[1] === '等级' ? `Level ${m[2]}` : `${m[2]} ${m[1] === '力量' ? 'Str' : m[1] === '敏捷' ? 'Dex' : 'Int'}`);
          }
          req = parts.join(', ');
        }
        out.push(req ? `Requires: ${req}` : 'Requirements:');
        continue;
      }
      if (compactK === '等級' || compactK === '等级') { out.push(`Level: ${val}`); continue; }
      if (compactK === '力量') { out.push(`Str: ${val}`); continue; }
      if (compactK === '敏捷') { out.push(`Dex: ${val}`); continue; }
      if (compactK === '智慧' || compactK === '智力') { out.push(`Int: ${val}`); continue; }
      if (compactK === '附註' || compactK === '备注' || compactK === '註記') { out.push(`Note: ${val}`); continue; }
    }
    if (['已汙染', '已污染', '已腐化'].includes(s)) { out.push('Corrupted'); continue; }
    if (['未鑑定', '未鉴定'].includes(s)) { out.push('Unidentified'); continue; }
    if (['已複製', '已复制'].includes(s)) { out.push('Mirrored'); continue; }
    if (['已聖化', '已圣化'].includes(s)) { out.push('Sanctified'); continue; }
    if (['破裂物品', '已破裂物品'].includes(s)) { out.push('Fractured Item'); continue; }
    if (['褻瀆前綴', '亵渎前缀'].includes(s)) { out.push('Desecrated Prefix'); continue; }
    if (['褻瀆後綴', '亵渎后缀'].includes(s)) { out.push('Desecrated Suffix'); continue; }
    if (inHeader) {
      const en = zhNameToEn(s, zhNames);
      if (en) { out.push(en); continue; }
      // Magic items: the base is inside the affixed name; rare names stay Chinese (not used for lookup).
      const nextIsSep = (lines[i + 1] ?? '').trim() === '--------' || i + 1 >= lines.length;
      if (rarity === 'Magic' && nextIsSep) {
        const base = findBaseInName(s);
        if (base) { out.push(base); continue; }
      }
      out.push(line);
      continue;
    }
    // Mod / property line with a trailing "(tag)".
    let body = s;
    let tag = '';
    const tm = /^(.*?)\s*[（(]([^()（）]+)[)）]$/.exec(s);
    if (tm) {
      const kind = TAG_MAP.find(([re]) => re.test(tm[2].trim()));
      if (kind) { body = tm[1]; tag = kind[1]; }
    }
    if (!containsCjk(body)) { out.push(body + tag); continue; }
    if (/^[（(].*[)）]$/.test(body)) { out.push(body); continue; } // reminder text
    const en = translateWithRolls(body, zhNames);
    if (en !== undefined) { out.push(...(en + tag).split('\n')); continue; }
    untranslated.push(s);
    out.push(line);
  }
  return { text: out.join('\n'), lang: 'zh', untranslated };
}

// ---------------------------------------------------------------------------------------------
// translate_zh_query / require_text_for_socket_query

const SORTED_ZH_TERMS: Array<[string, string]> = Object.entries(ZH_TO_EN_ALIASES).sort((a, b) => b[0].length - a[0].length);

function isCjkSubsequence(short: string, full: string): boolean {
  let pos = 0;
  for (const ch of short) {
    const idx = full.indexOf(ch, pos);
    if (idx === -1) return false;
    pos = idx + ch.length;
  }
  return true;
}

export function resolveFuzzyZhCandidates(query: string, category?: string): Array<[string, string]> {
  const q = query.trim();
  if (q.length < 2 || !containsCjk(q)) return [];
  const pool = new Map<string, Set<string>>();
  const add = (zh: string, en: string) => { const s = pool.get(zh); if (s) s.add(en); else pool.set(zh, new Set([en])); };
  const names = zhCatalog().buildNames;
  const cats = category && names.has(category) ? [category] : [...names.keys()];
  for (const c of cats) for (const [en, zh] of names.get(c) ?? []) add(zh, en);
  if (!category) for (const [zh, en] of Object.entries(ZH_TO_EN_ALIASES)) add(zh, en);
  const hits: Array<[number, string, string]> = [];
  for (const [zh, set] of pool) {
    if (set.size !== 1 || zh.length <= q.length) continue;
    const en = [...set][0];
    if (zh.includes(q)) hits.push([0, zh, en]);
    else if (zh[0] === q[0] && isCjkSubsequence(q, zh)) hits.push([1, zh, en]);
  }
  hits.sort((a, b) => a[0] - b[0] || a[1].length - b[1].length || (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));
  const seen = new Map<string, string>();
  for (const [, zh, en] of hits) if (!seen.has(en)) seen.set(en, zh);
  return [...seen].map(([en, zh]) => [zh, en]);
}

/** Chinese terms in a free-text query -> canonical English (Taiwan text is also tried in Simplified). */
export function translateZhQuery(text: string): string {
  if (!text || !containsCjk(text)) return text;
  const stripped = text.trim();
  const cat = zhCatalog();
  const exact = cat.canonicalZhToEn.get(stripped) ?? cat.nameToEn.get(zhKey(stripped));
  if (exact) return exact;
  const translateOnce = (input: string): string => {
    let out = input;
    for (const [zh, en] of SORTED_ZH_TERMS) if (out.includes(zh)) out = out.split(zh).join(` ${en} `);
    const translated = out.split(/\s+/).filter(Boolean).join(' ');
    if (translated === input.trim()) {
      const fuzzy = resolveFuzzyZhCandidates(input.trim());
      if (fuzzy.length === 1) return fuzzy[0][1];
    }
    return translated;
  };
  const first = translateOnce(text);
  if (!containsCjk(first)) return first;
  const simp = toSimplified(stripped);
  if (simp !== stripped) {
    const ex2 = cat.canonicalZhToEn.get(simp);
    if (ex2) return ex2;
    const second = translateOnce(simp);
    if (!containsCjk(second)) return second;
  }
  return first;
}

export class SocketedItemTextRequired extends Error {
  itemName: string;
  socketCount: number;
  constructor(name: string, count: number) {
    super(`已記下「${name}」和 ${count} 孔。請在遊戲裡對物品按 Ctrl+C，把完整物品文字貼過來。`);
    this.itemName = name;
    this.socketCount = count;
  }
}

/** "3孔XXX" style nickname queries need the real item text; throws SocketedItemTextRequired. */
export function requireTextForSocketQuery(query: string, knowledgeLookup = false): void {
  const count = '(?<count>[1-6一二三四五六])\\s*[孔洞槽]';
  const name = '(?<name>[\\u3400-\\u9fff][\\u3400-\\u9fffA-Za-z0-9·]*)';
  const q = query.trim();
  const m = new RegExp(`^${count}\\s*(?:的\\s*)?${name}$`).exec(q) ?? new RegExp(`^${name}\\s*${count}$`).exec(q);
  if (!m?.groups) return;
  if (knowledgeLookup && translateZhQuery(m.groups.name) !== m.groups.name) return;
  const n = '一二三四五六'.indexOf(m.groups.count);
  throw new SocketedItemTextRequired(m.groups.name, n >= 0 ? n + 1 : Number(m.groups.count));
}

