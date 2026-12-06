// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
// Cases ported from poe2brain tests/test_tablet.py, tests/test_relic_and_tree.py (relic part),
// tests/test_journeys_*.py, tests/test_benchmark.py and tests/test_knowledge_modular.py.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_RELIC_SLUGS,
  ALL_TABLET_SLUGS,
  buildReviveSchedule,
  buildWaystoneRegexPlan,
  compileMinimalStashRegex,
  compileTabletRegex,
  getRelicCatalog,
  inspectRelic,
  inspectTablet,
  KNOWN_HAZARDS,
  listRelicBases,
  packRelics,
  planRelics,
  planTablets,
  POE2_HONOUR_RESISTANCE_CAP,
  POE2_MAP_DEVICE_MAX_TABLET_SLOTS,
  POE2_STASH_REGEX_MAX_CHARS,
  POE2_ZAROKH_DOUBLE_UNIQUE_QUANT_BREAKPOINT,
  regexInner,
  RELIC_REGEX_PRESETS,
  renderRollEndpoints,
  resolveRelicGoal,
  resolveRelicSlug,
  resolveTabletGoal,
  resolveTabletSlug,
  runRelicTool,
  runTabletTool,
  splitMultiItemClipboard,
  TABLET_REGEX_PRESET_SPECS,
  TABLET_REGEX_PRESETS,
  VENDOR_REGEX_PRESETS,
  waystoneModFamilies,
  waystoneRevivesForModCount,
} from '../src/brain/regex/index.ts';
import type { Bilingual, CompiledStashRegex, RelicPackReport } from '../src/brain/regex/index.ts';

const CJK = /[一-鿿]/;
const approx = (a: number, b: number, tol: number, msg?: string): void => assert.ok(Math.abs(a - b) <= tol, msg ?? `${a} !~ ${b}`);
const assertBi = (b: Bilingual): void => {
  assert.ok(b.en.length > 0);
  assert.ok(CJK.test(b.zh), `zh text missing: ${b.zh}`);
};
const assertFits = (rx: CompiledStashRegex): void => {
  assert.equal(rx.charLength, rx.regex.length);
  assert.ok(rx.charLength <= POE2_STASH_REGEX_MAX_CHARS, rx.regex);
  assert.equal(rx.withinClientLimit, true);
};

// ------------------------------------------------------------------------------------------
// Waystone / presets
// ------------------------------------------------------------------------------------------

const J4_04_WAYSTONE_6MOD_T15 = `Item Class: Waystones
Rarity: Rare
Doomed Trail
Waystone (Tier 15)
--------
Waystone Tier: 15
Revives Available: 0 (augmented)
Pack Size: +24% (augmented)
Magic Monsters: +35% (augmented)
Rare Monsters: +70% (augmented)
Waystone Drop Chance: +185% (augmented)
Item Rarity: +42% (augmented)
--------
Item Level: 80
--------
18% increased Monster Damage
Monsters have 180% increased Critical Hit Chance
Monsters have +20% Critical Damage Bonus
Monster Damage Penetrates 12% Elemental Resistances
Players are periodically Cursed with Elemental Weakness
Players have 36% less Recovery Rate of Life and Energy Shield
Monsters have 85% increased Stun Buildup
`;

test('preset tables and revive schedule match poe2brain', () => {
  assert.equal(Object.keys(TABLET_REGEX_PRESETS).length, 7);
  assert.deepEqual(new Set(Object.keys(TABLET_REGEX_PRESETS)), new Set(Object.keys(TABLET_REGEX_PRESET_SPECS)));
  assert.equal(Object.keys(RELIC_REGEX_PRESETS).length, 3);
  assert.equal(Object.keys(VENDOR_REGEX_PRESETS).length, 5);
  assert.equal(Object.keys(KNOWN_HAZARDS).length, 20);
  for (const h of Object.values(KNOWN_HAZARDS)) { assertBi(h.reason); assertBi(h.label); }
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6].map(waystoneRevivesForModCount), [5, 5, 4, 3, 2, 1, 0]);
  const sched = buildReviveSchedule();
  assert.equal(sched.length, 7);
  assert.deepEqual(Object.fromEntries(sched.map(r => [r.modCount, r.revivesAvailable])), { 0: 5, 1: 5, 2: 4, 3: 3, 4: 2, 5: 1, 6: 0 });
  assertBi(sched[6]!.rarityHint);
  assertBi(sched[6]!.warning!);
});

test('minimal stash regex covers every group and honours the budget', () => {
  const rx = compileMinimalStashRegex('t', [['a', ['Monsters cannot be Leeched from']], ['b', ['Area has patches of Mana Siphoning Ground']]], ['Rarity: Rare', 'Monsters deal 5% of Damage as Extra Fire']);
  assertFits(rx);
  assert.equal(rx.falseNegatives, 0);
  assert.equal(rx.falsePositives, 0);
  const empty = compileMinimalStashRegex('t', [], [], { negate: true });
  assert.equal(empty.regex, '!".*"');
  assert.deepEqual(renderRollEndpoints('Monsters deal (5-9)% of Damage as Extra Fire'), ['Monsters deal 5% of Damage as Extra Fire', 'Monsters deal 9% of Damage as Extra Fire']);
});

test('journey 6: CI / Archmage / crit build gets brick, safe, juicing and tablet regexes under 50 chars', () => {
  const plan = buildWaystoneRegexPlan({
    stats: { Life: 1, EnergyShield: 7200, Mana: 5100, FireResist: 76, ColdResist: 76, LightningResist: 80, ChaosResist: 100 },
    context: { className: 'Sorceress', ascendancyName: 'Stormweaver', mainSkill: 'Spark', activeSkills: ['Spark', 'Archmage', 'Cast on Critical'] },
    avoidKeywords: ['Cannot Leech', 'less Recovery Rate', 'Elemental Weakness', 'Penetrates', 'Critical', 'Stun Buildup'],
    minWaystoneDropPct: 150,
    minPackSizePct: 20,
    waystoneItem: J4_04_WAYSTONE_6MOD_T15,
  });
  for (const a of ['ci', 'archmage_mom', 'crit']) assert.ok(plan.detectedArchetypes.includes(a), a);
  for (const rx of [plan.brickRegex, plan.safeRunnableRegex, plan.juicingRegex, plan.tabletRegex]) {
    assertFits(rx);
    assert.equal(rx.falseNegatives, 0, rx.purpose);
    assertBi(rx.usageNote);
  }
  assert.equal(plan.brickRegex.falsePositives, 0);
  assert.ok(plan.safeRunnableRegex.regex.startsWith('!"'));
  const brick = new RegExp(regexInner(plan.brickRegex.regex), 'i');
  const deadly = new Set(plan.hazards.flatMap(h => h.modTypes));
  assert.ok(deadly.size >= 6);
  const fam = waystoneModFamilies();
  for (const mt of deadly) for (const s of fam.get(mt)!.renderedSamples) assert.ok(brick.test(s), `false negative on ${mt}: ${s}`);
  assert.ok(brick.test('Monsters cannot be Leeched from'));
  for (const w of plan.atlasWarnings) assertBi(w);
  const ic = plan.itemCheck!;
  assert.equal(ic.isBrick, true);
  assert.equal(ic.revivesAvailable, 0);
  assert.equal(ic.waystoneTier, 15);
  assert.equal(ic.modCount, 6);
  assert.equal(ic.matchesBrickRegex, true);
  assert.equal(ic.matchesJuicingRegex, true);
  assert.ok(ic.brickModsHit.length >= 5);
  assertBi(ic.reviveWarning!);

  const extreme = buildWaystoneRegexPlan({
    stats: { life: 1400, energy_shield: 2800, evasion: 9000, crit_chance: 45 },
    context: { keystones: ['Acrobatics'], skills: ['Archmage', 'Comet'], isLeech: true },
    includeDangerous: true,
  });
  assert.ok(extreme.brickRegex.charLength <= POE2_STASH_REGEX_MAX_CHARS);
  assert.ok(extreme.safeRunnableRegex.charLength <= POE2_STASH_REGEX_MAX_CHARS);
  for (const a of ['archmage_mom', 'leech', 'crit', 'hybrid_es_life', 'evasion_block', 'cooldown']) assert.ok(extreme.detectedArchetypes.includes(a), a);
});

test('benchmark regressions: es_ci archetype, juicing >= thresholds', () => {
  const plan = buildWaystoneRegexPlan({ archetypes: ['es_ci'], minWaystoneDropPct: 120, minPackSizePct: 20 });
  assert.ok(plan.detectedArchetypes.includes('ci'));
  const mm = plan.hazards.find(h => h.hazardId === 'minus_max_resists')!;
  assert.ok(mm.reason.en.includes('12–32%'));
  assert.ok(mm.reason.zh.includes('12–32%'));
  const j = new RegExp(regexInner(plan.juicingRegex.regex), 'i');
  assert.equal(plan.juicingRegex.withinClientLimit, true);
  assert.ok(j.test('Waystone Drop Chance: +1000% (augmented)'));
  assert.ok(j.test('Pack Size: +100% (augmented)'));
  assert.ok(!j.test('Pack Size: +19% (augmented)'));
  const p125 = buildWaystoneRegexPlan({ archetypes: ['es_ci'], minWaystoneDropPct: 125 });
  const j125 = new RegExp(regexInner(p125.juicingRegex.regex), 'i');
  assert.ok(j125.test('Waystone Drop Chance: +125% (augmented)'));
  assert.ok(!j125.test('Waystone Drop Chance: +124% (augmented)'));
});

test('journey 11: vendor, Sekhema relic, tablet and custom stash regexes under 50 chars', () => {
  const plan = buildWaystoneRegexPlan({ archetypes: ['ci', 'archmage_mom'], tabletPreset: 'expedition_verisium', vendorPreset: 'campaign_caster', relicPreset: 'sekhema_quant_farm' });
  for (const rx of [plan.brickRegex, plan.safeRunnableRegex, plan.tabletRegex, plan.vendorRegex, plan.relicRegex]) {
    assert.ok(rx);
    assertFits(rx);
  }
  const p2 = buildWaystoneRegexPlan({ archetypes: ['ci'], vendorPreset: 'salvage_sockets', relicPreset: 'sekhema_starter', stashWantKeywords: ['movement speed', 'spirit', 'rarity of items'] });
  assertFits(p2.vendorRegex!);
  assertFits(p2.relicRegex!);
  assertFits(p2.customStashRegex!);
  assert.equal(p2.customStashRegex!.falseNegatives, 0);
  const p3 = buildWaystoneRegexPlan({ stashWantKeywords: ['movement speed'], stashAvoidKeywords: ['spirit'] });
  assert.ok(p3.customStashRegex!.charLength <= POE2_STASH_REGEX_MAX_CHARS);
});

test('preset validation lists valid presets', () => {
  for (const name of Object.keys(TABLET_REGEX_PRESETS)) assert.equal(buildWaystoneRegexPlan({ tabletPreset: name }).tabletRegex.withinClientLimit, true);
  assert.throws(() => buildWaystoneRegexPlan({ tabletPreset: 'expedition' }), /Valid presets:.*expedition_verisium/);
  assert.throws(() => buildWaystoneRegexPlan({ relicPreset: 'sekhema_safe' }), /Valid presets:.*sekhema_starter/);
  assert.throws(() => buildWaystoneRegexPlan({ vendorPreset: 'unknown_vendor_preset' }), /Valid presets:.*campaign_caster/);
  for (const p of Object.keys(RELIC_REGEX_PRESETS)) assert.ok(buildWaystoneRegexPlan({ relicPreset: p }).relicRegex!.regex);
  for (const p of Object.keys(VENDOR_REGEX_PRESETS)) assert.ok(buildWaystoneRegexPlan({ vendorPreset: p }).vendorRegex!.regex);
});

// ------------------------------------------------------------------------------------------
// Tablets
// ------------------------------------------------------------------------------------------

const BREACH_RARE_JACKPOT_CLIPBOARD = `Item Class: Tablet
Rarity: Rare
Planar Challenge
Breach Precursor Tablet
--------
Item Level: 82
--------
Adds an Otherworldy Breach to a Map
10 uses remaining
--------
7% increased Pack Size in Map
33% increased number of Rare Monsters
56% increased Quantity of Wombgifts found in Map
54% increased Quantity of Hiveblood found in Map
--------
Can be used in a personal Map Device to add modifiers to a Map.
`;

const BREACH_MAGIC_OPEN_SUFFIX_CLIPBOARD = `Item Class: Tablet
Rarity: Magic
Breeding Breach Tablet
--------
Item Level: 80
--------
Adds an Otherworldy Breach to a Map
10 uses remaining
--------
6% increased Pack Size in Map
`;

const BREACH_MAGIC_JUNK_CLIPBOARD = `Item Class: Tablet
Rarity: Magic
Bountiful Breach Tablet of the Exile
--------
Item Level: 80
--------
Adds an Otherworldy Breach to a Map
10 uses remaining
--------
28% increased Gold found in Map
80% increased chance to contain Rogue Exiles
`;

const DELIRIUM_CORRUPTED_ADVANCED_CLIPBOARD = `Item Class: Tablet
Rarity: Rare
Planar Challenge
Delirium Precursor Tablet
--------
Item Level: 84
--------
{ Implicit Modifier }
Adds a Mirror of Delirium to a Map
2 uses remaining
--------
{ Prefix Modifier "Breeding" }
7(5-7)% increased Pack Size in Map
{ Suffix Modifier "of the Simulacrum" (Tier: 1) }
28(15-30)% increased Stack size of Simulacrum Splinters found in Map
--------
Can be used in a personal Map Device to add modifiers to a Map.
--------
Corrupted
`;

const RITUAL_NORMAL_CLIPBOARD = `Item Class: Tablet
Rarity: Normal
Ritual Tablet
--------
Item Level: 80
--------
Adds Ritual Altars to a Map
10 uses remaining
`;

test('all 8 tablets resolve EN / Simplified / Traditional aliases', () => {
  const cases: Array<[string, string]> = [
    ['breach', 'Breach_Tablet'], ['裂隙', 'Breach_Tablet'], ['裂痕碑牌', 'Breach_Tablet'],
    ['delirium', 'Delirium_Tablet'], ['惊悸', 'Delirium_Tablet'], ['迷雾', 'Delirium_Tablet'], ['谵妄碑牌', 'Delirium_Tablet'], ['譫妄碑牌', 'Delirium_Tablet'],
    ['expedition', 'Expedition_Tablet'], ['探险', 'Expedition_Tablet'], ['炸坟', 'Expedition_Tablet'], ['探險碑牌', 'Expedition_Tablet'],
    ['ritual', 'Ritual_Tablet'], ['祭坛', 'Ritual_Tablet'], ['仪式', 'Ritual_Tablet'], ['祭祀碑牌', 'Ritual_Tablet'],
    ['irradiated', 'Irradiated_Tablet'], ['辐射', 'Irradiated_Tablet'], ['辐照碑牌', 'Irradiated_Tablet'], ['輻照碑牌', 'Irradiated_Tablet'],
    ['overseer', 'Overseer_Tablet'], ['首领', 'Overseer_Tablet'], ['监督者', 'Overseer_Tablet'], ['总督碑牌', 'Overseer_Tablet'], ['總督碑牌', 'Overseer_Tablet'],
    ['abyss', 'Abyss_Tablet'], ['深渊', 'Abyss_Tablet'], ['深淵碑牌', 'Abyss_Tablet'],
    ['temple', 'Temple_Tablet'], ['神庙', 'Temple_Tablet'], ['神廟碑牌', 'Temple_Tablet'],
  ];
  for (const [q, slug] of cases) assert.equal(resolveTabletSlug(q), slug, q);
});

test('inspect all 8 tablets: SQLite pools exclude corrupted mods and sum to 100%', () => {
  assert.equal(ALL_TABLET_SLUGS.length, 8);
  for (const slug of ALL_TABLET_SLUGS) {
    const r = inspectTablet({ tablet: slug });
    assert.equal(r.baseGroupSlug, slug);
    assert.equal(r.itemClass, 'TowerAugmentation');
    assert.equal(r.maxPrefixes, 2);
    assert.equal(r.maxSuffixes, 2);
    assert.equal(r.defaultUses, 10);
    assert.ok(r.prefixPoolCount === r.prefixes.length && r.prefixPoolCount > 0);
    assert.ok(r.suffixPoolCount === r.suffixes.length && r.suffixPoolCount > 0);
    assert.ok(r.excludedCorruptedModCount > 0);
    assert.ok(r.zhName && CJK.test(r.zhName));
    const all = [...r.prefixes, ...r.suffixes];
    for (const m of all) {
      assert.ok(m.affixSide === 'prefix' || m.affixSide === 'suffix');
      assert.ok(!m.modId.startsWith('CorruptionUpgradeJewel'));
      assert.ok(!m.statText.includes('Resistance'));
      assert.ok(m.valueTags.length);
      for (const ln of m.statText.split('\n')) assert.ok(!ln.startsWith('% '));
    }
    approx(r.prefixes.reduce((a, m) => a + m.rollProbabilityPct, 0), 100, 0.05);
    approx(r.suffixes.reduce((a, m) => a + m.rollProbabilityPct, 0), 100, 0.05);
    for (const n of r.mapDeviceNotes) assertBi(n);
  }
});

test('inspect tablet clipboard evaluations and verdicts', () => {
  const jackpot = inspectTablet({ itemText: BREACH_RARE_JACKPOT_CLIPBOARD });
  assert.equal(jackpot.baseGroupSlug, 'Breach_Tablet');
  const ev = jackpot.itemEvaluation!;
  assert.equal(ev.rarity, 'rare');
  assert.equal(ev.usesRemaining, 10);
  assert.equal(ev.corrupted, false);
  assert.equal(ev.canModify, true);
  assert.equal(ev.prefixCount, 2);
  assert.equal(ev.suffixCount, 2);
  assert.equal(ev.openPrefixSlots, 0);
  assert.equal(ev.openSuffixSlots, 0);
  assert.deepEqual(ev.unmatchedExplicitLines, []);
  assert.equal(ev.verdict, 'sell_high_value');
  assert.ok(ev.score >= 85, String(ev.score));
  assert.deepEqual(new Set(ev.matchedMods.filter(m => m.matched).map(m => m.modId)), new Set(['TowerPackSizeIncrease1', 'TowerRarePackIncrease1', 'TowerBreachWombgiftQuantity', 'TowerBreachHivebloodQuantity']));
  for (const b of [...ev.verdictReasons, ...ev.actionHints]) assertBi(b);

  const evM = inspectTablet({ itemText: BREACH_MAGIC_OPEN_SUFFIX_CLIPBOARD }).itemEvaluation!;
  assert.equal(evM.rarity, 'magic');
  assert.equal(evM.maxPrefixesForRarity, 1);
  assert.equal(evM.maxSuffixesForRarity, 1);
  assert.equal(evM.prefixCount, 1);
  assert.equal(evM.suffixCount, 0);
  assert.equal(evM.openPrefixSlots, 0);
  assert.equal(evM.openSuffixSlots, 1);
  assert.equal(evM.verdict, 'keep');
  assert.ok(evM.actionHints.some(h => h.en.includes('Augmentation')));

  const evJ = inspectTablet({ itemText: BREACH_MAGIC_JUNK_CLIPBOARD }).itemEvaluation!;
  assert.equal(evJ.verdict, 'reroll');
  assert.ok(evJ.score < 30);
  const hints = evJ.actionHints.map(h => h.en).join(' ');
  assert.ok(!hints.includes('Alteration'));
  assert.ok(hints.includes('Orb of Alchemy'));

  const corr = inspectTablet({ itemText: DELIRIUM_CORRUPTED_ADVANCED_CLIPBOARD });
  assert.equal(corr.baseGroupSlug, 'Delirium_Tablet');
  const evC = corr.itemEvaluation!;
  assert.equal(evC.corrupted, true);
  assert.equal(evC.canModify, false);
  assert.equal(evC.usesRemaining, 2);
  assert.equal(evC.verdict, 'keep');
  assert.ok(evC.actionHints.some(h => h.en.includes('Corrupted')));

  const norm = inspectTablet({ itemText: RITUAL_NORMAL_CLIPBOARD });
  assert.equal(norm.baseGroupSlug, 'Ritual_Tablet');
  const evN = norm.itemEvaluation!;
  assert.equal(evN.rarity, 'normal');
  assert.equal(evN.usesRemaining, 10);
  assert.deepEqual(evN.matchedMods, []);
  assert.deepEqual(evN.unmatchedExplicitLines, []);
  assert.equal(evN.verdict, 'reroll');

  const rareJunk = inspectTablet({ itemText: `Item Class: Tablet
Rarity: Rare
Dull Stone
Breach Precursor Tablet
--------
Item Level: 80
--------
Adds an Otherworldy Breach to a Map
10 uses remaining
--------
28% increased Gold found in Map
Map is inhabited by 1 additional Rogue Exiles
Map has 80% increased chance to contain Rogue Exiles
Map has 75% increased chance to contain Shrines
` }).itemEvaluation!;
  assert.equal(rareJunk.verdict, 'reroll');
  const rh = rareJunk.actionHints.map(h => h.en).join(' ');
  assert.ok(!rh.includes('Chaos-reroll'));
  assert.ok(rh.includes('swap 1 random mod with a Chaos Orb'));
});

test('inspect tablet argument handling and Magic suffix resolution', () => {
  const rep = inspectTablet({ tablet: 'breach', itemText: BREACH_RARE_JACKPOT_CLIPBOARD });
  assert.equal(rep.baseGroupSlug, 'Breach_Tablet');
  assert.ok(rep.itemEvaluation);
  assert.throws(() => inspectTablet({}), /Provide either/);
  assert.throws(() => inspectTablet({ tablet: 'not_a_real_tablet' }), /Unknown Precursor Tablet/);
  for (const n of ['Precursor Tablet of the Boss', 'Breeding Precursor Tablet of the Boss', 'Precursor Tablet of the Simulacrum']) assert.equal(resolveTabletSlug(n), 'Irradiated_Tablet', n);
  const irrad = inspectTablet({ itemText: 'Item Class: Tablet\nRarity: Magic\nPrecursor Tablet of the Boss\n--------\nItem Level: 79\n--------\n10 uses remaining\n' });
  assert.equal(irrad.baseGroupSlug, 'Irradiated_Tablet');
  assert.equal(resolveTabletSlug('Overseer Precursor Tablet of the Exile'), 'Overseer_Tablet');
});

test('plan tablets for every goal: exact SQLite odds and <=50-char regexes', () => {
  const goals: Array<[string, string]> = [
    ['breach', 'Breach_Tablet'], ['ritual', 'Ritual_Tablet'], ['boss_rush', 'Overseer_Tablet'], ['currency', 'Irradiated_Tablet'],
    ['expedition', 'Expedition_Tablet'], ['ssf', 'Expedition_Tablet'], ['delirium', 'Delirium_Tablet'], ['abyss', 'Abyss_Tablet'],
    ['temple', 'Temple_Tablet'], ['xp', 'Irradiated_Tablet'],
  ];
  for (const [goal, primary] of goals) {
    const plan = planTablets({ goal, slots: 3, budget: 'mid' });
    assert.equal(plan.goal, goal);
    assert.equal(plan.effectiveSlots, 3);
    assert.equal(plan.slots.length, 3);
    assert.equal(plan.slots[0]!.baseGroupSlug, primary);
    assertFits(plan.stashRegex);
    assert.equal(plan.stashRegex.falseNegatives, 0, goal);
    plan.slots.forEach((sp, i) => {
      assert.equal(sp.slot, i + 1);
      assert.ok(sp.targetPrefixes.length && sp.targetSuffixes.length);
      assertFits(sp.slotRegex);
      assert.equal(sp.slotRegex.falseNegatives, 0);
      assertBi(sp.role);
      const ins = inspectTablet({ tablet: sp.baseGroupSlug });
      const pBy = new Map(ins.prefixes.map(m => [m.modId, m]));
      const sBy = new Map(ins.suffixes.map(m => [m.modId, m]));
      for (const tp of sp.targetPrefixes) {
        assert.equal(tp.statText, pBy.get(tp.modId)!.statText);
        assert.equal(tp.rollProbabilityPct, Math.round(1e6 * tp.weight / ins.prefixTotalWeight) / 1e4);
      }
      for (const ts of sp.targetSuffixes) assert.equal(ts.statText, sBy.get(ts.modId)!.statText);
      const p = sp.targetPrefixes.reduce((a, m) => a + m.weight, 0) / ins.prefixTotalWeight;
      const s = sp.targetSuffixes.reduce((a, m) => a + m.weight, 0) / ins.suffixTotalWeight;
      approx(sp.anyTargetPrefixProbabilityPct, 100 * p, 1e-3);
      approx(sp.anyTargetSuffixProbabilityPct, 100 * s, 1e-3);
      approx(sp.combined1p1sProbabilityPct, 100 * p * s, 1e-3);
      approx(sp.expectedRolls1p1s!, 1 / (p * s), 0.02);
      assert.ok(sp.combined2p2sAtLeastOneEachPct > sp.combined1p1sProbabilityPct);
    });
    assert.ok(plan.mapDeviceNotes.some(n => n.en.includes('Map Device')));
    for (const n of [...plan.mapDeviceNotes, ...plan.atlasSynergyNotes]) assertBi(n);
  }
});

test('plan tablets: slot clamping, Chinese goals, budgets and avoided mechanics', () => {
  for (const n of [1, 2, 3]) {
    const p = planTablets({ goal: 'breach', slots: n });
    assert.equal(p.effectiveSlots, n);
    assert.equal(p.slots.length, n);
    assert.deepEqual(p.warnings, []);
  }
  const hi = planTablets({ goal: 'breach', slots: 5 });
  assert.equal(hi.requestedSlots, 5);
  assert.equal(hi.effectiveSlots, POE2_MAP_DEVICE_MAX_TABLET_SLOTS);
  assert.ok(hi.warnings.some(w => w.en.includes('clamped to 3')));
  const lo = planTablets({ goal: 'breach', slots: 0 });
  assert.equal(lo.effectiveSlots, 1);
  assert.ok(lo.warnings.some(w => w.en.includes('clamped to 1')));
  const zh: Array<[string, string]> = [
    ['通货', 'currency'], ['通貨', 'currency'], ['裂隙', 'breach'], ['迷雾', 'delirium'], ['探险', 'expedition'], ['祭坛', 'ritual'],
    ['打boss', 'boss_rush'], ['深渊', 'abyss'], ['神庙', 'temple'], ['升级', 'xp'], ['升級', 'xp'],
  ];
  for (const [q, g] of zh) assert.equal(resolveTabletGoal(q), g, q);
  const zp = planTablets({ goal: '祭坛', slots: 2, budget: 'juice' });
  assert.equal(zp.goal, 'ritual');
  assert.equal(zp.slots[0]!.targetRarity, 'Rare (2P+2S)');
  assert.ok(zp.atlasSynergyNotes.some(n => n.en.includes('Sacred Bloom')));
  const starter = planTablets({ goal: 'currency', slots: 3, budget: 'starter' });
  const juice = planTablets({ goal: 'currency', slots: 3, budget: 'juice' });
  assert.ok(starter.slots[0]!.combined1p1sProbabilityPct > juice.slots[0]!.combined1p1sProbabilityPct);
  const avoided = planTablets({ goal: 'currency', slots: 3, avoidMechanics: ['ritual', '裂隙'] });
  const slugs = new Set(avoided.slots.map(s => s.baseGroupSlug));
  assert.ok(!slugs.has('Ritual_Tablet') && !slugs.has('Breach_Tablet'));
  assert.equal(avoided.slots.length, 3);
  assert.ok(avoided.avoidedMechanics.includes('Ritual Tablet'));
  assert.ok(avoided.avoidedMechanics.includes('Breach Tablet'));
});

test('compile tablet regex: all 7 presets fit with 0 false negatives / positives', () => {
  for (const name of Object.keys(TABLET_REGEX_PRESET_SPECS)) {
    const r = compileTabletRegex({ preset: name });
    assert.equal(r.preset, name);
    assert.equal(r.withinClientLimit, true);
    assert.ok(r.charLength <= POE2_STASH_REGEX_MAX_CHARS);
    assert.equal(r.falseNegatives, 0, name);
    assert.equal(r.falsePositives, 0, name);
    assert.ok(r.matchedWantMods.length);
    assertBi(r.wantRegex.usageNote);
    const cre = new RegExp(regexInner(r.wantRegex.regex), 'i');
    for (const m of r.matchedWantMods) for (const s of renderRollEndpoints(m.statText)) assert.ok(cre.test(s), `${r.wantRegex.regex} missed ${s}`);
  }
});

test('compile tablet regex: custom EN / ZH want + avoid', () => {
  const en = compileTabletRegex({ tablets: ['breach'], want: ['Wombgifts', 'Hiveblood', 'Pack Size'], avoid: ['Gold', 'Rogue Exiles'] });
  assert.deepEqual(en.tablets, ['Breach Tablet']);
  assert.equal(en.withinClientLimit, true);
  assert.equal(en.wantRegex.falseNegatives, 0);
  assert.ok(en.avoidRegex!.regex.startsWith('!"'));
  assert.equal(en.avoidRegex!.falseNegatives, 0);
  assert.ok(en.matchedWantMods.length && en.matchedAvoidMods.length);
  const av = new RegExp(regexInner(en.avoidRegex!.regex), 'i');
  for (const m of en.matchedAvoidMods) assert.ok(av.test(renderRollEndpoints(m.statText)[0]));
  for (const m of en.matchedWantMods) assert.ok(!av.test(renderRollEndpoints(m.statText)[0]));
  assert.ok(en.combinedRegex);
  assert.equal(en.charLength, en.combinedRegex!.length);
  assert.ok(en.charLength > en.wantRegex.charLength);

  for (const [tab, want, avoid] of [['祭坛', ['预兆', '重掷'], ['金币', '流放者']], ['祭祀碑牌', ['預兆', '重擲'], ['金幣', '流放者']]] as const) {
    const zh = compileTabletRegex({ tablets: [tab], want, avoid });
    assert.deepEqual(zh.tablets, ['Ritual Tablet']);
    assert.equal(zh.withinClientLimit, true);
    assert.equal(zh.falseNegatives, 0);
    assert.ok(zh.combinedRegex && zh.combinedRegex.length <= POE2_STASH_REGEX_MAX_CHARS);
  }
  const all = compileTabletRegex({ want: ['Pack Size', 'Waystones'] });
  assert.equal(all.tablets.length, 8);
  assert.equal(all.withinClientLimit, true);
  assert.equal(all.falseNegatives, 0);

  const over = compileTabletRegex({ tablets: ['breach'], want: ['Wombgifts', 'Hiveblood', 'Pack Size'], avoid: ['Gold', 'Rogue Exiles'], maxChars: 30 });
  assert.equal(over.wantRegex.withinClientLimit, true);
  assert.equal(over.avoidRegex!.withinClientLimit, true);
  assert.equal(over.combinedRegex, null);
  assert.ok(over.charLength > 30);
  assert.equal(over.withinClientLimit, false);

  assert.throws(() => compileTabletRegex({ tablets: ['breach'], preset: 'ritual_nameless' }), /incompatible/);
  assert.throws(() => compileTabletRegex({ tablets: ['ritual'], preset: 'breach_juice' }), /incompatible/);
  assert.equal(compileTabletRegex({ tablets: ['breach', 'irradiated'], preset: 'breach_juice' }).preset, 'breach_juice');
});

test('runTabletTool dispatches plan / inspect / regex', () => {
  const plan = runTabletTool('plan', { goal: 'currency', slots: 3, budget: 'mid' });
  assert.equal(plan.mode, 'plan');
  assert.equal(plan.mode === 'plan' && plan.report.goal, 'currency');
  const ins = runTabletTool('inspect', { tablet: '裂隙', itemText: BREACH_RARE_JACKPOT_CLIPBOARD });
  assert.equal(ins.mode === 'inspect' && ins.report.itemEvaluation!.verdict, 'sell_high_value');
  const rx = runTabletTool('regex', { tablets: 'breach,ritual', want: 'Pack Size' });
  assert.equal(rx.mode === 'regex' && rx.report.withinClientLimit, true);
  const rx2 = runTabletTool('regex', { tablets: 'breach,irradiated', want: 'Pack Size,Waystones', avoid: 'Gold' });
  assert.ok(rx2.mode === 'regex');
  if (rx2.mode === 'regex') {
    assert.deepEqual(rx2.report.tablets, ['Breach Tablet', 'Irradiated Tablet']);
    assert.equal(rx2.report.withinClientLimit, true);
    assert.equal(rx2.report.falseNegatives, 0);
    assert.ok(rx2.report.avoidRegex);
  }
  assert.throws(() => runTabletTool('invalid' as never), /Unsupported tablet tool mode/);
});

// ------------------------------------------------------------------------------------------
// Relics
// ------------------------------------------------------------------------------------------

const EXPECTED_RELIC_DIMS: Record<string, [number, number, string]> = {
  Urn_Relic: [1, 2, 'small'], Seal_Relic: [2, 1, 'small'], Amphora_Relic: [1, 3, 'medium'], Tapestry_Relic: [3, 1, 'medium'],
  Vase_Relic: [1, 4, 'large'], Coffer_Relic: [2, 2, 'large'], Incense_Relic: [4, 1, 'large'],
};

const MULTI_RELIC_CLIPBOARD = `Item Class: Relics
Rarity: Magic
Plentiful Tapestry Relic of Merit
--------
Item Level: 80
--------
The Merchant has 1 additional Choices
+38(36-40)% to Honour Resistance
--------
Place this item on the Relic Altar at the start of the Trial of the Sekhemas.

Item Class: Relics
Rarity: Magic
Venerable Tapestry Relic of Merit
--------
Item Level: 79
--------
40% increased maximum Honour
+39% to Honour Resistance
--------
Place this item on the Relic Altar at the start of the Trial of the Sekhemas.

Rarity: Magic
Hasted Urn Relic of Investigation
--------
Item Level: 81
--------
9% increased Movement Speed
19% increased quantity of Relics dropped by Monsters

Rarity: Magic
Hasted Seal Relic of Investigation
--------
Item Level: 81
--------
8% increased Movement Speed
18% increased quantity of Relics dropped by Monsters
`;

function assertValid2d(r: RelicPackReport): void {
  const blocked = new Set(r.blockedCells.map(([x, y]) => `${x},${y}`));
  const occ = new Set<string>();
  for (const p of r.placed) {
    assert.ok(p.x >= 0 && p.y >= 0 && p.x + p.width <= r.cols && p.y + p.height <= r.rows);
    const exp: Array<[number, number]> = [];
    for (let dy = 0; dy < p.height; dy++) for (let dx = 0; dx < p.width; dx++) exp.push([p.x + dx, p.y + dy]);
    assert.deepEqual(p.cells, exp);
    for (const [x, y] of p.cells) {
      const k = `${x},${y}`;
      assert.ok(!blocked.has(k), `overlaps blocked ${k}`);
      assert.ok(!occ.has(k), `overlap at ${k}`);
      occ.add(k);
    }
  }
  assert.equal(r.cellsUsed, occ.size);
  assert.equal(r.cellsUsed + r.cellsFree + blocked.size, r.totalCells);
  assert.equal(r.gridPreview.length, r.rows);
  r.gridPreview.forEach((row, y) => {
    const toks = row.trim().split(/\s+/);
    assert.equal(toks.length, r.cols);
    toks.forEach((t, x) => {
      const k = `${x},${y}`;
      if (blocked.has(k)) assert.equal(t, '#');
      else if (occ.has(k)) assert.ok(t !== '.' && t !== '#');
      else assert.equal(t, '.');
    });
  });
  for (const n of r.notes) assertBi(n);
  for (const u of r.unplaced) assertBi(u.reason);
}

test('all 7 relic shapes and SQLite mod pools', () => {
  const bases = listRelicBases();
  assert.equal(bases.length, 7);
  assert.deepEqual(bases.map(b => b.baseGroupSlug), ALL_RELIC_SLUGS);
  for (const b of bases) {
    const [w, h, size] = EXPECTED_RELIC_DIMS[b.baseGroupSlug]!;
    assert.deepEqual([b.width, b.height], [w, h]);
    assert.equal(b.sizeClass, size);
    assert.equal(b.cellArea, w * h);
    assert.equal(b.canRotate, false);
    assert.ok(b.ddsFile.includes(`RelicBase${w}x${h}.dds`));
    assert.ok(b.zhName && b.zhName.endsWith('聖物'), String(b.zhName));
    const rep = inspectRelic(b.baseGroupSlug);
    assert.equal(rep.width, w);
    assert.equal(rep.height, h);
    assert.ok(rep.prefixFamilyCount > 0 && rep.suffixFamilyCount > 0);
    assert.ok(rep.excludedCorruptedModCount > 0);
    approx(rep.prefixes.reduce((a, f) => a + f.anyTierProbabilityPct, 0), 100, 0.1);
    approx(rep.suffixes.reduce((a, f) => a + f.anyTierProbabilityPct, 0), 100, 0.1);
    for (const n of rep.notes) assertBi(n);
  }
  const types = (r: ReturnType<typeof inspectRelic>, side: 'prefixes' | 'suffixes'): Set<string> => new Set(r[side].map(f => f.modType));
  assert.ok(types(inspectRelic('Urn Relic'), 'prefixes').has('SanctumMovementSpeed'));
  assert.ok(types(inspectRelic('Urn Relic'), 'suffixes').has('SanctumRelicQuantity'));
  assert.ok(types(inspectRelic('Tapestry Relic'), 'prefixes').has('SanctumMerchantExtraOptions'));
  assert.ok(types(inspectRelic('Tapestry Relic'), 'prefixes').has('SanctumBossIncreasedDamageTaken'));
  assert.ok(types(inspectRelic('Coffer Relic'), 'suffixes').has('SanctumMaximumHonourResistance'));
  assert.ok(types(inspectRelic('Coffer Relic'), 'suffixes').has('SanctumAvoidAfflictionChance'));
});

test('relic base and goal aliases (EN / ZH / dimensions)', () => {
  const cases: Array<[string, string]> = [
    ['urn', 'Urn_Relic'], ['古瓮圣物', 'Urn_Relic'], ['古甕聖物', 'Urn_Relic'], ['1x2', 'Urn_Relic'],
    ['seal', 'Seal_Relic'], ['草纸圣物', 'Seal_Relic'], ['2x1', 'Seal_Relic'],
    ['amphora', 'Amphora_Relic'], ['陶罐圣物', 'Amphora_Relic'], ['1x3', 'Amphora_Relic'],
    ['tapestry', 'Tapestry_Relic'], ['圣经圣物', 'Tapestry_Relic'], ['聖經聖物', 'Tapestry_Relic'], ['3x1', 'Tapestry_Relic'],
    ['vase', 'Vase_Relic'], ['器皿圣物', 'Vase_Relic'], ['1x4', 'Vase_Relic'],
    ['coffer', 'Coffer_Relic'], ['宝箱圣物', 'Coffer_Relic'], ['2x2', 'Coffer_Relic'],
    ['incense', 'Incense_Relic'], ['香炉圣物', 'Incense_Relic'], ['4x1', 'Incense_Relic'],
    ['Plentiful Tapestry Relic of Merit', 'Tapestry_Relic'],
  ];
  for (const [q, s] of cases) assert.equal(resolveRelicSlug(q), s, q);
  const goals: Array<[string, string]> = [
    ['honour_cap', 'honour_cap'], ['荣誉抗性', 'honour_cap'], ['榮譽抗性', 'honour_cap'], ['四升华', 'honour_cap'],
    ['刷圣物', 'quant_farm'], ['刷聖物', 'quant_farm'], ['速刷', 'speed_run'], ['打boss', 'boss_carry'], ['balanced', 'balanced'],
  ];
  for (const [q, g] of goals) assert.equal(resolveRelicGoal(q), g, q);
});

test('pack relics: no rotation, blocked cells', () => {
  const rep = packRelics({
    candidates: [{ name: 'Tall Vase', base: 'Vase Relic', monster_damage_pct: 30 }, { name: 'Wide Incense', base: 'Incense Relic', monster_damage_pct: 25 }],
    goal: 'boss_carry',
    altar: 'starter',
  });
  assertValid2d(rep);
  assert.equal(rep.cols, 4);
  assert.equal(rep.rows, 3);
  assert.deepEqual(rep.placed.map(p => p.relicBase), ['Incense Relic']);
  assert.deepEqual(rep.unplaced.map(u => u.relicBase), ['Vase Relic']);
  assert.ok(rep.unplaced[0]!.reason.en.toLowerCase().includes('non-rotatable'));

  const blocked = packRelics({
    candidates: [{ name: 'Wide Incense', base: 'Incense Relic', monsterDamagePct: 25 }, { name: 'Small Seal', base: 'Seal Relic', movementSpeedPct: 10 }],
    goal: 'speed_run',
    altar: 'starter',
    blockedCells: [[1, 0], [2, 0]],
  });
  assertValid2d(blocked);
  const inc = blocked.placed.find(p => p.relicBase === 'Incense Relic')!;
  assert.ok(inc.y === 1 || inc.y === 2);
});

test('pack relics: Honour Resistance cap stops redundant stacking', () => {
  const pureHr = [1, 2, 3, 4].map(i => ({ name: `HR Tapestry #${i}`, base: 'Tapestry Relic', honour_resistance: 38 }));
  const rep = packRelics({ candidates: pureHr, goal: 'honour_cap', altar: 'full' });
  assertValid2d(rep);
  assert.equal(rep.placed.length, 2);
  assert.equal(rep.unplaced.length, 2);
  assert.equal(rep.totals.honourResistanceRaw, 76);
  assert.equal(rep.totals.honourResistanceCapped, POE2_HONOUR_RESISTANCE_CAP);
  assert.equal(rep.totals.honourResistanceWasted, 1);
  assert.ok(rep.unplaced.every(u => u.reason.en.includes('75% cap')));

  const mixed = packRelics({
    candidates: [...pureHr, ...Array.from({ length: 9 }, (_, i) => ({ name: `Quant Urn #${i + 1}`, base: 'Urn Relic', relic_quantity_pct: 19, movement_speed_pct: 9 }))],
    goal: 'quant_farm',
    altar: 'full',
  });
  assertValid2d(mixed);
  assert.equal(mixed.placed.filter(p => p.relicBase === 'Tapestry Relic').length, 2);
  assert.equal(mixed.placed.filter(p => p.relicBase === 'Urn Relic').length, 9);
  assert.equal(mixed.cellsUsed, 24);
  assert.equal(mixed.totals.honourResistanceCapped, 75);
  assert.equal(mixed.totals.relicQuantityPct, 171);

  const raise = packRelics({
    candidates: [
      { name: 'HR Tapestry 1', base: 'Tapestry Relic', honour_resistance: 40 },
      { name: 'HR Tapestry 2', base: 'Tapestry Relic', honour_resistance: 40 },
      { name: 'Max HR Coffer', base: 'Coffer Relic', max_honour_res_bonus: 5 },
    ],
    goal: 'honour_cap',
    altar: 'full',
  });
  assertValid2d(raise);
  assert.equal(raise.totals.effectiveHonourResCap, 80);
  assert.equal(raise.totals.honourResistanceCapped, 80);
});

test('pack relics from a multi-item clipboard dump', () => {
  assert.equal(splitMultiItemClipboard(MULTI_RELIC_CLIPBOARD).length, 4);
  const rep = packRelics({ itemText: MULTI_RELIC_CLIPBOARD, goal: 'balanced', altar: 'full' });
  assertValid2d(rep);
  assert.equal(rep.placed.length, 4);
  assert.equal(rep.cellsUsed, 3 + 3 + 2 + 2);
  assert.equal(rep.totals.honourResistanceRaw, 77);
  assert.equal(rep.totals.honourResistanceCapped, 75);
  assert.equal(rep.totals.maxHonourPct, 40);
  assert.equal(rep.totals.merchantChoices, 1);
  assert.equal(rep.totals.movementSpeedPct, 17);
  assert.equal(rep.totals.relicQuantityPct, 37);
});

test('plan relics for every goal: full altar, cap, odds and verified regex', () => {
  for (const goal of ['honour_cap', 'quant_farm', 'boss_carry', 'speed_run', 'balanced']) {
    const rep = planRelics({ goal, altar: 'full' });
    const pa = rep.packedAltar;
    assertValid2d(pa);
    assert.equal(pa.exactOptimal, true);
    assert.equal(pa.cellsUsed, 24, goal);
    assert.equal(pa.totals.honourResistanceCapped, 75);
    assert.ok(rep.shapeOdds.length);
    for (const o of rep.shapeOdds) {
      assert.ok(o.prefixAnyTierProbabilityPct > 0 && o.prefixAnyTierProbabilityPct <= 100);
      assert.ok(o.suffixAnyTierProbabilityPct > 0 && o.suffixAnyTierProbabilityPct <= 100);
      assert.ok(o.combined1p1sAnyTierPct > 0 && o.combined1p1sAnyTierPct <= 100);
    }
    assertFits(rep.stashRegex);
    assert.equal(rep.stashRegex.falseNegatives, 0, goal);
    const cre = new RegExp(regexInner(rep.stashRegex.regex), 'i');
    let hits = 0;
    for (const p of pa.placed) for (const m of p.mods) if (cre.test(m)) hits++;
    assert.ok(hits >= pa.placed.length);
    for (const n of rep.sekhemaNotes) assertBi(n);
    if (goal === 'honour_cap') {
      assert.ok(pa.totals.maxHonourPct >= 150);
      assert.ok(pa.totals.merchantChoices >= 2);
    } else if (goal === 'quant_farm') {
      assert.ok(pa.totals.relicQuantityPct >= POE2_ZAROKH_DOUBLE_UNIQUE_QUANT_BREAKPOINT);
      assert.ok(pa.totals.merchantChoices >= 1);
      assert.ok(pa.totals.movementSpeedPct >= 50);
    } else if (goal === 'boss_carry') {
      assert.ok(pa.totals.bossDamagePct >= 100);
      assert.ok(pa.totals.movementSpeedPct > 0);
    }
  }
  assert.equal(Object.keys(getRelicCatalog()).length, 7);
});

test('runRelicTool dispatches plan / pack / inspect', () => {
  const plan = runRelicTool('plan', { goal: '刷圣物', altar: 'floor2' });
  assert.ok(plan.mode === 'plan');
  if (plan.mode === 'plan') {
    assert.equal(plan.report.goal, 'quant_farm');
    assert.equal(plan.report.cols, 4);
    assert.equal(plan.report.rows, 4);
    assertValid2d(plan.report.packedAltar);
  }
  const pack = runRelicTool('pack', { itemText: MULTI_RELIC_CLIPBOARD, altar: 'full' });
  assert.equal(pack.mode === 'pack' && pack.report.placed.length, 4);
  const ins = runRelicTool('inspect', { relic: '香炉圣物' });
  assert.ok(ins.mode === 'inspect');
  if (ins.mode === 'inspect') {
    assert.equal(ins.report.baseGroupSlug, 'Incense_Relic');
    assert.deepEqual([ins.report.width, ins.report.height], [4, 1]);
  }
  assert.throws(() => runRelicTool('invalid' as never), /Unsupported relic tool mode/);
});
