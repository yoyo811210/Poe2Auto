// Integration tests against the real PoB engine (needs engine/setup.ps1 to have run).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PobWorker } from '../src/worker.ts';
import type {
  AnalyzeResult, BuildDiff, GuideData, PassiveUpgrade, PlanExport, PlanImport, UpgradeReport,
} from '../../shared/types.ts';
import { validatePlan } from '../src/buildPlan.ts';
import { tradeUrl } from '../src/trade.ts';
import { parseBuildLink, unsupportedBuildLink } from '../src/buildLinks.ts';
import { deflateSync, gunzipSync, inflateSync } from 'node:zlib';

type Summary = { info: { level: number }; stats: Record<string, number> };

const KEYS = ['TotalDPS', 'CombinedDPS', 'CritChance', 'CritMultiplier', 'Life', 'Mana',
  'FireResist', 'ColdResist', 'LightningResist', 'ChaosResist', 'TotalEHP'];

let w: PobWorker;
let code: string;

before(async () => {
  w = new PobWorker({ engineDir: fileURLToPath(new URL('../../engine', import.meta.url)) });
  await w.ready;
});
after(async () => { await w.close(); });

test('calc matches PoB spec expectations (crit multi 2 -> 2.25)', async () => {
  let r = await w.call<Summary>('new_build', { keys: KEYS });
  assert.equal(r.stats.CritMultiplier, 2);
  r = await w.call<Summary>('add_item', { keys: KEYS, text: 'New Item\nHeavy Bow\n25% increased Critical Damage Bonus\n+40 to maximum Life' });
  assert.equal(r.stats.CritMultiplier, 2.25);
});

test('level and skill produce damage', async () => {
  await w.call('set_level', { level: 90 });
  const r = await w.call<Summary>('add_skill', { text: 'Lightning Arrow 20/0  1', keys: KEYS });
  assert.equal(r.info.level, 90);
  assert.ok(r.stats.TotalDPS > 0, 'TotalDPS should be > 0');
});

test('build code round-trips with identical stats', async () => {
  const before = await w.call<Summary>('stats', { keys: KEYS });
  ({ code } = await w.call<{ code: string }>('export_code'));
  await w.call('new_build');
  const after = await w.call<Summary>('load_code', { code, keys: KEYS });
  assert.deepEqual(after.stats, before.stats);
});

test('analyze returns sidebar, breakdowns, sources and items', async () => {
  const r = await w.call<AnalyzeResult>('analyze', { code });
  assert.equal(r.info.level, 90);
  assert.equal(r.info.mainSkill, 'Lightning Arrow');
  assert.ok(r.overview.TotalDPS as number > 0);
  assert.ok(r.sidebar.some(row => 'value' in row && row.key === 'Life'), 'sidebar has Life row');
  assert.ok(r.breakdowns.Life?.lines.length > 0, 'Life breakdown');
  assert.ok(Object.keys(r.breakdowns).some(k => k.startsWith('MainHand.')), 'weapon breakdowns');
  const lifeSources = r.sources.Life ?? [];
  assert.ok(lifeSources.some(s => s.kind === 'Item' && s.value === 40), '+40 life from the bow');
  assert.ok(r.items.some(i => i.name.includes('Heavy Bow')));
});

test('unknown gems are flagged and warned about', async () => {
  await w.call('add_skill', { text: 'Lightning Arrow 20/0  1\nMade Up Support 1/0  1' });
  const { code: c } = await w.call<{ code: string }>('export_code');
  const r = await w.call<AnalyzeResult>('analyze', { code: c });
  const gems = r.info.skills.flatMap(s => s.gems);
  assert.equal(gems.find(g => g.name === 'Made Up Support')?.unknown, true);
  assert.equal(gems.find(g => g.name === 'Lightning Arrow')?.unknown, false);
  assert.ok(r.warnings.some(x => x.includes('Made Up Support')));
});

test('sample fixture build is valid and deals damage', async () => {
  const sample = fs.readFileSync(new URL('../fixtures/sample-build.txt', import.meta.url), 'utf8').trim();
  const r = await w.call<AnalyzeResult>('analyze', { code: sample });
  assert.ok((r.overview.TotalDPS as number) > 0, 'sample DPS > 0');
  assert.equal(r.items.length, 8, 'all sample items equipped');
  // The sample is an Early Access (0.x) build: its only unknown gem is Lightning Penetration, which
  // PoE2 1.0 merged into Elemental Penetration. It is flagged (renamedTo) with a warning, never a crash.
  const unknown = r.info.skills.flatMap(s => s.gems.filter(g => g.unknown));
  assert.deepEqual(unknown.map(g => [g.name, g.renamedTo]), [['Lightning Penetration', 'Elemental Penetration']]);
  assert.ok(r.warnings.some(x => /Lightning Penetration/.test(x) && /1\.0/.test(x)), 'removed-gem warning');
});

const POB_SRC = fileURLToPath(new URL('../../engine/PathOfBuilding-PoE2/src/', import.meta.url));
const SAMPLE = () => fs.readFileSync(new URL('../fixtures/sample-build.txt', import.meta.url), 'utf8').trim();

test('export_plan produces a valid .build plan with real game ids', async () => {
  const r = await w.call<PlanExport>('export_plan', { code: SAMPLE(), meta: { name: 'Test Plan', author: 'me' } });
  assert.deepEqual(validatePlan(r.plan), [], 'plan matches the official schema');
  assert.equal(r.plan.name, 'Test Plan');
  assert.equal(r.plan.author, 'me');

  // Every passive id must be a real tree stringId; every gem id a real gameId.
  const tree = fs.readFileSync(POB_SRC + 'TreeData/0_5/tree.lua', 'utf8');
  const gemsLua = fs.readFileSync(POB_SRC + 'Data/Gems.lua', 'utf8');
  const passiveIds = (r.plan.passives ?? []).map(p => typeof p === 'string' ? p : p.id);
  assert.ok(passiveIds.length >= 4, 'sample has allocated passives');
  for (const id of passiveIds) assert.ok(tree.includes(`stringId="${id}"`), `unknown passive id ${id}`);

  const skills = (r.plan.skills ?? []).map(s => (typeof s === 'string' ? { id: s } : s));
  const la = skills.find(s => s.id === 'Metadata/Items/Gems/SkillGemLightningArrow');
  assert.ok(la, 'Lightning Arrow exported');
  // The 0.x sample's third support (Lightning Penetration) no longer exists in 1.0, so it can't be exported.
  assert.equal(la.support_skills?.length, 2, 'Lightning Arrow keeps its two 1.0 supports');
  const gemIds = skills.flatMap(s => [s.id, ...(s.support_skills ?? []).map(x => (typeof x === 'string' ? x : x.id))]);
  for (const id of gemIds) assert.ok(gemsLua.includes(`gameId = "${id}"`), `unknown gem id ${id}`);
  assert.ok(!gemIds.some(id => id.includes('BowShot')), 'weapon-granted skills are not exported');

  const hinted = (r.plan.passives ?? []).filter(p => typeof p !== 'string' && p.additional_text);
  for (const p of hinted) {
    assert.match(typeof p === 'string' ? '' : p.additional_text!, /^<b>\{\+\d+ to (Strength|Dexterity|Intelligence)\}$/, 'attribute hint shows the stat');
  }

  const weapon = r.plan.inventory_slots?.find(s => s.inventory_id === 'Weapon1');
  assert.ok(weapon?.additional_text?.includes('Storm Song'), 'weapon hint names the item');
  assert.equal(r.counts.items, 8);
  assert.ok(r.warnings.some(x => x.includes('詞綴')), 'warns that item mods are not exported');
});

test('export_plan maps the ascendancy to its internal id', async () => {
  const { xml } = await w.call<{ xml: string }>('decode_code', { code: SAMPLE() });
  assert.match(xml, /ascendClassId="0"/);
  // PoB prefers ascendancyInternalId when loading; set both. Ranger ascendancy 1 = Deadeye = "Ranger1".
  let withAscend = xml.replace(/ascendClassId="0"/, 'ascendClassId="1"');
  withAscend = /ascendancyInternalId="[^"]*"/.test(withAscend)
    ? withAscend.replace(/ascendancyInternalId="[^"]*"/, 'ascendancyInternalId="Ranger1"')
    : withAscend.replace('<Spec ', '<Spec ascendancyInternalId="Ranger1" ');
  const r = await w.call<PlanExport>('export_plan', { xml: withAscend, meta: {} });
  assert.equal(r.plan.ascendancy, 'Ranger1');
  assert.match(r.plan.name, /^Deadeye /, 'default name uses the ascendancy');
  assert.ok(r.plan.name.length > 0, 'default name filled in');
  assert.deepEqual(validatePlan(r.plan), []);
});

const passiveIds = (p: PlanExport['plan']) => (p.passives ?? []).map(x => (typeof x === 'string' ? x : x.id)).sort();
const skillIds = (p: PlanExport['plan']) => (p.skills ?? []).map(s => (typeof s === 'string' ? s : s.id));

test('import_plan round-trips an exported plan (tree, gems, attributes)', async () => {
  const exported = await w.call<PlanExport>('export_plan', { code: SAMPLE(), meta: { name: 'RT' } });
  const imp = await w.call<PlanImport>('import_plan', { json: JSON.stringify(exported.plan) });
  assert.equal(imp.name, 'RT');
  assert.equal(imp.counts.passives, passiveIds(exported.plan).length);
  assert.equal(imp.counts.skills, 2);
  assert.equal(imp.targets.length, 8);
  assert.equal(imp.targets.find(t => t.inventoryId === 'Offhand1')?.slot, 'Weapon 2');
  assert.ok(imp.targets.find(t => t.slot === 'Weapon 1')?.text.startsWith('Storm Song'), 'markup stripped');
  assert.ok(imp.level > 1 && imp.level <= 100, 'level estimated from points');

  const again = await w.call<PlanExport>('export_plan', { code: imp.code, meta: {} });
  assert.deepEqual(passiveIds(again.plan), passiveIds(exported.plan), 'same passives');
  assert.deepEqual(skillIds(again.plan), skillIds(exported.plan), 'same skills');
  const attr = (p: PlanExport['plan']) => JSON.stringify((p.passives ?? []).filter(x => typeof x !== 'string' && x.additional_text));
  assert.equal(attr(again.plan), attr(exported.plan), 'same attribute choices');
  const la = again.plan.skills!.find(s => typeof s !== 'string' && s.id.endsWith('LightningArrow'));
  assert.equal(typeof la !== 'string' && la?.additional_text, 'Lv 20');
  assert.equal(typeof la !== 'string' && la?.support_skills?.length, 2);
});

test('import_plan onto a base build keeps its gear and reproduces its numbers', async () => {
  const original = await w.call<AnalyzeResult>('analyze', { code: SAMPLE() });
  const exported = await w.call<PlanExport>('export_plan', { code: SAMPLE(), meta: {} });
  const imp = await w.call<PlanImport>('import_plan', { json: JSON.stringify(exported.plan), baseCode: SAMPLE() });
  const r = await w.call<AnalyzeResult>('analyze', { code: imp.code });
  assert.equal(r.items.length, 8, 'gear kept');
  assert.equal(r.info.level, original.info.level, 'level kept');
  assert.ok(!imp.warnings.some(x => x.includes('不含裝備')), 'no missing-gear warning with a base');
  assert.equal(r.overview.Life, original.overview.Life);
  // A plan's passives are placed on the newest (1.0) tree, while this Early Access sample uses the 0.5
  // tree: the same nodes can differ slightly there, so the DPS only has to stay close.
  const dps = r.overview.TotalDPS as number, want = original.overview.TotalDPS as number;
  assert.ok(Math.abs(dps - want) / want < 0.05, `TotalDPS ${dps} vs ${want}`);
});

test('import_plan tolerates hand-written and external files', async () => {
  const exported = await w.call<PlanExport>('export_plan', { code: SAMPLE(), meta: {} });
  const ids = passiveIds(exported.plan);
  const plan = {
    version: 1,
    name: 'External',
    ascendancy: 'Ranger1',
    passives: [...ids, 'not_a_real_node'],
    skills: [
      { id: 'Metadata/Items/Gems/SkillGemLightningArrow', additional_text: '<b>{Level 18, 10% Quality}',
        support_skills: ['Metadata/Items/Gems/SupportGemElementalPenetration', 'Metadata/Items/Gems/NotAGem'] },
    ],
    inventory_slots: [{ inventory_id: 'Flask1', slot_x: 2, additional_text: '<rgb(255,0,0)>{Any charm}' }],
  };
  const imp = await w.call<PlanImport>('import_plan', { json: '﻿' + JSON.stringify(plan) });
  assert.ok(imp.warnings.some(x => x.includes('not_a_real_node')), 'unknown passive reported');
  assert.ok(imp.warnings.some(x => x.includes('NotAGem')), 'unknown gem reported');
  assert.deepEqual(imp.targets, [{ inventoryId: 'Flask1', slot: 'Charm 1', text: 'Any charm' }]);
  const r = await w.call<AnalyzeResult>('analyze', { code: imp.code });
  assert.equal(r.info.ascendancy, 'Deadeye');
  const gems = r.info.skills.flatMap(s => s.gems);
  const la = gems.find(g => g.name === 'Lightning Arrow');
  assert.equal(la?.level, 18);
  assert.equal(la?.quality, 10);
  assert.ok(gems.some(g => g.name === 'Elemental Penetration'), gems.map(g => g.name).join(','));
  await assert.rejects(w.call('import_plan', { json: '{not json' }), /JSON/);
  // Messages follow the request language; the next call without lang is Chinese again.
  const en = await w.call<PlanImport>('import_plan', { json: JSON.stringify(plan), lang: 'en' });
  assert.ok(en.warnings.some(x => /not in the current tree version/.test(x)), en.warnings.join(' | '));
  assert.ok(en.warnings.every(x => !/[一-鿿]/.test(x)), 'no Chinese in English warnings');
  await assert.rejects(w.call('import_plan', { json: '{not json', lang: 'en' }), /^Error: !Not a valid \.build file/);
  const zh = await w.call<PlanImport>('import_plan', { json: JSON.stringify(plan) });
  assert.ok(zh.warnings.some(x => x.includes('天賦樹版本')));
});

test('guide orders passives into takeable steps and lists skills and gear', async () => {
  const g = await w.call<Omit<GuideData, 'id' | 'title' | 'gearIsTarget'>>('guide', { code: SAMPLE() });
  const nodes = g.steps.flatMap(s => [...s.path, ...(s.target ? [s.target] : [])]);
  assert.equal(nodes.length, g.passiveCount, 'every passive appears exactly once');
  assert.equal(new Set(nodes.map(n => n.id)).size, nodes.length);
  assert.ok(g.steps.every(s => !s.disconnected), 'sample tree is connected');
  assert.ok(g.steps.some(s => s.target?.kind === 'notable'), 'notables are step targets');
  assert.ok(nodes.every(n => n.name && Array.isArray(n.stats)));
  assert.ok(nodes.some(n => n.kind === 'attribute' && n.stats.some(x => /to (Strength|Dexterity|Intelligence)/.test(x))));

  assert.equal(g.skills.length, 2);
  const la = g.skills.find(s => s.name === 'Lightning Arrow');
  assert.equal(la?.main, true);
  assert.equal(la?.level, 20);
  assert.equal(la?.supports.length, 3);
  assert.equal(g.gear.length, 8);
  assert.ok(g.gear.find(x => x.slot === 'Weapon 1')?.text.startsWith('Storm Song'));
});

test('upgrades ranks passives, stat weights and gear for the sample', async () => {
  const r = await w.call<UpgradeReport>('upgrades', { code: SAMPLE() });
  assert.ok(r.base.dps > 0 && r.base.ehp > 0);
  assert.ok(r.seconds < 10, `fast enough (${r.seconds}s)`);

  assert.ok(r.passives.length > 0, 'some nearby notables help');
  for (const p of r.passives) {
    assert.ok(p.cost >= 1 && p.cost <= 10, 'within the default distance');
    assert.ok(p.kind === 'notable' || p.kind === 'keystone');
  }
  const perPoint = (p: PassiveUpgrade) => (Math.max(p.dpsPct, 0) + Math.max(p.ehpPct, 0)) / p.cost;
  for (let i = 1; i < r.passives.length; i++) assert.ok(perPoint(r.passives[i - 1]) >= perPoint(r.passives[i]), 'sorted by value per point');

  const w30 = r.stats.find(s => s.mod === '30% increased Attack Damage');
  assert.ok(w30 && w30.dpsPct > 5, 'attack damage helps an attack build');
  assert.ok(!r.stats.some(s => s.mod === '30% increased Spell Damage'), 'spell damage does nothing for it');
  const life = r.stats.find(s => s.mod === '+60 to maximum Life');
  // +60 flat, scaled by the tree's increased Life; without the belt baseline it would include the whole belt.
  assert.ok(life && life.life >= 60 && life.life < 90, 'probe measures only the added mod');

  assert.equal(r.gear.length, 8);
  const weapon = r.gear.find(g => g.slot === 'Weapon 1');
  assert.ok(weapon && weapon.dpsPct > 50, 'the bow carries the damage');
});

test('compare lists what my build is missing against a target', async () => {
  const same = await w.call<BuildDiff>('compare', { code: SAMPLE(), targetCode: SAMPLE() });
  assert.equal(same.missingSteps.length, 0);
  assert.equal(same.extraPassives.length, 0);
  assert.equal(same.matchedPassives, same.targetPassives);
  assert.ok(same.skills.every(s => s.ok));

  // "Mine" = the sample's gear with an empty tree and Lightning Arrow missing a support.
  const exported = await w.call<PlanExport>('export_plan', { code: SAMPLE(), meta: {} });
  const plan = structuredClone(exported.plan);
  plan.passives = [];
  const la = plan.skills!.find(s => typeof s !== 'string' && s.id.endsWith('LightningArrow'));
  if (la && typeof la !== 'string') la.support_skills = la.support_skills!.slice(1);
  const mine = await w.call<PlanImport>('import_plan', { json: JSON.stringify(plan), baseCode: SAMPLE() });
  const d = await w.call<BuildDiff>('compare', { code: mine.code, targetCode: SAMPLE() });
  const nodes = d.missingSteps.flatMap(s => [...s.path, ...(s.target ? [s.target] : [])]);
  assert.equal(nodes.length, d.targetPassives, 'every target passive is missing');
  assert.equal(d.matchedPassives, 0);
  assert.ok(d.missingSteps.every(s => !s.disconnected), 'steps start from my class start');
  const laDiff = d.skills.find(s => s.name === 'Lightning Arrow');
  assert.equal(laDiff?.have, true);
  assert.equal(laDiff?.missingSupports.length, 1);
  assert.equal(laDiff?.ok, false);
  assert.ok(d.skills.find(s => s.name === 'Barrage')?.ok);
});

test('trade_query builds a weighted search for a slot and a name search for uniques', async () => {
  type TQ = { kind: string; query: any; category?: string; filterCount?: number; maxLevel?: number; mods: Array<{ id: string; text: string; weight: number }> };
  const r = await w.call<TQ>('trade_query', { code: SAMPLE(), slot: 'Helmet' });
  assert.equal(r.kind, 'weighted');
  assert.equal(r.category, 'armour.helmet');
  assert.equal(r.maxLevel, 90);
  const weights = r.query.stats[0];
  assert.equal(weights.type, 'weight');
  assert.ok(weights.filters.length >= 5 && weights.filters.length === r.filterCount);
  assert.ok(weights.filters.every((f: any) => /^(explicit|implicit|enchant|rune)\.stat_\d+$/.test(f.id) && f.value.weight > 0));
  assert.ok(r.mods.some(m => /Resistance/.test(m.text)), 'resists matter for the sample');
  assert.equal(r.query.filters.type_filters.filters.category.option, 'armour.helmet');
  const bow = await w.call<TQ>('trade_query', { slot: 'Weapon 1', focus: 'dps', levelCap: false });
  assert.equal(bow.category, 'weapon.bow');
  assert.equal(bow.maxLevel, undefined);
  assert.ok(bow.mods.some(m => /Lightning/.test(m.text)));
  const u = await w.call<TQ>('trade_query', { unique: "Death's Harp" });
  assert.deepEqual([u.kind, u.query.name, u.query.type], ['unique', "Death's Harp", 'Dualstring Bow']);
  await assert.rejects(w.call('trade_query', { slot: 'Nope' }), /Unknown gear slot|找不到裝備欄位/);

  // The link carries the query: base64url(gzip(json)) after the league.
  const url = tradeUrl('tw', '禁忌儀式', r.query);
  const m = /^https:\/\/pathofexile\.tw\/trade2\/search\/poe2\/([^/]+)\/([A-Za-z0-9_=-]+)$/.exec(url);
  assert.ok(m, url);
  assert.equal(decodeURIComponent(m[1]), '禁忌儀式');
  assert.deepEqual(JSON.parse(gunzipSync(Buffer.from(m[2].replace(/-/g, '+').replace(/_/g, '/'), 'base64')).toString()), r.query);
  assert.ok(tradeUrl('intl', 'Forbidden Rites', {}).startsWith('https://www.pathofexile.com/trade2/search/poe2/Forbidden%20Rites/'));
});

test('trade_evaluate scores trade listings in a slot (English and translated mod text)', async () => {
  type Ev = { results: Array<{ ok: boolean; dps?: number; dpsPct?: number; ehp?: number; ehpPct?: number; life?: number; error?: string }> };
  const life = { text: '+120 to maximum Life', id: 'explicit.stat_3299347043' };
  const r = await w.call<Ev>('trade_evaluate', {
    code: SAMPLE(), slot: 'Helmet', items: [
      { rarity: 'RARE', base: 'Grinning Mask', ilvl: 80, mods: { explicit: [life, { text: '+[Lightning|40]% to [Resistances|Lightning Resistance]' }] } },
      // Taiwan listing: Chinese text, English template from the stat id.
      { rarity: 'RARE', base: 'Grinning Mask', mods: { explicit: [{ text: '+120 最大生命', id: life.id }] } },
      { rarity: 'RARE', base: 'Not A Real Base', mods: {} },
    ], translate: false,
  });
  assert.equal(r.results.length, 3);
  assert.ok(r.results[0].ok && (r.results[0].life ?? 0) > 0, JSON.stringify(r.results[0]));
  assert.equal(r.results[2].ok, false);
  const tw = await w.call<Ev>('trade_evaluate', {
    slot: 'Helmet', translate: true, items: [{ rarity: 'RARE', base: 'Grinning Mask', mods: { explicit: [{ text: '+120 最大生命', id: life.id }] } }],
  });
  assert.ok(tw.results[0].ok && (tw.results[0].life ?? 0) > (r.results[1].life ?? 0), JSON.stringify([tw.results[0], r.results[1]]));
});

test('analyze reports damage per skill and the tree command returns layout once', async () => {
  const a = await w.call<AnalyzeResult>('analyze', { code: SAMPLE() });
  const la = a.info.skills.find(s => (s.label ?? '').includes('Lightning Arrow') || s.gems.some(g => g.name === 'Lightning Arrow'));
  assert.ok(la && (la.dps ?? 0) > 0, 'main attack has DPS');
  type Tree = { layoutKey: string; layout?: { nodes: unknown[]; edges: unknown[] }; alloc: number[] };
  const t1 = await w.call<Tree>('tree', { code: SAMPLE() });
  assert.ok(t1.layout && t1.layout.nodes.length > 1000 && t1.alloc.length > 10);
  const t2 = await w.call<Tree>('tree', { code: SAMPLE(), layoutKey: t1.layoutKey });
  assert.equal(t2.layout, undefined);
});

test('combat config changes the numbers and config_options reports the build values', async () => {
  const dps = (a: AnalyzeResult) => Number(a.overview.FullDPS) || Number(a.overview.CombinedDPS) || 0;
  const plain = await w.call<AnalyzeResult>('analyze', { code: SAMPLE() });
  const uber = await w.call<AnalyzeResult>('analyze', { code: SAMPLE(), config: { enemyIsBoss: 'Uber' } });
  assert.ok(dps(uber) < dps(plain), `uber boss lowers DPS (${dps(uber)} vs ${dps(plain)})`);
  const back = await w.call<AnalyzeResult>('analyze', { code: SAMPLE() });
  assert.equal(dps(back), dps(plain), 'config does not leak into the next request');
  const opts = await w.call<{ values: Record<string, unknown> }>('config_options', { code: SAMPLE() });
  assert.equal(typeof opts.values, 'object');
});

test('plan_passives picks reachable nodes that raise DPS and restores the build', async () => {
  type Plan = { steps: Array<{ id: number; cost: number; dpsPct: number }>; added: number[]; used: number; dpsPct: number };
  const before = await w.call<AnalyzeResult>('analyze', { code: SAMPLE() });
  const p = await w.call<Plan>('plan_passives', { code: SAMPLE(), points: 6, focus: 'dps' });
  assert.ok(p.steps.length > 0 && p.used <= 6 && p.used > 0, JSON.stringify(p));
  assert.ok(p.dpsPct > 0, 'plan raises DPS');
  assert.ok(p.steps.every(s => p.added.includes(s.id)), 'every picked node is in added');
  const after = await w.call<AnalyzeResult>('analyze', { code: SAMPLE() });
  assert.equal(after.info.passives, before.info.passives);
});

test('tree_edit allocates a planned node with its path, removes it again, and reports the stats', async () => {
  type Stats = Record<string, number>;
  type Edit = { code: string; alloc: number[]; before: Stats; after: Stats; skipped: number[] };
  const p = await w.call<{ steps: Array<{ id: number; cost: number }> }>('plan_passives', { code: SAMPLE(), points: 4, focus: 'dps' });
  const target = p.steps[0];
  assert.ok(target, 'planner found a node');
  const add = await w.call<Edit>('tree_edit', { code: SAMPLE(), toggle: [target.id] });
  assert.ok(add.alloc.includes(target.id), 'clicked node allocated');
  assert.deepEqual(add.skipped, []);
  assert.equal(add.after.points - add.before.points, target.cost, 'path cost spent');
  assert.ok(add.after.CombinedDPS > add.before.CombinedDPS, 'DPS rises');
  // The edited code carries the change; clicking the node again takes it (and only it) off.
  const back = await w.call<Edit>('tree_edit', { code: add.code, toggle: [target.id] });
  assert.ok(!back.alloc.includes(target.id));
  assert.equal(back.after.points, add.after.points - 1);
  assert.equal(back.before.CombinedDPS, add.after.CombinedDPS);
});

test('tree state lists jewels socketed in the passive tree with their mods', async () => {
  type Node = { id: number; x: number; y: number; kind: string; name: string };
  type State = { alloc: number[]; layout: { nodes: Node[] }; jewels?: Array<{ id: number; name: string; base?: string; mods?: string[] }> };
  const tree = await w.call<State>('tree', { code: SAMPLE() });
  assert.deepEqual(tree.jewels ?? [], [], 'sample has no jewels');
  // Allocate the jewel socket closest to the allocated nodes.
  const byId = new Map(tree.layout.nodes.map(n => [n.id, n]));
  const have = tree.alloc.map(id => byId.get(id)).filter((n): n is Node => !!n);
  const sockets = tree.layout.nodes.filter(n => n.kind === 'socket' && n.name === 'Jewel Socket')
    .map(s => ({ s, d: Math.min(...have.map(h => Math.hypot(h.x - s.x, h.y - s.y))) }))
    .sort((a, b) => a.d - b.d);
  const socket = sockets[0].s;
  const edit = await w.call<{ code: string; alloc: number[] }>('tree_edit', { code: SAMPLE(), toggle: [socket.id] });
  assert.ok(edit.alloc.includes(socket.id), 'socket allocated');
  // Put a jewel in it (PoB save XML: an <Item> plus a <Socket> in the tree spec).
  const xml = inflateSync(Buffer.from(edit.code.replace(/-/g, '+').replace(/_/g, '/'), 'base64')).toString()
    .replace(/(<Items[^>]*>)/, '$1\n<Item id="900">\nRarity: RARE\nGlyph Eye\nRuby\n+15% to Fire Resistance\n10% increased Attack Speed\n</Item>')
    .replace(/<Sockets\/>|<Sockets>/, m => `<Sockets><Socket nodeId="${socket.id}" itemId="900"/>${m === '<Sockets/>' ? '</Sockets>' : ''}`);
  const code = deflateSync(Buffer.from(xml)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_');
  const withJewel = await w.call<State>('tree', { code, layoutKey: 'x' });
  const jewel = withJewel.jewels?.find(j => j.id === socket.id);
  assert.ok(jewel, JSON.stringify(withJewel.jewels));
  assert.equal(jewel.base, 'Ruby');
  assert.ok(jewel.mods?.some(m => /Fire Resistance/.test(m)), JSON.stringify(jewel.mods));
});

test('support_suggestions measures current supports and finds better ones', async () => {
  type Rep = { base: number; supports: Array<{ name: string; pct: number }>; candidates: Array<{ name: string; pct: number }>; tried: number };
  const a = await w.call<AnalyzeResult>('analyze', { code: SAMPLE() });
  const r = await w.call<Rep>('support_suggestions', { code: SAMPLE(), group: a.info.mainSocketGroup, limit: 5 });
  assert.ok(r.base > 0 && r.tried > 10, JSON.stringify({ base: r.base, tried: r.tried }));
  assert.ok(r.supports.length > 0);
  assert.ok(r.candidates.length <= 5 && r.candidates.every(c => c.pct > 0));
  assert.ok(!r.candidates.some(c => r.supports.some(s => s.name === c.name)), 'no support suggested twice');
});

test('support_suggestions lists utility supports by what they change, not only DPS', async () => {
  type Change = { key: string; before: number; after: number; better: boolean };
  type Sug = { name: string; pct: number; changes?: Change[] | Record<string, never>; description?: string };
  type Rep = { candidates: Sug[]; utility?: Sug[]; supports: Array<{ name: string; changes?: Change[] }> };
  const a = await w.call<AnalyzeResult>('analyze', { code: SAMPLE() });
  const r = await w.call<Rep>('support_suggestions', { code: SAMPLE(), group: a.info.mainSocketGroup });
  const utility = r.utility ?? [];
  assert.ok(utility.length > 0, 'some supports improve something other than DPS');
  for (const u of utility) {
    assert.ok(u.pct < 0.1, `${u.name} is not a damage support`);
    assert.ok(Array.isArray(u.changes) && u.changes.some(c => c.better), `${u.name} improves a stat: ${JSON.stringify(u.changes)}`);
  }
  assert.ok([...r.candidates, ...utility].some(c => c.description), 'descriptions come from the gem data');
});

test('trade_evaluate lists the concrete stats an item changes and attribute shortfalls', async () => {
  type Change = { key: string; before: number; after: number; better: boolean };
  type Ev = { results: Array<{ ok: boolean; changes?: Change[]; attrShort?: [number, number] }> };
  const r = await w.call<Ev>('trade_evaluate', {
    code: SAMPLE(), slot: 'Helmet', items: [
      { rarity: 'RARE', base: 'Grinning Mask', mods: { explicit: [{ text: '+120 to maximum Life' }, { text: '+30% to Cold Resistance' }] } },
    ],
  });
  const e = r.results[0];
  assert.ok(e.ok && Array.isArray(e.changes), JSON.stringify(e));
  const life = e.changes.find(c => c.key === 'Life');
  assert.ok(life && life.after > life.before && life.better, JSON.stringify(e.changes));
  assert.ok(Array.isArray(e.attrShort) && e.attrShort.length === 2);
});

test('analyze reports the build archetype', async () => {
  const a = await w.call<AnalyzeResult & { archetype?: { tags: string[]; triggers: string[] } }>('analyze', { code: SAMPLE() });
  assert.ok(a.archetype && a.archetype.tags.includes('attack'), JSON.stringify(a.archetype));
  assert.ok(a.archetype.tags.some(t => ['life', 'es', 'hybrid'].includes(t)));
});

test('Cast on Critical: triggered spells count in Full DPS even when the build ticked nothing', async () => {
  await w.call('new_build', {});
  await w.call('set_level', { level: 90 });
  await w.call('add_item', { text: 'Rarity: RARE\nTest Wand\nWithered Wand\n+5 to Level of all Spell Skills\n200% increased Critical Hit Chance for Spells\n100% increased Spell Damage' });
  await w.call('add_skill', { text: 'Spark 20/0  1' });
  await w.call('add_skill', { text: 'Cast on Critical 20/0  1\nComet 20/0  1', main: false });
  const { code } = await w.call<{ code: string }>('export_code', {});
  type A = AnalyzeResult & { archetype: { tags: string[]; fullDps?: number; autoFullDps?: number; skills?: Array<{ name: string; dps: number }> } };
  const a = await w.call<A>('analyze', { code });
  assert.ok(a.archetype.tags.includes('coc'), JSON.stringify(a.archetype.tags));
  assert.ok(a.archetype.autoFullDps && a.archetype.fullDps, 'Full DPS switched on automatically');
  const comet = a.archetype.skills?.find(s => s.name === 'Comet');
  assert.ok(comet && comet.dps > 0, JSON.stringify(a.archetype.skills));
  assert.ok(Number(a.overview.FullDPS) > Number(a.overview.CombinedDPS), 'Full DPS includes the triggered Comet');
  const group = a.info.skills.find(g => g.gems.some(x => x.name === 'Comet'));
  assert.ok(group && (group.dps ?? 0) > 0 && (group as { triggered?: boolean }).triggered, 'the CoC group shows its triggered DPS');
  // Gear comparisons use Full DPS: more spell damage on the wand raises it.
  const up = await w.call<{ base: { dps: number; fullDps: boolean } }>('upgrades', { code });
  assert.ok(up.base.fullDps && Math.abs(up.base.dps - Number(a.overview.FullDPS)) < 1, JSON.stringify(up.base));
});

test('share links map to the raw code URL PoB itself uses', () => {
  assert.deepEqual(parseBuildLink('https://pobb.in/AbC-12_x'), { site: 'pobb.in', rawUrl: 'https://pobb.in/pob/AbC-12_x' });
  assert.equal(parseBuildLink('https://maxroll.gg/poe2/pob/abc123')?.rawUrl, 'https://maxroll.gg/poe2/api/pob/abc123');
  assert.equal(parseBuildLink(' https://pastebin.com/Xy12 ')?.rawUrl, 'https://pastebin.com/raw/Xy12');
  assert.equal(parseBuildLink('https://example.com/pob/1'), undefined);
  assert.equal(parseBuildLink('https://poe.ninja/poe2/pob/abc'), undefined);
  assert.equal(unsupportedBuildLink('https://poe.ninja/poe2/builds/x'), 'poe.ninja');
  assert.equal(parseBuildLink('https://poe2db.tw/pob/AbC123')?.rawUrl, 'https://poe2db.tw/pob/AbC123/raw');
  assert.equal(unsupportedBuildLink('https://poe2db.tw/pob/AbC123'), undefined);
  assert.equal(unsupportedBuildLink('https://poe2db.tw/tw/poe_build?name=X'), 'poe2db');
});

test('bad build code gives an error, worker survives', async () => {
  await assert.rejects(w.call('analyze', { code: 'not-a-real-build-code' }));
  const r = await w.call<{ pong: boolean }>('ping');
  assert.equal(r.pong, true);
});
