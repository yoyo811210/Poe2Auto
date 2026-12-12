// Overnight job: compose the archetype library (and the skill baseline) with the PoB engine.
//   node scripts/library.ts [--skills] [--autos] [--force] [--quick] [--workers N] [--only id,id] [--limit N] [--out file]
// Rerunning only recomputes what a PoB update changed (or what is still missing).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadMigration, runLibrary, type ArchetypeTemplate } from '../src/index.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');
const args = process.argv.slice(2);
const flag = (name: string) => args.includes(`--${name}`);
const value = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};

const templates = (JSON.parse(fs.readFileSync(path.join(root, 'shared', 'archetypes.json'), 'utf8')) as { templates: ArchetypeTemplate[] }).templates;
const migration = loadMigration(path.join(root, 'shared', 'migration-1.0.json'));
const file = path.resolve(value('out') ?? path.join(root, 'shared', 'library', 'library.json'));
const controller = new AbortController();
process.on('SIGINT', () => {
  console.log('\nstopping after the current builds (progress is saved)…');
  controller.abort();
});

const t0 = Date.now();
const summary = await runLibrary({
  engineDir: path.join(root, 'engine'),
  file,
  templates,
  migration,
  skills: flag('skills'),
  autos: flag('autos'),
  force: flag('force'),
  quick: flag('quick'),
  workers: value('workers') ? Number(value('workers')) : undefined,
  only: value('only')?.split(value('only')!.includes('|') ? '|' : ','),
  limit: value('limit') ? Number(value('limit')) : undefined,
  signal: controller.signal,
  day0File: path.join(root, 'shared', 'day0', 'day0.json'),
  onProgress: p => {
    const mins = ((Date.now() - t0) / 60000).toFixed(1);
    if (p.phase === 'compose' && p.current) console.log(`[${mins}m] ${p.done}/${p.total} ${p.current}`);
    else if (p.message || p.phase !== 'compose') console.log(`[${mins}m] ${p.phase} ${p.message ?? ''} ${p.current ?? ''}`);
  },
});
console.log(JSON.stringify({
  file,
  pobVersion: summary.pobVersion,
  changed: summary.diff.same ? 'nothing' : { engine: summary.diff.engine, tree: summary.diff.tree, gems: summary.diff.gems.length },
  engineDrift: summary.engineDrift,
  planned: summary.planned.length,
  composed: summary.composed.length,
  failed: summary.failed,
  kept: summary.kept,
  minutes: +(summary.seconds / 60).toFixed(1),
}, null, 1));
