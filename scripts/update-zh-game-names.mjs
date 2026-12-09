// Rebuilds shared/zh-game-names.json: every item base, unique, monster and area name in English and Traditional Chinese from
// the official game data on GGG's patch CDN, read with pathofexile-dat (same cache as update:passives).
// It fills what the trade-site name data (shared/zh-names.json) lacks, such as bases and runes added in
// newer patches; the UI uses it only where that data has no name.
//   npm run update:zh-game [-- <patch version>]
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WORK = path.join(ROOT, '.cache', 'pob-dat');
const OUT = path.join(ROOT, 'shared', 'zh-game-names.json');

let patch = process.argv[2];
if (!patch) {
  try { patch = JSON.parse(fs.readFileSync(path.join(WORK, 'config.json'), 'utf8')).patch; } catch { /* none yet */ }
}
if (!patch) throw new Error('no game version known yet; run npm run update:passives first or pass the version');
console.log(`game data version ${patch}`);

const TABLES = [
  { name: 'BaseItemTypes', columns: ['Id', 'Name'] },
  { name: 'Words', columns: ['Wordlist', 'Text', 'Text2'] },
  { name: 'MonsterVarieties', columns: ['Id', 'Name'] },
  { name: 'WorldAreas', columns: ['Id', 'Name'] },
  { name: 'ClientStrings', columns: ['Id', 'Text'] },
];
fs.mkdirSync(WORK, { recursive: true });
const configFile = path.join(WORK, 'config.json');
const previous = fs.existsSync(configFile) ? fs.readFileSync(configFile, 'utf8') : undefined;
fs.writeFileSync(configFile, JSON.stringify({ patch, translations: ['English', 'Traditional Chinese'], tables: TABLES }));
try {
  execFileSync(process.execPath, [path.join(ROOT, 'node_modules', 'pathofexile-dat', 'dist', 'cli', 'run.js')], { cwd: WORK, stdio: 'inherit' });
} finally {
  if (previous) fs.writeFileSync(configFile, previous);
}

const read = (lang, name) => JSON.parse(fs.readFileSync(path.join(WORK, 'tables', lang, `${name}.json`), 'utf8'));
const pair = (en, zh, pick, keep = () => true) => {
  const out = {};
  for (let i = 0; i < en.length; i++) {
    const e = pick(en[i]), z = pick(zh[i]);
    if (!e || !z || e === z || e.startsWith('[') || !keep(en[i])) continue;
    // The first row wins (later rows are mostly unused duplicates).
    out[e] ??= z;
  }
  return out;
};

const bases = pair(read('English', 'BaseItemTypes'), read('Traditional Chinese', 'BaseItemTypes'), r => r.Name?.trim());
// Words: unique item names are word list 6 ("Unique names").
const uniques = pair(read('English', 'Words'), read('Traditional Chinese', 'Words'), r => (r.Text2 || r.Text)?.trim(), r => r.Wordlist === 6);

// Monsters (catchable companions / spectres) and the areas they live in.
const named = table => pair(read('English', table), read('Traditional Chinese', table), r => r.Name?.trim());
const monsters = named('MonsterVarieties');
const areas = named('WorldAreas');

// Item property labels as the game writes them (the international trade site returns them in English).
const PROPERTY_LABELS = new Set(['Armour', 'Evasion Rating', 'Evasion', 'Energy Shield', 'Block chance', 'Spirit', 'Quality', 'Charm Slots',
  'Physical Damage', 'Elemental Damage', 'Fire Damage', 'Cold Damage', 'Lightning Damage', 'Chaos Damage', 'Critical Hit Chance',
  'Attacks per Second', 'Weapon Range', 'Reload Time', 'Item Level', 'Level', 'Stack Size', 'Waystone Tier', 'Limited to', 'Radius',
  'Item Rarity', 'Item Quantity', 'Monster Pack Size', 'Revives Available', 'Waystone Drop Chance', 'Monster Effectiveness']);
// The strings carry a trailing ": {0}" and "[Tag|shown]" markup.
const bare = s => s?.replace(/\[(?:[^\]|]*\|)?([^\]]*)\]/g, '$1').replace(/\s*[:：]\s*(\{\d\}%?)?\s*$/, '').trim();
const labels = {};
{
  const en = read('English', 'ClientStrings'), zh = read('Traditional Chinese', 'ClientStrings');
  // Item display strings first, so a same-named UI string elsewhere doesn't win.
  const order = [...en.keys()].sort((a, b) => Number(!/^(ItemDisplay|Quality)/.test(en[a].Id)) - Number(!/^(ItemDisplay|Quality)/.test(en[b].Id)));
  for (const i of order) {
    const e = bare(en[i].Text), z = bare(zh[i].Text);
    if (e && z && e !== z && PROPERTY_LABELS.has(e)) labels[e] ??= z;
  }
}

const sorted = o => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)));
fs.writeFileSync(OUT, JSON.stringify({ source: 'Path of Exile 2 game data (Grinding Gear Games)', patch, bases: sorted(bases), uniques: sorted(uniques), monsters: sorted(monsters), areas: sorted(areas), labels: sorted(labels) }, null, 0) + '\n');
console.log(`wrote ${OUT}: ${Object.keys(bases).length} bases, ${Object.keys(uniques).length} uniques, ${Object.keys(monsters).length} monsters, ${Object.keys(areas).length} areas`);
