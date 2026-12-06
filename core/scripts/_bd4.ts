import fs from 'node:fs';
import { PobWorker } from '../src/worker.ts';
const lib = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const w = new PobWorker({ engineDir: 'D:/Poe2Auto/engine', timeoutMs: 600_000 });
await w.ready;
const e = lib.entries[process.argv[3]];
await w.call('audit_dps', { code: e.code });
for (let k = 0; k < 3; k++) {
const r: any = await w.call('audit_dps', { mainSkill: 2, active: 2, augOff: k === 0 });
console.log('speed', r.speed, 'meta', JSON.stringify(r.meta));
}
w.kill();
