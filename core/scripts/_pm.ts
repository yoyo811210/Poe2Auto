import { PobWorker } from '../src/worker.ts';
const lines = process.argv.slice(2).join('\n').split('|').map(s => s.trim()).filter(Boolean);
const w = new PobWorker({ engineDir: 'D:/Poe2Auto/engine', timeoutMs: 600_000 });
await w.ready;
for (const r of await w.call<any[]>('parse_mods', { lines })) console.log(r.ok ? 'OK ' : 'NO ', r.line, r.extra ? '  extra=' + r.extra : '');
w.kill();
