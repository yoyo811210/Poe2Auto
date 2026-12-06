// English -> Traditional Chinese (Taiwan server) names for item bases, uniques and gems.
// Source: Exiled Exchange 2's data export (MIT, generated from the game files), cmn-Hant items.
// Used by scripts/update-zh-names.mjs (bundled copy) and by the app's daily refresh.

const EE2_DATA = 'https://raw.githubusercontent.com/Kvan7/Exiled-Exchange-2/master/renderer/public/data/';
export const ZH_NAMES_SOURCE = EE2_DATA + 'cmn-Hant/items.ndjson';
export const ZH_STATS_SOURCE = EE2_DATA + 'cmn-Hant/stats.ndjson';
export const EN_STATS_SOURCE = EE2_DATA + 'en/stats.ndjson';

export interface ZhNames {
  source: string;
  generated: string;
  bases: Record<string, string>;
  uniques: Record<string, string>;
  gems: Record<string, string>;
  /** Mod text patterns, "#" for numbers: [English, Chinese]. */
  stats?: Array<[string, string]>;
  /** Notable passives: tree node id -> Chinese name, and English name -> Chinese name. */
  passiveIds?: Record<string, string>;
  passives?: Record<string, string>;
}

interface StatRow { ref?: string; id?: string; matchers?: Array<{ string?: string; negate?: boolean; value?: number }> }

const rows = (ndjson: string): StatRow[] => ndjson.split('\n').flatMap(l => { try { return l.trim() ? [JSON.parse(l)] : []; } catch { return []; } });

/** Pairs English and Chinese stat matchers (same stat = same ref + id; same matcher order). */
export function parseZhStats(enNd: string, zhNd: string): Pick<ZhNames, 'stats' | 'passiveIds' | 'passives'> {
  const en = new Map(rows(enNd).map(r => [`${r.ref}|${r.id ?? ''}`, r]));
  const stats: Array<[string, string]> = [];
  const passiveIds: Record<string, string> = {};
  const passives: Record<string, string> = {};
  const seen = new Set<string>();
  for (const z of rows(zhNd)) {
    const e = en.get(`${z.ref}|${z.id ?? ''}`);
    if (!e?.matchers || !z.matchers) continue;
    if (z.ref === 'Allocates #') {
      const enById = new Map(e.matchers.map(m => [m.value, m.string?.replace(/^Allocates /, '')]));
      for (const m of z.matchers) {
        const zhName = m.string?.replace(/^配置/, '').trim();
        if (m.value === undefined || !zhName) continue;
        passiveIds[String(m.value)] = zhName;
        const enName = enById.get(m.value);
        if (enName && !(enName in passives)) passives[enName] = zhName;
      }
      continue;
    }
    const pairs = e.matchers.length === z.matchers.length ? e.matchers.map((m, i) => [m, z.matchers![i]] as const) : [[e.matchers[0], z.matchers[0]] as const];
    for (const [a, b] of pairs) {
      if (!a?.string || !b?.string || a.value !== undefined || !a.string.includes('#') && a.string === b.string) continue;
      if (!CJK.test(b.string) || seen.has(a.string)) continue;
      seen.add(a.string);
      stats.push([a.string, b.string.trim()]);
    }
  }
  return { stats, passiveIds, passives };
}

const CJK = /[㐀-鿿]/;

/** Parses the ndjson export ({ name, refName, namespace: ITEM | UNIQUE | GEM }). */
export function parseZhNames(ndjson: string, generated = new Date().toISOString().slice(0, 10)): ZhNames {
  const out: ZhNames = { source: ZH_NAMES_SOURCE, generated, bases: {}, uniques: {}, gems: {} };
  for (const line of ndjson.split('\n')) {
    if (!line.trim()) continue;
    let e: { name?: unknown; refName?: unknown; namespace?: unknown };
    try { e = JSON.parse(line); } catch { continue; }
    if (typeof e.name !== 'string' || typeof e.refName !== 'string' || !CJK.test(e.name)) continue;
    const bucket = e.namespace === 'UNIQUE' ? out.uniques : e.namespace === 'GEM' ? out.gems : e.namespace === 'ITEM' ? out.bases : undefined;
    if (bucket && !(e.refName in bucket)) bucket[e.refName] = e.name.trim();
  }
  return out;
}

export async function buildZhNames(fetchFn: typeof fetch = fetch, userAgent = 'Poe2Auto'): Promise<ZhNames> {
  const res = await fetchFn(ZH_NAMES_SOURCE, { headers: { 'User-Agent': userAgent }, signal: AbortSignal.timeout(120_000) });
  if (!res.ok) throw new Error(`zh names: HTTP ${res.status}`);
  const names = parseZhNames(await res.text());
  const get = async (url: string) => {
    const r = await fetchFn(url, { headers: { 'User-Agent': userAgent }, signal: AbortSignal.timeout(120_000) });
    if (!r.ok) throw new Error(`zh stats: HTTP ${r.status}`);
    return r.text();
  };
  const [enNd, zhNd] = await Promise.all([get(EN_STATS_SOURCE), get(ZH_STATS_SOURCE)]);
  return { ...names, ...parseZhStats(enNd, zhNd) };
}

export function zhNamesLookValid(m: unknown): m is ZhNames {
  const n = m as Partial<ZhNames> | null;
  return !!n && typeof n === 'object'
    && Object.keys(n.bases ?? {}).length > 1000 && Object.keys(n.uniques ?? {}).length > 300 && Object.keys(n.gems ?? {}).length > 300
    && n.uniques?.["Death's Harp"] !== undefined
    && (n.stats?.length ?? 0) > 1000 && Object.keys(n.passiveIds ?? {}).length > 300;
}
