import fs from 'node:fs';
import { PobWorker } from '../src/worker.ts';
const lib = JSON.parse(fs.readFileSync('D:/Poe2Auto/shared/library/library.json', 'utf8'));
const id = process.argv[2];
const w = new PobWorker({ engineDir: 'D:/Poe2Auto/engine', timeoutMs: 600_000 });
await w.ready;
const code = lib.entries[id].code;
const r: any = await w.call('audit_dps', { code });
console.log('main', r.mainName, 'boss', Math.round(r.bossDps), 'full', Math.round(r.fullDps), 'speed', r.speed, 'crit', r.critChance);
console.log(JSON.stringify(r.groups));
console.log(JSON.stringify(r.skillDps));
for (let i = 1; i <= r.groups.length; i++) {
  if (!r.groups[i - 1].enabled) continue;
  const x: any = await w.call('audit_dps', { mainSkill: i });
  console.log(i, x.mainName, 'by', x.triggeredBy, 'dps', Math.round(x.combinedDps), 'speed', x.speed?.toFixed(2), 'trig', x.triggerRate, 'crit', x.critChance?.toFixed(1), 'hit', Math.round(x.averageHit));
}
w.kill();
