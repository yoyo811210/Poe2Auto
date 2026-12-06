import fs from 'node:fs';
import { PobWorker } from '../src/worker.ts';
const lib = JSON.parse(fs.readFileSync('D:/Poe2Auto/shared/library/library.json', 'utf8'));
const w = new PobWorker({ engineDir: 'D:/Poe2Auto/engine', timeoutMs: 600_000 });
await w.ready;
for (const id of process.argv.slice(2)) {
  const e = lib.entries[id];
  const r: any = await w.call('audit_dps', { code: e.code });
  const { groups, ...rest } = r;
  console.log(id, JSON.stringify(rest).slice(0, 900));
  const p: any = await w.call('minion_skills', {}).catch((x: any) => ({ err: String(x).slice(0, 200) }));
  console.log('  probe', JSON.stringify(p).slice(0, 1500));
}
w.kill();
