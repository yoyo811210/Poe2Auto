// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
// Small helpers that reproduce Python semantics (rounding, formatting, statistics).

/** Bilingual user-facing text: zh is Taiwan Traditional Chinese. */
export interface Text { zh: string; en: string }

export const t = (zh: string, en: string): Text => ({ zh, en });

/** Python round(): round-half-to-even on the decimal representation. */
export function pyRound(x: number, n = 0): number {
  if (!Number.isFinite(x)) return x;
  const m = 10 ** n;
  const v = x * m;
  const r = Math.round(v);
  // exact .5 tie (within float noise) -> even
  if (Math.abs(Math.abs(v % 1) - 0.5) < 1e-9) {
    const f = Math.floor(v);
    const even = f % 2 === 0 ? f : f + 1;
    return even / m;
  }
  return r / m;
}

/** Python f"{x:.Nf}" */
export const fmtFixed = (x: number, n = 1): string => pyRound(x, n).toFixed(n);

/** Python f"{x:,.Nf}" / f"{x:,}" */
export function fmtThousands(x: number, n = 0): string {
  const s = pyRound(x, n).toFixed(n);
  const [i, d] = s.split('.');
  const neg = i.startsWith('-');
  const digits = neg ? i.slice(1) : i;
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return (neg ? '-' : '') + grouped + (d !== undefined ? '.' + d : '');
}

/** Python f"{x:g}" (6 significant digits, trailing zeros stripped). */
export function fmtG(x: number): string {
  if (!Number.isFinite(x)) return String(x);
  if (x === 0) return '0';
  const exp = Math.floor(Math.log10(Math.abs(x)));
  if (exp < -4 || exp >= 6) {
    const s = x.toExponential(5).replace(/\.?0+e/, 'e');
    return s.replace(/e([+-])(\d)$/, 'e$10$2');
  }
  const s = x.toPrecision(6);
  return s.includes('.') ? s.replace(/\.?0+$/, '') : s;
}

/** Python f"{x:+.Nf}" */
export const fmtSigned = (x: number, n = 1): string => (x >= 0 ? '+' : '') + fmtFixed(x, n);

/** Linear-interpolated quantile, rounded to 4 places (trade2_client._quantile). Input should be sorted. */
export function quantile(sortedVals: number[], q: number): number | null {
  const n = sortedVals.length;
  if (!n) return null;
  if (n === 1) return pyRound(sortedVals[0], 4);
  const pos = Math.max(0, Math.min(1, q)) * (n - 1);
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return pyRound(sortedVals[lo], 4);
  const frac = pos - lo;
  return pyRound(sortedVals[lo] * (1 - frac) + sortedVals[hi] * frac, 4);
}

/** Mean of the inter-quartile core (trade2_client._iqr_mean). */
export function iqrMean(vals: number[]): number | null {
  if (!vals.length) return null;
  const o = [...vals].sort((a, b) => a - b);
  const n = o.length;
  if (n <= 3) return pyRound(o.reduce((a, b) => a + b, 0) / n, 4);
  let core = o.slice(Math.floor(n / 4), n - Math.floor(n / 4));
  if (!core.length) core = o;
  return pyRound(core.reduce((a, b) => a + b, 0) / core.length, 4);
}

export function median(values: number[]): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

export const isFiniteNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);

export function toNum(x: unknown): number | null {
  if (typeof x === 'number') return Number.isFinite(x) ? x : null;
  if (typeof x === 'string' && x.trim() !== '') {
    const n = Number(x);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

export const asRecord = (x: unknown): Record<string, unknown> =>
  x && typeof x === 'object' && !Array.isArray(x) ? x as Record<string, unknown> : {};

export const asArray = (x: unknown): unknown[] => Array.isArray(x) ? x : [];

export const str = (x: unknown, fallback = ''): string => typeof x === 'string' ? x : x == null ? fallback : String(x);

/** difflib.SequenceMatcher(None, a, b).ratio() — Ratcliff/Obershelp. */
export function seqRatio(a: string, b: string): number {
  const total = a.length + b.length;
  if (!total) return 1;
  const matches = (s1: string, s2: string): number => {
    if (!s1 || !s2) return 0;
    let best = 0, bi = 0, bj = 0;
    const prev = new Array<number>(s2.length + 1).fill(0);
    for (let i = 1; i <= s1.length; i++) {
      let diag = 0;
      for (let j = 1; j <= s2.length; j++) {
        const tmp = prev[j];
        prev[j] = s1[i - 1] === s2[j - 1] ? diag + 1 : 0;
        if (prev[j] > best) { best = prev[j]; bi = i - best; bj = j - best; }
        diag = tmp;
      }
    }
    if (!best) return 0;
    return best + matches(s1.slice(0, bi), s2.slice(0, bj)) + matches(s1.slice(bi + best), s2.slice(bj + best));
  };
  return 2 * matches(a, b) / total;
}

export const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Stable JSON with sorted keys (Python json.dumps(sort_keys=True)). */
export function sortedJson(x: unknown): string {
  if (Array.isArray(x)) return '[' + x.map(sortedJson).join(',') + ']';
  if (x && typeof x === 'object') {
    const o = x as Record<string, unknown>;
    return '{' + Object.keys(o).sort().map(k => JSON.stringify(k) + ':' + sortedJson(o[k])).join(',') + '}';
  }
  return JSON.stringify(x) ?? 'null';
}
