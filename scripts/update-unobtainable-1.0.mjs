// Adds `unobtainableGems` to shared/migration-1.0.json: gems the PoE2 1.0.0 patch notes say "can no longer be
// obtained" (Bleed I–IV, Poison I–III, Blindside…). PoB still lists them, so the build library must not put
// them in builds. Source: poe2db.tw/us/Version_1.0.0 (read once; cached in .cache/poe2db). Names are checked
// against PoB's gem list; ones PoB does not know are reported, not guessed.
//   node scripts/update-unobtainable-1.0.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = path.join(ROOT, '.cache', 'poe2db', 'Version_1.0.0.html');
const OUT = path.join(ROOT, 'shared', 'migration-1.0.json');
const URL_ = 'https://poe2db.tw/us/Version_1.0.0';

if (!fs.existsSync(CACHE)) {
  fs.mkdirSync(path.dirname(CACHE), { recursive: true });
  const res = await fetch(URL_, { headers: { 'User-Agent': 'Poe2Auto migration generator' } });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${URL_}`);
  fs.writeFileSync(CACHE, await res.text());
}
const html = fs.readFileSync(CACHE, 'utf8');
const text = s => s.replace(/<[^>]+>/g, '').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

// PoB's gem names (Data/Gems.lua).
const gemsLua = fs.readFileSync(path.join(ROOT, 'engine', 'PathOfBuilding-PoE2', 'src', 'Data', 'Gems.lua'), 'utf8');
const known = new Set([...gemsLua.matchAll(/^\t\tname = "([^"]+)",/gm)].map(m => m[1]));
// A typo in the patch notes, and gems PoB names without the numeral the notes give.
const FIX = { 'Lighting Penetration': 'Lightning Penetration', 'Armour Break I': 'Armour Break', 'Inexorable Critical I': 'Inexorable Critical' };

const names = new Set(), unknown = [];
for (const m of html.matchAll(/<li>((?:(?!<\/li>).)*?)<\/li>/gis)) {
  const line = text(m[1]);
  const hit = /^(.+?)\s*:\s*Can no longer be obtained/i.exec(line);
  if (!hit) continue;
  // "Bleed I, II, III, and IV" / "Reinforced Totems I and II" → one name per numeral.
  const raw = hit[1];
  const multi = /^(.*?)\s+((?:I|II|III|IV|V)(?:\s*(?:,|and|,\s*and)\s*(?:I|II|III|IV|V))+)$/.exec(raw);
  const list = multi ? multi[2].split(/\s*(?:,\s*and|,|and)\s*/).filter(Boolean).map(n => `${multi[1]} ${n}`) : [raw];
  for (let n of list) {
    n = FIX[n] ?? n;
    if (known.has(n)) names.add(n);
    else unknown.push(n);
  }
}
const mig = JSON.parse(fs.readFileSync(OUT, 'utf8'));
mig.unobtainableGems = { source: URL_, gems: [...names].sort() };
fs.writeFileSync(OUT, JSON.stringify(mig, null, 2) + '\n');
console.log(`unobtainable gems: ${names.size} (${[...names].sort().join(', ')})`);
if (unknown.length) console.log(`not in PoB's gem list (left out): ${unknown.join(', ')}`);
