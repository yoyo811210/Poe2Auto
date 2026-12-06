import fs from 'node:fs';
import { PobWorker } from '../src/worker.ts';
const code = fs.readFileSync('fixtures/accuracy/spark-coc-comet-infernalist.txt', 'utf8').trim();
for (const dir of [process.env.DEV!, 'D:/Poe2Auto/engine']) {
  const w = new PobWorker({ engineDir: dir, timeoutMs: 600_000 }); await w.ready;
  const r: any = await w.call('load_code', { code, keys: ['FullDPS', 'CombinedDPS'] });
  console.log(dir, JSON.stringify(r.stats ?? r)); w.kill();
}
