// Rebuilds shared/gem-text.json: class / ascendancy names and every gem's in-game description in English and Traditional
// Chinese (support gems: GemEffects.SupportText; active gems: ActiveSkills.Description), from the
// official game data on GGG's patch CDN read with pathofexile-dat (same cache as update:passives).
//   npm run update:gem-text [-- <patch version>]
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WORK = path.join(ROOT, '.cache', 'pob-dat');
const OUT = path.join(ROOT, 'shared', 'gem-text.json');

let patch = process.argv[2];
if (!patch) {
  try { patch = JSON.parse(fs.readFileSync(path.join(WORK, 'config.json'), 'utf8')).patch; } catch { /* none yet */ }
}
if (!patch) throw new Error('no game version known yet; run npm run update:passives first or pass the version');
console.log(`game data version ${patch}`);

const TABLES = [
  { name: 'BaseItemTypes', columns: ['Id', 'Name'] },
  { name: 'SkillGems', columns: ['BaseItemType', 'GemEffects'] },
  { name: 'GemEffects', columns: ['Id', 'Name', 'GrantedEffect', 'SupportText', 'SupportName'] },
  { name: 'GrantedEffects', columns: ['Id', 'IsSupport', 'ActiveSkill'] },
  { name: 'ActiveSkills', columns: ['Id', 'DisplayedName', 'Description'] },
  { name: 'Characters', columns: ['Id', 'Name'] },
  { name: 'Ascendancy', columns: ['Id', 'Name'] },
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
// "[Tag|Shown text]" / "[Tag]" markup -> shown text.
const clean = s => (s ?? '').replace(/\[([^\]|]+)\|([^\]]+)\]/g, '$2').replace(/\[([^\]]+)\]/g, '$1').replace(/\s+/g, ' ').trim();

const lang = l => ({
  base: read(l, 'BaseItemTypes'), gems: read(l, 'SkillGems'), effects: read(l, 'GemEffects'),
  granted: read(l, 'GrantedEffects'), active: read(l, 'ActiveSkills'),
});
const en = lang('English');
const zh = lang('Traditional Chinese');

const out = {};
for (let i = 0; i < en.gems.length; i++) {
  const g = en.gems[i];
  const name = en.base[g.BaseItemType]?.Name;
  if (!name || name.startsWith('[')) continue;
  const fx = Array.isArray(g.GemEffects) ? g.GemEffects[0] : g.GemEffects;
  if (fx == null) continue;
  const e = en.effects[fx], z = zh.effects[fx];
  let textEn = clean(e?.SupportText), textZh = clean(z?.SupportText);
  if (!textEn) {
    const ge = en.granted[e?.GrantedEffect];
    const as = ge?.ActiveSkill;
    if (as != null) { textEn = clean(en.active[as]?.Description); textZh = clean(zh.active[as]?.Description); }
  }
  const zhName = zh.base[g.BaseItemType]?.Name;
  if (textEn || zhName) out[name] = { en: textEn || undefined, zh: textZh && textZh !== textEn ? textZh : undefined, zhName: zhName && zhName !== name ? zhName : undefined };
}
// Class and ascendancy names (row order is the same in every language).
const classes = {};
for (const t of ['Characters', 'Ascendancy']) {
  const e = read('English', t), z = read('Traditional Chinese', t);
  e.forEach((row, i) => { const zn = z[i]?.Name; if (row.Name && !row.Name.startsWith('[') && zn && zn !== row.Name) classes[row.Name] = zn; });
}
const n = Object.keys(out).length;
if (n < 300) throw new Error(`only ${n} gems; not written`);
fs.writeFileSync(OUT, JSON.stringify({ source: 'GGG game data (patch CDN) via pathofexile-dat', patch, generated: new Date().toISOString().slice(0, 10), classes, gems: out }) + '\n');
const withZh = Object.values(out).filter(v => v.zh).length;
console.log(`wrote ${path.relative(ROOT, OUT)}: ${n} gems, ${withZh} with Chinese text (${(fs.statSync(OUT).size / 1024).toFixed(0)} KB)`);
