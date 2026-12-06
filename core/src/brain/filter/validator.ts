// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
// Strict PoE2 Patch 0.5.5 .filter syntax + gamedata validator (poe2brain filters/validator.py).

import {
  NUMERIC_OPERATORS, POE1_BLOCKED_CONDITIONS, POE2_VALID_ACTIONS, POE2_VALID_CONDITIONS, RARITY_ORDINAL,
  VALID_COLOR_SET, VALID_COLORS, VALID_NAMED_SOUND_SET, VALID_NAMED_SOUNDS, VALID_SHAPE_SET, VALID_SHAPES,
  getFilterGamedataIndex, parseFilterText,
} from './grammar.ts';
import type { FilterGamedataIndex, ParsedFilter, ParsedFilterBlock, ParsedStatement } from './grammar.ts';
import { L, POE2_PATCH, closeMatches, isDigits, isSignedDigits, pyInt, pyListRepr, pySorted } from './types.ts';
import type { DiagnosticGroup, FilterDiagnostic, FilterDirView, FilterValidationReport, Localized } from './types.ts';

/** Every diagnostic code the validator emits, grouped into seven families for the UI. */
export const DIAGNOSTIC_CODE_GROUPS: Readonly<Record<string, DiagnosticGroup>> = {
  syntax_error: 'syntax',
  unknown_keyword: 'syntax',
  missing_import_file: 'syntax',
  poe1_legacy_condition: 'legacy',
  internal_item_class_id: 'gamedata',
  unknown_class: 'gamedata',
  unknown_basetype: 'gamedata',
  dormant_or_removed_item: 'gamedata',
  class_basetype_mismatch: 'gamedata',
  empty_class_or_basetype: 'condition',
  missing_condition_value: 'condition',
  invalid_boolean_operator: 'condition',
  invalid_boolean_value: 'condition',
  invalid_operator: 'condition',
  invalid_rarity: 'condition',
  invalid_number: 'condition',
  value_out_of_range: 'condition',
  contradictory_condition: 'condition',
  has_explicit_mod_space: 'condition',
  invalid_font_size: 'style',
  font_size_out_of_range: 'style',
  invalid_rgba: 'style',
  rgba_out_of_range: 'style',
  invalid_play_effect: 'style',
  invalid_beam_color: 'style',
  invalid_beam_modifier: 'style',
  invalid_minimap_icon: 'style',
  invalid_icon_color: 'style',
  invalid_icon_shape: 'style',
  invalid_alert_sound: 'sound',
  sound_id_out_of_range: 'sound',
  invalid_sound_name: 'sound',
  volume_out_of_range: 'sound',
  invalid_custom_sound: 'sound',
  absolute_sound_path: 'sound',
  missing_custom_sound_file: 'sound',
  optional_sound_without_fallback: 'sound',
  statement_after_continue: 'structure',
  shadowed_rule: 'structure',
};

export const DIAGNOSTIC_GROUPS: ReadonlyArray<{ id: DiagnosticGroup; label: Localized }> = [
  { id: 'syntax', label: L('Syntax & keywords', '語法與關鍵字') },
  { id: 'legacy', label: L('PoE1 leftovers', 'PoE1 殘留條件') },
  { id: 'gamedata', label: L('Classes & base types', '類別與基底') },
  { id: 'condition', label: L('Condition values', '條件數值') },
  { id: 'style', label: L('Visual style', '外觀樣式') },
  { id: 'sound', label: L('Sounds', '音效') },
  { id: 'structure', label: L('Block order & Continue', '區塊順序與 Continue') },
];

function closest(word: string, candidates: Iterable<string>): string | null {
  const hits = closeMatches(word, candidates, 2, 0.65);
  return hits.length ? hits.join(', ') : null;
}

export function isAbsSoundPath(p: string): boolean {
  if (p.startsWith('/') || p.startsWith('\\') || p.startsWith('~')) return true;
  return p.length >= 3 && /^\p{L}$/u.test(p[0]!) && p[1] === ':' && (p[2] === '/' || p[2] === '\\');
}

export type Interval = [number, boolean, number, boolean];

export function numericInterval(op: string | null, val: number): Interval {
  const norm = op || '==';
  if (norm === '=' || norm === '==') return [val, false, val, false];
  if (norm === '>=') return [val, false, Infinity, false];
  if (norm === '>') return [val, true, Infinity, false];
  if (norm === '<=') return [-Infinity, false, val, false];
  if (norm === '<') return [-Infinity, false, val, true];
  return [-Infinity, false, Infinity, false];
}

export function intervalsDisjoint(a: Interval, b: Interval): boolean {
  const lo = Math.max(a[0], b[0]);
  const loEx = a[0] > b[0] ? a[1] : b[0] > a[0] ? b[1] : a[1] || b[1];
  const hi = Math.min(a[2], b[2]);
  const hiEx = a[2] < b[2] ? a[3] : b[2] < a[2] ? b[3] : a[3] || b[3];
  if (lo > hi) return true;
  return lo === hi && (loEx || hiEx);
}

type Sig = [number, number, Set<string> | null, Set<string> | null, Set<string> | null];

function subset(a: Set<string>, b: Set<string>): boolean {
  for (const x of a) if (!b.has(x)) return false;
  return true;
}

function intersect(a: Set<string> | null, vals: readonly string[]): Set<string> {
  const s = new Set(vals);
  if (a === null) return s;
  return new Set([...a].filter(x => s.has(x)));
}

export type ValidateOptions = {
  /** The filter folder (for Import / CustomAlertSound file checks). Omit when unknown. */
  filterDir?: FilterDirView | null;
};

export class FilterValidator {
  readonly index: FilterGamedataIndex;
  private readonly allKeywords: string[];

  constructor(index?: FilterGamedataIndex) {
    this.index = index ?? getFilterGamedataIndex();
    this.allKeywords = [...new Set([...POE2_VALID_CONDITIONS.keys(), ...POE2_VALID_ACTIONS, ...POE1_BLOCKED_CONDITIONS.keys()])];
  }

  validateText(text: string, opts: ValidateOptions = {}): FilterValidationReport {
    return this.validateParsed(parseFilterText(text), opts);
  }

  validateParsed(parsed: ParsedFilter, opts: ValidateOptions = {}): FilterValidationReport {
    const filterDir = opts.filterDir ?? null;
    const diags: FilterDiagnostic[] = [];
    for (const [line, msg] of parsed.syntaxErrors) {
      diags.push(diag('error', 'syntax_error', L(msg, syntaxZh(msg)), line));
    }
    for (const imp of parsed.imports) {
      if (!imp.optional && filterDir !== null && !filterDir.has(imp.path)) {
        const where = filterDir.label ?? 'filter folder';
        diags.push(diag('error', 'missing_import_file',
          L(`Imported filter "${imp.path}" missing in ${where}.`, `匯入的過濾器「${imp.path}」不存在於${where}。`), imp.line, null,
          L(`Use \`Import "${imp.path}" Optional\` or write the imported file.`, `改用 \`Import "${imp.path}" Optional\`，或補上被匯入的檔案。`)));
      }
    }
    const sigs: Sig[] = [];
    for (const blk of parsed.blocks) this.validateBlock(blk, diags, filterDir, sigs);

    const errors = diags.filter(d => d.severity === 'error').length;
    const warnings = diags.filter(d => d.severity === 'warning').length;
    return {
      valid: errors === 0,
      patch: POE2_PATCH,
      totalBlocks: parsed.blocks.length,
      showBlocks: parsed.blocks.filter(b => b.visibility === 'Show').length,
      hideBlocks: parsed.blocks.filter(b => b.visibility === 'Hide').length,
      errorCount: errors,
      warningCount: warnings,
      diagnostics: diags,
    };
  }

  private validateBlock(blk: ParsedFilterBlock, diags: FilterDiagnostic[], filterDir: FilterDirView | null, sigs: Sig[]): void {
    let seenContinue = false;
    let hasContinue = false;
    const numericBounds = new Map<string, [Interval, number]>();
    const boolStates = new Map<string, [boolean, number]>();
    let exactClasses: Set<string> | null = null;
    let exactBases: Set<string> | null = null;
    let exactRarities: Set<string> | null = null;
    let hasOtherNarrowing = false;
    let classStmt: ParsedStatement | null = null;
    let baseStmt: ParsedStatement | null = null;
    let hasBuiltinAlert = false;
    let customOptStmt: ParsedStatement | null = null;
    const bi = blk.blockIndex;

    for (const st of blk.statements) {
      if (seenContinue) {
        diags.push(diag('error', 'statement_after_continue',
          L(`'${st.keyword}' appears after \`Continue\`; \`Continue\` must be the last statement in a block.`,
            `「${st.keyword}」出現在 \`Continue\` 之後；\`Continue\` 必須是區塊的最後一行。`),
          st.line, bi,
          L('Move `Continue` to the very end of this Show/Hide block.', '請把 `Continue` 移到這個 Show/Hide 區塊的最後。')));
        continue;
      }
      const kw = st.keyword;
      const poe1 = POE1_BLOCKED_CONDITIONS.get(kw);
      if (poe1) {
        diags.push(diag('error', 'poe1_legacy_condition',
          L(`PoE1-only condition '${kw}' is invalid in PoE2 ${POE2_PATCH}.`, `「${kw}」是 PoE1 專用條件，在 PoE2 ${POE2_PATCH} 無效。`),
          st.line, bi, L(poe1.en, poe1.zh)));
        continue;
      }
      if (POE2_VALID_CONDITIONS.has(kw)) {
        this.validateCondition(st, bi, diags, numericBounds, boolStates);
        if (kw === 'Class') {
          classStmt ??= st;
          if (st.operator === '==' || st.operator === '=') exactClasses = intersect(exactClasses, st.values);
          else hasOtherNarrowing = true;
        } else if (kw === 'BaseType') {
          baseStmt ??= st;
          if (st.operator === '==' || st.operator === '=') exactBases = intersect(exactBases, st.values);
          else hasOtherNarrowing = true;
        } else if (kw === 'Rarity' && (st.operator === null || st.operator === '==' || st.operator === '=')) {
          exactRarities = intersect(exactRarities, st.values);
        } else {
          hasOtherNarrowing = true;
        }
        continue;
      }
      if (POE2_VALID_ACTIONS.has(kw)) {
        if (kw === 'Continue') {
          seenContinue = true;
          hasContinue = true;
        } else {
          if ((kw === 'PlayAlertSound' || kw === 'PlayAlertSoundPositional') && st.values[0] !== 'None') hasBuiltinAlert = true;
          if (kw === 'CustomAlertSoundOptional' && st.values[0] !== 'None') customOptStmt = st;
          this.validateAction(st, bi, diags, filterDir);
        }
        continue;
      }
      const hint = closest(kw, this.allKeywords);
      diags.push(diag('error', 'unknown_keyword',
        L(`Unknown PoE2 filter keyword '${kw}'.`, `未知的 PoE2 過濾器關鍵字「${kw}」。`), st.line, bi,
        hint ? L(`Did you mean: ${hint}?`, `你是不是要用：${hint}？`) : null));
    }

    if (classStmt && baseStmt) this.validateClassBasetypeCombo(classStmt, baseStmt, bi, diags);

    if (customOptStmt && !hasBuiltinAlert && filterDir === null) {
      diags.push(diag('warning', 'optional_sound_without_fallback',
        L('`CustomAlertSoundOptional` has no `PlayAlertSound` fallback if the custom audio folder is absent.',
          '`CustomAlertSoundOptional` 沒有 `PlayAlertSound` 備援；自訂音效資料夾不存在時將無聲。'),
        customOptStmt.line, bi,
        L('Include `PlayAlertSound <1..16> <vol>` above `CustomAlertSoundOptional`.', '在 `CustomAlertSoundOptional` 上方加入 `PlayAlertSound <1..16> <音量>`。')));
    }

    for (const [prevIdx, prevLine, pc, pb, pr] of sigs) {
      const cCov = pc === null || (exactClasses !== null && subset(exactClasses, pc));
      const bCov = pb === null || (exactBases !== null && subset(exactBases, pb));
      const rCov = pr === null || (exactRarities !== null && subset(exactRarities, pr));
      if (cCov && bCov && rCov && (exactClasses !== null || exactBases !== null || exactRarities !== null)) {
        diags.push(diag('warning', 'shadowed_rule',
          L(`Block #${bi} is unconditionally shadowed by earlier terminal block #${prevIdx} (line ${prevLine}).`,
            `區塊 #${bi} 被前面的終止區塊 #${prevIdx}（第 ${prevLine} 行）完全遮蔽，永遠不會生效。`),
          blk.line, bi,
          L('Place narrower rules above broader catch-all rules, or add `Continue` to the earlier decorator.',
            '把較窄的規則放在廣泛規則之前，或在前面的區塊加上 `Continue`。')));
        break;
      }
    }
    if (!hasContinue && !hasOtherNarrowing) sigs.push([bi, blk.line, exactClasses, exactBases, exactRarities]);
  }

  private validateCondition(
    st: ParsedStatement, bi: number, diags: FilterDiagnostic[],
    numericBounds: Map<string, [Interval, number]>, boolStates: Map<string, [boolean, number]>,
  ): void {
    const spec = POE2_VALID_CONDITIONS.get(st.keyword)!;
    const kw = st.keyword;

    if (spec.kind === 'explicit_mod') {
      if (st.operator !== null && st.values.length && isDigits(st.values[0]!) && st.operatorEndCol !== null
        && st.firstValueCol !== null && st.firstValueCol > st.operatorEndCol) {
        diags.push(diag('error', 'has_explicit_mod_space',
          L(`\`HasExplicitMod\` rejects whitespace between operator and count (\`${st.operator} ${st.values[0]}\`).`,
            `\`HasExplicitMod\` 的運算子與數量之間不能有空白（\`${st.operator} ${st.values[0]}\`）。`),
          st.line, bi,
          L(`Write \`HasExplicitMod ${st.operator}${st.values[0]} ...\` with no space.`, `請寫成 \`HasExplicitMod ${st.operator}${st.values[0]} ...\`，中間不要空白。`)));
      }
      if (!st.values.length) {
        diags.push(diag('error', 'missing_condition_value',
          L('`HasExplicitMod` requires at least one mod name.', '`HasExplicitMod` 至少需要一個詞綴名稱。'), st.line, bi));
      }
      return;
    }

    if (!st.values.length && spec.kind !== 'boolean') {
      diags.push(diag('error', 'missing_condition_value',
        L(`Condition '${kw}' requires at least one argument.`, `條件「${kw}」至少需要一個參數。`), st.line, bi));
      return;
    }

    if (spec.kind === 'boolean') {
      if (!(st.operator === null || st.operator === '=' || st.operator === '==')) {
        diags.push(diag('error', 'invalid_boolean_operator',
          L(`Boolean condition '${kw}' does not accept operator '${st.operator}'.`, `布林條件「${kw}」不接受運算子「${st.operator}」。`),
          st.line, bi, L(`Use \`${kw} True\` or \`${kw} False\`.`, `請用 \`${kw} True\` 或 \`${kw} False\`。`)));
        return;
      }
      const rawB = st.values[0] ?? 'True';
      if (rawB !== 'True' && rawB !== 'False') {
        diags.push(diag('error', 'invalid_boolean_value',
          L(`Condition '${kw}' expects \`True\` or \`False\`, got '${rawB}'.`, `條件「${kw}」只能是 \`True\` 或 \`False\`，收到「${rawB}」。`), st.line, bi));
        return;
      }
      const bval = rawB === 'True';
      const prev = boolStates.get(kw);
      if (prev && prev[0] !== bval) {
        diags.push(diag('error', 'contradictory_condition',
          L(`Contradictory \`${kw}\` condition (conflicts with line ${prev[1]}).`, `\`${kw}\` 條件互相矛盾（與第 ${prev[1]} 行衝突）。`), st.line, bi));
      }
      boolStates.set(kw, [bval, st.line]);
      return;
    }

    if (spec.kind === 'rarity') {
      if (st.operator !== null && !NUMERIC_OPERATORS.has(st.operator)) {
        diags.push(diag('error', 'invalid_operator', L(`Invalid operator '${st.operator}' for \`Rarity\`.`, `\`Rarity\` 不接受運算子「${st.operator}」。`), st.line, bi));
      }
      for (const rv of st.values) {
        if (!(rv in RARITY_ORDINAL)) {
          diags.push(diag('error', 'invalid_rarity',
            L(`Invalid Rarity '${rv}'. Expected Normal, Magic, Rare, or Unique.`, `無效的稀有度「${rv}」，應為 Normal、Magic、Rare 或 Unique。`), st.line, bi));
        }
      }
      return;
    }

    if (spec.kind === 'number') {
      if (st.operator !== null && !NUMERIC_OPERATORS.has(st.operator)) {
        diags.push(diag('error', 'invalid_operator',
          L(`Invalid numeric operator '${st.operator}' for \`${kw}\`.`, `\`${kw}\` 不接受數值運算子「${st.operator}」。`), st.line, bi));
        return;
      }
      const num = pyInt(st.values[0]!);
      if (num === null) {
        diags.push(diag('error', 'invalid_number',
          L(`Condition \`${kw}\` expects an integer, got '${st.values[0]}'.`, `條件 \`${kw}\` 需要整數，收到「${st.values[0]}」。`), st.line, bi));
        return;
      }
      if (spec.minVal !== null && num < spec.minVal) {
        diags.push(diag('error', 'value_out_of_range',
          L(`\`${kw} ${num}\` is below minimum \`${spec.minVal}\`.`, `\`${kw} ${num}\` 低於最小值 \`${spec.minVal}\`。`), st.line, bi));
      }
      if (spec.maxVal !== null && num > spec.maxVal) {
        diags.push(diag('error', 'value_out_of_range',
          L(`\`${kw} ${num}\` exceeds maximum \`${spec.maxVal}\`.`, `\`${kw} ${num}\` 超過最大值 \`${spec.maxVal}\`。`), st.line, bi));
      }
      const iv = numericInterval(st.operator, num);
      const prev = numericBounds.get(kw);
      if (prev) {
        if (intervalsDisjoint(prev[0], iv)) {
          diags.push(diag('error', 'contradictory_condition',
            L(`Contradictory \`${kw}\` range (conflicts with line ${prev[1]}); block can never match.`,
              `\`${kw}\` 範圍互相矛盾（與第 ${prev[1]} 行衝突），這個區塊永遠不會符合。`), st.line, bi));
        }
      } else {
        numericBounds.set(kw, [iv, st.line]);
      }
      return;
    }

    // string_list
    const isExact = st.operator === '==' || st.operator === '=';
    if (!(st.operator === null || isExact)) {
      diags.push(diag('error', 'invalid_operator',
        L(`\`${kw}\` only allows \`==\` (exact) or no operator (substring), got '${st.operator}'.`,
          `\`${kw}\` 只能用 \`==\`（完全符合）或不加運算子（部分符合），收到「${st.operator}」。`), st.line, bi));
      return;
    }
    const idx = this.index;
    for (const val of st.values) {
      if (!val.trim()) {
        diags.push(diag('error', 'empty_class_or_basetype',
          L(`\`${kw}\` contains an empty string literal.`, `\`${kw}\` 含有空字串。`), st.line, bi));
        continue;
      }
      if (kw === 'Class') {
        const correct = idx.internalOnlyClassIds.get(val);
        if (correct !== undefined) {
          diags.push(diag('error', 'internal_item_class_id',
            L(`\`Class "${val}"\` uses internal \`.datc64\`/SQLite ID instead of PoE2 filter Class name.`,
              `\`Class "${val}"\` 用的是內部 \`.datc64\`／SQLite 代號，不是 PoE2 過濾器的類別名稱。`),
            st.line, bi, L(`Use \`Class == "${correct}"\`.`, `請改用 \`Class == "${correct}"\`。`)));
          continue;
        }
        const matched = isExact ? idx.validFilterClasses.has(val) : [...idx.validFilterClasses].some(fc => fc.includes(val));
        if (!matched) {
          const hint = closest(val, idx.validFilterClasses);
          diags.push(diag('error', 'unknown_class',
            L(`Class "${val}" does not exist in PoE2 ${POE2_PATCH}; PoE2 client will fail to load this filter.`,
              `類別「${val}」在 PoE2 ${POE2_PATCH} 不存在；遊戲將無法載入這個過濾器。`),
            st.line, bi, hint ? L(`Did you mean: ${hint}?`, `你是不是要用：${hint}？`) : null));
        }
      } else if (kw === 'BaseType') {
        if (idx.dormantOrRemovedBasetypes.has(val)) {
          diags.push(diag('error', 'dormant_or_removed_item',
            L(`BaseType "${val}" is a dormant PoE1 or removed PoE2 item and must not be emitted in Patch ${POE2_PATCH}.`,
              `基底「${val}」是未啟用的 PoE1 物品或已從 PoE2 移除，不能出現在 ${POE2_PATCH} 版本的過濾器中。`), st.line, bi));
          continue;
        }
        const matched = isExact ? idx.basetypeToClasses.has(val) : [...idx.basetypeToClasses.keys()].some(bt => bt.includes(val));
        if (!matched) {
          const hint = closest(val, idx.basetypeToClasses.keys());
          diags.push(diag('error', 'unknown_basetype',
            L(`BaseType "${val}" does not match any item in PoE2 ${POE2_PATCH}; PoE2 client will fail to load this filter.`,
              `基底「${val}」在 PoE2 ${POE2_PATCH} 找不到任何物品；遊戲將無法載入這個過濾器。`),
            st.line, bi,
            hint ? L(`Did you mean: ${hint}?`, `你是不是要用：${hint}？`) : L('Remove stale BaseType.', '請移除過時的基底。')));
        }
      }
    }
  }

  private validateClassBasetypeCombo(cs: ParsedStatement, bs: ParsedStatement, bi: number, diags: FilterDiagnostic[]): void {
    const cExact = cs.operator === '==' || cs.operator === '=';
    const bExact = bs.operator === '==' || bs.operator === '=';
    const allowed = new Set<string>();
    for (const cv of cs.values) for (const fc of this.index.validFilterClasses) if (cExact ? fc === cv : fc.includes(cv)) allowed.add(fc);
    if (!allowed.size) return;
    for (const bv of bs.values) {
      const cand = new Set<string>();
      if (bExact) for (const fc of this.index.basetypeToClasses.get(bv) ?? []) cand.add(fc);
      else for (const [bt, fcs] of this.index.basetypeToClasses) if (bt.includes(bv)) for (const fc of fcs) cand.add(fc);
      if (cand.size && ![...cand].some(fc => allowed.has(fc))) {
        const sorted = pyListRepr(pySorted(cand));
        diags.push(diag('warning', 'class_basetype_mismatch',
          L(`BaseType "${bv}" belongs to ${sorted}, which never matches Class ${pyListRepr(cs.values)}.`,
            `基底「${bv}」屬於 ${sorted}，永遠不會符合類別 ${pyListRepr(cs.values)}。`), bs.line, bi));
      }
    }
  }

  private validateAction(st: ParsedStatement, bi: number, diags: FilterDiagnostic[], filterDir: FilterDirView | null): void {
    const kw = st.keyword;
    const vals = st.values;
    const push = (code: string, en: string, zh: string, sug?: Localized, sev: 'error' | 'warning' = 'error') =>
      diags.push(diag(sev, code, L(en, zh), st.line, bi, sug ?? null));

    if (kw === 'SetFontSize') {
      if (vals.length !== 1 || !isSignedDigits(vals[0]!)) {
        push('invalid_font_size', '`SetFontSize` requires a single integer in [18, 45].', '`SetFontSize` 需要一個 18 到 45 之間的整數。');
        return;
      }
      const sz = parseInt(vals[0]!, 10);
      if (!(sz >= 18 && sz <= 45)) {
        push('font_size_out_of_range', `\`SetFontSize ${sz}\` is outside PoE2's effective [18, 45] range.`,
          `\`SetFontSize ${sz}\` 超出 PoE2 有效範圍 [18, 45]。`,
          L('Clamp `SetFontSize` to `18..45` (`32` default, `45` S+ drop).', '請把 `SetFontSize` 限制在 `18..45`（預設 `32`，頂級掉落用 `45`）。'));
      }
      return;
    }

    if (kw === 'SetTextColor' || kw === 'SetBorderColor' || kw === 'SetBackgroundColor') {
      if (!(vals.length === 3 || vals.length === 4) || !vals.every(isSignedDigits)) {
        push('invalid_rgba', `\`${kw}\` expects 3 or 4 integers \`R G B [A]\` in 0..255.`, `\`${kw}\` 需要 3 或 4 個 0..255 的整數 \`R G B [A]\`。`);
        return;
      }
      for (const ch of vals) {
        const c = parseInt(ch, 10);
        if (!(c >= 0 && c <= 255)) push('rgba_out_of_range', `\`${kw}\` channel \`${c}\` is outside 0..255.`, `\`${kw}\` 的色彩值 \`${c}\` 超出 0..255。`);
      }
      return;
    }

    if (kw === 'PlayAlertSound' || kw === 'PlayAlertSoundPositional') {
      if (!vals.length) {
        push('invalid_alert_sound', `\`${kw}\` requires a sound ID (\`1..16\`, named sound, or \`None\`).`, `\`${kw}\` 需要音效編號（\`1..16\`、內建音效名稱或 \`None\`）。`);
        return;
      }
      if (vals[0] === 'None') return;
      const sid = vals[0]!;
      if (isSignedDigits(sid)) {
        const n = parseInt(sid, 10);
        if (!(n >= 1 && n <= 16)) push('sound_id_out_of_range', `\`${kw} ${n}\` is outside valid built-in sound IDs \`1..16\`.`, `\`${kw} ${n}\` 超出內建音效編號範圍 \`1..16\`。`);
      } else if (!VALID_NAMED_SOUND_SET.has(sid)) {
        push('invalid_sound_name', `Invalid built-in sound '${sid}'. Valid named sounds: ${VALID_NAMED_SOUNDS.join(', ')}.`,
          `無效的內建音效「${sid}」。可用的音效名稱：${VALID_NAMED_SOUNDS.join(', ')}。`);
      }
      if (vals.length >= 2 && (!isSignedDigits(vals[1]!) || !(parseInt(vals[1]!, 10) >= 0 && parseInt(vals[1]!, 10) <= 300))) {
        push('volume_out_of_range', `\`${kw}\` volume '${vals[1]}' must be an integer in \`0..300\`.`, `\`${kw}\` 的音量「${vals[1]}」必須是 \`0..300\` 的整數。`);
      }
      return;
    }

    if (kw === 'CustomAlertSound' || kw === 'CustomAlertSoundOptional') {
      if (!vals.length) {
        push('invalid_custom_sound', `\`${kw}\` requires a relative audio file path or \`"None"\`.`, `\`${kw}\` 需要相對路徑的音效檔或 \`"None"\`。`);
        return;
      }
      if (vals[0] === 'None') return;
      for (const part of vals[0]!.split(';').map(p => p.trim()).filter(Boolean)) {
        if (isAbsSoundPath(part)) {
          push('absolute_sound_path', `\`${kw}\` path "${part}" must be relative to the PoE2 filter folder, not an absolute path.`,
            `\`${kw}\` 的路徑「${part}」必須是相對於 PoE2 過濾器資料夾的路徑，不能是絕對路徑。`);
        } else if (filterDir !== null && !filterDir.has(part)) {
          const isOpt = kw === 'CustomAlertSoundOptional';
          const where = filterDir.label ?? 'filter folder';
          push('missing_custom_sound_file', `Custom sound file "${part}" not found in ${where}.`, `在${where}找不到自訂音效檔「${part}」。`,
            L('Use `CustomAlertSoundOptional` + `PlayAlertSound` fallback or install the sound pack.', '改用 `CustomAlertSoundOptional` 搭配 `PlayAlertSound` 備援，或安裝音效包。'),
            isOpt ? 'warning' : 'error');
        }
      }
      if (vals.length >= 2 && (!isSignedDigits(vals[1]!) || !(parseInt(vals[1]!, 10) >= 0 && parseInt(vals[1]!, 10) <= 300))) {
        push('volume_out_of_range', `\`${kw}\` volume '${vals[1]}' must be in \`0..300\`.`, `\`${kw}\` 的音量「${vals[1]}」必須在 \`0..300\`。`);
      }
      return;
    }

    if (kw === 'PlayEffect') {
      if (!vals.length) {
        push('invalid_play_effect', '`PlayEffect` requires a beam color or `None`.', '`PlayEffect` 需要光柱顏色或 `None`。');
        return;
      }
      if (vals[0] === 'None') return;
      if (!VALID_COLOR_SET.has(vals[0]!)) {
        push('invalid_beam_color', `Invalid \`PlayEffect\` color '${vals[0]}'. Valid colors: ${VALID_COLORS.join(', ')}.`,
          `無效的 \`PlayEffect\` 顏色「${vals[0]}」。可用顏色：${VALID_COLORS.join(', ')}。`);
      }
      if (vals.length >= 2 && vals[1] !== 'Temp') {
        push('invalid_beam_modifier', `Invalid \`PlayEffect\` modifier '${vals[1]}'; only \`Temp\` is valid.`, `無效的 \`PlayEffect\` 修飾「${vals[1]}」；只能用 \`Temp\`。`);
      }
      return;
    }

    if (kw === 'MinimapIcon') {
      if (!vals.length || !isSignedDigits(vals[0]!)) {
        push('invalid_minimap_icon', '`MinimapIcon` requires `<size 0|1|2|-1> <Color> <Shape>`.', '`MinimapIcon` 需要 `<大小 0|1|2|-1> <顏色> <形狀>`。');
        return;
      }
      const sz = parseInt(vals[0]!, 10);
      if (sz === -1) return;
      if (![0, 1, 2].includes(sz) || vals.length < 3) {
        push('invalid_minimap_icon', '`MinimapIcon` size must be `0` (Large), `1` (Medium), `2` (Small), or `-1` (Off) followed by Color and Shape.',
          '`MinimapIcon` 大小必須是 `0`（大）、`1`（中）、`2`（小）或 `-1`（關閉），後面接顏色與形狀。');
        return;
      }
      if (!VALID_COLOR_SET.has(vals[1]!)) {
        push('invalid_icon_color', `Invalid \`MinimapIcon\` color '${vals[1]}'. Valid colors: ${VALID_COLORS.join(', ')}.`,
          `無效的 \`MinimapIcon\` 顏色「${vals[1]}」。可用顏色：${VALID_COLORS.join(', ')}。`);
      }
      if (!VALID_SHAPE_SET.has(vals[2]!)) {
        push('invalid_icon_shape', `Invalid \`MinimapIcon\` shape '${vals[2]}'. Valid shapes: ${VALID_SHAPES.join(', ')}.`,
          `無效的 \`MinimapIcon\` 形狀「${vals[2]}」。可用形狀：${VALID_SHAPES.join(', ')}。`);
      }
      return;
    }

    if ((kw === 'DisableDropSound' || kw === 'DisableDropSoundIfAlertSound') && vals.length && vals[0] !== 'True' && vals[0] !== 'False') {
      push('invalid_boolean_value', `\`${kw}\` only accepts optional \`True\` or \`False\`, got '${vals[0]}'.`, `\`${kw}\` 只接受 \`True\` 或 \`False\`，收到「${vals[0]}」。`);
    }
  }
}

function diag(severity: 'error' | 'warning', code: string, message: Localized, line: number, blockIndex: number | null = null, suggestion: Localized | null = null): FilterDiagnostic {
  return { severity, code, group: DIAGNOSTIC_CODE_GROUPS[code] ?? 'syntax', message, line, blockIndex, suggestion };
}

function syntaxZh(msg: string): string {
  if (msg.startsWith('Unterminated')) return '雙引號字串沒有結束。';
  if (msg.startsWith('Import requires')) return 'Import 需要加上引號的檔案路徑，例如 Import "extra.filter"。';
  let m = /^Unexpected tokens after block keyword '(.*)'\.$/.exec(msg);
  if (m) return `區塊關鍵字「${m[1]}」後面有多餘的內容。`;
  m = /^Statement '(.*)' appears outside any Show\/Hide block\.$/.exec(msg);
  if (m) return `「${m[1]}」出現在任何 Show/Hide 區塊之外。`;
  return msg;
}

/** Group a report's diagnostics by the seven families (empty groups included, in UI order). */
export function groupDiagnostics(report: FilterValidationReport): Array<{ id: DiagnosticGroup; label: Localized; diagnostics: FilterDiagnostic[] }> {
  return DIAGNOSTIC_GROUPS.map(g => ({ ...g, diagnostics: report.diagnostics.filter(d => d.group === g.id) }));
}
