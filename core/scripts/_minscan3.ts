import fs from 'node:fs';
import { PobWorker } from '../src/worker.ts';
const lib = JSON.parse(fs.readFileSync('D:/Poe2Auto/shared/library/library.json', 'utf8'));
const w = new PobWorker({ engineDir: 'D:/Poe2Auto/engine', timeoutMs: 600_000 });
await w.ready;
for (const id of process.argv.slice(2)) {
  const e = lib.entries[id];
  const r: any = await w.call('audit_dps', { code: e.code });
  console.log(id.padEnd(44), 'lib', Math.round(e.scenarios.boss.dps), '-> now', Math.round(r.bossDps), 'full', Math.round(r.fullDps), 'minion', Math.round(r.minionDps), JSON.stringify(r.minionSustain ?? null), JSON.stringify(r.minionSkill));
}
w.kill();
