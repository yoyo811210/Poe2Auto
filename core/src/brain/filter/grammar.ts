// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
// PoE2 0.5.5 .filter grammar tables, gamedata index and the line parser (poe2brain filters/grammar.py).

import { dataFile, rows } from '../db.ts';
import { POE2_PATCH } from './types.ts';

export const VALID_BLOCK_TYPES: ReadonlySet<string> = new Set(['Show', 'Hide', 'Minimal']);

export const VALID_COLORS = ['Red', 'Green', 'Blue', 'Brown', 'White', 'Yellow', 'Cyan', 'Grey', 'Orange', 'Pink', 'Purple'] as const;
export const VALID_COLOR_SET: ReadonlySet<string> = new Set(VALID_COLORS);

export const VALID_SHAPES = ['Circle', 'Diamond', 'Hexagon', 'Square', 'Star', 'Triangle', 'Cross', 'Moon', 'Raindrop', 'Kite', 'Pentagon', 'UpsideDownHouse'] as const;
export const VALID_SHAPE_SET: ReadonlySet<string> = new Set(VALID_SHAPES);

export const VALID_NAMED_SOUNDS = ['ShAlchemy', 'ShBlessed', 'ShChaos', 'ShDivine', 'ShExalted', 'ShFusing', 'ShGeneral', 'ShMirror', 'ShRegal', 'ShVaal'] as const;
export const VALID_NAMED_SOUND_SET: ReadonlySet<string> = new Set(VALID_NAMED_SOUNDS);

export const RARITY_ORDINAL: Readonly<Record<string, number>> = { Normal: 0, Magic: 1, Rare: 2, Unique: 3 };

export const NUMERIC_OPERATORS: ReadonlySet<string> = new Set(['=', '==', '!=', '!', '<', '<=', '>', '>=']);

export type ConditionKind = 'string_list' | 'number' | 'boolean' | 'rarity' | 'explicit_mod';
export type ConditionRuleSpec = { name: string; kind: ConditionKind; minVal: number | null; maxVal: number | null };

function spec(name: string, kind: ConditionKind, minVal: number | null = null, maxVal: number | null = null): [string, ConditionRuleSpec] {
  return [name, { name, kind, minVal, maxVal }];
}

export const POE2_VALID_CONDITIONS: ReadonlyMap<string, ConditionRuleSpec> = new Map([
  spec('Class', 'string_list'),
  spec('BaseType', 'string_list'),
  spec('Rarity', 'rarity'),
  spec('AreaLevel', 'number', 1, 100),
  spec('ItemLevel', 'number', 1, 100),
  spec('DropLevel', 'number', 1, 100),
  spec('WaystoneTier', 'number', 1, 16),
  spec('UnidentifiedItemTier', 'number', 1, 5),
  spec('Sockets', 'number', 0, 6),
  spec('Quality', 'number', 0, 100),
  spec('StackSize', 'number', 1, 1_000_000),
  spec('GemLevel', 'number', 1, 21),
  spec('Width', 'number', 1, 4),
  spec('Height', 'number', 1, 4),
  spec('BaseArmour', 'number', 0, 10_000),
  spec('BaseEvasion', 'number', 0, 10_000),
  spec('BaseEnergyShield', 'number', 0, 10_000),
  spec('BaseWard', 'number', 0, 10_000),
  spec('BaseDefencePercentile', 'number', 0, 100),
  spec('CorruptedMods', 'number', 0, 10),
  spec('Corrupted', 'boolean'),
  spec('TwiceCorrupted', 'boolean'),
  spec('Mirrored', 'boolean'),
  spec('Identified', 'boolean'),
  spec('FracturedItem', 'boolean'),
  spec('AnyEnchantment', 'boolean'),
  spec('AlwaysShow', 'boolean'),
  spec('HasVaalUniqueMod', 'boolean'),
  spec('IsVaalUnique', 'boolean'),
  spec('HasImplicitMod', 'boolean'),
  spec('HasExplicitMod', 'explicit_mod'),
  spec('HasEnchantment', 'string_list'),
]);

/** PoE1-only conditions and the PoE2 replacement advice (en, zh). */
export const POE1_BLOCKED_CONDITIONS: ReadonlyMap<string, { en: string; zh: string }> = new Map([
  ['SocketGroup', { en: 'PoE2 gear uses colorless Rune/Augment sockets; use `Sockets >= 2` instead.', zh: 'PoE2 裝備使用無色的符文／增幅插槽；請改用 `Sockets >= 2`。' }],
  ['LinkedSockets', { en: 'PoE2 links live on Skill Gems, not gear; remove `LinkedSockets`.', zh: 'PoE2 的連結在技能寶石上而非裝備；請移除 `LinkedSockets`。' }],
  ['MapTier', { en: 'PoE2 endgame uses Waystones; replace `MapTier` with `WaystoneTier`.', zh: 'PoE2 終局使用換界石；請將 `MapTier` 改為 `WaystoneTier`。' }],
  ['ShaperItem', { en: 'PoE1 Elder/Shaper influence does not exist in PoE2.', zh: 'PoE2 沒有 PoE1 的塑者／尊師勢力。' }],
  ['ElderItem', { en: 'PoE1 Elder/Shaper influence does not exist in PoE2.', zh: 'PoE2 沒有 PoE1 的塑者／尊師勢力。' }],
  ['ShapedMap', { en: 'PoE1 Shaped maps do not exist in PoE2; use `WaystoneTier`.', zh: 'PoE2 沒有 PoE1 的塑形地圖；請改用 `WaystoneTier`。' }],
  ['ElderMap', { en: 'PoE1 Elder maps do not exist in PoE2; use `WaystoneTier`.', zh: 'PoE2 沒有 PoE1 的尊師地圖；請改用 `WaystoneTier`。' }],
  ['HasInfluence', { en: 'PoE1 Conqueror/Shaper/Elder influences do not exist in PoE2.', zh: 'PoE2 沒有 PoE1 的征服者／塑者／尊師勢力。' }],
  ['HasSearingExarchImplicit', { en: 'PoE1 Eldritch implicits do not exist in PoE2.', zh: 'PoE2 沒有 PoE1 的異能固定詞綴。' }],
  ['HasEaterOfWorldsImplicit', { en: 'PoE1 Eldritch implicits do not exist in PoE2.', zh: 'PoE2 沒有 PoE1 的異能固定詞綴。' }],
  ['HasCruciblePassiveTree', { en: 'PoE1 Crucible trees do not exist in PoE2.', zh: 'PoE2 沒有 PoE1 的熔爐天賦樹。' }],
  ['BlightedMap', { en: 'PoE1 Blighted maps do not exist in PoE2.', zh: 'PoE2 沒有 PoE1 的凋落地圖。' }],
  ['UberBlightedMap', { en: 'PoE1 Blight-ravaged maps do not exist in PoE2.', zh: 'PoE2 沒有 PoE1 的凋落蔓延地圖。' }],
  ['Replica', { en: 'PoE1 Heist Replicas do not exist in PoE2.', zh: 'PoE2 沒有 PoE1 的劫盜複製品。' }],
  ['Scourged', { en: 'PoE1 Scourge items do not exist in PoE2.', zh: 'PoE2 沒有 PoE1 的災魘物品。' }],
  ['SynthesisedItem', { en: 'PoE1 Synthesised items do not exist in PoE2.', zh: 'PoE2 沒有 PoE1 的追憶物品。' }],
  ['GemQualityType', { en: 'PoE1 Alternate Gem Quality types do not exist in PoE2.', zh: 'PoE2 沒有 PoE1 的異能寶石品質類型。' }],
  ['AlternateQuality', { en: 'PoE1 Alternate Quality gems do not exist in PoE2.', zh: 'PoE2 沒有 PoE1 的異能品質寶石。' }],
  ['TransfiguredGem', { en: 'PoE1 Lab Transfigured gems do not exist in PoE2.', zh: 'PoE2 沒有 PoE1 的迷宮變異寶石。' }],
  ['EnchantmentPassiveNode', { en: 'PoE1 Cluster Jewel passive enchantments do not exist in PoE2.', zh: 'PoE2 沒有 PoE1 星團珠寶的天賦附魔。' }],
  ['EnchantmentPassiveNum', { en: 'PoE1 Cluster Jewel passive counts do not exist in PoE2.', zh: 'PoE2 沒有 PoE1 星團珠寶的天賦數量。' }],
  ['ArchnemesisMod', { en: 'PoE1 Archnemesis tokens do not exist in PoE2.', zh: 'PoE2 沒有 PoE1 的始祖魔詞綴。' }],
  ['ZanaMemory', { en: 'PoE1 Zana Memory maps do not exist in PoE2.', zh: 'PoE2 沒有 PoE1 的札娜記憶地圖。' }],
]);

export const POE2_VALID_ACTIONS: ReadonlySet<string> = new Set([
  'SetFontSize', 'SetTextColor', 'SetBorderColor', 'SetBackgroundColor',
  'PlayAlertSound', 'PlayAlertSoundPositional', 'CustomAlertSound', 'CustomAlertSoundOptional',
  'PlayEffect', 'MinimapIcon', 'DisableDropSound', 'EnableDropSound',
  'DisableDropSoundIfAlertSound', 'EnableDropSoundIfAlertSound', 'Continue',
]);

// ---------------------------------------------------------------- gamedata index

export type FilterGamedataIndex = {
  patch: string;
  /** SQLite / .datc64 item class id -> PoE2 filter `Class` name. */
  sqliteToFilterClass: ReadonlyMap<string, string>;
  validFilterClasses: ReadonlySet<string>;
  /** Internal ids that differ from the filter name (e.g. "Body Armour" -> "Body Armours"). */
  internalOnlyClassIds: ReadonlyMap<string, string>;
  basetypeToClasses: ReadonlyMap<string, ReadonlySet<string>>;
  basetypeDropLevels: ReadonlyMap<string, number>;
  livePoe2Basetypes: ReadonlySet<string>;
  dormantOrRemovedBasetypes: ReadonlySet<string>;
  uniquesByBasetype: ReadonlyMap<string, readonly string[]>;
};

type ItemClassMeta = {
  item_classes: Record<string, string>;
  extra_valid_basetypes?: Record<string, { filter_class?: string; drop_level?: number }>;
  dormant_or_removed_basetypes?: string[];
};

let cachedIndex: FilterGamedataIndex | undefined;

/** Build (once) the filter index from data/brain/filter/item_classes_0.5.5.json + poe2_0.5.5.sqlite. */
export function getFilterGamedataIndex(): FilterGamedataIndex {
  if (cachedIndex) return cachedIndex;
  const meta = dataFile<ItemClassMeta>(`filter/item_classes_${POE2_PATCH}.json`);

  const sqliteToFilter = new Map<string, string>();
  const internalOnly = new Map<string, string>();
  const validClasses = new Set<string>();
  for (const [icId, display] of Object.entries(meta.item_classes)) {
    const clean = display.trim();
    if (!clean) continue;
    sqliteToFilter.set(icId, clean);
    validClasses.add(clean);
    if (icId !== clean) internalOnly.set(icId, clean);
  }

  const btClasses = new Map<string, Set<string>>();
  const btDrop = new Map<string, number>();
  const live = new Set<string>();
  const dormant = new Set<string>(meta.dormant_or_removed_basetypes ?? []);
  const uniquesByBase = new Map<string, string[]>();
  const classesOf = (name: string): Set<string> => {
    let s = btClasses.get(name);
    if (!s) { s = new Set(); btClasses.set(name, s); }
    return s;
  };

  for (const [nm, info] of Object.entries(meta.extra_valid_basetypes ?? {})) {
    const fc = (info.filter_class ?? '').trim();
    const s = classesOf(nm);
    if (fc) s.add(fc);
    if (!btDrop.has(nm)) btDrop.set(nm, Math.trunc(Number(info.drop_level ?? 1)));
    live.add(nm);
  }

  for (const r of rows<{ name: string | null; item_class: string; drop_level: number | null; is_live_poe2: number }>(
    'SELECT name, item_class, drop_level, is_live_poe2 FROM base_items')) {
    const name = r.name;
    if (!name || name.startsWith('[DNT]') || dormant.has(name)) continue;
    const fc = sqliteToFilter.get(r.item_class) ?? '';
    const s = classesOf(name);
    if (fc) s.add(fc);
    btDrop.set(name, Math.trunc(r.drop_level || 1));
    if (r.is_live_poe2) live.add(name);
  }

  for (const r of rows<{ name: string | null; gem_kind: string; is_live_poe2: number }>('SELECT name, gem_kind, is_live_poe2 FROM gems')) {
    const name = r.name;
    if (!name || name.startsWith('[DNT]')) continue;
    const s = classesOf(name);
    if (r.gem_kind === 'support') s.add('Support Gems');
    else if (r.gem_kind === 'active') s.add('Skill Gems');
    if (!btDrop.has(name)) btDrop.set(name, 1);
    if (r.is_live_poe2) live.add(name);
  }

  for (const r of rows<{ name: string | null; is_live_poe2: number }>('SELECT name, is_live_poe2 FROM augments')) {
    const name = r.name;
    if (!name || dormant.has(name)) continue;
    classesOf(name).add('Augment');
    if (!btDrop.has(name)) btDrop.set(name, 1);
    if (r.is_live_poe2) live.add(name);
  }

  for (const r of rows<{ name: string | null; category: string; is_active_drop_in_patch: number }>(
    'SELECT name, category, is_active_drop_in_patch FROM crafting_levers')) {
    const name = r.name;
    if (!name) continue;
    if (!r.is_active_drop_in_patch) {
      dormant.add(name);
      btClasses.delete(name);
      live.delete(name);
      continue;
    }
    classesOf(name).add(r.category === 'omen' ? 'Omen' : 'Stackable Currency');
    if (!btDrop.has(name)) btDrop.set(name, 1);
    live.add(name);
  }

  for (const r of rows<{ name: string | null; base_type: string | null }>('SELECT name, base_type FROM uniques WHERE is_live_poe2 = 1')) {
    if (!r.name || !r.base_type) continue;
    let lst = uniquesByBase.get(r.base_type);
    if (!lst) { lst = []; uniquesByBase.set(r.base_type, lst); }
    if (!lst.includes(r.name)) lst.push(r.name);
  }

  cachedIndex = {
    patch: POE2_PATCH,
    sqliteToFilterClass: sqliteToFilter,
    validFilterClasses: validClasses,
    internalOnlyClassIds: internalOnly,
    basetypeToClasses: btClasses,
    basetypeDropLevels: btDrop,
    livePoe2Basetypes: live,
    dormantOrRemovedBasetypes: dormant,
    uniquesByBasetype: uniquesByBase,
  };
  return cachedIndex;
}

/** Map an internal item class id (or already-valid filter class) to its PoE2 filter `Class` name. */
export function toFilterClass(sqliteItemClass: string, index: FilterGamedataIndex = getFilterGamedataIndex()): string | null {
  if (index.validFilterClasses.has(sqliteItemClass)) return sqliteItemClass;
  return index.sqliteToFilterClass.get(sqliteItemClass) || null;
}

// ---------------------------------------------------------------- parser

const TOKEN_RE = /"([^"]*)"|(==|!=|<=|>=|<|>|=|!)|([^\s"#]+)/g;
const META_TYPE_RE = /\$type->([A-Za-z0-9_.-]+)/;
const META_TIER_RE = /\$tier->([A-Za-z0-9_.-]+)/;

export function splitCodeAndComment(line: string): [string, string | null] {
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') inQuotes = !inQuotes;
    else if (ch === '#' && !inQuotes) return [line.slice(0, i).trimEnd(), line.slice(i + 1).trim()];
  }
  return [line.trimEnd(), null];
}

export type Token = ['quoted' | 'op' | 'word', string, number];

export function tokenizeStatement(code: string): Token[] {
  const out: Token[] = [];
  for (const m of code.matchAll(TOKEN_RE)) {
    if (m[1] !== undefined) out.push(['quoted', m[1], m.index]);
    else if (m[2] !== undefined) out.push(['op', m[2], m.index]);
    else if (m[3] !== undefined) out.push(['word', m[3], m.index]);
  }
  return out;
}

export type ParsedStatement = {
  line: number;
  rawCode: string;
  keyword: string;
  operator: string | null;
  operatorEndCol: number | null;
  firstValueCol: number | null;
  values: string[];
  quotedFlags: boolean[];
  comment: string | null;
};

export type ParsedFilterBlock = {
  blockIndex: number;
  line: number;
  visibility: string;
  headerComment: string | null;
  metaType: string | null;
  metaTier: string | null;
  leadingComments: string[];
  statements: ParsedStatement[];
};

export type ParsedImport = { line: number; path: string; optional: boolean; comment: string | null };

export type ParsedFilter = {
  preambleComments: string[];
  imports: ParsedImport[];
  blocks: ParsedFilterBlock[];
  trailingComments: string[];
  syntaxErrors: Array<[number, string]>;
};

function fmtValues(values: readonly string[], qflags: readonly boolean[]): string[] {
  const n = Math.min(values.length, qflags.length);
  const out: string[] = [];
  for (let i = 0; i < n; i++) out.push(qflags[i] || values[i]!.includes(' ') ? `"${values[i]}"` : values[i]!);
  return out;
}

export function renderStatement(st: ParsedStatement): string {
  let base: string;
  if (st.keyword === 'Continue') {
    base = '\tContinue';
  } else if (st.keyword === 'HasExplicitMod') {
    let opPart = '';
    const vals = [...st.values];
    const qflags = [...st.quotedFlags];
    if (st.operator && vals.length && /^\d+$/.test(vals[0]!)) {
      opPart = ` ${st.operator}${vals.shift()}`;
      qflags.shift();
    }
    const formatted = fmtValues(vals, qflags);
    base = `\tHasExplicitMod${opPart}${formatted.length ? ' ' + formatted.join(' ') : ''}`;
  } else {
    const opStr = st.operator ? ` ${st.operator}` : '';
    const formatted = fmtValues(st.values, st.quotedFlags);
    base = `\t${st.keyword}${opStr}${formatted.length ? ' ' + formatted.join(' ') : ''}`;
  }
  return st.comment ? `${base} # ${st.comment}` : base;
}

export function renderBlock(blk: ParsedFilterBlock): string {
  const out = [...blk.leadingComments];
  out.push(blk.headerComment ? `${blk.visibility} # ${blk.headerComment}` : blk.visibility);
  for (const st of blk.statements) out.push(renderStatement(st));
  return out.join('\n');
}

export function renderFilter(parsed: ParsedFilter, opts: { preserveImportOrder?: boolean } = {}): string {
  const parts: string[] = [];
  if (parsed.preambleComments.length) parts.push(parsed.preambleComments.join('\n'));
  const sections: Array<[number, string]> = [];
  for (const imp of parsed.imports) {
    const opt = imp.optional ? ' Optional' : '';
    const cmt = imp.comment ? ` # ${imp.comment}` : '';
    sections.push([imp.line, `Import "${imp.path}"${opt}${cmt}`]);
  }
  for (const blk of parsed.blocks) sections.push([blk.line, renderBlock(blk)]);
  if (opts.preserveImportOrder) sections.sort((a, b) => a[0] - b[0]);
  for (const [, s] of sections) parts.push(s);
  if (parsed.trailingComments.length) parts.push(parsed.trailingComments.join('\n'));
  return parts.join('\n\n') + '\n';
}

/** Python str.splitlines() for the separators a filter file can contain. */
export function splitLines(text: string): string[] {
  const lines = text.split(/\r\n|\r|\n|\v|\f|\x1c|\x1d|\x1e|\x85|\u2028|\u2029/);
  if (lines.length && lines[lines.length - 1] === '') lines.pop();
  return lines;
}

export function parseFilterText(text: string): ParsedFilter {
  const parsed: ParsedFilter = { preambleComments: [], imports: [], blocks: [], trailingComments: [], syntaxErrors: [] };
  let pending: string[] = [];
  let current: ParsedFilterBlock | null = null;
  let seenFirstBlock = false;

  const lines = splitLines(text);
  for (let li = 0; li < lines.length; li++) {
    const lineNo = li + 1;
    const rawLine = lines[li]!;
    const stripped = rawLine.trim();
    if (!stripped) continue;
    if (stripped.startsWith('#')) {
      pending.push(rawLine.trimEnd());
      continue;
    }

    const [code, inlineCmt] = splitCodeAndComment(rawLine);
    if ((code.match(/"/g)?.length ?? 0) % 2 !== 0) {
      parsed.syntaxErrors.push([lineNo, 'Unterminated double-quoted string literal.']);
      continue;
    }
    const tokens = tokenizeStatement(code);
    if (!tokens.length) continue;

    const [firstKind, firstVal] = tokens[0]!;
    const isTopWord = firstKind === 'word' && (VALID_BLOCK_TYPES.has(firstVal) || firstVal === 'Import');

    if (isTopWord && firstVal === 'Import') {
      if (!seenFirstBlock && pending.length) {
        parsed.preambleComments.push(...pending);
        pending = [];
      }
      if (tokens.length < 2) {
        parsed.syntaxErrors.push([lineNo, 'Import requires a quoted file path, e.g. Import "extra.filter".']);
        continue;
      }
      parsed.imports.push({
        line: lineNo,
        path: tokens[1]![1],
        optional: tokens.slice(2).some(t => t[1] === 'Optional'),
        comment: inlineCmt,
      });
      continue;
    }

    if (isTopWord && VALID_BLOCK_TYPES.has(firstVal)) {
      let blockComments: string[];
      if (!seenFirstBlock) {
        // Keep banner comments before the first section/waypoint header as preamble
        let splitIdx = Math.max(0, pending.length - 4);
        const found = pending.findIndex(c => c.includes('[[') || c.includes('OVERRIDE'));
        if (found >= 0) splitIdx = found;
        parsed.preambleComments.push(...pending.slice(0, splitIdx));
        blockComments = pending.slice(splitIdx);
        seenFirstBlock = true;
      } else {
        blockComments = pending;
      }
      pending = [];

      if (tokens.length > 1) parsed.syntaxErrors.push([lineNo, `Unexpected tokens after block keyword '${firstVal}'.`]);

      const mType = META_TYPE_RE.exec(inlineCmt ?? '');
      const mTier = META_TIER_RE.exec(inlineCmt ?? '');
      current = {
        blockIndex: parsed.blocks.length,
        line: lineNo,
        visibility: firstVal,
        headerComment: inlineCmt,
        metaType: mType ? mType[1]! : null,
        metaTier: mTier ? mTier[1]! : null,
        leadingComments: blockComments,
        statements: [],
      };
      parsed.blocks.push(current);
      continue;
    }

    if (current === null) {
      parsed.syntaxErrors.push([lineNo, `Statement '${firstVal}' appears outside any Show/Hide block.`]);
      continue;
    }

    // Comments inside a block are dropped
    if (pending.length) pending = [];

    let op: string | null = null;
    let opEnd: number | null = null;
    let firstValCol: number | null = null;
    let idx = 1;
    if (idx < tokens.length && tokens[idx]![0] === 'op') {
      op = tokens[idx]![1];
      opEnd = tokens[idx]![2] + op.length;
      idx++;
    }
    if (idx < tokens.length) firstValCol = tokens[idx]![2];
    const vals: string[] = [];
    const qflags: boolean[] = [];
    for (const [kind, val] of tokens.slice(idx)) {
      vals.push(val);
      qflags.push(kind === 'quoted');
    }
    current.statements.push({
      line: lineNo,
      rawCode: code.trim(),
      keyword: firstVal,
      operator: op,
      operatorEndCol: opEnd,
      firstValueCol: firstValCol,
      values: vals,
      quotedFlags: qflags,
      comment: inlineCmt,
    });
  }

  if (pending.length) {
    if (!seenFirstBlock) parsed.preambleComments.push(...pending);
    else parsed.trailingComments.push(...pending);
  }
  return parsed;
}
