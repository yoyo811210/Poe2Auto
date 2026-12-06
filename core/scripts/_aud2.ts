import fs from 'node:fs';
import { PobWorker } from '../src/worker.ts';
const lib = JSON.parse(fs.readFileSync('D:/Poe2Auto/shared/library/library.json', 'utf8'));
const w = new PobWorker({ engineDir: 'D:/Poe2Auto/engine', timeoutMs: 600_000 });
await w.ready;
for (const id of process.argv.slice(2)) {
  const e = lib.entries[id];
  const r: any = await w.call('audit_dps', { code: e.code });
  console.log(id, 'lib', Math.round(e.stats?.boss?.dps ?? e.dps ?? 0), 'now boss', Math.round(r.bossDps), 'main', r.mainName, 'glory', JSON.stringify(r.glory), 'inex', r.inexSeconds, 'meta', r.meta?.groups?.map((g: any) => g.triggersPerSec.toFixed(3) + '/s ' + g.spells.join('+')).join('; '));
}
w.kill();
