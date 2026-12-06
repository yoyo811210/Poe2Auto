// Extracts the passive tree artwork (node frames, class / ascendancy backgrounds, tree centre) from
// Path of Building's bundled game textures (TreeData/<version>/*.dds.zst: zstd-compressed DDS
// texture arrays, BC1 / BC7) into web/public/tree-art/*.webp plus manifest.json.
// The GPU decodes the BC1/BC7 blocks (WebGL compressed textures), so no extra packages are needed.
// Run: npm run update:tree-art   (Electron main script; local files only, nothing is downloaded)
const { app, BrowserWindow } = require('electron');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    show: false, width: 400, height: 300,
    // Local page only (no remote content): node access lets the page read PoB's files directly.
    webPreferences: { nodeIntegration: true, contextIsolation: false, sandbox: false, backgroundThrottling: false },
  });
  win.webContents.on('console-message', e => console.log('[page]', e.message ?? e));
  await win.loadFile(path.join(__dirname, 'page.html'));
  try {
    const summary = await win.webContents.executeJavaScript(`run(${JSON.stringify(ROOT)})`);
    console.log(summary);
    app.exit(0);
  } catch (err) {
    console.error('tree art extraction failed:', err);
    app.exit(1);
  }
});
