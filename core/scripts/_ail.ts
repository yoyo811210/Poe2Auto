import fs from 'node:fs';
import { PobWorker } from '../src/worker.ts';
const lib = JSON.parse(fs.readFileSync('D:/Poe2Auto/shared/library/library.json', 'utf8'));
const w = new PobWorker({ engineDir: process.env.ENGINE!, timeoutMs: 600_000 });
await w.ready;
for (const id of process.argv.slice(2)) {
  const e = lib.entries[id];
  const r: any = await w.call('out_keys', { code: e.code, pattern: '^[IFSC][a-z]+[A-Z]?' });
  const keep = Object.fromEntries(Object.entries(r).filter(([k]) => /^(Ignite|Shock|Freeze|Chill|_main|Speed|Crit|AverageHit|TotalDPS|EnemyAilment)/.test(k)));
  console.log(id, JSON.stringify(keep));
}
w.kill();
