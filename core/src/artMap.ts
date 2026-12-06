// Item base / unique / gem -> game art path (+ inventory size), from RePoE2
// (https://repoe-fork.github.io/poe2/, generated from the game files).
// Used by scripts/update-art-map.mjs (bundled copy) and by the app's daily refresh.

export const ART_SOURCE = 'https://repoe-fork.github.io/poe2/';

type Sized = [path: string, w: number, h: number];
export interface ArtMap {
  source: string;
  generated: string;
  bases: Record<string, Sized>;
  uniques: Record<string, Sized>;
  gems: Record<string, string>;
}

// Item classes that can be equipped (or socketed) by a character.
const GEAR_CLASSES = new Set([
  'One Hand Sword', 'Two Hand Sword', 'One Hand Axe', 'Two Hand Axe', 'One Hand Mace', 'Two Hand Mace',
  'Dagger', 'Claw', 'Spear', 'Flail', 'Warstaff', 'Staff', 'Wand', 'Sceptre', 'Bow', 'Crossbow', 'Talisman',
  'TrapTool', 'Quiver', 'Shield', 'Buckler', 'Focus', 'Helmet', 'Body Armour', 'Gloves', 'Boots', 'Belt',
  'Ring', 'Amulet', 'Jewel', 'LifeFlask', 'ManaFlask', 'UtilityFlask', 'SoulCore', 'Relic',
  // Currency, omens, waystones, tablets and keys (prices, crafting, arbitrage, regex pages).
  'StackableCurrency', 'Currency', 'Omen', 'Map', 'MapFragment', 'Breachstone', 'TowerAugmentation', 'PinnacleKeyStackable',
  'UncutSkillGemStackable', 'UncutSupportGemStackable', 'UncutReservationGemStackable', 'DelveStackableSocketableCurrency',
]);

/** "Art/2DItems/Rings/Foo.dds" -> "2DItems/Rings/Foo" (re-expanded by the app). */
const short = (dds: string) => dds.replace(/^Art\//, '').replace(/\.dds$/i, '');
const ART_PATH = /^2DItems\/[A-Za-z0-9_\-/]+$/;

interface RepoeItem {
  name?: string;
  item_class?: string;
  inventory_width?: number;
  inventory_height?: number;
  is_alternate_art?: boolean;
  visual_identity?: { dds_file?: string };
}

export async function buildArtMap(fetchFn: typeof fetch = fetch, userAgent = 'Poe2Auto'): Promise<ArtMap> {
  const getJson = async (name: string) => {
    const res = await fetchFn(ART_SOURCE + name, { headers: { 'User-Agent': userAgent }, signal: AbortSignal.timeout(120_000) });
    if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
    return res.json() as Promise<Record<string, RepoeItem>>;
  };
  const [baseItems, uniques] = await Promise.all([getJson('base_items.json'), getJson('uniques.json')]);

  const bases: Record<string, Sized> = {};
  const gems: Record<string, string> = {};
  for (const [id, item] of Object.entries(baseItems)) {
    const dds = item.visual_identity?.dds_file;
    if (!dds || !item.name || !ART_PATH.test(short(dds))) continue;
    if (id.startsWith('Metadata/Items/Gems/')) {
      gems[id] = short(dds);
    } else if (item.item_class && GEAR_CLASSES.has(item.item_class) && !bases[item.name]) {
      bases[item.name] = [short(dds), item.inventory_width ?? 1, item.inventory_height ?? 1];
    }
  }
  const uniqueArt: Record<string, Sized> = {};
  for (const u of Object.values(uniques)) {
    const dds = u.visual_identity?.dds_file;
    if (!dds || !u.name || u.is_alternate_art || uniqueArt[u.name] || !ART_PATH.test(short(dds))) continue;
    uniqueArt[u.name] = [short(dds), u.inventory_width ?? 1, u.inventory_height ?? 1];
  }
  const sorted = <T>(o: Record<string, T>) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)));
  return {
    source: ART_SOURCE,
    generated: new Date().toISOString().slice(0, 10),
    bases: sorted(bases),
    uniques: sorted(uniqueArt),
    gems: sorted(gems),
  };
}

/** Refuse obviously broken downloads (the bundled map has ~2000 bases, ~400 uniques, ~600 gems). */
export function artMapLooksValid(m: ArtMap): boolean {
  return Object.keys(m.bases).length > 1000 && Object.keys(m.uniques).length > 200 && Object.keys(m.gems).length > 300;
}
