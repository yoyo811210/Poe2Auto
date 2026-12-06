// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
// PoE2 Ctrl+C / Ctrl+Alt+C item text parser (trade/item_parser.py). Chinese (Taiwan or mainland)
// clipboard text is normalised to English first (see zh.ts).
import type { ZhNames } from '../../zhNames.ts';
import type { AffixSide, ItemRarity, ItemRequirements, ModDomain, ParsedItem, ParsedMod, StatRollRange } from './types.ts';
import { EE2_CATEGORY_TO_TRADE, ITEM_CLASS_TO_CATEGORY, SLOT_ALIASES_TO_TRADE } from './categories.ts';
import { type Ee2Bundle, ee2, extractMagicBaseType, findItem } from './ee2.ts';
import { matchModLine } from './statMatcher.ts';
import { normalizeZhItemClipboard } from './zh.ts';
import { asArray, asRecord, pyRound, str } from './util.ts';

const WIKI_MARKUP_RE = /\[([^\]|]+)\|?([^\]]*)\]/g;
const QUALITY_HEADER_RE = /^Quality(?:\s*\((?<qtype>[^)]+)\))?:\s*[+-]?(?<val>\d+)%/;
const REQUIRES_RE = /^Requires:\s*(?:Level[^\d,]*(?<level>\d+))?(?:.*?\b(?<str>\d+)\s*(?:\([^)]+\)\s*)?(?:Strength|Str)\b)?(?:.*?\b(?<dex>\d+)\s*(?:\([^)]+\)\s*)?(?:Dexterity|Dex)\b)?(?:.*?\b(?<int>\d+)\s*(?:\([^)]+\)\s*)?(?:Intelligence|Int)\b)?/;
const UNIDENTIFIED_RE = /^Unidentified(?:\s*\(Tier\s*(?<tier>\d+)\))?$/;
const UNCUT_LEVEL_RE = /\(Level\s+(?<lvl>\d+)\)/;
const WAYSTONE_TIER_NAME_RE = /Waystone\s*\(Tier\s*(?<tier>\d+)\)/;
const STACK_SIZE_RE = /^Stack Size:\s*(?<cur>[\d,]+)(?:\s*\/\s*(?<max>[\d,]+))?$/i;
const TABLET_IMPLICIT_LINE_RE = /^(?:\d+(?:\(\d+-\d+\))?\s+uses remaining|Adds an? .+ to a Map)$/i;
const MOD_HEADER_RE = /^(?<kind>[^"]+)(?:\s+"(?<name>[^"]*)")?(?:\s*\(Tier:\s*(?<tier>\d+)\))?(?:\s*\(Rank:\s*(?<rank>\d+)\))?$/;
const MOD_INCREASED_RE = /^(\d+)%\s+Increased$/;
const INLINE_ROLL_RE = /(?<val>(?<![\d)])[+-]?\d+(?:\.\d+)?)\((?<min>[+-]?\d+(?:\.\d+)?)(?:-(?<max>[+-]?\d+(?:\.\d+)?))?\)/g;
const PLAIN_NUMBER_RE = /(?<!\d)[+-]?\d+(?:\.\d+)?/g;
const DAMAGE_PAIR_RE = /([\d,]+)\s*-\s*([\d,]+)/g;

const SUFFIX_DOMAIN_MARKERS: Array<[string, ModDomain]> = [
  [' (enchant)', 'enchant'], [' (rune)', 'rune'], [' (added rune)', 'rune'], [' (implicit)', 'implicit'],
  [' (fractured)', 'fractured'], [' (desecrated)', 'desecrated'], [' (crafted)', 'crafted'],
];

const FLASK_CHARM_SKIP_PATTERNS = [
  /^Lasts\s+[\d.]+\s*(?:\([^)]+\)\s*)?Seconds?$/,
  /^Recovers\s+.+\s+over\s+.+\s+Seconds?$/,
  /^Consumes\s+\d+.*\s+of\s+\d+.*\s+Charges\s+on\s+use$/,
  /^Currently\s+has\s+\d+\s+Charges$/,
];

const HELP_TEXT_PREFIXES = [
  'Right Click to ', 'Right-click to ', 'Can be used in a ', 'Place into an allocated ', 'Place one or more Skill Gems ',
  "Place into a Skill's Support ", 'Used automatically when condition is met.', 'Socket this into ', 'Combine this with ', 'Click to ',
];

export const BASE_SKILL_LINES = new Set(['Grants Skill: Parry', 'Grants Skill: Raise Shield', 'Grants Skill: Spear Throw']);

/** "[LinkTarget|Display]" / "[Display]" trade markup -> plain text. */
export function stripWikiMarkup(text: string): string {
  return text.replace(WIKI_MARKUP_RE, (_m, g1: string, g2: string) => g2 || g1);
}

export function extractStackSize(rawText: string): [number, number | null] {
  for (const line of rawText.split(/\r?\n/)) {
    const m = STACK_SIZE_RE.exec(line.trim());
    if (m?.groups) {
      const cur = Math.max(1, parseInt(m.groups.cur.replace(/,/g, ''), 10));
      const mx = m.groups.max ? parseInt(m.groups.max.replace(/,/g, ''), 10) : null;
      return [cur, mx];
    }
  }
  return [1, null];
}

export function extractUnrevealedDesecratedSides(rawText: string): [number, number] {
  let p = 0, s = 0;
  for (const line of rawText.split(/\r?\n/)) {
    const ln = line.trim();
    if (ln === 'Desecrated Prefix') p++;
    else if (ln === 'Desecrated Suffix') s++;
  }
  return [p, s];
}

function stripGggConditionMarkup(text: string): string {
  return text.replace(/<<set:.+?>>/g, '').replace(/<(if:.+?|elif:.+?|else)>\{(.+?)\}/g, (_m, g1: string, g2: string) => (g1.startsWith('if:') ? g2 : ''));
}

export function resolveSlotOrCategory(slotOrCategory: string | null | undefined): string | null {
  if (!slotOrCategory) return null;
  const raw = slotOrCategory.trim();
  if (raw.includes('.')) return raw;
  if (raw in EE2_CATEGORY_TO_TRADE) return EE2_CATEGORY_TO_TRADE[raw];
  if (raw in ITEM_CLASS_TO_CATEGORY) return ITEM_CLASS_TO_CATEGORY[raw][1];
  const low = raw.toLowerCase();
  if (low in SLOT_ALIASES_TO_TRADE) return SLOT_ALIASES_TO_TRADE[low];
  return raw;
}

export function resolveTradeCategory(item: ParsedItem, bundle: Ee2Bundle = ee2()): string | null {
  if (item.itemClass && item.itemClass in ITEM_CLASS_TO_CATEGORY) return ITEM_CLASS_TO_CATEGORY[item.itemClass][1];
  if (item.rarity === 'gem' && !item.itemClass) return item.spiritReservation !== null ? 'gem.metagem' : 'gem.activegem';
  const lookup = item.rarity === 'unique' && item.identified && item.name ? item.name : item.baseType;
  const ns = item.rarity === 'unique' && item.identified ? 'UNIQUE' : item.rarity === 'gem' ? 'GEM' : 'ITEM';
  const hits = findItem(bundle, lookup, ns).length ? findItem(bundle, lookup, ns) : findItem(bundle, lookup);
  if (hits.length) {
    const hit0 = hits[0];
    let cat = hit0.craftable?.category;
    if (!cat && hit0.unique) {
      const baseHits = findItem(bundle, hit0.unique.base, 'ITEM');
      if (baseHits.length) cat = baseHits[0].craftable?.category;
    }
    if (cat) return EE2_CATEGORY_TO_TRADE[cat] ?? null;
  }
  return null;
}

function splitSections(clipboard: string): string[][] {
  const sections: string[][] = [[]];
  for (const raw of clipboard.trim().split(/\r?\n/)) {
    const line = raw.trim();
    if (line === '--------') {
      if (sections[sections.length - 1].length) sections.push([]);
    } else if (line) sections[sections.length - 1].push(line);
  }
  return sections.filter(s => s.length);
}

function parseDamageAvg(val: string): number {
  let total = 0;
  for (const m of val.matchAll(DAMAGE_PAIR_RE)) total += (parseInt(m[1].replace(/,/g, ''), 10) + parseInt(m[2].replace(/,/g, ''), 10)) / 2;
  return total;
}

export function extractInlineRolls(line: string): [string, number[], StatRollRange[]] {
  const ranges: StatRollRange[] = [];
  const cleaned = line.replace(INLINE_ROLL_RE, (...args) => {
    const g = args[args.length - 1] as Record<string, string | undefined>;
    let lo = Number(g.min);
    let hi = g.max !== undefined ? Number(g.max) : lo;
    if (lo > hi) [lo, hi] = [hi, lo];
    ranges.push({ min: lo, max: hi });
    return g.val ?? '';
  }).split('()').join('');
  const values = [...cleaned.matchAll(PLAIN_NUMBER_RE)].map(m => Number(m[0]));
  return [cleaned, values, ranges];
}

function parseModHeader(headerLine: string): [ModDomain, AffixSide | null, string | null, number | null, string[]] {
  const inner = headerLine.slice(1, -1).trim();
  const parts = inner.split('—').map(p => p.trim());
  const modPart = parts[0];
  const tags: string[] = [];
  for (const extra of parts.slice(1)) if (!MOD_INCREASED_RE.test(extra)) tags.push(...extra.split(',').map(x => x.trim()).filter(Boolean));
  const m = MOD_HEADER_RE.exec(modPart);
  if (!m?.groups) return ['explicit', null, null, null, tags];
  let kind = m.groups.kind.trim();
  const affixName = m.groups.name || null;
  const tier = m.groups.tier ? parseInt(m.groups.tier, 10) : null;
  let domain: ModDomain = 'explicit';
  let side: AffixSide | null = null;
  if (kind.startsWith('Fractured')) { domain = 'fractured'; kind = kind.slice(9).trim(); }
  else if (kind.startsWith('Desecrated')) { domain = 'desecrated'; kind = kind.slice(10).trim(); }
  else if (kind.startsWith('Crafted')) { domain = 'crafted'; kind = kind.slice(7).trim(); }
  if (kind.includes('Prefix')) side = 'prefix';
  else if (kind.includes('Suffix')) side = 'suffix';
  else if (kind.includes('Implicit')) { side = 'implicit'; if (domain === 'explicit') domain = 'implicit'; }
  else if (kind.includes('Corruption Enhancement')) { domain = 'corrupted'; side = 'corrupted'; }
  else if (kind.includes('Enhancement')) { domain = 'enchant'; side = 'enchant'; }
  else if (kind.includes('Unique')) side = 'none';
  return [domain, side, affixName, tier, tags];
}

function stripStatLineSuffix(line: string, fallback: ModDomain): [string, ModDomain, boolean] {
  let domain = fallback;
  for (const [suffix, dom] of SUFFIX_DOMAIN_MARKERS) {
    if (line.endsWith(suffix)) {
      line = line.slice(0, -suffix.length).trimEnd();
      if (fallback !== 'fractured' || dom === 'fractured') domain = dom;
      break;
    }
  }
  let unscalable = false;
  for (const marker of [' — Unscalable Value', ' - Unscalable Value']) {
    if (line.endsWith(marker)) { line = line.slice(0, -marker.length).trimEnd(); unscalable = true; break; }
  }
  return [line, domain, unscalable];
}

function parseRarity(r: string): ItemRarity {
  const low = r.trim().toLowerCase();
  if (low === 'divination card') return 'currency';
  if (['normal', 'magic', 'rare', 'unique', 'gem', 'currency', 'quest'].includes(low)) return low as ItemRarity;
  return 'normal';
}

const firstInt = (line: string, re = /\d+/): number | null => { const m = re.exec(line); return m ? parseInt(m[0], 10) : null; };
const firstFloat = (line: string): number | null => { const m = /\d+(?:\.\d+)?/.exec(line); return m ? Number(m[0]) : null; };
const afterColonInt = (line: string): number => parseInt(line.split(':').slice(1).join(':').replace(/[^\d]/g, ''), 10);

export interface ParseOptions {
  bundle?: Ee2Bundle;
  /** Taiwan names + stat patterns (shared/zh-names.json); improves Taiwan mod-line translation. */
  zhNames?: ZhNames;
}

/** Parse PoE2 Ctrl+C or Ctrl+Alt+C clipboard text (English, Taiwan or mainland Chinese client). */
export function parseClipboardItem(rawInput: string, opts: ParseOptions = {}): ParsedItem {
  const bundle = opts.bundle ?? ee2();
  const norm = normalizeZhItemClipboard(rawInput, opts.zhNames);
  const rawText = norm.text;
  const sections = splitSections(rawText);
  if (!sections.length) throw new Error('Empty clipboard item text');
  if (sections[0].length >= 3 && sections[0][2].startsWith('You cannot use this item')) {
    const head = sections[0].slice(0, 2);
    if (sections.length > 1) {
      sections[1] = [...head, ...sections[1]];
      sections.shift();
    }
  }
  const sec0 = [...sections[0]];
  let itemClass: string | null = null;
  if (sec0.length && sec0[0].startsWith('Item Class:')) itemClass = sec0.shift()!.split(':').slice(1).join(':').trim();
  let rarity: ItemRarity = 'normal';
  if (sec0.length && sec0[0].startsWith('Rarity:')) rarity = parseRarity(sec0.shift()!.split(':').slice(1).join(':'));
  if (!sec0.length) throw new Error('Missing item name/base type in nameplate section');
  const lineA = stripGggConditionMarkup(sec0[0]);
  const lineB = sec0.length > 1 ? stripGggConditionMarkup(sec0[1]) : null;

  let identified = true;
  let unidentifiedTier: number | null = null;
  for (const s of sections.slice(1)) {
    const um = s.length === 1 ? UNIDENTIFIED_RE.exec(s[0]) : null;
    if (um) {
      identified = false;
      if (um.groups?.tier) unidentifiedTier = parseInt(um.groups.tier, 10);
    }
  }

  let name: string | null = null;
  let baseType: string;
  if (lineB !== null) {
    name = lineA;
    baseType = lineB;
  } else {
    let cleaned = lineA;
    if (['normal', 'magic', 'rare', 'unique'].includes(rarity)) {
      for (const qp of ['Superior ', 'Exceptional ']) {
        if (cleaned.startsWith(qp) && (rarity === 'normal' || !identified)) { cleaned = cleaned.slice(qp.length); break; }
      }
    }
    if (rarity === 'magic' && identified) {
      name = lineA;
      baseType = extractMagicBaseType(bundle, cleaned) ?? cleaned;
    } else if (rarity === 'gem' || rarity === 'currency') {
      if (itemClass?.startsWith('Uncut ')) {
        baseType = cleaned.replace(/\s*\(Level\s+\d+\)$/, '');
        name = cleaned;
      } else {
        name = cleaned;
        baseType = cleaned;
      }
    } else {
      baseType = cleaned;
      name = rarity === 'unique' && identified ? cleaned : null;
    }
  }

  let category: string | null = null;
  if (itemClass && itemClass in ITEM_CLASS_TO_CATEGORY) category = ITEM_CLASS_TO_CATEGORY[itemClass][0];
  else if (rarity === 'gem' && itemClass === null) category = 'Meta Gem';

  let waystoneTier: number | null = null;
  const wm = WAYSTONE_TIER_NAME_RE.exec(baseType);
  if (wm?.groups) waystoneTier = parseInt(wm.groups.tier, 10);
  let gemLevel: number | null = null;
  if (name && itemClass?.startsWith('Uncut ')) {
    const ul = UNCUT_LEVEL_RE.exec(name);
    if (ul?.groups) gemLevel = parseInt(ul.groups.lvl, 10);
  }

  let itemLevel: number | null = null, areaLevel: number | null = null, quality = 0, catalystType: string | null = null;
  let spirit: number | null = null, armour: number | null = null, evasion: number | null = null, energyShield: number | null = null, ward: number | null = null;
  let blockChance: number | null = null, physAvg: number | null = null, eleAvg: number | null = null, chaosAvg: number | null = null;
  let aps: number | null = null, crit: number | null = null, reload: number | null = null;
  let runeSockets = 0;
  const socketedRunes: string[] = [];
  let gemSockets: number | null = null, spiritReservation: number | null = null, waystoneRevives: number | null = null, waystoneDrop: number | null = null;
  let requirements: ItemRequirements = { level: 0, strength: 0, dexterity: 0, intelligence: 0 };
  let corrupted = false, twiceCorrupted = false, sanctified = false, fractured = false, mirrored = false, veiledDesecrated = false;
  const grantedSkills: string[] = [];
  const mods: ParsedMod[] = [];
  let note: string | null = null;

  const isGemLike = rarity === 'gem' || (itemClass ?? '').endsWith('Gems');
  const isCharmOrFlask = ['Charm', 'Life Flask', 'Mana Flask', 'Flask'].includes(category ?? '');
  let seenItemLevel = false;
  let gemTags: string[] = [];

  const appendMod = (rawLine: string, effDomainIn: ModDomain, sideIn: AffixSide | null = null, affixName: string | null = null, tier: number | null = null, tags: string[] = [], unscalable = false): void => {
    let effDomain = effDomainIn;
    let side = sideIn;
    const [cleanText, vals, ranges] = extractInlineRolls(rawLine);
    if (effDomain === 'fractured') fractured = true;
    if (cleanText.startsWith('Grants Skill:')) {
      const label = cleanText.split(':').slice(1).join(':').trim();
      if (label && !grantedSkills.includes(label)) grantedSkills.push(label);
      if (effDomain === 'explicit') { effDomain = 'skill'; side = 'skill'; }
    }
    const isBonded = cleanText.startsWith('Bonded:');
    if (effDomain === 'rune' && !isBonded) socketedRunes.push(cleanText);
    const matchDom = category === 'Relic' && effDomain === 'explicit' ? 'sanctum' : effDomain;
    const matched = matchModLine(cleanText, matchDom, { bundle });
    mods.push({
      rawText: cleanText, domain: effDomain, affixSide: side, affixName, displayTier: tier, values: vals, rollRanges: ranges,
      tags, unscalable, bonded: isBonded, tradeStatIds: matched ? [...matched.tradeIds] : [],
    });
  };

  const endsWithMarker = (ln: string) => SUFFIX_DOMAIN_MARKERS.some(([sfx]) => ln.endsWith(sfx));

  for (let secIdx = 1; secIdx < sections.length; secIdx++) {
    const sec = sections[secIdx];
    const first = sec[0];
    if (sec.length === 1) {
      if (first === 'Corrupted') { corrupted = true; continue; }
      if (first === 'Twice Corrupted') { corrupted = true; twiceCorrupted = true; continue; }
      if (first === 'Sanctified') { sanctified = true; continue; }
      if (first === 'Mirrored') { mirrored = true; continue; }
      if (first === 'Fractured Item') { fractured = true; continue; }
      if (first === 'Foil Unique' || UNIDENTIFIED_RE.test(first)) continue;
      if (first.startsWith('Note:')) { note = first.split(':').slice(1).join(':').trim(); continue; }
      if (first.startsWith('Item Level:')) { itemLevel = afterColonInt(first); seenItemLevel = true; continue; }
      if (first.startsWith('Stack Size:')) continue;
      if (first.startsWith('Sockets:')) {
        const spec = first.split(':').slice(1).join(':').trim();
        if (isGemLike) gemSockets = spec.split(/\s+/).filter(Boolean).length;
        else runeSockets = (spec.match(/S/g) ?? []).length;
        continue;
      }
    }
    if (first.startsWith('Requires:')) {
      const rm = REQUIRES_RE.exec(first);
      if (rm?.groups) {
        requirements = {
          level: parseInt(rm.groups.level ?? '0', 10), strength: parseInt(rm.groups.str ?? '0', 10),
          dexterity: parseInt(rm.groups.dex ?? '0', 10), intelligence: parseInt(rm.groups.int ?? '0', 10),
        };
      }
      continue;
    }
    if (isGemLike) {
      sec.forEach((line, idx) => {
        if (idx === 0 && line.includes(',') && !line.includes(':') && !gemTags.length) gemTags = line.split(',').map(x => x.trim()).filter(Boolean);
        else if (line.startsWith('Level:')) { const n = firstInt(line); if (n !== null) gemLevel = n; }
        else if (line.startsWith('Reservation:')) { const m = /(\d+)\s+Spirit/.exec(line); if (m) spiritReservation = parseInt(m[1], 10); }
        else if (line.startsWith('Sockets:')) gemSockets = line.split(':').slice(1).join(':').split(/\s+/).filter(Boolean).length;
        else if (line === 'Corrupted') corrupted = true;
        else if (line === 'Twice Corrupted') { corrupted = true; twiceCorrupted = true; }
        else {
          const qm = QUALITY_HEADER_RE.exec(line);
          if (qm?.groups) { quality = parseInt(qm.groups.val, 10); catalystType = qm.groups.qtype ?? null; }
        }
      });
      continue;
    }
    if (HELP_TEXT_PREFIXES.some(p => first.startsWith(p))) continue;

    let isProp = false;
    for (const line of sec) {
      const qm = QUALITY_HEADER_RE.exec(line);
      if (qm?.groups) { quality = parseInt(qm.groups.val, 10); catalystType = qm.groups.qtype ?? null; isProp = true; }
      else if (line.startsWith('Item Level:')) { itemLevel = afterColonInt(line); seenItemLevel = true; isProp = true; }
      else if (line.startsWith('Area Level:')) { areaLevel = afterColonInt(line); isProp = true; }
      else if (line.startsWith('Number of Trials:')) isProp = true;
      else if (['Victorious', 'Cowardly', 'Deadly'].includes(line) && areaLevel !== null) isProp = true;
      else if (line.startsWith('Spirit:')) { const n = firstInt(line); if (n !== null) spirit = n; isProp = true; }
      else if (line.startsWith('Charm Slots:')) isProp = true;
      else if (line.startsWith('Armour:')) { const n = firstInt(line); if (n !== null) armour = n; isProp = true; }
      else if (line.startsWith('Evasion Rating:')) { const n = firstInt(line); if (n !== null) evasion = n; isProp = true; }
      else if (line.startsWith('Energy Shield:')) { const n = firstInt(line); if (n !== null) energyShield = n; isProp = true; }
      else if (line.startsWith('Runic Ward:')) { const n = firstInt(line); if (n !== null) ward = n; isProp = true; }
      else if (line.startsWith('Block chance:')) { const n = firstFloat(line); if (n !== null) blockChance = n; isProp = true; }
      else if (line.startsWith('Physical Damage:')) { physAvg = parseDamageAvg(line.split(':').slice(1).join(':')); isProp = true; }
      else if (['Elemental Damage:', 'Fire Damage:', 'Cold Damage:', 'Lightning Damage:'].some(p => line.startsWith(p))) { eleAvg = (eleAvg ?? 0) + parseDamageAvg(line.split(':').slice(1).join(':')); isProp = true; }
      else if (line.startsWith('Chaos Damage:')) { chaosAvg = parseDamageAvg(line.split(':').slice(1).join(':')); isProp = true; }
      else if (line.startsWith('Critical Hit Chance:')) { const n = firstFloat(line); if (n !== null) crit = n; isProp = true; }
      else if (line.startsWith('Attacks per Second:')) { const n = firstFloat(line); if (n !== null) aps = n; isProp = true; }
      else if (line.startsWith('Reload Time:')) { const n = firstFloat(line); if (n !== null) reload = n; isProp = true; }
      else if (line.startsWith('Waystone Tier:') || line.startsWith('Map Tier:')) { const n = firstInt(line); if (n !== null) waystoneTier = n; isProp = true; }
      else if (line.startsWith('Revives Available:')) { const n = firstInt(line); if (n !== null) waystoneRevives = n; isProp = true; }
      else if (line.startsWith('Waystone Drop Chance:')) { const n = firstInt(line, /[+-]?\d+/); if (n !== null) waystoneDrop = n; isProp = true; }
      else if (['Pack Size:', 'Magic Monsters:', 'Rare Monsters:', 'Item Rarity:', 'Monster Rarity:', 'Monster Effectiveness:'].some(p => line.startsWith(p))) isProp = true;
      else if ((line.startsWith('Radius:') || line.startsWith('Limited to:')) && (category === 'Jewel' || category === 'Abyss Jewel')) isProp = true;
      else if (isCharmOrFlask && FLASK_CHARM_SKIP_PATTERNS.some(p => p.test(line))) isProp = true;
    }
    if (isProp) continue;
    if (rarity === 'currency') continue;
    if (!seenItemLevel && areaLevel === null && !['Jewel', 'Abyss Jewel', 'Relic'].includes(category ?? '')
      && !sec.some(ln => ln.startsWith('{') || ln.startsWith('Grants Skill:') || endsWithMarker(ln))) continue;
    if (rarity === 'unique' && secIdx === sections.length - 1 && !sec.some(ln => ln.startsWith('{') || endsWithMarker(ln))) {
      const [probeClean] = extractInlineRolls(sec[0]);
      const probeHash = probeClean.replace(/[+-]?\d+(?:\.\d+)?/g, '#');
      if (!bundle.statByMatchStr.has(probeHash) && !bundle.statByMatchStr.has(sec[0]) && !sec[0].startsWith('Grants Skill:')) continue;
    }

    let inReminder = false;
    if (sec[0].startsWith('{') && sec[0].endsWith('}')) {
      let curDomain: ModDomain = 'explicit';
      let curSide: AffixSide | null = null, curName: string | null = null, curTier: number | null = null;
      let curTags: string[] = [];
      for (const line of sec) {
        if (line.startsWith('{') && line.endsWith('}')) { [curDomain, curSide, curName, curTier, curTags] = parseModHeader(line); continue; }
        if (line.startsWith('(')) { if (!line.endsWith(')')) inReminder = true; continue; }
        if (inReminder) { if (line.endsWith(')')) inReminder = false; continue; }
        if (line === 'Desecrated Prefix' || line === 'Desecrated Suffix') { veiledDesecrated = true; continue; }
        const [stripped, effDomain, unscalable] = stripStatLineSuffix(line, curDomain);
        appendMod(stripped, effDomain, curSide, curName, curTier, [...curTags], unscalable);
      }
    } else {
      for (const line of sec) {
        if (line.startsWith('(')) { if (!line.endsWith(')')) inReminder = true; continue; }
        if (inReminder) { if (line.endsWith(')')) inReminder = false; continue; }
        if (line === 'Desecrated Prefix' || line === 'Desecrated Suffix') { veiledDesecrated = true; continue; }
        const defaultDom: ModDomain = line.startsWith('Grants Skill:') ? 'skill' : category === 'Tablet' && TABLET_IMPLICIT_LINE_RE.test(line) ? 'implicit' : 'explicit';
        const [stripped, effDomain, unscalable] = stripStatLineSuffix(line, defaultDom);
        appendMod(stripped, effDomain, effDomain === 'implicit' ? 'implicit' : null, null, null, [], unscalable);
      }
    }
  }

  const physicalDps = physAvg !== null && aps ? pyRound(physAvg * aps, 2) : null;
  const elementalDps = eleAvg !== null && aps ? pyRound(eleAvg * aps, 2) : null;
  const totalHit = (physAvg ?? 0) + (eleAvg ?? 0) + (chaosAvg ?? 0);
  const totalDps = totalHit > 0 && aps ? pyRound(totalHit * aps, 2) : null;

  return {
    rawText, itemClass, rarity, name, baseType, itemLevel, areaLevel, identified, unidentifiedTier, quality, catalystType, spirit, armour,
    evasion, energyShield, ward, blockChance, physicalDps, elementalDps, totalDps, attacksPerSecond: aps, criticalHitChance: crit,
    reloadTime: reload, runeSockets, socketedRunes, gemLevel, gemSockets, spiritReservation, waystoneTier, waystoneRevives,
    waystoneDropChancePct: waystoneDrop, requirements, corrupted, twiceCorrupted, sanctified, fractured, mirrored, veiledDesecrated,
    grantedSkills, mods, note, sourceLang: norm.lang, untranslatedLines: norm.untranslated,
  };
}

// ---------------------------------------------------------------------------------------------
// trade2/fetch -> PoB2 text

function extractModDescriptions(modArray: unknown, defaultDomain: string): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  for (const entry of asArray(modArray)) {
    if (typeof entry === 'string') {
      for (const sub of entry.split(/\r?\n/)) { const c = stripWikiMarkup(sub.trim()); if (c) out.push([defaultDomain, c]); }
    } else if (entry && typeof entry === 'object') {
      const e = entry as Record<string, unknown>;
      let dom = str(e.domain) || defaultDomain;
      const flags = asRecord(e.flags);
      if (flags.desecrated) dom = 'desecrated';
      else if (flags.fractured) dom = 'fractured';
      else if (flags.mutated) dom = 'mutated';
      for (const sub of str(e.description).split(/\r?\n/)) { const c = stripWikiMarkup(sub.trim()); if (c) out.push([dom, c]); }
    }
  }
  return out;
}

const JEWEL_SOCKET_BASES = new Set(['Diamond', 'Emerald', 'Ruby', 'Sapphire']);

/** Socket count and ordered rune names from a trade2 item's socketedItems ("None" for empty slots). */
export function extractSocketedRuneNames(itemObj: Record<string, unknown>, runeSockCount?: number): [number, string[]] {
  const rawToPos = new Map<number, number>();
  asArray(itemObj.sockets).forEach((sock, rawIdx) => {
    if (sock && typeof sock === 'object' && [undefined, null, 'rune', 'augment'].includes((sock as Record<string, unknown>).type as string | undefined)) rawToPos.set(rawIdx, rawToPos.size);
  });
  const baseCount = runeSockCount ?? rawToPos.size;
  const socketed = itemObj.socketedItems;
  if (!Array.isArray(socketed) || !socketed.length) return [baseCount, []];
  const indexed: Array<[number | null, string]> = [];
  let maxPos = baseCount - 1;
  for (const siRaw of socketed) {
    if (!siRaw || typeof siRaw !== 'object') continue;
    const si = siRaw as Record<string, unknown>;
    if (si.frameTypeId === 'Gem' || si.frameType === 4) continue;
    const rawName = stripWikiMarkup(str(si.baseType || si.typeLine || si.name || '').trim());
    if (!rawName || JEWEL_SOCKET_BASES.has(rawName)) continue;
    const sockIdx = si.socket;
    if (typeof sockIdx === 'number' && Number.isInteger(sockIdx) && sockIdx >= 0) {
      const pos = rawToPos.get(sockIdx) ?? sockIdx;
      maxPos = Math.max(maxPos, pos);
      indexed.push([pos, rawName]);
    } else indexed.push([null, rawName]);
  }
  if (!indexed.length) return [baseCount, []];
  const resolved = Math.max(baseCount, maxPos + 1, indexed.length);
  const slots = new Array<string>(resolved).fill('None');
  for (const [pos, n] of indexed) if (pos !== null && pos >= 0 && pos < resolved && slots[pos] === 'None') slots[pos] = n;
  let nextFree = 0;
  for (const [pos, n] of indexed) {
    if (pos !== null && pos >= 0 && pos < resolved) continue;
    while (nextFree < resolved && slots[nextFree] !== 'None') nextFree++;
    if (nextFree < resolved) slots[nextFree++] = n;
  }
  return [resolved, slots];
}

export function extractGrantedSkillLines(item: Record<string, unknown>): string[] {
  const lines: string[] = [];
  for (const skillRaw of asArray(item.grantedSkills)) {
    const skill = asRecord(skillRaw);
    const values = asArray(skill.values);
    const v0 = values[0];
    if (values.length && (Array.isArray(v0) ? v0.length : v0)) {
      let n = stripWikiMarkup(str(skill.name) || 'Grants Skill');
      if (n.endsWith(':')) n = n.slice(0, -1);
      lines.push(`${n}: ${stripWikiMarkup(str(asArray(v0)[0]))}`);
    }
  }
  return lines;
}

/** Official /api/trade2/fetch result (or its inner item) -> PathOfBuilding-PoE2 item text. */
export function trade2FetchToPob2Text(fetchEntry: Record<string, unknown>): string {
  const item = (fetchEntry.item && typeof fetchEntry.item === 'object' ? fetchEntry.item : fetchEntry) as Record<string, unknown>;
  const rarityRaw = str(item.rarity || item.frameTypeId || 'Rare').toUpperCase();
  let rarityPob: string;
  if (item.isRelic || item.frameType === 9) rarityPob = 'RELIC';
  else if (['NORMAL', 'MAGIC', 'RARE', 'UNIQUE', 'RELIC'].includes(rarityRaw)) rarityPob = rarityRaw;
  else rarityPob = 'RARE';
  const name = stripWikiMarkup(str(item.name).trim());
  const typeLine = stripWikiMarkup(str(item.typeLine || item.baseType).trim());
  const baseType = stripWikiMarkup(str(item.baseType || typeLine).trim());
  const lines = [`Rarity: ${rarityPob}`];
  if (['RARE', 'UNIQUE', 'RELIC'].includes(rarityPob)) { lines.push(name || typeLine || baseType); lines.push(baseType || typeLine); }
  else lines.push(typeLine || baseType || name);
  for (const propRaw of asArray(item.properties)) {
    const prop = asRecord(propRaw);
    const propName = stripWikiMarkup(str(prop.name));
    const vals = asArray(prop.values);
    if (vals.length && (prop.type === 6 || propName === 'Quality') && !propName.includes('(')) {
      const m = /\d+/.exec(str(asArray(vals[0])[0]));
      if (m) lines.push(`Quality: ${parseInt(m[0], 10)}`);
    }
  }
  const [runeCount, runeNames] = extractSocketedRuneNames(item);
  if (runeCount > 0) {
    lines.push('Sockets: ' + new Array(runeCount).fill('S').join(' '));
    for (const r of runeNames) lines.push(`Rune: ${r}`);
  }
  for (const reqRaw of asArray(item.requirements)) {
    const req = asRecord(reqRaw);
    const vals = asArray(req.values);
    if (stripWikiMarkup(str(req.name)) === 'Level' && vals.length) {
      const m = /\d+/.exec(str(asArray(vals[0])[0]));
      if (m) lines.push(`LevelReq: ${parseInt(m[0], 10)}`);
    }
  }
  if (item.ilvl !== undefined && item.ilvl !== null) lines.push(`Item Level: ${Math.trunc(Number(item.ilvl))}`);
  const header: string[] = [];
  for (const [, txt] of extractModDescriptions(item.enchantMods, 'enchant')) header.push(`{enchant}${txt}`);
  for (const [, txt] of extractModDescriptions(item.runeMods, 'rune')) header.push(`{rune}${txt}`);
  for (const [, txt] of extractModDescriptions(item.implicitMods, 'implicit')) header.push(`{implicit}${txt}`);
  for (const l of extractGrantedSkillLines(item)) if (!BASE_SKILL_LINES.has(l)) header.push(`{implicit}${l}`);
  const explicit: string[] = [];
  const prefixMap: Record<string, string> = { fractured: '{fractured}', desecrated: '{desecrated}', crafted: '{crafted}', mutated: '{mutated}' };
  for (const [key, def] of [['fracturedMods', 'fractured'], ['explicitMods', 'explicit'], ['desecratedMods', 'desecrated'], ['craftedMods', 'crafted'], ['mutatedMods', 'mutated']]) {
    for (const [dom, txt] of extractModDescriptions(item[key], def)) {
      const out = `${prefixMap[dom] ?? ''}${txt}`;
      if (!explicit.includes(out)) explicit.push(out);
    }
  }
  lines.push(`Implicits: ${header.length}`, ...header, ...explicit);
  if (item.doubleCorrupted) lines.push('Twice Corrupted');
  else if (item.corrupted) lines.push('Corrupted');
  if (item.sanctified) lines.push('Sanctified');
  if (item.duplicated) lines.push('Mirrored');
  return lines.join('\n') + '\n';
}

/** ParsedItem -> clean PoB2 Item.lua text. */
export function parsedItemToPob2Text(item: ParsedItem): string {
  const rarityPob = item.rarity.toUpperCase();
  const lines = [`Rarity: ${rarityPob}`];
  if (rarityPob === 'RARE' || rarityPob === 'UNIQUE') { lines.push(item.name || item.baseType); lines.push(item.baseType); }
  else lines.push(item.name || item.baseType);
  if (item.quality && !item.catalystType) lines.push(`Quality: ${item.quality}`);
  if (item.runeSockets > 0) lines.push('Sockets: ' + new Array(item.runeSockets).fill('S').join(' '));
  if (item.requirements.level > 0) lines.push(`LevelReq: ${item.requirements.level}`);
  if (item.itemLevel !== null) lines.push(`Item Level: ${item.itemLevel}`);
  const header: string[] = [];
  const explicit: string[] = [];
  for (const m of item.mods) {
    if (m.domain === 'enchant' || m.domain === 'corrupted') header.push(`{enchant}${m.rawText}`);
    else if (m.domain === 'rune') header.push(`{rune}${m.rawText}`);
    else if (m.domain === 'implicit' || m.domain === 'skill') { if (!BASE_SKILL_LINES.has(m.rawText)) header.push(`{implicit}${m.rawText}`); }
    else if (m.domain === 'fractured') explicit.push(`{fractured}${m.rawText}`);
    else if (m.domain === 'desecrated') explicit.push(`{desecrated}${m.rawText}`);
    else if (m.domain === 'crafted') explicit.push(`{crafted}${m.rawText}`);
    else explicit.push(m.rawText);
  }
  lines.push(`Implicits: ${header.length}`, ...header, ...explicit);
  if (item.twiceCorrupted) lines.push('Twice Corrupted');
  else if (item.corrupted) lines.push('Corrupted');
  if (item.sanctified) lines.push('Sanctified');
  if (item.mirrored) lines.push('Mirrored');
  return lines.join('\n') + '\n';
}

const ITEM_CLASS_HEADER_RE = /^(?:Item Class|物\s*品\s*(?:類\s*別|类\s*别|種\s*類|种\s*类))\s*[:：]\s*\S/i;
const RARITY_HEADER_RE = /^(?:Rarity\s*:\s*(?:Normal|Magic|Rare|Unique|Currency|Gem|Divination Card)\b|稀\s*有\s*度\s*[:：]\s*\S)/i;
const DUMP_DIVIDER_ONLY_RE = /^[=#*~_]{3,}$/;

/** Split a multi-item paste into per-item Ctrl+C strings. */
export function splitMultiItemClipboardDump(items: string | string[]): string[] {
  const blocks = typeof items === 'string' ? [items] : items.map(String);
  const out: string[] = [];
  for (const block of blocks) {
    if (!block || !block.trim()) continue;
    const lines = block.split(/\r?\n/);
    const hasHeaders = lines.some(l => ITEM_CLASS_HEADER_RE.test(l.trim()) || RARITY_HEADER_RE.test(l.trim()));
    if (!hasHeaders) {
      for (const sub of block.trim().split(/\n\s*\n+/)) if (sub.trim()) out.push(sub.trim());
      continue;
    }
    const chunks: string[][] = [];
    let current: string[] = [];
    let lastNonEmpty = '';
    for (const ln of lines) {
      const s = ln.trim();
      if (DUMP_DIVIDER_ONLY_RE.test(s)) continue;
      if (ITEM_CLASS_HEADER_RE.test(s)) {
        if (current.some(x => x.trim())) { chunks.push(current); current = []; }
        current.push(ln);
        lastNonEmpty = s;
      } else if (RARITY_HEADER_RE.test(s)) {
        if (current.some(x => x.trim()) && !ITEM_CLASS_HEADER_RE.test(lastNonEmpty)) { chunks.push(current); current = []; }
        current.push(ln);
        lastNonEmpty = s;
      } else {
        current.push(ln);
        if (s) lastNonEmpty = s;
      }
    }
    if (current.some(x => x.trim())) chunks.push(current);
    for (const c of chunks) { const j = c.join('\n').trim(); if (j) out.push(j); }
  }
  if (!out.length) throw new Error('Provide at least one PoE2 Ctrl+C item to triage.');
  return out;
}
