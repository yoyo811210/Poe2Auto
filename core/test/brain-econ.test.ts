// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
// Tests for src/brain/econ. Expected values are taken from poe2brain's own tests
// (test_item_parser_matcher.py, test_price_plan.py, test_arbitrage.py, test_economy_trade2.py).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ZhNames } from '../src/zhNames.ts';
import {
  ArbitrageScanner, EconTools, EconomyService, TradeAdvisor, Trade2Client, USES_REMAINING_TRADE_ID,
  buildCompoundingLadder, buildItemTradeQuery, buildNaturalTradeQuery, buildPriceCheckPlan, computeProfitPer10kGold,
  ee2, estimateAlvaGoldPerUnit, estimateLegGold, matchModLine, parseClipboardItem, parseUnifiedBudget, parsedItemToPob2Text,
  resolveNaturalStat, resolveTradeCategory, scanDeterministicConversions, scanLiveOrderBooksAndTriangles, stripWikiMarkup,
  summarizePriceCheck, toSimplified, trade2FetchToPob2Text,
} from '../src/brain/econ/index.ts';
import type {
  ArbitrageOpportunity, CurrencyQuote, ExchangeOffer, Http, HttpRequest, LeagueSnapshot, MarketEntry, PriceQueryStep, TradeListing,
} from '../src/brain/econ/index.ts';

// Clipboard fixtures from poe2brain tests/test_item_parser_matcher.py.
const FIXTURE_01_CROSSBOW_ALL_MODS = "Item Class: Crossbows\nRarity: Rare\nStorm Core\nGemini Crossbow\n--------\nQuality: +20% (augmented)\nPhysical Damage: 74-231 (augmented)\nLightning Damage: 10-273 (lightning)\nCritical Hit Chance: 5.00%\nAttacks per Second: 1.89 (augmented)\nReload Time: 0.93 (augmented)\n--------\nRequires: Level 78, 89 Str, 89 Dex\n--------\nSockets: S S\n--------\nItem Level: 80\n--------\n45% increased Elemental Damage with Attacks (enchant)\n--------\n18% increased Physical Damage (rune)\nGain 30 Mana per enemy killed (rune)\n--------\n{ Implicit Modifier — Attack }\nLoads an additional bolt\n--------\nGrants Skill: Level 18 Cackling Companions\n--------\n{ Fractured Prefix Modifier \"Electrocuting\" (Tier: 2) — Damage, Elemental, Lightning, Attack }\nAdds 10(1-16) to 273(239-300) Lightning Damage\n{ Prefix Modifier \"Razor-sharp\" (Tier: 3) — Damage, Physical, Attack }\nAdds 24(23-35) to 51(39-59) Physical Damage\n{ Prefix Modifier \"Overpowering\" (Tier: 2) — Damage, Elemental, Attack }\n109(100-119)% increased Elemental Damage with Attacks\n{ Suffix Modifier \"of the Drought\" (Tier: 1) — Mana, Physical, Attack }\nLeeches 7.59(7-7.9)% of Physical Damage as Mana\n{ Desecrated Suffix Modifier \"of Siphoning\" (Tier: 3) — Mana }\nGain 21(21-27) Mana per enemy killed\n{ Suffix Modifier \"of Acclaim\" (Tier: 1) — Attack, Speed }\n18(17-19)% increased Attack Speed\n--------\nCorrupted\n--------\nFractured Item\n";
const FIXTURE_02_PLAIN_CTRL_C_BONDED_BOW = "Item Class: Bows\nRarity: Rare\nHonour Mark\nDualstring Bow\n--------\nQuality: +20% (augmented)\nPhysical Damage: 32-59 (augmented)\nElemental Damage: 10-18 (fire), 8-12 (cold), 1-10 (lightning)\nCritical Hit Chance: 5.00%\nAttacks per Second: 1.15\n--------\nRequires: Level 48, 86 Dex\n--------\nSockets: S S\n--------\nItem Level: 82\n--------\n14% increased Physical Damage (rune)\nAdds 1 to 10 Lightning Damage (rune)\nBonded: 20% increased effect of Fully Broken Armour (rune)\nBonded: 30% increased Magnitude of Shock you inflict (rune)\n--------\n+50% Surpassing chance to fire an additional Arrow (implicit)\n--------\n27% increased Physical Damage\nAdds 10 to 18 Fire Damage\nAdds 8 to 12 Cold Damage\n+63 to Accuracy Rating\n+13% to Critical Damage Bonus\nGain 13 Life per enemy killed\nLeeches 5.62% of Physical Damage as Mana (desecrated)\n";
const FIXTURE_03_SCEPTRE_SPIRIT = "Item Class: Sceptres\nRarity: Rare\nSkull Song\nShrine Sceptre\n--------\nSpirit: 152 (augmented)\n--------\nRequires: Level 72, 39 Str, 98 Int\n--------\nSockets: S\n--------\nItem Level: 79\n--------\nGrants Skill: Level 17 Purity of Lightning\n--------\n{ Prefix Modifier \"Duke's\" (Tier: 3) }\n52(51-55)% increased Spirit\n{ Prefix Modifier \"Opalescent\" (Tier: 5) — Mana }\n+83(80-89) to maximum Mana\n{ Suffix Modifier \"of the Tutor\" (Tier: 5) — Life, Minion }\nMinions have 28(26-30)% increased maximum Life\n{ Suffix Modifier \"of the Sage\" (Tier: 3) — Attribute }\n+27(25-27) to Intelligence\n";
const FIXTURE_04_AMULET_CATALYST_ANOINT = "Item Class: Amulets\nRarity: Rare\nBrood Locket\nGold Amulet\n--------\nQuality (Caster Modifiers): +20% (augmented)\n--------\nRequires: Level 60\n--------\nItem Level: 81\n--------\nAllocates Cooked (enchant)\n--------\n{ Implicit Modifier }\n18(12-20)% increased Rarity of Items found\n--------\n{ Prefix Modifier \"Lady's\" (Tier: 5) }\n+30(30-33) to Spirit\n{ Prefix Modifier \"Gentian\" (Tier: 6) — Mana }\n+90(90-104) to maximum Mana\n{ Prefix Modifier \"Incanter's\" (Tier: 1) — Damage, Caster }\n29(27-30)% increased Spell Damage\n{ Fractured Suffix Modifier \"of the Ice\" (Tier: 2) — Elemental, Cold, Resistance }\n+37(36-40)% to Cold Resistance\n{ Suffix Modifier \"of the Sorcerer\" (Tier: 1) — Caster, Gem }\n+3 to Level of all Spell Skills\n{ Desecrated Suffix Modifier \"of Amanamu\" (Tier: 1) — Elemental, Fire, Chaos, Resistance }\n+17(13-17)% to Fire and Chaos Resistances\n--------\nFractured Item\n";
const FIXTURE_05_SANCTIFIED_RING = "Item Class: Rings\nRarity: Rare\nVortex Finger\nPrismatic Ring\n--------\nRequires: Level 62\n--------\nItem Level: 82\n--------\n+10% to all Elemental Resistances (implicit)\n--------\n+145 to maximum Life\n+38% to Fire Resistance\n+35% to Lightning Resistance\n+23% to Chaos Resistance\n--------\nSanctified\n";
const FIXTURE_06_TWICE_CORRUPTED_THREE_RUNES = "Item Class: Body Armours\nRarity: Rare\nHate Pelt\nSoldier Cuirass\n--------\nQuality: +28% (augmented)\nArmour: 3075 (augmented)\n--------\nRequires: Level 65, 121 (unmet) Str\n--------\nSockets: S S S\n--------\nItem Level: 80\n--------\n54% increased Armour, Evasion and Energy Shield (rune)\n--------\n{ Prefix Modifier \"Impenetrable\" (Tier: 1) — Defences }\n103(101-110)% increased Armour\n{ Prefix Modifier \"Unmoving\" (Tier: 2) — Defences }\n+256(226-256) to Armour (desecrated)\n{ Suffix Modifier \"of the Titan\" (Tier: 1) — Attribute }\n+32(31-33) to Strength\n--------\nTwice Corrupted\n--------\nNote: ~b/o 10 divine\n";
const FIXTURE_07_UNIQUE_FOCUS = "Item Class: Foci\nRarity: Unique\nThe Eternal Spark\nCrystal Focus\n--------\nEnergy Shield: 44 (augmented)\n--------\nRequires: Level 26, 43 (augmented) Int\n--------\nItem Level: 81\n--------\n{ Unique Modifier — Defences }\n56(50-70)% increased Energy Shield\n{ Unique Modifier — Mana }\n40% increased Mana Regeneration Rate while stationary\n{ Unique Modifier — Elemental, Lightning, Resistance }\n+26(20-30)% to Lightning Resistance\n{ Unique Modifier — Elemental, Lightning, Resistance }\n+5% to Maximum Lightning Resistance\n{ Unique Modifier — Mana }\n40% increased Mana Regeneration Rate\n--------\nA flash of blue, a stormcloud's kiss,\nher motionless dance the pulse of bliss\n";
const FIXTURE_08_UNIDENTIFIED_TIER_RING = "Item Class: Rings\nRarity: Magic\nSapphire Ring\n--------\nItem Level: 54\n--------\n{ Implicit Modifier — Elemental, Cold, Resistance }\n+23(20-30)% to Cold Resistance\n--------\nUnidentified (Tier 4)\n";
const FIXTURE_09_WAYSTONE_T16 = "Item Class: Waystones\nRarity: Rare\nBlasted Control\nWaystone (Tier 16)\n--------\nRevives Available: 0 (augmented)\nPack Size: +20% (augmented)\nMagic Monsters: +30% (augmented)\nRare Monsters: +71% (augmented)\nWaystone Drop Chance: +90% (augmented)\nItem Rarity: +17% (augmented)\nMonster Rarity: +32% (augmented)\nMonster Effectiveness: +45% (augmented)\n--------\nItem Level: 79\n--------\n{ Prefix Modifier \"Painful\" (Tier: 1) }\n30(26-30)% increased Monster Damage\n{ Prefix Modifier \"Slowing\" (Tier: 1) }\nPlayers are periodically Cursed with Temporal Chains — Unscalable Value\n{ Suffix Modifier \"of Drought\" (Tier: 1) }\nPlayers gain 33(35-30)% reduced Flask Charges\n--------\nCan be used in a Map Device, allowing you to enter a Map. Waystones can only be used once.\n--------\nCorrupted\n";
const FIXTURE_10_PRECURSOR_TABLET = "Item Class: Tablet\nRarity: Rare\nPlanar Challenge\nDelirium Precursor Tablet\n--------\nItem Level: 84\n--------\n{ Implicit Modifier }\nAdds a Mirror of Delirium to a Map\n17 uses remaining\n--------\n{ Prefix Modifier \"Breeding\" }\n7(4-10)% increased Pack Size in Map\n{ Suffix Modifier \"of the Simulacrum\" (Tier: 1) }\n6(10-30)% increased Stack size of Simulacrum Splinters found in Map\n--------\nCan be used in a personal Map Device to add modifiers to a Map.\n--------\nCorrupted\n--------\nNote: ~b/o 1 exalted\n";
const FIXTURE_11_INSCRIBED_ULTIMATUM = "Item Class: Inscribed Ultimatum\nRarity: Currency\nInscribed Ultimatum\n--------\nArea Level: 80\nNumber of Trials: 10\nDeadly\n--------\nItem Level: 80\n";
const FIXTURE_12_CHARM = "Item Class: Charms\nRarity: Magic\nSprouting Silver Charm of the Bountiful\n--------\nQuality: +14% (augmented)\nLasts 3.40 (augmented) Seconds\nConsumes 20 of 60 (augmented) Charges on use\nCurrently has 0 Charges\nYour speed is unaffected by Slows\n--------\nRequires: Level 37\n--------\nItem Level: 80\n--------\n{ Implicit Modifier }\nUsed when you are affected by a Slow — Unscalable Value\n--------\n{ Prefix Modifier \"Sprouting\" (Tier: 5) — Charm, Life }\nRecover 106(96-130) Life when Used\n{ Suffix Modifier \"of the Bountiful\" (Tier: 3) }\n51(47-54)% increased Charges\n--------\nUsed automatically when condition is met. Can only hold charges while in belt.\n";
const FIXTURE_13_UNCUT_SKILL_GEM = "Item Class: Uncut Skill Gems\nRarity: Currency\nUncut Skill Gem (Level 19)\n--------\nCreates a Skill Gem or Level an existing gem to level 19\n--------\nRight Click to engrave a Skill Gem.\n";
const FIXTURE_14_META_SKILL_GEM = "Rarity: Gem\nMirage Archer\n--------\nBuff, Persistent, Trigger, Duration, Meta\nLevel: 14\nReservation: 60 Spirit\n--------\nRequires: Level 58, 103 Dex\nRequires: Spear, Bow, Crossbow\n--------\nSockets: G G G G\n--------\nWhile active, dodge rolling will create a Mirage that uses socketed ranged Attacks.\n--------\nPlace one or more Skill Gems into this Meta Gem's sockets in the Skills Panel.\n";
const FIXTURE_15_ACTIVE_SKILL_GEM = "Item Class: Skill Gems\nRarity: Gem\nSpark\n--------\nSpell, AoE, Duration, Lightning, Projectile\nLevel: 20 (Max)\nQuality: +20% (augmented)\n--------\nRequires: Level 90, 205 Int\n--------\nSockets: G G G G G\n--------\nCorrupted\n";
const FIXTURE_16_JEWEL_UNREVEALED_DESECRATED = "Item Class: Jewels\nRarity: Rare\nHypnotic Sliver\nEmerald\n--------\nRadius: Large\nLimited to: 1\n--------\nItem Level: 81\n--------\n14% increased Projectile Damage\n7% increased Attack Speed\nDesecrated Prefix\nDesecrated Suffix\n";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const zhNames = JSON.parse(fs.readFileSync(path.join(root, 'shared/zh-names.json'), 'utf8')) as ZhNames;

// ---------------------------------------------------------------------------------------------
// Fakes

type Route = (req: HttpRequest) => unknown;
function fakeHttp(route: Route, log: HttpRequest[] = []): Http {
  return async req => { log.push(req); return route(req); };
}

function stubEconomy(o: { divine?: number; chaos?: number; price?: (q: string) => CurrencyQuote | null } = {}): EconomyService {
  const divine = o.divine ?? 450, chaos = o.chaos ?? 36;
  const rates = { league: 'Forbidden Rites', baseCurrency: 'exalted', exalted: 1, divineExalted: divine, chaosExalted: chaos, chaosPerDivine: divine / chaos, ratesInExalted: { exalted: 1, divine, chaos } };
  const stub = {
    defaultLeague: 'Forbidden Rites',
    getReferenceRates: async () => rates,
    getPrice: async (q: string) => o.price?.(q) ?? null,
    convertToExalted: async (amount: number, currency: string) => amount * ((rates.ratesInExalted as Record<string, number>)[currency] ?? 1),
  };
  return stub as unknown as EconomyService;
}

const quote = (id: string, name: string, exalted: number, divine: number | null = null): CurrencyQuote => ({
  id, name, category: 'currency', league: 'Forbidden Rites', exalted, chaos: null, divine, volumePrimary: null, change7dPct: null, source: 'poe2scout',
});

function entry(id: string, exalted: number, volumeDivine: number | null, extra: Partial<MarketEntry> = {}): MarketEntry {
  return {
    id, name: id, category: 'runes', league: 'Forbidden Rites', itemId: null, baseType: null, scoutExalted: exalted, ninjaExalted: null,
    volumeDivine, maxVolumeCurrency: 'exalted', change7dPct: null, quote: quote(id, id, exalted), ...extra,
  };
}

function snapshot(entries: MarketEntry[] = [], rates: Partial<LeagueSnapshot['rates']> = {}): LeagueSnapshot {
  return {
    fetchedAt: 0,
    rates: { league: 'Forbidden Rites', baseCurrency: 'exalted', exalted: 1, divineExalted: 450, chaosExalted: 36, chaosPerDivine: 12.5, ratesInExalted: {}, ...rates },
    entriesById: new Map(entries.map(e => [e.id, e])),
    aliasToId: new Map(),
  };
}

function listingRow(id: string, account: string, amount: number, fee = 120) {
  return {
    id,
    listing: { account: { name: account, online: { league: 'Forbidden Rites' } }, price: { type: '~b/o', amount, currency: 'exalted' }, fee, indexed: '2026-12-04T12:00:00Z' },
    item: { baseType: 'Breach Tablet', name: 'Sample', rarity: 'Rare', ilvl: 82, explicitMods: ['42% increased Quantity of Wombgifts found in Map'] },
  };
}

const statIds = (step: PriceQueryStep): Record<string, unknown> => {
  const out: Record<string, unknown> = {};
  for (const g of step.payload.query.stats) for (const f of g.filters) if (f.id) out[f.id] = f.value ?? {};
  return out;
};

// ---------------------------------------------------------------------------------------------
// Clipboard parser

test('parses the 16 poe2brain clipboard fixtures', () => {
  const b = ee2();
  const xbow = parseClipboardItem(FIXTURE_01_CROSSBOW_ALL_MODS, { bundle: b });
  assert.equal(resolveTradeCategory(xbow, b), 'weapon.crossbow');
  assert.equal(xbow.rarity, 'rare');
  assert.equal(xbow.name, 'Storm Core');
  assert.equal(xbow.baseType, 'Gemini Crossbow');
  assert.equal(xbow.quality, 20);
  assert.equal(xbow.reloadTime, 0.93);
  assert.equal(xbow.runeSockets, 2);
  assert.equal(xbow.itemLevel, 80);
  assert.equal(xbow.requirements.level, 78);
  assert.equal(xbow.requirements.strength, 89);
  assert.equal(xbow.requirements.dexterity, 89);
  assert.ok(xbow.corrupted && xbow.fractured);
  assert.equal(xbow.physicalDps, 288.22);
  assert.equal(xbow.elementalDps, 267.44);
  assert.ok(xbow.grantedSkills.includes('Level 18 Cackling Companions'));
  const frac = xbow.mods.filter(m => m.domain === 'fractured');
  assert.equal(frac.length, 1);
  assert.equal(frac[0].rawText, 'Adds 10 to 273 Lightning Damage');
  assert.equal(frac[0].affixSide, 'prefix');
  assert.equal(frac[0].displayTier, 2);
  assert.deepEqual(frac[0].rollRanges[0], { min: 1, max: 16 });
  assert.ok(frac[0].tradeStatIds.length);

  const bow = parseClipboardItem(FIXTURE_02_PLAIN_CTRL_C_BONDED_BOW, { bundle: b });
  assert.equal(resolveTradeCategory(bow, b), 'weapon.bow');
  const runes = bow.mods.filter(m => m.domain === 'rune');
  assert.equal(runes.length, 4);
  assert.equal(runes.filter(m => m.bonded).length, 2);
  assert.ok(bow.mods.some(m => m.domain === 'desecrated'));

  const sceptre = parseClipboardItem(FIXTURE_03_SCEPTRE_SPIRIT, { bundle: b });
  assert.equal(sceptre.spirit, 152);
  assert.equal(sceptre.runeSockets, 1);
  assert.equal(resolveTradeCategory(sceptre, b), 'weapon.sceptre');
  assert.ok(sceptre.grantedSkills.includes('Level 17 Purity of Lightning'));

  const amulet = parseClipboardItem(FIXTURE_04_AMULET_CATALYST_ANOINT, { bundle: b });
  assert.equal(amulet.quality, 20);
  assert.equal(amulet.catalystType, 'Caster Modifiers');
  const ench = amulet.mods.filter(m => m.domain === 'enchant');
  assert.equal(ench[0].rawText, 'Allocates Cooked');
  assert.ok(ench[0].tradeStatIds[0].includes('|'));
  assert.equal(amulet.fractured, true);

  const sanc = parseClipboardItem(FIXTURE_05_SANCTIFIED_RING, { bundle: b });
  assert.equal(sanc.sanctified, true);
  assert.equal(sanc.corrupted, false);

  const cuirass = parseClipboardItem(FIXTURE_06_TWICE_CORRUPTED_THREE_RUNES, { bundle: b });
  assert.ok(cuirass.corrupted && cuirass.twiceCorrupted);
  assert.equal(cuirass.runeSockets, 3);
  assert.equal(cuirass.armour, 3075);
  assert.equal(cuirass.note, '~b/o 10 divine');

  const focus = parseClipboardItem(FIXTURE_07_UNIQUE_FOCUS, { bundle: b });
  assert.equal(focus.rarity, 'unique');
  assert.equal(focus.name, 'The Eternal Spark');
  assert.equal(focus.baseType, 'Crystal Focus');
  assert.equal(resolveTradeCategory(focus, b), 'armour.focus');
  assert.equal(focus.mods.length, 5);

  const unid = parseClipboardItem(FIXTURE_08_UNIDENTIFIED_TIER_RING, { bundle: b });
  assert.equal(unid.identified, false);
  assert.equal(unid.unidentifiedTier, 4);
  assert.equal(unid.baseType, 'Sapphire Ring');

  const ws = parseClipboardItem(FIXTURE_09_WAYSTONE_T16, { bundle: b });
  assert.equal(resolveTradeCategory(ws, b), 'map.waystone');
  assert.equal(ws.waystoneTier, 16);
  assert.equal(ws.waystoneRevives, 0);
  assert.equal(ws.waystoneDropChancePct, 90);
  assert.ok(ws.mods.some(m => m.unscalable));

  const tab = parseClipboardItem(FIXTURE_10_PRECURSOR_TABLET, { bundle: b });
  assert.equal(resolveTradeCategory(tab, b), 'map.tablet');
  assert.equal(tab.mods.filter(m => m.domain === 'implicit').length, 2);
  assert.equal(tab.corrupted, true);

  const ult = parseClipboardItem(FIXTURE_11_INSCRIBED_ULTIMATUM, { bundle: b });
  assert.equal(ult.areaLevel, 80);
  assert.equal(resolveTradeCategory(ult, b), 'map.ultimatum');

  const charm = parseClipboardItem(FIXTURE_12_CHARM, { bundle: b });
  assert.equal(resolveTradeCategory(charm, b), 'flask.charm');
  assert.equal(charm.baseType, 'Silver Charm');
  assert.equal(charm.quality, 14);
  assert.equal(charm.mods.filter(m => m.domain === 'explicit').length, 2);

  const uncut = parseClipboardItem(FIXTURE_13_UNCUT_SKILL_GEM, { bundle: b });
  assert.equal(uncut.gemLevel, 19);
  assert.equal(uncut.baseType, 'Uncut Skill Gem');
  assert.equal(uncut.mods.length, 0);

  const meta = parseClipboardItem(FIXTURE_14_META_SKILL_GEM, { bundle: b });
  assert.equal(meta.rarity, 'gem');
  assert.equal(resolveTradeCategory(meta, b), 'gem.metagem');
  assert.equal(meta.gemLevel, 14);
  assert.equal(meta.spiritReservation, 60);
  assert.equal(meta.gemSockets, 4);

  const spark = parseClipboardItem(FIXTURE_15_ACTIVE_SKILL_GEM, { bundle: b });
  assert.equal(resolveTradeCategory(spark, b), 'gem.activegem');
  assert.equal(spark.gemLevel, 20);
  assert.equal(spark.quality, 20);
  assert.equal(spark.gemSockets, 5);
  assert.equal(spark.corrupted, true);

  const jwl = parseClipboardItem(FIXTURE_16_JEWEL_UNREVEALED_DESECRATED, { bundle: b });
  assert.equal(resolveTradeCategory(jwl, b), 'jewel');
  assert.equal(jwl.veiledDesecrated, true);
  assert.equal(jwl.mods.length, 2);
});

test('parses a Taiwan (Traditional Chinese) clipboard', () => {
  const zhRing = '物品種類: 戒指\n稀有度: 稀有\n災難 環\n紅玉戒指\n--------\n需求:\n等級: 40\n--------\n物品等級: 75\n--------\n+25% 火焰抗性 (implicit)\n--------\n+80 最大生命\n增加 10% 移動速度\n攻擊附加 5 至 10 物理傷害\n奇怪的詞綴\n';
  for (const names of [zhNames, undefined]) {
    const item = parseClipboardItem(zhRing, { zhNames: names });
    assert.equal(item.sourceLang, 'zh');
    assert.equal(item.rarity, 'rare');
    assert.equal(item.baseType, 'Ruby Ring');
    assert.equal(item.itemLevel, 75);
    assert.equal(item.requirements.level, 40);
    const texts = item.mods.map(m => m.rawText);
    assert.ok(texts.includes('+25% to Fire Resistance'), texts.join(' | '));
    assert.ok(texts.includes('+80 to maximum Life'), texts.join(' | '));
    assert.ok(texts.includes('10% increased Movement Speed'), texts.join(' | '));
    assert.ok(texts.includes('Adds 5 to 10 Physical Damage to Attacks'), texts.join(' | '));
    assert.deepEqual(item.untranslatedLines, ['奇怪的詞綴']);
  }
  assert.equal(toSimplified('紅玉戒指'), '红玉戒指');
});

test('trade2 fetch entries convert to PoB2 item text', () => {
  assert.equal(stripWikiMarkup('[ManaLeech|Leeches] 5.62% of [Physical] Damage'), 'Leeches 5.62% of Physical Damage');
  const pob = trade2FetchToPob2Text({
    id: 'abc123',
    listing: { price: { type: '~b/o', amount: 4, currency: 'exalted' }, fee: 12000 },
    item: {
      realm: 'poe2', name: 'Honour Mark', typeLine: 'Dualstring Bow', baseType: 'Dualstring Bow', rarity: 'Rare', ilvl: 82, corrupted: true,
      sockets: [{ group: 0, type: 'rune' }, { group: 1, type: 'rune' }],
      properties: [{ name: '[Quality]', values: [['+20%', 1]], type: 6 }, { name: '[Physical] Damage', values: [['32-59', 1]], type: 9 }],
      requirements: [{ name: 'Level', values: [['48', 0]], type: 62 }],
      runeMods: [
        { description: '14% increased [Physical] Damage', domain: 'rune' },
        { description: '[ShamanOnlyMods|Bonded]: 20% increased effect of [ArmourBreak|Fully Broken Armour]', domain: 'rune' },
      ],
      implicitMods: [{ description: '+50% [SurpassChance|Surpassing] chance to fire an additional Arrow', domain: 'implicit' }],
      explicitMods: [
        { description: '27% increased [Physical] Damage', domain: 'explicit' },
        { description: '[ManaLeech|Leeches] 5.62% of [Physical|Physical] Damage as Mana', flags: { desecrated: true }, domain: 'desecrated' },
      ],
    },
  });
  assert.ok(pob.includes('Rarity: RARE\nHonour Mark\nDualstring Bow'));
  for (const s of ['Quality: 20', 'Sockets: S S', 'LevelReq: 48', 'Item Level: 82', 'Implicits: 3', '{rune}14% increased Physical Damage',
    '{rune}Bonded: 20% increased effect of Fully Broken Armour', '{implicit}+50% Surpassing chance to fire an additional Arrow', '{desecrated}Leeches 5.62% of Physical Damage as Mana']) {
    assert.ok(pob.includes(s), s);
  }
  assert.ok(!pob.includes('Rune:'));
  assert.ok(pob.trim().endsWith('Corrupted'));

  const morior = trade2FetchToPob2Text({
    id: 'morior_4sock',
    item: {
      name: 'Morior Invictus', typeLine: 'Grand Regalia', baseType: 'Grand Regalia', rarity: 'Unique', ilvl: 82,
      sockets: [0, 1, 2, 3].map(g => ({ group: g, type: 'rune' })),
      socketedItems: [{ socket: 0, baseType: 'Soul Core of Citaqualotl' }, { socket: 1, baseType: 'Soul Core of Citaqualotl' }, { socket: 2, baseType: 'Soul Core of Tacati' }],
      explicitMods: [
        { description: '+14 to [Spirit] per Socket filled', domain: 'explicit' },
        { description: '+10% to all [ElementalResistances|Elemental Resistances] per Socket filled', domain: 'explicit' },
      ],
    },
  });
  assert.ok(morior.includes('Sockets: S S S S\nRune: Soul Core of Citaqualotl\nRune: Soul Core of Citaqualotl\nRune: Soul Core of Tacati\nRune: None'));

  const xbowPob = parsedItemToPob2Text(parseClipboardItem(FIXTURE_01_CROSSBOW_ALL_MODS));
  assert.ok(xbowPob.includes('{fractured}Adds 10 to 273 Lightning Damage'));
  assert.ok(xbowPob.includes('{desecrated}Gain 21 Mana per enemy killed'));
});

test('stat matcher and query builders', () => {
  const life = matchModLine('+142 to maximum Life', 'explicit');
  assert.ok(life);
  assert.deepEqual(life.tradeIds, ['explicit.stat_3299347043']);
  assert.equal(life.value, 142);

  const as = matchModLine('18% increased Attack Speed', 'explicit');
  assert.ok(as && as.ambiguousLocalGlobal);
  const bonded = matchModLine('Bonded: 20% increased effect of Fully Broken Armour', 'rune');
  assert.deepEqual(bonded?.tradeIds, ['rune.stat_1039491398']);

  const nl = resolveNaturalStat('+level of all lightning spell skills');
  assert.ok(nl.length && nl[0].ref.includes('Lightning Spell Skills'));
  assert.equal(resolveNaturalStat('spirit', { category: 'Sceptre' })[0]?.equipmentFilterKey, 'spirit');
  assert.equal(resolveNaturalStat('spirit', { category: 'Amulet' })[0]?.equipmentFilterKey, null);

  const w = buildNaturalTradeQuery({ category: 'Amulet', weightedStats: [['+level of all lightning spell skills', 25], ['maximum life', 0.5]], minWeight: 20, maxPriceExalted: 100 });
  assert.deepEqual(w.sort, { 'statgroup.0': 'desc' });
  assert.equal(w.query.stats[0].type, 'weight');
  assert.deepEqual(w.query.stats[0].value, { min: 20 });
  assert.deepEqual(w.query.status, { option: 'securable' });

  const amuletQ = buildItemTradeQuery(parseClipboardItem(FIXTURE_04_AMULET_CATALYST_ANOINT), { rollTolerance: 0.9 });
  assert.deepEqual(amuletQ.query.filters?.type_filters.filters.category, { option: 'accessory.amulet' });
});

// ---------------------------------------------------------------------------------------------
// Price plan ladder

const BREACH_TABLET_4MOD = 'Item Class: Tablet\nRarity: Rare\nPlanar Command\nBreach Tablet\n--------\nItem Level: 82\n--------\nAdds an Otherworldy Breach to a Map (implicit)\n10 uses remaining (implicit)\n--------\n42% increased Quantity of Wombgifts found in Map\nMap has 15% increased Monster Rarity\n26% increased Gold found in Map\nMap contains 3 additional Rare Chests\n';
const RITUAL_TABLET_4MOD = 'Item Class: Tablet\nRarity: Rare\nOccult Seal\nRitual Tablet\n--------\nItem Level: 82\n--------\nAdds Ritual Altars to a Map (implicit)\n10 uses remaining (implicit)\n--------\n10% increased Rarity of Items found in Map\nRitual Favours in Map have 58% increased chance to be Omens\nRitual Altars in Map allow rerolling Favours 2 additional times\n28% increased Gold found in Map\n';
const DEPLETED_TABLET = 'Item Class: Tablet\nRarity: Rare\nSpent Seal\nBreach Tablet\n--------\nItem Level: 82\n--------\nAdds an Otherworldy Breach to a Map (implicit)\n2 uses remaining (implicit)\n--------\n42% increased Quantity of Wombgifts found in Map\nMap has 15% increased Monster Rarity\n26% increased Gold found in Map\n';
const PURE_JUNK_TABLET = 'Item Class: Tablet\nRarity: Rare\nDull Stone\nIrradiated Tablet\n--------\nItem Level: 82\n--------\nIrradiates a Map (implicit)\n10 uses remaining (implicit)\n--------\n26% increased Gold found in Map\nMap contains 2 additional Rare Chests\nMap has 85% increased chance to contain Shrines\nMap has 85% increased chance to contain Strongboxes\n';
const RARE_RING_6MOD = 'Item Class: Rings\nRarity: Rare\nStorm Coil\nBreach Ring\n--------\nItem Level: 82\n--------\n+82 to maximum Life\n+38% to Chaos Resistance\n+34% to Fire Resistance\nAdds 12 to 24 Cold Damage to Attacks\n15% increased Light Radius\n12% reduced Attribute Requirements\n';
const FRACTURED_BOOTS = 'Item Class: Boots\nRarity: Rare\nGale Stride\nSekhema Sandals\n--------\nItem Level: 82\n--------\n35% increased Movement Speed (fractured)\n+42% to Lightning Resistance\n+35% to Cold Resistance\n15% increased Light Radius\n';

test('tablet plan prunes fillers and caps depleted uses', () => {
  const plan = buildPriceCheckPlan(parseClipboardItem(BREACH_TABLET_4MOD));
  assert.ok(plan.steps.length >= 2);
  const s0 = plan.steps[0];
  assert.equal(s0.strategy, 'smart_core');
  assert.deepEqual(s0.payload.query.status, { option: 'securable' });
  assert.ok(s0.matchedFilters.some(f => f.includes('Wombgifts')));
  assert.ok(s0.matchedFilters.some(f => f.includes('Monster Rarity')));
  assert.ok(s0.matchedFilters.some(f => f.includes('uses remaining')));
  assert.ok(s0.droppedFilters.some(f => f.includes('Gold')));
  assert.ok(s0.droppedFilters.some(f => f.includes('Rare Chests')));
  assert.deepEqual(statIds(s0)[USES_REMAINING_TRADE_ID], { min: 9 });

  const rplan = buildPriceCheckPlan(parseClipboardItem(RITUAL_TABLET_4MOD));
  assert.equal(rplan.steps[0].strategy, 'smart_core');
  assert.ok(rplan.steps[0].droppedFilters.some(f => f.includes('Gold')));
  const syn = rplan.steps.find(s => s.strategy === 'top_synergy');
  assert.ok(syn);
  const nonUses = syn.matchedFilters.filter(f => !f.includes('uses remaining'));
  assert.equal(nonUses.length, 2);
  assert.ok(nonUses.some(f => f.includes('Rarity of Items')));
  assert.ok(nonUses.some(f => f.includes('Omens') || f.includes('rerolling')));

  const dplan = buildPriceCheckPlan(parseClipboardItem(DEPLETED_TABLET));
  assert.ok(dplan.extraWarnings.some(w => w.en.includes('Depleted tablet') && w.zh.length > 0));
  assert.deepEqual(statIds(dplan.steps[0])[USES_REMAINING_TRADE_ID], { max: 2 });
  assert.ok(dplan.steps[0].matchedFilters.includes('<=2 uses remaining'));

  const jplan = buildPriceCheckPlan(parseClipboardItem(PURE_JUNK_TABLET));
  const floor = jplan.steps[jplan.steps.length - 1];
  assert.equal(floor.strategy, 'base_floor');
  assert.ok(Object.keys(statIds(floor)).every(k => k === USES_REMAINING_TRADE_ID));
});

test('rare gear plan prunes filler and keeps the fractured core', () => {
  const plan = buildPriceCheckPlan(parseClipboardItem(RARE_RING_6MOD));
  assert.equal(plan.steps[0].strategy, 'smart_core');
  assert.ok(plan.steps[0].droppedFilters.some(f => f.includes('Light Radius')));
  assert.ok(plan.steps[0].matchedFilters.some(f => f.includes('maximum Life')));
  assert.ok(plan.steps[0].matchedFilters.some(f => f.includes('Chaos Resistance')));

  const bplan = buildPriceCheckPlan(parseClipboardItem(FRACTURED_BOOTS));
  for (const st of bplan.steps) assert.ok(st.matchedFilters.some(f => f.includes('Movement Speed')), st.strategy);
  assert.ok(bplan.steps[0].droppedFilters.some(f => f.includes('Light Radius')));

  const weird = 'Item Class: Tablet\nRarity: Rare\nMystery Seal\nBreach Tablet\n--------\nItem Level: 82\n--------\n10 uses remaining (implicit)\n--------\n42% increased Quantity of Wombgifts found in Map\n99% increased Totally Invented Mod Text That Does Not Exist\n';
  assert.ok(buildPriceCheckPlan(parseClipboardItem(weird)).extraWarnings.some(w => w.en.includes('could not be matched to trade2 stats')));
});

test('securable outlier warning anchors to the median', () => {
  const listings: TradeListing[] = [10, 100, 105, 110, 115, 120].map((amt, i) => ({
    listingId: `l${i}`, itemName: null, baseType: 'Breach Tablet', itemLevel: null, requiredLevel: null, corrupted: false, priceAmount: amt, priceCurrency: 'exalted',
    priceExalted: amt, saleType: 'securable', fee: 120, whisper: null, accountName: `acct_${i}`, online: true, indexedAt: null, pobItemText: null, modLines: [],
  }));
  const res = summarizePriceCheck(listings, { league: 'Forbidden Rites' });
  assert.ok(res.fixerWarnings.length);
  assert.ok(res.fixerWarnings[0].en.includes('anchor to median'));
  assert.ok(!res.fixerWarnings[0].en.includes('verify Instant Buyout'));
  assert.equal(res.distribution.securableMinExalted, 10);
});

// ---------------------------------------------------------------------------------------------
// Advisor (economy routing, trade2 ladder, dedupe)

function fixerFetch() {
  const fixer = (id: string) => ({
    id, listing: { price: { amount: 1, currency: 'exalted' }, account: { name: 'FixerGuy#0001', online: null }, whisper: '@Fixer hi' },
    item: { name: 'Brood Locket', baseType: 'Gold Amulet', rarity: 'Rare', ilvl: 81 },
  });
  return {
    result: [fixer('id1'), fixer('id2'), fixer('id3'), {
      id: 'id4', listing: { price: { amount: 25, currency: 'exalted' }, fee: 8500, account: { name: 'HonestSeller#9999', online: null } },
      item: { name: 'Honest Torc', baseType: 'Gold Amulet', rarity: 'Rare', ilvl: 82, explicitMods: [{ description: '+30 to [Spirit]', domain: 'explicit' }] },
    }],
  };
}

test('advisor routes bulk items to poe2scout and dedupes trade2 fixers', async () => {
  const econ = stubEconomy({ price: q => q.includes('Uncut Skill Gem') ? quote('uncut-skill-gem-19', q, 45, 0.1) : null });
  const log: HttpRequest[] = [];
  const http = fakeHttp(req => {
    if (req.bucket === 'trade-search') return { id: 'q_stub_123', total: 4, result: ['id1', 'id2', 'id3', 'id4'] };
    if (req.bucket === 'trade-fetch') return fixerFetch();
    throw new Error(`unexpected ${req.url}`);
  }, log);
  const adv = new TradeAdvisor({ economy: econ, trade2: new Trade2Client({ http, economy: econ }) });

  const gem = await adv.priceCheckItem(FIXTURE_13_UNCUT_SKILL_GEM);
  assert.equal(gem.estimatedExalted, 45);
  assert.equal(gem.queryStrategy, 'economy');
  assert.equal(log.length, 0);

  const rare = await adv.priceCheckItem(FIXTURE_04_AMULET_CATALYST_ANOINT, { securableOnly: false });
  const search = log.find(r => r.bucket === 'trade-search');
  assert.ok(search);
  assert.ok(search.url.startsWith('https://www.pathofexile.com/api/trade2/search/poe2/'));
  assert.deepEqual((search.body as { query: { status: unknown } }).query.status, { option: 'available' });
  assert.equal(rare.distribution.countTotal, 4);
  assert.equal(rare.distribution.countDeduplicated, 2);
  assert.equal(rare.distribution.countSecurable, 1);
  assert.equal(rare.distribution.securableMinExalted, 25);
  assert.ok(rare.fixerWarnings.length);
  const honest = rare.listings.find(l => l.listingId === 'id4');
  assert.ok(honest);
  assert.equal(honest.saleType, 'securable');
  assert.ok(honest.pobItemText?.includes('+30 to Spirit'));
});

test('advisor relaxes the ladder until 3 securable comparables', async () => {
  const econ = stubEconomy({ chaos: 12 });
  const searches: Array<{ query: { status: unknown } }> = [];
  const log: HttpRequest[] = [];
  const http = fakeHttp(req => {
    if (req.bucket === 'trade-search') {
      searches.push(req.body as { query: { status: unknown } });
      return searches.length === 1 ? { id: 'q_empty', total: 0, result: [] } : { id: 'q_relaxed', total: 12, result: ['id1', 'id2', 'id3', 'id4'] };
    }
    return { result: [listingRow('id1', 'acct_1', 100), listingRow('id2', 'acct_2', 120), listingRow('id3', 'acct_3', 140), listingRow('id4', 'acct_4', 160)] };
  }, log);
  const adv = new TradeAdvisor({ economy: econ, trade2: new Trade2Client({ http, economy: econ, realm: 'tw' }) });
  const res = await adv.priceCheckItem(BREACH_TABLET_4MOD);
  assert.equal(searches.length, 2);
  assert.ok(searches.every(s => JSON.stringify(s.query.status) === JSON.stringify({ option: 'securable' })));
  assert.equal(res.queryStrategy, 'relaxed_core');
  assert.equal(res.relaxationSteps, 1);
  assert.equal(res.distribution.countSecurable, 4);
  assert.equal(res.recommendedMarketValueExalted, 130);
  assert.ok(res.matchedFilters.some(f => f.includes('Wombgifts')));
  assert.ok(res.droppedFilters.some(f => f.includes('Gold')));
  assert.ok(log.every(r => r.url.startsWith('https://pathofexile.tw/')));
  assert.ok(res.tradeUrl?.startsWith('https://pathofexile.tw/trade2/search/poe2/'));
});

test('offline dump triage buckets', async () => {
  const adv = new TradeAdvisor({ economy: stubEconomy(), trade2: new Trade2Client({ http: fakeHttp(() => { throw new Error('no network'); }) }) });
  const dump = [FIXTURE_08_UNIDENTIFIED_TIER_RING, FIXTURE_16_JEWEL_UNREVEALED_DESECRATED, FIXTURE_09_WAYSTONE_T16, FIXTURE_15_ACTIVE_SKILL_GEM, FIXTURE_13_UNCUT_SKILL_GEM];
  const rep = await adv.triageClipboardDump(dump, { liveTrade: false });
  assert.equal(rep.totalItems, 5);
  assert.deepEqual(rep.entries.map(e => e.bucket), ['high_variance_id_or_unveil', 'high_variance_id_or_unveil', 'sell_instant', 'sell_instant', 'salvage_or_vendor']);
  assert.equal(rep.entries[0].priceSource, 'heuristic_offline');
  assert.equal(rep.entries[0].itemLabel, 'Unidentified (Tier 4) Magic Sapphire Ring [ilvl 54]');
  assert.ok(rep.entries.every(e => e.recommendedNextStep.zh && e.recommendedNextStep.en && e.rationale.zh));
  assert.deepEqual(rep.countsByBucket, { sell_instant: 2, craft_finish_ev: 0, high_variance_id_or_unveil: 2, salvage_or_vendor: 1 });
  const joined = rep.entries.map(e => e.rationale.en).join('\n');
  assert.ok(joined.includes('Unrevealed Desecrated'));
});

// ---------------------------------------------------------------------------------------------
// Arbitrage

test('Alva gold fees and round trips', () => {
  assert.equal(estimateAlvaGoldPerUnit('simulacrum-splinter', 4.6), 3);
  assert.equal(estimateAlvaGoldPerUnit('exalted', 1), 120);
  assert.equal(estimateAlvaGoldPerUnit('chaos', 36), 160);
  assert.equal(estimateAlvaGoldPerUnit('vaal-cultivation-orb', 1800), 250);
  assert.equal(estimateAlvaGoldPerUnit('divine', 450), 800);
  assert.equal(estimateAlvaGoldPerUnit('omen-of-whittling', 6400), 800);
  assert.equal(estimateAlvaGoldPerUnit('mirror', 500_000), 25_000);
  assert.equal(estimateLegGold('vaal-cultivation-orb', 1, 1800) + estimateLegGold('divine', 4, 450), 3450);
  const divEx = estimateLegGold('exalted', 450, 1) + estimateLegGold('divine', 1, 450);
  assert.equal(divEx, 54_800);
  assert.ok(Math.abs(computeProfitPer10kGold(9, divEx) - 1.64) < 0.05);
  const runeGold = estimateLegGold('greater-iron-rune', 2, 15.1) + estimateLegGold('masterwork-rune', 2, 1050) + estimateLegGold('orb-of-extraction', 1, 710)
    + estimateLegGold('artificers', 2, 10.7) + estimateLegGold('divine', 10.5, 450);
  assert.ok(runeGold > 10_000);
  assert.ok(computeProfitPer10kGold(1800, runeGold) > 1000);
});

function exchangeEntry(id: string, account: string, online: boolean, haveCurr: string, haveAmt: number, wantCurr: string, wantAmt: number, stock: number) {
  return {
    id,
    listing: {
      account: { name: account, online: online ? { league: 'Forbidden Rites' } : null },
      offers: [{ exchange: { currency: haveCurr, amount: haveAmt }, item: { currency: wantCurr, amount: wantAmt, stock, id } }],
    },
  };
}

test('live exchange: shark / misclick defence and triangular cycle', async () => {
  const books: Record<string, unknown[]> = {
    'divine|exalted': [
      exchangeEntry('off_offline', 'DeadBot#0001', false, 'divine', 1, 'exalted', 470, 500),
      exchangeEntry('off_misclick', 'Oops#1111', true, 'divine', 15, 'exalted', 1, 20),
      exchangeEntry('off_shark_bid', 'Hunterer#2308', true, 'divine', 1, 'exalted', 100, 4000),
    ],
    'exalted|divine': [exchangeEntry('off_ex_to_div', 'Hunterer#2308', true, 'exalted', 455, 'divine', 1, 50)],
    'divine|chaos': [exchangeEntry('off_div_to_c', 'MakerA#1001', true, 'divine', 1, 'chaos', 13.5, 120)],
    'chaos|divine': [exchangeEntry('off_c_to_div', 'MakerB#1002', true, 'chaos', 14, 'divine', 1, 40)],
    'chaos|exalted': [exchangeEntry('off_c_to_ex', 'MakerC#1003', true, 'chaos', 1, 'exalted', 36, 2000)],
    'exalted|chaos': [exchangeEntry('off_ex_to_c', 'MakerD#1004', true, 'exalted', 37, 'chaos', 1, 300)],
  };
  const statuses: string[] = [];
  const scoutRefs = [{ ApiId: 'exalted', RelativePrice: 1 }, { ApiId: 'chaos', RelativePrice: 36 }, { ApiId: 'divine', RelativePrice: 450 }];
  const scoutItems = [
    { ItemId: 1, ApiId: 'exalted', Text: 'Exalted Orb', CategoryApiId: 'currency', CurrentPrice: 1 },
    { ItemId: 2, ApiId: 'chaos', Text: 'Chaos Orb', CategoryApiId: 'currency', CurrentPrice: 36 },
    { ItemId: 3, ApiId: 'divine', Text: 'Divine Orb', CategoryApiId: 'currency', CurrentPrice: 450 },
  ];
  const http = fakeHttp(req => {
    if (req.url.endsWith('/ReferenceCurrencies')) return scoutRefs;
    if (req.url.endsWith('/Items')) return scoutItems;
    if (req.bucket === 'trade-exchange') {
      const q = (req.body as { query: { status: { option: string }; have: string[]; want: string[] } }).query;
      statuses.push(q.status.option);
      const rows = books[`${q.have[0]}|${q.want[0]}`] ?? [];
      return { id: `ex_${q.have[0]}_${q.want[0]}`, total: rows.length, result: rows };
    }
    throw new Error(`unexpected ${req.url}`);
  });
  const econ = new EconomyService({ http, now: () => 1000 });
  const scanner = new ArbitrageScanner({ economy: econ, trade2: new Trade2Client({ http, economy: econ }) });
  const [quotes, opps, traps] = await scanner.scanLiveOrderBooksAndTriangles({ league: 'Forbidden Rites' });
  assert.deepEqual(statuses, Array(6).fill('online'));
  const dq = quotes.find(q => q.pair === 'divine/exalted');
  assert.ok(dq);
  assert.equal(dq.bestBidQuotePerBase, 100);
  assert.equal(dq.bestAskQuotePerBase, 455);
  for (const f of ['misclick_outlier_filtered', 'same_account_two_sided_maker', 'shark_bid_trap']) assert.ok(dq.flags.includes(f), f);
  assert.ok(traps.some(t => t.kind === 'shark_or_misclick_book' && t.itemOrPair === 'divine/exalted'));
  const tri = opps.filter(o => o.mechanism === 'triangular_cycle');
  assert.equal(tri.length, 1);
  assert.ok(Math.abs(tri[0].roiPct - 6.81) < 0.05);
  assert.ok(Math.abs(tri[0].grossProfitExalted - 30.66) < 0.5);
  assert.ok(tri[0].goldPerCycleEst > 45_000);
  assert.ok(tri[0].steps.every(s => s.zh && s.en));
});

function crossedBook(snap: LeagueSnapshot, quoteC: string, askHave: number, askWant: number) {
  const bid: ExchangeOffer = { listingId: 'bid', accountName: 'buyer', online: true, stock: 1000, haveCurrency: 'chaos', haveAmount: 1, wantCurrency: quoteC, wantAmount: 40, havePerWant: 1 / 40 };
  const ask: ExchangeOffer = { listingId: 'ask', accountName: 'seller', online: true, stock: 1000, haveCurrency: quoteC, haveAmount: askHave, wantCurrency: 'chaos', wantAmount: askWant, havePerWant: 30 };
  const queue = [bid, ask];
  return scanLiveOrderBooksAndTriangles(async () => {
    const off = queue.shift()!;
    return { id: off.listingId, league: 'Forbidden Rites', total: 1, offers: [off] };
  }, snap, { pairs: [['chaos', quoteC]] });
}

test('crossed book needs a priced quote currency', async () => {
  for (const rate of [null, 0, -1, Infinity, NaN, 1]) {
    const snap = snapshot();
    if (rate !== null) snap.rates.ratesInExalted.token = rate;
    const [quotes, opps] = await crossedBook(snap, 'token', 30, 1);
    assert.ok(Math.abs((quotes[0].crossedTakerProfitPct ?? 0) - 33.33) < 0.01);
    if (rate === 1) {
      const crossed = opps.find(o => o.id === 'book_cross:chaos_token');
      assert.equal(crossed?.grossProfitExalted, 10);
    } else {
      assert.ok(quotes[0].flags.includes('unpriced_currency:token'));
      assert.deepEqual(opps, []);
    }
  }
  const huge = snapshot([], { chaosExalted: 1e308, ratesInExalted: { token: 5e306 } });
  const [hq, ho] = await crossedBook(huge, 'token', 30, 1);
  assert.ok(Math.abs((hq[0].crossedTakerProfitPct ?? 0) - 33.33) < 0.01);
  assert.deepEqual(ho, []);
  for (const [have, want] of [[0, 1], [-1, 1], [NaN, 1], [1, Infinity], [1e308, 1e-308], [5e-324, 1]]) {
    const [q, o] = await crossedBook(snapshot(), 'exalted', have, want);
    assert.equal(q[0].bestBidQuotePerBase, 40);
    assert.equal(q[0].bestAskQuotePerBase, null);
    assert.deepEqual(o, []);
  }
  assert.throws(() => scanDeterministicConversions(snapshot([], { divineExalted: 0 })), /divine_exalted must be finite and positive/);
});

test('rune reforge needs observed volume on both legs', () => {
  const cases: Array<[number, number | null, number | null, boolean]> = [
    [2, 2, 2, true], [2, 1.999, 2, false], [2, 2, 1.999, false], [2, NaN, 2, false], [2, 2, Infinity, false], [0, null, 2, false], [0, 0, 2, true],
  ];
  for (const [floor, src, out, expected] of cases) {
    const snap = snapshot([entry('lesser-iron-rune', 1, src), entry('iron-rune', 10, out)]);
    const [opps, traps] = scanDeterministicConversions(snap, { minVolumeDivine: floor, includeEncounterGated: false });
    assert.equal(opps.some(o => o.id === 'reforge_rune:lesser-iron-rune'), expected, `${floor} ${src} ${out}`);
    assert.ok(traps.some(t => t.itemOrPair === '3x Greater Rune -> Perfect Rune'));
  }
});

test('compounding ladder climbs within the gold budget', () => {
  const mk = (id: string, cost: number, profit: number, gold: number, vol: number): ArbitrageOpportunity => ({
    id, title: { zh: id, en: id }, mechanism: 'deterministic_conversion', executableInHideout: true, isDeterministic: true, inputs: [], outputs: [],
    inputCostExalted: cost, outputValueExalted: cost + profit, grossProfitExalted: profit, grossProfitDivine: profit / 450, roiPct: (profit / cost) * 100,
    unitsTradedPerCycle: 4, goldPerCycleEst: gold, profitExPer10kGold: computeProfitPer10kGold(profit, gold), minLegVolumeDivine: vol, minLegUnitsTraded: 0,
    primaryDenomination: 'divine', steps: [], riskNotes: [],
  });
  const rep = buildCompoundingLadder([mk('small', 100, 30, 600, 20), mk('mid', 900, 250, 1500, 40), mk('big', 4500, 1500, 3000, 60)], {
    startingExalted: 250, goldBudget: 80_000, targetDivine: 50, divineExalted: 450, chaosExalted: 36, league: 'Forbidden Rites',
  });
  assert.ok(rep.rungs.length >= 2);
  assert.equal(rep.rungs[0].opportunityId, 'small');
  assert.ok(rep.finalBankrollExalted > rep.startingExalted);
  assert.ok(rep.totalGoldSpent <= 80_000);
  assert.equal(rep.totalGoldSpent + rep.remainingGold, 80_000);
  assert.ok(rep.skippedHighCapitalOrGoldPlays[0].en.startsWith('Blocked 1 Divine <-> 450 Exalted churn (~54,800 Gold/cycle'));
  assert.throws(() => buildCompoundingLadder([], { startingExalted: 0, goldBudget: 1, targetDivine: 1, divineExalted: 450, chaosExalted: 36, league: 'x' }), /starting_exalted/);
});

// ---------------------------------------------------------------------------------------------
// poe2scout economy + public tool facade

const SCOUT_REFS = [{ ApiId: 'exalted', RelativePrice: 1 }, { ApiId: 'chaos', RelativePrice: 36 }, { ApiId: 'divine', RelativePrice: 450 }];
const SCOUT_ITEMS = [
  { ItemId: 1, ApiId: 'exalted', Text: 'Exalted Orb', CategoryApiId: 'currency', CurrentPrice: 1 },
  { ItemId: 2, ApiId: 'chaos', Text: 'Chaos Orb', CategoryApiId: 'currency', CurrentPrice: 36 },
  { ItemId: 3, ApiId: 'divine', Text: 'Divine Orb', CategoryApiId: 'currency', CurrentPrice: 450 },
  { ItemId: 4, ApiId: 'omen-of-whittling', Text: 'Omen of Whittling', CategoryApiId: 'ritual', CurrentPrice: 6400 },
];

test('EconTools: poe2scout snapshot, cache TTL, rates and budgets', async () => {
  const log: HttpRequest[] = [];
  let clock = 1000;
  const http = fakeHttp(req => {
    if (req.url.endsWith('/ReferenceCurrencies')) return SCOUT_REFS;
    if (req.url.endsWith('/Items')) return SCOUT_ITEMS;
    throw new Error(`unexpected ${req.url}`);
  }, log);
  const tools = new EconTools({ http, now: () => clock });
  const rates = await tools.currencyPrice('rates');
  assert.equal(rates.kind, 'rates');
  assert.equal(rates.divineExalted, 450);
  assert.equal(rates.chaosExalted, 36);
  const whit = await tools.currencyPrice('omen of whittling');
  assert.equal(whit.kind, 'quote');
  if (whit.kind === 'quote') {
    assert.equal(whit.exalted, 6400);
    assert.ok(Math.abs((whit.divine ?? 0) - 6400 / 450) < 1e-6);
    assert.equal(whit.referenceRates.divineExalted, 450);
  }
  assert.ok(log.every(r => r.url.startsWith('https://api.poe2scout.com/') && r.bucket === 'scout'));
  const before = log.length;
  await tools.currencyPrice('divine orb');
  assert.equal(log.length, before, 'served from the in-memory cache');
  clock += 901;
  await tools.currencyPrice('divine orb');
  assert.ok(log.length > before, 'refetched after the 900 s TTL');

  assert.deepEqual(parseUnifiedBudget('5d'), [5, 'div']);
  assert.deepEqual(parseUnifiedBudget('500ex'), [500, 'ex']);
  assert.deepEqual(parseUnifiedBudget(250), [250, 'ex']);
  assert.equal(parseUnifiedBudget('  '), null);
  assert.throws(() => parseUnifiedBudget('-3'));
  await assert.rejects(tools.farmingStrategy({ stage: 'late' }), /Unsupported stage/);

  const parsed = tools.parseItem(FIXTURE_04_AMULET_CATALYST_ANOINT);
  assert.ok(parsed.pobItemText.startsWith('Rarity: RARE'));
  const boss = await tools.bossEv({ encounter: 'xesht' });
  assert.equal(boss.encounters.length, 1);
  assert.equal(boss.divineExalted, 450);
});
