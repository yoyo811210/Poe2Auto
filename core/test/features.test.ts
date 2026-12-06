// Item check, mod pools, waystone check, build sets, levelling plan and gear advice (real PoB engine).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PobWorker } from '../src/worker.ts';

let w: PobWorker;
const SAMPLE = () => fs.readFileSync(fileURLToPath(new URL('../fixtures/sample-build.txt', import.meta.url)), 'utf8').trim();

before(async () => {
  w = new PobWorker({ engineDir: fileURLToPath(new URL('../../engine', import.meta.url)) });
  await w.ready;
});
after(async () => { await w.close(); });

type Slot = { slot: string; dps: number; ehp: number; life: number; checkChanges: Array<{ id: string; from: string; to: string }> };

test('item_evaluate tries a copied ring in both ring slots', async () => {
  const text = 'Item Class: Rings\nRarity: Rare\nDoom Loop\nRuby Ring\n--------\nRequires: Level 40\n--------\nItem Level: 75\n--------\n+25% to Fire Resistance (implicit)\n--------\n+80 to maximum Life\n+40% to Cold Resistance\nSome Unknown Line Here';
  const r = await w.call<{ slots: Slot[]; base: string; unsupported: string[]; levelReq: number }>('item_evaluate', { code: SAMPLE(), text });
  console.log(JSON.stringify(r).slice(0, 1500));
  assert.equal(r.base, 'Ruby Ring');
  assert.deepEqual(r.slots.map(s => s.slot).sort(), ['Ring 1', 'Ring 2']);
  assert.ok(r.unsupported.some(l => l.includes('Unknown')));
});

test('item_mods lists the mod pool of a base with values', async () => {
  type G = { group: string; type: string; tiers: Array<{ tier: number; level: number; lines: string[] }>; dpsPct?: number; ehpPct?: number };
  const r = await w.call<{ base: string; prefixes: G[]; suffixes: G[]; bases: Array<{ name: string }> }>('item_mods', { code: SAMPLE(), slot: 'Helmet', ilvl: 82 });
  console.log(r.base, r.bases.length, r.prefixes.length, r.suffixes.length, JSON.stringify(r.prefixes[0]).slice(0, 400));
  assert.ok(r.prefixes.length > 3 && r.suffixes.length > 3);
  assert.ok(r.prefixes.some(g => (g.ehpPct ?? 0) > 0));
});

test('map_check judges waystone mods against the build', async () => {
  const text = 'Item Class: Waystones\nRarity: Rare\nX\nWaystone (Tier 15)\n--------\nWaystone Tier: 15\n--------\nItem Level: 79\n--------\nMonsters deal 30% of Damage as Extra Chaos\n40% increased Monster Damage\nPlayers have 40% less Recovery Rate of Life and Energy Shield\nMonsters cannot be Leeched from\n25% more Monster Life\nSomething strange';
  const r = await w.call<{ mods: Array<{ line: string; level: string; reason?: string; applied?: boolean }>; verdict: string; afterChanges?: unknown[] }>('map_check', { code: SAMPLE(), text });
  console.log(JSON.stringify({ mods: r.mods, verdict: r.verdict, afterChanges: r.afterChanges }, null, 1));
  assert.equal(r.mods.length, 6);
  assert.ok(r.mods.find(m => m.line.includes('Extra Chaos'))!.level !== 'unknown');
  assert.equal(r.mods.find(m => m.line.includes('strange'))!.level, 'unknown');
});

test('build_sets and select_sets', async () => {
  const s = await w.call<{ itemSets: unknown[]; trees: unknown[] }>('build_sets', { code: SAMPLE() });
  assert.ok(s.itemSets.length >= 1 && s.trees.length >= 1);
  const r = await w.call<{ code: string }>('select_sets', { code: SAMPLE(), tree: 1 });
  assert.ok(r.code.length > 100);
});

test('leveling_plan orders the final tree by level', async () => {
  type Step = { level: number; points: number; cost: number; target?: { name: string } };
  const lib = JSON.parse(fs.readFileSync(fileURLToPath(new URL('../../shared/library/library.json', import.meta.url)), 'utf8'));
  const entry = lib.entries['boneshatter-titan'] as { code: string };
  const r = await w.call<{ steps: Step[]; gems: Array<{ name: string; availableAt: number }>; ascendancy: unknown[]; totalPoints: number; seconds: number }>('leveling_plan', { code: entry.code });
  console.log(r.seconds, r.totalPoints, r.steps.length, JSON.stringify(r.steps.slice(0, 3)).slice(0, 600), JSON.stringify(r.gems).slice(0, 400), JSON.stringify(r.ascendancy).slice(0, 300));
  assert.ok(r.steps.length > 3);
  for (let i = 1; i < r.steps.length; i++) assert.ok(r.steps[i].level >= r.steps[i - 1].level);
  assert.ok(r.gems.length > 0);
});

test('gear_advice suggests charms, flasks and jewel mods', async () => {
  const r = await w.call<{ charms: Array<{ name: string }>; flasks: Array<{ name: string }>; jewels: Array<{ lines: string[] }> }>('gear_advice', { code: SAMPLE() });
  console.log(JSON.stringify(r).slice(0, 1500));
  assert.ok(r.flasks.length > 0);
  assert.ok(r.jewels.length > 0);
});

test('jewel_ideas tries special unique jewels and leaves the build as it was', { timeout: 900_000 }, async () => {
  // A level 90 build (composed Arc Orb Stormweaver): enough points to give some back for a jewel.
  const code = fs.readFileSync(fileURLToPath(new URL('../fixtures/level90-arc-orb.txt', import.meta.url)), 'utf8').trim();
  type Idea = { name: string; variant?: string; notables?: string[]; socket: number; dpsPct: number; ehpPct: number; gain: number; added: string[]; removed: string[] };
  const keys = ['CombinedDPS', 'TotalEHP', 'Life'];
  const before = (await w.call<{ stats: Record<string, number> }>('load_code', { code, keys })).stats;
  const r = await w.call<{ ideas: Idea[] }>('jewel_ideas', { code }, { timeoutMs: 600_000 });
  console.log(JSON.stringify(r.ideas.map(i => [i.name, i.variant, i.notables, Math.round(i.gain)])));
  // Megalomaniac (three notables for the price of a socket) always helps.
  const mega = r.ideas.find(i => i.name === 'Megalomaniac');
  assert.ok(mega && mega.notables?.length === 3 && mega.gain > 0);
  for (const i of r.ideas) assert.ok(i.gain > 0.5 && i.socket > 0);
  // The jewels were tried in place: the loaded build is restored afterwards.
  const after = (await w.call<{ stats: Record<string, number> }>('stats', { keys })).stats;
  for (const k of keys) assert.ok(Math.abs((after[k] ?? 0) - (before[k] ?? 0)) < 0.01, `${k} ${before[k]} -> ${after[k]}`);
});
