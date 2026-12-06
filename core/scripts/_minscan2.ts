import fs from 'node:fs';
import { PobWorker } from '../src/worker.ts';
const lib = JSON.parse(fs.readFileSync('D:/Poe2Auto/shared/library/library.json', 'utf8'));
const w = new PobWorker({ engineDir: 'D:/Poe2Auto/engine', timeoutMs: 600_000 });
await w.ready;
for (const id of process.argv.slice(2)) {
  const e = lib.entries[id];
  await w.call('load_code', { code: e.code });
  const m: any = await w.call('minion_skills', {});
  console.log(id, 'boss', Math.round(e.scenarios.boss.dps), 'selected', m.selected);
  for (const s of m.skills) console.log('   ', s.index, s.name, Math.round(s.dps), 'sust', s.sustained, 'cd', s.cooldown, 'spd', s.speed.toFixed(2));
}
w.kill();
