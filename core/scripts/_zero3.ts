import fs from 'node:fs';
import { PobWorker } from '../src/worker.ts';
const lib = JSON.parse(fs.readFileSync('D:/Poe2Auto/shared/library/library.json', 'utf8'));
const w = new PobWorker({ engineDir: 'D:/Poe2Auto/engine', timeoutMs: 600_000 });
await w.ready;
for (const id of process.argv.slice(2)) {
  const e = lib.entries[id];
  for (let si = 1; si <= 3; si++) {
    const r: any = await w.call('audit_dps', { code: e.code, mainSkill: 1, active: si }).catch(() => null);
    if (!r) break;
    const m: any = await w.call('minion_skills', {});
    console.log(id, si, r.mainName, 'minionDps', Math.round(r.minionDps), JSON.stringify(m).slice(0, 600));
  }
}
w.kill();
