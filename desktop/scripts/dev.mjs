// Development: Vite dev server for the UI (hot reload) + Electron pointed at it.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const here = path.dirname(fileURLToPath(import.meta.url));
const desktopDir = path.resolve(here, '..');
const webDir = path.resolve(desktopDir, '../web');

await import('./build-main.mjs');

const vite = await createServer({ root: webDir, configFile: path.join(webDir, 'vite.config.ts') });
await vite.listen();
const url = vite.resolvedUrls.local[0];
console.log(`UI dev server: ${url}`);

const electron = createRequire(import.meta.url)('electron');
const child = spawn(electron, ['.'], {
  cwd: desktopDir,
  stdio: 'inherit',
  env: { ...process.env, POE2AUTO_DEV_URL: url },
});
child.on('exit', async code => {
  await vite.close();
  process.exit(code ?? 0);
});
