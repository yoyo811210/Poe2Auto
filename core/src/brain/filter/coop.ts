// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
// Build-aware (and co-op party) filter context from PoB data (poe2brain filters/coop.py).

import { json, rows } from '../db.ts';
import { getFilterGamedataIndex, toFilterClass } from './grammar.ts';
import type { FilterGamedataIndex } from './grammar.ts';
import { dedup } from './types.ts';
import type { BuildFilterContext } from './types.ts';

export const WEAPON_FILTER_CLASSES: ReadonlySet<string> = new Set([
  'Bows', 'Claws', 'Crossbows', 'Daggers', 'Flails', 'One Hand Axes', 'One Hand Maces', 'One Hand Swords',
  'Quarterstaves', 'Sceptres', 'Spears', 'Staves', 'Talismans', 'Two Hand Axes', 'Two Hand Maces', 'Two Hand Swords', 'Wands',
]);
export const OFFHAND_FILTER_CLASSES: ReadonlySet<string> = new Set(['Bucklers', 'Foci', 'Quivers', 'Shields']);
export const ARMOUR_FILTER_CLASSES: readonly string[] = ['Body Armours', 'Helmets', 'Gloves', 'Boots'];
const SKILL_IMPLICIT_WEAPON_CLASSES: ReadonlySet<string> = new Set(['Sceptres', 'Wands', 'Staves']);

/**
 * Plain PoB inputs for build-aware highlights. Everything is optional; missing defences/resists fall
 * back to class-based guesses exactly like poe2brain's XML path (resists default to 0 = uncapped).
 */
export type PobFilterInput = {
  className?: string | null;
  ascendancyName?: string | null;
  level?: number;
  mainSkill?: string | null;
  /** Base type names of the equipped items (weapons, off-hand, armour, jewellery), e.g. "Slicing Quarterstaff". */
  equippedBases?: readonly string[];
  /** PoB PlayerStat totals. */
  armour?: number;
  evasion?: number;
  energyShield?: number;
  fireResist?: number;
  coldResist?: number;
  lightningResist?: number;
  chaosResist?: number;
};

export function emptyBuildFilterContext(): BuildFilterContext {
  return {
    className: null, ascendancyName: null, level: 1, mainSkill: null, weaponFilterClasses: [], offhandFilterClasses: [],
    preferredArmourTags: [], uncappedResists: [], equippedBases: [], partyMembers: [],
  };
}

/** Merge several builds into one shared co-op / multi-build party context. */
export function mergeBuildFilterContexts(contexts: ReadonlyArray<BuildFilterContext | null | undefined>): BuildFilterContext {
  const valid = contexts.filter((c): c is BuildFilterContext => c != null);
  if (!valid.length) throw new Error('mergeBuildFilterContexts requires at least one BuildFilterContext.');
  if (valid.length === 1) {
    const single = structuredClone(valid[0]!);
    if (!single.partyMembers.length) {
      const ident = single.ascendancyName || single.className;
      if (ident) single.partyMembers = [single.mainSkill ? `${ident} (${single.mainSkill})` : ident];
    }
    return single;
  }
  const classes = dedup(valid.map(c => c.className ?? ''));
  const ascs = dedup(valid.map(c => c.ascendancyName || c.className || ''));
  const skills = dedup(valid.map(c => c.mainSkill ?? ''));
  const members: string[] = [];
  for (const c of valid) {
    if (c.partyMembers.length) {
      for (const m of c.partyMembers) if (!members.includes(m)) members.push(m);
    } else {
      const ident = c.ascendancyName || c.className || 'Build';
      const lbl = c.mainSkill ? `${ident} (${c.mainSkill})` : ident;
      if (!members.includes(lbl)) members.push(lbl);
    }
  }
  return {
    className: classes.length ? classes.join(' + ') : null,
    ascendancyName: ascs.length ? ascs.join(' + ') : null,
    level: Math.max(...valid.map(c => c.level)),
    mainSkill: skills.length ? skills.join(' + ') : null,
    weaponFilterClasses: dedup(valid.flatMap(c => c.weaponFilterClasses)),
    offhandFilterClasses: dedup(valid.flatMap(c => c.offhandFilterClasses)),
    preferredArmourTags: dedup(valid.flatMap(c => c.preferredArmourTags)),
    uncappedResists: dedup(valid.flatMap(c => c.uncappedResists)),
    equippedBases: dedup(valid.flatMap(c => c.equippedBases)),
    partyMembers: members,
  };
}

const has = (low: string, keys: readonly string[]) => keys.some(k => low.includes(k));

export function inferClassWeaponAndOffhandDefaults(hint: string): [string[], string[]] {
  const low = hint.toLowerCase();
  if (has(low, ['ranger', 'deadeye', 'pathfinder', 'arrow', 'bow'])) return [['Bows'], ['Quivers']];
  if (has(low, ['monk', 'martial artist', 'invoker', 'acolyte', 'chayula', 'quarterstaff', 'flurry', 'bell'])) return [['Quarterstaves'], []];
  if (has(low, ['mercenary', 'witchhunter', 'gemling', 'tactician', 'crossbow', 'grenade', 'bolt'])) return [['Crossbows'], []];
  if (has(low, ['warrior', 'titan', 'warbringer', 'smith', 'kitava', 'slam', 'mace'])) return [['Two Hand Maces', 'One Hand Maces'], ['Shields']];
  if (has(low, ['huntress', 'amazon', 'spirit walker', 'ritualist', 'spear', 'companion'])) return [['Spears'], ['Bucklers']];
  if (has(low, ['druid', 'shaman', 'oracle', 'talisman'])) return [['Talismans', 'Staves'], []];
  return [['Wands', 'Sceptres', 'Staves'], ['Foci']];
}

export function inferClassArmourTags(hint: string): string[] {
  const low = hint.toLowerCase();
  if (has(low, ['huntress', 'amazon', 'spirit walker', 'ritualist', 'ranger', 'deadeye', 'pathfinder'])) return ['dex_armour', 'dex_int_armour'];
  if (has(low, ['monk', 'martial artist', 'invoker', 'acolyte', 'chayula'])) return ['dex_int_armour', 'dex_armour'];
  if (has(low, ['mercenary', 'witchhunter', 'gemling', 'tactician'])) return ['str_dex_armour', 'dex_armour', 'str_armour'];
  if (has(low, ['warrior', 'titan', 'warbringer', 'smith', 'kitava'])) return ['str_armour', 'str_dex_armour'];
  if (has(low, ['druid', 'shaman', 'oracle'])) return ['str_int_armour', 'int_armour'];
  if (has(low, ['witch', 'infernalist', 'lich', 'blood mage', 'sorceress', 'stormweaver', 'chronomancer', 'varashta'])) return ['int_armour'];
  return ['int_armour', 'dex_armour', 'str_armour'];
}

let liveBaseClass: Map<string, string> | undefined;
function liveBaseToItemClass(): Map<string, string> {
  liveBaseClass ??= new Map(rows<{ name: string; item_class: string }>('SELECT name, item_class FROM base_items WHERE is_live_poe2 = 1').map(r => [r.name, r.item_class]));
  return liveBaseClass;
}

/** Turn plain PoB data into a BuildFilterContext (poe2brain _build_filter_context_from_parts). */
export function buildFilterContextFromPob(input: PobFilterInput, index: FilterGamedataIndex = getFilterGamedataIndex()): BuildFilterContext {
  const equipped: string[] = [];
  const weapons: string[] = [];
  const offhands: string[] = [];
  const baseToIc = liveBaseToItemClass();
  for (const raw of input.equippedBases ?? []) {
    const b = String(raw ?? '').trim();
    if (!b || b === 'Unknown') continue;
    if (!equipped.includes(b)) equipped.push(b);
    let fc = toFilterClass(baseToIc.get(b) ?? '', index);
    if (!fc && index.basetypeToClasses.has(b)) fc = [...index.basetypeToClasses.get(b)!][0] ?? null;
    if (fc && WEAPON_FILTER_CLASSES.has(fc) && !weapons.includes(fc)) weapons.push(fc);
    else if (fc && OFFHAND_FILTER_CLASSES.has(fc) && !offhands.includes(fc)) offhands.push(fc);
  }

  const className = input.className && input.className !== 'Unknown' ? input.className : null;
  const asc = input.ascendancyName || null;
  const skill = input.mainSkill || null;
  const hint = `${className ?? ''} ${asc ?? ''} ${skill ?? ''}`;

  if (!weapons.length) {
    const [dw, doff] = inferClassWeaponAndOffhandDefaults(hint);
    for (const w of dw) if (!weapons.includes(w)) weapons.push(w);
    for (const o of doff) if (!offhands.includes(o)) offhands.push(o);
  } else if (!offhands.length) {
    if (weapons.includes('Spears')) offhands.push('Bucklers');
    else if (weapons.includes('Bows')) offhands.push('Quivers');
    else if (weapons.some(w => w === 'Wands' || w === 'Sceptres')
      && !weapons.some(w => ['Spears', 'Bows', 'Crossbows', 'Quarterstaves', 'Talismans', 'Two Hand Maces'].includes(w))) offhands.push('Foci');
    else if (weapons.some(w => w === 'One Hand Maces' || w === 'Flails') && !weapons.includes('Two Hand Maces')) offhands.push('Shields');
  }

  const ar = Number(input.armour ?? 0) || 0;
  const ev = Number(input.evasion ?? 0) || 0;
  const es = Number(input.energyShield ?? 0) || 0;
  let tags: string[];
  if (es >= 400 && ev >= 600) tags = ['dex_int_armour', 'int_armour', 'dex_armour'];
  else if (es >= 400 && ar >= 600) tags = ['str_int_armour', 'int_armour', 'str_armour'];
  else if (ar >= 600 && ev >= 600) tags = ['str_dex_armour', 'str_armour', 'dex_armour'];
  else if (es >= Math.max(ar, ev, 150)) tags = ['int_armour'];
  else if (ev >= Math.max(ar, 150)) tags = ['dex_armour'];
  else if (ar >= 150) tags = ['str_armour'];
  else tags = inferClassArmourTags(hint);

  const uncapped: string[] = [];
  if ((input.fireResist ?? 0) < 75) uncapped.push('fire');
  if ((input.coldResist ?? 0) < 75) uncapped.push('cold');
  if ((input.lightningResist ?? 0) < 75) uncapped.push('lightning');
  if ((input.chaosResist ?? 0) < 40) uncapped.push('chaos');

  const ident = asc || className;
  return {
    className,
    ascendancyName: asc,
    level: Math.trunc(input.level ?? 1),
    mainSkill: skill,
    weaponFilterClasses: weapons,
    offhandFilterClasses: offhands,
    preferredArmourTags: tags,
    uncappedResists: uncapped,
    equippedBases: equipped,
    partyMembers: ident ? [skill ? `${ident} (${skill})` : ident] : [],
  };
}

type BaseRow = { name: string | null; item_class: string; drop_level: number | null; tags_json: string | null };
let baseRows: BaseRow[] | undefined;

const isRuneforged = (n: string) => n.startsWith('Runeforged ') || n.startsWith('Runemastered ');
const byDlThenName = (a: [string, number], b: [string, number]) => (b[1] - a[1]) || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);

/** Balanced `[topWeaponAndOffhandBases, topArmourBases]` for a build (poe2brain _query_top_bases_for_context). */
export function queryTopBasesForContext(ctx: BuildFilterContext, index: FilterGamedataIndex = getFilterGamedataIndex()): [string[], string[]] {
  const orderedWeaponFcs = dedup([...ctx.weaponFilterClasses, ...ctx.offhandFilterClasses]);
  const targetWeaponFcs = new Set(orderedWeaponFcs);
  const orderedTags = dedup(ctx.preferredArmourTags);
  const weaponsByFc = new Map<string, Map<string, number>>(orderedWeaponFcs.map(fc => [fc, new Map()]));
  const armoursBySlotTag = new Map<string, Map<string, number>>();

  baseRows ??= rows<BaseRow>('SELECT name, item_class, drop_level, tags_json FROM base_items WHERE is_live_poe2 = 1');
  for (const r of baseRows) {
    const name = r.name;
    if (!name || index.dormantOrRemovedBasetypes.has(name) || isRuneforged(name)) continue;
    const fc = toFilterClass(r.item_class, index);
    if (!fc) continue;
    const dl = Math.trunc(r.drop_level || 1);
    if (targetWeaponFcs.has(fc)) {
      const m = weaponsByFc.get(fc)!;
      if (dl > (m.get(name) ?? -1)) m.set(name, dl);
    } else if (ARMOUR_FILTER_CLASSES.includes(fc) && dl >= 60) {
      const tags = new Set(json<string[]>(r.tags_json, []));
      for (const mt of orderedTags.filter(t => tags.has(t))) {
        const key = `${fc}\u0000${mt}`;
        let bucket = armoursBySlotTag.get(key);
        if (!bucket) { bucket = new Map(); armoursBySlotTag.set(key, bucket); }
        if (dl > (bucket.get(name) ?? -1)) bucket.set(name, dl);
      }
    }
  }

  const perFc: string[][] = [];
  for (const fc of orderedWeaponFcs) {
    const m = weaponsByFc.get(fc);
    if (!m || !m.size) continue;
    const sorted = [...m.entries()].sort(byDlThenName);
    let filtered: string[];
    if (SKILL_IMPLICIT_WEAPON_CLASSES.has(fc)) {
      filtered = sorted.slice(0, 10).map(e => e[0]);
    } else {
      const floor = Math.max(1, Math.min(58, sorted[0]![1] - 16));
      filtered = sorted.filter(e => e[1] >= floor).slice(0, 10).map(e => e[0]);
    }
    if (filtered.length) perFc.push(filtered);
  }

  const eqMatches = (b: string, classes: (fc: string) => boolean) =>
    index.livePoe2Basetypes.has(b) && !isRuneforged(b) && [...(index.basetypeToClasses.get(b) ?? [])].some(classes);

  const topWeapons: string[] = [];
  for (const b of ctx.equippedBases) if (eqMatches(b, fc => targetWeaponFcs.has(fc)) && !topWeapons.includes(b)) topWeapons.push(b);
  roundRobin(perFc, topWeapons, 36);

  const armourLists: string[][] = [];
  for (const mt of orderedTags) {
    for (const fc of ARMOUR_FILTER_CLASSES) {
      const bucket = armoursBySlotTag.get(`${fc}\u0000${mt}`);
      if (!bucket || !bucket.size) continue;
      armourLists.push([...bucket.entries()].sort(byDlThenName).slice(0, 4).map(e => e[0]));
    }
  }
  const topArmours: string[] = [];
  for (const b of ctx.equippedBases) {
    if (eqMatches(b, fc => ARMOUR_FILTER_CLASSES.includes(fc)) && !topArmours.includes(b) && orderedTags.length) topArmours.push(b);
  }
  roundRobin(armourLists, topArmours, 40);
  return [topWeapons, topArmours];
}

function roundRobin(lists: string[][], out: string[], cap: number): void {
  const maxLen = Math.max(0, ...lists.map(l => l.length));
  for (let i = 0; i < maxLen; i++) {
    for (const lst of lists) {
      if (i < lst.length && !out.includes(lst[i]!)) {
        out.push(lst[i]!);
        if (out.length >= cap) break;
      }
    }
    if (out.length >= cap) break;
  }
}
