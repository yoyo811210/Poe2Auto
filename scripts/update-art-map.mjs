// Rebuilds the bundled shared/art-map.json from RePoE2 (the app also refreshes its own copy daily).
// Run after a game patch: `npm run update:art`.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildArtMap, artMapLooksValid } from '../core/src/artMap.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'shared', 'art-map.json');

const map = await buildArtMap(fetch, 'Poe2Auto art-map generator');
if (!artMapLooksValid(map)) throw new Error('art map looks incomplete; not written');
fs.writeFileSync(OUT, JSON.stringify(map) + '\n');
console.log(`wrote ${path.relative(ROOT, OUT)}: ${Object.keys(map.bases).length} bases, ${Object.keys(map.uniques).length} uniques, ${Object.keys(map.gems).length} gems (${(fs.statSync(OUT).size / 1024).toFixed(0)} KB)`);
