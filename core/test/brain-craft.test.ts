// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
// Cases ported from poe2brain tests/test_crafting.py, test_craft_advanced.py, test_craft_profit.py
// and test_ablate_and_auto_craft.py (expected values are poe2brain's).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CraftError, CraftProfitScanner, CraftingPlanner, CraftingState, RemovedLeverError, Rng, WEIGHTS_INFO, craftNext, craftOdds, craftOmens,
  craftPlan, craftRecipe, craftSweetspot, deriveAutoCraftTargets, exactThreeChoiceUnveilProb, listCraftingOmens, modFromEntry,
  recommendCraftNext, scanCraftProfit, sharedPoolEngine, solveSparseLinear, tarjanSccs,
} from '../src/brain/craft/index.ts';
import { rows } from '../src/brain/db.ts';
import type { CraftingMod, ModEntry, ParsedCraftItem } from '../src/brain/craft/index.ts';

const engine = sharedPoolEngine();
const planner = new CraftingPlanner(engine);
const approx = (a: number, b: number, tol = 1e-6, msg?: string): void => assert.ok(Math.abs(a - b) <= tol, msg ?? `${a} != ${b} (±${tol})`);
const ids = (s: ReadonlySet<string>): Set<string> => new Set(s);
const wandMod = (id: string): ModEntry => {
  const m = engine.getModTiers('Wands', 'normal').find(x => x.modId === id);
  assert.ok(m, id);
  return m;
};
const throwsMatch = (fn: () => unknown, re: RegExp | (new (...a: never[]) => Error)): void => {
  if (re instanceof RegExp) assert.throws(fn, (e: unknown) => e instanceof Error && re.test(e.message));
  else assert.throws(fn, re);
};

const wandItem = (lines: string[], extra: Partial<ParsedCraftItem> = {}): ParsedCraftItem => ({
  baseType: 'Attuned Wand', itemLevel: 82, rarity: 'rare',
  mods: lines.map(l => (l.endsWith(' (desecrated)') ? { rawText: l.replace(' (desecrated)', ''), desecrated: true } : { rawText: l })),
  ...extra,
});

// ------------------------------------------------------------------ pool / kernel (test_crafting.py)

test('wand spell damage tiers and community weights', () => {
  const tiers = engine.getModTiers('Wands', 'normal').filter(m => m.modType === 'WeaponSpellDamage').sort((a, b) => a.displayTier - b.displayTier);
  assert.equal(tiers.length, 8);
  const [t1, t8] = [tiers[0], tiers[7]];
  assert.equal(t1.displayTier, 1);
  assert.equal(t1.internalRankAsc, 8);
  assert.equal(t1.requiredLevel, 80);
  assert.equal(t1.weight, 50);
  assert.equal(t1.weightConfidence, 'verified_community');
  assert.equal(t8.displayTier, 8);
  assert.equal(t8.internalRankAsc, 1);
  assert.equal(t8.requiredLevel, 1);
  assert.ok(t8.weight > t1.weight);
  assert.equal(WEIGHTS_INFO.communityEstimated, true);
});

test('withered wand tag blocking and adds_tags pool shrinkage', () => {
  const attuned = engine.resolveBase('Attuned Wand');
  const withered = engine.resolveBase('Withered Wand');
  const lt = engine.resolveTarget('Wands', 'GlobalLightningSpellGemsLevelWeapon5', 82);
  const ch = engine.resolveTarget('Wands', 'GlobalChaosSpellGemsLevelWeapon5', 82);
  const fire = engine.resolveTarget('Wands', 'FireDamagePrefixOnWeapon8', 82);
  const spell = engine.resolveTarget('Wands', 'SpellDamageOnWeapon8_', 82);
  const w = new CraftingState({ base: withered, ilvl: 82, rarity: 'rare' });
  assert.equal(engine.evaluateAction(w, lt.matchingModIds, 'Exalted Orb').hitProbability, 0);
  assert.ok(engine.evaluateAction(w, ch.matchingModIds, 'Exalted Orb').hitProbability > 0);
  const a = new CraftingState({ base: attuned, ilvl: 82, rarity: 'rare' });
  const sin = ['Omen of Sinistral Exaltation'];
  assert.ok(engine.evaluateAction(a, fire.matchingModIds, 'Exalted Orb', sin).hitProbability > 0);
  const spellBefore = engine.evaluateAction(a, spell.matchingModIds, 'Exalted Orb', sin).hitProbability;
  const ltEntry = lt.matchingEntries[0];
  assert.ok(ltEntry.addsTags.includes('no_fire_spell_mods'));
  a.mods.push(modFromEntry(ltEntry));
  assert.equal(engine.evaluateAction(a, fire.matchingModIds, 'Exalted Orb', sin).hitProbability, 0);
  assert.ok(engine.evaluateAction(a, spell.matchingModIds, 'Exalted Orb', sin).hitProbability > spellBefore);
});

test('tiered basic orb floors and Gnawed Jawbone ilvl cap', () => {
  const attuned = engine.resolveBase('Attuned Wand');
  const n = new CraftingState({ base: attuned, ilvl: 82, rarity: 'normal' });
  const t1 = engine.resolveTarget('Wands', 'SpellDamageOnWeapon8_', 82).matchingModIds;
  const pB = engine.evaluateAction(n, t1, 'Orb of Transmutation').hitProbability;
  const pG = engine.evaluateAction(n, t1, 'Greater Orb of Transmutation').hitProbability;
  const pP = engine.evaluateAction(n, t1, 'Perfect Orb of Transmutation').hitProbability;
  assert.ok(pB > 0 && pB < pG && pG < pP);
  assert.equal(engine.evaluateAction(n, new Set(['IncreasedMana1']), 'Perfect Orb of Transmutation').hitProbability, 0);
  const r = new CraftingState({ base: attuned, ilvl: 82, rarity: 'rare' });
  throwsMatch(() => engine.evaluateAction(r, t1, 'Gnawed Jawbone'), /max item level 64/);
});

test('whittling removes the lowest-level mod, ties split evenly', () => {
  const attuned = engine.resolveBase('Attuned Wand');
  const lt = engine.resolveTarget('Wands', 'GlobalLightningSpellGemsLevelWeapon5', 82).matchingEntries[0];
  const sp = engine.resolveTarget('Wands', 'SpellDamageOnWeapon8_', 82).matchingEntries[0];
  const cast = engine.resolveTarget('Wands', 'IncreasedCastSpeed', 82).matchingModIds;
  const st = new CraftingState({ base: attuned, ilvl: 82, rarity: 'rare', mods: [modFromEntry(lt), modFromEntry(sp), modFromEntry(wandMod('Intelligence1'))] });
  const prot = new Set([lt.modId, sp.modId]);
  approx(engine.evaluateAction(st, cast, 'Chaos Orb', null, prot).collateralRemoveProbability, 2 / 3);
  const wh = engine.evaluateAction(st, cast, 'Chaos Orb', ['Omen of Whittling'], prot);
  assert.equal(wh.collateralRemoveProbability, 0);
  assert.ok(wh.hitProbability > 0);
  st.mods.push(modFromEntry(wandMod('IncreasedMana1')));
  approx(engine.evaluateAction(st, cast, 'Chaos Orb', ['Omen of Whittling'], new Set([lt.modId, sp.modId, 'IncreasedMana1'])).collateralRemoveProbability, 0.5);
});

test('perfect essence crystallisation and Essence of the Abyss', () => {
  const attuned = engine.resolveBase('Attuned Wand');
  const sp = engine.resolveTarget('Wands', 'SpellDamageOnWeapon8_', 82).matchingEntries[0];
  const st = new CraftingState({ base: attuned, ilvl: 82, rarity: 'rare', mods: [modFromEntry(sp), modFromEntry(wandMod('IncreasedMana11')), modFromEntry(wandMod('Intelligence1'))] });
  const prot = new Set([sp.modId, 'IncreasedMana11']);
  const forcedId = engine.resolveLever('Perfect Essence of Sorcery').forcedMods['Wands'];
  assert.ok(forcedId);
  approx(engine.evaluateAction(st, new Set([forcedId]), 'Perfect Essence of Sorcery', null, prot).collateralRemoveProbability, 2 / 3);
  const dex = engine.evaluateAction(st, new Set([forcedId]), 'Perfect Essence of Sorcery', ['Omen of Dextral Crystallisation'], prot);
  assert.equal(dex.collateralRemoveProbability, 0);
  assert.equal(dex.hitProbability, 1);
  const mark = engine.evaluateAction(st, new Set(['MarkOfTheAbyssalLord']), 'Essence of the Abyss', ['Omen of Dextral Crystallisation'], prot);
  assert.equal(mark.hitProbability, 1);
  assert.equal(mark.collateralRemoveProbability, 0);
});

test('desecration 3-choice unveil, Abyssal Echoes and Omen of Light', () => {
  const attuned = engine.resolveBase('Attuned Wand');
  const am = engine.getModTiers('Wands', 'desecrated').filter(m => m.bossTag === 'amanamu');
  assert.ok(am.length >= 3);
  const target = new Set([am[0].modId]);
  const p3 = exactThreeChoiceUnveilProb(am.map(m => [m, 1000] as const), target);
  approx(p3, Math.min(1, 3 / am.length));
  const st = new CraftingState({ base: attuned, ilvl: 82, rarity: 'rare' });
  approx(engine.evaluateAction(st, target, 'Ancient Jawbone', ['Omen of the Liege']).hitProbability, p3);
  approx(engine.evaluateAction(st, target, 'Ancient Jawbone', ['Omen of the Liege', 'Omen of Abyssal Echoes']).hitProbability, 1 - (1 - p3) ** 2);
  const sp = engine.resolveTarget('Wands', 'SpellDamageOnWeapon8_', 82).matchingEntries[0];
  st.mods.push(modFromEntry(sp), modFromEntry(am[1], { isDesecrated: true }));
  assert.equal(engine.evaluateAction(st, target, 'Ancient Jawbone').hitProbability, 0);
  const light = engine.evaluateAction(st, new Set(), 'Orb of Annulment', ['Omen of Light'], new Set([sp.modId]));
  assert.equal(light.hitProbability, 1);
  assert.equal(light.collateralRemoveProbability, 0);
});

test('fracturing orb odds and removed / PoE1 lever guard', () => {
  const attuned = engine.resolveBase('Attuned Wand');
  const m4 = [
    modFromEntry(engine.resolveTarget('Wands', 'SpellDamageOnWeapon8_', 82).matchingEntries[0]),
    modFromEntry(wandMod('IncreasedMana11')), modFromEntry(wandMod('Intelligence8')), modFromEntry(wandMod('IncreasedCastSpeed7')),
  ];
  const s3 = new CraftingState({ base: attuned, ilvl: 82, rarity: 'rare', mods: m4.slice(0, 3) });
  const s4 = new CraftingState({ base: attuned, ilvl: 82, rarity: 'rare', mods: m4 });
  assert.equal(engine.evaluateAction(s3, new Set([m4[0].modId]), 'Fracturing Orb').hitProbability, 0);
  approx(engine.evaluateAction(s4, new Set([m4[0].modId]), 'Fracturing Orb').hitProbability, 0.25);
  for (const name of ['Omen of Homogenising Exaltation', 'Omen of Homogenising Coronation', 'Omen of Recombination', 'Recombinator']) {
    assert.throws(() => engine.resolveLever(name), RemovedLeverError);
    assert.throws(() => planner.evaluateStep('Attuned Wand', 82, ['T1 Spell Damage'], { lever: name }), RemovedLeverError);
  }
  for (const name of ['Orb of Scouring', 'Orb of Alteration', 'Orb of Fusing', 'Chromatic Orb', 'Fossil', 'Resonator', 'Harvest', 'Eldritch', 'Crafting Bench']) {
    assert.throws(() => engine.resolveLever(name), RemovedLeverError);
  }
  assert.equal(engine.resolveLever('Altered Collarbone').name, 'Altered Collarbone');
  // Bilingual error text
  try {
    engine.resolveLever('Orb of Scouring');
  } catch (e) {
    assert.ok(e instanceof CraftError && e.text.zh.length > 0 && e.text.en.length > 0);
  }
});

test('anti-zero price guard and end-to-end plan_craft', () => {
  throwsMatch(() => planner.evaluateStep('Attuned Wand', 82, ['T2 Spell Damage'], {
    lever: 'Perfect Orb of Transmutation', prices: {}, useFallbackPrices: false,
  }), /refusing to price unknown currencies at 0/);
  const plan = planner.planCraft('Attuned Wand', 82, ['T2 Spell Damage', 'T2 Increased Cast Speed'], {
    prices: { 'Exalted Orb': 1, 'Divine Orb': 450 }, baseCostEx: 2, buyPriceEx: 500, nSims: 1500, seed: 123,
  });
  assert.equal(plan.baseType, 'Attuned Wand');
  assert.ok(plan.expectedCostExalted > 2);
  assert.ok(plan.expectedCostDivine !== null && plan.expectedCostDivine > 0);
  assert.ok(plan.p50CostExalted <= plan.p80CostExalted && plan.p80CostExalted <= plan.p95CostExalted);
  assert.ok(plan.policySteps.length >= 2);
  assert.ok(plan.candidateActions.length >= 1);
  assert.ok(plan.tradeVsCraft !== null && ['craft', 'buy', 'tie'].includes(plan.tradeVsCraft.recommendation));
  assert.ok(plan.tradeVsCraft.rationale.zh.includes('崇高石'));
  assert.ok(plan.policySteps[0].whenState.zh.length > 0 && plan.policySteps[0].recommendedAction.zh.length > 0);
  assert.equal(plan.weights.communityEstimated, true);

  const mid: ParsedCraftItem = {
    rarity: 'rare', baseType: 'Attuned Wand', itemLevel: 82, mods: [
      { rawText: '(105-119)% increased Spell Damage', fractured: true, affixSide: 'prefix', displayTier: 1 },
      { rawText: '+(5-8) to Intelligence', affixSide: 'suffix', displayTier: 8 },
    ],
  };
  const midPlan = planner.planCraft('Attuned Wand', 82, ['SpellDamageOnWeapon8_', 'T2 Increased Cast Speed'], { startingState: mid, buyPriceEx: 10, nSims: 800, seed: 99 });
  assert.ok(midPlan.expectedCostExalted > 0);
  assert.ok(midPlan.tradeVsCraft !== null);
});

test('cross-pool target resolution and league-price plans', () => {
  assert.ok(engine.resolveTarget('Boots_int', '60% increased effect of Socketed Augment Items', 80).matchingModIds.has('EssenceLocalRuneAndSoulCoreEffect1'));
  const staff = engine.resolveTarget('Staves', '+5 to Level of all Spell Skills', 81).matchingModIds;
  assert.ok(staff.has('GlobalSpellGemsLevelTwoHandWeapon4') && staff.has('EssenceSpellSkillLevel2H1'));
  assert.ok(engine.resolveTarget('Wands', 'T2 Increased Cast Speed', 82).matchingModIds.has('AlloyCastSpeedDamageAsExtraColdHybridOneHand1'));
  const t1 = engine.resolveTarget('Wands', 'T1 Spell Damage', 82).matchingModIds;
  assert.ok(t1.has('SpellDamageOnWeapon8_') && !t1.has('SpellDamageOnWeapon6'));

  const league = {
    'Exalted Orb': 1, 'Divine Orb': 450, 'Chaos Orb': 36, 'Perfect Orb of Transmutation': 13.5, 'Greater Orb of Transmutation': 2.5,
    'Orb of Transmutation': 2.2, 'Omen of Sinistral Erasure': 9500, 'Omen of Dextral Erasure': 6450, 'Fracturing Orb': 3600,
    'Greater Chaos Orb': 123, 'Perfect Essence of Sorcery': 56, 'Omen of Sinistral Crystallisation': 110,
  };
  assert.ok(planner.planCraft('Galvanic Wand', 81, ['GlobalLightningSpellGemsLevelWeapon5'], { prices: league, baseCostEx: 5, nSims: 1200, seed: 42 }).expectedCostExalted < 2500);
  const staffPlan = planner.planCraft('Paralysing Staff', 81, ['+5 to Level of all Spell Skills', 'T3 Cast Speed'], { prices: league, baseCostEx: 10, nSims: 1000, seed: 42 });
  assert.ok(staffPlan.expectedCostExalted < 2500);
  assert.ok(staffPlan.policySteps.some(s => s.recommendedAction.en.includes('Perfect Essence of Sorcery')));
  const three = ['+5 to Level of all Lightning Spell Skills', 'T1 Spell Damage', 'T1 Cast Speed'];
  const t0 = performance.now();
  assert.ok(planner.planCraft('Attuned Wand', 82, three, { prices: league, baseCostEx: 0, nSims: 800, seed: 42 }).expectedCostExalted < 250000);
  const ref = planner.planCraft('Attuned Wand', 82, three, { baseCostEx: 5, nSims: 800, seed: 42 });
  console.log(`[timing] two 3-target wand plans: ${(performance.now() - t0).toFixed(0)} ms`);
  assert.ok(ref.policySteps.some(s => s.recommendedAction.en === 'Fracturing Orb'));
  assert.ok(ref.expectedCostExalted < 50000);
});

test('kernel bone families, analytic vs sampled odds, runtime guardrails', () => {
  const bow = engine.resolveBase('Gemini Bow');
  const robe = engine.resolveBase('Vile Robe');
  const ring = engine.resolveBase('Amethyst Ring');
  const jewel = engine.resolveBase('Ruby');
  const rng = new Rng(2026);
  assert.equal(engine.boneFamilyForBase(bow), 'Jawbone');
  assert.equal(engine.boneFamilyForBase(robe), 'Rib');
  assert.equal(engine.boneFamilyForBase(ring), 'Collarbone');
  assert.equal(engine.boneFamilyForBase(jewel), null);
  const rare = (b: typeof bow, il = 82, mods: CraftingMod[] = []): CraftingState => new CraftingState({ base: b, ilvl: il, rarity: 'rare', mods });
  throwsMatch(() => engine.evaluateAction(rare(bow), new Set(), 'Ancient Rib'), /Ancient Jawbone/);
  throwsMatch(() => engine.evaluateAction(rare(robe), new Set(), 'Preserved Jawbone'), /Preserved Rib/);
  throwsMatch(() => engine.evaluateAction(rare(ring, 60), new Set(), 'Gnawed Rib'), /Gnawed Collarbone/);
  throwsMatch(() => engine.evaluateAction(rare(jewel), new Set(), 'Preserved Jawbone'), /Equipment/);

  const cold = engine.resolveTarget('Bows', 'ColdDamage', 82).matchingEntries[0];
  const crit = engine.resolveTarget('Bows', 't3 CriticalStrikeChanceIncrease', 82).matchingModIds;
  const norm = new CraftingState({ base: bow, ilvl: 82, rarity: 'normal' });
  const magic = new CraftingState({ base: bow, ilvl: 82, rarity: 'magic', mods: [modFromEntry(cold)] });
  const evN = engine.evaluateAction(norm, crit, 'Orb of Alchemy');
  const evM = engine.evaluateAction(magic, crit, 'Orb of Alchemy', null, new Set([cold.modId]));
  assert.ok(evN.hitProbability > 0);
  approx(evM.hitProbability, evN.hitProbability, 1e-6 * evN.hitProbability);
  assert.equal(evM.collateralRemoveProbability, 1);
  let hits = 0;
  for (let i = 0; i < 1500; i++) {
    const nx = engine.sampleTransition(magic, 'Orb of Alchemy', null, crit, rng);
    assert.equal(nx.rarity, 'rare');
    assert.equal(nx.mods.length, 4);
    if (nx.mods.some(m => crit.has(m.modId))) hits++;
  }
  assert.ok(Math.abs(hits / 1500 - evM.hitProbability) < 0.025);

  const r1 = rare(bow, 82, [modFromEntry(cold)]);
  const evGe = engine.evaluateAction(r1, crit, 'Greater Exalted Orb', ['Omen of Greater Exaltation']);
  let geHits = 0;
  for (let i = 0; i < 1500; i++) {
    const nx = engine.sampleTransition(r1, 'Greater Exalted Orb', ['Omen of Greater Exaltation'], crit, rng);
    assert.equal(nx.mods.length, 3);
    if (nx.mods.some(m => crit.has(m.modId))) geHits++;
  }
  assert.ok(Math.abs(geHits / 1500 - evGe.hitProbability) < 0.025);
  assert.ok(engine.enumerateLegalActions(r1).some(a => a.leverName === 'Exalted Orb' && a.omens.includes('Omen of Greater Exaltation')));

  const prefs: CraftingMod[] = [];
  const suffs: CraftingMod[] = [];
  const seen = new Set<string>();
  for (const m of engine.getModTiers('Bows', 'normal')) {
    if (m.weight <= 0 || seen.has(m.familyId)) continue;
    if (m.affixSide === 'prefix' && prefs.length < 3) {
      prefs.push(modFromEntry(m));
      seen.add(m.familyId);
    } else if (m.affixSide === 'suffix' && suffs.length < 2) {
      suffs.push(modFromEntry(m));
      seen.add(m.familyId);
    }
  }
  const s31 = rare(bow, 82, [...prefs, suffs[0]]);
  const abr = engine.resolveLever('Perfect Essence of Abrasion');
  const fAbr = engine.lookupForcedModEntry(bow, abr);
  assert.ok(fAbr !== null && fAbr.affixSide === 'prefix');
  assert.equal(engine.evaluateAction(s31, new Set([fAbr.modId]), abr.name, ['Omen of Dextral Crystallisation']).hitProbability, 0);
  for (let i = 0; i < 50; i++) {
    assert.ok(engine.sampleTransition(s31, abr.name, ['Omen of Dextral Crystallisation'], new Set([fAbr.modId]), rng).prefixCount <= 3);
    assert.ok(engine.sampleTransition(s31, abr.name, null, new Set([fAbr.modId]), rng).prefixCount <= 3);
  }
  assert.ok(engine.evaluateAction(s31, new Set(), 'Preserved Jawbone', ['Omen of Sinistral Necromancy']).notes.en.includes('Full-affix overwrite'));
  const nb = engine.sampleTransition(s31, 'Preserved Jawbone', ['Omen of Sinistral Necromancy'], new Set(), rng);
  assert.equal(nb.prefixCount, 3);
  assert.equal(nb.hasDesecrated, true);
  assert.equal(nb.mods.length, 4);
  const regOnRare = engine.evaluateAction(s31, new Set(), 'Greater Essence of Seeking');
  assert.equal(regOnRare.hitProbability, 0);
  assert.ok(regOnRare.notes.en.includes('Magic') && regOnRare.notes.en.includes('Perfect Essence'));
  const perfOnMagic = engine.evaluateAction(magic, new Set(), 'Perfect Essence of Abrasion');
  assert.equal(perfOnMagic.hitProbability, 0);
  assert.ok(perfOnMagic.notes.en.includes('Rare') && perfOnMagic.notes.en.includes('Regal'));
  const s5 = rare(bow, 82, [...prefs, ...suffs]);
  const f5 = engine.evaluateAction(s5, new Set([prefs[0].modId]), 'Fracturing Orb');
  approx(f5.hitProbability, 0.2);
  assert.ok(f5.warnings.length && f5.warnings[0].en.includes('25.0%'));
  assert.ok(f5.notes.en.includes('WARNING'));
});

// ------------------------------------------------------------------ advanced (test_craft_advanced.py)

test('currency floor exemption keeps low-cap families', () => {
  const bow = engine.resolveBase('Gemini Bow');
  const st = new CraftingState({ base: bow, ilvl: 82, rarity: 'rare' });
  assert.equal(engine.resolveLever('Perfect Exalted Orb').minModLevelFloor, 50);
  const byFam = new Map<string, Set<number>>();
  for (const [m] of engine.eligiblePool(st, { sourcePool: 'normal', minModLevel: 50 })) {
    if (!byFam.has(m.familyId)) byFam.set(m.familyId, new Set());
    byFam.get(m.familyId)!.add(m.requiredLevel);
  }
  assert.deepEqual([...byFam.get('IncreasedAttackSpeed')!], [37]);
  const ev = engine.evaluateAction(st, engine.resolveTarget('Bows', 'T1 Attack Speed', 82).matchingModIds, 'Perfect Exalted Orb');
  assert.ok(ev.hitProbability > 0 && ev.targetWeight > 0);
  const dex = byFam.get('Dexterity')!;
  assert.ok([...dex].every(l => l >= 50));
  const allDex = new Set(engine.getModTiers('Bows', 'normal').filter(m => m.familyId === 'Dexterity' && m.weight > 0 && m.requiredLevel >= 50 && m.requiredLevel <= 82).map(m => m.requiredLevel));
  assert.deepEqual([...dex].sort(), [...allDex].sort());
  const boots = new CraftingState({ base: engine.resolveBase('Sekhema Sandals'), ilvl: 82, rarity: 'rare' });
  const bf = new Map<string, Set<number>>();
  for (const [m] of engine.eligiblePool(boots, { sourcePool: 'normal', minModLevel: 50 })) {
    if (!bf.has(m.familyId)) bf.set(m.familyId, new Set());
    bf.get(m.familyId)!.add(m.requiredLevel);
  }
  assert.deepEqual([...bf.get('EnergyShieldRegeneration')!], [48]);
  assert.ok([...bf.get('MovementVelocity')!].every(l => l >= 50));
  const low = new CraftingState({ base: bow, ilvl: 30, rarity: 'rare' });
  const lowElig = engine.eligiblePool(low, { sourcePool: 'normal', minModLevel: 35 });
  assert.ok(lowElig.length > 0 && lowElig.every(([m]) => m.requiredLevel <= 30));
  const lowAs = new Set(lowElig.filter(([m]) => m.familyId === 'IncreasedAttackSpeed').map(([m]) => m.requiredLevel));
  const expMax = Math.max(...engine.getModTiers('Bows', 'normal').filter(m => m.familyId === 'IncreasedAttackSpeed' && m.weight > 0 && m.requiredLevel <= 30).map(m => m.requiredLevel));
  assert.deepEqual([...lowAs], [expMax]);
});

test('craft_next: half-crafted rare continues with zero-collateral recommendation', () => {
  const r = recommendCraftNext(wandItem(['112% increased Spell Damage', '+6 to Intelligence']), ['T1 Spell Damage', 'T2 Increased Cast Speed'], { baseCostEx: 5, maxOptions: 8 });
  assert.equal(r.baseType, 'Attuned Wand');
  assert.equal(r.baseGroupSlug, 'Wands');
  assert.equal(r.itemLevel, 82);
  assert.equal(r.rarity, 'rare');
  assert.equal(r.prefixCount, 1);
  assert.equal(r.suffixCount, 1);
  assert.equal(r.openPrefixes, 2);
  assert.equal(r.openSuffixes, 2);
  assert.equal(r.matchedTargets.length, 1);
  assert.equal(r.missingTargets.length, 1);
  assert.ok(r.matchedTargets[0].includes('Spell Damage'));
  assert.ok(r.missingTargets[0].includes('Cast Speed'));
  assert.ok(r.options.length >= 1 && r.options.length <= 8);
  assert.equal(r.recommendedOption, r.options[0]);
  assert.equal(r.recommendedOption!.collateralBrickProb, 0);
  for (const o of r.options) {
    assert.ok(o.actionCostEx > 0 && o.hitProbability > 0);
    assert.ok(!/homogenis|recombinat/i.test(o.actionLabel.en));
  }
  assert.equal(r.stopLossVerdict, 'continue');
  assert.ok(r.estimatedRemainingCostEx !== null && r.freshCraftCostEx !== null && r.estimatedRemainingCostEx < r.freshCraftCostEx);
  assert.ok(r.stopLossRationale.en && r.stopLossRationale.zh);
});

test('craft_next: collateral safety ordering on full suffixes and desecrated items', () => {
  const full = craftNext(wandItem(['112% increased Spell Damage', '+6 to Intelligence', '12% increased Mana Regeneration Rate', '25% increased Flammability Magnitude']),
    ['T1 Spell Damage', 'T1 Increased Cast Speed'], { maxOptions: 25 });
  assert.equal(full.openSuffixes, 0);
  assert.ok(full.options.length && full.options[0].collateralBrickProb === 0);
  let risky = false;
  for (const o of full.options) {
    if (o.collateralBrickProb > 0) risky = true;
    else assert.ok(!risky, `safe ${o.actionLabel.en} ranked behind a risky move`);
  }
  const des = craftNext(wandItem(['112% increased Spell Damage', '+6 to Intelligence (desecrated)']), ['T1 Spell Damage', 'T1 Increased Cast Speed'], { maxOptions: 30 });
  assert.equal(des.hasDesecrated, true);
  const light = des.options.filter(o => o.omenName === 'Omen of Light');
  assert.equal(light.length, 1);
  assert.equal(light[0].leverName, 'Orb of Annulment');
  assert.equal(light[0].collateralBrickProb, 0);
  approx(light[0].hitProbability, 1);
});

test('craft_next: already complete, buy, brick, corrupted and removed-lever verdicts', () => {
  const tg = ['T1 Spell Damage', 'T2 Increased Cast Speed'];
  const done = craftNext(wandItem(['112% increased Spell Damage', '34% increased Cast Speed']), tg);
  assert.equal(done.stopLossVerdict, 'already_complete');
  assert.equal(done.matchedTargets.length, 2);
  assert.deepEqual(done.missingTargets, []);
  assert.deepEqual(done.options, []);
  assert.equal(done.recommendedOption, null);
  assert.equal(done.estimatedRemainingCostEx, 0);
  const half = wandItem(['112% increased Spell Damage', '+6 to Intelligence']);
  const buy = craftNext(half, tg, { buyPriceEx: 15, baseCostEx: 5 });
  assert.equal(buy.stopLossVerdict, 'buy_finished');
  assert.equal(buy.buyPriceEx, 15);
  assert.ok(buy.estimatedRemainingCostEx !== null && buy.estimatedRemainingCostEx > 15);
  const brick = craftNext(wandItem(['15% increased Spell Damage', '+15 to maximum Mana', '12% increased Fire Damage', '+6 to Intelligence', '5% increased Cast Speed',
    '12% increased Mana Regeneration Rate']), ['T2 Spell Damage'], { baseCostEx: 2 });
  assert.equal(brick.stopLossVerdict, 'sell_or_restart');
  assert.ok(brick.estimatedRemainingCostEx !== null && brick.freshCraftCostEx !== null && brick.estimatedRemainingCostEx > brick.freshCraftCostEx);
  const corr = craftNext(wandItem(['112% increased Spell Damage', '+6 to Intelligence'], { corrupted: true }), tg);
  assert.equal(corr.stopLossVerdict, 'sell_or_restart');
  assert.deepEqual(corr.options, []);
  assert.equal(corr.estimatedRemainingCostEx, null);
  assert.throws(() => craftNext(half, ['Omen of Homogenising Exaltation']), RemovedLeverError);
});

test('sweetspot: Vile Robe and Amethyst Ring', () => {
  const robe = craftSweetspot('Vile Robe', ['T1 increased Energy Shield'], { leverName: 'Exalted Orb' });
  assert.equal(robe.baseGroupSlug, 'Body_Armours_int');
  assert.deepEqual(robe.affixSidesEvaluated, ['prefix']);
  assert.equal(robe.unlockIlvl, 75);
  assert.equal(robe.optimalIlvl, 75);
  const il = robe.breakpoints.map(b => b.ilvl);
  assert.ok(il.length >= 4);
  assert.deepEqual(il, [...new Set(il)].sort((a, b) => a - b));
  for (const a of [75, 81, 82, 84]) assert.ok(il.includes(a));
  const rb = engine.resolveBase('Vile Robe');
  const tIds = new Set(engine.resolveTarget('Body_Armours_int', 'T1 increased Energy Shield', 84).matchingEntries.filter(e => e.sourcePool === 'normal' && e.weight > 0).map(e => e.modId));
  const direct = (lvl: number): number => {
    const el = engine.eligiblePool(new CraftingState({ base: rb, ilvl: lvl, rarity: 'rare' }), { sourcePool: 'normal', targetRarity: 'rare', sideConstraint: 'prefix' });
    return el.filter(([m]) => tIds.has(m.modId)).reduce((a, [, w]) => a + w, 0) / el.reduce((a, [, w]) => a + w, 0);
  };
  const [p75, p82, p84] = [direct(75), direct(82), direct(84)];
  approx(robe.optimalHitProbabilityPct, p75 * 100, 1e-3);
  approx(robe.improvementVsIlvl82Pct!, ((p75 - p82) / p82) * 100, 0.02);
  approx(robe.improvementVsIlvl84Pct!, ((p75 - p84) / p84) * 100, 0.02);
  assert.ok(robe.improvementVsIlvl82Pct! > 0);
  assert.ok(robe.dilutionTrapsAvoided.length > 0 && robe.dilutionTrapsAvoided.every(t => t.unlockIlvl > robe.optimalIlvl));

  const ring = craftSweetspot('Amethyst Ring', ['T1 Physical Damage', 'T1 Cast Speed']);
  assert.equal(ring.baseGroupSlug, 'Rings');
  assert.deepEqual(new Set(ring.affixSidesEvaluated), new Set(['prefix', 'suffix']));
  assert.equal(ring.unlockIlvl, 75);
  assert.equal(ring.optimalIlvl, 75);
  assert.ok(ring.improvementVsIlvl82Pct! > 0 && ring.improvementVsIlvl84Pct! > 0);
  const fams = new Set(ring.dilutionTrapsAvoided.map(t => t.familyId));
  for (const f of ['ColdResistance', 'FireResistance', 'LightningResistance']) assert.ok(fams.has(f), f);
});

test('sweetspot: Gemini Bow floor exemption and input validation', () => {
  const as = craftSweetspot('Gemini Bow', ['T1 Attack Speed'], { leverName: 'Perfect Exalted Orb' });
  assert.equal(as.baseGroupSlug, 'Bows');
  assert.equal(as.leverMinModLevelFloor, 50);
  assert.equal(as.unlockIlvl, 37);
  assert.ok(as.optimalIlvl >= 37 && as.optimalIlvl <= 84);
  assert.ok(as.optimalHitProbabilityPct > 0);
  assert.ok(as.improvementVsIlvl82Pct! > 0 && as.improvementVsIlvl84Pct! > 0);
  assert.ok(as.breakpoints.length >= 10);
  const phys = craftSweetspot('Gemini Bow', ['T1 Physical Damage']);
  assert.equal(phys.unlockIlvl, 82);
  assert.equal(phys.optimalIlvl, 82);
  assert.equal(phys.improvementVsIlvl82Pct, 0);
  assert.equal(phys.improvementVsIlvl84Pct, 0);
  throwsMatch(() => craftSweetspot('Gemini Bow', ['T1 Physical Damage'], { maxIlvl: 70 }), /exceeding max_ilvl/);
  throwsMatch(() => craftSweetspot('Vile Robe', ['T1 increased Energy Shield'], { minIlvl: 85, maxIlvl: 84 }), /max_ilvl/);
  assert.throws(() => craftSweetspot('Vile Robe', ['T1 increased Energy Shield'], { leverName: 'Omen of Homogenising Exaltation' }), RemovedLeverError);
  throwsMatch(() => craftSweetspot('Vile Robe', ['T1 increased Energy Shield'], { leverName: 'Greater Essence of Sorcery' }), /weighted pool-rolling/);
});

test('bow Bellman plan, unified craft_next and T3 essence warning', () => {
  engine.getModTiers('Bows');
  const t0 = performance.now();
  const plan = planner.planCraft('Gemini Bow', 82, ['ColdDamage', 't3 CriticalStrikeChanceIncrease'], { nSims: 1000, seed: 42 });
  const ms = performance.now() - t0;
  console.log(`[timing] Gemini Bow 2-target plan: ${ms.toFixed(1)} ms (poe2brain budget 50 ms)`);
  assert.ok(plan.expectedCostExalted < 30);
  assert.ok(plan.p50CostExalted < 25);
  assert.ok(ms < 250, `planCraft took ${ms.toFixed(1)} ms`);
  assert.ok(plan.policySteps.some(s => s.recommendedAction.en === 'Greater Essence of Seeking' && s.transitionProbability === 1));

  const bowMagic: ParsedCraftItem = { baseType: 'Gemini Bow', rarity: 'magic', itemLevel: 82, mods: [{ rawText: 'Adds 75 to 115 Cold Damage' }] };
  const r3 = craftNext(bowMagic, ['t3 CriticalStrikeChanceIncrease']);
  assert.equal(r3.stopLossVerdict, 'continue');
  assert.equal(r3.recommendedOption?.leverName, 'Greater Essence of Seeking');
  approx(r3.recommendedOption!.hitProbability, 1);
  approx(r3.recommendedOption!.missCostEx!, 0);
  approx(r3.recommendedOption!.expectedTotalCostEx!, 3.5, 0.01);
  const aug = r3.options.find(o => o.leverName === 'Orb of Augmentation')!;
  assert.ok(aug.missCostEx! > 0 && r3.recommendedOption!.expectedTotalCostEx! < aug.expectedTotalCostEx!);

  const r1 = craftNext(bowMagic, ['CriticalStrikeChanceIncrease']);
  assert.equal(r1.stopLossVerdict, 'continue');
  assert.ok(['Perfect Orb of Augmentation', 'Greater Orb of Augmentation'].includes(r1.recommendedOption!.leverName));
  const names = r1.options.map(o => o.leverName);
  assert.ok(names.indexOf('Perfect Orb of Augmentation') < names.indexOf('Orb of Augmentation'));
  assert.ok(names.indexOf('Greater Orb of Augmentation') < names.indexOf('Orb of Augmentation'));
  assert.ok(r1.warnings.some(w => w.en.includes('Greater Essence of Seeking') && w.en.includes('T3')));
  const p1 = planner.planCraft('Gemini Bow', 82, ['ColdDamage', 'CriticalStrikeChanceIncrease'], { nSims: 500, seed: 42 });
  assert.ok(p1.warnings.some(w => w.en.includes('Greater Essence of Seeking') && w.en.includes('T3')));
});

// ------------------------------------------------------------------ profit (test_craft_profit.py)

test('profit scan: curated recipes accounting, tiers, deterministic variance', () => {
  const t0 = performance.now();
  const rep = scanCraftProfit({ sims: 1200, seed: 77 });
  console.log(`[timing] profit scan (15 recipes, 1200 sims): ${(performance.now() - t0).toFixed(0)} ms`);
  assert.equal(rep.totalRecipesEvaluated, 15);
  assert.deepEqual(Object.keys(rep.topByTier).sort(), ['high', 'low', 'mid']);
  assert.ok(rep.topByTier.low.length >= 2 && rep.topByTier.mid.length >= 2 && rep.topByTier.high.length >= 1);
  const by = new Map(rep.evaluations.map(e => [e.recipeId, e]));
  for (const e of rep.evaluations) {
    approx(e.expectedCostExalted, e.baseCostEx + e.expectedCraftCostEx, 0.02);
    approx(e.expectedProfitEx, e.exitPriceEx - e.baseCostEx - e.expectedCraftCostEx, 0.02);
    assert.ok(e.p50Ex <= e.p80Ex + 1e-6 && e.p80Ex + 1e-6 <= e.p95Ex + 2e-6);
    approx(e.p80DrawdownEx, e.p80Ex);
    assert.ok(e.executionSteps.length >= 1);
    assert.deepEqual(e.executionSteps.map(s => s.stepIndex), e.executionSteps.map((_, i) => i + 1));
    if (e.expectedProfitEx > 0) assert.ok(e.successProbabilityPerBase > e.breakevenHitRate, e.recipeId);
    else if (e.expectedProfitEx < 0) assert.ok(e.successProbabilityPerBase < e.breakevenHitRate, e.recipeId);
  }
  for (const id of ['staff_plus6_spell_archmage', 'boots_30ms_60augment_2s', 'ring_breach_quality_mana_chaos']) {
    const e = by.get(id)!;
    assert.equal(e.successProbabilityPerBase, 1);
    approx(e.p50Ex, e.p80Ex, 0.01);
    approx(e.p80Ex, e.p95Ex, 0.01);
  }
  approx(by.get('sekhema_boots_35ms_es')!.executionSteps[0].stepHitProbability, 1 / 6, 0.01);
  const hh = by.get('headhunter_chance_negative_ev_check')!;
  assert.ok(hh.expectedProfitEx < 0 && hh.expectedRoiPct < -80 && hh.rank > rep.profitableCount);
});

test('profit: shorthand planner recipe and removed-lever rejection', () => {
  const sc = new CraftProfitScanner({ engine });
  const ev = sc.evaluateRecipe(craftRecipe({
    recipeId: 'custom_wand_spell', name: 'Custom Shorthand Wand', budgetTier: 'low', archetype: 'Planner Shorthand', baseType: 'Galvanic Wand', ilvl: 81,
    baseMarket: { fallbackPriceEx: 5 }, exitMarket: { fallbackPriceEx: 1200 }, targetMods: ['T2 Spell Damage'],
  }), { nSims: 500 });
  assert.ok(ev.expectedCostExalted > 5);
  approx(ev.expectedProfitEx, 1200 - ev.baseCostEx - ev.expectedCraftCostEx, 0.02);
  assert.throws(() => sc.evaluateRecipe(craftRecipe({
    recipeId: 'illegal_homogenising', name: 'Removed 0.4 Omen Trap', budgetTier: 'mid', archetype: 'Invalid', baseType: 'Galvanic Wand', ilvl: 81,
    baseMarket: { fallbackPriceEx: 5 }, exitMarket: { fallbackPriceEx: 1000 },
    stages: [
      { kind: 'magic_opener', description: 'Open', lever: 'Orb of Transmutation', acceptAnyRoll: true },
      { kind: 'regal_step', description: 'Removed Omen', lever: 'Regal Orb', omens: ['Omen of Homogenising Coronation'] },
    ],
  }), { nSims: 100 }), RemovedLeverError);
  // Caller market quote replaces the reference benchmark.
  const quoted = sc.evaluateRecipe(sc.defaultRecipes()[0], { nSims: 200, marketQuote: (_s, isExit) => ({ priceEx: isExit ? 999 : 7, listings: 3 }) });
  assert.equal(quoted.exitPriceEx, 999);
  assert.equal(quoted.unitBaseCostEx, 7);
  assert.equal(quoted.competitionLevel, 'low');
});

// ------------------------------------------------------------------ auto-target & omens (test_ablate_and_auto_craft.py)

test('auto-target: bow, boots and wand from stat weights', () => {
  const bow = deriveAutoCraftTargets('Weapon 1', {
    equippedBaseName: 'Heavy Bow', nSims: 300, statWeights: [
      { statId: 'MovementSpeed', statLabel: 'MovementSpeed', weight: 99 }, { statId: 'AddedColdDamage', statLabel: 'AddedColdDamage', weight: 5 },
      { statId: 'CritChance', statLabel: 'CritChance', weight: 3.2 }, { statId: 'AttackSpeed', statLabel: 'AttackSpeed', weight: 2.1 },
    ],
  });
  assert.equal(bow.inferredBase, 'Heavy Bow');
  assert.deepEqual(bow.derivedTargets, ['LocalColdDamage', 'LocalBaseCriticalStrikeChance']);
  assert.ok(bow.plan.expectedCostExalted > 0 && bow.plan.policySteps.length >= 1);
  const ms = bow.weightBasis.find(w => w.statId === 'MovementSpeed')!;
  assert.equal(ms.selected, false);
  assert.equal(ms.skipReason, 'not_in_base_mod_pool');
  const boots = deriveAutoCraftTargets('Boots', { baseName: 'Drakeskin Boots', nSims: 300, statWeights: { SpellGemLevel: 25, Spirit: 15, MovementSpeed: 10, Life: 6, ElementalResist: 4 } });
  assert.equal(boots.inferredBase, 'Drakeskin Boots');
  assert.deepEqual(boots.derivedTargets, ['MovementVelocity', 'IncreasedLife']);
  assert.ok(boots.plan.expectedCostExalted > 0 && boots.plan.policySteps.length >= 1);
  const wand = deriveAutoCraftTargets('Weapon 1', { baseName: 'Siphoning Wand', nSims: 300, statWeights: { SpellGemLevel: 12, CastSpeed: 4.5, EnergyShield: 3 } });
  assert.equal(wand.derivedTargets.length, 2);
  assert.equal(wand.derivedTargets[1], 'IncreasedCastSpeed');
});

test('auto-target: family exclusivity and one-desecrated-mod limit', () => {
  const rep = deriveAutoCraftTargets('Amulet', {
    baseName: 'Solar Amulet', nSims: 300, statWeights: [
      { statId: 'explicit.stat_3040571529', statLabel: '#% increased Deflection Rating', weight: 14 },
      { statId: 'explicit.stat_4283407333', statLabel: '# to Level of all Skills', weight: 12 },
      { statId: 'explicit.stat_1202301673', statLabel: '# to Level of all Projectile Skills', weight: 10 },
      { statId: 'Spirit', statLabel: 'Spirit', weight: 8 },
    ],
  });
  assert.deepEqual(rep.derivedTargets, ['GlobalDeflectionRating', 'GlobalIncreaseProjectileSkillGemLevel']);
  assert.equal(rep.weightBasis.find(w => w.statId === 'explicit.stat_4283407333')!.skipReason, 'item_limited_to_one_desecrated_mod');
});

test('omen catalogue', () => {
  const rep = craftOmens();
  const dbCount = Number(rows<{ n: number }>("SELECT COUNT(*) AS n FROM crafting_levers WHERE category = 'omen'")[0].n);
  assert.equal(rep.totalOmens, dbCount);
  assert.equal(rep.modeledCount + rep.unmodeledCount, rep.totalOmens);
  assert.ok(rep.modeledCount >= 20 && rep.unmodeledCount >= 20);
  const kernelOmens = new Set<string>();
  for (const sp of engine.kernel.operatorsById.values()) for (const o of sp.compatibleOmens) kernelOmens.add(o);
  assert.deepEqual(new Set(rep.omens.filter(o => o.modeled).map(o => o.leverId)), kernelOmens);
  const by = new Map(rep.omens.map(o => [o.name, o]));
  const wh = by.get('Omen of Whittling')!;
  assert.ok(wh.modeled && wh.priceExalted !== null && wh.priceExalted > 0 && wh.zhName);
  assert.ok(by.get('Omen of Light')!.modeled && by.get('Omen of Abyssal Echoes')!.modeled);
  assert.equal(by.get('Omen of Corruption')!.modeled, false);
  assert.ok(by.get('Omen of Corruption')!.reason.en.toLowerCase().includes('corrupt'));
  assert.equal(by.get('Omen of Amelioration')!.modeled, false);
  assert.ok(by.get('Omen of Amelioration')!.reason.en.toLowerCase().includes('survival'));
  const homog = by.get('Omen of Homogenising Exaltation')!;
  assert.equal(homog.modeled, false);
  assert.equal(homog.isActiveInPatch, false);
  assert.equal(by.get('Omen of Light')!.zhName, '光明之兆');
  assert.equal(listCraftingOmens().totalOmens, rep.totalOmens);
});

// ------------------------------------------------------------------ facade & solver internals

test('craftOdds facade: T1 auto-targets, synthetic fillers and fracture baseline', () => {
  const t1 = craftOdds({ base: 'Attuned Wand', lever: 'Exalted Orb' });
  assert.equal(t1.assumedRarity, 'rare');
  assert.ok(t1.evaluations.length >= 1 && t1.evaluations[0].notes!.en.includes('(T1'));
  const chaos = craftOdds({ base: 'Attuned Wand', lever: 'Chaos Orb', target: 'T1 Spell Damage' });
  assert.ok(chaos.primary !== null && chaos.primary.hitProbability > 0);
  const frac = craftOdds({ base: 'Attuned Wand', lever: 'Fracturing Orb', target: 'T1 Spell Damage' });
  approx(frac.primary!.hitProbability, 0.25);
  const plan = craftPlan({ base: 'Attuned Wand', target: ['T2 Spell Damage'], sims: 300, buyExalted: 1000 });
  assert.ok(plan.expectedCostExalted > 0 && plan.tradeVsCraft?.recommendation === 'craft');
  assert.equal(plan.priceSource, 'fallback_reference_0.5.5');
});

test('sparse linear solver and Tarjan SCCs', () => {
  // x0 - 0.5 x1 = 1 ; -0.5 x0 + x1 = 1  ->  x = (2, 2)
  const [xa, xb] = solveSparseLinear(2, [[[0, 1], [1, -0.5]], [[0, -0.5], [1, 1]]], [1, 1], [0, 1]);
  approx(xa[0], 2);
  approx(xa[1], 2);
  approx(xb[1], 4 / 3);
  const sccs = tarjanSccs(5, [[], [2], [1, 3], [4], []]);
  const sets = sccs.map(c => [...c].sort().join(','));
  assert.ok(sets.includes('1,2') && sets.includes('3') && sets.includes('4'));
  assert.ok(sets.indexOf('4') < sets.indexOf('1,2'));
});
