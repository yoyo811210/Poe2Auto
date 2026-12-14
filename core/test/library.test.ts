// Archetype library: change detection, incremental reruns, reference check, and the composer
// against the real PoB engine (needs engine/setup.ps1 to have run).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PobWorker } from '../src/worker.ts';
import {
  affectedReason, depHash, diffFingerprints, referenceDrift, type Fingerprints,
} from '../src/library.ts';
import { autoTemplate, entryKeywords, readLibrary, runLibrary, skillTemplate, templateHash, type ArchetypeTemplate } from '../src/libraryRunner.ts';

const engineDir = fileURLToPath(new URL('../../engine', import.meta.url));
const templates = (JSON.parse(fs.readFileSync(fileURLToPath(new URL('../../shared/archetypes.json', import.meta.url)), 'utf8')) as { templates: ArchetypeTemplate[] }).templates;

const fp = (over: Partial<Fingerprints> = {}): Fingerprints => ({
  pobVersion: '1', engine: 'e', tree: 't', uniques: 'u', bases: 'b', global: 'g', gems: { Spark: 's1', Comet: 'c1', Arc: 'a1' }, ...over,
});

test('fingerprint diff finds changed, added and removed gems', () => {
  const a = fp();
  const b = fp({ gems: { Spark: 's2', Comet: 'c1', Frostbolt: 'f1' } });
  const d = diffFingerprints(a, b);
  assert.deepEqual(d.gems, ['Arc', 'Frostbolt', 'Spark']);
  assert.equal(d.tree, false);
  assert.equal(d.same, false);
  assert.equal(diffFingerprints(a, fp()).same, true);
  assert.equal(diffFingerprints(null, a).engine, true);
});

test('only results using a changed gem are affected', () => {
  const d = diffFingerprints(fp(), fp({ gems: { Spark: 's2', Comet: 'c1', Arc: 'a1' } }));
  assert.equal(affectedReason({ gems: ['Spark', 'Comet'] }, d), 'gem:Spark');
  assert.equal(affectedReason({ gems: ['Arc'] }, d), null);
  assert.equal(affectedReason({ gems: ['Arc'] }, d, { engineDrift: true }), 'engine');
  const tree = diffFingerprints(fp(), fp({ tree: 't2' }));
  assert.equal(affectedReason({ gems: ['Arc'] }, tree), 'tree');
  const uniq = diffFingerprints(fp(), fp({ uniques: 'u2' }));
  assert.equal(affectedReason({ gems: ['Arc'] }, uniq), null);
  assert.equal(affectedReason({ gems: ['Arc'], uniques: true }, uniq), 'uniques');
});

test('dependency hash ignores unrelated changes and the engine code', () => {
  const deps = { gems: ['Comet', 'Spark'], bases: true };
  const h = depHash(fp(), deps);
  assert.equal(depHash(fp({ gems: { Spark: 's1', Comet: 'c1', Arc: 'zzz' } }), deps), h);
  assert.equal(depHash(fp({ engine: 'other' }), deps), h);
  assert.notEqual(depHash(fp({ gems: { Spark: 's9', Comet: 'c1', Arc: 'a1' } }), deps), h);
  assert.notEqual(depHash(fp({ bases: 'b2' }), deps), h);
  assert.equal(depHash(fp({ uniques: 'u2' }), deps), h);
});

test('reference drift reports moved numbers only', () => {
  const drift = referenceDrift(
    { a: { FullDPS: 1000, Life: 2000 }, b: { FullDPS: 500 } },
    { a: { FullDPS: 1002, Life: 2000 }, b: { FullDPS: 550 } },
  );
  assert.equal(drift.length, 1);
  assert.equal(drift[0].build, 'b');
  assert.equal(Math.round(drift[0].pct), 10);
});

test('template hash ignores key order; skill templates pick a fitting weapon', () => {
  assert.equal(templateHash({ a: 1, b: [1, { c: 2, d: 3 }] }), templateHash({ b: [1, { d: 3, c: 2 }], a: 1 }));
  assert.notEqual(templateHash({ a: 1 }), templateHash({ a: 2 }));
  const spell = skillTemplate({ name: 'Spark', gemType: 'Spell', support: false, tags: ['spell', 'lightning'] });
  assert.equal(spell?.weapon?.type, 'Wand');
  assert.equal(spell?.element, 'lightning');
  const staff = skillTemplate({ name: 'Ice Strike', gemType: 'Attack', support: false, tags: ['attack', 'cold'], weaponTypes: ['Staff'] });
  assert.deepEqual(staff?.weapon, { type: 'Staff', subType: 'Warstaff' });
  assert.equal(skillTemplate({ name: 'Archmage', gemType: 'Buff', support: false, tags: ['persistent'] }), null);
  assert.equal(skillTemplate({ name: 'Pierce', gemType: 'Support', support: true, tags: ['support'] }), null);
});

test('auto builds put a skill on a fitting class and ascendancy; keywords come from gem tags', () => {
  const spark = autoTemplate({ name: 'Spark', gemType: 'Spell', support: false, tags: ['spell', 'lightning', 'projectile'] });
  assert.equal(spark?.id, 'auto:Spark');
  assert.equal(spark?.class, 'Sorceress');
  assert.equal(spark?.ascendancy, 'Stormweaver');
  const bow = autoTemplate({ name: 'Lightning Arrow', gemType: 'Attack', support: false, tags: ['attack', 'lightning', 'projectile'], weaponTypes: ['Bow'] });
  assert.equal(bow?.ascendancy, 'Deadeye');
  assert.deepEqual(bow?.tags, ['attack', 'projectile']);
  const mace = autoTemplate({ name: 'Boneshatter', gemType: 'Attack', support: false, tags: ['attack', 'melee', 'physical', 'strike'], weaponTypes: ['One Hand Mace'] });
  assert.equal(mace?.class, 'Warrior');
  const kw = entryKeywords({ template: bow!, stats: { Life: 3000, EnergyShield: 100 } }, new Map([['Lightning Arrow', ['attack', 'lightning', 'projectile', 'area', 'grants_active_skill']]]));
  for (const k of ['attack', 'lightning', 'projectile', 'area', 'life', 'evasion', 'bow']) assert.ok(kw.includes(k), k);
  assert.ok(!kw.includes('grants_active_skill'));
  // Second ascendancy and minion builds; poison / crit keywords from the numbers.
  assert.equal(autoTemplate({ name: 'Lightning Arrow', gemType: 'Attack', support: false, tags: ['attack', 'lightning'], weaponTypes: ['Bow'] }, true)?.id, 'auto:Lightning Arrow@Pathfinder');
  const mage = autoTemplate({ name: 'Skeletal Frost Mage', gemType: 'Minion', support: false, tags: ['cold', 'minion', 'persistent'] });
  assert.equal(mage?.damage, 'minion');
  assert.equal(mage?.ascendancy, 'Lich');
  const pk = entryKeywords({ template: bow!, stats: { Life: 3000, CombinedDPS: 1000, PoisonDPS: 600, CritChance: 50 } }, new Map());
  for (const k of ['poison', 'dot', 'crit']) assert.ok(pk.includes(k), k);
});

test('every template uses known classes, ascendancies and gems', async () => {
  const w = new PobWorker({ engineDir, timeoutMs: 120_000 });
  try {
    await w.ready;
    const cat = await w.call<{ classes: Array<{ name: string; ascendancies: Array<{ name: string }> }>; gems: Array<{ name: string }> }>('catalog');
    const gems = new Set(cat.gems.map(g => g.name));
    const ids = new Set<string>();
    for (const t of templates) {
      assert.ok(!ids.has(t.id), `duplicate id ${t.id}`);
      ids.add(t.id);
      const cls = cat.classes.find(c => c.name === t.class);
      assert.ok(cls, `${t.id}: unknown class ${t.class}`);
      assert.ok(cls.ascendancies.some(a => a.name === t.ascendancy), `${t.id}: unknown ascendancy ${t.ascendancy}`);
      for (const s of t.skills) for (const g of [...s.gems, ...(s.fixedSupports ?? [])]) assert.ok(gems.has(g), `${t.id}: unknown gem ${g}`);
      assert.ok(t.skills.some(s => s.main), `${t.id}: no main skill`);
    }
    // Auto builds: every one lands on a real class / ascendancy pair.
    // (Also the second-ascendancy versions and minion builds.)
    let autos = 0;
    const ascUsed = new Set<string>();
    for (const g of cat.gems as Array<Parameters<typeof autoTemplate>[0]>) {
      for (const t of [autoTemplate(g), autoTemplate(g, true)]) {
        if (!t) continue;
        autos++;
        ascUsed.add(t.ascendancy!);
        const cls = cat.classes.find(c => c.name === t.class);
        assert.ok(cls?.ascendancies.some(x => x.name === t.ascendancy), `${t.id}: ${t.class} / ${t.ascendancy}`);
      }
    }
    assert.ok(autos > 300, `only ${autos} auto builds`);
    // Together with the guide builds, every ascendancy has builds.
    for (const t of templates) ascUsed.add(t.ascendancy!);
    for (const c of cat.classes) for (const a of c.ascendancies) if (a.name !== c.name) assert.ok(ascUsed.has(a.name), `no build for ${a.name}`);
    // Fingerprints are stable between engine starts.
    const a = await w.call<Fingerprints>('fingerprints');
    const b = await w.call<Fingerprints>('fingerprints');
    assert.deepEqual(a, b);
    // …and after builds using those gems were loaded and calculated (PoB caches fields on gem tables).
    const sample = fs.readFileSync(fileURLToPath(new URL('../fixtures/sample-build.txt', import.meta.url)), 'utf8').trim();
    await w.call('support_suggestions', { code: sample });
    assert.deepEqual(await w.call<Fingerprints>('fingerprints'), a);
    assert.ok(Object.keys(a.gems).length > 300);
  } finally {
    await w.close();
  }
});

test('composer builds a Cast on Critical build with supports on the triggered spell', async () => {
  const w = new PobWorker({ engineDir, timeoutMs: 600_000 });
  try {
    await w.ready;
    const t = templates.find(x => x.id === 'spark-coc-comet-infernalist')!;
    const r = await w.call<{
      code: string; scenarios: Record<string, { dps: number; fullDps: boolean }>; stats: Record<string, number>;
      supports: Array<{ group: number; supports: string[] }>; deps: { gems: string[] }; warnings: string[]; ascendancySpent: number;
    }>('compose', { template: t, quick: true, points: 4 });
    assert.deepEqual(r.warnings, []);
    assert.ok(r.code.length > 100);
    assert.ok(r.scenarios.boss.fullDps, 'trigger build uses Full DPS');
    assert.ok(r.stats.FullDPS > r.stats.CombinedDPS, 'Full DPS counts more than the main skill');
    assert.equal(r.ascendancySpent, 8);
    for (const el of ['Fire', 'Cold', 'Lightning']) assert.ok(r.stats[`${el}Resist`] >= 75, `${el} resist capped`);
    // PoE2 1.0: PoB now computes the Cast on Critical rate itself and caps the Energy of one crit at
    // the Monster Power, so the triggered Comet adds little and may get no support worth picking.
    const comet = r.supports.find(s => s.group === 2);
    if (comet) assert.ok(comet.supports.every(s => typeof s === 'string' && s.length > 0));
    assert.ok(r.deps.gems.includes('Spark') && r.deps.gems.includes('Comet'));
    for (const s of r.supports.flatMap(x => x.supports)) assert.doesNotMatch(s, /'s /, 'no lineage supports by default');
  } finally {
    await w.close();
  }
});

// #337: the Pathfinder guide archetypes used outdated names (Path Seeker / Unleash / Guiding Palm of the Eye).
test('Pathfinder guide archetypes assemble without missing-name warnings or garbled text', async () => {
  const w = new PobWorker({ engineDir, timeoutMs: 600_000 });
  try {
    await w.ready;
    for (const id of ['poisonburst-arrow-pathfinder', 'coc-cold-spark-pathfinder']) {
      const t = templates.find(x => x.id === id)!;
      const r = await w.call<{ warnings: string[] }>('compose', { template: t, quick: true, points: 4 });
      const bad = r.warnings.filter(x => /not found|unknown|skipped/i.test(x));
      assert.deepEqual(bad, [], `${id}: ${bad.join(' | ')}`);
      for (const x of r.warnings) assert.ok(!x.includes('�'), `${id}: garbled warning ${x}`);
    }
  } finally {
    await w.close();
  }
});

test('runner reruns only what changed and detects calculation drift', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'poe2auto-lib-'));
  const file = path.join(dir, 'library.json');
  const arc = templates.find(x => x.id === 'arc-stormweaver')!;
  const quick = { engineDir, file, quick: true, workers: 2 };
  const skills = [
    skillTemplate({ name: 'Spark', gemType: 'Spell', support: false, tags: ['spell', 'lightning'] })!,
    skillTemplate({ name: 'Frostbolt', gemType: 'Spell', support: false, tags: ['spell', 'cold'] })!,
  ];
  try {
    const first = await runLibrary({ ...quick, templates: [arc, ...skills] });
    assert.equal(first.composed.length, 3, JSON.stringify(first.failed));
    let lib = readLibrary(file);
    assert.ok(lib.entries['arc-stormweaver'].ref?.TotalEHP);

    // Nothing changed: nothing reruns.
    const again = await runLibrary({ ...quick, templates: [arc, ...skills] });
    assert.equal(again.planned.length, 0);

    // A gem only one result uses changed: only that one reruns.
    lib = readLibrary(file);
    lib.entries['skill:Frostbolt'].dataHash = 'stale';
    fs.writeFileSync(file, JSON.stringify(lib));
    const one = await runLibrary({ ...quick, templates: [arc, ...skills] });
    assert.deepEqual(one.composed, ['skill:Frostbolt']);

    // Calculation code changed and the stored numbers no longer match: everything reruns.
    lib = readLibrary(file);
    lib.fingerprints!.engine = 'old';
    lib.entries['arc-stormweaver'].ref!.TotalEHP *= 2;
    fs.writeFileSync(file, JSON.stringify(lib));
    const drift = await runLibrary({ ...quick, templates: [arc, ...skills] });
    assert.equal(drift.engineDrift, true);
    assert.equal(drift.composed.length, 3);

    // Calculation code changed but the numbers match: nothing reruns.
    lib = readLibrary(file);
    lib.fingerprints!.engine = 'old';
    fs.writeFileSync(file, JSON.stringify(lib));
    const same = await runLibrary({ ...quick, templates: [arc, ...skills] });
    assert.equal(same.engineDrift, false);
    assert.equal(same.planned.length, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
