// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
// Shared helpers for the stash-regex / tablet / relic port: bilingual text, Python-compatible
// number formatting and tuple ordering, and a small Ctrl+C clipboard parser (English client).

/** Human-readable text in Traditional Chinese (Taiwan) and English. */
export interface Bilingual {
  zh: string;
  en: string;
}

export function bi(zh: string, en: string): Bilingual {
  return { zh, en };
}

export const POE2_PATCH = '0.5.5';

/** Python `round(x, nd)` (round half to even on exact binary ties). */
export function pyRound(x: number, nd = 0): number {
  if (!Number.isFinite(x)) return x;
  const m = 10 ** nd;
  const y = x * m;
  const fl = Math.floor(y);
  if (y - fl === 0.5 && (fl + 0.5) / m === x) return (Math.abs(fl % 2) === 0 ? fl : fl + 1) / m;
  if (nd === 0) return Math.round(y);
  return Number(x.toFixed(nd));
}

/** Python `f"{v:g}"` for the magnitudes used here. */
export function fmtG(v: number): string {
  if (Number.isInteger(v)) return String(v);
  return String(Number(v.toPrecision(6)));
}

/** Python `str(int(v)) if v.is_integer() else f"{v:g}"`. */
export function fmtNum(v: number): string {
  return Number.isInteger(v) ? String(Math.trunc(v)) : fmtG(v);
}

export type TupleItem = number | string | boolean;

/** Lexicographic comparison of Python-style tuples. */
export function cmpTuple(a: readonly TupleItem[], b: readonly TupleItem[]): number {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    const x = a[i];
    const y = b[i];
    if (x === y) continue;
    if (typeof x === 'string' && typeof y === 'string') return x < y ? -1 : 1;
    const nx = Number(x);
    const ny = Number(y);
    if (nx !== ny) return nx < ny ? -1 : 1;
  }
  return a.length - b.length;
}

/** Python `repr()` of a plain string (single quotes unless it contains one). */
export function pyRepr(s: string): string {
  if (s.includes("'") && !s.includes('"')) return `"${s}"`;
  return `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
}

const DELIMITER_SPLIT_RE = /[,;\n]+/;

/** poe2brain `coerce_str_list(value, split_delimiters=True)`. */
export function coerceStrList(value: readonly string[] | string | null | undefined, splitDelimiters = true): string[] {
  if (value === null || value === undefined) return [];
  const raw = typeof value === 'string' ? [value] : value.map(String);
  const out: string[] = [];
  for (const item of raw) {
    const parts = splitDelimiters ? item.split(DELIMITER_SPLIT_RE) : [item];
    for (const p of parts) {
      const c = p.trim();
      if (c) out.push(c);
    }
  }
  return out;
}

export function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** `re.search(pattern, text, re.I)`; a pattern JS cannot compile counts as no match. */
export function searchI(pattern: string, text: string): boolean {
  try {
    return new RegExp(pattern, 'i').test(text);
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------------------------
// Minimal Ctrl+C clipboard parser (subset of poe2brain trade/item_parser.parse_clipboard_item
// covering what waystone / tablet / relic inspection reads). English client text only; translate
// Taiwan-client text first (Poe2Auto's itemText.toEnglishItemText).
// ---------------------------------------------------------------------------------------------

export type ModDomain = 'explicit' | 'implicit' | 'enchant' | 'rune' | 'fractured' | 'desecrated' | 'crafted' | 'corrupted' | 'skill';
export type AffixSide = 'prefix' | 'suffix' | 'implicit' | 'corrupted' | 'enchant' | 'skill' | 'none';
export type ItemRarity = 'normal' | 'magic' | 'rare' | 'unique' | 'gem' | 'currency';

export interface ParsedMod {
  rawText: string;
  domain: ModDomain;
  affixSide: AffixSide | null;
  affixName: string | null;
  displayTier: number | null;
  values: number[];
}

export interface ParsedClipboardItem {
  rawText: string;
  itemClass: string | null;
  rarity: ItemRarity;
  name: string | null;
  baseType: string;
  itemLevel: number | null;
  corrupted: boolean;
  waystoneTier: number | null;
  waystoneRevives: number | null;
  waystoneDropChancePct: number | null;
  mods: ParsedMod[];
}

const UNIDENTIFIED_RE = /^Unidentified(?:\s*\(Tier\s*(\d+)\))?$/;
const WAYSTONE_TIER_NAME_RE = /Waystone\s*\(Tier\s*(\d+)\)/;
const TABLET_IMPLICIT_LINE_PARSER_RE = /^(?:\d+(?:\(\d+-\d+\))?\s+uses remaining|Adds an? .+ to a Map)$/i;
const MOD_HEADER_RE = /^([^"]+)(?:\s+"([^"]*)")?(?:\s*\(Tier:\s*(\d+)\))?(?:\s*\(Rank:\s*(\d+)\))?$/;
const INLINE_ROLL_RE = /((?<!\d|\))[+-]?\d+(?:\.\d+)?)\(([+-]?\d+(?:\.\d+)?)(?:-([+-]?\d+(?:\.\d+)?))?\)/g;
const PLAIN_NUMBER_RE = /(?<!\d)[+-]?\d+(?:\.\d+)?/g;
const QUALITY_HEADER_RE = /^Quality(?:\s*\(([^)]+)\))?:\s*[+-]?(\d+)%/;

const SUFFIX_DOMAIN_MARKERS: Array<[string, ModDomain]> = [
  [' (enchant)', 'enchant'],
  [' (rune)', 'rune'],
  [' (added rune)', 'rune'],
  [' (implicit)', 'implicit'],
  [' (fractured)', 'fractured'],
  [' (desecrated)', 'desecrated'],
  [' (crafted)', 'crafted'],
];

const HELP_TEXT_PREFIXES = [
  'Right Click to ',
  'Right-click to ',
  'Can be used in a ',
  'Place into an allocated ',
  'Place one or more Skill Gems ',
  "Place into a Skill's Support ",
  'Used automatically when condition is met.',
  'Socket this into ',
  'Combine this with ',
  'Click to ',
];

const PROPERTY_PREFIXES = [
  'Area Level:', 'Number of Trials:', 'Spirit:', 'Charm Slots:', 'Armour:', 'Evasion Rating:', 'Energy Shield:',
  'Runic Ward:', 'Block chance:', 'Physical Damage:', 'Elemental Damage:', 'Fire Damage:', 'Cold Damage:',
  'Lightning Damage:', 'Chaos Damage:', 'Critical Hit Chance:', 'Attacks per Second:', 'Reload Time:',
  'Pack Size:', 'Magic Monsters:', 'Rare Monsters:', 'Item Rarity:', 'Monster Rarity:', 'Monster Effectiveness:',
];

function splitSections(clipboard: string): string[][] {
  const sections: string[][] = [[]];
  for (const raw of clipboard.trim().split(/\r?\n/)) {
    const line = raw.trim();
    if (line === '--------') {
      if (sections[sections.length - 1]!.length) sections.push([]);
    } else if (line) {
      sections[sections.length - 1]!.push(line);
    }
  }
  return sections.filter(s => s.length);
}

function extractInlineRolls(line: string): { clean: string; values: number[] } {
  const clean = line.replace(INLINE_ROLL_RE, (_m, val: string) => val).replace(/\(\)/g, '');
  const values = [...clean.matchAll(PLAIN_NUMBER_RE)].map(m => Number(m[0]));
  return { clean, values };
}

function parseModHeader(header: string): { domain: ModDomain; side: AffixSide | null; name: string | null; tier: number | null } {
  const inner = header.slice(1, -1).trim();
  const parts = inner.split('—').map(p => p.trim());
  const m = MOD_HEADER_RE.exec(parts[0]!);
  if (!m) return { domain: 'explicit', side: null, name: null, tier: null };
  let kind = m[1]!.trim();
  const name = m[2] || null;
  const tier = m[3] ? Number(m[3]) : null;
  let domain: ModDomain = 'explicit';
  let side: AffixSide | null = null;
  for (const [pre, dom] of [['Fractured', 'fractured'], ['Desecrated', 'desecrated'], ['Crafted', 'crafted']] as const) {
    if (kind.startsWith(pre)) {
      domain = dom;
      kind = kind.slice(pre.length).trim();
      break;
    }
  }
  if (kind.includes('Prefix')) side = 'prefix';
  else if (kind.includes('Suffix')) side = 'suffix';
  else if (kind.includes('Implicit')) {
    side = 'implicit';
    if (domain === 'explicit') domain = 'implicit';
  } else if (kind.includes('Corruption Enhancement')) {
    domain = 'corrupted';
    side = 'corrupted';
  } else if (kind.includes('Enhancement')) {
    domain = 'enchant';
    side = 'enchant';
  } else if (kind.includes('Unique')) side = 'none';
  return { domain, side, name, tier };
}

function stripStatLineSuffix(line: string, fallback: ModDomain): { line: string; domain: ModDomain } {
  let domain = fallback;
  for (const [suffix, dom] of SUFFIX_DOMAIN_MARKERS) {
    if (line.endsWith(suffix)) {
      line = line.slice(0, -suffix.length).trimEnd();
      if (fallback !== 'fractured' || dom === 'fractured') domain = dom;
      break;
    }
  }
  for (const marker of [' — Unscalable Value', ' - Unscalable Value']) {
    if (line.endsWith(marker)) {
      line = line.slice(0, -marker.length).trimEnd();
      break;
    }
  }
  return { line, domain };
}

function parseRarity(s: string): ItemRarity {
  const low = s.trim().toLowerCase();
  if (low === 'divination card') return 'currency';
  return (['normal', 'magic', 'rare', 'unique', 'gem', 'currency'] as const).find(r => r === low) ?? 'normal';
}

/** Parse English Ctrl+C item text (the fields the regex / tablet / relic tools read). */
export function parseClipboardItem(rawText: string): ParsedClipboardItem {
  const sections = splitSections(rawText);
  if (!sections.length) throw new Error('Empty clipboard item text');
  if (sections[0]!.length >= 3 && sections[0]![2]!.startsWith('You cannot use this item')) {
    const head = sections[0]!.slice(0, 2);
    if (sections.length > 1) {
      sections[1] = [...head, ...sections[1]!];
      sections.shift();
    }
  }
  const sec0 = [...sections[0]!];
  let itemClass: string | null = null;
  if (sec0.length && sec0[0]!.startsWith('Item Class:')) itemClass = sec0.shift()!.split(':').slice(1).join(':').trim();
  let rarity: ItemRarity = 'normal';
  if (sec0.length && sec0[0]!.startsWith('Rarity:')) rarity = parseRarity(sec0.shift()!.split(':').slice(1).join(':'));
  if (!sec0.length) throw new Error('Missing item name/base type in nameplate section');

  const lineA = sec0[0]!;
  const lineB = sec0.length > 1 ? sec0[1]! : null;
  let identified = true;
  for (const s of sections.slice(1)) if (s.length === 1 && UNIDENTIFIED_RE.test(s[0]!)) identified = false;

  let name: string | null = null;
  let baseType: string;
  if (lineB !== null) {
    name = lineA;
    baseType = lineB;
  } else {
    let single = lineA;
    for (const q of ['Superior ', 'Exceptional ']) {
      if (single.startsWith(q) && (rarity === 'normal' || !identified)) {
        single = single.slice(q.length);
        break;
      }
    }
    if (rarity === 'magic' && identified) {
      name = lineA;
      baseType = single;
    } else if (rarity === 'gem' || rarity === 'currency') {
      name = single;
      baseType = single;
    } else {
      baseType = single;
      name = rarity === 'unique' && identified ? single : null;
    }
  }
  const lowClass = (itemClass ?? '').toLowerCase();
  const category = lowClass.includes('tablet') || lowClass === 'toweraugmentation' ? 'Tablet' : lowClass === 'relics' || lowClass === 'relic' ? 'Relic' : lowClass.includes('jewel') ? 'Jewel' : null;

  let waystoneTier: number | null = null;
  const wm = WAYSTONE_TIER_NAME_RE.exec(baseType);
  if (wm) waystoneTier = Number(wm[1]);

  let itemLevel: number | null = null;
  let areaLevel: number | null = null;
  let corrupted = false;
  let waystoneRevives: number | null = null;
  let waystoneDropChancePct: number | null = null;
  let seenItemLevel = false;
  const mods: ParsedMod[] = [];

  const appendMod = (raw: string, domain: ModDomain, side: AffixSide | null = null, affixName: string | null = null, tier: number | null = null): void => {
    const { clean, values } = extractInlineRolls(raw);
    let d = domain;
    let s = side;
    if (clean.startsWith('Grants Skill:') && d === 'explicit') {
      d = 'skill';
      s = 'skill';
    }
    mods.push({ rawText: clean, domain: d, affixSide: s, affixName, displayTier: tier, values });
  };

  const endsWithMarker = (ln: string): boolean => SUFFIX_DOMAIN_MARKERS.some(([sfx]) => ln.endsWith(sfx));

  sections.slice(1).forEach((sec, i) => {
    const secIdx = i + 1;
    const first = sec[0]!;
    if (sec.length === 1) {
      if (first === 'Corrupted' || first === 'Twice Corrupted') { corrupted = true; return; }
      if (first === 'Sanctified' || first === 'Mirrored' || first === 'Fractured Item' || first === 'Foil Unique' || UNIDENTIFIED_RE.test(first)) return;
      if (first.startsWith('Note:')) return;
      if (first.startsWith('Item Level:')) {
        itemLevel = Number(first.split(':')[1]!.replace(/[^\d]/g, ''));
        seenItemLevel = true;
        return;
      }
      if (first.startsWith('Stack Size:') || first.startsWith('Sockets:')) return;
    }
    if (first.startsWith('Requires:')) return;
    if (HELP_TEXT_PREFIXES.some(p => first.startsWith(p))) return;

    let isProp = false;
    for (const line of sec) {
      if (QUALITY_HEADER_RE.test(line)) isProp = true;
      else if (line.startsWith('Item Level:')) {
        itemLevel = Number(line.split(':')[1]!.replace(/[^\d]/g, ''));
        seenItemLevel = true;
        isProp = true;
      } else if (line.startsWith('Area Level:')) {
        areaLevel = Number(line.split(':')[1]!.replace(/[^\d]/g, ''));
        isProp = true;
      } else if (line.startsWith('Waystone Tier:') || line.startsWith('Map Tier:')) {
        const m = /\d+/.exec(line);
        if (m) waystoneTier = Number(m[0]);
        isProp = true;
      } else if (line.startsWith('Revives Available:')) {
        const m = /\d+/.exec(line);
        if (m) waystoneRevives = Number(m[0]);
        isProp = true;
      } else if (line.startsWith('Waystone Drop Chance:')) {
        const m = /[+-]?\d+/.exec(line);
        if (m) waystoneDropChancePct = Number(m[0]);
        isProp = true;
      } else if (PROPERTY_PREFIXES.some(p => line.startsWith(p))) {
        isProp = true;
      } else if (['Victorious', 'Cowardly', 'Deadly'].includes(line) && areaLevel !== null) {
        isProp = true;
      }
    }
    if (isProp) return;
    if (rarity === 'currency') return;
    if (!seenItemLevel && areaLevel === null && category !== 'Jewel' && category !== 'Relic'
      && !sec.some(ln => ln.startsWith('{') || ln.startsWith('Grants Skill:') || endsWithMarker(ln))) return;
    if (rarity === 'unique' && secIdx === sections.length - 1 && !sec.some(ln => ln.startsWith('{') || endsWithMarker(ln))) return;

    let inReminder = false;
    if (first.startsWith('{') && first.endsWith('}')) {
      let cur = { domain: 'explicit' as ModDomain, side: null as AffixSide | null, name: null as string | null, tier: null as number | null };
      for (const line of sec) {
        if (line.startsWith('{') && line.endsWith('}')) { cur = parseModHeader(line); continue; }
        if (line.startsWith('(')) { if (!line.endsWith(')')) inReminder = true; continue; }
        if (inReminder) { if (line.endsWith(')')) inReminder = false; continue; }
        if (line === 'Desecrated Prefix' || line === 'Desecrated Suffix') continue;
        const st = stripStatLineSuffix(line, cur.domain);
        appendMod(st.line, st.domain, cur.side, cur.name, cur.tier);
      }
    } else {
      for (const line of sec) {
        if (line.startsWith('(')) { if (!line.endsWith(')')) inReminder = true; continue; }
        if (inReminder) { if (line.endsWith(')')) inReminder = false; continue; }
        if (line === 'Desecrated Prefix' || line === 'Desecrated Suffix') continue;
        const def: ModDomain = line.startsWith('Grants Skill:') ? 'skill'
          : category === 'Tablet' && TABLET_IMPLICIT_LINE_PARSER_RE.test(line) ? 'implicit' : 'explicit';
        const st = stripStatLineSuffix(line, def);
        appendMod(st.line, st.domain, st.domain === 'implicit' ? 'implicit' : null);
      }
    }
  });

  return { rawText, itemClass, rarity, name, baseType, itemLevel, corrupted, waystoneTier, waystoneRevives, waystoneDropChancePct, mods };
}
