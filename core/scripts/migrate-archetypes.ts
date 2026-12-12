// PoE2 1.0: rewrite the gem names in shared/archetypes.json with shared/migration-1.0.json.
// Only renames whose new name PoB knows are applied (the same rule the library runner uses at run
// time); template ids are kept so saved library entries still match. Gems that are still unknown
// afterwards are listed and the script exits 1, so nothing is silently left on Early Access data.
//   node scripts/migrate-archetypes.ts [--check]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PobWorker } from '../src/worker.ts';
import { gemRenameMap, loadMigration, migrateTemplate, type ArchetypeTemplate } from '../src/index.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');
const file = path.join(root, 'shared', 'archetypes.json');
const check = process.argv.includes('--check');

const migration = loadMigration(path.join(root, 'shared', 'migration-1.0.json'));
if (!migration) throw new Error('shared/migration-1.0.json is missing: run node scripts/update-migration-1.0.mjs first');

const raw = fs.readFileSync(file, 'utf8');
const doc = JSON.parse(raw) as { templates: ArchetypeTemplate[] } & Record<string, unknown>;
const w = new PobWorker({ engineDir: path.join(root, 'engine'), timeoutMs: 120_000 });
try {
  await w.ready;
  const cat = await w.call<{ gems: Array<{ name: string }> }>('catalog');
  const known = new Set(cat.gems.map(g => g.name));
  const renames = gemRenameMap(migration);
  let changed = 0;
  doc.templates = doc.templates.map(t => {
    const m = migrateTemplate(t, renames, known);
    for (const r of m.renamed) console.log(`${t.id}: ${r.from} -> ${r.to}`);
    changed += m.renamed.length;
    return m.template;
  });
  const unknown: string[] = [];
  for (const t of doc.templates) {
    for (const s of t.skills) for (const g of [...s.gems, ...(s.fixedSupports ?? [])]) if (!known.has(g)) unknown.push(`${t.id}: ${g}`);
  }
  console.log(`renamed ${changed} gem name(s) in ${doc.templates.length} templates`);
  if (unknown.length) console.log(`still unknown to PoB:\n  ${unknown.join('\n  ')}`);
  if (!check && changed) {
    const eol = raw.includes('\r\n') ? '\r\n' : '\n';
    fs.writeFileSync(file, JSON.stringify(doc, null, 2).replace(/\n/g, eol) + eol);
    console.log(`wrote ${path.relative(root, file)}`);
  }
  process.exitCode = unknown.length ? 1 : 0;
} finally {
  await w.close();
}
