// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
// Day-0 ascendancy probe over every ascendancy with the PoB engine, in parallel workers.
//   node scripts/day0.ts [--workers N] [--only name,name] [--force] [--tree 0_5] [--out file]
// Saves after each ascendancy to shared/day0/day0.json; a rerun skips ascendancies already probed
// with the same tree version, PoB version and probe version (--force recomputes them).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PobWorker } from '../src/worker.ts';
import { listAscendancies } from '../src/brain/knowledge/meta.ts';
import { loadPassiveTree } from '../src/brain/knowledge/tree.ts';
import { DAY0_PROBE_VERSION, makeWorkerEvaluate, runDay0Suite } from '../src/brain/day0/index.ts';
import type { AscendancyProbe } from '../src/brain/day0/index.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');
const args = process.argv.slice(2);
const flag = (name: string) => args.includes(`--${name}`);
const value = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};

type StoredProbe = AscendancyProbe & { pobVersion: string; computedAt: string };
interface Day0File {
  version: 1;
  probeVersion: number;
  treeVersion: string;
  pobVersion: string;
  updatedAt: string;
  probes: Record<string, StoredProbe>;
  failed: Record<string, { error: string; at: string }>;
}

const file = path.resolve(value('out') ?? path.join(root, 'shared', 'day0', 'day0.json'));
const read = (): Day0File => {
  try {
    const d = JSON.parse(fs.readFileSync(file, 'utf8')) as Day0File;
    if (d && d.version === 1 && d.probes) return { ...d, failed: d.failed ?? {} };
  } catch { /* missing or broken: start over */ }
  return { version: 1, probeVersion: DAY0_PROBE_VERSION, treeVersion: '', pobVersion: '', updatedAt: '', probes: {}, failed: {} };
};
const write = (d: Day0File): void => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(d, null, 1));
  fs.renameSync(tmp, file);
};

const treeVersion = value('tree');
const tree = loadPassiveTree(treeVersion);
const all = listAscendancies(null, { blind: true, treeVersion }).map(a => a.name);
const only = value('only')?.split(value('only')!.includes('|') ? '|' : ',').map(s => s.trim()).filter(Boolean);
if (only) for (const o of only) if (!all.includes(o)) { console.error(`unknown ascendancy: ${o} (have: ${all.join(', ')})`); process.exit(1); }
const size = Math.max(1, Number(value('workers') ?? Math.min(6, Math.max(1, os.cpus().length - 2))));

const controller = new AbortController();
process.on('SIGINT', () => {
  console.log('\nstopping after the current ascendancies (progress is saved)…');
  controller.abort();
});

const engineDir = path.join(root, 'engine');
const spawn = async (): Promise<PobWorker> => {
  const w = new PobWorker({ engineDir, timeoutMs: 180_000 });
  await w.ready;
  return w;
};

const t0 = Date.now();
const workers: PobWorker[] = [];
try {
  workers.push(await spawn());
  const fp = await workers[0]!.call<{ pobVersion: string }>('fingerprints');
  const data = read();
  const fresh = (p: StoredProbe | undefined): boolean =>
    !!p && p.version === DAY0_PROBE_VERSION && p.treeVersion === tree.tree_version && p.pobVersion === fp.pobVersion;
  const wanted = only ?? all;
  const todo = flag('force') ? wanted : wanted.filter(a => !fresh(data.probes[a]));
  console.log(`tree ${tree.tree_version}, PoB ${fp.pobVersion}: ${todo.length} to probe, ${wanted.length - todo.length} up to date (${size} workers)`);
  if (todo.length) {
    while (workers.length < size) workers.push(await spawn());
    const respawn = async (): Promise<PobWorker> => { const w = await spawn(); workers.push(w); return w; };
    const evaluate = makeWorkerEvaluate(workers, { timeoutMs: 180_000, respawn });
    // Two ascendancies at a time keeps every worker busy through each probe's serial steps.
    const report = await runDay0Suite({
      evaluate, ascendancies: todo, treeVersion, concurrency: Math.min(todo.length, Math.max(2, Math.ceil(size / 3))), signal: controller.signal,
      onProgress: p => {
        const mins = ((Date.now() - t0) / 60000).toFixed(1);
        const at = new Date().toISOString();
        if (p.probe) {
          data.probes[p.probe.ascendancy] = { ...p.probe, pobVersion: fp.pobVersion, computedAt: at };
          delete data.failed[p.probe.ascendancy];
          console.log(`[${mins}m] ${p.done}/${p.total} ${p.current}: ${p.probe.evaluations} evaluations, ${p.probe.seconds.toFixed(0)} s`);
        } else if (p.current) {
          data.failed[p.current] = { error: p.error ?? 'failed', at };
          console.log(`[${mins}m] ${p.done}/${p.total} ${p.current}: FAILED ${p.error}`);
        }
        Object.assign(data, { probeVersion: DAY0_PROBE_VERSION, treeVersion: tree.tree_version, pobVersion: fp.pobVersion, updatedAt: at });
        write(data);
      },
    });
    console.log(JSON.stringify({ file, probed: report.probes.length, failed: report.failed, minutes: +((Date.now() - t0) / 60000).toFixed(1) }, null, 1));
  }
} finally {
  await Promise.all(workers.map(w => w.close().catch(() => {})));
}
