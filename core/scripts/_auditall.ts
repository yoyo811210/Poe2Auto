import fs from 'node:fs';
import { PobWorker } from '../src/worker.ts';
// Audits every library build: on-kill share and stats PoB does not calculate, counted by stat.
const lib = JSON.parse(fs.readFileSync('D:/Poe2Auto/shared/library/library.json', 'utf8'));
const w = new PobWorker({ engineDir: 'D:/Poe2Auto/engine', timeoutMs: 600_000 });
await w.ready;
const stats = new Map<string, { n: number; builds: string[] }>();
const onKill: Array<{ id: string; boss: number; full: number; kill: number }> = [];
let i = 0;
for (const [id, e] of Object.entries<any>(lib.entries)) {
  i++;
  if (!e.code) continue;
  try {
    const r: any = await w.call('audit_dps', { code: e.code });
    if (r.onKillDps > 0) onKill.push({ id, boss: Math.round(r.bossDps), full: Math.round(r.fullDps), kill: Math.round(r.onKillDps) });
    const seen = new Set<string>();
    for (const s of r.skills) for (const u of s.unsupported ?? []) {
      const k = `${u.gem} :: ${u.stat}`;
      if (seen.has(k)) continue;
      seen.add(k);
      const v = stats.get(k) ?? { n: 0, builds: [] };
      v.n++; if (v.builds.length < 3) v.builds.push(id);
      stats.set(k, v);
    }
  } catch (err) { console.error(id, (err as Error).message.slice(0, 120)); }
  if (i % 50 === 0) console.error(i);
}
const rows = [...stats.entries()].sort((a, b) => b[1].n - a[1].n);
fs.writeFileSync(process.argv[2] ?? 'audit.json', JSON.stringify({ onKill, unsupported: rows.map(([k, v]) => ({ k, ...v })) }, null, 1));
console.log('done', rows.length, 'onKill builds', onKill.length);
w.kill();
