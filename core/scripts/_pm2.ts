import { PobWorker } from '../src/worker.ts';
const w = new PobWorker({ engineDir: 'D:/Poe2Auto/engine', timeoutMs: 600_000 });
await w.ready;
const lines = ["Skills fire 4 additional Projectiles", "Minions' Skills fire 4 additional Projectiles", "Minions have Skills fire 4 additional Projectiles",
  "Projectiles Chain +2 times", "Projectiles chain +2 times", "Minions' Projectiles chain +2 times", "Minions have +2 to number of Chains", "Minions' Projectiles Chain +2 times"];
const r: any = await w.call('parse_mods', { lines });
for (const x of r) console.log(x.ok, x.n, x.line, '|', x.extra ?? '');
w.kill();
