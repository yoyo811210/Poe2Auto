import fs from 'node:fs';
import { PobWorker } from '../src/worker.ts';
const lib = JSON.parse(fs.readFileSync('D:/Poe2Auto/shared/library/library.json', 'utf8'));
const code = lib.entries[process.argv[2]].code;
const toggle = process.argv.slice(3).map(Number);
const w = new PobWorker({ engineDir: 'D:/Poe2Auto/engine', timeoutMs: 600_000 });
await w.ready;
const r: any = await w.call('tree_edit', { code, toggle });
console.log(JSON.stringify({ before: r.before?.CombinedDPS, after: r.after?.CombinedDPS, pts: [r.before?.ascPoints, r.after?.ascPoints], keys: Object.keys(r) }));
if (r.code) { const a: any = await w.call('audit_dps', { code: r.code }); console.log('apparition', Math.round(a.apparitionDps), a.apparitionFinal, 'boss', Math.round(a.bossDps)); }
w.kill();
