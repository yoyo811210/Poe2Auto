import fs from 'node:fs';
import { PobWorker } from '../src/worker.ts';
const lib = JSON.parse(fs.readFileSync('D:/Poe2Auto/shared/library/library.json', 'utf8'));
const entries: any[] = Object.entries(lib.entries).map(([id, e]: any) => ({ id, ...e }));
const find = (id: string) => entries.find((e: any) => e.id === id);
const [a, b] = [find(process.argv[2]), find(process.argv[3])];
if (!a || !b) { console.log('ids?', entries.slice(0, 5).map((e: any) => e.id)); process.exit(1); }
const w = new PobWorker({ engineDir: 'D:/Poe2Auto/engine', timeoutMs: 1_800_000 });
await w.ready;
const t = Date.now();
const r: any = await w.call('transition', { code: a.code, targetCode: b.code });
const { finalCode, ...rest } = r;
console.log(JSON.stringify(rest, null, 1));
console.log('seconds', (Date.now() - t) / 1000);
w.kill();
