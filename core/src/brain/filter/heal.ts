// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
// Filter doctor: migrate PoE1 / PoE2 0.1 filters to valid Patch 0.5.5 syntax (poe2brain filters/neversink.py, heal part).

import {
  NUMERIC_OPERATORS, POE1_BLOCKED_CONDITIONS, POE2_VALID_ACTIONS, POE2_VALID_CONDITIONS, RARITY_ORDINAL,
  VALID_COLOR_SET, VALID_NAMED_SOUND_SET, VALID_SHAPE_SET,
  getFilterGamedataIndex, parseFilterText, renderFilter, splitCodeAndComment, splitLines,
} from './grammar.ts';
import type { FilterGamedataIndex, ParsedFilter, ParsedFilterBlock, ParsedStatement } from './grammar.ts';
import { FilterValidator, intervalsDisjoint, isAbsSoundPath, numericInterval } from './validator.ts';
import type { Interval } from './validator.ts';
import { POE2_PATCH, capitalize, isDigits, isSignedDigits, pyListRepr, pySorted } from './types.ts';
import type { FilterDirView, FilterHealReport } from './types.ts';

const STALE_01_PREFIX_RE = /^(?:expert|advanced)\s*(.+)$/is;

const POE1_CLASS_ALIASES: Readonly<Record<string, string>> = {
  map: 'Waystones',
  maps: 'Waystones',
  'utility flask': 'Charms',
  'utility flasks': 'Charms',
  utilityflask: 'Charms',
  warstaff: 'Quarterstaves',
  warstaves: 'Quarterstaves',
  'active skill gem': 'Skill Gems',
  'active skill gems': 'Skill Gems',
  'support skill gem': 'Support Gems',
  'support skill gems': 'Support Gems',
  'thrusting one hand swords': 'One Hand Swords',
  'thrusting one hand sword': 'One Hand Swords',
  'rune daggers': 'Daggers',
  'rune dagger': 'Daggers',
  scepter: 'Sceptres',
  scepters: 'Sceptres',
  'body armor': 'Body Armours',
  'body armors': 'Body Armours',
};

const RENAMED_01_BASETYPES: Readonly<Record<string, string>> = {
  'dualstring bow': 'Gemini Bow',
};

/** Close unterminated quotes line by line (fix notes go to `fixes`). */
export function repairRawSyntaxLines(rawText: string, fixes: string[]): string {
  const out: string[] = [];
  const lines = splitLines(rawText);
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]!;
    const stripped = raw.trim();
    if (!stripped || stripped.startsWith('#')) {
      out.push(raw);
      continue;
    }
    const [code, cmt] = splitCodeAndComment(raw);
    if ((code.match(/"/g)?.length ?? 0) % 2 !== 0) {
      const fixed = `${code}"`;
      fixes.push(`L${i + 1}: Closed unterminated double-quoted string literal.`);
      out.push(cmt ? `${fixed} # ${cmt}` : fixed);
    } else {
      out.push(raw);
    }
  }
  return out.join('\n') + (rawText.endsWith('\n') ? '\n' : '');
}

type Fix = [string | null, string | null];

function healSingleClass(val: string, isExact: boolean, index: FilterGamedataIndex, internalCi: Map<string, string>, validFcCi: Map<string, string>): Fix {
  const low = val.trim().toLowerCase();
  if (!low) return [null, 'Removed empty Class literal ""'];
  const internal = index.internalOnlyClassIds.get(val);
  if (internal !== undefined) return [internal, `Healed singular/internal Class "${val}" -> "${internal}"`];
  if (low in POE1_CLASS_ALIASES) {
    const t = POE1_CLASS_ALIASES[low]!;
    return [t, `Migrated PoE1 Class "${val}" -> "${t}"`];
  }
  if (internalCi.has(low)) {
    const t = internalCi.get(low)!;
    return [t, `Healed singular/internal Class "${val}" -> "${t}"`];
  }
  if (isExact) {
    if (index.validFilterClasses.has(val)) return [val, null];
    if (validFcCi.has(low)) {
      const t = validFcCi.get(low)!;
      return [t, `Normalized Class casing "${val}" -> "${t}"`];
    }
    return [null, `Pruned unsupported PoE1/unknown Class "${val}"`];
  }
  if ([...index.validFilterClasses].some(fc => fc.includes(val))) return [val, null];
  if (validFcCi.has(low)) {
    const t = validFcCi.get(low)!;
    return [t, `Normalized Class casing "${val}" -> "${t}"`];
  }
  const sub = pySorted(index.validFilterClasses).find(fc => fc.toLowerCase().includes(low));
  if (sub) return [sub, `Normalized Class "${val}" -> "${sub}"`];
  return [null, `Pruned unsupported PoE1/unknown Class "${val}"`];
}

function healSingleBasetype(val: string, isExact: boolean, index: FilterGamedataIndex, liveCi: Map<string, string>, dormantCi: Set<string>): Fix {
  const clean = val.trim();
  const low = clean.toLowerCase();
  if (!clean) return [null, 'Removed empty BaseType literal ""'];
  if (index.dormantOrRemovedBasetypes.has(clean) || dormantCi.has(low)) return [null, `Pruned dormant/removed BaseType "${val}"`];
  if (isExact && index.basetypeToClasses.has(clean)) return [clean, null];
  if (!isExact && [...index.basetypeToClasses.keys()].some(bt => bt.includes(clean))) return [clean, null];
  if (low in RENAMED_01_BASETYPES) {
    const renamed = RENAMED_01_BASETYPES[low]!;
    if (index.basetypeToClasses.has(renamed)) return [renamed, `Migrated Patch 0.1 BaseType "${val}" -> "${renamed}"`];
  }
  if (liveCi.has(low)) {
    const canon = liveCi.get(low)!;
    return [canon, `Normalized BaseType "${val}" -> "${canon}"`];
  }
  const m = STALE_01_PREFIX_RE.exec(clean);
  if (m) {
    const stripped = m[1]!.trim();
    const cand = RENAMED_01_BASETYPES[stripped.toLowerCase()] ?? stripped;
    const cl = cand.toLowerCase();
    if (dormantCi.has(cl)) return [null, `Pruned dormant/removed BaseType "${val}"`];
    if (liveCi.has(cl)) {
      const canon = liveCi.get(cl)!;
      return [canon, `Stripped stale 0.1 prefix "${val}" -> "${canon}"`];
    }
    if (!isExact && [...liveCi.values()].some(bt => bt.toLowerCase().includes(cl))) return [cand, `Stripped stale 0.1 prefix "${val}" -> "${cand}"`];
  }
  return [null, `Pruned unknown/PoE1 BaseType "${val}"`];
}

/** Repair a parsed filter in place; returns `[fixes, healedItems, prunedBlocks]`. */
export function healParsedFilter(
  parsed: ParsedFilter, index: FilterGamedataIndex = getFilterGamedataIndex(),
  opts: { filterDir?: FilterDirView | null; initialFixes?: string[] } = {},
): [string[], string[], number] {
  const filterDir = opts.filterDir ?? null;
  const fixes = [...(opts.initialFixes ?? [])];
  const healedItems: string[] = [];
  let pruned = 0;

  for (const [ln, msg] of parsed.syntaxErrors) fixes.push(`L${ln}: Dropped malformed statement (${msg})`);
  parsed.syntaxErrors.length = 0;

  for (const imp of parsed.imports) {
    if (!imp.optional && (filterDir === null || !filterDir.has(imp.path))) {
      imp.optional = true;
      fixes.push(`L${imp.line}: Marked missing Import "${imp.path}" Optional.`);
    }
  }

  const liveCi = new Map<string, string>();
  for (const bt of index.basetypeToClasses.keys()) if (!index.dormantOrRemovedBasetypes.has(bt)) liveCi.set(bt.toLowerCase(), bt);
  const dormantCi = new Set([...index.dormantOrRemovedBasetypes].map(b => b.toLowerCase()));
  const internalCi = new Map([...index.internalOnlyClassIds].map(([k, v]) => [k.toLowerCase(), v] as [string, string]));
  const validFcCi = new Map([...index.validFilterClasses].map(fc => [fc.toLowerCase(), fc] as [string, string]));

  const kept: ParsedFilterBlock[] = [];
  for (const blk of parsed.blocks) {
    let drop = false;
    let hadConditionsBefore = false;
    let removedPoe1 = false;
    let continueStmt: ParsedStatement | null = null;
    let continueCount = 0;
    let hadStmtAfterContinue = false;
    const nonContinue: ParsedStatement[] = [];
    for (const st of blk.statements) {
      if (st.keyword === 'Continue') {
        continueCount++;
        continueStmt ??= st;
      } else {
        if (continueStmt) hadStmtAfterContinue = true;
        nonContinue.push(st);
        if (POE2_VALID_CONDITIONS.has(st.keyword) || POE1_BLOCKED_CONDITIONS.has(st.keyword)) hadConditionsBefore = true;
      }
    }

    const newStmts: ParsedStatement[] = [];
    const numericBounds = new Map<string, Interval>();
    const boolStates = new Map<string, boolean>();

    for (const st of nonContinue) {
      let kw = st.keyword;
      if (kw === 'MapTier') {
        const oldRaw = st.values[0] ?? '1';
        st.keyword = 'WaystoneTier';
        kw = 'WaystoneTier';
        if (st.values.length && isSignedDigits(st.values[0]!)) st.values[0] = String(Math.max(1, Math.min(16, parseInt(st.values[0]!, 10))));
        fixes.push(`L${st.line}: Migrated PoE1 \`MapTier ${st.operator ?? ''}${oldRaw}\` -> \`WaystoneTier ${st.operator ?? ''}${st.values[0] ?? '1'}\`.`);
      }
      if (POE1_BLOCKED_CONDITIONS.has(kw)) {
        removedPoe1 = true;
        fixes.push(`L${st.line}: Removed unsupported PoE1 condition \`${kw}\`.`);
        continue;
      }

      if (kw === 'Class' || kw === 'BaseType') {
        if (!(st.operator === null || st.operator === '==' || st.operator === '=')) {
          st.operator = '==';
          fixes.push(`L${st.line}: Normalized invalid \`${kw}\` operator to \`==\`.`);
        }
        const isExact = st.operator === '==' || st.operator === '=';
        const vals: string[] = [];
        const qf: boolean[] = [];
        const n = Math.min(st.values.length, st.quotedFlags.length);
        for (let i = 0; i < n; i++) {
          const val = st.values[i]!;
          const [healed, msg] = kw === 'Class'
            ? healSingleClass(val, isExact, index, internalCi, validFcCi)
            : healSingleBasetype(val, isExact, index, liveCi, dormantCi);
          if (msg) {
            fixes.push(`L${st.line}: ${msg}.`);
            if (healed !== val && !healedItems.includes(val)) healedItems.push(val);
          }
          if (healed !== null && !vals.includes(healed)) {
            vals.push(healed);
            qf.push(healed.includes(' ') ? true : st.quotedFlags[i]!);
          }
        }
        if (!vals.length) {
          drop = true;
          fixes.push(kw === 'Class'
            ? `L${blk.line}: Pruned block #${blk.blockIndex} (no valid PoE2 Class left).`
            : `L${blk.line}: Pruned dead block #${blk.blockIndex} (all BaseTypes removed or obsolete in 0.5.5).`);
          break;
        }
        st.values = vals;
        st.quotedFlags = qf;
        newStmts.push(st);
        continue;
      }

      if (kw === 'HasExplicitMod') {
        if (!st.values.length) {
          fixes.push(`L${st.line}: Removed empty \`HasExplicitMod\` condition.`);
          continue;
        }
        if (st.operator && isDigits(st.values[0]!)) {
          if (st.operatorEndCol !== null && st.firstValueCol !== null && st.firstValueCol > st.operatorEndCol) {
            fixes.push(`L${st.line}: Glued \`HasExplicitMod ${st.operator}${st.values[0]}\` (removed illegal space after operator).`);
          }
          st.firstValueCol = st.operatorEndCol;
        }
        newStmts.push(st);
        continue;
      }

      const spec = POE2_VALID_CONDITIONS.get(kw);
      if (spec) {
        if (spec.kind === 'number') {
          if (st.operator !== null && !NUMERIC_OPERATORS.has(st.operator)) {
            st.operator = '>=';
            fixes.push(`L${st.line}: Normalized \`${kw}\` operator to \`>=\`.`);
          }
          if (!st.values.length || !isSignedDigits(st.values[0]!)) {
            fixes.push(`L${st.line}: Removed malformed numeric condition \`${kw}\`.`);
            continue;
          }
          const raw = parseInt(st.values[0]!, 10);
          let clamped = raw;
          if (spec.minVal !== null && clamped < spec.minVal) clamped = spec.minVal;
          if (spec.maxVal !== null && clamped > spec.maxVal) clamped = spec.maxVal;
          if (clamped !== raw) {
            st.values[0] = String(clamped);
            fixes.push(`L${st.line}: Clamped \`${kw} ${raw}\` -> \`${clamped}\`.`);
          }
          const iv = numericInterval(st.operator, clamped);
          const prev = numericBounds.get(kw);
          if (prev && intervalsDisjoint(prev, iv)) {
            drop = true;
            fixes.push(`L${blk.line}: Pruned contradictory \`${kw}\` range in block #${blk.blockIndex}.`);
            break;
          }
          numericBounds.set(kw, iv);
        } else if (spec.kind === 'boolean') {
          if (!(st.operator === null || st.operator === '=' || st.operator === '==')) st.operator = null;
          let tok = capitalize(st.values[0] ?? 'True');
          if (tok !== 'True' && tok !== 'False') tok = 'True';
          st.values = [tok];
          st.quotedFlags = [false];
          const bval = tok === 'True';
          if (boolStates.has(kw) && boolStates.get(kw) !== bval) {
            drop = true;
            fixes.push(`L${blk.line}: Pruned contradictory \`${kw}\` boolean in block #${blk.blockIndex}.`);
            break;
          }
          boolStates.set(kw, bval);
        } else if (spec.kind === 'rarity') {
          const valid = st.values.map(capitalize).filter(r => r in RARITY_ORDINAL);
          if (!valid.length) {
            fixes.push(`L${st.line}: Removed invalid \`Rarity\` condition.`);
            continue;
          }
          st.values = valid;
          st.quotedFlags = valid.map(() => false);
        }
        newStmts.push(st);
        continue;
      }

      if (POE2_VALID_ACTIONS.has(kw)) {
        if (!healAction(st, kw, fixes, filterDir)) continue;
        newStmts.push(st);
        continue;
      }
      fixes.push(`L${st.line}: Removed unknown filter keyword \`${kw}\`.`);
    }

    if (drop) {
      pruned++;
      continue;
    }

    const remaining = new Set(newStmts.filter(s => POE2_VALID_CONDITIONS.has(s.keyword)).map(s => s.keyword));
    if (hadConditionsBefore && !remaining.size) {
      pruned++;
      fixes.push(`L${blk.line}: Pruned block #${blk.blockIndex} (only unsupported PoE1 conditions were present).`);
      continue;
    }
    if (removedPoe1 && remaining.size && [...remaining].every(k => ['Class', 'Rarity', 'Width', 'Height'].includes(k))) {
      pruned++;
      fixes.push(`L${blk.line}: Pruned pure PoE1 link/socket-group block #${blk.blockIndex} to prevent broad catch-all shadowing.`);
      continue;
    }

    // Reconcile Class + BaseType mismatch inside the healed block
    const cs = newStmts.find(s => s.keyword === 'Class');
    const bs = newStmts.find(s => s.keyword === 'BaseType');
    if (cs && bs) {
      const cExact = cs.operator === '==' || cs.operator === '=';
      const bExact = bs.operator === '==' || bs.operator === '=';
      const allowed = new Set<string>();
      for (const cv of cs.values) for (const fc of index.validFilterClasses) if (cExact ? fc === cv : fc.includes(cv)) allowed.add(fc);
      const needed: string[] = [];
      for (const bv of bs.values) {
        const cand = new Set<string>();
        if (bExact) for (const fc of index.basetypeToClasses.get(bv) ?? []) cand.add(fc);
        else for (const [bt, fcs] of index.basetypeToClasses) if (bt.includes(bv)) for (const fc of fcs) cand.add(fc);
        if (cand.size && ![...cand].some(fc => allowed.has(fc))) {
          for (const extra of pySorted(cand)) if (!cs.values.includes(extra) && !needed.includes(extra)) needed.push(extra);
        }
      }
      if (needed.length) {
        if (!cExact) {
          cs.operator = '==';
          cs.quotedFlags = cs.values.map(() => true);
        }
        for (const extra of needed) {
          cs.values.push(extra);
          cs.quotedFlags.push(true);
        }
        fixes.push(`L${cs.line}: Aligned \`Class\` with healed \`BaseType\` classes ${pyListRepr(needed)}.`);
      }
    }

    if (continueStmt) {
      if (hadStmtAfterContinue || continueCount > 1) fixes.push(`L${continueStmt.line}: Hoisted \`Continue\` to the end of block #${blk.blockIndex}.`);
      newStmts.push(continueStmt);
    }
    blk.statements = newStmts;
    blk.blockIndex = kept.length;
    kept.push(blk);
  }
  parsed.blocks = kept;
  return [fixes, healedItems, pruned];
}

/** Returns false when the action must be dropped. */
function healAction(st: ParsedStatement, kw: string, fixes: string[], filterDir: FilterDirView | null): boolean {
  if (kw === 'SetFontSize') {
    if (st.values.length && isSignedDigits(st.values[0]!)) {
      const raw = parseInt(st.values[0]!, 10);
      const c = Math.max(18, Math.min(45, raw));
      if (c !== raw) {
        st.values = [String(c)];
        fixes.push(`L${st.line}: Clamped \`SetFontSize ${raw}\` -> \`SetFontSize ${c}\`.`);
      }
    } else {
      st.values = ['32'];
      fixes.push(`L${st.line}: Reset invalid \`SetFontSize\` to \`32\`.`);
    }
    return true;
  }
  if (kw === 'SetTextColor' || kw === 'SetBorderColor' || kw === 'SetBackgroundColor') {
    if ((st.values.length === 3 || st.values.length === 4) && st.values.every(isSignedDigits)) {
      const clamped = st.values.map(v => String(Math.max(0, Math.min(255, parseInt(v, 10)))));
      if (clamped.some((v, i) => v !== st.values[i])) {
        fixes.push(`L${st.line}: Clamped \`${kw}\` RGBA channels to \`0..255\`.`);
        st.values = clamped;
      }
      return true;
    }
    fixes.push(`L${st.line}: Removed malformed \`${kw}\` action.`);
    return false;
  }
  if (kw === 'PlayAlertSound' || kw === 'PlayAlertSoundPositional') {
    if (!st.values.length) {
      fixes.push(`L${st.line}: Removed empty \`${kw}\` action.`);
      return false;
    }
    const sid = st.values[0]!;
    if (sid !== 'None') {
      if (isSignedDigits(sid)) {
        const c = Math.max(1, Math.min(16, parseInt(sid, 10)));
        if (String(c) !== sid) {
          st.values[0] = String(c);
          fixes.push(`L${st.line}: Clamped \`${kw}\` ID \`${sid}\` -> \`${c}\`.`);
        }
      } else if (!VALID_NAMED_SOUND_SET.has(sid)) {
        st.values[0] = '1';
        fixes.push(`L${st.line}: Replaced unknown sound \`${sid}\` with \`1\`.`);
      }
      if (st.values.length >= 2 && isSignedDigits(st.values[1]!)) {
        const vol = Math.max(0, Math.min(300, parseInt(st.values[1]!, 10)));
        if (String(vol) !== st.values[1]) {
          st.values[1] = String(vol);
          fixes.push(`L${st.line}: Clamped \`${kw}\` volume to \`${vol}\`.`);
        }
      }
    }
    return true;
  }
  if (kw === 'CustomAlertSound' || kw === 'CustomAlertSoundOptional') {
    if (!st.values.length) {
      fixes.push(`L${st.line}: Removed empty \`${kw}\` action.`);
      return false;
    }
    if (st.values[0] !== 'None') {
      const parts = st.values[0]!.split(';').map(p => p.trim()).filter(Boolean);
      let rewrote = false;
      const rel = parts.map(sp => {
        if (!isAbsSoundPath(sp)) return sp;
        rewrote = true;
        const segs = sp.replace(/\\/g, '/').split('/').filter(Boolean);
        return segs[segs.length - 1] ?? '';
      });
      const joined = rel.join(';');
      if (rewrote) {
        st.values[0] = joined;
        st.quotedFlags[0] = true;
        fixes.push(`L${st.line}: Converted absolute \`${kw}\` path to relative "${joined}".`);
      }
      if (kw === 'CustomAlertSound' && (rewrote || (filterDir !== null && rel.some(rp => !filterDir.has(rp))))) {
        st.keyword = 'CustomAlertSoundOptional';
        fixes.push(`L${st.line}: Upgraded \`CustomAlertSound\` -> \`CustomAlertSoundOptional\` for missing-audio safety.`);
      }
      if (st.values.length >= 2 && isSignedDigits(st.values[1]!)) st.values[1] = String(Math.max(0, Math.min(300, parseInt(st.values[1]!, 10))));
    }
    return true;
  }
  if (kw === 'PlayEffect') {
    if (st.values.length && (st.values[0] === 'None' || VALID_COLOR_SET.has(st.values[0]!))) {
      if (st.values.length >= 2 && st.values[1] !== 'Temp') st.values = [st.values[0]!];
      return true;
    }
    fixes.push(`L${st.line}: Removed invalid \`PlayEffect\` action.`);
    return false;
  }
  if (kw === 'MinimapIcon') {
    if (st.values.length && isSignedDigits(st.values[0]!)) {
      const sz = parseInt(st.values[0]!, 10);
      if (sz === -1) {
        st.values = ['-1'];
        return true;
      }
      if ([0, 1, 2].includes(sz) && st.values.length >= 3 && VALID_COLOR_SET.has(st.values[1]!) && VALID_SHAPE_SET.has(st.values[2]!)) return true;
    }
    fixes.push(`L${st.line}: Removed invalid \`MinimapIcon\` action.`);
    return false;
  }
  return true;
}

/** Doctor and auto-heal broken PoE1 / PoE2 0.1 `.filter` text into valid Patch 0.5.5 syntax. */
export function healFilterText(rawText: string, opts: { filterDir?: FilterDirView | null; index?: FilterGamedataIndex } = {}): FilterHealReport {
  const idx = opts.index ?? getFilterGamedataIndex();
  const filterDir = opts.filterDir ?? null;
  const validator = new FilterValidator(idx);
  const pre = validator.validateText(rawText, { filterDir });
  const initial: string[] = [];
  const repaired = repairRawSyntaxLines(rawText, initial);
  const parsed = parseFilterText(repaired);
  const [fixes, healed, pruned] = healParsedFilter(parsed, idx, { filterDir, initialFixes: initial });
  const healedText = renderFilter(parsed);
  const post = validator.validateText(healedText, { filterDir });
  return {
    valid: post.valid,
    patch: POE2_PATCH,
    healedText,
    fixesApplied: fixes,
    healedBasetypes: healed,
    prunedBlocks: pruned,
    originalErrorCount: pre.errorCount,
    validation: post,
  };
}
