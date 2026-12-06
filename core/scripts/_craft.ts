import fs from 'node:fs';
import { PobWorker } from '../src/worker.ts';
const lib = JSON.parse(fs.readFileSync('D:/Poe2Auto/shared/library/library.json', 'utf8'));
const [id, ...slots] = process.argv.slice(2);
const w = new PobWorker({ engineDir: 'D:/Poe2Auto/engine', timeoutMs: 600_000 });
await w.ready;
for (const slot of slots) {
  try {
    const r: any = await w.call('craft_plan', { code: lib.entries[id].code, slot });
    console.log('==', slot, r.base, 'ilvl', r.ilvl, 'pool P/S', r.poolPrefixes, r.poolSuffixes, 'unmatched', JSON.stringify(r.unmatched));
    for (const m of r.mods) console.log('  ', m.type, m.lines.join(' / '), 'need', m.needLevel, 'reach', m.reachTiers + '/' + m.tiers, 'p', (m.chanceType * 100).toFixed(1) + '%', m.essences ? 'ESS ' + m.essences.map((e: any) => e.name).join(',') : '', m.essencesLower ? 'low ' + m.essencesLower.map((e: any) => e.name).join(',') : '');
  } catch (e) { console.log(slot, 'ERR', (e as Error).message); }
}
w.kill();
