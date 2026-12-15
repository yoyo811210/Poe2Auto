// Builds and updates the archetype library: composes every archetype template and every damage
// skill (skill baseline) with the PoB engine, in parallel workers, and saves after each result
// so an interrupted run continues where it stopped. On a new PoB version only the results whose
// dependencies changed are recomputed (see library.ts).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PobWorker } from './worker.ts';
import { gemRenameMap, migrateTemplate, type Migration } from './migration.ts';
import { affectedReason, depHash, diffFingerprints, referenceDrift, type FingerprintDiff, type Fingerprints, type ResultDeps } from './library.ts';

export interface ArchetypeSkill {
  gems: string[];
  main?: boolean;
  supports?: number;
  fullDps?: boolean;
  label?: string;
  /** Supports the build guide names (the rest of `supports` is picked by the engine). */
  fixedSupports?: string[];
}

export interface ArchetypeTemplate {
  id: string;
  name: { zh: string; en: string };
  class: string;
  ascendancy?: string | null;
  damage: 'spell' | 'attack' | 'minion';
  element?: string;
  defence?: string;
  weapon?: { type: string; subType?: string };
  offhand?: { type: string; subType?: string };
  tags?: string[];
  skills: ArchetypeSkill[];
  focus?: 'balanced' | 'dps' | 'defence';
  /** Uniques worn for their effect; they replace the standard rares in their slot. */
  uniques?: Array<{ name: string; slot?: string; why?: string }>;
  /** Passives allocated first, by name. */
  keystones?: string[];
  notables?: string[];
  notes?: { zh: string; en: string };
  sources?: string[];
}

/** Bump when compose() changes in a way that changes results (forces a recompute). */
export const COMPOSER_VERSION = 15; // 15: support gems looked up as supports (Unleash), Pathfinder guide names fixed (#337); 11: PoE2 1.0 data (PoB dev 65d40e4); 12: PoB dev 3a815eb (1.0 fixes), fixed supports listed, zh names; 13: tree polish restores node overrides (trees no longer cut off); 14: gems 1.0 made unobtainable are never picked

export interface ScenarioResult { dps: number; fullDps: boolean; ehp: number; life: number; es: number; pobDps?: number; steps?: Array<{ key: 'autoFull' | 'sustain' | 'rotation' | 'meta' | 'inex' | 'glory' | 'il' | 'apparition' | 'onKill'; delta: number }> }

export interface LibraryEntry {
  id: string;
  kind: 'archetype' | 'skill' | 'auto';
  name: { zh: string; en: string };
  template: ArchetypeTemplate;
  /** Search keywords (skill tags, elements, defences), see entryKeywords(). */
  keywords?: string[];
  templateHash: string;
  code: string;
  scenarios: Record<string, ScenarioResult>;
  stats: Record<string, number>;
  supports: Array<{ group: number; supports: string[] }>;
  gearFixes: string[];
  /** Uniques the composer equipped. */
  uniques?: string[];
  /** Spirit buffs the composer added. */
  buffs?: string[];
  /** Survival and playability checks (engine survivalChecks). */
  checks?: Array<Record<string, unknown>>;
  /** Special unique jewels the composer socketed (Split Personality, Megalomaniac…) and what each did. */
  jewels?: Array<Record<string, unknown>>;
  /** What the damage comes from: each support / passive / unique / buff and the share of DPS lost without it. */
  damageSources?: Array<{ kind: string; name: string; pct: number; id?: number }>;
  /** Capturable pet builds: which beast / spectre was used and the best few others. */
  pets?: Record<string, unknown>;
  /** Day-0 ascendancy combo that beat the composer's own pick (label from day0.json), if any. */
  ascendancyCombo?: { label: string; score: number };
  /** COMPOSER_VERSION that made this entry (older entries are recomputed). */
  composer?: number;
  warnings: string[];
  deps: ResultDeps;
  /** Numbers from reloading `code`, re-checked when PoB's calculation code changes. */
  ref?: Record<string, number>;
  /** depHash() of the game data when computed. */
  dataHash?: string;
  pobVersion: string;
  computedAt: string;
  seconds: number;
  error?: string;
}

export interface LibraryFile {
  version: 1;
  pobVersion: string;
  fingerprints: Fingerprints | null;
  updatedAt: string;
  entries: Record<string, LibraryEntry>;
}

export interface RunProgress {
  phase: 'start' | 'reference' | 'compose' | 'done';
  done: number;
  total: number;
  current?: string;
  message?: string;
}

export interface RunOptions {
  engineDir: string;
  srcDir?: string;
  /** library.json to read and update. */
  file: string;
  templates: ArchetypeTemplate[];
  /** Chinese gem names (zh-names.json "gems"): name.zh of generated skill/auto entries. Default: shared/zh-names.json when found. */
  zhGems?: Record<string, string>;
  /** PoE2 1.0 rename data (shared/migration-1.0.json): renamed gems in templates are mapped to their new names. */
  migration?: Migration | null;
  /** Also compose every damage skill (skill baseline). */
  skills?: boolean;
  /** Recompute everything. */
  force?: boolean;
  /** Only these ids. */
  only?: string[];
  workers?: number;
  /** Also compose every damage skill as a full auto build (tree and ascendancy). */
  autos?: boolean;
  /** Fewer support / tree steps (tests). */
  quick?: boolean;
  /** At most this many jobs (tests). */
  limit?: number;
  onProgress?: (p: RunProgress) => void;
  onLog?: (line: string) => void;
  signal?: AbortSignal;
  /** Day-0 probe results (day0.json): each ascendancy's best 8-point combos are tried on every build. */
  day0File?: string;
}

/** Candidate ascendancy combos from the Day-0 probe, per ascendancy name. */
export type AscCombos = Record<string, Array<{ label: string; nodeIds: number[] }>>;

export function readAscCombos(file: string | undefined): AscCombos {
  const out: AscCombos = {};
  if (!file) return out;
  try {
    const d = JSON.parse(fs.readFileSync(file, 'utf8')) as { probes?: unknown };
    const probes = (Array.isArray(d.probes) ? d.probes : Object.values(d.probes ?? {})) as Array<Record<string, any>>;
    for (const p of probes) {
      if (typeof p?.ascendancy !== 'string') continue;
      const list: AscCombos[string] = [];
      for (const label of ['best8ptDps', 'best8ptEhp']) {
        const ids = p[label]?.nodeIds;
        if (Array.isArray(ids) && ids.length && ids.every((n: unknown) => Number.isInteger(n))
          && !list.some(c => c.nodeIds.join() === ids.join())) list.push({ label, nodeIds: ids });
      }
      if (list.length) out[p.ascendancy] = list;
    }
  } catch { /* no Day-0 data: compose without it */ }
  return out;
}

export interface RunSummary {
  pobVersion: string;
  diff: FingerprintDiff;
  engineDrift: boolean;
  drift: ReturnType<typeof referenceDrift>;
  planned: Array<{ id: string; reason: string }>;
  composed: string[];
  failed: Array<{ id: string; error: string }>;
  kept: number;
  seconds: number;
}

const REF_KEYS = ['FullDPS', 'CombinedDPS', 'TotalEHP', 'Life', 'EnergyShield'];
const COMPOSE_TIMEOUT = 60 * 60_000;

export function readLibrary(file: string): LibraryFile {
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8')) as LibraryFile;
    if (data && data.version === 1 && data.entries) return data;
  } catch { /* missing or broken: start over */ }
  return { version: 1, pobVersion: '', fingerprints: null, updatedAt: '', entries: {} };
}

function writeLibrary(file: string, lib: LibraryFile): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(lib));
  // On Windows another program (a file watcher, an antivirus scan, the app reading it) can hold the
  // file for a moment: retry instead of losing a run of several hours (it stopped once at 301/941).
  for (let attempt = 0; ; attempt++) {
    try {
      fs.renameSync(tmp, file);
      return;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (attempt >= 20 || (code !== 'EPERM' && code !== 'EBUSY' && code !== 'EACCES')) throw err;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 250 * (attempt + 1));
    }
  }
}

/** Chinese gem names from the repository's shared/zh-names.json, when it is there. */
function defaultZhGems(): Record<string, string> {
  try {
    const file = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..', 'shared', 'zh-names.json');
    return (JSON.parse(fs.readFileSync(file, 'utf8')) as { gems?: Record<string, string> }).gems ?? {};
  } catch {
    return {};
  }
}

/** Stable hash of a template (key order independent). */
export function templateHash(t: unknown): string {
  const norm = (v: unknown): unknown =>
    Array.isArray(v) ? v.map(norm)
    : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v as object).sort().map(k => [k, norm((v as Record<string, unknown>)[k])]))
    : v;
  const s = JSON.stringify(norm(t));
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}

interface CatalogGem { name: string; gemType?: string; support: boolean; tags: string[]; weaponTypes?: string[]; skillTypes?: string[] }

const ELEMENTS = ['lightning', 'cold', 'fire', 'chaos', 'physical'];

/** A baseline template for one damage skill: standard gear, its weapon, five supports, no tree. */
export function skillTemplate(g: CatalogGem): ArchetypeTemplate | null {
  if (g.support || (g.gemType !== 'Spell' && g.gemType !== 'Attack')) return null;
  if (g.tags.includes('meta') || g.tags.includes('persistent') || g.tags.includes('minion')) return null;
  if (g.name.startsWith('[')) return null;
  // Pure curses are not damage builds; "{0}" names are unformatted templates (Soul Crystal: {0}).
  if (g.tags.includes('curse') || g.name.includes('{')) return null;
  const attack = g.gemType === 'Attack';
  const weapons = (g.weaponTypes ?? []).filter(w => w !== 'None');
  let weapon: ArchetypeTemplate['weapon'];
  if (attack) {
    if (!weapons.length) return null;
    const w = weapons.includes('Bow') ? 'Bow' : weapons[0];
    weapon = w === 'Staff' ? { type: 'Staff', subType: 'Warstaff' } : { type: w };
  } else {
    weapon = { type: 'Wand' };
  }
  const element = ELEMENTS.find(e => g.tags.includes(e)) ?? 'physical';
  return {
    id: `skill:${g.name}`,
    name: { zh: g.name, en: g.name },
    class: 'Witch',
    ascendancy: null,
    damage: attack ? 'attack' : 'spell',
    element,
    defence: 'Armour/Evasion',
    weapon,
    // PoE2 1.0 DualWieldOnly attacks (Dagger Stab…) cannot be used with one weapon: a second one of
    // the same type goes in the off hand.
    offhand: !attack ? { type: 'Focus' } : weapon?.type === 'Bow' ? { type: 'Quiver' }
      : (g.skillTypes ?? []).includes('DualWieldOnly') && weapon ? { type: weapon.type } : undefined,
    skills: [{ gems: [g.name], main: true, supports: 5 }],
  };
}

// Auto builds: every damage skill as a full build (tree and ascendancy), on the class and ascendancy
// that suit its weapon and element. Clearly labelled as engine-made, unlike the guide archetypes.
const AUTO_CLASS: Record<string, { cls: string; defence: string; pick: (el: string, tags: string[]) => string }> = {
  Wand: { cls: '', defence: 'Energy Shield', pick: () => '' },
  Bow: { cls: 'Ranger', defence: 'Evasion', pick: el => (el === 'chaos' || el === 'physical' ? 'Pathfinder' : 'Deadeye') },
  Crossbow: { cls: 'Mercenary', defence: 'Armour/Evasion', pick: (el, tags) => (tags.includes('grenade') ? 'Tactician' : el === 'fire' || el === 'physical' ? 'Witchhunter' : 'Gemling Legionnaire') },
  Spear: { cls: 'Huntress', defence: 'Evasion', pick: el => (el === 'chaos' || el === 'physical' ? 'Ritualist' : 'Amazon') },
  Staff: { cls: 'Monk', defence: 'Evasion/Energy Shield', pick: el => (el === 'cold' || el === 'lightning' ? 'Invoker' : el === 'chaos' ? 'Acolyte of Chayula' : 'Martial Artist') },
  Claw: { cls: 'Monk', defence: 'Evasion/Energy Shield', pick: el => (el === 'chaos' ? 'Acolyte of Chayula' : 'Martial Artist') },
  'One Hand Mace': { cls: 'Warrior', defence: 'Armour', pick: (el, tags) => (tags.includes('totem') ? 'Warbringer' : el === 'fire' ? 'Smith of Kitava' : 'Titan') },
  'Two Hand Mace': { cls: 'Warrior', defence: 'Armour', pick: (el, tags) => (tags.includes('totem') ? 'Warbringer' : el === 'fire' ? 'Smith of Kitava' : 'Titan') },
  Talisman: { cls: 'Druid', defence: 'Armour/Energy Shield', pick: el => (el === 'lightning' || el === 'fire' ? 'Shaman' : 'Oracle') },
  // PoE2 1.0 classes. No element rule: the first ascendancy in the 1.0 tree is built and the other one
  // is the alt build (attackAlt), so the library compares both. Defence follows the class's base
  // attributes in the tree (Duelist Str/Dex, Shadow Dex/Int), like Mercenary and Monk above.
  'One Hand Sword': { cls: 'Duelist', defence: 'Armour/Evasion', pick: () => 'Master at Arms' },
  'Two Hand Sword': { cls: 'Duelist', defence: 'Armour/Evasion', pick: () => 'Master at Arms' },
  Dagger: { cls: 'Shadow', defence: 'Evasion/Energy Shield', pick: () => 'Assassin' },
};
const SPELL_ASC: Record<string, [string, string]> = {
  fire: ['Witch', 'Infernalist'], chaos: ['Witch', 'Lich'], physical: ['Witch', 'Blood Mage'],
  cold: ['Sorceress', 'Chronomancer'], lightning: ['Sorceress', 'Stormweaver'],
};

// Second ascendancy per skill: the same build on another ascendancy (its notables may suit the skill
// better), so every ascendancy has builds to compare.
const SPELL_ALT: Record<string, [string, string]> = {
  fire: ['Sorceress', 'Disciple of Varashta'], cold: ['Sorceress', 'Stormweaver'], lightning: ['Monk', 'Invoker'],
  chaos: ['Witch', 'Abyssal Lich'], physical: ['Witch', 'Abyssal Lich'],
};
const CLASS_OF: Record<string, string> = {
  Deadeye: 'Ranger', Pathfinder: 'Ranger', 'Gemling Legionnaire': 'Mercenary', Witchhunter: 'Mercenary', Tactician: 'Mercenary',
  'Spirit Walker': 'Huntress', Amazon: 'Huntress', Ritualist: 'Huntress', Invoker: 'Monk', 'Martial Artist': 'Monk', 'Acolyte of Chayula': 'Monk',
  Titan: 'Warrior', 'Smith of Kitava': 'Warrior', Warbringer: 'Warrior', Shaman: 'Druid', Oracle: 'Druid',
  'Master at Arms': 'Duelist', Knight: 'Duelist', Assassin: 'Shadow', Infiltrator: 'Shadow',
};
function attackAlt(weapon: string, primary: string): string | null {
  switch (weapon) {
    case 'Bow': return primary === 'Deadeye' ? 'Pathfinder' : 'Deadeye';
    case 'Crossbow': return primary === 'Gemling Legionnaire' ? 'Witchhunter' : 'Gemling Legionnaire';
    case 'Spear': return 'Spirit Walker';
    case 'Staff': return primary === 'Invoker' ? 'Martial Artist' : 'Invoker';
    case 'Claw': return primary === 'Martial Artist' ? 'Acolyte of Chayula' : 'Martial Artist';
    case 'One Hand Mace': case 'Two Hand Mace': return primary === 'Titan' ? 'Smith of Kitava' : 'Titan';
    case 'Talisman': return primary === 'Shaman' ? 'Oracle' : 'Shaman';
    case 'One Hand Sword': case 'Two Hand Sword': return primary === 'Master at Arms' ? 'Knight' : 'Master at Arms';
    case 'Dagger': return primary === 'Assassin' ? 'Infiltrator' : 'Assassin';
    default: return null;
  }
}

/** Minion skills as full builds (Witch: Infernalist for fire minions, Lich for the rest). */
// Summon Spectre / Tamed Companion are built too: the composer binds the strongest monster / beast
// and lists the best few (`pets`). Tame Beast itself only captures (its companion form is built).
// Manifest Weapon (Smith of Kitava) copies the main-hand melee martial weapon as its companion.
const TREE_MINION: Record<string, { cls: string; asc: string; defence: string; weapon: NonNullable<ArchetypeTemplate['weapon']> }> = {
  'Manifest Weapon': { cls: 'Warrior', asc: 'Smith of Kitava', defence: 'Armour', weapon: { type: 'Two Hand Mace' } },
};
const MINION_SKIP = new Set(['Rhoa Mount', 'Spirit Vessel', 'Tame Beast', 'Skeletal Cleric']);
function minionTemplate(g: CatalogGem, alt: boolean): ArchetypeTemplate | null {
  if (g.support || g.gemType !== 'Minion' || !g.tags.includes('persistent') || g.tags.includes('meta') || MINION_SKIP.has(g.name) || g.name.startsWith('[')) return null;
  const element = ELEMENTS.find(e => g.tags.includes(e)) ?? 'physical';
  // Ascendancy-granted minions need that ascendancy (and its weapon), not the Witch default.
  const own = TREE_MINION[g.name];
  if (own) {
    if (alt) return null;
    return {
      id: `auto:${g.name}`, name: { zh: g.name, en: g.name }, class: own.cls, ascendancy: own.asc, damage: 'minion', element,
      defence: own.defence, weapon: own.weapon, tags: ['minion', 'companion'], skills: [{ gems: [g.name], main: true, supports: 4 }], focus: 'balanced',
    };
  }
  const primary = element === 'fire' ? 'Infernalist' : 'Lich';
  const asc = alt ? (primary === 'Infernalist' ? 'Lich' : 'Infernalist') : primary;
  return {
    id: alt ? `auto:${g.name}@${asc}` : `auto:${g.name}`,
    name: { zh: g.name, en: g.name },
    class: 'Witch',
    ascendancy: asc,
    damage: 'minion',
    element,
    defence: 'Energy Shield',
    weapon: { type: 'Sceptre' },
    offhand: { type: 'Focus' },
    tags: ['minion', ...(g.tags.includes('companion') ? ['companion'] : [])],
    skills: [{ gems: [g.name], main: true, supports: 4 }],
    focus: 'balanced',
  };
}

/** The auto build of a damage skill; `alt`: the same skill on its second ascendancy. */
export function autoTemplate(g: CatalogGem, alt = false): ArchetypeTemplate | null {
  const minion = minionTemplate(g, alt);
  if (minion) return minion;
  const base = skillTemplate(g);
  if (!base || !base.weapon) return null;
  const el = base.element ?? 'physical';
  let cls: string, asc: string, defence: string;
  if (base.damage === 'spell') {
    [cls, asc] = (alt ? SPELL_ALT[el] : SPELL_ASC[el]) ?? (alt ? SPELL_ALT.physical : SPELL_ASC.physical);
    defence = 'Energy Shield';
  } else {
    const rule = AUTO_CLASS[base.weapon.type];
    if (!rule || !rule.cls) return null;
    cls = rule.cls;
    asc = rule.pick(el, g.tags);
    defence = rule.defence;
    if (alt) {
      const a = attackAlt(base.weapon.type, asc);
      if (!a) return null;
      asc = a;
      cls = CLASS_OF[a] ?? cls;
    }
  }
  const tags = [base.damage, ...['projectile', 'melee', 'totem', 'trigger', 'curse', 'shapeshift'].filter(x => g.tags.includes(x))];
  return {
    ...base,
    id: alt ? `auto:${g.name}@${asc}` : `auto:${g.name}`,
    class: cls,
    ascendancy: asc,
    defence,
    tags,
    focus: 'balanced',
  };
}

/** Gem tags worth searching by (the rest are internal: grants_active_skill, repeatable…). */
const KEYWORD_TAGS = new Set(['spell', 'attack', 'minion', 'companion', 'warcry', 'mark', 'herald', 'banner', 'projectile', 'melee', 'area', 'slam', 'strike', 'totem', 'trigger', 'channelling', 'nova',
  'chaining', 'grenade', 'curse', 'shapeshift', 'duration', 'orb', 'storm', 'remnant', 'plant', 'bear', 'wolf', 'wyvern', 'detonator', 'hazard', 'ammunition',
  'fire', 'cold', 'lightning', 'chaos', 'physical']);

/** Search keywords of a library entry: its skills' gem tags, element, damage kind, defences, weapon. */
export function entryKeywords(e: Pick<LibraryEntry, 'template' | 'stats'>, gemTags: Map<string, string[]>): string[] {
  const t = e.template;
  const out = new Set<string>([t.damage, ...(t.tags ?? [])]);
  if (t.element) out.add(t.element);
  t.skills.forEach((s, i) => {
    for (const g of s.gems) for (const tag of gemTags.get(g) ?? []) {
      // Element tags count for the main skills only (a utility skill's element is not the build's).
      if (KEYWORD_TAGS.has(tag) && (i === 0 || s.main || !ELEMENTS.includes(tag))) out.add(tag);
    }
  });
  if (out.has('coc')) out.add('trigger');
  // Damage kinds from the numbers: ailments / damage over time doing a real share of the damage.
  const st = e.stats ?? {};
  const hit = Math.max(st.CombinedDPS ?? 0, 1);
  if ((st.PoisonDPS ?? 0) >= hit * 0.2) out.add('poison');
  if ((st.BleedDPS ?? 0) >= hit * 0.2) out.add('bleed');
  if ((st.IgniteDPS ?? 0) >= hit * 0.2) out.add('ignite');
  if ((st.DotDPS ?? 0) >= hit * 0.3 || out.has('poison') || out.has('bleed') || out.has('ignite')) out.add('dot');
  if ((st.CritChance ?? 0) >= 40) out.add('crit');
  if (t.damage === 'minion') out.add('minion');
  // Defences from the build's own numbers: a big pool of either counts (hybrids get both).
  const life = e.stats?.Life ?? 0, es = e.stats?.EnergyShield ?? 0;
  if (es >= life * 0.6) out.add('es');
  if (life >= es * 0.6) out.add('life');
  const def = (t.defence ?? '').toLowerCase();
  if (def.includes('armour')) out.add('armour');
  if (def.includes('evasion')) out.add('evasion');
  const w = t.weapon?.type;
  if (w === 'Bow') out.add('bow');
  if (w === 'Crossbow') out.add('crossbow');
  if (w === 'Spear') out.add('spear');
  if (w === 'Staff' && t.damage === 'attack') out.add('quarterstaff');
  if (w === 'Staff' && t.damage !== 'attack') out.add('staff');
  if (w?.includes('Mace')) out.add('mace');
  // PoE2 1.0 weapons (Duelist swords, Shadow daggers) and the rest of the caster / claw weapons.
  if (w?.includes('Sword')) out.add('sword');
  if (w === 'Dagger') out.add('dagger');
  if (w === 'Claw') out.add('claw');
  if (w === 'Wand') out.add('wand');
  if (w === 'Sceptre') out.add('sceptre');
  if (w === 'Talisman') out.add('talisman');
  return [...out];
}

export async function runLibrary(opts: RunOptions): Promise<RunSummary> {
  const t0 = Date.now();
  const progress = (p: RunProgress) => opts.onProgress?.(p);
  const lib = readLibrary(opts.file);
  const ascCombos = readAscCombos(opts.day0File);
  const size = Math.max(1, opts.workers ?? Math.min(6, Math.max(1, os.cpus().length - 2)));
  const workers: PobWorker[] = [];
  const spawn = () => new PobWorker({ engineDir: opts.engineDir, srcDir: opts.srcDir, timeoutMs: COMPOSE_TIMEOUT, onLog: opts.onLog });
  const failed: Array<{ id: string; error: string }> = [];
  const composed: string[] = [];
  try {
    progress({ phase: 'start', done: 0, total: 0, message: 'starting engine' });
    workers.push(spawn());
    await workers[0].ready;
    const fp = await workers[0].call<Fingerprints>('fingerprints');
    const diff = diffFingerprints(lib.fingerprints, fp);

    // Reference check: reload stored builds; if the numbers moved, PoB's calculation changed.
    let drift: ReturnType<typeof referenceDrift> = [];
    const stored = Object.values(lib.entries).filter(e => e.ref && e.code && !e.error);
    if (diff.engine && stored.length && !opts.force) {
      const refs = stored.filter(e => e.kind === 'archetype').slice(0, 12);
      const before: Record<string, Record<string, number>> = {};
      const after: Record<string, Record<string, number>> = {};
      let i = 0;
      for (const e of refs) {
        progress({ phase: 'reference', done: i++, total: refs.length, current: e.id });
        before[e.id] = e.ref!;
        try {
          after[e.id] = (await workers[0].call<{ stats: Record<string, number> }>('load_code', { code: e.code, keys: REF_KEYS })).stats;
        } catch { /* a build that no longer loads counts as drift below */ after[e.id] = {}; }
      }
      drift = referenceDrift(before, after);
      for (const e of refs) if (!Object.keys(after[e.id]).length) drift.push({ build: e.id, key: 'load', before: 1, after: 0, pct: -100 });
    }
    const engineDrift = drift.length > 0;

    // Jobs: templates and (optionally) one per damage skill.
    const cat = await workers[0].call<{ gems: CatalogGem[] }>('catalog');
    const renames = gemRenameMap(opts.migration);
    const knownGems = new Set(cat.gems.map(g => g.name));
    const templates: ArchetypeTemplate[] = opts.templates.map(t => {
      const m = migrateTemplate(t, renames, knownGems);
      for (const r of m.renamed) opts.onLog?.(`template ${t.id}: gem "${r.from}" renamed to "${r.to}" (PoE2 1.0)`);
      return m.template;
    });
    const gemTags = new Map(cat.gems.map(g => [g.name, g.tags] as [string, string[]]));
    const zhGems = opts.zhGems ?? defaultZhGems();
    const seen = new Set<string>();
    for (const g of cat.gems) {
      // Second ascendancy only for skills whose first build does damage (not curses / buffs).
      const first = lib.entries[`auto:${g.name}`];
      const useful = !first || first.error || (first.scenarios?.boss?.dps ?? 0) > 0 || (first.scenarios?.mapping?.dps ?? 0) > 0;
      const made = [opts.skills ? skillTemplate(g) : null, opts.autos ? autoTemplate(g) : null, opts.autos && useful ? autoTemplate(g, true) : null];
      for (const t of made) if (t && !seen.has(t.id)) {
        const zh = zhGems[g.name];
        if (zh) t.name = { ...t.name, zh };
        seen.add(t.id);
        templates.push(t);
      }
    }
    const wanted = opts.only ? templates.filter(t => opts.only!.includes(t.id)) : templates;
    const plan: Array<{ id: string; reason: string }> = [];
    for (const t of wanted) {
      const e = lib.entries[t.id];
      const hash = templateHash(t);
      if (opts.force) plan.push({ id: t.id, reason: 'force' });
      else if (!e) plan.push({ id: t.id, reason: 'new' });
      // A failure is retried once the data, engine, template or composer changed (it carries the
      // dataHash of the run that failed); older failures without one are retried as before.
      else if (e.error && !e.dataHash) plan.push({ id: t.id, reason: 'retry' });
      else if (e.templateHash !== hash) plan.push({ id: t.id, reason: 'template' });
      else if ((e.composer ?? 1) < COMPOSER_VERSION) plan.push({ id: t.id, reason: 'composer' });
      else if (engineDrift) plan.push({ id: t.id, reason: 'engine' });
      else if (e.dataHash !== depHash(fp, e.deps)) plan.push({ id: t.id, reason: affectedReason(e.deps, diff) ?? 'data' });
    }
    // Drop entries whose template no longer exists.
    const ids = new Set(templates.map(t => t.id));
    if (!opts.only) for (const id of Object.keys(lib.entries)) if (!ids.has(id)) delete lib.entries[id];

    const jobs = (opts.limit ? plan.slice(0, opts.limit) : plan).map(p => templates.find(t => t.id === p.id)!);
    // Archetypes first: they matter most and take longest.
    const order = (id: string) => (id.startsWith('skill:') ? 2 : id.startsWith('auto:') ? 1 : 0);
    jobs.sort((a, b) => order(a.id) - order(b.id));
    lib.pobVersion = fp.pobVersion;
    let done = 0;
    const total = jobs.length;
    progress({ phase: 'compose', done, total });

    while (workers.length < Math.min(size, Math.max(1, total))) workers.push(spawn());
    await Promise.all(workers.map(w => w.ready));

    // On a busy machine a new worker can take longer than its start time-out: try again instead of letting
    // one slow start end a run of several hours (it stopped once at 57/918).
    const respawn = async () => {
      for (let attempt = 1; ; attempt++) {
        const fresh = spawn();
        workers.push(fresh);
        try {
          await fresh.ready;
          return fresh;
        } catch (err) {
          fresh.kill();
          if (attempt >= 5) throw err;
          opts.onLog?.(`worker did not start (attempt ${attempt}), retrying`);
        }
      }
    };
    let next = 0;
    const worker = async (w: PobWorker) => {
      while (next < jobs.length && !opts.signal?.aborted) {
        const t = jobs[next++];
        progress({ phase: 'compose', done, total, current: t.id });
        const started = Date.now();
        try {
          if (w.exited) w = await respawn();
          const isSkill = t.id.startsWith('skill:');
          const res = await w.call<Omit<LibraryEntry, 'kind' | 'name' | 'template' | 'templateHash' | 'pobVersion' | 'computedAt' | 'ref'>>('compose', {
            template: t,
            quick: opts.quick === true,
            ...(isSkill ? { points: 0, ascendancyPoints: 0, noJewels: true } : {}),
            ...(!isSkill && t.ascendancy && ascCombos[t.ascendancy] ? { ascCombos: ascCombos[t.ascendancy] } : {}),
          });
          const ref = (await w.call<{ stats: Record<string, number> }>('load_code', { code: res.code, keys: REF_KEYS })).stats;
          lib.entries[t.id] = {
            ...res,
            keywords: entryKeywords({ template: t, stats: res.stats }, gemTags),
            composer: COMPOSER_VERSION,
            id: t.id,
            kind: isSkill ? 'skill' : t.id.startsWith('auto:') ? 'auto' : 'archetype',
            name: t.name,
            template: t,
            templateHash: templateHash(t),
            ref,
            dataHash: depHash(fp, res.deps),
            pobVersion: fp.pobVersion,
            computedAt: new Date().toISOString(),
          };
          composed.push(t.id);
        } catch (err) {
          const msg = (err as Error).message.split('\n')[0];
          failed.push({ id: t.id, error: msg });
          const deps = { gems: t.skills.flatMap(s => s.gems) };
          lib.entries[t.id] = {
            id: t.id, kind: t.id.startsWith('skill:') ? 'skill' : t.id.startsWith('auto:') ? 'auto' : 'archetype', name: t.name, template: t, templateHash: templateHash(t),
            code: '', scenarios: {}, stats: {}, supports: [], gearFixes: [], warnings: [], deps,
            // A crash or time-out of the worker says nothing about the build: retry it next run. Only a
            // failure of the build itself is kept until the data changes.
            ...(/PoB worker (exited|timed out|did not start)|worker exited|timed out/i.test(msg) ? {} : { composer: COMPOSER_VERSION, dataHash: depHash(fp, deps) }),
            pobVersion: fp.pobVersion, computedAt: new Date().toISOString(), seconds: (Date.now() - started) / 1000, error: msg,
          };
          if (w.exited) {
            try { w = await respawn(); } catch { break; } // no worker could start: leave the rest for the next run
          }
        }
        done++;
        // Fingerprints are only stored once everything planned is done, so an interrupted run
        // still knows what is left.
        lib.updatedAt = new Date().toISOString();
        writeLibrary(opts.file, lib);
        progress({ phase: 'compose', done, total, current: t.id });
      }
    };
    await Promise.all(workers.map(w => worker(w)));
    // Keywords of every entry follow the current gem data (cheap; older entries get them too).
    for (const e of Object.values(lib.entries)) if (!e.error) e.keywords = entryKeywords(e, gemTags);
    if (!opts.signal?.aborted && done === total && (!opts.limit || plan.length <= opts.limit)) lib.fingerprints = fp;
    lib.updatedAt = new Date().toISOString();
    writeLibrary(opts.file, lib);
    progress({ phase: 'done', done, total });
    return {
      pobVersion: fp.pobVersion, diff, engineDrift, drift, planned: plan, composed, failed,
      kept: wanted.length - plan.length, seconds: (Date.now() - t0) / 1000,
    };
  } finally {
    await Promise.all(workers.map(w => w.close().catch(() => {})));
  }
}
