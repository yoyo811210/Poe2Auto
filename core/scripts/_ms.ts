import fs from 'node:fs';
import { PobWorker } from '../src/worker.ts';
const lib = JSON.parse(fs.readFileSync('D:/Poe2Auto/shared/library/library.json', 'utf8'));
const code = lib.entries[process.argv[2]]?.code ?? fs.readFileSync(process.argv[2], 'utf8').trim();
const w = new PobWorker({ engineDir: 'D:/Poe2Auto/engine', timeoutMs: 600_000 });
await w.ready;
console.log(JSON.stringify(await w.call('minion_skills', { code }), null, 0).replace(/\},\{/g, '},\n{'));
w.kill();
