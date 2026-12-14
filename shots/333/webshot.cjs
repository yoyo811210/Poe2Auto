// Loads the vite preview (plain web build, no window.poe2auto) in a hidden Electron window and saves a screenshot + home info.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
app.whenReady().then(async () => {
  const w = new BrowserWindow({ width: 1280, height: 800, show: false, useContentSize: true });
  await w.loadURL('http://localhost:4173/');
  await new Promise(r => setTimeout(r, 2500));
  const info = await w.webContents.executeJavaScript(`({
    cards: document.querySelectorAll('.home-card').length,
    hasApi: !!window.poe2auto,
    scrolls: document.documentElement.scrollHeight > window.innerHeight + 1,
    cardsText: [...document.querySelectorAll('.home-card')].map(c => c.innerText.replace(/\\n/g, ' | ')),
    disabled: [...document.querySelectorAll('.home-card button')].map(b => b.disabled || b.getAttribute('aria-disabled')),
  })`);
  fs.writeFileSync(__dirname + '/web-home.json', JSON.stringify(info, null, 2));
  fs.writeFileSync(__dirname + '/web-home.png', (await w.webContents.capturePage()).toPNG());
  app.quit();
});
