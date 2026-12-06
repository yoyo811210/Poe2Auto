import fs from 'node:fs';
import { PobWorker } from '../src/worker.ts';
const lib = JSON.parse(fs.readFileSync('D:/Poe2Auto/shared/library/library.json', 'utf8'));
const w = new PobWorker({ engineDir: 'D:/Poe2Auto/engine', timeoutMs: 600_000 });
await w.ready;
for (const id of process.argv.slice(2)) {
  const e = lib.entries[id];
  const base: any = await w.call('audit_dps', { code: e.code });
  const out: string[] = [];
  for (let gi = 1; gi <= base.groups.length; gi++) {
    for (let si = 1; si <= 3; si++) {
      try {
        const r: any = await w.call('audit_dps', { mainSkill: gi, active: si });
        if (r.mainName && (si === 1 || r.bossDps > 0)) out.push(`${gi}.${si} ${r.mainName}=${Math.round(r.bossDps)}`);
      } catch { break; }
    }
  }
  console.log(id, '| main', base.mainName, '| groups', base.groups.map((g: any) => g.label).join(','), '\n   ', out.join('; '));
}
w.kill();
