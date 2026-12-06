import fs from 'node:fs';
import path from 'node:path';
import { PobWorker } from '../src/worker.ts';
const lib = JSON.parse(fs.readFileSync('../shared/library/library.json', 'utf8'));
const ids = process.argv.slice(2);
const w = new PobWorker({ engineDir: path.resolve('../engine'), timeoutMs: 300000 });
await w.ready;
for (const id of ids) {
  const e = lib.entries[id];
  const t = Date.now();
  const r: any = await w.call('audit', { code: e.code });
  console.log(id, ((Date.now() - t) / 1000).toFixed(1) + 's', 'boss', Math.round(e.scenarios.boss?.dps ?? 0), 'raw', Math.round(r.raw.dps), 'sust', Math.round(r.sustainable.dps), 'ehp', Math.round(r.sustainable.ehp), r.culprits.filter((c: any) => c.dpsInflationPct > 0.5).map((c: any) => c.key + ':' + c.dpsInflationPct.toFixed(1)).join(' '));
}
await w.close();
