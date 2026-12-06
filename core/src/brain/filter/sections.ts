// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
// Strictness policies, offline economy baseline and the native filter's section emitters (poe2brain filters/sections.py).

import { ARMOUR_FILTER_CLASSES, OFFHAND_FILTER_CLASSES, WEAPON_FILTER_CLASSES, queryTopBasesForContext } from './coop.ts';
import type { FilterGamedataIndex } from './grammar.ts';
import type { SoundPackManifest } from './soundpacks.ts';
import { L, POE2_PATCH, beamLine, colorTokens, iconLine, pySorted } from './types.ts';
import type { BuildFilterContext, Localized, StrictnessTier, TierVisualStyle, VisualThemeSpec } from './types.ts';

export type StrictnessPolicy = {
  minCurrencyEx: number;
  minEndgameWaystoneTier: number;
  minGoldStackEndgame: number;
  minUncutGemLevel: number;
  minUnidTierGeneric: number;
  minUnidTierBuild: number;
  hideEndgameNormalMagicGear: boolean;
  hideEndgameUntieredRares: boolean;
  hideCampaignClutter: boolean;
  showRoutineSalvage: boolean;
  hideEndgameTrashFlasksJewellery: boolean;
  genericUniqueTier: string;
};

function pol(p: StrictnessPolicy): StrictnessPolicy {
  return p;
}

export const STRICTNESS_POLICIES: Readonly<Record<StrictnessTier, StrictnessPolicy>> = {
  soft: pol({ minCurrencyEx: 0.0, minEndgameWaystoneTier: 1, minGoldStackEndgame: 1, minUncutGemLevel: 1, minUnidTierGeneric: 2, minUnidTierBuild: 2, hideEndgameNormalMagicGear: false, hideEndgameUntieredRares: false, hideCampaignClutter: false, showRoutineSalvage: true, hideEndgameTrashFlasksJewellery: false, genericUniqueTier: 'a' }),
  regular: pol({ minCurrencyEx: 0.15, minEndgameWaystoneTier: 1, minGoldStackEndgame: 50, minUncutGemLevel: 5, minUnidTierGeneric: 2, minUnidTierBuild: 2, hideEndgameNormalMagicGear: true, hideEndgameUntieredRares: false, hideCampaignClutter: false, showRoutineSalvage: true, hideEndgameTrashFlasksJewellery: false, genericUniqueTier: 'a' }),
  semi_strict: pol({ minCurrencyEx: 0.45, minEndgameWaystoneTier: 5, minGoldStackEndgame: 150, minUncutGemLevel: 12, minUnidTierGeneric: 3, minUnidTierBuild: 2, hideEndgameNormalMagicGear: true, hideEndgameUntieredRares: false, hideCampaignClutter: false, showRoutineSalvage: true, hideEndgameTrashFlasksJewellery: false, genericUniqueTier: 'b' }),
  strict: pol({ minCurrencyEx: 1.25, minEndgameWaystoneTier: 10, minGoldStackEndgame: 400, minUncutGemLevel: 16, minUnidTierGeneric: 3, minUnidTierBuild: 3, hideEndgameNormalMagicGear: true, hideEndgameUntieredRares: true, hideCampaignClutter: false, showRoutineSalvage: true, hideEndgameTrashFlasksJewellery: true, genericUniqueTier: 'b' }),
  very_strict: pol({ minCurrencyEx: 3.5, minEndgameWaystoneTier: 13, minGoldStackEndgame: 800, minUncutGemLevel: 18, minUnidTierGeneric: 4, minUnidTierBuild: 3, hideEndgameNormalMagicGear: true, hideEndgameUntieredRares: true, hideCampaignClutter: true, showRoutineSalvage: false, hideEndgameTrashFlasksJewellery: true, genericUniqueTier: 'd' }),
  uber_strict: pol({ minCurrencyEx: 10.0, minEndgameWaystoneTier: 15, minGoldStackEndgame: 1500, minUncutGemLevel: 19, minUnidTierGeneric: 5, minUnidTierBuild: 4, hideEndgameNormalMagicGear: true, hideEndgameUntieredRares: true, hideCampaignClutter: true, showRoutineSalvage: false, hideEndgameTrashFlasksJewellery: true, genericUniqueTier: 'd' }),
};

export const STRICTNESS_LABELS: Readonly<Record<StrictnessTier, Localized>> = {
  soft: L('Soft', '寬鬆'),
  regular: L('Regular', '一般'),
  semi_strict: L('Semi-strict', '半嚴格'),
  strict: L('Strict', '嚴格'),
  very_strict: L('Very strict', '非常嚴格'),
  uber_strict: L('Uber strict', '極度嚴格'),
};

/** Offline Patch 0.5.5 Exalted-equivalent baseline used when no live prices are supplied. */
export const OFFLINE_BASELINE_EXALTED: Readonly<Record<string, number>> = {
  'Mirror of Kalandra': 250_000.0,
  "Hinekora's Lock": 35_000.0,
  "Zarokh's Reliquary Key: Temporalis": 95_000.0,
  "Zarokh's Reliquary Key: Against the Darkness": 1_800.0,
  'Divine Orb': 420.0,
  'Fracturing Orb': 650.0,
  "Perfect Jeweller's Orb": 520.0,
  'Perfect Exalted Orb': 480.0,
  'Perfect Chaos Orb': 320.0,
  'Vaal Cultivation Orb': 310.0,
  'Omen of Whittling': 900.0,
  'Omen of Light': 780.0,
  'Omen of Sinistral Erasure': 620.0,
  'Omen of Dextral Erasure': 620.0,
  'Omen of Sinistral Annulment': 540.0,
  'Omen of Dextral Annulment': 540.0,
  'Omen of Corruption': 140.0,
  'Omen of Sanctification': 160.0,
  'Omen of Sinistral Crystallisation': 85.0,
  'Omen of Dextral Crystallisation': 85.0,
  'Azmeri Reliquary Key': 220.0,
  'Origin Core': 180.0,
  'Origin Cradle': 120.0,
  'Ancient Jawbone': 95.0,
  'Ancient Rib': 95.0,
  'Ancient Collarbone': 95.0,
  "Greater Jeweller's Orb": 45.0,
  'Greater Exalted Orb': 32.0,
  'Greater Chaos Orb': 24.0,
  'Primary Calamity Fragment': 55.0,
  'Secondary Calamity Fragment': 48.0,
  'Tertiary Calamity Fragment': 48.0,
  'Ancient Crisis Fragment': 65.0,
  'Weathered Crisis Fragment': 42.0,
  'Faded Crisis Fragment': 42.0,
  'Orb of Annulment': 28.0,
  'Orb of Chance': 14.0,
  'Chaos Orb': 6.5,
  "Gemcutter's Prism": 8.0,
  "Glassblower's Bauble": 4.5,
  'Exalted Orb': 1.0,
  'Vaal Orb': 1.8,
  'Orb of Alchemy': 1.2,
  'Regal Orb': 0.65,
  "Artificer's Orb": 0.8,
  "Lesser Jeweller's Orb": 0.6,
  "Armourer's Scrap": 0.35,
  "Blacksmith's Whetstone": 0.35,
  "Arcanist's Etcher": 0.45,
  'Orb of Augmentation': 0.08,
  'Orb of Transmutation': 0.05,
  'Scroll of Wisdom': 0.02,
};

export const CHANCING_BASES_055 = ['Stellar Amulet', 'Heavy Belt', 'Sapphire Ring', 'Gold Ring', 'Emerald Ring', 'Solar Amulet'] as const;
export const ENDGAME_JEWELLERY_BASES_055 = ['Breach Ring', 'Amethyst Ring', 'Prismatic Ring', 'Stellar Amulet', 'Solar Amulet', 'Heavy Belt', 'Utility Belt'] as const;
export const META_CRAFTING_BASES_055 = ['Gemini Bow', 'Warmonger Bow', 'Attuned Wand', 'Siphoning Wand', 'Galvanic Wand', 'Slicing Quarterstaff', 'Crackling Quarterstaff', 'Omen Sceptre', 'Rattling Sceptre'] as const;
export const ULTIMATE_FLASKS_055 = ['Ultimate Life Flask', 'Ultimate Mana Flask'] as const;

export const CHASE_UNIQUE_BASELINE_EXALTED: ReadonlyArray<readonly [string, number]> = [
  ['Silk Robe', 650_000.0],
  ['Stellar Amulet', 45_000.0],
  ['Heavy Belt', 32_000.0],
  ['Emerald', 2_000.0],
  ['Sapphire', 1_500.0],
  ['Ruby', 1_500.0],
  ['Time-Lost Diamond', 25_000.0],
  ['Diamond', 8_000.0],
  ['Furtive Wraps', 4_500.0],
  ['Utility Belt', 18_000.0],
  ['Armoured Cap', 1_800.0],
];

const HIGHLIGHT_055_CANDIDATES = [
  "Zarokh's Reliquary Key: Temporalis", "Zarokh's Reliquary Key: Against the Darkness", 'Azmeri Reliquary Key', 'Origin Core', 'Origin Cradle',
  'Primary Calamity Fragment', 'Secondary Calamity Fragment', 'Tertiary Calamity Fragment', 'Ancient Crisis Fragment',
  'Weathered Crisis Fragment', 'Faded Crisis Fragment', 'Preserved Vertebrae',
];

const FUNGIBLE_FILTER_CLASSES: ReadonlySet<string> = new Set([
  'Stackable Currency', 'Omen', 'Augment', 'Tablet', 'Pinnacle Keys', 'Vault Keys', 'Breachstones', 'Map Fragments',
  'Trial Coins', 'Inscribed Ultimatum', 'Wombgifts',
]);

const SSF_CORE_CURRENCIES: ReadonlySet<string> = new Set(['Exalted Orb', 'Regal Orb', 'Orb of Alchemy', 'Vaal Orb', "Artificer's Orb", "Lesser Jeweller's Orb"]);

export function quoteList(items: Iterable<string>): string {
  return pySorted(new Set(items)).map(x => `"${x}"`).join(' ');
}

type SoundOpts = { soundPack?: SoundPackManifest | null; requireCustomSounds?: boolean };

export function styleLines(style: TierVisualStyle, o: SoundOpts = {}): string[] {
  const lines = [
    `\tSetFontSize ${style.fontSize}`,
    `\tSetTextColor ${colorTokens(style.textColor)}`,
    `\tSetBorderColor ${colorTokens(style.borderColor)}`,
    `\tSetBackgroundColor ${colorTokens(style.backgroundColor)}`,
  ];
  const clip = o.soundPack ? o.soundPack.clips[style.tier] : undefined;
  if (style.builtinSoundId !== null && !(clip && o.requireCustomSounds)) lines.push(`\tPlayAlertSound ${style.builtinSoundId} ${style.soundVolume}`);
  if (clip) lines.push(`\t${o.requireCustomSounds ? 'CustomAlertSound' : 'CustomAlertSoundOptional'} "${clip.relativeFilterPath}" ${style.soundVolume}`);
  if (style.beam) lines.push(`\t${beamLine(style.beam)}`);
  if (style.minimapIcon) lines.push(`\t${iconLine(style.minimapIcon)}`);
  return lines;
}

export function renderShowBlock(metaType: string, metaTier: string, conditions: readonly string[], style: TierVisualStyle, o: SoundOpts & { sectionComment?: string | null } = {}): string {
  const out: string[] = [];
  if (o.sectionComment) out.push(`# ${o.sectionComment}`);
  out.push(`Show # $type->${metaType} $tier->${metaTier}`);
  for (const c of conditions) out.push(`\t${c}`);
  out.push(...styleLines(style, o));
  return out.join('\n');
}

const hideBlock = (lines: string[]) => lines.join('\n');

export function emitHeaderBanner(o: { filterName: string; strictness: StrictnessTier; theme: VisualThemeSpec; soundPack: SoundPackManifest | null; league: string; liveEconomy: boolean }): string {
  const priceSource = o.liveEconomy ? o.league : `offline ${POE2_PATCH} reference prices`;
  const bar = '#' + '='.repeat(95);
  return [
    bar,
    `# Poe2Auto Loot Filter (based on poe2brain, GPL-3.0-only) — PoE2 Patch ${POE2_PATCH} (${priceSource})`,
    `# FILTER:     ${o.filterName}`,
    `# STRICTNESS: ${o.strictness}`,
    `# THEME:      ${o.theme.id} (${o.theme.name.en})`,
    `# SOUNDPACK:  ${o.soundPack ? o.soundPack.packId : 'builtin_poe2'}`,
    bar,
  ].join('\n');
}

/** Patch 0.5.5 economy + PoB2 build override blocks (also injected into NeverSink restyles). */
export function emitOverrideBlocks(
  index: FilterGamedataIndex, theme: VisualThemeSpec,
  o: SoundOpts & { strictness?: StrictnessTier; buildContext?: BuildFilterContext | null; pricesEx?: Readonly<Record<string, number>> | null; includeEconomy?: boolean } = {},
): string[] {
  const blocks: string[] = [];
  const priceMap = o.pricesEx ?? OFFLINE_BASELINE_EXALTED;
  const policy = STRICTNESS_POLICIES[o.strictness ?? 'semi_strict'];
  const snd = { soundPack: o.soundPack, requireCustomSounds: o.requireCustomSounds };

  const keyTiers: Record<string, string[]> = { s_plus: [], s: [], a: [], b: [] };
  for (const nm of o.includeEconomy ?? true ? HIGHLIGHT_055_CANDIDATES : []) {
    if (!index.basetypeToClasses.has(nm) || index.dormantOrRemovedBasetypes.has(nm)) continue;
    const val = Number(priceMap[nm] ?? 35.0);
    if (val >= 400) keyTiers.s_plus!.push(nm);
    else if (val >= 90) keyTiers.s!.push(nm);
    else if (val >= 20) keyTiers.a!.push(nm);
    else if (val >= policy.minCurrencyEx) keyTiers.b!.push(nm);
  }
  for (const tk of ['s_plus', 's', 'a', 'b']) {
    if (!keyTiers[tk]!.length) continue;
    blocks.push(renderShowBlock('poe2auto_055_drops', tk, [`BaseType == ${quoteList(keyTiers[tk]!)}`], theme.tiers[tk]!,
      { ...snd, sectionComment: `Patch ${POE2_PATCH} Economy Priority (${tk.toUpperCase()})` }));
  }

  const bc = o.buildContext;
  if (bc) {
    const [topWeapons, topArmours] = queryTopBasesForContext(bc, index);
    const bStyle = theme.tiers.build_upgrade!;
    const wClasses = [...bc.weaponFilterClasses, ...bc.offhandFilterClasses].filter(c => index.validFilterClasses.has(c));
    if (topWeapons.length) {
      blocks.push(renderShowBlock('build_upgrade', 'pob_top_weapons_ilvl81',
        ['Rarity Normal Magic Rare', `BaseType == ${quoteList(topWeapons)}`, 'ItemLevel >= 81'], bStyle,
        { ...snd, sectionComment: `PoB2 Build Priority (${bc.ascendancyName || bc.className || 'Slot'} — ${bc.mainSkill || 'Main Skill'})` }));
    }
    if (topArmours.length) {
      blocks.push(renderShowBlock('build_upgrade', 'pob_top_armours_ilvl82',
        ['Rarity Normal Magic Rare', `BaseType == ${quoteList(topArmours)}`, 'ItemLevel >= 82'], bStyle, snd));
    }
    if (wClasses.length) {
      blocks.push(renderShowBlock('build_upgrade', 'pob_unid_tiered_weapons',
        [`Class == ${quoteList(wClasses)}`, 'Rarity Rare', `UnidentifiedItemTier >= ${policy.minUnidTierBuild}`], bStyle, snd));
    }
    if (bc.uncappedResists.length) {
      const charmFor: Record<string, string> = { fire: 'Ruby Charm', cold: 'Sapphire Charm', lightning: 'Topaz Charm', chaos: 'Amethyst Charm' };
      const charms = bc.uncappedResists.filter(r => r in charmFor && index.basetypeToClasses.has(charmFor[r]!)).map(r => charmFor[r]!);
      if (charms.length) {
        blocks.push(renderShowBlock('build_upgrade', 'pob_uncapped_resist_charms',
          ['Class == "Charms"', `BaseType == ${quoteList(charms)}`, 'ItemLevel >= 65'], theme.tiers.b!, snd));
      }
    }
    const hay = `${bc.ascendancyName ?? ''} ${bc.partyMembers.join(' ')}`.toLowerCase();
    if (hay.includes('spirit walker') || hay.includes('shaman')) {
      const idols = pySorted([...index.livePoe2Basetypes].filter(bt => bt.includes('Idol')
        && (index.basetypeToClasses.get(bt)?.has('Augment') ?? false) && !index.dormantOrRemovedBasetypes.has(bt)));
      if (idols.length) {
        blocks.push(renderShowBlock('build_upgrade', 'pob_azmeri_idols', ['Class == "Augment"', `BaseType == ${quoteList(idols)}`], bStyle,
          { ...snd, sectionComment: 'Azmeri Companion & Bonded Idol Priority' }));
      }
    }
  }
  return blocks;
}

export type TierBuckets = Record<'s_plus' | 's' | 'a' | 'b' | 'c' | 'd' | 'hide', string[]>;

export function bucketFungibleEconomyItems(index: FilterGamedataIndex, pricesEx: Readonly<Record<string, number>>, policy: StrictnessPolicy, league: string): [TierBuckets, number] {
  const buckets: TierBuckets = { s_plus: [], s: [], a: [], b: [], c: [], d: [], hide: [] };
  let count = 0;
  const ssf = league.toLowerCase().includes('ssf');
  for (const bt of pySorted(index.livePoe2Basetypes)) {
    if (index.dormantOrRemovedBasetypes.has(bt) || bt === 'Gold') continue;
    const fcs = index.basetypeToClasses.get(bt) ?? new Set<string>();
    if (![...fcs].some(fc => FUNGIBLE_FILTER_CLASSES.has(fc))) continue;
    let ex = pricesEx[bt];
    if (ex !== undefined && ex !== null) {
      count++;
    } else if (fcs.has('Vault Keys') || fcs.has('Pinnacle Keys')) ex = 65.0;
    else if (fcs.has('Omen') || fcs.has('Tablet') || fcs.has('Breachstones')) ex = 8.0;
    else if (fcs.has('Augment')) ex = bt.includes('Soul Core') || bt.includes('Greater') ? 2.5 : 0.8;
    else ex = 0.5;

    if (ex >= 350) buckets.s_plus.push(bt);
    else if (ex >= 60) buckets.s.push(bt);
    else if (ex >= 12) buckets.a.push(bt);
    else if (ex >= 2) buckets.b.push(bt);
    else if (ex >= Math.max(0.35, policy.minCurrencyEx) || (ssf && SSF_CORE_CURRENCIES.has(bt))) buckets.c.push(bt);
    else if (ex >= policy.minCurrencyEx) buckets.d.push(bt);
    else buckets.hide.push(bt);
  }
  return [buckets, count];
}

export function emitCurrencySections(buckets: TierBuckets, theme: VisualThemeSpec, snd: SoundOpts = {}): string[] {
  const out: string[] = [];
  for (const tk of ['s_plus', 's', 'a', 'b', 'c', 'd'] as const) {
    const items = buckets[tk];
    if (!items.length) continue;
    out.push(renderShowBlock('currency', tk, [`BaseType == ${quoteList(items)}`], theme.tiers[tk]!,
      { ...snd, sectionComment: `Economy Fungibles — Tier ${tk.toUpperCase()} (${items.length} bases)` }));
  }
  if (buckets.hide.length) {
    out.push(hideBlock([
      '# Hide below-threshold low-value currency in Endgame (shown in Campaign)',
      'Hide # $type->currency $tier->exhide',
      '\tAreaLevel >= 65',
      `\tBaseType == ${quoteList(buckets.hide)}`,
      '\tSetFontSize 18',
      '\tDisableDropSound True',
    ]));
  }
  return out;
}

export function emitUniqueSections(uniqueMinMax: ReadonlyMap<string, readonly [number, number]>, policy: StrictnessPolicy, theme: VisualThemeSpec, snd: SoundOpts = {}): string[] {
  const out: string[] = [];
  const chase = [...uniqueMinMax].filter(([, [mn, mx]]) => mx >= 200 && mn >= 50).map(e => e[0]);
  const multi = [...uniqueMinMax].filter(([, [mn, mx]]) => mx >= 200 && mn < 50).map(e => e[0]);
  out.push(renderShowBlock('uniques', 'vaal_or_twice_corrupted', ['Rarity Unique', 'TwiceCorrupted True'], theme.tiers.s_plus!,
    { ...snd, sectionComment: 'Uniques — Twice-Corrupted & Chase Tiering' }));
  if (chase.length) out.push(renderShowBlock('uniques', 's_plus', ['Rarity Unique', `BaseType == ${quoteList(chase)}`], theme.tiers.s_plus!, snd));
  if (multi.length) {
    out.push(renderShowBlock('uniques', 'multispecialhigh', ['Rarity Unique', `BaseType == ${quoteList(multi)}`], theme.tiers.s!,
      { ...snd, sectionComment: 'Multi-Base Boss/Chase Unique Check (never hide shared base!)' }));
  }
  out.push(renderShowBlock('uniques', 'any_unique', ['Rarity Unique'], theme.tiers[policy.genericUniqueTier]!,
    { soundPack: policy.genericUniqueTier !== 'd' ? snd.soundPack : null, requireCustomSounds: snd.requireCustomSounds }));
  return out;
}

export function emitWaystoneSections(policy: StrictnessPolicy, theme: VisualThemeSpec, snd: SoundOpts = {}): string[] {
  const out = [renderShowBlock('waystones', 'waystone_t15_t16', ['Class == "Waystones"', 'WaystoneTier >= 15'], theme.tiers.waystone_high!,
    { ...snd, sectionComment: 'Atlas Waystones (T15+ Pinnacle Sustain & Progression)' })];
  if (policy.minEndgameWaystoneTier < 15) {
    out.push(renderShowBlock('waystones', 'waystone_prog',
      ['Class == "Waystones"', `WaystoneTier >= ${policy.minEndgameWaystoneTier}`, 'WaystoneTier <= 14'], theme.tiers.waystone_prog!, snd));
  }
  if (policy.minEndgameWaystoneTier > 1) {
    out.push(hideBlock([
      'Hide # $type->waystones $tier->exhide',
      '\tClass == "Waystones"',
      '\tAreaLevel >= 78',
      `\tWaystoneTier < ${policy.minEndgameWaystoneTier}`,
      '\tSetFontSize 18',
      '\tDisableDropSound True',
    ]));
  }
  return out;
}

export function emitGemSections(strictness: StrictnessTier, policy: StrictnessPolicy, theme: VisualThemeSpec, snd: SoundOpts = {}): string[] {
  const out = [
    renderShowBlock('gems', 'level_20_gems', ['Class == "Uncut Skill Gems" "Uncut Spirit Gems" "Skill Gems" "Support Gems"', 'GemLevel >= 20'], theme.tiers.s!,
      { ...snd, sectionComment: 'Uncut Skill/Spirit Gems (Lv20 S-Tier, Lv19 A-Tier) & Support Gems' }),
    renderShowBlock('gems', 'level_19_uncut', ['Class == "Uncut Skill Gems" "Uncut Spirit Gems"', 'ItemLevel == 19'], theme.tiers.a!, snd),
  ];
  if (policy.minUncutGemLevel < 19) {
    out.push(renderShowBlock('gems', 'uncut_progression',
      ['Class == "Uncut Skill Gems" "Uncut Spirit Gems"', `ItemLevel >= ${policy.minUncutGemLevel}`, 'ItemLevel <= 18'], theme.tiers.b!, snd));
  }
  if (strictness === 'very_strict' || strictness === 'uber_strict') {
    out.push(renderShowBlock('gems', 'uncut_support_top', ['Class == "Uncut Support Gems"', 'ItemLevel >= 4'], theme.tiers.c!));
    out.push(hideBlock([
      'Hide # $type->gems $tier->uncut_support_low',
      '\tClass == "Uncut Support Gems"',
      '\tAreaLevel >= 72',
      '\tItemLevel < 4',
      '\tSetFontSize 18',
      '\tDisableDropSound True',
    ]));
  } else {
    out.push(renderShowBlock('gems', 'uncut_support', ['Class == "Uncut Support Gems"'], theme.tiers.c!));
  }
  if (policy.minUncutGemLevel > 1) {
    out.push(hideBlock([
      'Hide # $type->gems $tier->uncut_low',
      '\tClass == "Uncut Skill Gems" "Uncut Spirit Gems"',
      '\tAreaLevel >= 70',
      `\tItemLevel < ${policy.minUncutGemLevel}`,
      '\tSetFontSize 18',
      '\tDisableDropSound True',
    ]));
  }
  return out;
}

export function emitJewelsAndCraftingSections(index: FilterGamedataIndex, strictness: StrictnessTier, policy: StrictnessPolicy, theme: VisualThemeSpec, snd: SoundOpts = {}): string[] {
  const out = [renderShowBlock('jewels_relics', 'endgame', ['Class == "Jewels" "Relics" "Expedition Logbook"'], theme.tiers.a!,
    { ...snd, sectionComment: 'Jewels, Sanctum Relics & Logbooks' })];
  const liveChancing = CHANCING_BASES_055.filter(b => index.livePoe2Basetypes.has(b));
  if (liveChancing.length && strictness !== 'uber_strict') {
    out.push(renderShowBlock('chancing', 'chance_bases', ['Rarity Normal', `BaseType == ${quoteList(liveChancing)}`], theme.tiers.chancing!,
      { ...snd, sectionComment: 'Orb of Chance Jackpot White Bases' }));
  }
  out.push(renderShowBlock('exceptional_gear', 'over_quality_21', ['Quality >= 21', 'Rarity Normal Magic Rare'], theme.tiers.a!,
    { ...snd, sectionComment: 'Exceptional Over-Quality (21%+), Over-Socket (3+), Fractured & Tiered Gear' }));
  out.push(renderShowBlock('exceptional_gear', 'over_sockets_3', ['Sockets >= 3', 'Rarity Normal Magic Rare'], theme.tiers.a!, snd));
  out.push(renderShowBlock('exceptional_gear', 'fractured', ['FracturedItem True'], theme.tiers.a!, snd));
  out.push(renderShowBlock('exceptional_gear', 'unid_tier_high', ['Rarity Rare', `UnidentifiedItemTier >= ${Math.max(4, policy.minUnidTierGeneric)}`], theme.tiers.a!, snd));
  if (policy.minUnidTierGeneric < 4) {
    out.push(renderShowBlock('exceptional_gear', 'unid_tier_mid',
      ['Rarity Rare', `UnidentifiedItemTier >= ${policy.minUnidTierGeneric}`, 'UnidentifiedItemTier <= 3'], theme.tiers.b!, snd));
  }
  const liveJewellery = ENDGAME_JEWELLERY_BASES_055.filter(b => index.livePoe2Basetypes.has(b));
  if (liveJewellery.length) {
    const ilvl = strictness === 'uber_strict' ? 82 : 81;
    out.push(renderShowBlock('crafting_bases', 'jewellery_ilvl81',
      ['Rarity Normal Magic Rare', `BaseType == ${quoteList(liveJewellery)}`, `ItemLevel >= ${ilvl}`], theme.tiers.b!,
      { ...snd, sectionComment: `High-ilvl Endgame Jewellery & Meta Crafting Bases (ilvl ${ilvl}+)` }));
  }
  const liveMeta = META_CRAFTING_BASES_055.filter(b => index.livePoe2Basetypes.has(b));
  if (liveMeta.length && strictness !== 'uber_strict') {
    out.push(renderShowBlock('crafting_bases', 'meta_weapons_ilvl82',
      ['Rarity Normal Magic Rare', `BaseType == ${quoteList(liveMeta)}`, 'ItemLevel >= 82'], theme.tiers.b!));
  }
  const liveFlasks = ULTIMATE_FLASKS_055.filter(b => index.livePoe2Basetypes.has(b));
  if (liveFlasks.length && policy.showRoutineSalvage) {
    out.push(renderShowBlock('flasks', 'ultimate_quality', [`BaseType == ${quoteList(liveFlasks)}`, 'Quality >= 15'], theme.tiers.c!,
      { sectionComment: 'Quality Ultimate Flasks & Routine Salvage (Strict and below)' }));
  }
  if (policy.showRoutineSalvage) {
    out.push(renderShowBlock('salvage', 'multi_sockets', ['Sockets >= 2', 'Rarity Normal Magic Rare'], theme.tiers.c!, snd));
    out.push(renderShowBlock('salvage', 'high_quality', ['Quality >= 15', 'Rarity Normal Magic Rare'], theme.tiers.c!, snd));
  }
  return out;
}

export function emitGoldSections(policy: StrictnessPolicy, theme: VisualThemeSpec, snd: SoundOpts = {}): string[] {
  const out = [renderShowBlock('gold', 'gold_high', ['BaseType == "Gold"', 'StackSize >= 1500'], theme.tiers.gold_high!, { ...snd, sectionComment: 'Gold Piles' })];
  if (policy.minGoldStackEndgame > 1) {
    if (policy.minGoldStackEndgame < 1500) {
      out.push(renderShowBlock('gold', 'gold_mid', ['BaseType == "Gold"', `StackSize >= ${policy.minGoldStackEndgame}`, 'StackSize < 1500'], theme.tiers.gold_low!));
    }
    out.push(hideBlock([
      'Hide # $type->gold $tier->dust',
      '\tBaseType == "Gold"',
      '\tAreaLevel >= 68',
      `\tStackSize < ${policy.minGoldStackEndgame}`,
      '\tSetFontSize 18',
      '\tDisableDropSound True',
    ]));
  } else {
    out.push(renderShowBlock('gold', 'gold_low', ['BaseType == "Gold"', 'StackSize < 1500'], theme.tiers.gold_low!));
  }
  return out;
}

export function emitSafetyAndHideSections(policy: StrictnessPolicy, theme: VisualThemeSpec): string[] {
  const out = [renderShowBlock('quest', 'safety', ['Class == "Quest Items" "Instance Local Items"'], theme.tiers.a!, { sectionComment: 'Quest & Instance Items (Never Hide)' })];
  const gear = pySorted(new Set([...WEAPON_FILTER_CLASSES, ...OFFHAND_FILTER_CLASSES, ...ARMOUR_FILTER_CLASSES]));
  if (policy.hideEndgameUntieredRares) {
    out.push(hideBlock([
      '# Endgame Clutter Filter — Hide Untiered Rares & Normal/Magic Bases',
      'Hide # $type->hidelayer $tier->raresendgame',
      '\tAreaLevel >= 68',
      '\tRarity Rare',
      `\tClass == ${quoteList(gear)}`,
      '\tSetFontSize 18',
      '\tDisableDropSound True',
    ]));
  }
  if (policy.hideEndgameNormalMagicGear) {
    out.push(hideBlock([
      'Hide # $type->hidelayer $tier->normalmagicendgame',
      '\tAreaLevel >= 65',
      '\tRarity Normal Magic',
      `\tClass == ${quoteList(gear)}`,
      '\tSetFontSize 18',
      '\tDisableDropSound True',
    ]));
  }
  if (policy.hideEndgameTrashFlasksJewellery) {
    out.push(hideBlock([
      '# Hide non-priority endgame Flasks, Charms & low Normal/Magic Jewellery',
      'Hide # $type->hidelayer $tier->flasks_charms_endgame',
      '\tAreaLevel >= 68',
      '\tClass == "Life Flasks" "Mana Flasks" "Charms"',
      '\tSetFontSize 18',
      '\tDisableDropSound True',
    ]));
    out.push(hideBlock([
      'Hide # $type->hidelayer $tier->jewellery_normal_magic_endgame',
      '\tAreaLevel >= 68',
      '\tRarity Normal Magic',
      '\tClass == "Rings" "Amulets" "Belts"',
      '\tSetFontSize 18',
      '\tDisableDropSound True',
    ]));
  }
  out.push(renderShowBlock('safety_fallback', 'anyremaining', [], theme.tiers.d!, { sectionComment: 'Campaign & Unknown New-Item Safety Fallback' }));
  return out;
}
