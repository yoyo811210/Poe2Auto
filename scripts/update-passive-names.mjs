// Rebuilds shared/zh-passives.json: Chinese names of every passive (tree node id -> name), from the
// official game data on GGG's patch CDN, read with SnosMe's pathofexile-dat (MIT). Downloads the
// bundle index (~120 MB) once into .cache/pob-dat; run after a game patch:
//   npm run update:passives [-- <patch version, e.g. 0.5.5.10>]
// Without a version, the one RePoE2 last exported is used.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WORK = path.join(ROOT, '.cache', 'pob-dat');
const OUT = path.join(ROOT, 'shared', 'zh-passives.json');

let patch = process.argv[2];
if (!patch) {
  const html = await (await fetch('https://repoe-fork.github.io/poe2/', { headers: { 'User-Agent': 'Poe2Auto passive-names generator' } })).text();
  patch = /PoE2 version ([\d.]+)/.exec(html)?.[1];
  if (!patch) throw new Error('could not find the game version; pass it as an argument');
}
console.log(`game data version ${patch}`);

fs.mkdirSync(WORK, { recursive: true });
fs.writeFileSync(path.join(WORK, 'config.json'), JSON.stringify({
  patch,
  translations: ['English', 'Traditional Chinese'],
  tables: [{ name: 'PassiveSkills', columns: ['Id', 'Name', 'PassiveSkillGraphId'] }],
}));
const cli = path.join(ROOT, 'node_modules', 'pathofexile-dat', 'dist', 'cli', 'run.js');
execFileSync(process.execPath, [cli], { cwd: WORK, stdio: 'inherit' });

const read = lang => JSON.parse(fs.readFileSync(path.join(WORK, 'tables', lang, 'PassiveSkills.json'), 'utf8'));
const en = read('English');
const zh = read('Traditional Chinese');
if (en.length !== zh.length) throw new Error('English and Chinese tables differ in length');
const ids = {};
const names = {};
for (let i = 0; i < en.length; i++) {
  const e = en[i], z = zh[i];
  if (e.Id !== z.Id || !z.Name || z.Name === e.Name) continue;
  ids[e.PassiveSkillGraphId] = z.Name;
  if (e.Name && !(e.Name in names)) names[e.Name] = z.Name;
}
if (Object.keys(ids).length < 3000) throw new Error('too few passive names; not written');
fs.writeFileSync(OUT, JSON.stringify({ source: 'GGG game data (patch CDN) via pathofexile-dat', patch, generated: new Date().toISOString().slice(0, 10), ids, names }) + '\n');
console.log(`wrote ${path.relative(ROOT, OUT)}: ${Object.keys(ids).length} passives (${(fs.statSync(OUT).size / 1024).toFixed(0)} KB)`);

// Effect texts: the game's stat descriptions hold every language; pair English with Traditional
// Chinese. Only templates the trade-site texts (shared/zh-names.json) don't already cover are kept.
const dat = path.join(ROOT, 'node_modules', 'pathofexile-dat', 'dist');
const L = await import(pathToFileURL(path.join(dat, 'cli', 'bundle-loaders.js')).href);
const { parseCsd, pairTemplates } = await import(pathToFileURL(path.join(ROOT, 'scripts', 'stat-descriptions.mjs')).href);
const loader = await L.FileLoader.create(new L.CachingBundleLoader(await L.CdnBundleLoader.create(path.join(WORK, '.cache'), patch)));
const norm = s => s.replace(/[+-]?#/g, '#').replace(/\s+/g, ' ').trim().toLowerCase();
const known = new Set((JSON.parse(fs.readFileSync(path.join(ROOT, 'shared', 'zh-names.json'), 'utf8')).stats ?? []).map(([e]) => norm(e)));
const stats = [];
for (const f of ['passive_skill_stat_descriptions.csd', 'stat_descriptions.csd']) {
  const raw = Buffer.from(await loader.getFileContents(`data/statdescriptions/${f}`)).toString('utf16le').replace(/^﻿/, '');
  for (const p of pairTemplates(parseCsd(raw))) {
    const k = norm(p[0]);
    if (known.has(k)) continue;
    known.add(k);
    stats.push(p);
  }
}
if (stats.length < 2000) throw new Error('too few stat texts; not written');
const STATS_OUT = path.join(ROOT, 'shared', 'zh-stat-desc.json');
fs.writeFileSync(STATS_OUT, JSON.stringify({ source: 'GGG game data (stat descriptions) via pathofexile-dat', patch, generated: new Date().toISOString().slice(0, 10), stats }) + '\n');
console.log(`wrote ${path.relative(ROOT, STATS_OUT)}: ${stats.length} effect texts (${(fs.statSync(STATS_OUT).size / 1024).toFixed(0)} KB)`);
