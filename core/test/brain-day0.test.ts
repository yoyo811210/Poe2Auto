// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
// Offline tests of the Day-0 ascendancy probe. Expected values ported from poe2brain tests/test_day0.py,
// tests/test_v029_core.py, tests/test_meta_ladder.py and tests/test_user_journeys_v030.py; the PoB
// evaluation is replaced by a deterministic fake (the live probe runs in scripts/day0.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { brainDataDir } from '../src/brain/db.ts';
import { inspectAscendancy } from '../src/brain/knowledge/meta.ts';
import { listTreeVersions, loadPassiveTree } from '../src/brain/knowledge/tree.ts';
import {
  allShortestPaths, analyzeAscendancySynergies, autoSelectTemplate, buildProbeXml, connectedSmallNodes, enumerateLegalAscendancyPaths,
  makeWorkerEvaluate, maxNotablesInBudget, parallelEntryBridges, probeAscendancy, probeStatsFromEval, runDay0Suite, safeRatio,
} from '../src/brain/day0/index.ts';
import type { Day0EvalResult, LiveBases, ProbeStats } from '../src/brain/day0/index.ts';
import type { PobWorker } from '../src/worker.ts';

const hasDb = fs.existsSync(path.join(brainDataDir(), 'poe2_0.5.5.sqlite'));
// PoE2 1.0: PoB's 0_5 folder now also carries 1.0 ascendancy content, so these tests use the 1_0 tree.
const hasTree = listTreeVersions().includes('1_0');
const treeTest = hasTree ? test : test.skip;
const fullTest = hasTree && hasDb ? test : test.skip;
const TREE = '1_0';

const BASES = Object.fromEntries(['wand', 'staff', 'focus', 'es_chest', 'es_helm', 'es_gloves', 'es_boots', 'eva_es_chest', 'eva_es_helm', 'eva_es_gloves',
  'eva_es_boots', 'arm_chest', 'arm_helm', 'arm_gloves', 'arm_boots', 'bow', 'warstaff', 'mace1h', 'shield', 'amulet', 'ring', 'belt'].map(k => [k, `Base ${k}`])) as LiveBases;

const STATS0: ProbeStats = {
  dps: 1000, ehp: 10000, physMaxHit: 3000, fireMaxHit: 9000, chaosMaxHit: 2000, critChance: 50, critMultiplier: 3,
  blockChance: 0, spirit: 100, manaCost: 20, manaSustainable: true, pobDps: 1000, skill: 'Comet',
};

/** Fake PoB: multipliers per allocated ascendancy notable (by name); everything else 1. */
function fakeEvaluate(ascName: string, effects: Record<string, Partial<Record<'dps' | 'ehp' | 'physMaxHit' | 'fireMaxHit', number>>>) {
  const tree = loadPassiveTree(TREE);
  const asc = tree.ascendancies.get(ascName)!;
  const byId = new Map<number, string>();
  for (const [nid, v] of asc.nodes) if (v.is_notable) byId.set(nid, v.name);
  for (const [nm, opts] of asc.choice_options_by_notable) for (const o of opts) byId.set(o.node_id, `${nm} [${o.name}]`);
  const xmls: string[] = [];
  const evaluate = async (xml: string): Promise<ProbeStats> => {
    xmls.push(xml);
    const nodes = /nodes="([^"]*)"/.exec(xml)![1]!.split(',').filter(Boolean).map(Number);
    for (const m of xml.matchAll(/<VariantOverride nodeId="\d+" effectId="(\d+)"\/>/g)) nodes.push(Number(m[1]));
    const withAsc = !/ascendClassName="None"/.test(xml);
    const s = { ...STATS0 };
    if (withAsc) {
      for (const id of nodes) {
        const nm = byId.get(id);
        const e = nm ? effects[nm] : undefined;
        if (!e) continue;
        for (const k of ['dps', 'ehp', 'physMaxHit', 'fireMaxHit'] as const) if (e[k]) s[k] *= e[k]!;
      }
    }
    return s;
  };
  return { evaluate, xmls };
}

fullTest('synergy classifier: notable tags, point economy, payload highlights (poe2brain test_day0)', () => {
  const inf = analyzeAscendancySynergies(inspectAscendancy('Infernalist', { blind: true, treeVersion: TREE }).primary!);
  // 1.0 Infernalist: Infernal Flame / Bringer of Flame are gone, the class is built on granted skills.
  assert.ok(inf.synergyFlags.includes('granted_skill_payload'));
  assert.ok(!inf.synergyFlags.includes('resource_replacement'));
  const ma = analyzeAscendancySynergies(inspectAscendancy('Martial Artist', { blind: true, treeVersion: TREE }).primary!);
  assert.ok(ma.synergyFlags.includes('universal_chassis'));
  assert.ok(ma.synergyFlags.includes('granted_skill_payload'));
  const dv = analyzeAscendancySynergies(inspectAscendancy('Disciple of Varashta', { blind: true, treeVersion: TREE }).primary!);
  assert.ok(dv.maxNotablesIn8pt >= 5);
  assert.ok(dv.payloadHighlights.some(h => h.en.includes("Navira's Fracturing") && h.zh.includes("Navira's Fracturing")));
  // Every text is bilingual.
  for (const p of [inf, ma, dv]) {
    for (const a of [...p.advisories, ...p.payloadHighlights, ...p.notableTags.flatMap(t => t.advisories)]) assert.ok(a.zh && a.en);
  }
});

test('maxNotablesInBudget counts prerequisite chains once', () => {
  const ns = [
    { name: 'A', min_points: 2, prereq_notables: [] },
    { name: 'B', min_points: 4, prereq_notables: ['A'] },
    { name: 'C', min_points: 6, prereq_notables: ['A', 'B'] },
    { name: 'D', min_points: 2, prereq_notables: [] },
    { name: 'E', min_points: 2, prereq_notables: [] },
  ];
  assert.equal(maxNotablesInBudget(ns, 8), 4); // A, B (+2), D, E
  assert.equal(maxNotablesInBudget(ns, 2), 1);
  assert.equal(maxNotablesInBudget([{ name: 'F', min_points: 0, prereq_notables: [] }], 8), 1);
});

treeTest('Ritualist parallel entry bridges and all shortest paths (poe2brain test_v029_core / journeys)', () => {
  const tree = loadPassiveTree(TREE);
  const paths = allShortestPaths(tree, 'Ritualist');
  assert.equal(paths.get('Unfurled Finger')!.length, 3);
  assert.equal(paths.get('Mystic Attunement')!.length, 3);
  for (const ps of paths.values()) for (const p of ps) assert.equal(p[0], tree.ascendancies.get('Ritualist')!.start_node_id);
  const [byNotable, bySmall] = parallelEntryBridges(tree, 'Ritualist');
  const bridges = new Set([...bySmall].filter(([, nm]) => nm === 'Unfurled Finger').map(([id]) => id));
  assert.equal(bridges.size, 3);
  assert.ok([...byNotable].some(([nid, labels]) => tree.ascendancies.get('Ritualist')!.nodes.get(nid)!.name === 'Unfurled Finger' && labels.length === 3));
  const legal = enumerateLegalAscendancyPaths(tree, 'Ritualist', { maxPoints: 8 });
  assert.ok(legal.length > 0);
  for (const p of legal) assert.ok(p.nodeIds.filter(id => bridges.has(id)).length <= 1);
});

treeTest('exact 8-point enumeration: free entry, legality, branch-and-bound optimality (poe2brain test_meta_ladder)', () => {
  const tree = loadPassiveTree(TREE);
  const bm = tree.ascendancies.get('Blood Mage')!;
  assert.deepEqual([...bm.free_entry_node_ids].map(id => bm.nodes.get(id)!.name), ['Sanguimancy']);
  const bmPaths = enumerateLegalAscendancyPaths(tree, 'Blood Mage', { maxPoints: 8 });
  assert.ok(bmPaths.some(p => p.notableNames.length === 5));
  for (const p of bmPaths) {
    assert.ok(p.pointsSpent <= 8);
    assert.ok(p.notableNames.includes('Sanguimancy'));
  }
  for (const name of ['Smith of Kitava', 'Disciple of Varashta', 'Blood Mage', 'Ritualist']) {
    const all = enumerateLegalAscendancyPaths(tree, name, { maxPoints: 8 });
    const names = [...new Set(all.flatMap(p => p.notableNames))].sort();
    const scores = new Map(names.map((nm, i) => [nm, ((i * 37 + 13) % 97) + 1]));
    const sum = (p: { notableNames: string[] }) => p.notableNames.reduce((s, nm) => s + (scores.get(nm) ?? 0), 0);
    const brute = [...all].sort((a, b) => sum(b) - sum(a) || b.notableNames.length - a.notableNames.length).slice(0, 3);
    const bnb = enumerateLegalAscendancyPaths(tree, name, { maxPoints: 8, notableScores: scores, topK: 3 });
    assert.deepEqual(bnb.map(p => p.score), brute.map(sum), name);
  }
  // Every emitted allocation is connected to the start and spends no wasted small passive.
  const sk = tree.ascendancies.get('Smith of Kitava')!;
  for (const p of enumerateLegalAscendancyPaths(tree, 'Smith of Kitava', { maxPoints: 8 }).slice(0, 200)) {
    const set = new Set(p.nodeIds);
    const seen = new Set([sk.start_node_id!]);
    const q = [sk.start_node_id!];
    while (q.length) for (const v of sk.adjacency.get(q.pop()!) ?? []) if (set.has(v) && !seen.has(v)) { seen.add(v); q.push(v); }
    assert.equal(seen.size, set.size);
  }
});

treeTest('connected small nodes start at the class start and skip ascendancy nodes', () => {
  const tree = loadPassiveTree(TREE);
  const nodes = connectedSmallNodes(tree, 'Witch', 60);
  assert.equal(nodes.length, 60);
  assert.equal(nodes[0], tree.class_start_by_name.get('Witch'));
  assert.equal(new Set(nodes).size, 60);
  for (const id of nodes) {
    const n = tree.nodes.get(id)!;
    assert.ok(!n.is_ascendancy && !n.is_keystone && !n.is_jewel_socket && !n.is_mastery);
  }
});

fullTest('template auto-selection follows class attributes and notable text', () => {
  const pick = (n: string) => autoSelectTemplate(inspectAscendancy(n, { blind: true, treeVersion: TREE }).primary!);
  assert.equal(pick('Infernalist').template, 'caster_es_crit');
  assert.equal(pick('Martial Artist').template, 'attack_eva_crit');
  assert.equal(pick('Warbringer').template, 'melee_armour_block');
  const gl = pick('Gemling Legionnaire');
  assert.equal(gl.template, 'caster_es_crit');
  assert.equal(gl.skillOverride, 'Arc');
  assert.equal(pick('Smith of Kitava').normalBodyArmour, true);
});

test('probe XML: escaped text, unique nodes, rune slots only when asked', () => {
  const xml = buildProbeXml({
    treeVersion: '0_5', className: 'Witch', ascendancyName: 'Infernalist', classId: 5, classInternalId: 1, ascendClassId: 1, ascendInternalId: 'Witch1',
    nodeIds: [1, 2, 2, 3], skillName: 'A "B" & C', items: [[1, 'Weapon 1', 'Rarity: RARE\nX <Y>\nAttuned Wand']], runeSlots: false,
  });
  assert.match(xml, /nodes="1,2,3"/);
  assert.match(xml, /nameSpec="A &quot;B&quot; &amp; C"/);
  assert.match(xml, /X &lt;Y&gt;/);
  assert.doesNotMatch(xml, /RuneSlot/);
  assert.match(xml, /<Input name="enemyIsBoss" string="Pinnacle"\/>/);
  assert.match(buildProbeXml({
    treeVersion: '0_5', className: 'Monk', ascendancyName: 'None', classId: 0, classInternalId: 10, ascendClassId: 0, ascendInternalId: '',
    nodeIds: [], skillName: 'Ice Strike', items: [], runeSlots: true,
  }), /<RuneSlot runeName="Greater Body Rune" slotName="Boots Rune #1"\/>/);
  assert.equal(safeRatio(3, 2), 1.5);
  assert.equal(safeRatio(5, 0), 1);
});

test('mana sustain from a day0_eval result', () => {
  const r: Day0EvalResult = {
    dps: 100, fullDps: 120, combinedDps: 100, ehp: 1, life: 1, energyShield: 0, physMaxHit: 1, fireMaxHit: 1, coldMaxHit: 1, lightningMaxHit: 1, chaosMaxHit: 1,
    critChance: 1, critMultiplier: 1, blockChance: 0, spirit: 0, manaCost: 30, manaPerSecondCost: 60, manaSustain: 50, manaPool: 500, totem: false,
  };
  assert.equal(probeStatsFromEval(r).manaSustainable, false);
  assert.equal(probeStatsFromEval({ ...r, manaSustain: 60 }).manaSustainable, true);
  assert.equal(probeStatsFromEval({ ...r, totem: true }).manaSustainable, true);
  assert.equal(probeStatsFromEval({ ...r, totem: true, manaPool: 10 }).manaSustainable, false);
  assert.equal(probeStatsFromEval(r).pobDps, 120);
  assert.equal(probeStatsFromEval({ ...r, fullDps: 0 }).pobDps, 100);
});

fullTest('Infernalist probe on a fake PoB: deltas, inflation, unmodelled tags, best 8-point combos', async () => {
  const { evaluate, xmls } = fakeEvaluate('Infernalist', {
    "Vassal of K'Tash": { dps: 1.309 },
    'Mastered Darkness': { dps: 2.5 },
    'Altered Flesh': { ehp: 1.2, physMaxHit: 1.1 },
  });
  const p = await probeAscendancy('Infernalist', { evaluate, bases: BASES, treeVersion: TREE });
  assert.equal(p.template, 'caster_es_crit');
  assert.equal(p.skill, 'Comet');
  assert.equal(p.ascendancyZh !== undefined, true);
  assert.match(xmls[0]!, /ascendClassName="None"/);
  assert.match(xmls[0]!, /ascendancyInternalId=""/);
  assert.equal(p.evaluations, xmls.length);
  const by = new Map(p.notableDeltas.map(d => [d.name, d]));
  assert.equal(by.get("Vassal of K'Tash")!.dpsMult, 1.309);
  assert.equal(by.get("Vassal of K'Tash")!.inflationWarning, null);
  const md = by.get('Mastered Darkness')!;
  assert.equal(md.dpsMult, 2.5);
  assert.ok(md.inflationWarning && md.inflationWarning.zh && md.inflationWarning.en.includes('2.50x'));
  assert.deepEqual(p.inflationWarnings.map(w => w.notable), ['Mastered Darkness']);
  assert.ok(by.get('Demonic Possession')!.unmodeledTags.some(t => t.tag === 'granted_skill_payload' && t.label.zh && t.label.en));
  assert.deepEqual(by.get("Vassal of K'Tash")!.unmodeledTags, []);
  assert.equal(by.get('Altered Flesh')!.ehpMult, 1.2);
  for (const d of p.notableDeltas) assert.ok(d.minPoints >= 1 && Number.isFinite(d.dpsMult));

  // DPS combo: inflated notable capped at 1.55x in the score, but the combo is evaluated for real.
  assert.ok(p.best8ptDps!.notables.some(n => n.name === 'Mastered Darkness'));
  assert.ok(p.best8ptDps!.notables.some(n => n.name === "Vassal of K'Tash"));
  assert.equal(p.best8ptDps!.dpsMult, Math.round(1.309 * 2.5 * 1000) / 1000);
  assert.ok(p.best8ptDps!.pointsSpent <= 8);
  assert.ok(p.best8ptEhp!.notables.some(n => n.name === 'Altered Flesh'));
  assert.equal(p.best8ptEhp!.ehpMult, 1.2);
  assert.equal(p.hcTailRisk.bestEhpMult, 1.2);
  assert.equal(p.baseline.dps, 1000);
});

fullTest('choice options and multiple bridges: the best option is kept and reused in the combo', async () => {
  const tree = loadPassiveTree(TREE);
  const asc = tree.ascendancies.get('Acolyte of Chayula')!;
  const [notable, opts] = [...asc.choice_options_by_notable][0]!;
  const target = opts[opts.length - 1]!;
  const { evaluate, xmls } = fakeEvaluate('Acolyte of Chayula', { [`${notable} [${target.name}]`]: { dps: 1.8 } });
  const p = await probeAscendancy('Acolyte of Chayula', { evaluate, bases: BASES, treeVersion: TREE });
  const d = p.notableDeltas.find(x => x.name === notable)!;
  assert.equal(d.choiceOption, target.name);
  assert.equal(d.dpsMult, 1.8);
  const ref = p.best8ptDps!.notables.find(n => n.name === notable)!;
  assert.equal(ref.choiceOption, target.name);
  assert.equal(p.best8ptDps!.dpsMult, 1.8);
  // Every option of the notable was tried (x every shortest path).
  const paths = allShortestPaths(tree, 'Acolyte of Chayula').get(notable)!.length;
  // 1.0 choice notables: the option is saved as a VariantOverride on the notable, not as a node.
  assert.ok(xmls.filter(x => opts.some(o => x.includes(`<VariantOverride nodeId="${o.variant_of}" effectId="${o.node_id}"/>`))).length >= paths * opts.length);
  // 1.0 Acolyte of Chayula no longer removes Spirit.
  assert.equal(p.hcTailRisk.zeroSpiritTax, false);
});

fullTest('item adaptation: rune sockets only for notables that unlock them', async () => {
  const { evaluate, xmls } = fakeEvaluate('Martial Artist', {});
  const p = await probeAscendancy('Martial Artist', { evaluate, bases: BASES, treeVersion: TREE });
  assert.equal(p.template, 'attack_eva_crit');
  assert.doesNotMatch(xmls[0]!, /RuneSlot/);
  const runic = loadPassiveTree(TREE).ascendancies.get('Martial Artist')!;
  const rmId = [...runic.nodes].find(([, v]) => v.name === 'Runic Meridians')![0];
  const withRm = xmls.filter(x => new RegExp(`[",]${rmId}[",]`).test(/nodes="[^"]*"/.exec(x)![0]));
  assert.ok(withRm.length >= 1);
  for (const x of withRm) assert.match(x, /RuneSlot/);
});

fullTest('HC tail-risk flags from ascendancy text (poe2brain test_day0)', async () => {
  const run = async (n: string) => (await probeAscendancy(n, { evaluate: fakeEvaluate(n, {}).evaluate, bases: BASES, treeVersion: TREE })).hcTailRisk;
  assert.equal((await run('Abyssal Lich')).bleedPoisonEsSafe, true);
  assert.equal((await run('Spirit Walker')).negativePassiveTax, false);
  assert.equal((await run('Ritualist')).negativePassiveTax, true);
  assert.equal((await run('Smith of Kitava')).normalChestLock, true);
});

fullTest('suite: input order, progress, failures, template override', async () => {
  const seen: string[] = [];
  const fakes = new Map(['Titan', 'Lich', 'Deadeye'].map(n => [n, fakeEvaluate(n, {}).evaluate]));
  let current = '';
  const evaluate = async (xml: string): Promise<ProbeStats> => {
    current = /ascendClassName="([^"]*)"/.exec(xml)![1]!;
    if (/className="Witch"/.test(xml)) throw new Error('engine fell over');
    return (fakes.get(current) ?? fakes.get('Titan')!)(xml);
  };
  const report = await runDay0Suite({
    evaluate, ascendancies: ['Titan', 'Lich', 'Deadeye'], bases: BASES, treeVersion: TREE, concurrency: 2,
    onProgress: p => seen.push(`${p.current}:${p.probe ? 'ok' : 'fail'}`),
  });
  assert.deepEqual(report.probes.map(p => p.ascendancy), ['Titan', 'Deadeye']);
  assert.deepEqual(report.failed, [{ ascendancy: 'Lich', error: 'engine fell over' }]);
  assert.equal(seen.length, 3);
  assert.equal(report.treeVersion, TREE);
  const over = await probeAscendancy('Titan', { evaluate: fakeEvaluate('Titan', {}).evaluate, bases: BASES, treeVersion: TREE, templateOverride: 'caster_es_crit' });
  assert.equal(over.template, 'caster_es_crit');
  assert.equal(over.skill, 'Comet');
  const ac = new AbortController();
  ac.abort();
  const none = await runDay0Suite({ evaluate, ascendancies: ['Titan'], bases: BASES, treeVersion: TREE, signal: ac.signal });
  assert.deepEqual(none.probes, []);
});

test('worker pool evaluate: one call per worker at a time, all results delivered, dead worker replaced', async () => {
  let active = 0, peak = 0, calls = 0;
  const mk = (name: string, dieAfter = Infinity) => {
    let n = 0;
    const w = {
      exited: false,
      async call(cmd: string, args: { xml: string }) {
        assert.equal(cmd, 'day0_eval');
        calls++;
        active++; peak = Math.max(peak, active);
        await new Promise(r => setTimeout(r, 2));
        active--;
        if (++n > dieAfter) { w.exited = true; throw new Error(`${name} died`); }
        return { dps: Number(args.xml), fullDps: 0, combinedDps: Number(args.xml), ehp: 1, life: 1, energyShield: 0, physMaxHit: 1, fireMaxHit: 1, coldMaxHit: 1,
          lightningMaxHit: 1, chaosMaxHit: 1, critChance: 0, critMultiplier: 1, blockChance: 0, spirit: 0, manaCost: 0, manaPerSecondCost: 0, manaSustain: 0, manaPool: 0, totem: false } satisfies Day0EvalResult;
      },
    };
    return w as unknown as PobWorker;
  };
  let respawned = 0;
  const evaluate = makeWorkerEvaluate([mk('a'), mk('b', 2)], { respawn: async () => { respawned++; return mk('c'); } });
  const res = await Promise.allSettled(Array.from({ length: 12 }, (_, i) => evaluate(String(i))));
  assert.ok(peak <= 2);
  assert.equal(res.filter(r => r.status === 'rejected').length, 1);
  res.forEach((r, i) => { if (r.status === 'fulfilled') assert.equal(r.value.dps, i); });
  assert.equal(respawned, 1);
  assert.equal(calls, 12);
});
