// Parser for the game's stat description files (data/statdescriptions/*.csd, UTF-16LE text).
// Each "description" block lists its stat ids, the English variants (condition ranges + text) and
// the same variants per language. Pairs English with Traditional Chinese into "#" templates that
// web/src/names.ts can look up the same way as the trade-site stat texts.

/** Splits a variant line into the condition part, the quoted text and the handlers after it. */
function parseVariant(line) {
  const q = line.indexOf('"');
  const end = line.lastIndexOf('"');
  if (q < 0 || end <= q) return undefined;
  return { cond: line.slice(0, q).trim(), text: line.slice(q + 1, end), rest: line.slice(end + 1).trim() };
}

/** Parses a whole .csd text into blocks: { stats, variants: { [lang]: variant[] } }. */
export function parseCsd(text) {
  const lines = text.split(/\r?\n/);
  const blocks = [];
  let i = 0;
  const next = () => {
    while (i < lines.length && lines[i].trim() === '') i++;
    return i < lines.length ? lines[i++].trim() : undefined;
  };
  const readVariants = () => {
    const n = Number(next());
    const out = [];
    if (!Number.isInteger(n)) return out;
    for (let k = 0; k < n; k++) {
      const v = parseVariant(next() ?? '');
      if (v) out.push(v);
    }
    return out;
  };
  while (i < lines.length) {
    const l = lines[i].trim();
    if (l === 'description' || l.startsWith('description ')) {
      i++;
      const statLine = next()?.split(/\s+/) ?? [];
      const stats = statLine.slice(1);
      const variants = { English: readVariants() };
      while (i < lines.length) {
        const save = i;
        const peek = next();
        const m = peek && /^lang "([^"]+)"$/.exec(peek);
        if (!m) { i = save; break; }
        variants[m[1]] = readVariants();
      }
      blocks.push({ stats, variants });
    } else {
      i++;
    }
  }
  return blocks;
}

// "[Physical|物理]" -> "物理", "[Shock]" -> "Shock"
const stripLinks = s => s.replace(/\[([^\]|]*)\|([^\]]*)\]/g, '$2').replace(/\[([^\]]*)\]/g, '$1');
const PH = /\{(\d*)(?::([^}]*))?\}/g;

/**
 * English template ("#" for every value, in order) and the Chinese one. When the Chinese text
 * uses the values in another order, it gets "{i}" / "{+i}" markers instead of "#".
 */
function toTemplates(en, zh) {
  const enOrder = [];
  let auto = 0;
  const enT = stripLinks(en).replace(PH, (_a, idx, fmt) => { enOrder.push(idx === '' ? auto++ : Number(idx)); return fmt?.includes('+') ? '+#' : '#'; });
  const zhRefs = [];
  let auto2 = 0;
  stripLinks(zh).replace(PH, (_a, idx, fmt) => { zhRefs.push({ i: idx === '' ? auto2++ : Number(idx), plus: !!fmt?.includes('+') }); return ''; });
  // Values arrive in the order the English line shows them.
  const pos = new Map(enOrder.map((v, k) => [v, k]));
  const inOrder = zhRefs.every((r, k) => pos.get(r.i) === k) && zhRefs.length === enOrder.length;
  let k = 0;
  const zhT = stripLinks(zh).replace(PH, () => {
    const r = zhRefs[k++];
    if (inOrder) return r.plus ? '+#' : '#';
    const p = pos.get(r.i);
    return p === undefined ? '#' : `{${r.plus ? '+' : ''}${p}}`;
  });
  return [enT, zhT];
}

/** [englishTemplate, chineseTemplate] pairs from parsed blocks. */
export function pairTemplates(blocks, lang = 'Traditional Chinese') {
  const out = [];
  const seen = new Set();
  for (const b of blocks) {
    const en = b.variants.English ?? [];
    const zh = b.variants[lang];
    if (!zh?.length) continue;
    // Match variants by their condition ranges (same order as a fallback).
    const used = new Set();
    en.forEach((v, idx) => {
      let z = zh.findIndex((w, j) => !used.has(j) && w.cond === v.cond);
      if (z < 0 && zh[idx] && !used.has(idx)) z = idx;
      if (z < 0) return;
      used.add(z);
      if (v.text.includes('\\n') || zh[z].text.includes('\\n')) return;
      const [e, c] = toTemplates(v.text, zh[z].text);
      if (!e.trim() || !c.trim() || e === c) return;
      const key = e.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      out.push([e, c]);
    });
  }
  return out;
}
