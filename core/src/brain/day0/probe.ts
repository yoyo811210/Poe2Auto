// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
// Day-0 ascendancy probe from poe2brain pob/day0_probe.py: evaluates every ascendancy notable and the
// best legal 8-point allocations on standardized synthetic geared level-90 templates (ES/crit
// caster, evasion/crit attacker, armour/block melee) inside headless PoB. No ladder data, no prices.
// The PoB evaluation is injected (`evaluate(xml)`), so the orchestration runs offline in tests;
// makeWorkerEvaluate() runs it on Poe2Auto's PoB workers with Poe2Auto's corrected boss DPS.
import type { PobWorker } from '../../worker.ts';
import { rows } from '../db.ts';
import { inspectAscendancy, listAscendancies } from '../knowledge/meta.ts';
import type { AscendancyDetail } from '../knowledge/meta.ts';
import { loadPassiveTree } from '../knowledge/tree.ts';
import { zhTwName } from '../knowledge/zh.ts';
import { allShortestPaths, connectedSmallNodes, enumerateLegalAscendancyPaths } from './paths.ts';
import { analyzeAscendancySynergies, DAY0_TAGS } from './synergy.ts';
import type { AscendancySynergyProfile, Day0Tag, Text } from './synergy.ts';

/** Bump when the probe changes in a way that changes results (the suite script recomputes). */
export const DAY0_PROBE_VERSION = 2;

export type TemplateKind = 'caster_es_crit' | 'attack_eva_crit' | 'melee_armour_block';

export const TEMPLATE_LABELS: Record<TemplateKind, Text> = {
  caster_es_crit: { zh: '施法者（能量護盾／暴擊）', en: 'Caster (energy shield / crit)' },
  attack_eva_crit: { zh: '攻擊（閃避／暴擊）', en: 'Attacker (evasion / crit)' },
  melee_armour_block: { zh: '近戰（護甲／格擋）', en: 'Melee (armour / block)' },
};

/** Tags whose effect a single-skill static probe cannot see (reported when a notable shows no gain). */
const UNMODELED_STRUCTURAL_TAGS = new Set<Day0Tag>([
  'granted_skill_payload', 'resource_replacement', 'ailment_bridge', 'universal_chassis', 'meta_or_cd_engine', 'companion_totem_minion',
]);

/** Numbers of one evaluated probe build. */
export interface ProbeStats {
  /** DPS used for every comparison (Poe2Auto's boss DPS from makeWorkerEvaluate). */
  dps: number;
  ehp: number;
  physMaxHit: number;
  fireMaxHit: number;
  chaosMaxHit: number;
  critChance: number;
  critMultiplier: number;
  blockChance: number;
  spirit: number;
  manaCost: number;
  manaSustainable: boolean;
  /** PoB's own Full DPS (or Combined DPS) for reference. */
  pobDps?: number;
  /** Main skill PoB calculated (a missing gem shows up here). */
  skill?: string | null;
}

export type Evaluate = (xml: string) => Promise<ProbeStats>;

export interface NotableRef { name: string; zh: string | null; choiceOption: string | null; choiceOptionZh: string | null }

export interface NotableProbeDelta extends NotableRef {
  minPoints: number;
  dpsMult: number;
  ehpMult: number;
  physMaxMult: number;
  fireMaxMult: number;
  critChance: number;
  critMultiplier: number;
  blockChance: number;
  spirit: number;
  manaCost: number;
  /** Synergy tags of the notable (see DAY0_TAGS). */
  tags: Day0Tag[];
  /** Structural tags PoB cannot show, listed when the notable moved no number by 3% or more. */
  unmodeledTags: Array<{ tag: Day0Tag; label: Text }>;
  inflationWarning: Text | null;
}

export interface ComboProbeResult {
  label: 'best8ptDps' | 'best8ptEhp';
  notables: NotableRef[];
  /** Ascendancy node ids of this combo (start, bridges, notables, chosen options). */
  nodeIds: number[];
  pointsSpent: number;
  dps: number;
  dpsMult: number;
  ehp: number;
  ehpMult: number;
  physMaxHit: number;
  physMaxMult: number;
  fireMaxHit: number;
  fireMaxMult: number;
  chaosMaxHit: number;
  critChance: number;
  critMultiplier: number;
  blockChance: number;
  spirit: number;
  manaCost: number;
}

export interface HcTailRisk {
  bestEhpMult: number;
  bestPhysMaxMult: number;
  bestFireMaxMult: number;
  critImmuneAvailable: boolean;
  bleedPoisonEsSafe: boolean;
  dotReductionAvailable: boolean;
  slowImmuneAvailable: boolean;
  unluckyEnemyHitsAvailable: boolean;
  negativePassiveTax: boolean;
  zeroSpiritTax: boolean;
  normalChestLock: boolean;
  manaSustainable: boolean;
}

export const HC_TAIL_RISK_LABELS: Record<Exclude<keyof HcTailRisk, 'bestEhpMult' | 'bestPhysMaxMult' | 'bestFireMaxMult'>, Text> = {
  critImmuneAvailable: { zh: '可免疫暴擊額外傷害', en: 'Crit immunity available' },
  bleedPoisonEsSafe: { zh: '有能量護盾時不受流血／中毒影響', en: 'Bleed / poison safe while on energy shield' },
  dotReductionAvailable: { zh: '可減少持續傷害或免疫傷害型異常', en: 'Damage-over-time reduction available' },
  slowImmuneAvailable: { zh: '可免疫緩速', en: 'Slow immunity available' },
  unluckyEnemyHitsAvailable: { zh: '可讓敵人的擊中變得不幸', en: 'Unlucky enemy hits available' },
  negativePassiveTax: { zh: '小天賦帶有負面效果', en: 'Small passives carry a penalty' },
  zeroSpiritTax: { zh: '會失去所有精魂', en: 'Removes all Spirit' },
  normalChestLock: { zh: '需要普通（白色）胸甲', en: 'Requires a Normal body armour' },
  manaSustainable: { zh: '基準模板的魔力足夠持續施放', en: 'Baseline mana is sustainable' },
};

export interface AscendancyProbe {
  version: number;
  ascendancy: string;
  ascendancyZh: string | null;
  className: string;
  classZh: string | null;
  template: TemplateKind;
  templateLabel: Text;
  skill: string;
  treeVersion: string;
  baseline: { dps: number; ehp: number; physMaxHit: number; fireMaxHit: number; pobDps: number | null; skill: string | null };
  best8ptDps: ComboProbeResult | null;
  best8ptEhp: ComboProbeResult | null;
  hcTailRisk: HcTailRisk;
  inflationWarnings: Array<{ notable: string; zh: string | null; text: Text }>;
  notableDeltas: NotableProbeDelta[];
  synergy: AscendancySynergyProfile;
  evaluations: number;
  seconds: number;
}

export type LiveBases = Record<
  'wand' | 'staff' | 'focus' | 'es_chest' | 'es_helm' | 'es_gloves' | 'es_boots' | 'eva_es_chest' | 'eva_es_helm' | 'eva_es_gloves' | 'eva_es_boots'
  | 'arm_chest' | 'arm_helm' | 'arm_gloves' | 'arm_boots' | 'bow' | 'warstaff' | 'mace1h' | 'shield' | 'amulet' | 'ring' | 'belt',
  string
>;

let basesCache: LiveBases | undefined;

/** Highest-level live PoE2 base types from the game database (no Runeforged / Runemastered bases). */
export function pickLiveBases(): LiveBases {
  if (basesCache) return basesCache;
  const pick = (itemClass: string, tag?: string): string => {
    const list = rows<{ name: string; tags_json: string | null }>(
      `SELECT name, tags_json FROM base_items WHERE item_class = ? AND is_live_poe2 = 1
       AND name NOT LIKE 'Runeforged %' AND name NOT LIKE 'Runemastered %' ORDER BY drop_level DESC, name ASC`,
      itemClass,
    );
    if (!list.length) return itemClass;
    if (tag) {
      for (const r of list) {
        let tags: unknown = [];
        try { tags = JSON.parse(r.tags_json || '[]'); } catch { tags = []; }
        if (Array.isArray(tags) && tags.includes(tag)) return String(r.name);
      }
    }
    return String(list[0]!.name);
  };
  const attuned = rows<{ x: number }>("SELECT 1 AS x FROM base_items WHERE name = 'Attuned Wand' AND is_live_poe2 = 1").length > 0;
  basesCache = {
    wand: attuned ? 'Attuned Wand' : pick('Wand'),
    staff: pick('Staff'),
    focus: pick('Focus'),
    es_chest: pick('Body Armour', 'int_armour'),
    es_helm: pick('Helmet', 'int_armour'),
    es_gloves: pick('Gloves', 'int_armour'),
    es_boots: pick('Boots', 'int_armour'),
    eva_es_chest: pick('Body Armour', 'dex_int_armour'),
    eva_es_helm: pick('Helmet', 'dex_int_armour'),
    eva_es_gloves: pick('Gloves', 'dex_int_armour'),
    eva_es_boots: pick('Boots', 'dex_int_armour'),
    arm_chest: pick('Body Armour', 'str_armour'),
    arm_helm: pick('Helmet', 'str_armour'),
    arm_gloves: pick('Gloves', 'str_armour'),
    arm_boots: pick('Boots', 'str_armour'),
    bow: pick('Bow'),
    warstaff: pick('Warstaff'),
    mace1h: pick('One Hand Mace'),
    shield: pick('Shield', 'str_armour'),
    amulet: pick('Amulet'),
    ring: pick('Ring'),
    belt: pick('Belt'),
  };
  return basesCache;
}

type ProbeItem = [id: number, slot: string, text: string];

const rare = (name: string, base: string, mods: string[]): string => ['Rarity: RARE', name, base, 'Implicits: 0', ...mods].join('\n');

/** Skill, items and whether the template socket runes. */
export function templateItemsAndSkill(template: TemplateKind, bases: LiveBases, opts: { useBow?: boolean; normalBodyArmour?: boolean; skillOverride?: string | null } = {}): { skill: string; items: ProbeItem[]; runeSlots: boolean } {
  if (template === 'caster_es_crit') {
    return {
      skill: opts.skillOverride || 'Comet',
      runeSlots: false,
      items: [
        [1, 'Weapon 1', rare('Day0 Wand', bases.wand, ['+3 to Level of all Spell Skills', '80% increased Spell Damage', '25% increased Cast Speed', '100% increased Critical Hit Chance for Spells', '+45% to Critical Damage Bonus'])],
        [2, 'Weapon 2', rare('Day0 Focus', bases.focus, ['+180 to maximum Energy Shield', '80% increased Energy Shield', '50% increased Spell Damage', '90% increased Critical Hit Chance for Spells', '+35% to Critical Damage Bonus', '+25% to all Elemental Resistances'])],
        [3, 'Body Armour', rare('Day0 ES Chest', bases.es_chest, ['+250 to maximum Energy Shield', '100% increased Energy Shield', '+100 to maximum Life', '+35% to Fire Resistance', '+35% to Cold Resistance', '+35% to Lightning Resistance'])],
        [4, 'Helmet', rare('Day0 ES Helm', bases.es_helm, ['+150 to maximum Energy Shield', '80% increased Energy Shield', '+80 to maximum Life', '60% increased Critical Hit Chance', '+30% to Fire Resistance', '+30% to Cold Resistance'])],
        [5, 'Gloves', rare('Day0 ES Gloves', bases.es_gloves, ['+100 to maximum Energy Shield', '80% increased Energy Shield', '+70 to maximum Life', '+30% to Critical Damage Bonus', '+30% to Lightning Resistance'])],
        [6, 'Boots', rare('Day0 ES Boots', bases.es_boots, ['+100 to maximum Energy Shield', '80% increased Energy Shield', '+70 to maximum Life', '30% increased Movement Speed', '+30% to all Elemental Resistances'])],
        [7, 'Amulet', rare('Day0 Amulet', bases.amulet, ['+2 to Level of all Spell Skills', '+100 to maximum Life', '+80 to maximum Mana', '+35% to Critical Damage Bonus', '60% increased Critical Hit Chance', '+30% to all Elemental Resistances'])],
        [8, 'Ring 1', rare('Day0 Ring1', bases.ring, ['+80 to maximum Life', '+100 to maximum Mana', '15% increased Cast Speed', '+35% to all Elemental Resistances'])],
        [9, 'Ring 2', rare('Day0 Ring2', bases.ring, ['+80 to maximum Life', '+100 to maximum Mana', '15% increased Cast Speed', '+30% to Chaos Resistance', '+30% to all Elemental Resistances'])],
        [10, 'Belt', rare('Day0 Belt', bases.belt, ['+120 to maximum Life', '+100 to maximum Mana', '+35% to all Elemental Resistances', '+25% to Chaos Resistance'])],
      ],
    };
  }
  if (template === 'attack_eva_crit') {
    return {
      skill: opts.skillOverride || (opts.useBow ? 'Ice Shot' : 'Ice Strike'),
      runeSlots: true,
      items: [
        [1, 'Weapon 1', rare('Day0 Weapon', opts.useBow ? bases.bow : bases.warstaff, ['Adds 45 to 85 Physical Damage', '140% increased Physical Damage', '+350 to Accuracy Rating', '+3% to Critical Hit Chance', '+35% to Critical Damage Bonus', '20% increased Attack Speed'])],
        [2, 'Body Armour', rare('Day0 EvaES Chest', bases.eva_es_chest, ['+200 to Evasion Rating', '+120 to maximum Energy Shield', '90% increased Evasion and Energy Shield', '+100 to maximum Life', '+35% to all Elemental Resistances'])],
        [3, 'Helmet', rare('Day0 EvaES Helm', bases.eva_es_helm, ['+150 to Evasion Rating', '+90 to maximum Energy Shield', '80% increased Evasion and Energy Shield', '+80 to maximum Life', '+250 to Accuracy Rating', '+30% to Fire Resistance', '+30% to Cold Resistance'])],
        [4, 'Gloves', rare('Day0 EvaES Gloves', bases.eva_es_gloves, ['Adds 12 to 24 Physical Damage to Attacks', '14% increased Attack Speed', '+200 to Accuracy Rating', '+80 to maximum Life', '+100 to Evasion Rating', '+30% to Lightning Resistance'])],
        [5, 'Boots', rare('Day0 EvaES Boots', bases.eva_es_boots, ['+150 to Evasion Rating', '+80 to maximum Energy Shield', '+80 to maximum Life', '30% increased Movement Speed', '+30% to all Elemental Resistances'])],
        [6, 'Amulet', rare('Day0 Attack Amulet', bases.amulet, ['+2 to Level of all Projectile Skills', '+2 to Level of all Melee Skills', '+100 to maximum Life', '+35% to Critical Damage Bonus', '60% increased Critical Hit Chance', '+30% to all Elemental Resistances'])],
        [7, 'Ring 1', rare('Day0 Attack Ring1', bases.ring, ['Adds 10 to 20 Physical Damage to Attacks', '+250 to Accuracy Rating', '+80 to maximum Life', '+35% to all Elemental Resistances'])],
        [8, 'Ring 2', rare('Day0 Attack Ring2', bases.ring, ['Adds 10 to 20 Physical Damage to Attacks', '+80 to maximum Life', '+30% to Chaos Resistance', '+30% to all Elemental Resistances'])],
        [9, 'Belt', rare('Day0 Attack Belt', bases.belt, ['+120 to maximum Life', '+35% to all Elemental Resistances', '+25% to Chaos Resistance'])],
      ],
    };
  }
  const chest = opts.normalBodyArmour
    ? ['Rarity: NORMAL', bases.arm_chest, 'Implicits: 0'].join('\n')
    : rare('Day0 Armour Chest', bases.arm_chest, ['+450 to Armour', '100% increased Armour', '+130 to maximum Life', '+35% to all Elemental Resistances']);
  return {
    skill: opts.skillOverride || 'Earthshatter',
    runeSlots: false,
    items: [
      [1, 'Weapon 1', rare('Day0 Mace', bases.mace1h, ['Adds 40 to 75 Physical Damage', '140% increased Physical Damage', '+250 to Accuracy Rating', '+25% to Critical Damage Bonus', '18% increased Attack Speed'])],
      [2, 'Weapon 2', rare('Day0 Shield', bases.shield, ['+200 to Armour', '90% increased Armour', '+12% to Block Chance', '+110 to maximum Life', '+35% to all Elemental Resistances'])],
      [3, 'Body Armour', chest],
      [4, 'Helmet', rare('Day0 Armour Helm', bases.arm_helm, ['+250 to Armour', '80% increased Armour', '+100 to maximum Life', '+35% to Fire Resistance', '+35% to Cold Resistance'])],
      [5, 'Gloves', rare('Day0 Armour Gloves', bases.arm_gloves, ['Adds 12 to 24 Physical Damage to Attacks', '14% increased Attack Speed', '+200 to Accuracy Rating', '+90 to maximum Life', '+35% to Lightning Resistance'])],
      [6, 'Boots', rare('Day0 Armour Boots', bases.arm_boots, ['+220 to Armour', '80% increased Armour', '+90 to maximum Life', '30% increased Movement Speed', '+35% to all Elemental Resistances'])],
      [7, 'Amulet', rare('Day0 Melee Amulet', bases.amulet, ['+2 to Level of all Melee Skills', '+120 to maximum Life', '+30% to Armour', '120% increased Block Chance', '+35% to all Elemental Resistances'])],
      [8, 'Ring 1', rare('Day0 Melee Ring1', bases.ring, ['Adds 10 to 20 Physical Damage to Attacks', '+90 to maximum Life', '+35% to all Elemental Resistances'])],
      [9, 'Ring 2', rare('Day0 Melee Ring2', bases.ring, ['Adds 10 to 20 Physical Damage to Attacks', '+90 to maximum Life', '+30% to Chaos Resistance', '+35% to all Elemental Resistances'])],
      [10, 'Belt', rare('Day0 Melee Belt', bases.belt, ['+140 to maximum Life', '+35% to all Elemental Resistances', '+25% to Chaos Resistance'])],
    ],
  };
}

const escText = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const attr = (s: string | number): string => `"${escText(String(s)).replace(/"/g, '&quot;')}"`;

export interface ProbeXmlArgs {
  treeVersion: string;
  className: string;
  ascendancyName: string;
  classId: number;
  classInternalId: number;
  ascendClassId: number;
  ascendInternalId: string;
  nodeIds: number[];
  skillName: string;
  items: ProbeItem[];
  runeSlots?: boolean;
  /** PoE2 1.0 choice notables: option effectId -> its notable's node id (saved as a VariantOverride, not a node). */
  variants?: Map<number, number>;
}

/** PoB build XML of one probe: level 90, the given nodes, the template gear, one level 20/20 gem, pinnacle boss. */
export function buildProbeXml(a: ProbeXmlArgs): string {
  const ids = [...new Set(a.nodeIds)];
  const overrides = ids.filter(id => a.variants?.has(id)).map(id => `      <VariantOverride nodeId="${a.variants!.get(id)}" effectId="${id}"/>`);
  const nodes = ids.filter(id => !a.variants?.has(id)).join(',');
  const spec = `    <Spec treeVersion=${attr(a.treeVersion)} classId="${a.classId}" ascendClassId="${a.ascendClassId}" classInternalId="${a.classInternalId}" ascendancyInternalId=${attr(a.ascendInternalId)} nodes="${nodes}"`;
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<PathOfBuilding2>',
    `  <Build level="90" targetVersion="0_1" className=${attr(a.className)} ascendClassName=${attr(a.ascendancyName)} mainSocketGroup="1" characterLevelAutoMode="false"/>`,
    '  <Tree activeSpec="1">',
    overrides.length ? `${spec}>\n      <Overrides>\n${overrides.join('\n')}\n      </Overrides>\n    </Spec>` : `${spec}/>`,
    '  </Tree>',
    '  <Items activeItemSet="1">',
  ];
  for (const [id, , text] of a.items) lines.push(`    <Item id="${id}">\n${escText(text)}\n    </Item>`);
  lines.push('    <ItemSet id="1" title="Default">');
  for (const [id, slot] of a.items) lines.push(`      <Slot name=${attr(slot)} itemId="${id}"/>`);
  if (a.runeSlots) {
    for (const rs of ['Helmet Rune #1', 'Body Armour Rune #1', 'Body Armour Rune #2', 'Gloves Rune #1', 'Boots Rune #1']) {
      lines.push(`      <RuneSlot runeName="Greater Body Rune" slotName="${rs}"/>`);
    }
  }
  lines.push(
    '    </ItemSet>', '  </Items>', '  <Skills activeSkillSet="1">', '    <SkillSet id="1">', '      <Skill enabled="true" includeInFullDPS="true">',
    `        <Gem nameSpec=${attr(a.skillName)} level="20" quality="20" enabled="true"/>`,
    '      </Skill>', '    </SkillSet>', '  </Skills>', '  <Config activeConfigSet="1">', '    <ConfigSet id="1">',
    '      <Input name="enemyIsBoss" string="Pinnacle"/>', '    </ConfigSet>', '  </Config>', '</PathOfBuilding2>',
  );
  return lines.join('\n');
}

export interface TemplateChoice { template: TemplateKind; useBow: boolean; normalBodyArmour: boolean; skillOverride: string | null }

const allNotableText = (d: AscendancyDetail): string => d.notables.flatMap(n => [...n.stats, ...n.choice_options.flatMap(o => o.stats)]).join(' ').toLowerCase();

/** Template for an ascendancy from its class attributes and notable text alone. */
export function autoSelectTemplate(d: AscendancyDetail): TemplateChoice {
  const text = allNotableText(d);
  const normalChest = text.includes('normal body armour');
  const altQ = text.includes('gem quality grants') || text.includes('secondary quality') || text.includes('alternate quality');
  const bowProj = /\b(?:bow|projectile|projectiles|crossbow|bolt)\b/.test(text);
  const spell = /\b(?:spell|mana|energy shield|arcane surge|elemental)\b/.test(text);
  const blockArm = /\b(?:block|armour|slam|warcry|totem|heavy stun|mace)\b/.test(text);
  if (altQ) return { template: 'caster_es_crit', useBow: false, normalBodyArmour: false, skillOverride: 'Arc' };
  if (d.base_int >= d.base_str && d.base_int >= d.base_dex) {
    if (d.base_dex >= d.base_int) return { template: 'attack_eva_crit', useBow: false, normalBodyArmour: false, skillOverride: null };
    return { template: 'caster_es_crit', useBow: false, normalBodyArmour: false, skillOverride: null };
  }
  if (d.base_str > d.base_dex && d.base_str >= d.base_int) return { template: 'melee_armour_block', useBow: false, normalBodyArmour: normalChest, skillOverride: null };
  if (blockArm && !bowProj && !spell) return { template: 'melee_armour_block', useBow: false, normalBodyArmour: normalChest, skillOverride: null };
  return { template: 'attack_eva_crit', useBow: bowProj, normalBodyArmour: false, skillOverride: null };
}

/** num / den rounded to 3 decimals; 1 when the base is 0. */
export function safeRatio(num: number, den: number): number {
  return den > 1e-6 ? Math.round((num / den) * 1000) / 1000 : 1;
}
const r1 = (v: number): number => Math.round(v * 10) / 10;
const r2 = (v: number): number => Math.round(v * 100) / 100;

export interface ProbeOptions {
  evaluate: Evaluate;
  templateOverride?: TemplateKind | 'auto';
  /** TreeData version ('0_5'); default newest. */
  treeVersion?: string;
  /** Base types (default: picked from the game database). */
  bases?: LiveBases;
  signal?: AbortSignal;
}

/** Probe one ascendancy: baseline, every notable over all shortest paths x choice options, best 8-point DPS / EHP allocations. */
export async function probeAscendancy(name: string, opts: ProbeOptions): Promise<AscendancyProbe> {
  const t0 = Date.now();
  const tree = loadPassiveTree(opts.treeVersion);
  const ver = tree.tree_version;
  const bases = opts.bases ?? pickLiveBases();
  const detail = inspectAscendancy(name, { blind: true, treeVersion: opts.treeVersion }).primary;
  if (!detail) throw new Error(`Unknown ascendancy: ${name}`);
  let evaluations = 0;
  const evaluate = (xml: string): Promise<ProbeStats> => {
    if (opts.signal?.aborted) return Promise.reject(new Error('aborted'));
    evaluations++;
    return opts.evaluate(xml);
  };

  const synergy = analyzeAscendancySynergies(detail);
  const tagsByNotable = new Map(synergy.notableTags.map(t => [t.notable, t.tags]));

  let { template, useBow, normalBodyArmour, skillOverride } = autoSelectTemplate(detail);
  if (opts.templateOverride && opts.templateOverride !== 'auto') {
    template = opts.templateOverride;
    const joined = detail.notables.flatMap(n => n.stats).join(' ').toLowerCase();
    const alt = joined.includes('gem quality grants') || joined.includes('secondary quality');
    skillOverride = template === 'caster_es_crit' && alt ? 'Arc' : null;
  }

  const asc = tree.ascendancies.get(detail.name);
  if (!asc) throw new Error(`Ascendancy ${detail.name} not found in passive tree ${ver}`);
  const startNode = asc.start_node_id ?? 0;
  const freeEntry = asc.free_entry_node_ids;
  const variants = new Map<number, number>();
  for (const os of asc.choice_options_by_notable.values()) for (const o of os) if (o.variant_of !== undefined) variants.set(o.node_id, o.variant_of);
  const choiceOpts = new Map([...asc.choice_options_by_notable].map(([nm, os]) => [nm, os.map(o => [o.name, o.node_id] as [string, number])]));
  const notablePaths = allShortestPaths(tree, detail.name);
  const smallNodes = connectedSmallNodes(tree, detail.class_name, 60);
  const { skill, items: baseItems } = templateItemsAndSkill(template, bases, { useBow, normalBodyArmour, skillOverride });

  const notableText = new Map(detail.notables.map(n => [n.name, [...n.stats, ...n.choice_options.flatMap(o => o.stats)].join(' ').toLowerCase()]));
  const notableByName = new Map(detail.notables.map(n => [n.name, n]));

  // Gear the notables unlock: a third ring slot, staff + focus, rune sockets.
  const adaptItems = (activeNames: string[]): { items: ProbeItem[]; runes: boolean } => {
    const joined = activeNames.map(nm => notableText.get(nm) ?? '').join(' ');
    const runes = /additional\s+rune(?:-only)?\s+sockets?|tattoo\s+runes?/.test(joined);
    let items = [...baseItems];
    if (/(?:additional|extra)\s+ring\s+slot/.test(joined)) {
      const ring = items.find(it => it[1] === 'Ring 1');
      if (ring) items.push([Math.max(...items.map(it => it[0])) + 1, 'Ring 3', ring[2]]);
    }
    if (joined.includes('staff') && joined.includes('focus') && template === 'caster_es_crit') {
      const staff = rare('Day0 2H Staff', bases.staff, ['+5 to Level of all Spell Skills', '120% increased Spell Damage', '30% increased Cast Speed', '120% increased Critical Hit Chance for Spells', '+55% to Critical Damage Bonus']);
      items = items.map(it => (it[1] === 'Weapon 1' ? [it[0], it[1], staff] : it));
    }
    return { items, runes };
  };

  const evalNodes = (ascNodes: number[], withAscendancy: boolean, activeNames: string[]): Promise<ProbeStats> => {
    const { items, runes } = adaptItems(activeNames);
    return evaluate(buildProbeXml({
      treeVersion: ver, className: detail.class_name,
      ascendancyName: withAscendancy ? detail.name : 'None',
      classId: asc.class_index, classInternalId: asc.class_internal_id,
      ascendClassId: withAscendancy ? asc.ascendancy_id : 0,
      ascendInternalId: withAscendancy ? asc.internal_id ?? '' : '',
      nodeIds: [...smallNodes, ...ascNodes], skillName: skill, items, runeSlots: runes, variants,
    }));
  };

  const base = await evalNodes([], false, []);
  const score = (st: ProbeStats): number => safeRatio(st.dps, base.dps) + 0.5 * safeRatio(st.ehp, base.ehp);

  // Per-notable deltas: every candidate is evaluated at once (the evaluator queues them), then the
  // best is picked in the same order poe2brain tries them.
  const bestChoice = new Map<string, { option: string | null; optionNode: number | null; pathNodes: Set<number> }>();
  const perNotable = await Promise.all(detail.notables.map(async n => {
    const paths = notablePaths.get(n.name) ?? [];
    if (!paths.length) return null;
    const paid = paths[0]!.filter(x => x !== startNode && !freeEntry.has(x));
    const pts = n.is_free_entry ? 0 : Math.max(1, paid.length);
    const options = choiceOpts.get(n.name) ?? [];
    const active = [...n.prereq_notables, n.name];
    const cands: Array<{ path: number[]; option: [string, number] | null }> = [];
    for (const p of paths) {
      if (options.length) for (const o of options) cands.push({ path: p, option: o });
      else cands.push({ path: p, option: null });
    }
    const stats = await Promise.all(cands.map(c => evalNodes(c.option ? [...c.path, c.option[1]] : c.path, true, active)));
    let bi = 0;
    for (let i = 1; i < stats.length; i++) if (score(stats[i]!) > score(stats[bi]!)) bi = i;
    return { n, pts, best: stats[bi]!, cand: cands[bi]! };
  }));

  const deltas: NotableProbeDelta[] = [];
  const inflationWarnings: AscendancyProbe['inflationWarnings'] = [];
  for (const r of perNotable) {
    if (!r) continue;
    const { n, pts, best, cand } = r;
    bestChoice.set(n.name, { option: cand.option?.[0] ?? null, optionNode: cand.option?.[1] ?? null, pathNodes: new Set(cand.path) });
    const dpsM = safeRatio(best.dps, base.dps);
    const ehpM = safeRatio(best.ehp, base.ehp);
    const pmM = safeRatio(best.physMaxHit, base.physMaxHit);
    const fmM = safeRatio(best.fireMaxHit, base.fireMaxHit);
    let inflation: Text | null = null;
    if (dpsM >= 2.2) {
      inflation = {
        zh: `單一天賦帶來 ${dpsM.toFixed(2)} 倍傷害：PoB 可能假設地面殘留物或暫時層數一直維持在最大值，實際覆蓋率要打折扣。`,
        en: `Static stack inflation: ${dpsM.toFixed(2)}x from one notable. PoB likely assumes maximum ground-remnant or temporary stacks; discount for real uptime.`,
      };
      inflationWarnings.push({ notable: n.name, zh: n.zh, text: inflation });
    }
    const tags = tagsByNotable.get(n.name) ?? [];
    const flat = dpsM < 1.03 && ehpM < 1.03 && pmM < 1.03 && fmM < 1.03;
    const optZh = cand.option ? n.choice_options.find(o => o.name === cand.option![0])?.zh ?? null : null;
    deltas.push({
      name: n.name, zh: n.zh, choiceOption: cand.option?.[0] ?? null, choiceOptionZh: optZh, minPoints: pts,
      dpsMult: dpsM, ehpMult: ehpM, physMaxMult: pmM, fireMaxMult: fmM,
      critChance: r1(best.critChance), critMultiplier: r2(best.critMultiplier), blockChance: r1(best.blockChance),
      spirit: Math.round(best.spirit), manaCost: r1(best.manaCost),
      tags: [...tags],
      unmodeledTags: flat ? tags.filter(t => UNMODELED_STRUCTURAL_TAGS.has(t)).map(t => ({ tag: t, label: DAY0_TAGS[t].label })) : [],
      inflationWarning: inflation,
    });
  }

  const refOf = (nm: string): NotableRef => {
    const n = notableByName.get(nm);
    const opt = bestChoice.get(nm)?.option ?? null;
    return { name: nm, zh: n?.zh ?? null, choiceOption: opt, choiceOptionZh: opt ? n?.choice_options.find(o => o.name === opt)?.zh ?? null : null };
  };

  const bestCombo = async (metric: 'dps' | 'ehp'): Promise<ComboProbeResult> => {
    // Log-multiplicative score per notable (inflated single-notable DPS capped at 1.55x).
    const scores = new Map<string, number>();
    for (const d of deltas) {
      const raw = metric === 'dps' ? (d.inflationWarning ? Math.min(d.dpsMult, 1.55) : d.dpsMult) : Math.max(d.ehpMult, d.fireMaxMult, d.physMaxMult);
      scores.set(d.name, Math.max(0, Math.log(Math.max(raw, 1))) + 1e-4);
    }
    const legal = enumerateLegalAscendancyPaths(tree, detail.name, { maxPoints: 8, notableScores: scores, topK: 6, requireMaximal: true });
    let nodeIds: number[];
    let names: string[] = [];
    let spent = 0;
    if (!legal.length) {
      nodeIds = [...new Set([startNode, ...freeEntry])].sort((a, b) => a - b);
    } else {
      // Among tied top paths (parallel entry bridges), prefer the bridges the per-notable probe chose.
      const top = legal[0]!.score;
      const tied = legal.filter(p => Math.abs(p.score - top) <= 1e-6);
      const key = (p: (typeof legal)[number]): number[] => [
        p.notableNames.reduce((s, nm) => { const b = bestChoice.get(nm); return s + (b ? p.nodeIds.filter(x => b.pathNodes.has(x)).length : 0); }, 0),
        p.notableNames.length,
        -p.pointsSpent,
      ];
      let best = tied[0]!;
      let bk = key(best);
      for (const p of tied.slice(1)) {
        const k = key(p);
        if (k[0]! > bk[0]! || (k[0] === bk[0] && (k[1]! > bk[1]! || (k[1] === bk[1] && k[2]! > bk[2]!)))) { best = p; bk = k; }
      }
      names = [...best.notableNames];
      const set = new Set(best.nodeIds);
      for (const nm of names) { const o = bestChoice.get(nm); if (o && o.optionNode !== null) set.add(o.optionNode); }
      nodeIds = [...set].sort((a, b) => a - b);
      spent = best.pointsSpent;
    }
    const st = await evalNodes(nodeIds, true, names);
    return {
      label: metric === 'dps' ? 'best8ptDps' : 'best8ptEhp',
      notables: names.map(refOf),
      nodeIds,
      pointsSpent: spent,
      dps: r1(st.dps), dpsMult: safeRatio(st.dps, base.dps),
      ehp: r1(st.ehp), ehpMult: safeRatio(st.ehp, base.ehp),
      physMaxHit: r1(st.physMaxHit), physMaxMult: safeRatio(st.physMaxHit, base.physMaxHit),
      fireMaxHit: r1(st.fireMaxHit), fireMaxMult: safeRatio(st.fireMaxHit, base.fireMaxHit),
      chaosMaxHit: r1(st.chaosMaxHit),
      critChance: r1(st.critChance), critMultiplier: r2(st.critMultiplier), blockChance: r1(st.blockChance),
      spirit: Math.round(st.spirit), manaCost: r1(st.manaCost),
    };
  };
  const [bestDps, bestEhp] = deltas.length ? await Promise.all([bestCombo('dps'), bestCombo('ehp')]) : [null, null];

  const smallText = detail.small_passives.flatMap(sp => sp.stats.map(s => s.toLowerCase())).join(' ');
  const fullText = [...notableText.values(), smallText].join(' ');
  const hc: HcTailRisk = {
    bestEhpMult: bestEhp?.ehpMult ?? 1,
    bestPhysMaxMult: bestEhp?.physMaxMult ?? 1,
    bestFireMaxMult: bestEhp?.fireMaxMult ?? 1,
    critImmuneAvailable: /no\s+extra\s+damage\s+from\s+critical|no\s+critical\s+damage\s+bonus/.test(fullText),
    bleedPoisonEsSafe: /cannot\s+change\s+while\s+you\s+have\s+energy\s+shield/.test(fullText),
    dotReductionAvailable: /take\s+\d+%\s+less\s+damage\b|unaffected\s+by\s+damaging\s+ailments/.test(fullText),
    slowImmuneAvailable: /unaffected\s+by\s+slows/.test(fullText),
    unluckyEnemyHitsAvailable: /damage\s+of\s+enemies.*unlucky|critical\s+hit\s+chance.*unlucky/.test(fullText),
    negativePassiveTax: /-\d+%\s+to\s+all\s+elemental\s+resistances|\d+%\s+reduced\s+spirit/.test(smallText),
    zeroSpiritTax: /you\s+have\s+no\s+spirit/.test(fullText),
    normalChestLock: fullText.includes('normal body armour'),
    manaSustainable: Boolean(base.manaSustainable),
  };

  return {
    version: DAY0_PROBE_VERSION,
    ascendancy: detail.name,
    ascendancyZh: detail.zh,
    className: detail.class_name,
    classZh: zhTwName(detail.class_name, ['class']),
    template,
    templateLabel: TEMPLATE_LABELS[template],
    skill,
    treeVersion: ver,
    baseline: { dps: r1(base.dps), ehp: r1(base.ehp), physMaxHit: r1(base.physMaxHit), fireMaxHit: r1(base.fireMaxHit), pobDps: base.pobDps !== undefined ? r1(base.pobDps) : null, skill: base.skill ?? null },
    best8ptDps: bestDps,
    best8ptEhp: bestEhp,
    hcTailRisk: hc,
    inflationWarnings,
    notableDeltas: deltas,
    synergy,
    evaluations,
    seconds: (Date.now() - t0) / 1000,
  };
}

export interface SuiteProgress { done: number; total: number; current?: string; probe?: AscendancyProbe; error?: string }

export interface SuiteOptions {
  evaluate: Evaluate;
  /** Default: every ascendancy of the tree. */
  ascendancies?: string[];
  templateOverride?: TemplateKind | 'auto';
  treeVersion?: string;
  bases?: LiveBases;
  /** Ascendancies probed at the same time (their evaluations share `evaluate`). Default 1. */
  concurrency?: number;
  /** Called after each ascendancy (finished or failed); `probe` is set when it finished. */
  onProgress?: (p: SuiteProgress) => void;
  signal?: AbortSignal;
}

export interface SuiteReport {
  treeVersion: string;
  probes: AscendancyProbe[];
  failed: Array<{ ascendancy: string; error: string }>;
}

/** Probe every (or the given) ascendancy. Results keep the input order. */
export async function runDay0Suite(opts: SuiteOptions): Promise<SuiteReport> {
  const tree = loadPassiveTree(opts.treeVersion);
  const targets = opts.ascendancies ?? listAscendancies(null, { blind: true, treeVersion: opts.treeVersion }).map(a => a.name);
  const bases = opts.bases ?? pickLiveBases();
  const results: Array<AscendancyProbe | null> = targets.map(() => null);
  const failed: SuiteReport['failed'] = [];
  let next = 0;
  let done = 0;
  const lane = async (): Promise<void> => {
    while (next < targets.length && !opts.signal?.aborted) {
      const i = next++;
      const name = targets[i]!;
      try {
        const probe = await probeAscendancy(name, { evaluate: opts.evaluate, templateOverride: opts.templateOverride, treeVersion: opts.treeVersion, bases, signal: opts.signal });
        results[i] = probe;
        done++;
        opts.onProgress?.({ done, total: targets.length, current: name, probe });
      } catch (e) {
        const error = (e as Error).message.split('\n')[0]!;
        if (opts.signal?.aborted) break;
        failed.push({ ascendancy: name, error });
        done++;
        opts.onProgress?.({ done, total: targets.length, current: name, error });
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(opts.concurrency ?? 1, targets.length)) }, () => lane()));
  return { treeVersion: tree.tree_version, probes: results.filter((p): p is AscendancyProbe => p !== null), failed };
}

/** Raw result of the worker's day0_eval command. */
export interface Day0EvalResult {
  dps: number; fullDps: number; combinedDps: number; ehp: number; life: number; energyShield: number;
  physMaxHit: number; fireMaxHit: number; coldMaxHit: number; lightningMaxHit: number; chaosMaxHit: number;
  critChance: number; critMultiplier: number; blockChance: number; spirit: number;
  manaCost: number; manaPerSecondCost: number; manaSustain: number; manaPool: number; totem: boolean;
  skill?: string; ascendancy?: string; ascendancyNodes?: number;
}

/** ProbeStats from a day0_eval result. Mana is sustainable when one cast is payable and regeneration
 * (plus leech, plus energy shield under Eldritch Battery) covers the per-second cost (totems: payable only). */
export function probeStatsFromEval(r: Day0EvalResult): ProbeStats {
  const payable = r.manaCost <= 0 || r.manaPool >= r.manaCost;
  return {
    dps: r.dps, ehp: r.ehp, physMaxHit: r.physMaxHit, fireMaxHit: r.fireMaxHit, chaosMaxHit: r.chaosMaxHit,
    critChance: r.critChance, critMultiplier: r.critMultiplier, blockChance: r.blockChance, spirit: r.spirit, manaCost: r.manaCost,
    manaSustainable: payable && (r.totem || r.manaPerSecondCost <= 0 || r.manaSustain >= r.manaPerSecondCost),
    pobDps: r.fullDps > 0 ? r.fullDps : r.combinedDps,
    skill: r.skill ?? null,
  };
}

export interface WorkerEvaluateOptions {
  /** Per-evaluation timeout (default 120 s). */
  timeoutMs?: number;
  /** Replace a worker that died (timeout kill / crash); without it the pool shrinks. */
  respawn?: () => Promise<PobWorker>;
}

/** Evaluate on one PoB worker or a pool: calls queue and each worker runs one at a time. */
export function makeWorkerEvaluate(workers: PobWorker | PobWorker[], opts: WorkerEvaluateOptions = {}): Evaluate {
  const idle: PobWorker[] = Array.isArray(workers) ? [...workers] : [workers];
  let alive = idle.length;
  const queue: Array<{ xml: string; resolve: (s: ProbeStats) => void; reject: (e: Error) => void }> = [];
  const pump = (): void => {
    while (idle.length && queue.length) {
      const w = idle.shift()!;
      const job = queue.shift()!;
      w.call<Day0EvalResult>('day0_eval', { xml: job.xml }, { timeoutMs: opts.timeoutMs ?? 120_000 })
        .then(r => job.resolve(probeStatsFromEval(r)), (e: Error) => job.reject(e))
        .finally(async () => {
          if (!w.exited) idle.push(w);
          else if (opts.respawn) {
            try { idle.push(await opts.respawn()); } catch { alive--; }
          } else alive--;
          if (!alive) for (const j of queue.splice(0)) j.reject(new Error('no PoB worker left'));
          pump();
        });
    }
  };
  return xml => new Promise<ProbeStats>((resolve, reject) => {
    if (!alive) { reject(new Error('no PoB worker left')); return; }
    queue.push({ xml, resolve, reject });
    pump();
  });
}
