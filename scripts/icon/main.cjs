// Renders scripts/icon/icon.svg into the app icon: desktop/build/icon.png (512) and
// desktop/build/icon.ico (16–256, PNG-compressed entries). Local files only; no extra packages.
// Run: npm run update:icon
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');
const OUT = path.join(ROOT, 'desktop', 'build');
const SIZES = [16, 24, 32, 48, 64, 128, 256];

function ico(pngs) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(pngs.length, 4);
  const dir = Buffer.alloc(16 * pngs.length);
  let offset = 6 + dir.length;
  pngs.forEach(({ size, data }, i) => {
    const o = i * 16;
    dir.writeUInt8(size >= 256 ? 0 : size, o);
    dir.writeUInt8(size >= 256 ? 0 : size, o + 1);
    dir.writeUInt8(0, o + 2);
    dir.writeUInt8(0, o + 3);
    dir.writeUInt16LE(1, o + 4);
    dir.writeUInt16LE(32, o + 6);
    dir.writeUInt32LE(data.length, o + 8);
    dir.writeUInt32LE(offset, o + 12);
    offset += data.length;
  });
  return Buffer.concat([header, dir, ...pngs.map(p => p.data)]);
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: 600, height: 600, webPreferences: { backgroundThrottling: false } });
  await win.loadURL('data:text/html,<html><body></body></html>');
  const svg = fs.readFileSync(path.join(__dirname, 'icon.svg'), 'utf8');
  const render = size => win.webContents.executeJavaScript(`new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = c.height = ${size};
      const g = c.getContext('2d');
      g.imageSmoothingQuality = 'high';
      g.drawImage(img, 0, 0, ${size}, ${size});
      resolve(c.toDataURL('image/png').split(',')[1]);
    };
    img.onerror = reject;
    img.src = 'data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}';
  })`);
  try {
    fs.mkdirSync(OUT, { recursive: true });
    const pngs = [];
    for (const size of SIZES) pngs.push({ size, data: Buffer.from(await render(size), 'base64') });
    fs.writeFileSync(path.join(OUT, 'icon.ico'), ico(pngs));
    fs.writeFileSync(path.join(OUT, 'icon.png'), Buffer.from(await render(512), 'base64'));
    fs.writeFileSync(path.join(ROOT, 'web', 'public', 'favicon.png'), pngs.find(p => p.size === 64).data);
    console.log('icon written:', path.join(OUT, 'icon.ico'), SIZES.join(','));
    app.exit(0);
  } catch (err) {
    console.error('icon render failed:', err);
    app.exit(1);
  }
});
