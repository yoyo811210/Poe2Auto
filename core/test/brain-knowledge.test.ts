// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
// Expected values ported from poe2brain tests/test_knowledge.py and tests/test_meta_ladder.py.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  explainMechanic, findSpectres, getLadderMeta, getSkillMechanics, inspectAscendancy, inspectAscendancyTool,
  inspectAugment, inspectBaseItem, inspectGem, inspectUnique, listAscendancies, listClasses, listQuestRewards,
  listTreeVersions, lookupKeywords, sanitizeFts5Query, searchKnowledge, searchRuneforge, SocketedItemTextRequired,
  toSimplified, toTraditional, translateZhQuery, localeCatalog, KnowledgeLookupError,
} from '../src/brain/knowledge/index.ts';
import { brainDataDir } from '../src/brain/db.ts';
import path from 'node:path';

const hasDb = fs.existsSync(path.join(brainDataDir(), 'poe2_0.5.5.sqlite'));
const hasTree = listTreeVersions().includes('0_5');
const dbTest = hasDb ? test : test.skip;
const treeTest = hasDb && hasTree ? test : test.skip;

const TRICKY = ['+5 to Level', '+5 lightning', '100% Chaos', 'block 75%', 'Chaos Inoculation', "Omen's", "Rakiata's Flow",
  'AND OR NOT NEAR () : * ^ - % "', "armor defense homogenizing scepter jeweler's", '', '   ', '+++---%%%:::()"\''];

dbTest('FTS5 special character safety (node:sqlite FTS5 + bm25)', () => {
  for (const q of TRICKY) {
    const res = searchKnowledge(q, null, 8);
    assert.ok(Array.isArray(res));
    if (/[A-Za-z0-9]/.test(q)) {
      assert.notEqual(sanitizeFts5Query(q), '', q);
      assert.ok(res.length > 0, `no hits for ${q}`);
    } else {
      assert.equal(sanitizeFts5Query(q), '');
      assert.deepEqual(res, []);
    }
  }
});

dbTest('search across categories and US/UK spelling', () => {
  assert.ok(searchKnowledge('+5 lightning', null, 8).some(r => r.title.includes('+5') && r.title.includes('Lightning')));
  assert.ok(searchKnowledge("Omen's", null, 8).some(r => r.title.includes('Omen')));
  assert.ok(searchKnowledge('homogenizing omen', null, 6).some(r => r.title.includes('Homogenising')));
  assert.ok(searchKnowledge('homogenising omen', null, 6).some(r => r.title.includes('Homogenising')));
  for (const [cat, q, kind] of [
    ['mechanic_fact', 'deflection', 'mechanic_fact'], ['keyword', 'Flammability', 'keyword'], ['gem', 'Spark', 'gem'],
    ['unique', 'Astramentis', 'unique'], ['base_item', 'Feathered Raiment', 'base_item'], ['augment', 'Iron Rune', 'augment'],
    ['crafting_lever', 'Omen of Whittling', 'crafting_lever'], ['runeforge_recipe', 'Runic Fork', 'runeforge_recipe'],
  ] as const) {
    const hits = searchKnowledge(q, cat, 5);
    assert.ok(hits.length, `${cat} ${q}`);
    assert.ok(hits.every(h => h.kind === kind), `${cat} ${q}`);
  }
});

dbTest('anti-hallucination mechanics explanations', () => {
  const conv = explainMechanic('Damage Conversion');
  const cf = conv.facts.find(f => f.slug === 'damage_conversion_two_step');
  assert.ok(cf);
  assert.ok(cf.poe2_live_rule.toLowerCase().includes('two-step'));
  assert.ok(cf.formula_expr !== null);
  assert.ok(conv.keywords.length);
  const block = explainMechanic('block 75% cap').facts.find(f => f.slug === 'passive_block_cap_50_and_active_block');
  assert.ok(block && block.poe2_live_rule.includes('50%') && block.poe1_trap.includes('75%'));
  assert.ok(explainMechanic('chaos damage energy shield bleed poison').facts.some(f => f.slug === 'energy_shield_chaos_2x_and_bleed_poison_bypass'));
  assert.ok(explainMechanic('Grim Feast').facts.some(f => f.slug === 'grim_feast_minion_revival_rework'));
  const sup = new Set(explainMechanic('support gem limit lineage').facts.map(f => f.slug));
  assert.ok(sup.has('support_gems_0_3_tiered_freedom') || sup.has('lineage_supports_endgame'));
  assert.ok(explainMechanic('Omen of Homogenising Exaltation').facts.some(f => f.slug === 'crafting_homogenising_and_recombinators_removed'));
  const lever = searchKnowledge('Omen of Homogenising Exaltation', 'crafting_lever');
  assert.ok(lever.length && lever[0]!.metadata['is_active_drop_in_patch'] === false && lever[0]!.summary.includes('REMOVED'));
  assert.ok(explainMechanic('CI').facts.some(f => f.slug === 'keystone_chaos_inoculation'));
  // Chinese topics (Simplified as in poe2brain, plus Traditional)
  assert.ok(explainMechanic('荣耀').facts.some(f => f.slug === 'glory_mechanic_and_pob2_limits'));
  assert.ok(explainMechanic('血法 Sanguimancy').facts.some(f => f.slug === 'blood_mage_free_sanguimancy_node'));
  assert.ok(explainMechanic('異靈之體').facts.some(f => f.slug === 'keystone_chaos_inoculation'));
  // compact mode, zh shape, glossary with Taiwan names
  const compact = explainMechanic('Grim Feast', 2, true);
  assert.deepEqual(compact.keywords, []);
  assert.deepEqual(compact.trap_warnings, []);
  const gf = compact.facts.find(f => f.slug === 'grim_feast_minion_revival_rework')!;
  assert.deepEqual(Object.keys(gf.zh).sort(), ['formula_expr', 'poe1_trap', 'poe2_live_rule', 'title']);
  assert.ok(gf.glossary.some(g => g.en === 'Grim Feast' && g.zh === '冷酷之宴'));
});

dbTest('inspect gem kinds, tiers and lineage', () => {
  const spark = inspectGem('Spark');
  assert.equal(spark.gem_kind, 'active');
  assert.ok(spark.tags.includes('spell') && spark.tags.includes('lightning'));
  assert.ok(spark.recommended_supports.length > 0);
  const grim = inspectGem('Grim Feast');
  assert.equal(grim.gem_kind, 'spirit');
  assert.ok(grim.tags.includes('minion'));
  assert.ok(grim.spirit_energy_rule !== null);
  assert.ok(grim.warning?.toUpperCase().includes('MINION'));
  const coc = inspectGem('Cast on Critical');
  assert.equal(coc.gem_kind, 'meta');
  assert.ok(coc.spirit_energy_rule?.includes('Energy'));
  const pierce = inspectGem('Pierce');
  assert.equal(pierce.gem_kind, 'support');
  assert.equal(pierce.support_tier, 1);
  assert.equal(pierce.max_copies_per_char, null);
  assert.deepEqual(pierce.tier_variants, ['Pierce I', 'Pierce II', 'Pierce III']);
  assert.ok(pierce.compatible_gems.length > 0);
  const rapid = inspectGem('Martial Tempo');
  assert.equal(rapid.name, 'Rapid Attacks I');
  assert.equal(rapid.resolved_from, 'Martial Tempo');
  const rakiata = inspectGem("Rakiata's Flow");
  assert.equal(rakiata.gem_kind, 'lineage_support');
  assert.equal(rakiata.max_copies_per_char, 1);
  assert.ok(rakiata.tags.includes('lineage'));
  // Chinese input + Taiwan display name
  const fb = inspectGem('火球');
  assert.equal(fb.name, 'Fireball');
  assert.equal(fb.zh, '火球');
  assert.throws(() => inspectGem('zzzz-not-a-gem'), KnowledgeLookupError);
});

dbTest('inspect base item: live, PoE1 trap, Expert prefix, mod tiers by ilvl', () => {
  const w82 = inspectBaseItem('Dueling Wand', 82);
  assert.equal(w82.found, true);
  assert.equal(w82.is_live_poe2, true);
  assert.equal(w82.poe2db_slug, 'Wands');
  assert.ok(w82.top_suffixes.some(m => m.stat_text.includes('+5 to Level')));
  assert.ok(w82.top_prefixes.every(m => m.display_tier === 1 && m.required_level <= 82));
  assert.ok(!inspectBaseItem('Dueling Wand', 75).top_suffixes.some(m => m.stat_text.includes('+5 to Level')));
  const reg = inspectBaseItem('Vaal Regalia');
  assert.equal(reg.found, false);
  assert.equal(reg.is_live_poe2, false);
  assert.equal(reg.is_poe1_base_trap, true);
  assert.ok(reg.warning?.includes('POE1 BASE TRAP'));
  assert.ok(reg.suggested_bases.includes('Feathered Raiment'));
  assert.ok(reg.top_prefixes.length > 0);
  const vise = inspectBaseItem('Stygian Vise');
  assert.equal(vise.is_poe1_base_trap, true);
  assert.equal(vise.poe2db_slug, 'Belts');
  const bow = inspectBaseItem('Expert Dualstring Bow');
  assert.equal(bow.is_stale_prefix_trap, true);
  assert.ok(bow.warning?.includes('Expert'));
  assert.ok(bow.suggested_bases.includes('Gemini Bow'));
  assert.ok(inspectBaseItem('Expert Hexblaster Wand').suggested_bases.includes('Dueling Wand'));
  const scour = inspectBaseItem('Orb of Scouring');
  assert.equal(scour.found, false);
  assert.equal(scour.poe2db_slug, null);
  assert.notEqual(scour.item_class, 'Ring');
  assert.deepEqual(scour.suggested_bases, []);
  const homog = inspectBaseItem('Omen of Homogenising Exaltation');
  assert.equal(homog.is_live_poe2, false);
  assert.ok(homog.warning);
});

dbTest('inspect unique, augment, runeforge', () => {
  const astra = inspectUnique('Astramentis');
  assert.equal(astra.base_type, 'Stellar Amulet');
  assert.equal(astra.item_class, 'Amulet');
  assert.equal(astra.is_live_poe2, true);
  assert.ok(astra.explicits.some(l => l.includes('Attributes')));
  const mb = inspectUnique('Mageblood');
  assert.equal(mb.has_variants, true);
  assert.ok(!mb.explicits.some(l => l.startsWith('Has Alt Variant') || l.startsWith('Selected Variant')));
  // Traditional (Taiwan) and mainland names resolve to the same unique; display name is Taiwan's.
  assert.equal(inspectUnique('魔血').name, 'Mageblood');
  assert.equal(inspectUnique('法师之血').name, 'Mageblood');
  assert.equal(mb.zh, '魔血');

  const iron = inspectAugment('Iron Rune').find(a => a.name === 'Iron Rune')!;
  assert.equal(iron.augment_type, 'Rune');
  assert.equal(iron.is_socket_bound, false);
  assert.equal(iron.can_overwrite_in_socket, true);
  assert.ok(Object.keys(iron.slot_effects).length && Object.keys(iron.shaman_bonded_effects).length);
  const core = inspectAugment("Atziri's Soul Core of Inoculation");
  assert.ok(core.length && core[0]!.is_socket_bound && !core[0]!.can_overwrite_in_socket && core[0]!.limit_count === 1);
  const idols = inspectAugment('Carved Cunning');
  assert.ok(idols.length && idols[0]!.augment_type === 'Idol' && idols[0]!.limit_id === 'AncientAugment' && idols[0]!.is_ancient_augment);
  for (const q of ['远古增幅', '遠古增幅']) {
    const anc = inspectAugment(q, 20);
    assert.equal(anc.length, 16);
    assert.ok(anc.every(a => a.is_ancient_augment && a.limit_id === 'AncientAugment'));
    assert.deepEqual(new Set(anc.map(a => a.augment_type)), new Set(['Abyssal Eye', 'Idol', 'Rune', 'Soul Core']));
  }
  const spl = inspectAugment('Ancient Rune of Splinters', 3);
  assert.ok(spl.length && spl[0]!.name === 'Ancient Rune of Splinters' && !spl[0]!.is_ancient_augment && spl[0]!.limit_id === null);

  const fork = searchRuneforge('Runic Fork');
  assert.ok(fork.length >= 3 && fork.every(r => r.output_item === 'Runemastered Runic Fork'));
  assert.ok(fork.some(r => r.result_implicits.some(i => i.includes('Projectiles'))));
  const rem = searchRuneforge('Adaptive Alloy');
  assert.ok(rem.length && rem[0]!.category === 'kalguuran_remnant_recipe' && rem[0]!.output_item !== 'Adaptive' && rem[0]!.rune_sequence_ids.length >= 3);
  assert.ok(searchRuneforge('Perfect Chaos Orb').some(r => r.category === 'kalguuran_remnant_recipe' && r.output_item.includes('Perfect Chaos Orb')));
});

dbTest('skill mechanics, spectres, quest rewards, keywords', () => {
  const fb = getSkillMechanics('Fireball')!;
  assert.equal(fb.skill_id, 'FireballPlayer');
  assert.equal(fb.cast_time, 1.2);
  assert.ok(fb.skill_types.includes('Spell'));
  const sp = findSpectres('Lightless Abomination', 3);
  assert.ok(sp.length && sp[0]!.kind === 'spectre' && sp[0]!.title === 'Lightless Abomination');
  assert.equal(sp[0]!.metadata['spectre_spirit'], 90);
  const act1 = listQuestRewards(1);
  assert.equal(act1[0]!.title, 'Act 1: Clearfell (Beira)');
  assert.ok(act1[0]!.summary.includes('+10% to Cold Resistance'));
  assert.equal(lookupKeywords('Stun', 1)[0]!.id, 'Stun');
  assert.ok(searchKnowledge('Clearfell', null, 5).some(r => r.kind === 'quest_reward'));
});

dbTest('Chinese: Traditional input, Traditional output', () => {
  // official Taiwan names resolve directly; Simplified too
  assert.equal(translateZhQuery('異靈之體'), 'Chaos Inoculation');
  assert.equal(translateZhQuery('异灵之体'), 'Chaos Inoculation');
  // slang written in Traditional still hits the (mostly Simplified) slang table
  assert.equal(translateZhQuery('寶石軍團'), 'Gemling Legionnaire');
  assert.equal(translateZhQuery('風暴編織者'), 'Stormweaver');
  assert.equal(toSimplified('冰緩、感電與點燃'), '冰缓、感电与点燃');
  assert.equal(toTraditional('混沌伤害无视能量护盾，必须先获得'), '混沌傷害無視能量護盾，必須先獲得');
  assert.equal(toTraditional('法师之血'), '魔血'); // mainland unique name -> Taiwan official name
  assert.equal(toTraditional('已是繁體'), '已是繁體');
  assert.ok(localeCatalog().s2t.size > 1300);
  // search with Traditional input + zh display field
  const ci = searchKnowledge('異靈之體', null, 5);
  assert.ok(ci.some(r => r.title === 'Chaos Inoculation' && r.zh === '異靈之體'));
  const kw = searchKnowledge('秘能波動', null, 3);
  assert.equal(kw[0]!.title, 'Arcane Surge');
  assert.equal(kw[0]!.zh, '秘能波動');
  assert.throws(() => searchKnowledge('6孔大雞腿'), SocketedItemTextRequired);
});

// PoE2 1.0 (TreeData/1_0): Duelist and Shadow joined, 27 ascendancies (was 8 classes / 23 in 0.5).
treeTest('classes and all 27 ascendancies', () => {
  const classes = listClasses();
  assert.deepEqual(new Set(classes.map(c => c.name)), new Set(['Ranger', 'Huntress', 'Warrior', 'Mercenary', 'Druid', 'Witch', 'Sorceress', 'Monk', 'Duelist', 'Shadow']));
  const ascs = listAscendancies();
  assert.equal(ascs.length, 27);
  for (const a of ascs) {
    // 1.0 Knight has 7 notables (two of them choice notables); every other ascendancy has 8+.
    assert.ok(a.notable_count >= 7, a.name);
    const d = inspectAscendancy(a.name).primary!;
    for (const n of d.notables) assert.ok(n.stats.length, `${a.name} -> ${n.name}`);
  }
  assert.equal(classes.find(c => c.name === 'Ranger')!.zh, '遊俠');
});

treeTest('abyssal lich overrides, multiple choice notables, aliases, traps', () => {
  const ab = inspectAscendancy('Abyssal Lich');
  assert.equal(ab.matched_kind, 'ascendancy');
  assert.equal(ab.class_name, 'Witch');
  assert.equal(ab.primary!.replaces_ascendancy, 'Lich');
  for (const n of ['Steward of Kulemak', 'Umbral Well', 'Unwilling Offering', 'Rupture the Flesh', 'Eternal Life']) assert.ok(ab.primary!.notable_names.includes(n), n);
  const gem = inspectAscendancy('Gemling Legionnaire').primary!;
  const imp = gem.notables.find(n => n.name === 'Implanted Gems')!;
  assert.equal(imp.is_multiple_choice, true);
  assert.deepEqual(new Set(imp.choice_options.map(o => o.name)), new Set(['Bolstering Implants', 'Motoric Implants', 'Neurological Implants']));
  const pf = inspectAscendancy('Pathfinder').primary!;
  assert.equal(pf.notables.find(n => n.name === 'Brew Concoction')!.choice_options.length, 5);
  assert.ok(pf.granted_skills.includes('Shattering Concoction'));

  const sorc = inspectAscendancy('Sorceress');
  assert.equal(sorc.matched_kind, 'class');
  assert.equal(sorc.primary, null);
  assert.deepEqual(sorc.ascendancies.map(a => a.name), ['Stormweaver', 'Chronomancer', 'Disciple of Varashta']);
  assert.deepEqual(listAscendancies('Witch').map(a => a.name), ['Infernalist', 'Blood Mage', 'Lich', 'Abyssal Lich']);
  assert.equal(inspectAscendancy('varashta').primary!.name, 'Disciple of Varashta');
  assert.equal(inspectAscendancy('gemling').primary!.name, 'Gemling Legionnaire');
  assert.equal(inspectAscendancy('stonefist').primary!.name, 'Martial Artist');
  assert.equal(inspectAscendancy('風暴編織者').primary!.name, 'Stormweaver');
  assert.deepEqual(listAscendancies('Duelist').map(a => a.name), ['Master at Arms', 'Knight']);
  assert.deepEqual(listAscendancies('Shadow').map(a => a.name), ['Assassin', 'Infiltrator']);
  assert.equal(inspectAscendancy('Assassin').primary!.class_name, 'Shadow');
  for (const trap of ['Necromancer', 'Scion', 'Marauder']) {
    assert.throws(() => inspectAscendancy(trap), (e: Error) => /PoE2|exist|playable/.test(e.message));
  }
});

treeTest('blind mode, prereq topology, granted skills and patch diff', () => {
  const blind = listAscendancies(null, { blind: true });
  assert.equal(blind.length, 27);
  assert.ok(blind.every(a => a.archetype_summary === ''));
  const gem = inspectAscendancy('Gemling Legionnaire', { blind: true }).primary!;
  assert.equal(gem.archetype_summary, '');
  assert.deepEqual(gem.meta_archetypes, []);
  const by = new Map(gem.notables.map(n => [n.name, n]));
  assert.deepEqual(by.get('Essence of Virtue')!.prereq_notables, []);
  assert.equal(by.get('Essence of Virtue')!.min_points, 2);
  assert.deepEqual(by.get('Advanced Thaumaturgy')!.prereq_notables, ['Essence of Virtue']);
  assert.deepEqual(by.get('Implanted Gems')!.prereq_notables, ['Essence of Virtue']);
  assert.equal(by.get('Implanted Gems')!.min_points, 4);
  const bm = new Map(inspectAscendancy('Blood Mage', { blind: true }).primary!.notables.map(n => [n.name, n]));
  assert.deepEqual(bm.get('Crimson Power')!.prereq_notables, ['Sanguimancy', 'Grasping Wounds']);

  if (listTreeVersions().includes('0_4')) {
    const gd = inspectAscendancy('Gemling Legionnaire', { blind: true, diffFrom: '0_4' }).primary!.patch_diff!;
    assert.equal(gd.is_new_in_patch, false);
    assert.ok(gd.added_notables.includes('Essence of Virtue'));
    assert.ok(gd.removed_notables.includes('Crystalline Potential'));
    assert.ok(gd.modified_notables.some(m => m.name === 'Advanced Thaumaturgy'));
    const md = inspectAscendancy('Martial Artist', { blind: true, diffFrom: '0.4' }).primary!.patch_diff!;
    assert.equal(md.is_new_in_patch, true);
    assert.ok(md.added_notables.length >= 8);
  }

  const gs = new Map(gem.granted_skill_details.map(g => [g.name, g]));
  assert.ok(gs.get('Virtuous Barrier')!.constant_stats.some(s => s.includes('gem_barrier_red_grants_maximum_life')));
  const v = new Map(inspectAscendancy('Disciple of Varashta', { blind: true }).primary!.granted_skill_details.map(g => [g.name, g]));
  assert.ok(Math.abs(v.get("Navira's Fracturing")!.base_effectiveness! - 14.25) < 1e-6);
  assert.ok(Math.abs(v.get("Kelari's Deception")!.base_effectiveness! - 5.01) <= 0.01);
  const ma = new Map(inspectAscendancy('Martial Artist', { blind: true }).primary!.granted_skill_details.map(g => [g.name, g]));
  assert.ok(Math.abs(ma.get('Hollow Focus')!.base_multiplier_l20! - 2.37) < 1e-6);
  assert.ok(ma.get('Hollow Form')!.constant_stats.some(s => s.includes('bonus_illusions_when_consuming_power_charge=2')));

  const list = inspectAscendancyTool({ classFilter: 'Witch' }) as { mode: string; count: number };
  assert.equal(list.mode, 'list');
  assert.equal(list.count, 4);
});

treeTest('search finds classes and ascendancies', () => {
  for (const [q, cls] of [['Gemling Legionnaire', 'Mercenary'], ['Martial Artist', 'Monk'], ['Disciple of Varashta', 'Sorceress'],
    ['Abyssal Lich', 'Witch'], ['Spirit Walker', 'Huntress'], ['Stormweaver', 'Sorceress']] as const) {
    const hits = searchKnowledge(q, null, 5);
    assert.equal(hits[0]!.kind, 'ascendancy', q);
    assert.equal(hits[0]!.title, q);
    assert.equal(hits[0]!.category, cls);
  }
  const notable = searchKnowledge('Way of the Stonefist', 'ascendancy', 5);
  assert.equal(notable[0]!.title, 'Martial Artist');
  const cls = searchKnowledge('Sorceress', 'class', 5);
  assert.equal(cls[0]!.kind, 'class');
  assert.deepEqual(new Set(cls[0]!.metadata['ascendancies'] as string[]), new Set(['Stormweaver', 'Chronomancer', 'Disciple of Varashta']));
});

treeTest('GGG ladder meta via injected http (no network)', async () => {
  const urls: string[] = [];
  const hcLadder = {
    total: 3,
    entries: [
      { rank: 1, dead: false, character: { name: 'VarashtaImmortal', class: 'Disciple of Varashta', level: 100, experience: 4250334444 }, account: { name: 'a' } },
      { rank: 2, dead: true, character: { name: 'DeepDiver', class: 'Gemling Legionnaire', level: 98, experience: 3000000000, depth: { default: 620, solo: 620 } } },
      { rank: 3, dead: false, character: { name: 'Plain', class: 'Warrior', level: 95, experience: 2000000000 } },
    ],
  };
  let calls = 0;
  const http = async (req: { url: string; bucket: 'ladder' }): Promise<unknown> => { calls++; urls.push(req.url); assert.equal(req.bucket, 'ladder'); return hcLadder; };
  const rep = await getLadderMeta({ http, league: 'HC Forbidden Rites', topN: 20 });
  assert.equal(urls[0], 'https://www.pathofexile.com/api/ladders/HC%20Forbidden%20Rites?realm=poe2&limit=20');
  assert.equal(rep.primary_mode.mode, 'hc_trade');
  assert.equal(rep.primary_mode.source, 'ggg_public_ladder');
  assert.equal(rep.primary_mode.level_100_count, 1);
  assert.equal(rep.primary_mode.dead_count, 1);
  assert.equal(rep.primary_mode.xp_leaders[0]!.character_name, 'VarashtaImmortal');
  assert.equal(rep.primary_mode.delve_leaders[0]!.delve_depth, 620);
  assert.equal(rep.primary_mode.ascendancy_shares[0]!.share_pct, 33.33);
  assert.equal(rep.ascendancy_rankings.length, 27);
  // 30 minute in-memory cache
  await getLadderMeta({ http, league: 'HC Forbidden Rites', topN: 20 });
  assert.equal(calls, 1);
  await getLadderMeta({ http, league: 'HC Forbidden Rites', topN: 20, forceRefresh: true });
  assert.equal(calls, 2);

  // legacy PoE1 ladder contamination is rejected
  const poe1 = { total: 15000, entries: [{ rank: 1, character: { name: 'Poe1Guy', level: 100, class: 'Scion' } }, { rank: 2, character: { name: 'Poe1Spin', level: 100, class: 'Slayer' } }] };
  const rej = await getLadderMeta({ http: async () => poe1, league: 'Standard', topN: 20, forceRefresh: true });
  assert.equal(rej.primary_mode.source, 'offline_empty');
  assert.ok(rej.source_notes.some(n => n.includes('Rejected legacy PoE1 ladder')));

  // network failure becomes a note, not a throw
  const down = await getLadderMeta({ http: async () => { throw new Error('offline'); }, league: 'SSF Nowhere', forceRefresh: true });
  assert.equal(down.primary_mode.mode, 'ssf');
  assert.ok(down.source_notes.some(n => n.includes('unreachable')));
});
