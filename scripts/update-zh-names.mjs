// Rebuilds the bundled shared/zh-names.json (Taiwan-server Chinese names); the app also refreshes
// its own copy daily. Run after a game patch: `npm run update:zh`.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildZhNames, zhNamesLookValid } from '../core/src/zhNames.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'shared', 'zh-names.json');

const map = await buildZhNames(fetch, 'Poe2Auto zh-names generator');
if (!zhNamesLookValid(map)) throw new Error('zh names look incomplete; not written');
fs.writeFileSync(OUT, JSON.stringify(map) + '\n');
console.log(`wrote ${path.relative(ROOT, OUT)}: ${Object.keys(map.bases).length} bases, ${Object.keys(map.uniques).length} uniques, ${Object.keys(map.gems).length} gems (${(fs.statSync(OUT).size / 1024).toFixed(0)} KB)`);
