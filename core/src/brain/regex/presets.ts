// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
// Static PoE2 0.5.5 Waystone hazard definitions, revive schedule and stash regex presets.
// Keywords / regex fragments are English game-client text; labels and reasons are bilingual.
import { bi } from './common.ts';
import type { Bilingual } from './common.ts';

export { POE2_STASH_REGEX_MAX_CHARS } from './stash.ts';

/** Official 0.5.5 Waystone revive scaling (`min(5, max(0, 6 - mod_count))`). */
export const WAYSTONE_REVIVES_BY_MOD_COUNT: Readonly<Record<number, number>> = { 0: 5, 1: 5, 2: 4, 3: 3, 4: 2, 5: 1, 6: 0 };

export const WAYSTONE_REVIVE_LABELS: Readonly<Record<number, [Bilingual, Bilingual | null]>> = {
  0: [bi('普通（0 詞綴）', 'Normal (0 mods)'), null],
  1: [bi('魔法（1 詞綴）', 'Magic (1 mod)'), null],
  2: [bi('魔法（2 詞綴）', 'Magic (2 mods)'), null],
  3: [bi('稀有（3 詞綴）', 'Rare (3 mods)'), null],
  4: [bi('稀有（4 詞綴）', 'Rare (4 mods)'), bi('剩 2 次復活——安全練級／推進地圖的最佳選擇。', '2 revives left — sweet spot for safe XP / progression mapping.')],
  5: [bi('稀有（5 詞綴）', 'Rare (5 mods)'), bi('只剩 1 次復活——避開怪物暴擊／穿透的致命組合。', 'Only 1 revive — avoid rippy monster crit/pen combos.')],
  6: [
    bi('稀有／已汙染（6+ 詞綴）', 'Rare / Corrupted (6+ mods)'),
    bi('0 次復活（單傳送門模式）：死一次就毀掉整張地圖，並浪費碑牌的使用次數！', '0 REVIVES (1-portal mode): a single death bricks the map and forfeits Tablet uses!'),
  ],
};

/** Generic tooltip lines every regex must avoid matching. */
export const STANDARD_TOOLTIP_BOILERPLATE: readonly string[] = [
  'Item Class: Waystones',
  'Item Class: Tablet',
  'Rarity: Rare',
  'Rarity: Magic',
  'Rarity: Normal',
  'Waystone (Tier 15)',
  'Waystone (Tier 16)',
  'Waystone Tier: 15',
  'Revives Available: 2 (augmented)',
  'Pack Size: +24% (augmented)',
  'Magic Monsters: +35% (augmented)',
  'Rare Monsters: +70% (augmented)',
  'Waystone Drop Chance: +185% (augmented)',
  'Item Rarity: +42% (augmented)',
  'Monster Rarity: +32% (augmented)',
  'Monster Effectiveness: +45% (augmented)',
  'Can be used in a Map Device, allowing you to enter a Map. Waystones can only be used once.',
  'Can be used in a personal Map Device to add modifiers to a Map.',
];

export type HazardSeverity = 'brick' | 'dangerous' | 'annoying';

export const TABLET_REGEX_PRESETS: Readonly<Record<string, readonly string[]>> = {
  expedition_verisium: ['Logbooks', 'Verisium', 'Increased Rarity', 'Rare Monsters', 'Runic Monsters'],
  ritual_nameless: ['Omen', 'Tribute', 'Reroll', 'Defer', 'Nameless'],
  breach_juice: ['Wombgifts', 'Hiveblood', 'Pack Size', 'Rare Breach', 'Vruun'],
  delirium_splinters: ['Simulacrum Splinters', 'Delirium', 'Pack Size', 'Rare Monsters'],
  boss_irradiated: ['Quantity of Waystones', 'Pack Size in Map', 'Rarity of Items', 'Rare Monsters', 'Boss'],
  abyss_farm: ['Desecrated Currency', 'four additional Abysses', 'Abyss Pits', 'Abyssal Depths', 'Pack Size'],
  temple_farm: ['Crystal from Vaal Beacons', 'Vaal Beacon Unique', 'Vaal Beacon Chests', 'Pack Size'],
};

export const DEFAULT_TABLET_KEYWORDS: readonly string[] = [
  'Quantity of Waystones',
  'Pack Size in Map',
  'Simulacrum Splinters',
  'Wombgifts',
  'Omen',
  'Logbooks',
];

export const RELIC_REGEX_PRESETS: Readonly<Record<string, readonly string[]>> = {
  sekhema_starter: ['Honour Resistance', 'Maximum Honour', 'Merchant has'],
  sekhema_quant_farm: ['Quantity of Relics', 'Movement Speed', 'Merchant has'],
  sekhema_speed_carry: ['Movement Speed', 'Bosses take', 'Merchant has', 'Honour Resistance'],
};

/** Vendor presets: `[clause id, regex fragment]` pairs. */
export const VENDOR_REGEX_PRESETS: Readonly<Record<string, ReadonlyArray<readonly [string, string]>>> = {
  campaign_caster: [
    ['ms_boots', '[23][05]%.*mov'],
    ['skill_lvl', 'level of all.*spell'],
    ['spirit', 'spirit'],
    ['cast_spd', 'cast sp'],
  ],
  campaign_attack: [
    ['ms_boots', '[23][05]%.*mov'],
    ['phys_dmg', 'adds.*phys'],
    ['atk_spd', 'attack sp'],
    ['skill_lvl', 'level of all (proj|mel)'],
  ],
  campaign_minion: [
    ['ms_boots', '[23][05]%.*mov'],
    ['minion_lvl', 'level of all min'],
    ['spirit', 'spirit'],
  ],
  boots_ms: [['ms_20plus', '[23][05]% increased mov']],
  salvage_sockets: [
    ['superior', 'superior'],
    ['sockets', 'sockets:'],
  ],
};

/** Display labels for the preset names (UI helpers; not part of the regexes). */
export const PRESET_LABELS: Readonly<Record<string, Bilingual>> = {
  expedition_verisium: bi('探險：日誌與維里西姆', 'Expedition: Logbooks & Verisium'),
  ritual_nameless: bi('祭祀：預兆與無名者', 'Ritual: Omens & Nameless'),
  breach_juice: bi('裂痕：高密度收益', 'Breach: density juice'),
  delirium_splinters: bi('譫妄：擬像碎片', 'Delirium: Simulacrum Splinters'),
  boss_irradiated: bi('首領／輻照：換界石續航', 'Boss / Irradiated: Waystone sustain'),
  abyss_farm: bi('深淵：褻瀆通貨', 'Abyss: Desecrated Currency'),
  temple_farm: bi('神廟：瓦爾信標', 'Temple: Vaal Beacons'),
  sekhema_starter: bi('瑟克瑪：入門（榮譽抗性）', 'Sekhemas: starter (Honour Resistance)'),
  sekhema_quant_farm: bi('瑟克瑪：聖物數量', 'Sekhemas: Relic quantity farm'),
  sekhema_speed_carry: bi('瑟克瑪：速刷／代打', 'Sekhemas: speed / carry'),
  campaign_caster: bi('劇情：施法者', 'Campaign: caster'),
  campaign_attack: bi('劇情：攻擊', 'Campaign: attack'),
  campaign_minion: bi('劇情：召喚物', 'Campaign: minion'),
  boots_ms: bi('移動速度鞋子', 'Movement speed boots'),
  salvage_sockets: bi('拆解：品質／插槽', 'Salvage: quality / sockets'),
};

export interface HazardDefinition {
  hazardId: string;
  label: Bilingual;
  modTypes: readonly string[];
  syntheticSamples: readonly string[];
  defaultSeverity: HazardSeverity;
  reason: Bilingual;
}

function hz(hazardId: string, label: Bilingual, modTypes: string[], syntheticSamples: string[], defaultSeverity: HazardSeverity, reason: Bilingual): HazardDefinition {
  return { hazardId, label, modTypes, syntheticSamples, defaultSeverity, reason };
}

export const KNOWN_HAZARDS: Readonly<Record<string, HazardDefinition>> = {
  less_recovery_rate: hz('less_recovery_rate', bi('恢復速度降低', 'Less Recovery Rate'), ['MapPlayerRecoveryRate'], [], 'brick',
    bi('生命、能量護盾與魔力的恢復／回復／偷取速度最多降低 40%。', 'Slashes Life, Energy Shield, and Mana recovery/regen/leech rate by up to 40%.')),
  cannot_leech: hz('cannot_leech', bi('無法偷取', 'Cannot Leech'), [], ['Monsters cannot be Leeched from', 'Cannot Leech Life or Mana from Monsters'], 'brick',
    bi('完全停用生命／魔力／能量護盾偷取續航。', 'Disables Life/Mana/ES Leech sustain completely.')),
  mana_siphon_ground: hz('mana_siphon_ground', bi('虹吸魔力地面', 'Mana Siphoning Ground'), ['MapSpreadManaSiphonGround', 'MapAbyssModManaSiphonGround'], ['Area has patches of Mana Siphoning Ground'], 'brick',
    bi('每分鐘抽走 1,200 魔力並附帶閃電持續傷害；會把大法師／MoM 的有效生命池抽乾。', 'Drains 1,200 Mana/min + Lightning DoT; drains Archmage/MoM EHP pool to zero.')),
  elemental_penetration: hz('elemental_penetration', bi('元素穿透', 'Elemental Penetration'), ['MapMonstersElementalPenetration'], [], 'brick',
    bi('怪物傷害穿透 6–14% 元素抗性，無視溢出抗性。', 'Monster Damage Penetrates 6–14% Elemental Resistances, bypassing overcap.')),
  minus_max_resists: hz('minus_max_resists', bi('最大抗性降低', 'Reduced Maximum Resistances'), ['MapPlayerMaximumResists'], [], 'brick',
    bi('玩家最大抗性 (-8 至 -3)%（約多承受 12–32% 元素傷害）。', '(-8 to -3)% maximum Player Resistances (~12–32% more elemental damage taken).')),
  elemental_weakness: hz('elemental_weakness', bi('元素要害詛咒', 'Elemental Weakness'), ['MapPlayerElementalWeakness'], [], 'brick',
    bi('玩家會被施加元素要害詛咒，除非抗性溢出，否則元素抗性會掉到上限以下。', 'Curses player with Elemental Weakness, uncapping elemental resists unless overcapped.')),
  monster_crit: hz('monster_crit', bi('怪物暴擊', 'Monster Critical Hits'), ['MapMonsterCritIncrease'], [], 'brick',
    bi('怪物獲得最多 +240% 暴擊率與 +25% 暴擊傷害加成（容易被秒殺）。', 'Monsters gain up to +240% Crit Chance and +25% Crit Damage Bonus (one-shot spikes).')),
  monster_stun_buildup: hz('monster_stun_buildup', bi('怪物暈眩累積', 'Monster Stun Buildup'), ['MapMonsterStunBuildup'], [], 'brick',
    bi('怪物獲得 +50–100% 暈眩累積；對 CI（生命 = 1）與施法者會造成致命的連續暈眩。', 'Monsters gain +50–100% Stun Buildup; deadly chain-stuns on CI (Life=1) & casters.')),
  abyss_no_damage_cycle: hz('abyss_no_damage_cycle', bi('週期性無法造成傷害', 'No-Damage Cycle'), ['MapAbyssDamageCycle'], [], 'brick',
    bi('玩家與召喚物每 10 秒中有 3 秒無法造成任何傷害。', 'Players and Minions deal NO damage for 3 out of every 10 seconds.')),
  crit_damage_reduction: hz('crit_damage_reduction', bi('暴擊傷害減免', 'Critical Damage Reduction'), ['MapMonstersBaseSelfCriticalMultiplier'], [], 'dangerous',
    bi('怪物受到的暴擊額外傷害最多降低 30%。', 'Monsters take up to 30% reduced Extra Damage from Critical Hits.')),
  enfeeble_curse: hz('enfeeble_curse', bi('衰弱詛咒', 'Enfeeble Curse'), ['MapPlayerEnfeeble'], [], 'dangerous',
    bi('週期性的衰弱詛咒會降低擊中傷害與暴擊加成。', 'Periodic Enfeeble curse reduces Hit Damage and Critical Hit Multiplier.')),
  extra_chaos_damage: hz('extra_chaos_damage', bi('額外混沌傷害', 'Extra Chaos Damage'), ['MapMonsterDamageAsChaos'], [], 'brick',
    bi('怪物造成額外混沌傷害（0.5.5 中混沌傷害對非 CI 的能量護盾造成 2 倍傷害）。', 'Monsters deal Extra Chaos Damage (Chaos deals 2x damage to non-CI ES in 0.5.5).')),
  bleed_on_hit: hz('bleed_on_hit', bi('擊中流血', 'Bleeding on Hit'), ['MapMonsterBleeding'], [], 'dangerous',
    bi('PoE2 0.5.5 中怪物的流血會繞過能量護盾，直接扣生命。', 'Monster Bleeding bypasses Energy Shield directly to Life in PoE2 0.5.5.')),
  poison_on_hit: hz('poison_on_hit', bi('擊中中毒', 'Poison on Hit'), ['MapMonsterPoisoning'], [], 'brick',
    bi('非 CI 的能量護盾流派中，怪物的中毒會繞過能量護盾直接扣生命。', 'Monster Poison bypasses Energy Shield directly to Life on non-CI ES builds.')),
  ignited_ground: hz('ignited_ground', bi('燃燒地面', 'Ignited Ground'), ['MapSpreadBurningGround'], [], 'annoying',
    bi('燃燒地面會持續中斷能量護盾充能。', 'Ignited Ground continuously interrupts Energy Shield Recharge.')),
  monster_accuracy: hz('monster_accuracy', bi('怪物命中', 'Monster Accuracy'), ['MapMonsterAccuracy'], [], 'dangerous',
    bi('怪物獲得 +10–40% 命中值，削弱閃避的減傷效果。', 'Monsters have +10–40% Accuracy Rating, cutting Evasion mitigation.')),
  less_cooldown_recovery: hz('less_cooldown_recovery', bi('冷卻回復降低', 'Less Cooldown Recovery'), ['MapPlayerCooldownRecovery'], [], 'brick',
    bi('玩家的冷卻回復速度降低 15–30%。', 'Players have 15–30% less Cooldown Recovery Rate.')),
  temporal_chains: hz('temporal_chains', bi('時空鎖鏈詛咒', 'Temporal Chains'), ['MapPlayerTemporalChains'], [], 'annoying',
    bi('週期性的時空鎖鏈會降低行動速度。', 'Periodic Temporal Chains slows Action Speed.')),
  reduced_flask_charges: hz('reduced_flask_charges', bi('藥劑充能減少', 'Reduced Flask Charges'), ['MapPlayerFlaskChargeGain'], [], 'dangerous',
    bi('玩家獲得的藥劑充能減少 20–35%。', 'Players gain 20–35% reduced Flask Charges.')),
  ailment_stun_threshold: hz('ailment_stun_threshold', bi('異常與暈眩門檻', 'Ailment & Stun Threshold'), ['MapMonsterStunAilmentThreshold'], [], 'dangerous',
    bi('怪物獲得最多 +79% 異常狀態與暈眩門檻。', 'Monsters gain up to +79% Ailment and Stun Threshold.')),
};

export const DEFAULT_MAPPER_HAZARDS: readonly string[] = [
  'less_recovery_rate',
  'minus_max_resists',
  'elemental_penetration',
  'elemental_weakness',
  'monster_crit',
  'abyss_no_damage_cycle',
];

/** Revives available for a Waystone with `modCount` explicit mods. */
export function waystoneRevivesForModCount(modCount: number): number {
  if (modCount <= 0) return 5;
  return Math.min(5, Math.max(0, 6 - modCount));
}
