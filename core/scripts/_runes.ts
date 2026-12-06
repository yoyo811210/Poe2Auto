import fs from 'node:fs';
import { PobWorker } from '../src/worker.ts';
const w = new PobWorker({ engineDir: 'D:/Poe2Auto/engine', timeoutMs: 600_000 });
await w.ready;
const code = process.argv[2] ? JSON.parse(fs.readFileSync('D:/Poe2Auto/shared/library/library.json', 'utf8')).entries[process.argv[2]].code : fs.readFileSync('fixtures/sample-build.txt', 'utf8').trim();
for (const objective of (process.argv[3] ?? 'gaps,balanced').split(',')) {
  const t = Date.now();
  const r: any = await w.call('optimize_runes', { code, objective });
  console.log(objective, 'secs', (Date.now() - t) / 1000, 'sockets', r.sockets);
  console.log(' before', JSON.stringify(r.before)); console.log(' after ', JSON.stringify(r.after));
  for (const c of r.changes) console.log('  ', c.slot, c.socket, c.from, '->', c.to);
}
w.kill();
