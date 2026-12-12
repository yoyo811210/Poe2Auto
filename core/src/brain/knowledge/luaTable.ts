// Minimal parser for the Lua table literals PoB-PoE2 generates (TreeData/<ver>/tree.lua).
// PoE2 1.0 trees ship only tree.lua (no tree.json), so the knowledge layer reads them directly.
// Supports: `return` prefix, `{ k=v, ["k"]=v, [n]=v, v }`, double/single-quoted strings with escapes,
// long strings [[...]] / [=[...]=], numbers (incl. hex, exponents, negatives), true/false/nil, `--` comments.
// A table whose keys are exactly 1..n becomes an array; any other table becomes an object (keys as strings).

export type LuaValue = string | number | boolean | null | LuaValue[] | { [k: string]: LuaValue };

export function parseLuaTable(src: string): LuaValue {
  let i = 0;
  const n = src.length;

  const fail = (msg: string): never => {
    const line = src.slice(0, i).split('\n').length;
    throw new Error(`Lua table parse error at line ${line}: ${msg}`);
  };

  const skip = (): void => {
    for (;;) {
      const c = src.charCodeAt(i);
      if (c === 32 || c === 9 || c === 10 || c === 13) { i++; continue; }
      if (c === 45 && src.charCodeAt(i + 1) === 45) { // --
        i += 2;
        const long = /^\[(=*)\[/.exec(src.slice(i, i + 64));
        if (long) { const close = `]${long[1]}]`; const e = src.indexOf(close, i); i = e < 0 ? n : e + close.length; }
        else { const e = src.indexOf('\n', i); i = e < 0 ? n : e + 1; }
        continue;
      }
      return;
    }
  };

  const ESC: Record<string, string> = { n: '\n', t: '\t', r: '\r', a: '\x07', b: '\b', f: '\f', v: '\v', '\\': '\\', '"': '"', "'": "'", '\n': '\n' };
  const quoted = (q: string): string => {
    i++;
    let out = '';
    let start = i;
    for (;;) {
      if (i >= n) fail('unterminated string');
      const ch = src[i]!;
      if (ch === q) { out += src.slice(start, i); i++; return out; }
      if (ch === '\\') {
        out += src.slice(start, i);
        const e = src[i + 1]!;
        if (/[0-9]/.test(e)) {
          const m = /^\d{1,3}/.exec(src.slice(i + 1, i + 4))!;
          out += String.fromCharCode(Number(m[0]));
          i += 1 + m[0].length;
        } else if (e === 'x') {
          out += String.fromCharCode(parseInt(src.slice(i + 2, i + 4), 16));
          i += 4;
        } else if (e === 'u' && src[i + 2] === '{') {
          const end = src.indexOf('}', i);
          out += String.fromCodePoint(parseInt(src.slice(i + 3, end), 16));
          i = end + 1;
        } else {
          out += ESC[e] ?? e;
          i += 2;
        }
        start = i;
        continue;
      }
      i++;
    }
  };

  const longString = (): string | null => {
    const m = /^\[(=*)\[/.exec(src.slice(i, i + 64));
    if (!m) return null;
    const close = `]${m[1]}]`;
    let s = i + m[0].length;
    if (src[s] === '\r') s++;
    if (src[s] === '\n') s++;
    const e = src.indexOf(close, s);
    if (e < 0) fail('unterminated long string');
    i = e + close.length;
    return src.slice(s, e);
  };

  const NUM = /^-?(?:0[xX][0-9a-fA-F]+|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)/;
  const value = (): LuaValue => {
    skip();
    const c = src[i];
    if (c === '{') return table();
    if (c === '"' || c === "'") return quoted(c);
    if (c === '[') { const s = longString(); if (s !== null) return s; }
    const rest = src.slice(i, i + 64);
    const num = NUM.exec(rest);
    if (num) { i += num[0].length; return Number(num[0]); }
    if (rest.startsWith('true')) { i += 4; return true; }
    if (rest.startsWith('false')) { i += 5; return false; }
    if (rest.startsWith('nil')) { i += 3; return null; }
    return fail(`unexpected ${JSON.stringify(rest.slice(0, 20))}`);
  };

  const IDENT = /^[A-Za-z_][A-Za-z0-9_]*/;
  const table = (): LuaValue => {
    i++; // {
    const entries: Array<[string | number, LuaValue]> = [];
    let pos = 1;
    for (;;) {
      skip();
      if (src[i] === '}') { i++; break; }
      let key: string | number;
      if (src[i] === '[' && src[i + 1] !== '[' && src[i + 1] !== '=') {
        i++;
        const k = value();
        skip();
        if (src[i] !== ']') fail('expected ]');
        i++;
        skip();
        if (src[i] !== '=') fail('expected =');
        i++;
        key = typeof k === 'number' ? k : String(k);
        entries.push([key, value()]);
      } else {
        const id = IDENT.exec(src.slice(i, i + 128));
        let isNamed = false;
        if (id && !['true', 'false', 'nil'].includes(id[0])) {
          let j = i + id[0].length;
          while (/\s/.test(src[j] ?? '')) j++;
          if (src[j] === '=' && src[j + 1] !== '=') { isNamed = true; i = j + 1; entries.push([id[0], value()]); }
        }
        if (!isNamed) entries.push([pos++, value()]);
      }
      skip();
      if (src[i] === ',' || src[i] === ';') { i++; continue; }
      if (src[i] === '}') { i++; break; }
      fail('expected , or }');
    }
    // Array when the keys are exactly 1..n (positional or explicit [1]=, [2]=, …).
    if (entries.length && entries.every(([k]) => typeof k === 'number')) {
      const byKey = new Map(entries as Array<[number, LuaValue]>);
      let ok = true;
      for (let k = 1; k <= entries.length; k++) if (!byKey.has(k)) { ok = false; break; }
      if (ok) return Array.from({ length: entries.length }, (_, k) => byKey.get(k + 1)!);
    }
    const obj: { [k: string]: LuaValue } = {};
    for (const [k, v] of entries) obj[String(k)] = v;
    return obj;
  };

  skip();
  if (src.startsWith('return', i)) i += 6;
  const v = value();
  skip();
  if (i < n) fail('trailing content');
  return v;
}
