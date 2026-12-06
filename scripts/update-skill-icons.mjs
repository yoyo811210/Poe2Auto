// Rebuilds shared/skill-icons.json: the in-game skill / support icons (as shown on the skill bar and
// in the gem panel), from the official game data on GGG's patch CDN read with SnosMe's
// pathofexile-dat (MIT). Shares the .cache/pob-dat cache with update-passive-names.mjs.
//   npm run update:skill-icons [-- <patch version, e.g. 0.5.5.10>]
// Output: { gems: { "<gem base id>": "2DArt/...", ... }, effects: { "<granted effect id>": "2DArt/..." } }
// (paths without "Art/" and ".dds"; the app's poe2art:// protocol serves them as .webp).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WORK = path.join(ROOT, '.cache', 'pob-dat');
const OUT = path.join(ROOT, 'shared', 'skill-icons.json');

let patch = process.argv[2];
if (!patch) {
  try { patch = JSON.parse(fs.readFileSync(path.join(WORK, 'config.json'), 'utf8')).patch; } catch { /* none yet */ }
}
if (!patch) {
  const html = await (await fetch('https://repoe-fork.github.io/poe2/', { headers: { 'User-Agent': 'Poe2Auto skill-icons generator' } })).text();
  patch = /PoE2 version ([\d.]+)/.exec(html)?.[1];
  if (!patch) throw new Error('could not find the game version; pass it as an argument');
}
console.log(`game data version ${patch}`);

const TABLES = [
  { name: 'BaseItemTypes', columns: ['Id', 'Name'] },
  { name: 'SkillGems', columns: ['BaseItemType', 'GemEffects'] },
  { name: 'GemEffects', columns: ['Id', 'GrantedEffect', 'AdditionalGrantedEffects'] },
  { name: 'GrantedEffects', columns: ['Id', 'IsSupport', 'ActiveSkill'] },
  { name: 'ActiveSkills', columns: ['Id', 'DisplayedName', 'Icon_DDSFile'] },
  { name: 'SupportGems', columns: ['SkillGem', 'Icon'] },
];
fs.mkdirSync(WORK, { recursive: true });
const configFile = path.join(WORK, 'config.json');
const previous = fs.existsSync(configFile) ? fs.readFileSync(configFile, 'utf8') : undefined;
fs.writeFileSync(configFile, JSON.stringify({ patch, translations: ['English'], tables: TABLES }));
try {
  execFileSync(process.execPath, [path.join(ROOT, 'node_modules', 'pathofexile-dat', 'dist', 'cli', 'run.js')], { cwd: WORK, stdio: 'inherit' });
} finally {
  if (previous) fs.writeFileSync(configFile, previous); // keep update:passives' config as it was
}

const read = name => JSON.parse(fs.readFileSync(path.join(WORK, 'tables', 'English', `${name}.json`), 'utf8'));
const bases = read('BaseItemTypes'), skillGems = read('SkillGems'), gemEffects = read('GemEffects');
const granted = read('GrantedEffects'), active = read('ActiveSkills'), supports = read('SupportGems');
const short = dds => (typeof dds === 'string' && /^Art\/2D[A-Za-z0-9_\-/]+\.dds$/i.test(dds) ? dds.replace(/^Art\//, '').replace(/\.dds$/i, '') : undefined);
const list = v => (Array.isArray(v) ? v : v == null ? [] : [v]);

// Granted effect -> its active skill's icon.
const effects = {};
const effectIcon = [];
granted.forEach((g, i) => {
  const a = g.ActiveSkill != null ? active[g.ActiveSkill] : undefined;
  const icon = short(a?.Icon_DDSFile);
  effectIcon[i] = icon;
  if (icon && g.Id) effects[g.Id] = icon;
});

const gems = {};
// Supports: their own icon.
for (const s of supports) {
  const sg = skillGems[s.SkillGem];
  const base = sg && bases[sg.BaseItemType];
  const icon = short(s.Icon);
  if (base?.Id && icon) gems[base.Id] = icon;
}
// Skill gems: the icon of the (first) skill the gem grants.
for (const sg of skillGems) {
  const base = bases[sg.BaseItemType];
  if (!base?.Id || gems[base.Id]) continue;
  for (const e of list(sg.GemEffects)) {
    const ge = gemEffects[e];
    const icon = ge && [ge.GrantedEffect, ...list(ge.AdditionalGrantedEffects)].map(i => effectIcon[i]).find(Boolean);
    if (icon) { gems[base.Id] = icon; break; }
  }
}
const sorted = o => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)));
if (Object.keys(gems).length < 300) throw new Error(`too few gem icons (${Object.keys(gems).length}); not written`);
fs.writeFileSync(OUT, JSON.stringify({ source: 'GGG game data (patch CDN) via pathofexile-dat', patch, generated: new Date().toISOString().slice(0, 10), gems: sorted(gems), effects: sorted(effects) }) + '\n');
console.log(`wrote ${path.relative(ROOT, OUT)}: ${Object.keys(gems).length} gems, ${Object.keys(effects).length} skills (${(fs.statSync(OUT).size / 1024).toFixed(0)} KB)`);
