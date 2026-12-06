import fs from 'node:fs';
import { PobWorker } from '../src/worker.ts';
const lib = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const w = new PobWorker({ engineDir: process.env.ENGINE ?? 'D:/Poe2Auto/engine', timeoutMs: 600_000 });
await w.ready;
for (const id of process.argv.slice(3)) {
  const e = lib.entries[id];
  const r: any = await w.call('audit_dps', { code: e.code });
  console.log(id, 'boss', Math.round(r.bossDps), 'full', Math.round(r.fullDps), 'minion', Math.round(r.minionDps), 'main', r.mainName, JSON.stringify(r.minionSkill), JSON.stringify(r.minionSustain), JSON.stringify(r.minionRotation));
  console.log('  skillDps', JSON.stringify((r.skillDps || []).map((s: any) => [s.name, Math.round(s.dps), s.count])));
  console.log('  meta', JSON.stringify(r.meta ?? null), 'onKill', Math.round(r.onKillDps), JSON.stringify(r.onKill));
}
w.kill();
