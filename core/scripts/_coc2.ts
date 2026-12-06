import fs from 'node:fs';
import { PobWorker } from '../src/worker.ts';
const lib = JSON.parse(fs.readFileSync('D:/Poe2Auto/shared/library/library.json', 'utf8'));
const [id, grp] = process.argv.slice(2);
const w = new PobWorker({ engineDir: 'D:/Poe2Auto/engine', timeoutMs: 600_000 });
await w.ready;
await w.call('audit_dps', { code: lib.entries[id].code });
for (const a of [1, 2, 3, 4]) {
  const x: any = await w.call('audit_dps', { mainSkill: Number(grp), active: a });
  console.log(a, JSON.stringify(x.meta), x.mainName, 'by', x.triggeredBy, 'dps', Math.round(x.combinedDps), 'speed', x.speed?.toFixed(3), 'trig', x.triggerRate, 'crit', x.critChance?.toFixed(1), 'hit', Math.round(x.averageHit));
}
w.kill();
