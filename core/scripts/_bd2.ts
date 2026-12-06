import fs from 'node:fs';
import { PobWorker } from '../src/worker.ts';
const lib = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const w = new PobWorker({ engineDir: 'D:/Poe2Auto/engine', timeoutMs: 600_000 });
await w.ready;
const e = lib.entries[process.argv[3]];
for (const augOff of [true, false, true]) {
  const r: any = await w.call('audit_dps', { code: e.code, augOff });
  console.log('augOff', augOff, 'full', Math.round(r.fullDps), JSON.stringify((r.skillDps || []).map((s: any) => [s.name, Math.round(s.dps)])), 'trig', r.triggeredBy);
}
w.kill();
