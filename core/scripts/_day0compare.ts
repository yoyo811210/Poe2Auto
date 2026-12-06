// Compare: library builds with their own ascendancy points vs Day-0's best 8-point DPS / EHP combos,
// all measured with the same engine call (day0_eval: Poe2Auto's corrected boss DPS, PoB EHP).
//   node scripts/_day0compare.ts [--workers N] [--out file]
import fs from 'node:fs';
import path from 'node:path';
import { inflateSync, deflateSync } from 'node:zlib';
import { PobWorker } from '../src/worker.ts';

const root = path.resolve(import.meta.dirname, '..', '..');
const args = process.argv.slice(2);
const val = (n: string) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : undefined; };
const workersN = Number(val('workers') ?? 4);
const out = val('out') ?? path.join(root, 'shared', 'day0', 'compare.json');

const lib = JSON.parse(fs.readFileSync(path.join(root, 'shared', 'library', 'library.json'), 'utf8'));
const day0 = JSON.parse(fs.readFileSync(path.join(root, 'shared', 'day0', 'day0.json'), 'utf8'));
const probes: any[] = Array.isArray(day0.probes) ? day0.probes : Object.values(day0.probes);
const probeBy = new Map(probes.map(p => [p.ascendancy, p]));
const tree = JSON.parse(fs.readFileSync(path.join(root, 'engine', 'PathOfBuilding-PoE2', 'src', 'TreeData', day0.treeVersion, 'tree.json'), 'utf8'));
const ascNodes = new Map<string, Set<number>>();
for (const [id, n] of Object.entries<any>(tree.nodes)) {
  if (!n || !n.ascendancyName) continue;
  if (!ascNodes.has(n.ascendancyName)) ascNodes.set(n.ascendancyName, new Set());
  ascNodes.get(n.ascendancyName)!.add(Number(id));
}
// Alternate ascendancies (Abyssal Lich) reuse their base ascendancy's nodes.
for (const c of tree.classes ?? []) for (const a of c.ascendancies ?? []) {
  if (a.replace && ascNodes.has(a.replace) && !ascNodes.has(a.id ?? a.name)) ascNodes.set(a.id ?? a.name, ascNodes.get(a.replace)!);
}

const decode = (code: string) => inflateSync(Buffer.from(code.replace(/-/g, '+').replace(/_/g, '/'), 'base64')).toString('utf8');
void deflateSync;

/** Same build with its ascendancy nodes replaced by `nodes`. */
function swapAsc(xml: string, asc: string, nodes: number[]): string | undefined {
  const own = ascNodes.get(asc);
  if (!own) return undefined;
  let done = false;
  const res = xml.replace(/(<Spec\b[^>]*\bnodes=")([^"]*)(")/, (_m, a, list: string, c) => {
    done = true;
    const kept = list.split(',').filter(Boolean).map(Number).filter(n => !own.has(n));
    return a + [...new Set([...kept, ...nodes])].join(',') + c;
  });
  return done ? res : undefined;
}

const entries = Object.values<any>(lib.entries).filter(e => !e.error && e.code && (e.composer ?? 0) >= 9 && (e.scenarios?.boss?.dps ?? 0) > 0
  && e.template?.ascendancy && probeBy.has(e.template.ascendancy));
console.log(`${entries.length} builds to compare`);

const workers = Array.from({ length: workersN }, () => new PobWorker({ engineDir: path.join(root, 'engine'), timeoutMs: 120_000 }));
await Promise.all(workers.map(w => w.ready));
const rows: any[] = [];
let next = 0, done = 0;
const t0 = Date.now();
await Promise.all(workers.map(async w => {
  while (next < entries.length) {
    const e = entries[next++];
    const p = probeBy.get(e.template.ascendancy);
    try {
      const xml = decode(e.code);
      const ownAscCount = (xml.match(/<Spec\b[^>]*\bnodes="([^"]*)"/)?.[1] ?? '').split(',').map(Number).filter(n => ascNodes.get(e.template.ascendancy)?.has(n)).length;
      const ev = async (x: string) => await w.call<any>('day0_eval', { xml: x });
      const own = await ev(xml);
      const row: any = { id: e.id, kind: e.kind, ascendancy: e.template.ascendancy, ownAscNodes: ownAscCount, own: { dps: own.dps, ehp: own.ehp, phys: own.physMaxHit } };
      for (const k of ['best8ptDps', 'best8ptEhp'] as const) {
        const combo = p[k];
        if (!combo?.nodeIds?.length) continue;
        const sx = swapAsc(xml, e.template.ascendancy, combo.nodeIds);
        if (!sx) continue;
        const r = await ev(sx);
        row[k] = { dps: r.dps, ehp: r.ehp, phys: r.physMaxHit, notables: combo.notables.map((n: any) => n.name) };
      }
      rows.push(row);
    } catch (err) {
      rows.push({ id: e.id, error: (err as Error).message.split('\n')[0] });
    }
    if (++done % 20 === 0) console.log(`${done}/${entries.length} ${((Date.now() - t0) / 60000).toFixed(1)}m`);
  }
}));
await Promise.all(workers.map(w => w.close().catch(() => {})));
fs.writeFileSync(out, JSON.stringify({ treeVersion: day0.treeVersion, computedAt: new Date().toISOString(), rows }, null, 1));
console.log(`saved ${rows.length} rows to ${out} in ${((Date.now() - t0) / 60000).toFixed(1)} min`);
