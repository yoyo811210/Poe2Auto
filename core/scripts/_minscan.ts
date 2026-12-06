import fs from 'node:fs';
import { PobWorker } from '../src/worker.ts';
const lib = JSON.parse(fs.readFileSync('D:/Poe2Auto/shared/library/library.json', 'utf8'));
const w = new PobWorker({ engineDir: 'D:/Poe2Auto/engine', timeoutMs: 600_000 });
await w.ready;
const ids = Object.keys(lib.entries).filter(k => (lib.entries[k].stats?.MinionDPS ?? 0) > 0);
console.log('minion entries', ids.length);
for (const id of ids) {
  const e = lib.entries[id];
  const r: any = await w.call('audit_dps', { code: e.code }).catch((x: any) => ({ err: String(x) }));
  if (r.err || !r.minionSkill || !r.minionSkill.sustained) console.log('FLAG', id, Math.round(e.scenarios.boss.dps), JSON.stringify(r.minionSkill ?? r.err ?? null));
}
console.log('done');
w.kill();
