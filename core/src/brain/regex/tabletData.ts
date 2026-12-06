// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
// Precursor Tablet alias tables (EN / Simplified / Traditional Chinese), mod value tags, regex
// preset specs and the 3-slot Map Device goal blueprints.
import { bi } from './common.ts';
import type { Bilingual } from './common.ts';

export const POE2_MAP_DEVICE_MAX_TABLET_SLOTS = 3;

export type TabletBudget = 'starter' | 'mid' | 'juice';
export type TabletGoal = 'currency' | 'breach' | 'delirium' | 'expedition' | 'ritual' | 'boss_rush' | 'abyss' | 'temple' | 'xp' | 'ssf';
export type TabletVerdict = 'keep' | 'sell_high_value' | 'reroll';
export type TabletToolMode = 'plan' | 'inspect' | 'regex';

export const ALL_TABLET_SLUGS: readonly string[] = [
  'Abyss_Tablet',
  'Breach_Tablet',
  'Delirium_Tablet',
  'Expedition_Tablet',
  'Irradiated_Tablet',
  'Overseer_Tablet',
  'Ritual_Tablet',
  'Temple_Tablet',
];

function aliasMap(groups: Record<string, string[]>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [target, aliases] of Object.entries(groups)) for (const a of aliases) out[a] = target;
  return out;
}

/** Alias -> SQLite `base_group_slug` (`*_Tablet`). Insertion order matters for substring matching. */
export const TABLET_ALIASES: Readonly<Record<string, string>> = aliasMap({
  Breach_Tablet: ['breach', 'breach tablet', 'breach precursor tablet', 'breach_tablet', 'xesht', 'wombgift', 'hiveblood', '裂隙', '裂隙碑牌', '裂隙石板', '裂痕', '裂痕碑牌'],
  Delirium_Tablet: ['delirium', 'delirium tablet', 'delirium precursor tablet', 'delirium_tablet', 'simulacrum', 'fog', '惊悸', '惊悸碑牌', '驚悸', '驚悸碑牌', '迷雾', '迷霧', '迷雾碑牌', '迷霧碑牌', '谵妄', '譫妄', '谵妄碑牌', '譫妄碑牌'],
  Expedition_Tablet: ['expedition', 'expedition tablet', 'expedition precursor tablet', 'expedition_tablet', 'logbook', 'verisium', 'kalguur', '探险', '探險', '探险碑牌', '探險碑牌', '炸坟', '炸墳', '炸坟碑牌', '炸墳碑牌', '先祖秘藏'],
  Ritual_Tablet: ['ritual', 'ritual tablet', 'ritual precursor tablet', 'ritual_tablet', 'omen', 'wildwood', '祭坛', '祭壇', '祭坛碑牌', '祭壇碑牌', '仪式', '儀式', '仪式碑牌', '儀式碑牌', '祭祀', '祭祀碑牌', '禁忌秘仪', '禁忌秘儀'],
  Irradiated_Tablet: ['irradiated', 'irradiated tablet', 'irradiated precursor tablet', 'irradiated_tablet', 'generic', 'generic tablet', 'precursor tablet', '辐射', '輻射', '辐射碑牌', '輻射碑牌', '辐照', '輻照', '辐照碑牌', '輻照碑牌', '通用碑牌', '先驱石板', '先驅石板'],
  Overseer_Tablet: ['overseer', 'overseer tablet', 'overseer precursor tablet', 'overseer_tablet', 'boss', 'map boss', 'map_boss', '首领', '首領', '首领碑牌', '首領碑牌', '监督者', '監督者', '监督者碑牌', '監督者碑牌', '总督', '總督', '总督碑牌', '總督碑牌'],
  Abyss_Tablet: ['abyss', 'abyss tablet', 'abyss precursor tablet', 'abyss_tablet', 'abyssal', 'desecrated', '深渊', '深淵', '深渊碑牌', '深淵碑牌'],
  Temple_Tablet: ['temple', 'temple tablet', 'temple precursor tablet', 'temple_tablet', 'incursion', 'vaal', 'vaal beacon', 'atziri', '神庙', '神廟', '神庙碑牌', '神廟碑牌', '瓦尔神庙', '瓦爾神廟', '穿越'],
});

export const GOAL_ALIASES: Readonly<Record<string, TabletGoal>> = aliasMap({
  currency: ['currency', 'divine', 'exalted', 'profit', 'farm', 'general', 'balanced', '通货', '通貨', '刷通货', '刷通貨', '搬砖', '搬磚', '打金', '收益'],
  breach: ['breach', 'xesht', 'wombgift', 'wombgifts', 'hiveblood', 'catalyst', '裂隙', '裂痕', '刷裂隙', '刷裂痕'],
  delirium: ['delirium', 'simulacrum', 'splinters', 'fog', 'emotion', 'emotions', '迷雾', '迷霧', '惊悸', '驚悸', '谵妄', '譫妄', '梦魇', '夢魘'],
  expedition: ['expedition', 'logbook', 'logbooks', 'verisium', 'olroth', 'tujen', 'rog', '探险', '探險', '炸坟', '炸墳', '先祖秘藏'],
  ritual: ['ritual', 'omen', 'omens', 'wildwood', 'sacred bloom', 'nameless', '祭坛', '祭壇', '仪式', '儀式', '祭祀', '禁忌秘仪', '禁忌秘儀', '圣花', '聖花', '荒林', '预兆', '預兆'],
  boss_rush: ['boss_rush', 'boss rush', 'boss', 'bosses', 'bossing', 'overseer', 'citadel', 'arbiter', 'waystone', 'waystones', '打boss', '打王', '冲王', '衝王', '速刷boss', '刷boss', '首领', '首領', '监督者', '監督者', '总督', '總督'],
  abyss: ['abyss', 'abyssal', 'depths', 'desecrated', '深渊', '深淵', '亵渎', '褻瀆'],
  temple: ['temple', 'incursion', 'vaal', 'atziri', 'beacon', 'crystal', '神庙', '神廟', '瓦尔', '瓦爾', '瓦尔神庙', '瓦爾神廟', '穿越'],
  xp: ['xp', 'exp', 'experience', 'leveling', 'level', '升级', '升級', '经验', '經驗', '练级', '練級', '冲级', '衝級'],
  ssf: ['ssf', 'solo', 'self_found', 'self-found', 'crafting', 'progression', '自力', '独狼', '獨狼', '自制', '自製', '开荒', '開荒'],
}) as Record<string, TabletGoal>;

/** Chinese search keyword -> English game text, applied in order (longest phrases first). */
export const ZH_TABLET_KEYWORD_MAP: ReadonlyArray<readonly [string, string]> = [
  ['怪物群规模', 'pack size'],
  ['怪物群規模', 'pack size'],
  ['怪物群大小', 'pack size'],
  ['怪物群', 'pack size'],
  ['怪群', 'pack size'],
  ['物品稀有度', 'rarity of items'],
  ['怪物稀有度', 'monster rarity'],
  ['稀有度', 'rarity of items'],
  ['稀有怪物', 'rare monsters'],
  ['稀有怪', 'rare monsters'],
  ['金怪', 'rare monsters'],
  ['魔法怪物', 'magic monsters'],
  ['魔法怪', 'magic monsters'],
  ['蓝怪', 'magic monsters'],
  ['藍怪', 'magic monsters'],
  ['经验获取', 'experience'],
  ['經驗獲取', 'experience'],
  ['经验', 'experience'],
  ['經驗', 'experience'],
  ['金币', 'gold'],
  ['金幣', 'gold'],
  ['引路石', 'waystones'],
  ['换界石', 'waystones'],
  ['換界石', 'waystones'],
  ['神龛', 'shrine'],
  ['神龕', 'shrine'],
  ['保险箱', 'strongbox'],
  ['保險箱', 'strongbox'],
  ['精华', 'essence'],
  ['精華', 'essence'],
  ['盗贼流放者', 'rogue exile'],
  ['盜賊流放者', 'rogue exile'],
  ['流放者', 'rogue exile'],
  ['阿兹米里', 'azmeri'],
  ['阿茲米里', 'azmeri'],
  ['精灵', 'azmeri'],
  ['精靈', 'azmeri'],
  ['预兆', 'omen'],
  ['預兆', 'omen'],
  ['贡礼', 'tribute'],
  ['貢禮', 'tribute'],
  ['重掷', 'reroll'],
  ['重擲', 'reroll'],
  ['重骰', 'reroll'],
  ['刷新', 'reroll'],
  ['延期', 'defer'],
  ['延後', 'defer'],
  ['探险日志', 'logbooks'],
  ['探險日誌', 'logbooks'],
  ['日志', 'logbooks'],
  ['日誌', 'logbooks'],
  ['维里西姆', 'verisium'],
  ['維里西姆', 'verisium'],
  ['符文怪物', 'runic'],
  ['符文怪', 'runic'],
  ['拟像碎片', 'simulacrum splinters'],
  ['擬像碎片', 'simulacrum splinters'],
  ['梦魇碎片', 'simulacrum splinters'],
  ['夢魘碎片', 'simulacrum splinters'],
  ['碎片', 'simulacrum splinters'],
  ['母巢', 'hiveblood'],
  ['巢血', 'hiveblood'],
  ['孕礼', 'wombgifts'],
  ['孕禮', 'wombgifts'],
  ['胎礼', 'wombgifts'],
  ['胎禮', 'wombgifts'],
  ['亵渎', 'desecrated'],
  ['褻瀆', 'desecrated'],
  ['深渊深处', 'abyssal depths'],
  ['深淵深處', 'abyssal depths'],
  ['深渊', 'abyss'],
  ['深淵', 'abyss'],
  ['瓦尔信标', 'vaal beacon'],
  ['瓦爾信標', 'vaal beacon'],
  ['瓦尔', 'vaal beacon'],
  ['瓦爾', 'vaal beacon'],
  ['水晶', 'crystal'],
  ['地图首领', 'map boss'],
  ['地圖首領', 'map boss'],
  ['首领', 'map boss'],
  ['首領', 'map boss'],
  ['怪物强度', 'effectiveness'],
  ['怪物強度', 'effectiveness'],
  ['效果', 'effectiveness'],
  ['稀有宝箱', 'rare chests'],
  ['稀有寶箱', 'rare chests'],
  ['宝箱', 'chests'],
  ['寶箱', 'chests'],
  ['随机词缀', 'additional random modifiers'],
  ['隨機詞綴', 'additional random modifiers'],
  ['额外词缀', 'additional random modifiers'],
  ['額外詞綴', 'additional random modifiers'],
  ['召唤阵', 'summoning circle'],
  ['召喚陣', 'summoning circle'],
];

/** Exact SQLite `mod_id` -> value tags for scoring, planning and inspection. */
export const MOD_VALUE_TAGS: Readonly<Record<string, readonly string[]>> = {
  TowerPackSizeIncrease1: ['pack_size', 'density', 'juice', 'currency', 'xp', 'top_tier'],
  TowerRarePackIncrease1: ['rare_monsters', 'density', 'juice', 'currency', 'top_tier'],
  TowerDroppedItemRarityIncrease1: ['item_rarity', 'currency', 'juice', 'top_tier'],
  TowerMonsterRarityIncrease1: ['monster_rarity', 'currency', 'juice', 'top_tier'],
  TowerMonsterEffectiveness1: ['monster_effectiveness', 'juice', 'xp', 'high_value'],
  TowerExperienceGainIncrease1: ['xp', 'leveling', 'high_value'],
  TowerMagicPackIncrease1: ['magic_monsters', 'density', 'xp', 'mid_value'],
  TowerDroppedGoldIncrease1: ['gold', 'utility'],
  TowerAdditionalEssence1: ['essence', 'ssf', 'extra_content', 'mid_value'],
  TowerAdditionalAzmeriWisp1: ['azmeri_spirit', 'wisp', 'currency', 'extra_content', 'mid_value'],
  TowerAdditionalExile1: ['rogue_exile', 'extra_content', 'utility'],
  TowerRareChestCount1: ['chests', 'ssf', 'utility'],
  TowerAdditionalStoneCircle: ['summoning_circle', 'extra_content', 'utility'],
  TowerMapDroppedMapsIncrease: ['waystone_sustain', 'boss_rush', 'ssf', 'top_tier'],
  TowerMapAdditionalModifier: ['juice', 'currency', 'density', 'high_value'],
  TowerMapAdditionalUniqueMonsterModifier: ['boss_loot', 'juice', 'high_value'],
  TowerAdditionalStrongbox1: ['strongbox', 'ssf', 'extra_content', 'mid_value'],
  TowerAdditionalShrine1: ['shrine', 'xp', 'speed', 'extra_content', 'mid_value'],
  TowerAdditionalEssenceChance: ['essence', 'extra_content_chance', 'low_value'],
  TowerAdditionalExileChance: ['rogue_exile', 'extra_content_chance', 'low_value'],
  TowerAdditionalShrineChance: ['shrine', 'extra_content_chance', 'low_value'],
  TowerAdditionalSpiritChance: ['azmeri_spirit', 'extra_content_chance', 'low_value'],
  TowerAdditionalStrongboxChance: ['strongbox', 'extra_content_chance', 'low_value'],
  TowerStoneCircleChance: ['summoning_circle', 'extra_content_chance', 'low_value'],
  TowerBreachWombgiftQuantity: ['breach', 'wombgift', 'currency', 'juice', 'top_tier'],
  TowerBreachHivebloodQuantity: ['breach', 'hiveblood', 'currency', 'juice', 'top_tier'],
  TowerBreachMonsterQuantity: ['breach', 'pack_size', 'density', 'juice', 'top_tier'],
  TowerBreachAdditionalRares: ['breach', 'rare_monsters', 'density', 'juice', 'top_tier'],
  TowerBreachBossChance: ['breach', 'boss', 'jackpot', 'high_value'],
  TowerBreachWombgiftLevelChance: ['breach', 'wombgift', 'crafting_base', 'high_value'],
  TowerBreachRareMonsterPotency: ['breach', 'monster_effectiveness', 'juice', 'high_value'],
  TowerDeliriumMonsterSplinterIncrease: ['delirium', 'splinters', 'currency', 'top_tier'],
  TowerDeliriumPackSizeIncrease: ['delirium', 'pack_size', 'density', 'xp', 'top_tier'],
  TowerDeliriumBossChance: ['delirium', 'boss', 'splinters', 'top_tier'],
  TowerDeliriumDifficultyIncrease: ['delirium', 'juice', 'high_value'],
  TowerDeliriumRareMonsterPause: ['delirium', 'fog_sustain', 'high_value'],
  TowerDeliriumAdditionalShardsChance: ['delirium', 'currency', 'high_value'],
  TowerDeliriumDoodadsIncrease: ['delirium', 'density', 'mid_value'],
  TowerDeliriumFogPersistence: ['delirium', 'fog_sustain', 'mid_value'],
  TowerDeliriumFogDissipationDelayNew: ['delirium', 'fog_sustain', 'mid_value'],
  TowerExpeditionLogbookIncrease: ['expedition', 'logbook', 'currency', 'ssf', 'top_tier'],
  TowerExpeditionRunicMonsters: ['expedition', 'runic_monsters', 'logbook', 'top_tier'],
  TowerExpeditionChanceForTwinnedElites: ['expedition', 'runic_monsters', 'logbook', 'juice', 'top_tier'],
  TowerExpeditionIncreasedVerisium: ['expedition', 'verisium', 'currency', 'top_tier'],
  TowerExpeditionChanceForVerisiumRemnant: ['expedition', 'verisium', 'remnant', 'top_tier'],
  TowerExpedition2RunicModPassoverChance: ['expedition', 'verisium', 'remnant', 'high_value'],
  TowerExpeditionIncreasedMonsterRarity: ['expedition', 'monster_rarity', 'currency', 'high_value'],
  TowerExpeditionUnearthedRares: ['expedition', 'rare_monsters', 'high_value'],
  TowerExpeditionBuriedStrongboxes: ['expedition', 'strongbox', 'ssf', 'high_value'],
  TowerExpeditionFrozenBosses: ['expedition', 'boss', 'high_value'],
  TowerExpeditionVaalRemnants: ['expedition', 'vaal', 'mid_value'],
  TowerExpeditionAdditionalSentinels: ['expedition', 'verisium', 'mid_value'],
  TowerExpeditionExplosionRadius: ['expedition', 'qol', 'mid_value'],
  TowerRitualOmenChance: ['ritual', 'omen', 'currency', 'jackpot', 'top_tier'],
  TowerRitualAdditionalReroll: ['ritual', 'reroll', 'omen', 'top_tier'],
  TowerRitualTributeIncrease: ['ritual', 'tribute', 'top_tier'],
  TowerRitualDeferCostIncrease: ['ritual', 'defer', 'high_value'],
  TowerRitualRerollCostIncrease: ['ritual', 'reroll', 'high_value'],
  TowerRitualChanceForNoCost: ['ritual', 'reroll', 'jackpot', 'high_value'],
  TowerRitualMagicMonsters: ['ritual', 'rare_monsters', 'tribute', 'high_value'],
  TowerRitualDeferSpeed: ['ritual', 'defer', 'mid_value'],
  TowerRitualRareMonsters: ['ritual', 'magic_monsters', 'mid_value'],
  TowerMapBossQuantity: ['boss_rush', 'boss_loot', 'currency', 'top_tier'],
  TowerMapBossRarity: ['boss_rush', 'boss_loot', 'currency', 'top_tier'],
  TowerMapBossWaystoneChance: ['boss_rush', 'waystone_sustain', 'ssf', 'top_tier'],
  TowerMapBossExperience: ['boss_rush', 'xp', 'leveling', 'high_value'],
  TowerMapBossAdditionalEssence: ['boss_rush', 'essence', 'ssf', 'high_value'],
  TowerMapBossAdditionalSpirit: ['boss_rush', 'azmeri_spirit', 'wisp', 'high_value'],
  TowerMapBossAdditionalStrongbox: ['boss_rush', 'strongbox', 'ssf', 'high_value'],
  TowerMapBossAdditionalShrine: ['boss_rush', 'shrine', 'xp', 'speed', 'high_value'],
  TowerAbyss4AdditionalChance: ['abyss', 'density', 'currency', 'jackpot', 'top_tier'],
  TowerAbyssAdditionalChance: ['abyss', 'density', 'top_tier'],
  TowerAbyssExtraTickets: ['abyss', 'desecrated', 'currency', 'ssf', 'top_tier'],
  TowerAbyssIncreasedRewards: ['abyss', 'currency', 'top_tier'],
  TowerAbyssRareMonsterIncrease: ['abyss', 'rare_monsters', 'density', 'top_tier'],
  TowerAbyssDepthsChance: ['abyss', 'depths', 'boss', 'high_value'],
  TowerAbyssMonsterIncrease: ['abyss', 'density', 'xp', 'high_value'],
  TowerAbyssExtraModifiers: ['abyss', 'juice', 'high_value'],
  TowerAbyssEffectivenessPerChasm: ['abyss', 'monster_effectiveness', 'juice', 'high_value'],
  TowerIncursionTokenChance: ['temple', 'crystal', 'currency', 'top_tier'],
  TowerIncursionBossChance: ['temple', 'boss', 'currency', 'top_tier'],
  TowerIncursionRareChestChance: ['temple', 'chests', 'currency', 'top_tier'],
  TowerIncursionPackSize: ['temple', 'pack_size', 'density', 'top_tier'],
  TowerIncursionExtraPacks: ['temple', 'density', 'high_value'],
  TowerIncursionSecondaryEncounters: ['temple', 'density', 'high_value'],
  TowerIncursionExtraPacksChance: ['temple', 'density', 'mid_value'],
};

export interface RegexPresetSpec {
  name: string;
  defaultTablets: readonly string[];
  targetModIds: readonly string[];
  description: Bilingual;
}

export const TABLET_REGEX_PRESET_SPECS: Readonly<Record<string, RegexPresetSpec>> = {
  breach_juice: {
    name: 'breach_juice',
    defaultTablets: ['Breach_Tablet'],
    targetModIds: ['TowerPackSizeIncrease1', 'TowerRarePackIncrease1', 'TowerBreachWombgiftQuantity', 'TowerBreachHivebloodQuantity', 'TowerBreachMonsterQuantity', 'TowerBreachAdditionalRares', 'TowerBreachBossChance'],
    description: bi(
      '高密度裂痕碑牌：怪物群大小、稀有怪物、孕禮、巢血、裂痕怪物群大小、額外裂痕稀有怪與 Vruun 首領機率。',
      'High-density Breach Tablet rolling: Pack Size, Rare Monsters, Wombgifts, Hiveblood, Breach Pack Size, Additional Breach Rares, and Vruun boss chance.',
    ),
  },
  delirium_splinters: {
    name: 'delirium_splinters',
    defaultTablets: ['Delirium_Tablet'],
    targetModIds: ['TowerPackSizeIncrease1', 'TowerRarePackIncrease1', 'TowerDeliriumMonsterSplinterIncrease', 'TowerDeliriumPackSizeIncrease', 'TowerDeliriumBossChance', 'TowerDeliriumRareMonsterPause'],
    description: bi(
      '譫妄擬像碎片與獎勵深度：擬像碎片、譫妄怪物群大小、譫妄傳奇首領、稀有怪暫停計時與怪物群大小。',
      'Delirium Simulacrum Splinter & reward-depth rolling: Simulacrum Splinters, Delirium Pack Size, Delirium Unique Bosses, Rare Pause timer, and Pack Size.',
    ),
  },
  expedition_verisium: {
    name: 'expedition_verisium',
    defaultTablets: ['Expedition_Tablet'],
    targetModIds: ['TowerPackSizeIncrease1', 'TowerDroppedItemRarityIncrease1', 'TowerExpeditionLogbookIncrease', 'TowerExpeditionIncreasedVerisium', 'TowerExpeditionChanceForVerisiumRemnant', 'TowerExpeditionChanceForTwinnedElites', 'TowerExpeditionRunicMonsters'],
    description: bi(
      '探險日誌與維里西姆：日誌數量、維里西姆掉落與遺跡、複製符文怪物、符文標記、怪物群大小與物品稀有度。',
      'Expedition Logbook & Verisium rolling: Logbook Quantity, Verisium drops & Remnants, Duplicated Runic Monsters, Runic Markers, Pack Size, and Item Rarity.',
    ),
  },
  ritual_nameless: {
    name: 'ritual_nameless',
    defaultTablets: ['Ritual_Tablet'],
    targetModIds: ['TowerRitualOmenChance', 'TowerRitualAdditionalReroll', 'TowerRitualTributeIncrease', 'TowerRitualDeferCostIncrease', 'TowerRitualRerollCostIncrease', 'TowerRitualChanceForNoCost'],
    description: bi(
      '禁忌儀式預兆與無名者大獎：預兆機率、額外重擲、貢禮獲取、延後／重擲成本降低與免費重擲。',
      'Forbidden Rites Ritual Omen & Nameless jackpot rolling: Omen chance, extra Rerolls, Tribute gain, reduced Defer/Reroll costs, and free rerolls.',
    ),
  },
  boss_irradiated: {
    name: 'boss_irradiated',
    defaultTablets: ['Irradiated_Tablet', 'Overseer_Tablet'],
    targetModIds: ['TowerPackSizeIncrease1', 'TowerDroppedItemRarityIncrease1', 'TowerMapDroppedMapsIncrease', 'TowerMapBossQuantity', 'TowerMapBossRarity', 'TowerMapBossWaystoneChance'],
    description: bi(
      '首領速刷與輻照：換界石數量、地圖首領物品數量／稀有度／換界石、怪物群大小與物品稀有度。',
      'Boss-rush & Irradiated Map Device rolling: Waystone Quantity, Map Boss Item Quantity/Rarity/Waystones, Pack Size, and Item Rarity.',
    ),
  },
  abyss_farm: {
    name: 'abyss_farm',
    defaultTablets: ['Abyss_Tablet'],
    targetModIds: ['TowerPackSizeIncrease1', 'TowerAbyss4AdditionalChance', 'TowerAbyssAdditionalChance', 'TowerAbyssExtraTickets', 'TowerAbyssIncreasedRewards', 'TowerAbyssDepthsChance', 'TowerAbyssRareMonsterIncrease'],
    description: bi(
      '深淵褻瀆通貨與深淵深處：4 深淵分裂、+1 深淵、褻瀆通貨、深淵坑雙倍獎勵、深淵深處與怪物群大小。',
      'Abyss Desecrated Currency & Abyssal Depths rolling: 4-Abyss Schism, +1 Abyss, Desecrated Currency, 2x Pit Rewards, Abyssal Depths, and Pack Size.',
    ),
  },
  temple_farm: {
    name: 'temple_farm',
    defaultTablets: ['Temple_Tablet'],
    targetModIds: ['TowerPackSizeIncrease1', 'TowerIncursionTokenChance', 'TowerIncursionBossChance', 'TowerIncursionRareChestChance', 'TowerIncursionPackSize', 'TowerIncursionExtraPacks', 'TowerIncursionExtraPacksChance'],
    description: bi(
      '瓦爾神廟碑牌：瓦爾信標水晶機率、信標傳奇首領、稀有信標寶箱、信標怪物群大小與額外怪群。',
      'Fate of the Vaal Temple Tablet rolling: Vaal Beacon Crystal chance, Beacon Unique Boss, Rare Beacon Chests, Beacon Pack Size, and Extra Packs.',
    ),
  },
};

export const PRESET_ALIASES: Readonly<Record<string, string>> = {
  breach: 'breach_juice',
  breach_juice: 'breach_juice',
  delirium: 'delirium_splinters',
  delirium_splinters: 'delirium_splinters',
  expedition: 'expedition_verisium',
  expedition_verisium: 'expedition_verisium',
  ritual: 'ritual_nameless',
  ritual_nameless: 'ritual_nameless',
  boss: 'boss_irradiated',
  irradiated: 'boss_irradiated',
  overseer: 'boss_irradiated',
  boss_irradiated: 'boss_irradiated',
  abyss: 'abyss_farm',
  abyss_farm: 'abyss_farm',
  temple: 'temple_farm',
  vaal: 'temple_farm',
  incursion: 'temple_farm',
  temple_farm: 'temple_farm',
};

export const PLURAL_NORMALIZATIONS: ReadonlyArray<readonly [string, string]> = [
  ['strongboxes', 'strongbox'],
  ['abysses', 'abyss'],
  ['essences', 'essence'],
  ['sentries', 'sentry'],
  ['bosses', 'boss'],
  ['spirits', 'spirit'],
  ['shrines', 'shrine'],
  ['exiles', 'exile'],
  ['circles', 'circle'],
  ['modifiers', 'modifier'],
  ['monsters', 'monster'],
  ['relics', 'relic'],
  ['chests', 'chest'],
  ['mirrors', 'mirror'],
  ['times', 'time'],
  ['packs', 'pack'],
];

// ------------------------------------------------------------------------------------------
// Goal blueprints
// ------------------------------------------------------------------------------------------

export type BudgetIds = Readonly<Record<TabletBudget, readonly string[]>>;

export interface SlotBlueprint {
  slug: string;
  role: Bilingual;
  prefixIdsByBudget: BudgetIds;
  suffixIdsByBudget: BudgetIds;
}

export interface GoalPlanBlueprint {
  atlasMaster: string;
  atlasMasterNodes: readonly Bilingual[];
  slots: readonly SlotBlueprint[];
  fallbackSlugs: readonly string[];
  synergyNotes: readonly Bilingual[];
}

export const PREFIX_DENSITY_LOOT: BudgetIds = {
  starter: ['TowerPackSizeIncrease1', 'TowerRarePackIncrease1', 'TowerDroppedItemRarityIncrease1', 'TowerMonsterRarityIncrease1'],
  mid: ['TowerPackSizeIncrease1', 'TowerRarePackIncrease1', 'TowerDroppedItemRarityIncrease1'],
  juice: ['TowerPackSizeIncrease1', 'TowerRarePackIncrease1'],
};

export const PREFIX_BOSS_SPEED: BudgetIds = {
  starter: ['TowerDroppedItemRarityIncrease1', 'TowerPackSizeIncrease1', 'TowerRarePackIncrease1', 'TowerMonsterRarityIncrease1'],
  mid: ['TowerDroppedItemRarityIncrease1', 'TowerPackSizeIncrease1', 'TowerMonsterRarityIncrease1'],
  juice: ['TowerDroppedItemRarityIncrease1', 'TowerMonsterRarityIncrease1'],
};

export const PREFIX_XP: BudgetIds = {
  starter: ['TowerExperienceGainIncrease1', 'TowerPackSizeIncrease1', 'TowerMagicPackIncrease1', 'TowerRarePackIncrease1'],
  mid: ['TowerExperienceGainIncrease1', 'TowerPackSizeIncrease1', 'TowerMagicPackIncrease1'],
  juice: ['TowerExperienceGainIncrease1', 'TowerPackSizeIncrease1'],
};

export const PREFIX_SSF: BudgetIds = {
  starter: ['TowerPackSizeIncrease1', 'TowerRarePackIncrease1', 'TowerAdditionalEssence1', 'TowerDroppedItemRarityIncrease1'],
  mid: ['TowerPackSizeIncrease1', 'TowerAdditionalEssence1', 'TowerRarePackIncrease1'],
  juice: ['TowerPackSizeIncrease1', 'TowerRarePackIncrease1'],
};

function slot(slug: string, role: Bilingual, prefix: BudgetIds, starter: string[], mid: string[], juice: string[]): SlotBlueprint {
  return { slug, role, prefixIdsByBudget: prefix, suffixIdsByBudget: { starter, mid, juice } };
}

export const DEFAULT_FALLBACK_SLOTS: Readonly<Record<string, SlotBlueprint>> = {
  Irradiated_Tablet: slot('Irradiated_Tablet', bi('區域等級 +1（物品等級 81/82 基底）與換界石續航', 'Area Level +1 (ilvl 81/82 bases) & Waystone Sustain'), PREFIX_DENSITY_LOOT,
    ['TowerMapDroppedMapsIncrease', 'TowerMapAdditionalModifier', 'TowerAdditionalStrongbox1'],
    ['TowerMapDroppedMapsIncrease', 'TowerMapAdditionalModifier'],
    ['TowerMapDroppedMapsIncrease', 'TowerMapAdditionalModifier']),
  Breach_Tablet: slot('Breach_Tablet', bi('怪物密度、孕禮與巢血倍增', 'Monster Density, Wombgifts & Hiveblood Multiplier'), PREFIX_DENSITY_LOOT,
    ['TowerBreachWombgiftQuantity', 'TowerBreachHivebloodQuantity', 'TowerBreachMonsterQuantity', 'TowerBreachAdditionalRares'],
    ['TowerBreachWombgiftQuantity', 'TowerBreachHivebloodQuantity', 'TowerBreachMonsterQuantity'],
    ['TowerBreachWombgiftQuantity', 'TowerBreachMonsterQuantity']),
  Expedition_Tablet: slot('Expedition_Tablet', bi('日誌續航與維里西姆遺跡收益', 'Logbook Sustain & Verisium Remnant Cashflow'), PREFIX_DENSITY_LOOT,
    ['TowerExpeditionLogbookIncrease', 'TowerExpeditionIncreasedVerisium', 'TowerExpeditionRunicMonsters', 'TowerExpeditionChanceForTwinnedElites'],
    ['TowerExpeditionLogbookIncrease', 'TowerExpeditionIncreasedVerisium', 'TowerExpeditionChanceForTwinnedElites'],
    ['TowerExpeditionLogbookIncrease', 'TowerExpeditionChanceForTwinnedElites']),
  Ritual_Tablet: slot('Ritual_Tablet', bi('0.5.5 禁忌儀式預兆大獎與荒林精魂加成', '0.5.5 Forbidden Rites Omen Jackpots & Wildwood Wisp Boost'), PREFIX_DENSITY_LOOT,
    ['TowerRitualOmenChance', 'TowerRitualAdditionalReroll', 'TowerRitualTributeIncrease', 'TowerRitualDeferCostIncrease'],
    ['TowerRitualOmenChance', 'TowerRitualAdditionalReroll', 'TowerRitualTributeIncrease'],
    ['TowerRitualOmenChance', 'TowerRitualAdditionalReroll']),
  Delirium_Tablet: slot('Delirium_Tablet', bi('擬像碎片與譫妄密度提升', 'Simulacrum Splinters & Delirium Density Scaling'), PREFIX_DENSITY_LOOT,
    ['TowerDeliriumMonsterSplinterIncrease', 'TowerDeliriumPackSizeIncrease', 'TowerDeliriumBossChance', 'TowerDeliriumRareMonsterPause'],
    ['TowerDeliriumMonsterSplinterIncrease', 'TowerDeliriumPackSizeIncrease', 'TowerDeliriumBossChance'],
    ['TowerDeliriumMonsterSplinterIncrease', 'TowerDeliriumPackSizeIncrease']),
  Overseer_Tablet: slot('Overseer_Tablet', bi('地圖首領物品數量／稀有度與 +1 換界石掉落', 'Map Boss Quantity/Rarity & +1 Waystone Drops'), PREFIX_BOSS_SPEED,
    ['TowerMapBossQuantity', 'TowerMapBossRarity', 'TowerMapBossWaystoneChance', 'TowerMapDroppedMapsIncrease'],
    ['TowerMapBossQuantity', 'TowerMapBossRarity', 'TowerMapBossWaystoneChance'],
    ['TowerMapBossQuantity', 'TowerMapBossRarity']),
  Abyss_Tablet: slot('Abyss_Tablet', bi('褻瀆通貨與多深淵稀有怪密度', 'Desecrated Currency & Multi-Abyss Rare Density'), PREFIX_DENSITY_LOOT,
    ['TowerAbyss4AdditionalChance', 'TowerAbyssExtraTickets', 'TowerAbyssIncreasedRewards', 'TowerAbyssRareMonsterIncrease'],
    ['TowerAbyss4AdditionalChance', 'TowerAbyssExtraTickets', 'TowerAbyssIncreasedRewards'],
    ['TowerAbyss4AdditionalChance', 'TowerAbyssExtraTickets']),
  Temple_Tablet: slot('Temple_Tablet', bi('瓦爾信標水晶、傳奇首領與稀有寶箱', 'Vaal Beacon Crystals, Unique Boss & Rare Chests'), PREFIX_BOSS_SPEED,
    ['TowerIncursionTokenChance', 'TowerIncursionBossChance', 'TowerIncursionRareChestChance', 'TowerIncursionPackSize'],
    ['TowerIncursionTokenChance', 'TowerIncursionBossChance', 'TowerIncursionRareChestChance'],
    ['TowerIncursionTokenChance', 'TowerIncursionBossChance']),
};

const D = DEFAULT_FALLBACK_SLOTS;

export const GOAL_BLUEPRINTS: Readonly<Record<TabletGoal, GoalPlanBlueprint>> = {
  currency: {
    atlasMaster: 'Hilda',
    atlasMasterNodes: [bi('Breeding Season', 'Breeding Season'), bi('Mighty Prey', 'Mighty Prey'), bi('稀有密度與祭祀／裂痕節點', 'Rare Density & Ritual/Breach nodes')],
    slots: [D.Irradiated_Tablet!, D.Breach_Tablet!, D.Ritual_Tablet!],
    fallbackSlugs: ['Expedition_Tablet', 'Abyss_Tablet', 'Delirium_Tablet', 'Overseer_Tablet', 'Temple_Tablet'],
    synergyNotes: [
      bi('三個地圖裝置碑牌都搭配 100%–125% 玩家物品稀有度、怪物群大小與稀有怪物前綴；輻照（+1 怪物等級）可解鎖物品等級 81–82 的基底。',
        'Pair 100%–125% Player IIR with Pack Size + Rare Monster prefixes across all 3 Map Device tablets; Irradiated (+1 Monster Level) unlocks ilvl 81–82 bases.'),
      bi('在聖花輿圖區塊上，第 3 欄的祭祀碑牌會在裂痕怪群之外，再倍增荒林精魂的密度。',
        'On Sacred Bloom Atlas clusters, Slot 3 Ritual Tablet multiplies Viridian Wildwood Wisp density on top of Breach packs.'),
    ],
  },
  breach: {
    atlasMaster: 'Hilda',
    atlasMasterNodes: [bi('Breeding Season', 'Breeding Season'), bi('裂痕怪物密度與 Clasped Hand 區塊', 'Breach Monster Density & Clasped Hand cluster')],
    slots: [
      slot('Breach_Tablet', bi('主要裂痕獎勵倍增（孕禮與巢血）', 'Primary Breach Reward Multiplier (Wombgifts & Hiveblood)'), PREFIX_DENSITY_LOOT,
        ['TowerBreachWombgiftQuantity', 'TowerBreachHivebloodQuantity', 'TowerBreachMonsterQuantity'],
        ['TowerBreachWombgiftQuantity', 'TowerBreachHivebloodQuantity'],
        ['TowerBreachWombgiftQuantity', 'TowerBreachHivebloodQuantity']),
      slot('Breach_Tablet', bi('次要裂痕密度與 Vruun 首領強化', 'Secondary Breach Density & Vruun Boss Scaling'), PREFIX_DENSITY_LOOT,
        ['TowerBreachMonsterQuantity', 'TowerBreachAdditionalRares', 'TowerBreachBossChance'],
        ['TowerBreachMonsterQuantity', 'TowerBreachAdditionalRares'],
        ['TowerBreachMonsterQuantity', 'TowerBreachAdditionalRares', 'TowerBreachBossChance']),
      D.Irradiated_Tablet!,
    ],
    fallbackSlugs: ['Overseer_Tablet', 'Delirium_Tablet', 'Ritual_Tablet', 'Abyss_Tablet'],
    synergyNotes: [
      bi('選擇開闊的地圖地形，讓不穩定裂痕能無阻擴張；高移動速度（1.40 倍以上）與全螢幕範圍技能能最大化裂痕稀有怪的清理。',
        'Run open map layouts so Unstable Breaches expand unobstructed; high move speed (1.40x+) and screen-wide AoE maximize Rare Breach clears.'),
      bi('輻照（+1 怪物等級）會把裂痕戒指與孕禮的掉落推向物品等級 82。',
        'Irradiated (+1 Monster Level) raises Breach Rings and Wombgift drops toward ilvl 82.'),
    ],
  },
  delirium: {
    atlasMaster: 'Doryani',
    atlasMasterNodes: [bi('Improved Calibration', 'Improved Calibration'), bi('Disengaged Safeties', 'Disengaged Safeties'), bi('譫妄碎片與情緒區塊', 'Delirium Splinter & Emotion cluster')],
    slots: [
      D.Delirium_Tablet!,
      slot('Breach_Tablet', bi('高密度迷霧填充（快速推進譫妄獎勵階級）', 'High-Density Fog Filler (pushes Delirium reward tiers fast)'), PREFIX_DENSITY_LOOT,
        ['TowerBreachMonsterQuantity', 'TowerBreachAdditionalRares', 'TowerBreachWombgiftQuantity'],
        ['TowerBreachMonsterQuantity', 'TowerBreachAdditionalRares'],
        ['TowerBreachMonsterQuantity', 'TowerBreachAdditionalRares']),
      D.Irradiated_Tablet!,
    ],
    fallbackSlugs: ['Abyss_Tablet', 'Overseer_Tablet', 'Ritual_Tablet', 'Expedition_Tablet'],
    synergyNotes: [
      bi('線性地形能最大化譫妄迷霧深度；裂痕會在鏡子計時內產生密集怪群，推高擬像碎片的堆疊。',
        'Linear layouts maximize Delirium Fog depth; Breach spawns dense monster packs inside the Mirror timer to push Simulacrum Splinter stacks.'),
      bi('低階液態情緒變賣前，先確認重鑄台的 3 換 1 升級。',
        'Check 3-to-1 Reforging Bench Liquid Emotion upgrades before liquidating low emotions.'),
    ],
  },
  expedition: {
    atlasMaster: 'Jado',
    atlasMasterNodes: [bi('Partial Translations', 'Partial Translations'), bi('Long Days', 'Long Days'), bi('探險日誌與遺跡區塊', 'Expedition Logbook & Remnant cluster')],
    slots: [
      slot('Expedition_Tablet', bi('主要日誌數量與符文怪物複製', 'Primary Logbook Quantity & Runic Monster Duplication'), PREFIX_DENSITY_LOOT,
        ['TowerExpeditionLogbookIncrease', 'TowerExpeditionRunicMonsters', 'TowerExpeditionChanceForTwinnedElites'],
        ['TowerExpeditionLogbookIncrease', 'TowerExpeditionChanceForTwinnedElites'],
        ['TowerExpeditionLogbookIncrease', 'TowerExpeditionChanceForTwinnedElites']),
      slot('Expedition_Tablet', bi('次要維里西姆遺跡與維里西姆產量堆疊', 'Secondary Verisium Remnant & Verisium Yield Stacking'), PREFIX_DENSITY_LOOT,
        ['TowerExpeditionIncreasedVerisium', 'TowerExpeditionChanceForVerisiumRemnant', 'TowerExpedition2RunicModPassoverChance'],
        ['TowerExpeditionIncreasedVerisium', 'TowerExpeditionChanceForVerisiumRemnant'],
        ['TowerExpeditionIncreasedVerisium', 'TowerExpeditionChanceForVerisiumRemnant']),
      D.Irradiated_Tablet!,
    ],
    fallbackSlugs: ['Breach_Tablet', 'Overseer_Tablet', 'Abyss_Tablet', 'Ritual_Tablet'],
    synergyNotes: [
      bi('把炸藥串連到日誌機率、符文怪物標記與維里西姆遺跡上（絕對不要引爆會讓怪物免疫你主要傷害類型的遺跡）。',
        "Chain explosives onto Logbook chance, Runic Monster markers, and Verisium Remnants (never blow up a Remnant granting immunity to your build's primary damage type)."),
      bi('輻照（+1 怪物等級）會提高日誌與 Rog 製作基底的物品等級。',
        'Irradiated (+1 Monster Level) lifts Logbook and Rog crafting base item levels.'),
    ],
  },
  ritual: {
    atlasMaster: 'Hilda',
    atlasMasterNodes: [bi('Breeding Season', 'Breeding Season'), bi('Mighty Prey', 'Mighty Prey'), bi('祭祀延後與 Royal Lenience 區塊', 'Ritual Deferral & Royal Lenience cluster')],
    slots: [
      slot('Ritual_Tablet', bi('主要預兆機率與額外重擲（+0.5.5 荒林精魂）', 'Primary Omen Odds & Extra Rerolls (+0.5.5 Wildwood Wisps)'), PREFIX_DENSITY_LOOT,
        ['TowerRitualOmenChance', 'TowerRitualAdditionalReroll', 'TowerRitualTributeIncrease'],
        ['TowerRitualOmenChance', 'TowerRitualAdditionalReroll'],
        ['TowerRitualOmenChance', 'TowerRitualAdditionalReroll']),
      slot('Ritual_Tablet', bi('次要貢禮提升與延後／重擲成本', 'Secondary Tribute Scaling & Defer/Reroll Economy'), PREFIX_DENSITY_LOOT,
        ['TowerRitualTributeIncrease', 'TowerRitualDeferCostIncrease', 'TowerRitualRerollCostIncrease', 'TowerRitualChanceForNoCost'],
        ['TowerRitualTributeIncrease', 'TowerRitualDeferCostIncrease', 'TowerRitualRerollCostIncrease'],
        ['TowerRitualTributeIncrease', 'TowerRitualDeferCostIncrease']),
      D.Irradiated_Tablet!,
    ],
    fallbackSlugs: ['Breach_Tablet', 'Overseer_Tablet', 'Abyss_Tablet', 'Expedition_Tablet'],
    synergyNotes: [
      bi('PoE2 0.5.5 禁忌儀式：跑祭祀碑牌前務必先在輿圖區塊套用聖花——祭祀碑牌會直接倍增荒林精魂（Sacred Bloom）。',
        'Patch 0.5.5 Forbidden Rites: Always apply Sacred Blooms to your Atlas cluster before running Ritual Tablets — Ritual Tablets directly multiply Viridian Wildwood Wisps.'),
      bi('先清地圖首領的祭壇，讓首領串入之後的祭祀，累積大量貢禮。',
        'Clear the Map Boss Ritual Altar FIRST so the boss cascades into subsequent Rituals for massive Tribute totals.'),
    ],
  },
  boss_rush: {
    atlasMaster: 'Doryani',
    atlasMasterNodes: [bi('Disengaged Safeties', 'Disengaged Safeties'), bi('Precursor Terraformer／地圖首領與瓦爾神廟區塊', 'Precursor Terraformer / Map Boss & Vaal Temple cluster')],
    slots: [D.Overseer_Tablet!, D.Irradiated_Tablet!, D.Temple_Tablet!],
    fallbackSlugs: ['Breach_Tablet', 'Expedition_Tablet', 'Abyss_Tablet', 'Ritual_Tablet'],
    synergyNotes: [
      bi('強化的地圖首領保證換界石 +1 階推進；在短地形上直衝首領與瓦爾信標。',
        'Powerful Map Bosses guarantee +1 tier Waystone progression; sprint directly to Boss and Vaal Beacons on short layouts.'),
      bi('玩家物品稀有度不會影響保證掉落的堡壘碎片或瓦爾神廟通貨——優先堆移動速度與單體爆發輸出。',
        'Player IIR does not scale guaranteed Citadel Fragments or Vaal Temple currencies — prioritize Move Speed and single-target burst DPS.'),
    ],
  },
  abyss: {
    atlasMaster: 'Hilda',
    atlasMasterNodes: [bi('Breeding Season', 'Breeding Season'), bi('Mighty Prey', 'Mighty Prey'), bi('深淵深處與深淵坑密度節點', 'Abyssal Depths & Pit density nodes')],
    slots: [
      slot('Abyss_Tablet', bi('主要多深淵生成與褻瀆通貨', 'Primary Multi-Abyss Spawns & Desecrated Currency'), PREFIX_DENSITY_LOOT,
        ['TowerAbyss4AdditionalChance', 'TowerAbyssAdditionalChance', 'TowerAbyssExtraTickets'],
        ['TowerAbyss4AdditionalChance', 'TowerAbyssExtraTickets'],
        ['TowerAbyss4AdditionalChance', 'TowerAbyssExtraTickets']),
      slot('Abyss_Tablet', bi('次要深淵坑獎勵、深淵深處與深淵稀有怪', 'Secondary Pit Rewards, Abyssal Depths & Abyssal Rares'), PREFIX_DENSITY_LOOT,
        ['TowerAbyssIncreasedRewards', 'TowerAbyssDepthsChance', 'TowerAbyssRareMonsterIncrease'],
        ['TowerAbyssIncreasedRewards', 'TowerAbyssDepthsChance'],
        ['TowerAbyssIncreasedRewards', 'TowerAbyssRareMonsterIncrease']),
      D.Irradiated_Tablet!,
    ],
    fallbackSlugs: ['Breach_Tablet', 'Overseer_Tablet', 'Ritual_Tablet', 'Temple_Tablet'],
    synergyNotes: [
      bi('堆疊深淵稀有怪與 4 深淵分裂會倍增褻瀆通貨，可用於高利潤製作或在 Alva 處變現。',
        'Stacking Abyssal Rare Monsters and 4-Abyss Schism multiplies Desecrated Currency for high-margin crafting or Alva liquidation.'),
      bi('輻照（+1 怪物等級）會提高深淵深處與褻瀆基底的物品等級。',
        'Irradiated (+1 Monster Level) lifts Abyssal Depths and Desecrated base item levels.'),
    ],
  },
  temple: {
    atlasMaster: 'Doryani',
    atlasMasterNodes: [bi('Disengaged Safeties', 'Disengaged Safeties'), bi('Precursor Terraformer／瓦爾神廟區塊', 'Precursor Terraformer / Fate of the Vaal Temple cluster')],
    slots: [
      slot('Temple_Tablet', bi('主要瓦爾信標水晶與信標傳奇首領', 'Primary Vaal Beacon Crystals & Unique Beacon Boss'), PREFIX_BOSS_SPEED,
        ['TowerIncursionTokenChance', 'TowerIncursionBossChance', 'TowerIncursionRareChestChance'],
        ['TowerIncursionTokenChance', 'TowerIncursionBossChance'],
        ['TowerIncursionTokenChance', 'TowerIncursionBossChance']),
      slot('Temple_Tablet', bi('次要信標稀有寶箱與信標怪物群大小', 'Secondary Rare Beacon Chests & Beacon Pack Size'), PREFIX_DENSITY_LOOT,
        ['TowerIncursionRareChestChance', 'TowerIncursionPackSize', 'TowerIncursionExtraPacks'],
        ['TowerIncursionRareChestChance', 'TowerIncursionPackSize'],
        ['TowerIncursionRareChestChance', 'TowerIncursionPackSize']),
      D.Irradiated_Tablet!,
    ],
    fallbackSlugs: ['Overseer_Tablet', 'Breach_Tablet', 'Abyss_Tablet', 'Expedition_Tablet'],
    synergyNotes: [
      bi('瓦爾信標會掉落 Lira Vaal 充能水晶，並供應瓦爾神廟以取得建築師之石、遠古注能器與獻祭之石。',
        "Vaal Beacons drop Lira Vaal Energised Crystals and feed Fate of the Vaal Temple runs for Architect's Orbs, Ancient Infusers, and Orbs of Sacrifice."),
      bi('搭配輻照（+1 怪物等級）與快速地形，迅速循環信標。',
        'Pair with Irradiated (+1 Monster Level) and fast layouts to cycle Beacons rapidly.'),
    ],
  },
  xp: {
    atlasMaster: 'Hilda',
    atlasMasterNodes: [bi('Breeding Season', 'Breeding Season'), bi('怪物群大小與神龕／魔法怪密度節點', 'Pack Size & Shrine/Magic-Monster density nodes')],
    slots: [
      slot('Irradiated_Tablet', bi('區域等級 +1（更高經驗曲線）+ 經驗前綴與神龕', 'Area Level +1 (Higher XP Curve) + Experience Prefix & Shrines'), PREFIX_XP,
        ['TowerAdditionalShrine1', 'TowerMapDroppedMapsIncrease'],
        ['TowerAdditionalShrine1', 'TowerMapDroppedMapsIncrease'],
        ['TowerAdditionalShrine1', 'TowerMapDroppedMapsIncrease']),
      slot('Breach_Tablet', bi('安全的高密度怪物潮（怪物群大小 + 魔法／稀有怪群）', 'Safe High-Density Monster Waves (Pack Size + Magic/Rare Packs)'), PREFIX_XP,
        ['TowerBreachMonsterQuantity', 'TowerBreachAdditionalRares', 'TowerAdditionalShrine1'],
        ['TowerBreachMonsterQuantity', 'TowerAdditionalShrine1'],
        ['TowerBreachMonsterQuantity', 'TowerBreachAdditionalRares']),
      slot('Overseer_Tablet', bi('地圖首領 +40–80% 經驗加成與額外神龕', 'Map Boss +40–80% Experience Bonus & Extra Shrines'), PREFIX_XP,
        ['TowerMapBossExperience', 'TowerMapBossAdditionalShrine', 'TowerAdditionalShrine1'],
        ['TowerMapBossExperience', 'TowerMapBossAdditionalShrine'],
        ['TowerMapBossExperience', 'TowerMapBossAdditionalShrine']),
    ],
    fallbackSlugs: ['Abyss_Tablet', 'Delirium_Tablet', 'Expedition_Tablet', 'Temple_Tablet'],
    synergyNotes: [
      bi('衝 95–100 級時請使用 4 詞綴稀有換界石（2 次復活）——在 6 詞綴、0 次復活的換界石上死一次，會抹掉數小時的經驗並浪費碑牌使用次數。',
        'Stick to 4-mod Rare Waystones (2 revives available) when pushing Lv 95–100 — 1 death on a 6-mod 0-revive Waystone wipes hours of XP and forfeits Tablet uses.'),
      bi('輻照（+1 怪物等級）會把區域等級提高到 80–82，降低經驗懲罰。',
        'Irradiated (+1 Monster Level) raises zone level to 80–82 to reduce XP penalty.'),
    ],
  },
  ssf: {
    atlasMaster: 'Jado',
    atlasMasterNodes: [bi('Partial Translations', 'Partial Translations'), bi('Long Days', 'Long Days'), bi('Unforeseen Treats', 'Unforeseen Treats')],
    slots: [
      slot('Expedition_Tablet', bi('Rog 自製裝備、Tujen 通貨與日誌續航', 'Rog Self-Craft Gear, Tujen Currency & Logbook Sustain'), PREFIX_SSF,
        ['TowerExpeditionLogbookIncrease', 'TowerExpeditionBuriedStrongboxes', 'TowerExpeditionRunicMonsters'],
        ['TowerExpeditionLogbookIncrease', 'TowerExpeditionBuriedStrongboxes'],
        ['TowerExpeditionLogbookIncrease', 'TowerExpeditionChanceForTwinnedElites']),
      slot('Irradiated_Tablet', bi('物品等級 81/82 製作基底、換界石續航與精華', 'ilvl 81/82 Crafting Bases, Waystone Sustain & Essences'), PREFIX_SSF,
        ['TowerMapDroppedMapsIncrease', 'TowerAdditionalStrongbox1'],
        ['TowerMapDroppedMapsIncrease', 'TowerAdditionalStrongbox1'],
        ['TowerMapDroppedMapsIncrease', 'TowerMapAdditionalModifier']),
      slot('Abyss_Tablet', bi('用於確定性 SSF 製作的褻瀆通貨', 'Desecrated Currency for Deterministic SSF Crafting'), PREFIX_SSF,
        ['TowerAbyssExtraTickets', 'TowerAbyssIncreasedRewards', 'TowerAbyssAdditionalChance'],
        ['TowerAbyssExtraTickets', 'TowerAbyssIncreasedRewards'],
        ['TowerAbyssExtraTickets', 'TowerAbyss4AdditionalChance']),
    ],
    fallbackSlugs: ['Overseer_Tablet', 'Breach_Tablet', 'Ritual_Tablet', 'Temple_Tablet'],
    synergyNotes: [
      bi('Jado 會提高多用途碑牌與傳承寶石的掉落，適合自力推進。',
        'Jado boosts versatile tablet drops and Lineage gems for self-found progression.'),
      bi('結合輻照（+1 怪物等級）、探險（Rog）與深淵（褻瀆通貨），自行取得物品等級 82 的製作基底與確定性詞綴。',
        'Combine Irradiated (+1 Monster Level) with Expedition (Rog) and Abyss (Desecrated Currency) to self-source ilvl 82 crafting bases and deterministic modifiers.'),
    ],
  },
};
