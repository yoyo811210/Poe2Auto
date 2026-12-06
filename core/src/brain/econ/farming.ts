// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
// Patch 0.5.5 league-start / Atlas farming strategy ranking (trade/farming.py). Market depth comes from
// live poe2scout category summaries (EconomyService.getCategoryMarketSummary); build fit from PoB stats.
// poe2brain's "recommended_commands" (its own CLI) are not ported.
import type { CategoryMarketRow, CategoryMarketSummary, EconomyService } from './economy.ts';
import { type Text, fmtFixed, fmtSigned, fmtThousands, pyRound, t } from './util.ts';

export type LeagueStage = 'day1' | 'early' | 'mid' | 'endgame';
export type FarmingFocus = 'balanced' | 'steady' | 'jackpot' | 'speed';
export const LEAGUE_STAGES: readonly LeagueStage[] = ['day1', 'early', 'mid', 'endgame'];
export const FARMING_FOCUSES: readonly FarmingFocus[] = ['balanced', 'steady', 'jackpot', 'speed'];

const STAGE_ZH: Record<LeagueStage, string> = { day1: '開季首日', early: '賽季初期', mid: '賽季中期', endgame: '終局' };

/** The PoB numbers the scorer reads (poe2brain models.builds.BuildStats subset). */
export interface FarmingBuildStats {
  effectiveDps: number;
  totalEhp: number;
  physMaxHit: number;
  /** 1.0 = base speed. */
  movementSpeedMod: number;
  lifeUnreserved: number;
  energyShield: number;
  life: number;
  chaosImmune: boolean;
  itemRarityPct?: number | null;
  ascendancyName?: string | null;
  className?: string | null;
  level?: number | null;
  mainSkill?: string | null;
}

interface FarmingLoopSpec {
  id: string;
  name: Text;
  category: 'progression' | 'mapping' | 'trial' | 'bossing' | 'base_farming';
  stages: LeagueStage[];
  marketCategories: string[];
  marketTokens: string[];
  entryTokens: string[];
  minBudgetEx: number;
  minDps: number;
  idealDps: number;
  minEhp: number;
  minPhysMaxHit: number;
  minMoveSpeed: number;
  speedWeight: number;
  variance: 'low' | 'medium' | 'high';
  atlasMaster: string;
  atlasMasterNodes: string[];
  tabletSetup: Text;
  waystoneTierPlan: Text;
  iirGuidance: Text;
  creatorArchetype: Text;
  executionSteps: Text[];
  requiresNonNegativeIir?: boolean;
  requiresNegativeIir?: boolean;
  penalizesEsBypass?: boolean;
  honourSensitive?: boolean;
}

const FARMING_LOOPS: readonly FarmingLoopSpec[] = [
  {
    id: 'fortress_atlas_rush',
    name: t('起源要塞速推（解鎖異界天賦 + 賣多餘石板／換界石）', 'Origins of Divinity Fortress Rush (Atlas Unlocks + Tablet Flipping)'),
    category: 'progression', stages: ['day1', 'early'], marketCategories: ['map', 'fragments'], marketTokens: [], entryTokens: [],
    minBudgetEx: 0, minDps: 80_000, idealDps: 350_000, minEhp: 10_000, minPhysMaxHit: 3_000, minMoveSpeed: 1.15, speedWeight: 0.85, variance: 'low',
    atlasMaster: 'Jado', atlasMasterNodes: ['Partial Translations', 'Long Days', 'Unforeseen Treats'],
    tabletSetup: t('不放或只放便宜的輻射／監督者石板；把用不到的祭祀／探險／裂痕石板賣掉', 'Run bare or cheap Irradiated/Overseer Tablets; sell unrun Ritual/Expedition/Breach tablets'),
    waystoneTierPlan: t('立刻從 T1 推到 T15（2 詞綴魔法／4 詞綴稀有，保留 4–2 次復活）；獵殺強大地圖首領以獲得 +1 階換界石', 'Push T1->T15 immediately (2-mod Magic / 4-mod Rare for 4–2 revives); hunt Powerful Map Bosses for +1 Waystone drops'),
    iirGuidance: t('0%–50% 物品稀有度即可——首日絕不犧牲清圖速度或抗性', '0%–50% IIR is fine — never sacrifice clear speed or resists on Day 1'),
    creatorArchetype: t('首日速推標準打法（Fubgun / Zizaran / 某雷）', 'Day-1 speed-progression standard (Fubgun / Zizaran / 某雷)'),
    executionSteps: [
      t('低階地圖跳過慢速的完整清圖機制；快速打通要塞塔、門戶與謎題密室以取得異界天賦點。', 'Skip slow full-clear mechanics in low tiers; blitz Fortress Towers, Gateways, and Enigma Chambers for Atlas Passive Points.'),
      t('鎖定異界地圖上的強大地圖首領，保證 +1 階換界石，一路衝到 T15。', 'Target Powerful Map Bosses on the Atlas to guarantee +1 tier Waystone sustain straight to T15.'),
      t('及早擊敗任務神性仲裁者，自動完成要塞區段並快速解鎖天賦群。', 'Defeat the Quest Arbiter of Divinity early to auto-complete Fortress sections and unlock passive clusters fast.'),
      t('趁開季需求高峰，出清多餘的石板、高階換界石與首領碎片。', 'Liquidate early-league excess Tablets, high-tier Waystones, and Boss Fragments while early demand peaks.'),
    ],
  },
  {
    id: 'expedition_olroth',
    name: t('探險 + 歐洛斯傳奇日誌（開季 1–3 天最穩定）', "Expedition & Olroth's Saga Logbooks (Day 1–3 Consistency King)"),
    category: 'mapping', stages: ['day1', 'early', 'mid', 'endgame'], marketCategories: ['expedition', 'verisium'], marketTokens: [], entryTokens: ['logbook', 'expedition tablet'],
    minBudgetEx: 40, minDps: 300_000, idealDps: 1_500_000, minEhp: 16_000, minPhysMaxHit: 4_500, minMoveSpeed: 1.15, speedWeight: 0.45, variance: 'low',
    atlasMaster: 'Jado', atlasMasterNodes: ['Partial Translations', 'Long Days', 'Expedition Logbook/Remnant cluster'],
    tabletSetup: t('地圖裝置放 2–3 個探險石板（日誌掉落機率 + 更多殘骸／稀有怪物）', '2–3x Expedition Tablets in Map Device (Logbook drop chance + Increased Remnant/Rare monsters)'),
    waystoneTierPlan: t('T15 4 詞綴稀有（2 次復活）穩定產日誌；物理最大承受 >7k 才跑 6 詞綴', 'T15 4-mod Rare (2 revives) for safe Logbook sustain; 6-mod only when >7k Phys Max Hit'),
    iirGuidance: t('75%–125% 物品稀有度有助稀有物品／通貨掉落；日誌與文物寶箱則取決於區域／石板詞綴', '75%–125% IIR helps rare/currency drops, while Logbook & Artifact chests scale off Area/Tablet mods'),
    creatorArchetype: t('開季穩定通貨 + 自製裝備循環（XTheFarmerX / BawLoch / 大白）', 'Early-league steady currency + self-craft loop (XTheFarmerX / BawLoch / 大白)'),
    executionSteps: [
      t('把探險炸藥連到日誌機率、符文怪物標記與維瑞西姆／文物寶箱上（避開免疫你傷害的殘骸！）。', 'Chain Expedition explosives onto Logbook chance, Runic Monster markers, and Verisium/Artifact chests (avoid immune-to-your-damage Remnants!).'),
      t('在圖珍處換成流通的崇高石／混沌石／神聖石，並用羅格打造高利潤的早期稀有裝備。', 'Cash out Tujen for immediate liquid Exalted/Chaos/Divine currency and use Rog to craft high-margin early Rare gear.'),
      t('跑歐洛斯傳奇日誌取得維瑞西姆殘骸、血脈寶石與首領傳奇——或在開季 1–2 天大量出售日誌。', "Run Olroth's Saga Logbooks for Verisium Remnants, Lineage Gems, and boss uniques — or bulk-sell Logbooks on Day 1–2."),
    ],
  },
  {
    id: 'ritual_wildwood',
    name: t('禁忌秘儀祭壇 + 聖花與翠綠荒林（預兆大獎流）', 'Forbidden Rites Ritual + Sacred Blooms & Viridian Wildwood'),
    category: 'mapping', stages: ['early', 'mid', 'endgame'], marketCategories: ['ritual'], marketTokens: [], entryTokens: ['ritual tablet', 'sacred bloom', 'audience with the king'],
    minBudgetEx: 75, minDps: 600_000, idealDps: 3_000_000, minEhp: 22_000, minPhysMaxHit: 6_000, minMoveSpeed: 1.2, speedWeight: 0.55, variance: 'high',
    atlasMaster: 'Hilda', atlasMasterNodes: ['Breeding Season', 'Mighty Prey', 'Ritual Deferral / Royal Lenience cluster'],
    tabletSetup: t('地圖裝置放祭祀石板，搭配異界地圖上的聖花群（祭祀石板直接提高荒林精靈密度！）', 'Ritual Tablets in Map Device paired with Sacred Bloom clusters on Atlas (Ritual Tablets directly boost Wildwood Wisp density!)'),
    waystoneTierPlan: t('前期 T15 4 詞綴（2 次復活）→ 物理最大承受 ≥ 7,500 後改 6 詞綴（0 次復活）；祭祀地圖一定先殺地圖首領讓它重生', 'T15 4-mod (2 revives) early -> 6-mod (0 revives) once Phys Max Hit >= 7,500; always kill Map Boss inside Ritual first so it respawns'),
    iirGuidance: t('100%–125% 玩家物品稀有度與野性精靈、區域稀有度相乘，大幅提升通貨／傳奇', '100%–125% Player IIR multiplies with Wild Wisps + Area Rarity for massive currency/unique upgrades'),
    creatorArchetype: t('0.5.5 禁忌秘儀大獎循環（poeguy007 / Operator Otter）', '0.5.5 Forbidden Rites jackpot loop (poeguy007 / Operator Otter)'),
    executionSteps: [
      t('把聖花用在異界地圖群上，並在地圖裝置搭配祭祀石板，倍增翠綠荒林精靈收益。', 'Apply Sacred Blooms to Atlas clusters and pair them with Ritual Tablets in the Map Device to multiply Viridian Wildwood Wisp yield.'),
      t('在荒林中跟著白色精靈延伸光照／揭示路徑，同時疊加原始（魔法）、鮮明（+稀有詞綴）與野性（稀有度）精靈。', 'Inside the Wildwood, follow White Wisps to extend light/reveal paths while stacking Primal (Magic), Vivid (+Rare mods), and Wild (Rarity) Wisps.'),
      t('祭祀地圖先清地圖首領的祭壇，讓首領連鎖出現在之後的祭祀中，取得最多貢品。', 'In Ritual maps, clear the Map Boss altar first so the boss cascades into subsequent Rituals for maximum Tribute.'),
      t('延後購買即時經濟資料中價值最高的預兆與聖花。', 'Defer top-value live Omens and Sacred Blooms surfaced by the live economy feed.'),
    ],
    requiresNonNegativeIir: true, penalizesEsBypass: true,
  },
  {
    id: 'breach_speed',
    name: t('裂痕極速清圖（催化劑、裂痕戒指與賽西特）', 'Breach Speed-Mapping (Catalysts, Breach Rings & Xesht)'),
    category: 'mapping', stages: ['day1', 'early', 'mid', 'endgame'], marketCategories: ['breach', 'fragments'], marketTokens: ['catalyst', 'breach'], entryTokens: ['breach tablet', 'breachstone'],
    minBudgetEx: 10, minDps: 500_000, idealDps: 2_500_000, minEhp: 18_000, minPhysMaxHit: 5_000, minMoveSpeed: 1.3, speedWeight: 0.95, variance: 'low',
    atlasMaster: 'Hilda', atlasMasterNodes: ['Breeding Season', 'Breach Monster Density & Clasp nodes'],
    tabletSetup: t('地圖裝置放 2–3 個裂痕石板（額外裂痕 + 碎片／怪物密度 + 稀有怪物）', '2–3x Breach Tablets in Map Device (Additional Breaches + Splinter/Monster Density + Rare Monsters)'),
    waystoneTierPlan: t('優先 T15 4 詞綴稀有（2 次復活）、開闊地形 + 怪物群大小；多餘的 T15 拿去瓦爾換 T16 物等 82 底材', 'T15 4-mod Rare (2 revives) prioritized for open layouts + Pack Size; Vaal surplus T15s for T16 ilvl 82 bases'),
    iirGuidance: t('100%–125% 玩家物品稀有度正是裂痕通貨與傳奇轉換的甜蜜點，又不拖慢清圖', '100%–125% Player IIR is the exact sweet spot for Breach currency & unique conversion without slowing clear'),
    creatorArchetype: t('高速清圖玩家的主力（Fubgun / Crouching Tuna / ksc小波）', 'High-velocity zoom-mapper staple (Fubgun / Crouching Tuna / ksc小波)'),
    executionSteps: [
      t('在寬闊地形的地圖上把裂痕石板放進地圖裝置，讓裂痕不受阻擋地擴張。', 'Slot Breach Tablets in the Map Device on wide/open map layouts so Breaches expand unimpeded.'),
      t('優先移動速度（1.40x 以上）與全螢幕範圍／先驅連鎖清怪，打開每個緊握之手與稀有怪群。', 'Prioritize movement speed (1.40x+) and screen-wide AoE/Herald chain clears to open every Clasped Hand and Rare pack.'),
      t('把當下高價的催化劑與物等 82 裂痕戒指大量賣給藏身處工匠；依首領期望值決定自己打或賣裂痕石。', 'Bulk-sell top-priced live Catalysts and ilvl 82 Breach Rings to hideout crafters; run or sell Breachstones based on live boss EV.'),
    ],
    requiresNonNegativeIir: true,
  },
  {
    id: 'sekhema_trials',
    name: t('賽克瑪試煉（榮耀抗性聖物速刷 + 昇華代打）', 'Trial of the Sekhemas (Honour Relic Farming + Ascendancy Carries)'),
    category: 'trial', stages: ['day1', 'early', 'mid', 'endgame'], marketCategories: ['sanctum', 'jewel'], marketTokens: ['desperate', 'flame', 'darkness', 'time-lost', 'changing', 'peacemaker'], entryTokens: ['barya', 'desperate alliance'],
    minBudgetEx: 30, minDps: 400_000, idealDps: 2_000_000, minEhp: 18_000, minPhysMaxHit: 4_500, minMoveSpeed: 1.35, speedWeight: 0.8, variance: 'low',
    atlasMaster: 'None (Instance Trial — Atlas tree inactive)', atlasMasterNodes: ['Cap 75% Honour Resistance on Relics', 'Stack >=120% Relic Quantity for double Unique Relics'],
    tabletSetup: t('不用石板——使用物等 75–80+ 的巨靈巴利亞 + 聖物祭壇配置', 'No Tablets — uses ilvl 75–80+ Djinn Barya + Relic Altar loadout'),
    waystoneTierPlan: t('4 層物等 80 巨靈巴利亞（先堆榮耀抗性 → 商人選項 → 移動速度 → 聖物數量）', '4-Floor ilvl 80 Djinn Barya (stack Honour Res -> Merchant choices -> Movement Speed -> Relic Quant)'),
    iirGuidance: t('玩家物品稀有度不能取代聖物數量；在試煉中把稀有度後綴換成移速／能量護盾／傷害', 'Player IIR does NOT replace Relic Quantity; swap IIR suffixes for Move Speed / ES / DPS inside Trials'),
    creatorArchetype: t('開季 1–7 天保底收入 + 代打（poeguy007 / z3r0pointflux / 大白）', 'Day 1–7 guaranteed income + carries (poeguy007 / z3r0pointflux / 大白)'),
    executionSteps: [
      t('先用便宜的雙耳瓶／封印聖物把榮耀抗性堆到 75%；榮耀直接取決於你的生命 + 能量護盾總量。', 'Cap 75% Honour Resistance first using cheap Amphora/Seal Relics; Honour scales directly off your Life + ES pool.'),
      t('開季 1–3 天在札洛克處販售第 3／4 次昇華代打，同時賺時光珠寶與皇家／秘術師寶箱。', 'On Day 1–3, monetize 3rd/4th Ascendancy carries at Zarokh alongside Time-Lost Jewels and Royal/Arcanist chests.'),
      t('把怪物掉落聖物數量堆到 ≥120%，讓札洛克掉落雙倍傳奇聖物。', 'Scale to >=120% increased Quantity of Relics dropped by Monsters so Zarokh drops double Unique Relics.'),
    ],
    honourSensitive: true,
  },
  {
    id: 'trial_of_chaos',
    name: t('混沌試煉（保底魂核與試煉大師命運）', 'Trial of Chaos (Guaranteed Soul Cores & Trialmaster Fates)'),
    category: 'trial', stages: ['early', 'mid', 'endgame'], marketCategories: ['ultimatum', 'fragments'], marketTokens: ['soul core', 'fate'], entryTokens: ['ultimatum', 'fate'],
    minBudgetEx: 40, minDps: 750_000, idealDps: 2_500_000, minEhp: 24_000, minPhysMaxHit: 6_500, minMoveSpeed: 1.2, speedWeight: 0.5, variance: 'low',
    atlasMaster: 'None (Instance Trial — Atlas tree inactive)', atlasMasterNodes: ['Skip Day 1 until Chaos Res & Phys Max Hit are online'],
    tabletSetup: t('不用石板——使用 10 房間的銘刻最後通牒', 'No Tablets — uses 10-Room Inscribed Ultimatums'),
    waystoneTierPlan: t('物等 75–80 的 10 房間銘刻最後通牒（避開會針對你弱點而疊加的致命試煉）', 'ilvl 75–80 10-Room Inscribed Ultimatum (avoid deadly stacking tribulations matching your build weakness)'),
    iirGuidance: t('魂核與命運房間獎勵不受玩家物品稀有度影響——堆傷害與坦度以快速通關 10 房', 'Soul Core & Fate room rewards are unaffected by Player IIR — maximize DPS & tankiness for fast 10-room clears'),
    creatorArchetype: t('第 2 天起的穩定流通底價收入（非尋寶的坦克清圖 / 大白）', 'Steady liquid floor Day 2+ (non-MF tanky mappers / 大白)'),
    executionSteps: [
      t('等到第 2 天以後，抗性、混沌抗性與物理最大承受（≥6,500）足以承受 10 層疊加試煉再開始。', 'Wait until Day 2+ when resists, Chaos Res, and Phys Max Hit (>=6,500) comfortably survive 10 stacked tribulations.'),
      t('優先選擇快速完成的房間，並在阿爾瓦處出清當下高價魂核，換成穩定的神聖石。', 'Prioritize fast-completion rooms and liquidate top live Soul Cores on Alva for zero-friction Divine flow.'),
      t('集齊致命／勝利／怯懦命運來挑戰試煉大師，或整批出售。', 'Assemble Deadly / Victorious / Cowardly Fates to run Trialmaster or bulk-sell.'),
    ],
    penalizesEsBypass: true,
  },
  {
    id: 'delirium_simulacrum',
    name: t('譫妄迷霧與液態情緒（換界石灌注 + 幻像）', 'Delirium Fog & Liquid Emotions (Waystone Instilling + Simulacrum)'),
    category: 'mapping', stages: ['early', 'mid', 'endgame'], marketCategories: ['delirium', 'fragments'], marketTokens: ['liquid', 'emotion', 'simulacrum'], entryTokens: ['delirium tablet', 'simulacrum'],
    minBudgetEx: 20, minDps: 700_000, idealDps: 3_000_000, minEhp: 22_000, minPhysMaxHit: 6_000, minMoveSpeed: 1.25, speedWeight: 0.7, variance: 'medium',
    atlasMaster: 'Doryani', atlasMasterNodes: ['Improved Calibration', 'Disengaged Safeties', 'Delirium Splinter & Emotion cluster'],
    tabletSetup: t('地圖裝置放譫妄石板（疊加碎片與情緒掉落倍率）', 'Delirium Tablets in Map Device (stack Splinter & Emotion drop multipliers)'),
    waystoneTierPlan: t('T15 4–6 詞綴稀有（譫妄迷霧不會擴散到有異界點數的地圖；用便宜情緒灌注 T15 增加怪物群大小）', 'T15 4–6 mod Rare (Delirium Fog never spreads onto Atlas-point maps; instill T15s with budget Emotions for Pack Size)'),
    iirGuidance: t('75%–125% 玩家物品稀有度；液態情緒與幻像碎片主要取決於怪物密度與獎勵深度', '75%–125% Player IIR; Liquid Emotions & Simulacrum Splinters scale primarily off monster density & reward depth'),
    creatorArchetype: t('低投入穩定的密度農夫（TranePanos / StonerMJW）', 'Low-input steady density farmer (TranePanos / StonerMJW)'),
    executionSteps: [
      t('在線性地形跑譫妄石板，快速推高譫妄獎勵層級。', 'Run Delirium Tablets on linear layouts to push Delirium reward tiers quickly.'),
      t('在阿爾瓦處賣原始情緒前，先檢查重鑄台 3 合 1 液態情緒升級（套利掃描）。', 'Check 3-to-1 Reforging Bench Liquid Emotion upgrades (arbitrage scan) before selling raw emotions on Alva.'),
      t('早期大量出售幻像，或在波次傷害足夠後自己打寇西斯／恐懼萬物。', 'Sell Simulacrums in bulk early or farm Kosis/Omniphobia once wave DPS is online.'),
    ],
  },
  {
    id: 'boss_rush_vaaltemple',
    name: t('衝王、要塞碎片與瓦爾命運（阿茲里神殿）', 'Boss-Rushing, Citadel Fragments & Fate of the Vaal (Atziri Temple)'),
    category: 'bossing', stages: ['early', 'mid', 'endgame'], marketCategories: ['incursion', 'vaal', 'abyss', 'fragments'], marketTokens: [], entryTokens: ['crisis fragment', 'invitation'],
    minBudgetEx: 25, minDps: 1_200_000, idealDps: 5_000_000, minEhp: 22_000, minPhysMaxHit: 6_000, minMoveSpeed: 1.35, speedWeight: 0.9, variance: 'medium',
    atlasMaster: 'Doryani', atlasMasterNodes: ['Disengaged Safeties', 'Precursor Terraformer / Fate of the Vaal Temple cluster'],
    tabletSetup: t('監督者／輻射 + 神殿先驅石板（瓦爾信標與莉拉瓦爾充能水晶）', 'Overseer / Irradiated + Temple Precursor Tablets (Vaal Beacons & Lira Vaal Energised Crystals)'),
    waystoneTierPlan: t('高換界石掉落率的 T15/T16 地圖直衝首領房（若首領爆發危險就保留 4 詞綴 2 次復活）', 'High-Waystone-Drop T15/T16 maps rushing straight to Boss room (keep 4-mod 2 revives if boss burst is risky)'),
    iirGuidance: t('玩家物品稀有度不影響保底的要塞碎片或神殿通貨——堆移速 + 單體爆發', 'Player IIR does not scale guaranteed Citadel Fragments or Temple currencies — maximize Move Speed + Single-Target Burst'),
    creatorArchetype: t('衝王玩家／碎片與瓦爾神殿賣家', 'Boss-rusher / fragment & Vaal Temple seller'),
    executionSteps: [
      t('在短地形直衝地圖首領／瓦爾信標；忽略低價值的零散怪群。', 'Sprint straight to the Map Boss / Vaal Beacon on short layouts; ignore low-value straggler packs.'),
      t('在要塞地圖堆疊換界石掉落率以倍增危機碎片，並趁頂級首領需求高峰整套出售。', 'Stack Waystone Drop Chance on Citadel maps to multiply Crisis Fragment drops and liquidate sets while Pinnacle demand is peaking.'),
      t('鎖定瓦爾命運神殿，換取當下高價的入侵／瓦爾通貨。', 'Target Fate of the Vaal Temple runs for top live Incursion/Vaal currencies.'),
    ],
  },
  {
    id: 'negative_rarity_bases',
    name: t('負稀有度：卓越與物等 82 打造底材農場', 'Negative-Rarity Exceptional & ilvl 82 Crafting-Base Farming'),
    category: 'base_farming', stages: ['mid', 'endgame'], marketCategories: ['verisium', 'runes', 'idol'], marketTokens: [], entryTokens: ['breach tablet'],
    minBudgetEx: 150, minDps: 600_000, idealDps: 2_500_000, minEhp: 20_000, minPhysMaxHit: 5_500, minMoveSpeed: 1.3, speedWeight: 0.75, variance: 'medium',
    atlasMaster: 'Hilda', atlasMasterNodes: ['Breeding Season', 'Exceptional / High-ilvl Base & Pack Size nodes'],
    tabletSetup: t('輻射石板（+1 怪物等級 → 物等 82+ 底材！）+ 裂痕／怪物群大小石板', 'Irradiated (+1 Monster Level -> ilvl 82+ bases!) + Breach/Pack-Size Tablets'),
    waystoneTierPlan: t('已汙染 T16 + 輻射（區域等級 82）、高怪物群大小；避開區域稀有度詞綴', 'Corrupted T16 + Irradiated (Area Level 82) with high Pack Size; avoid Area Rarity mods'),
    iirGuidance: t('需要「負」玩家物品稀有度（例如用負稀有度的范特之賭達到 -50% 到 -100%），掉落才會維持普通（白色）底材！', "Requires NEGATIVE Player IIR (e.g. -50% to -100% via negative-rarity Ventor's Gamble) so drops stay Normal (white) bases!"),
    creatorArchetype: t('專門供應工匠的打法（負稀有度白底農夫）', 'Specialized crafter-supply meta (Negative-IIR white-base farmers)'),
    executionSteps: [
      t('裝備負物品稀有度的裝備（范特之賭／負稀有度詞綴），壓制普通 → 魔法／稀有的升級。', "Equip negative Item Rarity gear (Ventor's Gamble / negative IIR rolls) to suppress Normal->Magic/Rare upgrades."),
      t('以最大怪物群大小跑區域等級 81–82 的輻射 T15/T16，大量取得普通物等 82 熱門底材與卓越（21%+ 品質／3 孔）掉落。', 'Run Area Level 81–82 Irradiated T15/T16 maps with maximum Pack Size to flood Normal ilvl 82 meta bases & Exceptional (21%+ quality / 3-socket) drops.'),
      t('從嚴格的 NeverSink 過濾器分支，開農前檢查它的卓越與物等 82 打造底材規則。', 'Branch from the strict NeverSink filter and check its Exceptional and ilvl 82 crafting-base rules before farming.'),
    ],
    requiresNegativeIir: true,
  },
];

export const FARMING_GLOBAL_RULES: readonly Text[] = [
  t('玩家物品稀有度甜蜜點約 100–125%（超過 150% 收益急遽遞減，且與區域稀有度相乘）；首日以清圖速度與異界點數為優先。',
    'Player IIR sweet spot is ~100–125% (steep diminishing returns past 150%, multiplicative with Area Rarity); Day 1 prioritizes clear speed & Atlas points.'),
  t('換界石詞綴數決定地圖復活次數：0 詞綴 = 5 次、2 詞綴 = 4 次、4 詞綴 = 2 次、6 詞綴 = 0 次。',
    'Waystone mod count dictates map revives: 0 mods = 5 revives, 2 mods = 4, 4 mods = 2, 6 mods = 0 revives.'),
  t('0.5.5 版本中，先驅石板直接放進地圖裝置（不是失落之塔）；祭祀石板會提高聖花上的荒林精靈。',
    'In Patch 0.5.5, Precursor Tablets plug directly into the Map Device (not Lost Towers); Ritual Tablets scale Wildwood Wisps on Sacred Blooms.'),
];

export interface FarmingBuildProfile {
  slot: string | null; ascendancy: string | null; level: number | null; mainSkill: string | null; effectiveDps: number; totalEhp: number;
  physMaxHit: number; movementSpeedMod: number; lifeUnreserved: number; energyShield: number; chaosImmune: boolean; itemRarityPct: number;
  iirBand: 'negative_white_base_mode' | 'low_iir_below_sweet_spot' | 'sweet_spot_100_150' | 'diminishing_returns_over_150'; honourPoolEst: number;
}

export interface FarmingStrategy {
  rank: number; id: string; name: Text; category: string; score: number; marketScore: number; buildFitScore: number | null;
  recommendedStages: LeagueStage[]; variance: string; atlasMaster: string; atlasMasterNodes: string[]; tabletSetup: Text; waystoneTierPlan: Text;
  iirGuidance: Text; creatorArchetype: Text; marketCategories: string[];
  marketSummary: Pick<CategoryMarketSummary, 'pricedCount' | 'liquidCount' | 'totalVolumeDivine' | 'volumeWeightedChange7dPct' | 'medianLiquidDivine' | 'p90LiquidDivine'>;
  inputItems: CategoryMarketRow[]; estimatedInputCostExalted: number | null; estimatedInputCostDivine: number | null; headlinePayouts: CategoryMarketRow[];
  topPayoutItem: string | null; topPayoutDivine: number | null; fitReasons: Text[]; buildWarnings: Text[]; executionSteps: Text[];
}

export interface FarmingResult {
  patch: string; league: string; divineExalted: number; stage: LeagueStage; focus: FarmingFocus; budgetExalted: number | null;
  buildProfile: FarmingBuildProfile | null; strategies: FarmingStrategy[]; globalRules: readonly Text[];
}

const n0 = (x: number) => fmtThousands(x, 0);

/** Rank the farming loops from live market depth, league stage, budget, focus and (optionally) PoB stats. */
export async function recommendFarmingStrategies(econ: EconomyService, o: { league?: string | null; stage?: LeagueStage; budgetExalted?: number | null; focus?: FarmingFocus; buildStats?: FarmingBuildStats | null; slotName?: string | null; forceRefresh?: boolean } = {}): Promise<FarmingResult> {
  const league = econ.league(o.league);
  const stage = o.stage ?? 'early';
  const focus = o.focus ?? 'balanced';
  const budget = o.budgetExalted ?? null;
  const bs = o.buildStats ?? null;
  const rates = await econ.getReferenceRates(league, o.forceRefresh);
  const divEx = Math.max(1, rates.divineExalted || 450);
  let profile: FarmingBuildProfile | null = null;
  let iirBand: FarmingBuildProfile['iirBand'] | null = null;
  if (bs) {
    const iir = bs.itemRarityPct ?? 0;
    iirBand = iir < 0 ? 'negative_white_base_mode' : iir < 100 ? 'low_iir_below_sweet_spot' : iir <= 150 ? 'sweet_spot_100_150' : 'diminishing_returns_over_150';
    profile = {
      slot: o.slotName ?? null, ascendancy: bs.ascendancyName || bs.className || null, level: bs.level ?? null, mainSkill: bs.mainSkill ?? null,
      effectiveDps: pyRound(bs.effectiveDps, 1), totalEhp: pyRound(bs.totalEhp, 1), physMaxHit: pyRound(bs.physMaxHit, 1), movementSpeedMod: pyRound(bs.movementSpeedMod, 3),
      lifeUnreserved: pyRound(bs.lifeUnreserved, 1), energyShield: pyRound(bs.energyShield, 1), chaosImmune: bs.chaosImmune, itemRarityPct: pyRound(iir, 1),
      iirBand, honourPoolEst: pyRound(bs.life + bs.energyShield, 1),
    };
  }
  const summaries = new Map<string, CategoryMarketSummary>();
  for (const spec of FARMING_LOOPS) {
    summaries.set(spec.id, await econ.getCategoryMarketSummary(spec.marketCategories, league, { tokenFilter: spec.marketTokens, entryTokens: spec.entryTokens, minVolumeDivine: 0.25, topN: 5 }));
  }
  const all = [...summaries.values()];
  const maxLogVol = Math.max(...all.map(m => Math.log1p(Math.max(0, m.totalVolumeDivine)))) || 1;
  const maxLogP90 = Math.max(...all.map(m => Math.log1p(Math.max(0, m.p90LiquidDivine)))) || 1;
  const ranked: FarmingStrategy[] = [];
  for (const spec of FARMING_LOOPS) {
    const mkt = summaries.get(spec.id)!;
    const tablets = mkt.entryTickets.filter(x => x.name.toLowerCase().includes('tablet') || x.name.toLowerCase().includes('bloom'));
    let inputCost: number | null;
    if (tablets.length) inputCost = tablets.slice(0, 2).reduce((s, x) => s + x.exalted, 0);
    else if (mkt.entryTickets.length) inputCost = Math.min(...mkt.entryTickets.map(x => x.exalted));
    else inputCost = spec.entryTokens.length ? null : 0;
    const volNorm = Math.log1p(Math.max(0, mkt.totalVolumeDivine)) / maxLogVol;
    const p90Norm = Math.log1p(Math.max(0, mkt.p90LiquidDivine)) / maxLogP90;
    const chg = mkt.volumeWeightedChange7dPct;
    const mom = chg !== null ? Math.max(-1, Math.min(1, chg / 25)) : 0;
    const marketScore = pyRound(Math.max(0, Math.min(100, 50 * volNorm + 40 * p90Norm + 10 * (0.5 + 0.5 * mom))), 1);
    let ctx = 60;
    const warn: Text[] = [];
    const fit: Text[] = [];
    if (spec.stages.includes(stage)) {
      ctx += spec.stages[0] === stage ? 20 : 12;
      fit.push(t(`符合${STAGE_ZH[stage]}階段。`, `Matches ${stage} league stage.`));
    } else {
      ctx -= 24;
      warn.push(t(`較適合${spec.stages.map(s => STAGE_ZH[s]).join('／')}，而非${STAGE_ZH[stage]}。`, `Better suited for ${spec.stages.join('/')} than ${stage}.`));
    }
    if (inputCost === null) warn.push(t('無法取得必要入場道具的價格。', 'Required entry ticket price is unavailable.'));
    if (budget !== null) {
      let floor = spec.minBudgetEx;
      if (inputCost !== null) floor = Math.max(floor, inputCost * 2);
      if (budget < floor) {
        ctx -= 28;
        warn.push(t(`預算（${fmtFixed(budget, 0)} 崇高石）低於持續投入建議的資金（約 ${fmtFixed(floor, 0)} 崇高石）。`, `Budget (${fmtFixed(budget, 0)} Ex) is below recommended runway (~${fmtFixed(floor, 0)} Ex) for sustained inputs.`));
      } else if (inputCost !== null) ctx += 6;
    }
    if (focus === 'steady') ctx += spec.variance === 'low' ? 14 : spec.variance === 'high' ? -12 : 0;
    else if (focus === 'jackpot') ctx += spec.variance === 'high' ? 14 : 6 * p90Norm - 4;
    else if (focus === 'speed') ctx += pyRound((spec.speedWeight - 0.5) * 30, 1);
    if (mkt.totalVolumeDivine > 0) {
      fit.push(t(`即時市場深度：${n0(mkt.totalVolumeDivine)} 神聖石，追蹤 ${mkt.pricedCount} 個物品${chg !== null ? `（7 日 ${fmtSigned(chg)}%）。` : '。'}`,
        `Live market depth: ${n0(mkt.totalVolumeDivine)} Div vol across ${mkt.pricedCount} tracked items${chg !== null ? ` (${fmtSigned(chg)}% 7d).` : '.'}`));
    }
    let buildFit: number | null = null;
    let finalScore: number;
    if (bs) {
      let bf = 100;
      const { effectiveDps: dps, totalEhp: ehp, physMaxHit: phys, movementSpeedMod: ms } = bs;
      const iir = bs.itemRarityPct ?? 0;
      if (dps < spec.minDps) {
        bf -= 30;
        warn.push(t(`稀釋後 DPS（${n0(dps)}）低於順暢清圖的門檻（${n0(spec.minDps)}）。`, `Dewatered DPS (${n0(dps)}) is below target floor (${n0(spec.minDps)}) for smooth clears.`));
      } else if (dps >= spec.idealDps) {
        bf += 6;
        fit.push(t(`DPS（${n0(dps)}）能輕鬆完成 ${spec.id}。`, `DPS (${n0(dps)}) clears ${spec.id} effortlessly.`));
      }
      if (ehp < spec.minEhp) {
        bf -= 20;
        warn.push(t(`稀釋後有效生命（${n0(ehp)}）低於 ${n0(spec.minEhp)} 的安全門檻。`, `Dewatered EHP (${n0(ehp)}) is under ${n0(spec.minEhp)} comfort floor.`));
      }
      if (phys < spec.minPhysMaxHit) {
        bf -= 18;
        warn.push(t(`物理最大承受（${n0(phys)} < ${n0(spec.minPhysMaxHit)}）在 6 詞綴地圖／試煉中有 0 復活翻車的風險。`, `Phys Max Hit (${n0(phys)} < ${n0(spec.minPhysMaxHit)}) risks 0-revive bricking on 6-mod maps/trials.`));
      }
      if (ms < spec.minMoveSpeed) {
        bf -= pyRound(25 * spec.speedWeight, 1);
        warn.push(t(`移動速度（${fmtFixed(ms, 2)}x < ${fmtFixed(spec.minMoveSpeed, 2)}x）限制了高速清圖的每小時收益。`, `Move speed (${fmtFixed(ms, 2)}x < ${fmtFixed(spec.minMoveSpeed, 2)}x) limits Div/hr on high-velocity clears.`));
      } else if (ms >= 1.5 && spec.speedWeight >= 0.75) {
        bf += 10;
        fit.push(t(`高機動性（${fmtFixed(ms, 2)}x 移速）大幅提升這裡的每小時收益。`, `High mobility (${fmtFixed(ms, 2)}x MS) strongly amplifies Div/hr here.`));
      }
      if (spec.penalizesEsBypass && !bs.chaosImmune && bs.energyShield >= 2000 && bs.lifeUnreserved < 1200) {
        bf -= 16;
        warn.push(t(`非混沌免疫的能量護盾角色（${fmtFixed(bs.lifeUnreserved, 0)} 生命／${fmtFixed(bs.energyShield, 0)} 能量護盾）：流血與中毒會繞過能量護盾直接扣生命——請帶止血／解毒護符。`,
          `Non-CI ES build (${fmtFixed(bs.lifeUnreserved, 0)} Life / ${fmtFixed(bs.energyShield, 0)} ES): Bleed & Poison bypass ES directly to Life — run Staunching/Antidote Charms.`));
      }
      if (spec.honourSensitive) {
        const honour = bs.life + bs.energyShield;
        if (honour < 3500) {
          bf -= 15;
          warn.push(t(`基礎生命 + 能量護盾偏低（${n0(honour)}），限制了賽克瑪榮耀總量——先用聖物把榮耀抗性堆到 75%。`, `Low base Life+ES (${n0(honour)}) limits Sekhema Honour pool — cap 75% Honour Resist on Relics first.`));
        }
      }
      if (spec.requiresNegativeIir) {
        if (iir >= 0) {
          bf -= 38;
          warn.push(t(`角色目前物品稀有度為 ${fmtSigned(iir, 0)}%——負稀有度底材農場需要低於 0%（范特之賭）。`, `Build currently has ${fmtSigned(iir, 0)}% IIR — Negative-Rarity base farming requires <0% IIR (Ventor's Gamble).`));
        } else {
          bf += 18;
          fit.push(t(`負物品稀有度（${fmtSigned(iir, 0)}%）符合白色底材農場！`, `Negative IIR (${fmtSigned(iir, 0)}%) matches white-base farming!`));
        }
      } else if (spec.requiresNonNegativeIir) {
        if (iir < 0) {
          bf -= 20;
          warn.push(t(`負物品稀有度（${fmtSigned(iir, 0)}%）會壓制 ${spec.id} 的通貨／傳奇升級。`, `Negative IIR (${fmtSigned(iir, 0)}%) suppresses currency/unique upgrades in ${spec.id}.`));
        } else if (iirBand === 'sweet_spot_100_150') {
          bf += 8;
          fit.push(t(`玩家物品稀有度（${fmtFixed(iir, 0)}%）落在 100–150% 的農場區間。`, `Player IIR (${fmtFixed(iir, 0)}%) falls within the 100–150% farming band.`));
        } else if (iir < 40) {
          warn.push(t(`玩家物品稀有度為 ${fmtFixed(iir, 0)}%——在戒指／頭盔加上約 100% 稀有度能明顯提高地圖通貨掉落。`, `Player IIR is ${fmtFixed(iir, 0)}% — adding ~100% IIR across rings/helm noticeably lifts mapping currency drops.`));
        } else if (iir > 165) {
          warn.push(t(`玩家物品稀有度（${fmtFixed(iir, 0)}%）已超過約 125–150% 的遞減平台——把多餘的稀有度換成速度／傷害。`, `Player IIR (${fmtFixed(iir, 0)}%) is past the ~125–150% diminishing-returns plateau — trade excess IIR for speed/DPS.`));
        }
      }
      buildFit = pyRound(Math.max(0, Math.min(100, bf)), 1);
      finalScore = pyRound(0.35 * marketScore + 0.3 * ctx + 0.35 * buildFit, 1);
    } else {
      if (spec.requiresNegativeIir && (stage === 'day1' || stage === 'early')) ctx -= 25;
      finalScore = pyRound(0.45 * marketScore + 0.55 * ctx, 1);
    }
    const top = mkt.topLiquidItems[0] ?? null;
    ranked.push({
      rank: 0, id: spec.id, name: spec.name, category: spec.category, score: finalScore, marketScore, buildFitScore: buildFit,
      recommendedStages: [...spec.stages], variance: spec.variance, atlasMaster: spec.atlasMaster, atlasMasterNodes: [...spec.atlasMasterNodes],
      tabletSetup: spec.tabletSetup, waystoneTierPlan: spec.waystoneTierPlan, iirGuidance: spec.iirGuidance, creatorArchetype: spec.creatorArchetype,
      marketCategories: [...spec.marketCategories],
      marketSummary: { pricedCount: mkt.pricedCount, liquidCount: mkt.liquidCount, totalVolumeDivine: mkt.totalVolumeDivine, volumeWeightedChange7dPct: chg, medianLiquidDivine: mkt.medianLiquidDivine, p90LiquidDivine: mkt.p90LiquidDivine },
      inputItems: mkt.entryTickets, estimatedInputCostExalted: inputCost !== null ? pyRound(inputCost, 2) : null,
      estimatedInputCostDivine: inputCost !== null ? pyRound(inputCost / divEx, 3) : null, headlinePayouts: mkt.topLiquidItems,
      topPayoutItem: top ? top.name : null, topPayoutDivine: top ? top.divine : null, fitReasons: fit, buildWarnings: warn, executionSteps: [...spec.executionSteps],
    });
  }
  ranked.sort((a, b) => b.score - a.score || b.marketScore - a.marketScore || (b.topPayoutDivine ?? 0) - (a.topPayoutDivine ?? 0));
  ranked.forEach((r, i) => { r.rank = i + 1; });
  return { patch: '0.5.5', league, divineExalted: pyRound(divEx, 2), stage, focus, budgetExalted: budget !== null ? pyRound(budget, 2) : null, buildProfile: profile, strategies: ranked, globalRules: FARMING_GLOBAL_RULES };
}
