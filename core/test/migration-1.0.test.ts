// PoE2 1.0 migration: Lua tree reading, rename map, template migration, graceful degradation.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseLuaTable } from '../src/brain/knowledge/luaTable.ts';
import { getTreeDataDir, listTreeVersions, loadPassiveTree } from '../src/brain/knowledge/tree.ts';
import { gemRenameMap, loadMigration, migrateTemplate } from '../src/migration.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const migrationFile = path.join(here, '..', '..', 'shared', 'migration-1.0.json');

test('parseLuaTable: arrays, objects, keys, strings, numbers, comments', () => {
  const v = parseLuaTable(`return {
    -- comment
    a=1, ["b c"]="x\\"y\\n", [3]=-2.5e1, list={ "p", "q", [3]="r" }, sparse={ [10]=true, [20]=false },
    nested={ { id=1 }, { id=2 } }, long=[[line1
line2]], empty={}, n=nil, hex=0x1F,
  }`) as Record<string, unknown>;
  assert.equal(v['a'], 1);
  assert.equal(v['b c'], 'x"y\n');
  assert.equal(v['3'], -25);
  assert.deepEqual(v['list'], ['p', 'q', 'r']);
  assert.deepEqual(v['sparse'], { 10: true, 20: false });
  assert.deepEqual(v['nested'], [{ id: 1 }, { id: 2 }]);
  assert.equal(v['long'], 'line1\nline2');
  assert.deepEqual(v['empty'], {});
  assert.equal(v['n'], null);
  assert.equal(v['hex'], 31);
  assert.throws(() => parseLuaTable('return { a= }'), /Lua table parse error/);
});

const treeDir = getTreeDataDir();
const has = (v: string, f: string) => fs.existsSync(path.join(treeDir, v, f));

test('tree.lua and tree.json of the same version load identically', { skip: !(has('0_5', 'tree.json') && has('0_5', 'tree.lua')) }, () => {
  const j = loadPassiveTree(path.join(treeDir, '0_5', 'tree.json'));
  const l = loadPassiveTree(path.join(treeDir, '0_5', 'tree.lua'));
  assert.equal(l.nodes.size, j.nodes.size);
  assert.deepEqual([...l.classes.keys()], [...j.classes.keys()]);
  assert.deepEqual([...l.ascendancies.keys()], [...j.ascendancies.keys()]);
  for (const [id, n] of j.nodes) assert.deepEqual(l.nodes.get(id), n, `node ${id}`);
  const edges = (t: typeof j) => [...t.adjacency.values()].reduce((a, s) => a + s.size, 0);
  assert.equal(edges(l), edges(j));
});

test('1.0 tree (tree.lua only) is listed and is the default; has Duelist and Shadow', { skip: !has('1_0', 'tree.lua') }, () => {
  assert.ok(listTreeVersions().includes('1_0'));
  const t = loadPassiveTree();
  assert.equal(t.tree_version, '1_0');
  for (const [cls, ascs] of [['Duelist', ['Knight', 'Master at Arms']], ['Shadow', ['Assassin', 'Infiltrator']]] as const) {
    const c = t.classes.get(cls);
    assert.ok(c, `class ${cls}`);
    for (const a of ascs) assert.ok(c.ascendancies.some(x => x.name === a), `${cls} ascendancy ${a}`);
  }
});

test('loadMigration never throws on a missing or broken file', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mig-'));
  assert.equal(loadMigration(path.join(dir, 'nope.json')), null);
  fs.writeFileSync(path.join(dir, 'bad.json'), '{ not json');
  assert.equal(loadMigration(path.join(dir, 'bad.json')), null);
  assert.equal(gemRenameMap(null).size, 0);
});

test('migrateTemplate swaps only gone→existing gem names and keeps ids', () => {
  const renames = new Map([['Galvanic Shards', 'Shockburst Shards'], ['Ambush', 'Find Weakness'], ['Still Here', 'New Name']]);
  const known = new Set(['Shockburst Shards', 'Find Weakness', 'Still Here', 'New Name']);
  const t = { id: 'Galvanic Shards', skills: [{ gem: 'Galvanic Shards', supports: ['Ambush', 'Still Here', 'Other'] }] };
  const m = migrateTemplate(t, renames, known);
  assert.deepEqual(m.template, { id: 'Galvanic Shards', skills: [{ gem: 'Shockburst Shards', supports: ['Find Weakness', 'Still Here', 'Other'] }] });
  assert.deepEqual(m.renamed, [{ from: 'Galvanic Shards', to: 'Shockburst Shards' }, { from: 'Ambush', to: 'Find Weakness' }]);
  assert.deepEqual(t.skills[0]!.gem, 'Galvanic Shards', 'input not mutated');
});

test('shared/migration-1.0.json comes from data and includes the patch-note renames', { skip: !fs.existsSync(migrationFile) }, () => {
  const m = loadMigration(migrationFile)!;
  assert.ok(m.source?.old && m.source.new && m.source.old !== m.source.new);
  const map = gemRenameMap(m);
  assert.equal(map.get('Galvanic Shards'), 'Shockburst Shards');
  assert.equal(map.get('Ambush'), 'Find Weakness');
  assert.ok(Object.keys(m.passives?.removed ?? {}).length > 0);
});

// PoE2 1.0: PoB's first 1.0 export left many attacks without their attack base flag (weapon not applied);
// PoB #2731 derives it from the skill type, so they compute and are no longer flagged. Dual-wield-only
// attacks get a second weapon.
test('1.0 attacks use their weapon (PoB #2731) and dual-wield attacks get an off-hand weapon', async () => {
  const { PobWorker } = await import('../src/worker.ts');
  const { autoTemplate } = await import('../src/libraryRunner.ts');
  const w = new PobWorker({ engineDir: fileURLToPath(new URL('../../engine', import.meta.url)), timeoutMs: 600_000 });
  try {
    await w.ready;
    const cat = await w.call<{ gems: Array<Parameters<typeof autoTemplate>[0]> }>('catalog');
    const stab = cat.gems.find(g => g.name === 'Dagger Stab' && (g.skillTypes ?? []).includes('DualWieldOnly'))!;
    const t = autoTemplate(stab)!;
    assert.equal(t.class, 'Shadow');
    assert.deepEqual(t.offhand, { type: 'Dagger' }, 'Dagger Stab is DualWieldOnly');
    const r = await w.call<{ warnings: string[]; incompleteSkills?: string[]; stats: Record<string, number>; items: Array<{ slot: string; base?: string }> }>('compose', { template: t, quick: true, points: 4 });
    assert.ok(r.items.some(i => i.slot === 'Weapon 2'), 'off-hand dagger equipped');
    assert.deepEqual(r.incompleteSkills ?? [], []);
    assert.ok(r.stats.CritChance > 0, 'weapon crit applies');
  } finally {
    await w.close();
  }
});
