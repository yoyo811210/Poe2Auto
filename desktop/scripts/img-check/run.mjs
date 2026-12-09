// npm run shots:images -w desktop:有圖與圖片全部 404 各跑一次,截圖寫到 ../shots/174/。
// 先 npm run build -w web。使用暫存的 Documents / 使用者資料夾(沒有圖片快取)。
import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync, inflateSync } from 'node:zlib';

const desktop = fileURLToPath(new URL('../../', import.meta.url));
const out = path.join(desktop, '..', 'shots', '174');
fs.mkdirSync(out, { recursive: true });

await build({
  entryPoints: [path.join(desktop, 'src/main.ts')], outfile: path.join(desktop, 'dist/img-check.cjs'),
  bundle: true, platform: 'node', format: 'cjs', target: 'node22', external: ['electron'], logLevel: 'warning',
  define: { __APP_VERSION__: JSON.stringify(JSON.parse(fs.readFileSync(path.join(desktop, 'package.json'), 'utf8')).version) },
  plugins: [{ name: 'shots', setup: b => b.onResolve({ filter: /^\.\/smoke\.ts$/ }, () => ({ path: path.join(desktop, 'scripts/img-check/shots.ts') })) }],
});

const sample = fs.readFileSync(path.join(desktop, '../core/fixtures/sample-build.txt'), 'utf8').trim();
const xml = inflateSync(Buffer.from(sample.replace(/-/g, '+').replace(/_/g, '/'), 'base64')).toString();
const asc = (id, name) => xml.replace(/ascendClassId="0"/, `ascendClassId="${id}"`)
  .replace(/ascendancyInternalId="[^"]*"/, `ascendancyInternalId="Ranger${id}"`).replace(/ascendClassName="[^"]*"/, `ascendClassName="${name}"`);
// 比較對象換掉一枚戒指等裝備,才看得到「不同裝備」的圖。
const deadeye = asc(1, 'Deadeye').replace(/(Ruby|Topaz|Sapphire|Iron|Gold) Ring/, 'Amethyst Ring').replace(/(\w+) Amulet/, 'Jade Amulet');

const electron = createRequire(import.meta.url)('electron');
let status = 0;
for (const noArt of [false, true]) {
  const docs = fs.mkdtempSync(path.join(os.tmpdir(), 'poe2auto-img-'));
  fs.mkdirSync(path.join(docs, 'My Games', 'Path of Exile 2', 'BuildPlanner'), { recursive: true });
  const saves = path.join(docs, 'Path of Building (PoE2)', 'Builds');
  fs.mkdirSync(saves, { recursive: true });
  fs.writeFileSync(path.join(saves, 'Demo Ranger.xml'), xml);
  fs.writeFileSync(path.join(saves, 'Demo Deadeye.xml'), deadeye);
  fs.writeFileSync(path.join(saves, 'Demo Pathfinder.xml'), asc(3, 'Pathfinder'));
  const r = spawnSync(electron, [path.join(desktop, 'dist/img-check.cjs')], {
    stdio: 'inherit', timeout: 480_000,
    env: { ...process.env, POE2AUTO_SMOKE: path.join(out, 'x.png'), POE2AUTO_DEV_URL: '', POE2AUTO_DOCUMENTS: docs, IMG_CHECK_404: noArt ? '1' : '' },
  });
  status ||= r.status ?? 1;
  fs.rmSync(docs, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
process.exit(status);
