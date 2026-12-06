import fs from 'node:fs';
import { PobWorker } from '../src/worker.ts';
const lib = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const w = new PobWorker({ engineDir: 'D:/Poe2Auto/engine', timeoutMs: 600_000 });
await w.ready;
const e = lib.entries[process.argv[3]];
const b: any = await w.call('audit_dps', { code: e.code });
console.log(b.groups.map((g: any, i: number) => `${i + 1}:${g.label}`).join(' | '));
for (let gi = 1; gi <= b.groups.length; gi++) for (let si = 1; si <= 3; si++) {
  for (const augOff of [true, false]) {
    const r: any = await w.call('audit_dps', { mainSkill: gi, active: si, augOff }).catch(() => null);
    if (r && r.mainName === 'Comet') console.log(gi, si, 'augOff', augOff, 'speed', r.speed, 'avgHit', Math.round(r.averageHit), 'combined', Math.round(r.combinedDps), 'trigRate', r.triggerRate, 'by', r.triggeredBy);
  }
}
w.kill();
