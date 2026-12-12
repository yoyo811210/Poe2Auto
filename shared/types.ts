// Types shared by server and web. Mirrors the payload of the `analyze` command in engine/worker.lua.

export interface GemInfo {
  name: string;
  /** Game id (Metadata/Items/Gems/...) for art lookup; missing for unknown gems. */
  gameId?: string;
  /** Skill id (GrantedEffects.Id) — icon lookup for skills granted by items. */
  skillId?: string;
  level?: number;
  quality?: number;
  enabled: boolean;
  support: boolean;
  /** PoB could not match this gem name; it has no effect on calculations. */
  unknown: boolean;
  /** PoE2 1.0: the gem was removed in that version (from shared/migration-1.0.json). */
  removedIn?: string;
  /** PoE2 1.0: the gem's new name, when it was renamed. */
  renamedTo?: string;
}

export interface SkillGroup {
  index: number;
  label?: string;
  enabled: boolean;
  slot?: string;
  gems: GemInfo[];
  /** Damage when this group is the main skill (missing for groups without an active gem). */
  dps?: number;
  hitDps?: number;
  dotDps?: number;
  /** dps is the triggered skills' share of Full DPS (e.g. a Cast on Critical group). */
  triggered?: boolean;
  /** DPS is the minions' (the player deals none with this skill). */
  minion?: boolean;
  averageHit?: number;
  /** Uses per second. */
  speed?: number;
}

export interface BuildInfo {
  level: number;
  class?: string;
  ascendancy?: string;
  mainSocketGroup: number;
  mainSkill?: string;
  /** The saved main skill dealt no damage, so the strongest skill was picked. */
  autoMain?: boolean;
  passives: number;
  ascendancyPassives: number;
  skills: SkillGroup[];
  /** PoB TreeData version of the build's spec (e.g. '0_5') and the newest bundled one ('1_0'). */
  treeVersion?: string;
  latestTreeVersion?: string;
  /** Set when the build is on an older tree: allocated passives and how many the newest tree lacks. */
  treeOutdated?: { from: string; to: string; allocated: number; missing?: number };
}

/** A sidebar row as PoB renders it. Strings carry PoB colour codes (^7, ^xRRGGBB). */
export type SidebarRow =
  | { label: string; value: string; key?: string }
  | { label: string; note: true }
  | { sep: true };

export interface DamageTypeRow {
  source?: string;
  base?: string;
  inc?: string;
  more?: string;
  total?: string;
  convSrc?: string | false;
}

export interface Breakdown {
  lines: string[];
  damageTypes?: DamageTypeRow[];
  slots?: unknown;
  rowList?: unknown;
  colList?: unknown;
}

export interface ModSource {
  type: 'BASE' | 'INC' | 'MORE';
  name: string;
  value: number;
  /** "Item", "Tree", "Base", "Quest", "Skill", ... */
  kind: string;
  source: string;
}

export interface ItemInfo {
  slot: string;
  name: string;
  rarity?: string;
  base?: string;
  /** Unique / rare name (without the base). */
  title?: string;
  /** Enchant, rune, implicit and explicit mod lines (colour codes stripped). */
  mods?: string[];
  /** Rune / soul core in each socket ("None" = empty socket); absent when the item has no sockets. */
  runes?: string[];
  /** The lines those runes add. */
  runeMods?: string[];
}

export interface AnalyzeResult {
  info: BuildInfo;
  overview: Record<string, number | string | boolean>;
  sidebar: SidebarRow[];
  warnings: string[];
  breakdowns: Record<string, Breakdown>;
  sources: Record<string, ModSource[]>;
  items: ItemInfo[];
  /** What kind of build this is (see buildArchetype in engine/worker.lua). */
  archetype?: Archetype;
  /** Survival and playability checks. */
  checks?: SurvivalCheck[];
  /** Item sets, skill sets, passive trees and the second weapon set in the save. */
  sets?: BuildSets;
}

export type ArchetypeTag = 'attack' | 'spell' | 'minion' | 'totem' | 'trap' | 'mine' | 'coc' | 'trigger' | 'crit' | 'dot' | 'es' | 'hybrid' | 'life' | 'armour' | 'evasion';
export interface Archetype {
  tags: ArchetypeTag[];
  /** Trigger / meta gems in use (e.g. "Cast on Critical"). */
  triggers: string[];
  /** PoB's Full DPS when the build ticks several skills "Include in Full DPS". */
  fullDps?: number;
  critChance: number;
  /** Groups the engine ticked "Include in Full DPS" itself (trigger build that ticked none). */
  autoFullDps?: number;
  /** What Full DPS is made of. */
  skills?: Array<{ name: string; dps: number; count?: number; trigger?: string; part?: string; onKill?: boolean }>;
  /** Damage that needs enemies to die (Fiery Death, on-kill explosions): left out of the boss number. */
  onKillDps?: number;
  /** Infernal Legion burning added by the app (PoB has no calculation for it). */
  infernalLegionDps?: number;
  /** Abyssal Apparition (Steward of Kulemak) copy of the main spell, assumed every cast. */
  apparitionDps?: number;
  apparitionFinal?: number;
  /** Cast on Critical energy model against a boss (PoB has none). */
  metaTrigger?: {
    boss: boolean; power?: number; source?: string;
    /** Energy metas whose triggers depend on play (charms, dodge rolls, minion deaths…): not modelled. */
    unmodelled?: string[];
    groups?: Array<{ kind?: 'crit' | 'ailment'; gem?: string; gen: number; maxEnergy: number; energyPerSec: number; triggersPerSec: number; spells: string[];
      detail?: { hitsPerSec: number; critChance?: number; critHit?: number; threshold: number; ratio?: number;
        igniteChance?: number; igniteRatio?: number; shockChance?: number; freezesPerSec?: number } }>;
  };
  /** Glory requirement (Zerphi's Infamy) limiting the main skill. */
  glory?: { required: number; genPct: number; lifeCost: number; factor: number };
  /** Inexorable Critical: seconds since the last crit used (expected time between crits). */
  inexorableSeconds?: number;
  /** The minion skill PoB selected cannot be kept up (commanded, no cooldown): replaced or counted as 0. */
  minionSustain?: { from: string; to?: string; before?: number };
  /** Minion using all its commanded cooldown skills in turn (plus its own attack in the time left). */
  minionRotation?: { total: number; busy: number; basic?: string; skills: Array<{ name: string; dps: number; rate: number; auto?: boolean }> };
  /** PoB's own number vs the corrected one, in the current combat settings. */
  dpsBreakdown?: DpsBreakdown;
}

/** The build against a pinnacle boss (engine boss_check). */
export interface BossCheck { dps: number; ehp: number; life: number; es: number; bad: string[]; warnings: number; maxHit?: number; maxHitType?: string }

export interface AnalyzeRequest {
  code: string;
  mainSkill?: number;
}

// ---------------------------------------------------------------------------
// Official PoE2 Build Planner file (*.build), version 1.
// https://www.pathofexile.com/developer/docs/game (Build Planner section)
// ---------------------------------------------------------------------------

export type LevelInterval = number | number[];

export interface BuildPassive {
  id: string;
  level_interval?: LevelInterval;
  /** 0–2 inclusive */
  weapon_set?: number;
  additional_text?: string;
}

export interface BuildSupport {
  id: string;
  level_interval?: LevelInterval;
  additional_text?: string;
}

export interface BuildSkill {
  id: string;
  level_interval?: LevelInterval;
  additional_text?: string;
  support_skills?: Array<string | BuildSupport>;
}

export interface BuildInventorySlot {
  inventory_id: string;
  slot_x?: number;
  slot_y?: number;
  level_interval?: LevelInterval;
  unique_name?: string;
  additional_text?: string;
}

export interface BuildPlan {
  name: string;
  author?: string;
  link?: string;
  description?: string;
  ascendancy?: string;
  passives?: Array<string | BuildPassive>;
  skills?: Array<string | BuildSkill>;
  inventory_slots?: BuildInventorySlot[];
}

export interface PlanMeta {
  name?: string;
  author?: string;
  description?: string;
  link?: string;
}

export interface PlanExport {
  plan: BuildPlan;
  /** Things the format can't express or that were skipped. */
  warnings: string[];
  counts: { passives: number; skills: number; items: number };
}

export interface ExportPlanRequest {
  code: string;
  mainSkill?: number;
  meta: PlanMeta;
}

/** A gear slot from the plan: the official format only has hint text, no item mods. */
export interface PlanTarget {
  inventoryId: string;
  /** PoB slot name ("Weapon 1", "Ring 2", …), or the raw inventory id if unknown. */
  slot: string;
  uniqueName?: string;
  /** additional_text with the planner markup stripped. */
  text: string;
}

export interface PlanImport {
  /** PoB build code for the imported plan (pass to analyze). */
  code: string;
  name?: string;
  author?: string;
  description?: string;
  link?: string;
  targets: PlanTarget[];
  warnings: string[];
  counts: { passives: number; skills: number };
  level: number;
}

export interface ImportPlanRequest {
  /** Raw *.build file text. */
  json: string;
  /** Keep this build's gear, level and config; replace only tree + skills. */
  baseCode?: string;
}

/** A *.build file picked in the open dialog. */
export interface OpenedPlan {
  path: string;
  json: string;
}

// ---------------------------------------------------------------------------
// Always-on-top guide window
// ---------------------------------------------------------------------------

export interface GuideNode {
  id: number;
  name: string;
  stats: string[];
  kind: 'normal' | 'notable' | 'keystone' | 'socket' | 'attribute' | string;
  weaponSet?: number;
}

/** Small nodes on the way (`path`), then the notable/keystone they lead to (`target`). */
export interface GuideStep {
  /** Stable id for remembering progress. */
  key: string;
  target?: GuideNode;
  path: GuideNode[];
  /** Not connected to the class start; PoB doesn't count these. */
  disconnected?: boolean;
}

export interface GuideGem { name: string; gameId?: string; level?: number; quality?: number }

export interface GuideSkill extends GuideGem {
  index: number;
  main: boolean;
  supports: GuideGem[];
}

export interface GuideData {
  /** Identifies the build for progress tracking (hash of its passives). */
  id: string;
  title: string;
  class?: string;
  ascendancy?: string;
  level: number;
  passiveCount: number;
  steps: GuideStep[];
  ascendancySteps: GuideStep[];
  skills: GuideSkill[];
  gear: PlanTarget[];
  /** True when `gear` is a plan's target gear rather than the build's own items. */
  gearIsTarget: boolean;
}

export interface GuideRequest {
  code: string;
  mainSkill?: number;
  title?: string;
  /** Target gear from an imported plan; replaces the build's own items in the guide. */
  targets?: PlanTarget[];
}

export interface GuideSettings { opacity: number }

// ---------------------------------------------------------------------------
// Upgrade ranking and "what am I missing"
// ---------------------------------------------------------------------------

/** Change in the main numbers; *Pct are relative to the current build (percent). */
/** One defence number that moved, so an EHP change can say what actually changed. */
export interface DefChange { key: string; from: number; to: number }

/**
 * A special unique jewel on a build: Split Personality (variant = class whose start it opens),
 * From Nothing (variant = keystone), Controlled Metamorphosis (variant = ring size), Megalomaniac
 * (notables it grants), Prism of Belief (variant = skill). The tree is re-planned around it:
 * `added` / `removed` are the notables and keystones that change.
 */
export interface SpecialJewel {
  name: string;
  variant?: string;
  notables?: string[];
  /** Socket node id, and the points spent to reach it (0 = already allocated). */
  socket: number;
  socketCost?: number;
  added: string[];
  removed: string[];
  dps: number; dpsPct: number; ehp: number; ehpPct: number; def?: DefChange[];
  gain: number;
  /** Tree points re-planned with it. */
  replan?: number;
}

export interface JewelIdeas {
  /** Best version of each jewel that helps, best first; numbers are against re-planning the same points without it. */
  ideas: SpecialJewel[];
  /** Re-planning the weakest tree points alone (no jewel), when that already helps. */
  replan?: { points: number; gain: number; dps: number; dpsPct: number; ehp: number; ehpPct: number; def?: DefChange[]; added: string[]; removed: string[] };
  /** Time-Lost jewel radius mods tried in your free allocated sockets (best socket per mod). */
  timeLost?: { sockets: number; radius?: string; mods: Array<{ lines: string[]; bases: string[]; socket: number; radius: string; dps: number; dpsPct: number; ehp: number; ehpPct: number; def?: DefChange[] }> };
}

/** What a build's damage comes from: DPS share lost without it. */
/** One capturable pet on a library build: whole-build DPS with it, Spirit reserved, spawn areas. */
export interface PetOption { name: string; dps: number; reservation: number; category?: string; where: string[] }
export interface PetChoices { kind: 'companion' | 'spectre'; picked: string; options: PetOption[] }

export interface DamageSource { kind: 'support' | 'buff' | 'ascendancy' | 'keystone' | 'notable' | 'unique' | 'jewel'; name: string; pct: number; id?: number }
export interface StatDelta { dps: number; dpsPct: number; ehp: number; ehpPct: number; life: number; def?: DefChange[] }

/**
 * A concrete survival / playability check (engine survivalChecks): instead of one vague "EHP" number,
 * what is missing — a resistance, the biggest hit you can take, recovery, mana, spirit, attributes, accuracy.
 */
export interface SurvivalCheck {
  id: 'fireResist' | 'coldResist' | 'lightningResist' | 'chaosResist' | 'maxHit' | 'pool' | 'mitigation' | 'recovery'
    | 'mana' | 'spirit' | 'attributes' | 'hitChance';
  group: 'survival' | 'play';
  status: 'ok' | 'warn' | 'bad';
  value?: number;
  target?: number;
  /** maxHit: the damage type you take the least of. */
  type?: string;
  life?: number; es?: number;
  armour?: number; evade?: number; block?: number; deflect?: number;
  regen?: number; leech?: number; esRecharge?: number;
  /** mana: seconds of non-stop casting before running dry (absent when regen keeps up), and the mana pool. */
  seconds?: number; pool?: number;
  /** attributes: how much of each is missing. */
  short?: Record<string, number>;
}

export interface PassiveUpgrade extends StatDelta {
  id: number;
  name: string;
  kind: string;
  stats: string[];
  /** Passive points needed (path length including the node). */
  cost: number;
}

export interface StatWeight extends StatDelta {
  group: 'offence' | 'defence' | 'attribute';
  /** The probe mod, e.g. "+60 to maximum Life". */
  mod: string;
}

/** What the equipped item currently contributes (removing it loses this much). */
export interface GearContribution extends StatDelta {
  slot: string;
  name: string;
  rarity?: string;
  base?: string;
  title?: string;
}

export interface UpgradeReport {
  base: { dps: number; ehp: number; life: number };
  passives: PassiveUpgrade[];
  stats: StatWeight[];
  gear: GearContribution[];
  seconds: number;
}

export interface UpgradesRequest { code: string; mainSkill?: number; maxDistance?: number }

export interface SkillDiff {
  name: string;
  gameId?: string;
  targetLevel?: number;
  have: boolean;
  level?: number;
  missingSupports: GuideGem[];
  extraSupports: GuideGem[];
  ok: boolean;
}

export interface BuildDiff {
  warnings: string[];
  targetPassives: number;
  matchedPassives: number;
  /** Passives to add, as takeable steps from the current tree. */
  missingSteps: GuideStep[];
  missingAscendancy: GuideStep[];
  /** Allocated now but not in the target (refund candidates). */
  extraPassives: GuideNode[];
  skills: SkillDiff[];
}

export interface CompareRequest { code: string; targetCode: string }

// ---------------------------------------------------------------------------
// Trade site search (opens the official trade site in the browser with a prefilled query)
// ---------------------------------------------------------------------------

/** intl = pathofexile.com (Steam / international), tw = pathofexile.tw (Taiwan). */
export type TradeServer = 'intl' | 'tw';
export interface TradeLeague { id: string; text: string }
/** What "better" means for the weighted search. */
export type TradeFocus = 'balanced' | 'dps' | 'defence';

export interface TradeSearchRequest {
  code: string;
  mainSkill?: number;
  /** `code` is a goal build: listings are also tried on this build (yours) as `evalOwn`. */
  ownCode?: string;
  ownMainSkill?: number;
  /** PoB slot name: weighted search for an upgrade in this slot. */
  slot?: string;
  /** Search this unique by name instead (international site only). */
  unique?: string;
  server: TradeServer;
  /** League id; defaults to the newest league. */
  league?: string;
  focus?: TradeFocus;
  /** Only items the character can equip at its level (default true). */
  levelCap?: boolean;
  /** Open the browser instead of searching in the app. */
  open?: boolean;
  /** Price cap; 0/undefined = no cap. */
  priceMax?: number;
  /** Listings priced in this currency only; "any" = any currency, capped by exalted-orb equivalent. */
  priceCurrency?: TradePriceCurrency;
  status?: TradeStatus;
  /** Only build the query (target attributes); no request to the trade site. */
  previewOnly?: boolean;
}

export type TradePriceCurrency = "exalted" | "divine" | "chaos" | "exalted_divine" | "any";
export type TradeStatus = "available" | "securable" | "online" | "any";

/** One listing from the trade site, normalised for display. */
export interface TradeListing {
  id: string;
  name?: string;
  typeLine: string;
  /** English base name when known (Taiwan site: looked up from the picture). */
  base?: string;
  rarity: string;
  /** Game art path for poe2art://img/<path>.webp. */
  art?: { path: string; w: number; h: number };
  price?: { amount: number; currency: string };
  seller?: string;
  online?: boolean;
  whisper?: string;
  indexed?: string;
  ilvl?: number;
  levelReq?: number;
  quality?: number;
  props: string[];
  mods: Array<{ kind: string; text: string }>;
  corrupted?: boolean;
  mirrored?: boolean;
  /** Effect on the build when equipped in the searched slot (PoB). */
  eval?: {
    ok: boolean; dps?: number; dpsPct?: number; ehp?: number; ehpPct?: number; life?: number; error?: string; def?: DefChange[];
    /** Concrete stats that change (life, resistances, attributes, crit…). */
    changes?: StatChange[];
    /** Attribute shortfall [now, with this item]: gear and gems with unmet requirements do not work. */
    attrShort?: [number, number];
  };
  /** Goal search: the same listing tried on your own build. */
  evalOwn?: TradeListing['eval'];
}

export interface TradeMoreRequest {
  code: string;
  mainSkill?: number;
  ownCode?: string;
  ownMainSkill?: number;
  server: TradeServer;
  slot?: string;
  searchId: string;
  ids: string[];
}

export interface TradeMod { id: string; text: string; weight: number }

export interface TradeSearchResult {
  url: string;
  kind: 'weighted' | 'unique';
  league: string;
  slot?: string;
  name?: string;
  /** Trade site category, e.g. "armour.helmet". */
  category?: string;
  /** Heaviest weights first (top 10). */
  mods: TradeMod[];
  filterCount?: number;
  maxLevel?: number;
  /** What the build has in this slot now. */
  currentItem?: ItemInfo;
  /** API search: total matches, search id and the ids not fetched yet. */
  total?: number;
  searchId?: string;
  pending?: string[];
  listings?: TradeListing[];
  /** In-app search (no login): items with at least countMin of the top countMods mods. */
  countMin?: number;
  countMods?: number;
  /** The searched build with its item in the slot vs a blank item (how much that item is worth). */
  slotValue?: { baseDps: number; blankDps: number; baseEhp: number; blankEhp: number };
}

// ---------------------------------------------------------------------------
// Engine data updates (PoB releases from GitHub, art map from RePoE2)
// ---------------------------------------------------------------------------

export interface EngineStatus {
  /** PoB version in use. */
  version: string;
  bundledVersion: string;
  /** True when running a downloaded update rather than the bundled engine. */
  usingUpdate: boolean;
  state: 'idle' | 'checking' | 'downloading' | 'testing' | 'updated' | 'latest' | 'failed';
  /** Newest release seen on GitHub. */
  latest?: string;
  progress?: { done: number; total: number; downloaded: number };
  error?: string;
  lastCheck?: number;
  /** Check for updates automatically (on start and every few hours). */
  auto: boolean;
  /** Item art map in use, when refreshed after the app was built. */
  art?: { generated: string; at: number };
}

// ---------------------------------------------------------------------------
// Passive tree view
// ---------------------------------------------------------------------------

/** One PoB output number before / after a change (gear swap, support gem). */
export interface StatChange { key: string; before: number; after: number; better: boolean }

export interface SupportSuggestion {
  name: string;
  gameId?: string;
  /** DPS change and percentage. */
  dps: number;
  pct: number;
  /** Other numbers of the skill that change (area, duration, chains, cost…). */
  changes?: StatChange[];
  /** The gem's own description (English, from PoB's game data). */
  description?: string;
  /** Replacing the weakest current support instead of adding. */
  swap?: { replace: string; dps: number; pct: number; losesUtility?: boolean };
  /** Lineage (rare, unique-drop) support. */
  lineage?: boolean;
  /** Another tier of a support family already in the group, tried in place of this gem. */
  replace?: string;
  /** Only works under a condition (PoB counts it as always on). */
  conditional?: boolean;
}
/** A unique tried in place of the item in one gear slot. */
export interface UniqueIdea {
  name: string;
  title?: string;
  base?: string;
  /** PoB's unique list file (helmet, ring, bow…). */
  kind: string;
  reqLevel?: number;
  /** Needs a higher level than the character has. */
  tooHigh?: boolean;
  league?: string;
  dps: number; dpsPct: number; ehp: number; ehpPct: number; life: number; def?: DefChange[];
  /** Every mod line (ranges as on the unique list). */
  mods: string[];
  /** Lines that aren't plain stats: conditions, conversions, granted skills… often why it is worn. */
  special: string[];
  /** Lines PoB doesn't model; their effect is not in the numbers. */
  unsupported?: string[];
  /** Lines PoB does not model that have no DPS / EHP effect anyway (movement, loot, flask triggers…). */
  noEffect?: string[];
  /** Lines Poe2Auto's own rules calculate (engine/modrules.lua); estimate: an assumed uptime. */
  ruled?: Array<{ line: string; estimate?: boolean }>;
  /** Words from this build (skill tags, element…) that its special lines mention. */
  matches?: string[];
  score: number;
}
export interface UniqueIdeasReport {
  slot: string;
  current?: { name: string; rarity: string };
  words: string[];
  tried: number;
  uniques: UniqueIdea[];
  seconds: number;
}

export interface SupportReport {
  group: number;
  base: number;
  /** Current supports and the DPS each one adds. */
  supports: Array<{ name: string; gameId?: string; dps: number; pct: number; changes?: StatChange[]; utility?: boolean; description?: string }>;
  /** Supports that raise DPS. */
  candidates: SupportSuggestion[];
  /** Supports that add little or no DPS but improve something else (area, duration, cost…). */
  utility?: SupportSuggestion[];
  /** Lineage (rare drops) or conditional supports that add DPS, listed apart. */
  rare?: SupportSuggestion[];
  /** Higher (or other) tiers of support families already in the group, each in place of the current one. */
  upgrades?: SupportSuggestion[];
  /** DPS is PoB's Full DPS (this group is ticked "Include in Full DPS"). */
  fullDps?: boolean;
  /** Why nothing could be ranked: no active skill, damage only on kills (boss), or no damage of its own. */
  reason?: 'noSkill' | 'onKill' | 'noDamage';
  /** How many supports were skipped: already used elsewhere, or unable to support this skill. */
  excluded?: { used: number; incompatible: number };
  tried: number;
  seconds: number;
}

export interface PobBuildEntry {
  file: string;
  name: string;
  folder: string;
  root: string;
  level?: number;
  className?: string;
  ascendancy?: string;
  modified: string;
}
export interface PobBuildList {
  folders: Array<{ path: string; exists: boolean; source: 'default' | 'pob-settings' | 'user' }>;
  builds: PobBuildEntry[];
}

export type PlanFocus = 'balanced' | 'dps' | 'defence';
export interface PassivePlanStep {
  id: number;
  name: string;
  kind: string;
  stats?: string[];
  cost: number;
  /** Node ids allocated for this step (path + the node itself). */
  path?: number[];
  dpsPct: number;
  ehpPct: number;
  life?: number;
  def?: DefChange[];
}
/** Stats compared by the click-to-allocate preview. */
export type TreeEditStats = Record<'CombinedDPS' | 'TotalEHP' | 'Life' | 'EnergyShield' | 'Mana' | 'Spirit' | 'Armour' | 'Evasion'
  | 'FireResist' | 'ColdResist' | 'LightningResist' | 'ChaosResist' | 'Str' | 'Dex' | 'Int' | 'MovementSpeedMod' | 'points' | 'ascPoints', number>;
export interface TreeEdit {
  /** The edited build (PoB code). */
  code: string;
  alloc: number[];
  overrides: TreeState['overrides'];
  before: TreeEditStats;
  after: TreeEditStats;
  /** Clicked nodes that could not be allocated (no path). */
  skipped: number[];
}

export interface PassivePlan {
  steps: PassivePlanStep[];
  /** Every node id the plan adds. */
  added: number[];
  used: number;
  dps: number;
  dpsPct: number;
  ehp: number;
  ehpPct: number;
  life?: number;
  def?: DefChange[];
  seconds: number;
}

export interface TreeNode {
  id: number;
  x: number;
  y: number;
  kind: 'normal' | 'notable' | 'keystone' | 'socket' | 'attribute' | 'classStart' | 'ascStart' | string;
  name: string;
  stats: string[];
  /** Ascendancy node (only the build's own ascendancy is included). */
  asc?: boolean;
  /** Game art path of the node icon, e.g. "2DArt/SkillIcons/passives/plusstrength" (poe2art://img/<icon>.webp). */
  icon?: string;
  /** Frame sprite names: [unallocated, can allocate, allocated] (web/public/tree-art). */
  frames?: [string, string, string];
  /** The ascendancy's centre node. */
  ascMid?: boolean;
}

/** A tree-art sprite placed in tree units: centre (x, y), half-size (w, h) like PoB. */
export interface TreeArt { image: string; x: number; y: number; w: number; h: number }

/** [a, b] straight line, or [a, b, cx, cy, r]: the shorter arc around (cx, cy). */
export type TreeEdge = [number, number] | [number, number, number, number, number];

export interface TreeLayout {
  key: string;
  nodes: TreeNode[];
  edges: TreeEdge[];
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
  /** The chosen ascendancy's background picture. */
  ascBackground?: TreeArt;
}

export interface TreeState {
  layoutKey: string;
  /** Only sent when it differs from the layoutKey in the request. */
  layout?: TreeLayout;
  alloc: number[];
  /** Allocated nodes whose text differs from the layout (attribute picks) or that belong to a weapon set. */
  overrides: Array<{ id: number; name?: string; stats: string[]; weaponSet?: number }>;
  classStart?: number;
  /** Tree centre art for the class: picture, ring size, and the lit ring's angle (radians). */
  classArt?: TreeArt & { ring?: number; active?: number; angle?: number };
  /** Jewels socketed in the tree (by socket node id). */
  jewels?: Array<ItemInfo & { id: number; radius?: string; ring?: { inner: number; outer: number; centres: number[] } }>;
  class?: string;
  ascendancy?: string;
}

export interface TreeRequest { code: string; layoutKey?: string }

export type SaveTarget = 'game' | 'dialog';

export type SaveResult =
  | { saved: true; path: string }
  | { saved: false; reason: 'exists'; path: string }
  | { saved: false; reason: 'cancelled' };

/** IPC calls return this instead of throwing (Electron mangles errors across the bridge). */
export type IpcResult<T> = { ok: true; value: T } | { ok: false; error: string };

/** Exposed by desktop/src/preload.ts as `window.poe2auto`. */
export interface DesktopApi {
  analyze(req: AnalyzeRequest): Promise<IpcResult<AnalyzeResult>>;
  sampleCode(): Promise<IpcResult<string>>;
  /** Passive tree: allocation, plus the layout when `layoutKey` is missing or different. */
  tree(req: TreeRequest): Promise<IpcResult<TreeState>>;
  /** Sensitivity analysis: best nearby passives, value of generic mods, what each item carries. */
  upgrades(req: UpgradesRequest): Promise<IpcResult<UpgradeReport>>;
  /** What `code` is missing compared with `targetCode`. */
  compare(req: CompareRequest): Promise<IpcResult<BuildDiff>>;
  /** Step-by-step route from `code` to `targetCode` (each piece of the target, best first). */
  transition(req: CompareRequest): Promise<IpcResult<TransitionReport>>;
  bossCheck(req: AnalyzeRequest): Promise<IpcResult<BossCheck>>;
  exportPlan(req: ExportPlanRequest): Promise<IpcResult<PlanExport>>;
  /** Writes the plan as <name>.build; `overwrite` must be set to replace an existing file. */
  savePlan(plan: BuildPlan, target: SaveTarget, overwrite?: boolean): Promise<IpcResult<SaveResult>>;
  /** Converts a *.build plan into a PoB build code. */
  importPlan(req: ImportPlanRequest): Promise<IpcResult<PlanImport>>;
  /** Open dialog (starts in BuildPlanner); null if cancelled. */
  openPlanFile(): Promise<IpcResult<OpenedPlan | null>>;
  /** Leagues on the trade site, newest first (cached; falls back to Standard when offline). */
  tradeLeagues(server: TradeServer): Promise<IpcResult<TradeLeague[]>>;
  /** Builds a trade search for a slot or unique and opens it in the browser. */
  tradeSearch(req: TradeSearchRequest): Promise<IpcResult<TradeSearchResult>>;
  tradeMore(req: TradeMoreRequest): Promise<IpcResult<TradeListing[]>>;
  tradeOpen(url: string): Promise<IpcResult<void>>;
  engineStatus(): Promise<IpcResult<EngineStatus>>;
  /** Subscribe to engine update progress; returns an unsubscribe function. */
  onEngineStatus(cb: (s: EngineStatus) => void): () => void;
  /** Check now (and install if newer). Resolves with the final status. */
  checkUpdates(): Promise<IpcResult<EngineStatus>>;
  setAutoUpdate(auto: boolean): Promise<IpcResult<EngineStatus>>;
  /** Go back to the engine that shipped with the app. */
  useBundledEngine(): Promise<IpcResult<EngineStatus>>;
  /** Refreshed item art map (null = use the bundled one). */
  artMap(): Promise<IpcResult<unknown>>;
  zhNames(): Promise<IpcResult<unknown>>;
  /** UI language; engine warnings and errors follow it. */
  setLang(lang: 'zh' | 'en'): Promise<void>;
  /** Combat settings applied on top of every build (PoB config vars). */
  setConfig(cfg: Record<string, boolean | number | string>): Promise<void>;
  /** The build's own values for those settings. */
  supportSuggestions(req: { code: string; group: number }): Promise<IpcResult<SupportReport>>;
  /** Saves a problem report (version, system, recent log; no build codes). Path, or null if cancelled. */
  exportReport(): Promise<IpcResult<string | null>>;
  openLogs(): Promise<IpcResult<void>>;
  /** Records a renderer error in the local log. */
  logError(message: string): void;
  /** Every unique that fits a gear slot, tried in place of the current item. */
  uniqueIdeas(req: { code: string; slot: string; mainSkill?: number }): Promise<IpcResult<UniqueIdeasReport>>;
  /** Builds saved by Path of Building (PoE2) on this computer (read-only). */
  pobBuilds(): Promise<IpcResult<PobBuildList>>;
  /** Build code for one of those files. */
  loadPobBuild(file: string): Promise<IpcResult<string>>;
  addPobFolder(): Promise<IpcResult<boolean>>;
  removePobFolder(folder: string): Promise<IpcResult<boolean>>;
  /** Downloads the build code behind a PoB share link (pobb.in, Maxroll, Pastebin, Rentry). */
  fetchBuildLink(text: string): Promise<IpcResult<{ code: string; site: string }>>;
  /** Opens poe2db's account page (log in there and copy a character's PoB code). */
  openPoe2db(): Promise<IpcResult<boolean>>;
  /** The PoB build code on the clipboard, if there is one. */
  clipboardBuildCode(): Promise<IpcResult<string | undefined>>;
  /** Starts Path of Building (PoE2) if installed in a usual place, else opens its download page. */
  openPobApp(): Promise<IpcResult<'launched' | 'download'>>;
  /** PoB saved (or deleted) build files; returns an unsubscribe function. */
  onPobBuildsChanged(cb: (files: string[]) => void): () => void;
  /** Poe2Auto's own version and updates. */
  appUpdateStatus(): Promise<IpcResult<AppUpdateStatus>>;
  appUpdateCheck(): Promise<IpcResult<AppUpdateStatus>>;
  /** Downloads the new installer (or opens the release page for a copy that was not installed). */
  appUpdateDownload(): Promise<IpcResult<AppUpdateStatus>>;
  /** Installs the downloaded update and restarts. */
  appUpdateInstall(): Promise<IpcResult<boolean>>;
  onAppUpdate(cb: (s: AppUpdateStatus) => void): () => void;
  /** The archetype library (composed builds and the skill baseline). */
  library(): Promise<IpcResult<LibraryView>>;
  /** What a library update would recompute with the current PoB version. */
  libraryCheck(): Promise<IpcResult<LibraryCheck>>;
  /** Recompute what changed (runs in the background; progress via onLibraryProgress). */
  libraryUpdate(): Promise<IpcResult<LibraryRunResult>>;
  libraryCancel(): Promise<IpcResult<boolean>>;
  onLibraryProgress(cb: (p: LibraryProgress) => void): () => void;
  /** Greedy passive planner: the best nodes to take with N more points. */
  planPassives(req: { code: string; points: number; focus: PlanFocus }): Promise<IpcResult<PassivePlan>>;
  /** Click-to-allocate preview: toggle nodes (click order) and compare the stats. */
  treeEdit(req: { code: string; toggle: number[]; mainSkill?: number }): Promise<IpcResult<TreeEdit>>;
  configOptions(code: string): Promise<IpcResult<{ values: Record<string, boolean | number | string> }>>;
  /** An item copied in game (English or Taiwan client): what it does in each slot it fits. */
  evaluateItem(req: { code: string; mainSkill?: number; text: string; slot?: string }): Promise<IpcResult<ItemEvaluation>>;
  /** Waystone mods against this build. */
  mapCheck(req: { code: string; mainSkill?: number; text: string }): Promise<IpcResult<MapCheck>>;
  /** Mods that can roll on a base, with their value for this build in the slot. */
  itemMods(req: { code: string; mainSkill?: number; slot: string; base?: string; ilvl?: number }): Promise<IpcResult<ItemModPool>>;
  craftPlan(req: { code: string; mainSkill?: number; slot: string }): Promise<IpcResult<CraftPlan>>;
  /** Switches item set / skill set / tree / weapon set; returns the new build code. */
  selectSets(req: SelectSetsRequest): Promise<IpcResult<{ code: string; sets: BuildSets }>>;
  /** The final tree in levelling order, ascendancy trials and when each gem can be used. */
  levelingPlan(req: { code: string; mainSkill?: number; focus?: PlanFocus }): Promise<IpcResult<LevelingPlan>>;
  /** Features ported from poe2brain: one whitelisted call (see desktop/src/brain.ts). */
  brain(fn: string, args?: Record<string, unknown>): Promise<IpcResult<unknown>>;
  /** Charms, flasks and jewel mods for this build. */
  gearAdvice(req: { code: string; mainSkill?: number }): Promise<IpcResult<GearAdvice>>;
  /** Special unique jewels (Split Personality, Megalomaniac…) tried on this build: slow (1–3 min). */
  jewelIdeas(req: { code: string; mainSkill?: number }): Promise<IpcResult<JewelIdeas>>;
  /** Copies a PoB build code to the clipboard. */
  copyBuildCode(code: string): Promise<IpcResult<boolean>>;
  /** Opens poe.ninja's build list for this ascendancy / skill in the browser. */
  openNinjaBuilds(req: { ascendancy?: string; skill?: string }): Promise<IpcResult<void>>;
  /** Item watch: when on, items copied in game (Ctrl+C) are checked against this build in a small popup. */
  setItemWatch(req: { enabled: boolean; code?: string; mainSkill?: number }): Promise<IpcResult<ItemWatchState>>;
  /** Popup window: the latest result, and updates. */
  getItemPopup(): Promise<IpcResult<ItemPopupData | null>>;
  onItemPopup(cb: (data: ItemPopupData) => void): () => void;
  closeItemPopup(): Promise<void>;
  /** Opens (or focuses) the always-on-top guide window showing this build. */
  openGuide(req: GuideRequest): Promise<IpcResult<void>>;
  /** Refreshes the guide window if it is open; no-op otherwise. */
  syncGuide(req: GuideRequest): Promise<IpcResult<void>>;
  /** Guide window: current data (null before any build was sent). */
  getGuide(): Promise<IpcResult<GuideData | null>>;
  computeGuide(req: GuideRequest): Promise<IpcResult<GuideData>>;
  /** Guide window: subscribe to updates; returns an unsubscribe function. */
  onGuide(cb: (data: GuideData) => void): () => void;
  guideSettings(): Promise<IpcResult<GuideSettings>>;
  setGuideOpacity(opacity: number): Promise<void>;
  /** Closes the window that calls it (guide window). */
  closeGuide(): Promise<void>;
  /** The game's BuildPlanner folder, or null if PoE2's documents folder doesn't exist. */
  gamePlannerDir(): Promise<IpcResult<string | null>>;
  showInFolder(path: string): Promise<void>;
  appVersion: string;
}

// ---------------------------------------------------------------------------
// Archetype library (core/src/libraryRunner.ts)
// ---------------------------------------------------------------------------
/** One measured correction to PoB's number (see DpsBreakdown). */
export interface DpsStep { key: 'autoFull' | 'sustain' | 'rotation' | 'meta' | 'inex' | 'glory' | 'il' | 'apparition' | 'onKill'; delta: number }
/** PoB's own DPS for the build and each Poe2Auto correction, measured one at a time. */
export interface DpsBreakdown { pob: number; final: number; steps: DpsStep[]; full: boolean }
export interface LibraryScenario { dps: number; fullDps: boolean; ehp: number; life: number; es: number; pobDps?: number; steps?: DpsStep[] }

export interface LibraryEntryView {
  id: string;
  kind: 'archetype' | 'skill' | 'auto';
  keywords?: string[];
  name: { zh: string; en: string };
  template: {
    class: string;
    ascendancy?: string | null;
    damage: 'spell' | 'attack' | 'minion';
    element?: string;
    defence?: string;
    tags?: string[];
    weapon?: { type: string; subType?: string };
    skills: Array<{ gems: string[]; main?: boolean; supports?: number; fixedSupports?: string[] }>;
    uniques?: Array<{ name: string; slot?: string; why?: string }>;
    keystones?: string[];
    notables?: string[];
    notes?: { zh: string; en: string };
    sources?: string[];
  };
  code: string;
  scenarios: Record<string, LibraryScenario>;
  stats: Record<string, number>;
  supports: Array<{ group: number; supports: string[] }>;
  gearFixes: string[];
  uniques?: string[];
  /** Spirit buffs the composer added. */
  buffs?: string[];
  /** Survival and playability checks of the composed build. */
  checks?: SurvivalCheck[];
  /** Special unique jewels the composer socketed. */
  jewels?: SpecialJewel[];
  /** Where the damage comes from (biggest first). */
  damageSources?: DamageSource[];
  /** Capturable pet builds (Tame Beast companion, Summon Spectre): the pet used and the best few. */
  pets?: PetChoices;
  warnings: string[];
  pobVersion: string;
  computedAt: string;
  error?: string;
}

export interface LibraryView {
  /** 'user': updated on this computer; 'bundled': shipped with the app; 'none': no library yet. */
  source: 'user' | 'bundled' | 'none';
  pobVersion: string;
  updatedAt: string;
  entries: LibraryEntryView[];
  running: LibraryProgress | null;
}

export interface LibraryCheck {
  pobVersion: string;
  libraryVersion: string;
  /** Results whose game data changed (or are missing). */
  pending: number;
  /** PoB's calculation code changed: the update starts with a reference check. */
  engineChanged: boolean;
  total: number;
}

export interface LibraryProgress {
  phase: 'start' | 'reference' | 'compose' | 'done';
  done: number;
  total: number;
  current?: string;
  message?: string;
}

export interface LibraryRunResult {
  composed: number;
  failed: number;
  kept: number;
  engineDrift: boolean;
  minutes: number;
  cancelled: boolean;
}

/** Poe2Auto's own updates (GitHub Releases). */
export interface AppUpdateStatus {
  current: string;
  state: 'idle' | 'checking' | 'latest' | 'available' | 'downloading' | 'ready' | 'installing' | 'error';
  /** Installed with the installer (can update itself); otherwise only the release page is offered. */
  installed: boolean;
  repo: string;
  latest?: string;
  notes?: string;
  pageUrl?: string;
  size?: number;
  progress?: { done: number; total: number };
  checkedAt?: number;
  error?: string;
}

// ---------------------------------------------------------------------------
// Item check (copied in game), custom items, mod pools, waystones, sets, levelling, gear advice.
// ---------------------------------------------------------------------------
export interface CheckChange { id: SurvivalCheck['id']; from: SurvivalCheck['status']; to: SurvivalCheck['status']; before?: number; after?: number; type?: string }

export interface ItemSlotEval {
  slot: string;
  /** What is equipped there now. */
  current?: string;
  currentRarity?: string;
  currentBase?: string;
  dps: number; dpsPct: number; ehp: number; ehpPct: number; life: number; def?: DefChange[];
  changes: StatChange[];
  attrShort: [number, number];
  /** Survival / playability checks whose status changes (e.g. fire resistance ✖ → ✔). */
  checkChanges: CheckChange[];
}

export interface ItemEvaluation {
  name: string; base: string; rarity: string; type?: string;
  levelReq: number; characterLevel: number;
  /** Lines PoB doesn't calculate. */
  unsupported: string[];
  /** Lines PoB does not model with no DPS / EHP effect anyway. */
  noEffect?: string[];
  /** Best slot first. Empty: the item fits no slot of this build (e.g. no free jewel socket). */
  slots: ItemSlotEval[];
  checks: SurvivalCheck[];
  /** PoB's text for the item (used by the item editor). */
  raw: string;
  /** Set by the app: the text was translated from the Taiwan client. */
  lang?: 'en' | 'zh';
  /** Chinese lines that could not be translated (left out of the calculation). */
  dropped?: string[];
}

export interface ModTier { id: string; tier: number; level: number; affix?: string; lines: string[]; best: string[]; tags?: string[] }
export interface ModGroup {
  group: string; type: 'Prefix' | 'Suffix'; tiers: ModTier[];
  /** Value of the best tier at this item level, on a blank item of the base in this slot. */
  dps?: number; dpsPct?: number; ehp?: number; ehpPct?: number; life?: number; def?: DefChange[];
  unsupported?: boolean;
  score: number;
}
/** One explicit mod of the item to craft, matched to its mod group on the base. */
export interface CraftMod {
  lines: string[]; type: 'Prefix' | 'Suffix'; group: string;
  /** Item level the lowest tier reaching this value needs (absent: no tier reaches it). */
  needLevel?: number;
  reachTiers: number; tiers: number; bestLevel: number;
  /** Equal-weight estimate of one new affix of this type (chanceType) / of any type (chanceAny) being good enough. */
  chanceType: number; chanceAny: number;
  /** Essences (official data) that guarantee a good-enough tier; essencesLower: same mod, lower tier. */
  essences?: Array<{ name: string; tierLevel: number; modLevel: number }>;
  essencesLower?: Array<{ name: string; tierLevel: number; modLevel: number }>;
  impossible?: boolean;
}
export interface CraftPlan {
  slot: string; name?: string; base: string; rarity?: string; unique?: boolean; ilvl?: number; baseType?: string;
  mods: CraftMod[]; unmatched: string[]; poolPrefixes?: number; poolSuffixes?: number; itemText?: string;
}

export interface ItemModPool {
  slot: string; base: string; ilvl: number;
  bases: Array<{ name: string; type: string; subType?: string; level: number; implicit?: string }>;
  prefixes: ModGroup[]; suffixes: ModGroup[];
  implicit?: string;
  /** PoB text of the equipped item, when there is one. */
  current?: string; currentBase?: string;
}

export type MapModLevel = 'danger' | 'warn' | 'info' | 'ok' | 'unknown';
export interface MapCheck {
  mods: Array<{ line: string; level: MapModLevel; reason?: string; applied?: boolean }>;
  verdict: 'danger' | 'warn' | 'ok';
  checks: SurvivalCheck[];
  /** Checks with the player-side mods applied. */
  after?: SurvivalCheck[];
  afterChanges?: CheckChange[];
  ehpPct?: number; dpsPct?: number; def?: DefChange[];
  lang?: 'en' | 'zh';
  dropped?: string[];
}

export interface BuildSets {
  itemSets: Array<{ id: number; title?: string; active: boolean }>;
  skillSets: Array<{ id: number; title?: string; active: boolean }>;
  trees: Array<{ id: number; title?: string; active: boolean }>;
  hasSwap: boolean;
  weaponSet2: boolean;
}
export interface SelectSetsRequest { code: string; mainSkill?: number; tree?: number; itemSet?: number; skillSet?: number; weaponSet2?: boolean }

export interface LevelingStep {
  level: number; points: number; cost: number;
  target?: GuideNode; path: GuideNode[];
  small?: boolean;
  dpsPct?: number; ehpPct?: number; def?: DefChange[];
}
export interface LevelingPlan {
  steps: LevelingStep[];
  ascendancy: Array<{ level: number; trial: number; nodes: GuideNode[] }>;
  gems: Array<{ name: string; group: number; support: boolean; level: number; availableAt: number; fullAt: number; tier?: number }>;
  totalPoints: number; finalLevel: number; characterLevel: number; seconds: number;
}

export interface GearAdvice {
  charms: Array<{ priority: number; name: string; reason: string }>;
  flasks: Array<{ priority: number; name: string; reason: string }>;
  jewels: Array<{ group: string; lines: string[]; jewels: string[]; type: string; dps: number; dpsPct: number; ehp: number; ehpPct: number; def?: DefChange[] }>;
  equipped: Array<{ slot: string; name: string; base: string }>;
  jewelSockets: number;
}

/** Item / waystone seen on the clipboard (item watch), shown in the small popup. */
export type ItemPopupData =
  | { kind: 'item'; result: ItemEvaluation; at: number }
  | { kind: 'map'; result: MapCheck; at: number }
  | { kind: 'error'; error: string; at: number };

export interface ItemWatchState { enabled: boolean; hasBuild: boolean }

// ---------------------------------------------------------------------------
// Goal: the build the player is working towards, and the route there
// ---------------------------------------------------------------------------

/** Numbers against a pinnacle boss; `bad`: survival / playability checks that fail. */
export interface TransitionNumbers {
  dps: number;
  ehp: number;
  life: number;
  es: number;
  bad: string[];
  /** PoB warnings (requirements not met…). */
  warnings: number;
}

export interface TransitionStep extends TransitionNumbers {
  kind: 'tree' | 'skills' | 'treeSkills' | 'gear';
  slot?: string;
  /** Target item (gear steps). */
  name?: string;
  rarity?: string;
  /** Your item it replaces. */
  from?: string;
  dpsPct?: number;
  ehpPct?: number;
  /** This step alone makes the build weaker (the target is weaker there, or it needs a later step). */
  worse: boolean;
  /** No step left keeps EHP and the checks: this one makes the build easier to kill. */
  risky?: boolean;
}

export interface TransitionReport {
  start: TransitionNumbers;
  /** The target build as it is (its own level and gear). */
  target: TransitionNumbers;
  /** After every step (your level and config). */
  final: TransitionNumbers;
  steps: TransitionStep[];
  /** Slots where you already have the target's item. */
  kept: Array<{ slot: string; name?: string }>;
  unfinished: number;
  respec: { refund: number; add: number; sameClass: boolean; sameAscendancy: boolean };
  sameMainSkill: boolean;
  mainSkill?: string;
  targetMainSkill?: string;
  level: number;
  finalCode?: string;
}

/** The build the player is working towards (kept between runs). */
export interface BuildGoal {
  /** advance: a stronger version of the current build; switch: another build. */
  mode: 'advance' | 'switch';
  name: string;
  code: string;
  /** Library entry id when picked from the library. */
  libraryId?: string;
  /** Your build code the goal was set for. */
  forCode?: string;
}
