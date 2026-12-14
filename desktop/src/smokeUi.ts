// #334 實機檢查(smoke 的一部分):首次導覽、⚙ 設定面板、最近用過、高對比對比量測、9 種尺寸/縮放逐頁檢查。
// 結果寫進 summary.p2 / summary.layout,並另存 <out>-layout.json。
import type { BrowserWindow } from 'electron';
import fs from 'node:fs';

const sleepMs = (ms: number) => new Promise(r => setTimeout(r, ms));
const png = (out: string, name: string) => out.replace(/\.png$/i, `-${name}.png`);
async function shot(win: BrowserWindow, out: string, name: string) {
  fs.writeFileSync(png(out, name), (await win.webContents.capturePage()).toPNG());
}

// ---- 首次導覽:首頁就會出現(全新設定檔),3 步、可略過、只出現一次 ----
const TOUR_STEP = `(() => ({
  open: !!document.querySelector('.tour'),
  title: document.querySelector('.tour-card .faint')?.innerText ?? '',
  text: document.querySelector('.tour-card p')?.innerText ?? '',
  framed: !!document.querySelector('.tour-hole'),
  next: document.querySelector('.tour-next')?.innerText ?? '',
}))()`;

export async function smokeTour(win: BrowserWindow, out: string): Promise<Record<string, unknown>> {
  const r: Record<string, unknown> = {};
  for (let i = 0; i < 50 && !(await win.webContents.executeJavaScript(`!!document.querySelector('.tour')`)); i++) await sleepMs(100);
  const steps: unknown[] = [];
  for (let i = 0; i < 3; i++) {
    steps.push(await win.webContents.executeJavaScript(TOUR_STEP));
    await sleepMs(250);
    await shot(win, out, `tour-${i + 1}`);
    if (i < 2) await win.webContents.executeJavaScript(`document.querySelector('.tour-next')?.click()`);
    await sleepMs(150);
  }
  r.tourSteps = steps;
  // 「略過」:立即結束並記住(第 3 步時按略過也算)。
  await win.webContents.executeJavaScript(`document.querySelector('.tour-skip')?.click()`);
  await sleepMs(150);
  r.tourClosedAfterSkip = !(await win.webContents.executeJavaScript(`!!document.querySelector('.tour')`));
  r.tourSeenStored = await win.webContents.executeJavaScript(`localStorage.getItem('poe2auto:tour-seen')`);
  return r;
}

// ---- ⚙ 設定面板、主題、最近用過(已載入配裝後)----
const CONTRAST_SCRIPT = `(() => {
  const parse = s => { const m = /rgba?\\(([^)]+)\\)/.exec(s); if (!m) return null; const p = m[1].split(/[ ,\\/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
  const lum = c => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const over = (top, bot) => ({ r: top.r * top.a + bot.r * (1 - top.a), g: top.g * top.a + bot.g * (1 - top.a), b: top.b * top.a + bot.b * (1 - top.a), a: 1 });
  const bgOf = el => {
    const stack = [];
    for (let e = el; e; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.backgroundImage !== 'none') return null; // 漸層/圖片底:不量(另列)
      const c = parse(cs.backgroundColor);
      if (c && c.a > 0) { stack.push(c); if (c.a >= 1) break; }
    }
    let base = { r: 0, g: 0, b: 0, a: 1 };
    for (const c of stack.reverse()) base = over(c, base);
    return base;
  };
  let n = 0, skipped = 0, min = 99, minEl = '';
  const fails = new Map();
  for (const el of document.querySelectorAll('body *')) {
    if (!el.offsetParent && getComputedStyle(el).position !== 'fixed') continue;
    const own = [...el.childNodes].some(c => c.nodeType === 3 && c.textContent.trim());
    if (!own) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden') continue;
    const fg0 = parse(cs.color); const bg = bgOf(el);
    if (!fg0 || !bg) { skipped++; continue; }
    let op = 1; for (let e = el; e; e = e.parentElement) op *= Number(getComputedStyle(e).opacity);
    const fg = over({ ...fg0, a: fg0.a * op }, bg);
    const k = ratio(fg, bg); n++;
    if (k < min) { min = k; minEl = (el.className || el.tagName) + ':' + el.innerText.trim().slice(0, 20); }
    if (k < 4.5) { const key = (el.className || el.tagName) + ' ' + cs.color + ' on ' + 'rgb(' + [bg.r, bg.g, bg.b].map(Math.round) + ')' + (op < 1 ? ' op' + op.toFixed(2) : ''); fails.set(key, { ratio: Math.round(k * 100) / 100, sample: el.innerText.trim().slice(0, 24) }); }
  }
  return { measured: n, skippedGradient: skipped, min: Math.round(min * 100) / 100, minEl, below45: [...fails.entries()].slice(0, 12).map(([k, v]) => k + ' => ' + v.ratio + ' "' + v.sample + '"') };
})()`;

const SETTINGS_SCRIPT = `(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const out = {};
  const nav = label => [...document.querySelectorAll('.side-nav > button')].find(b => b.querySelector('.side-nav-label')?.textContent === label);
  const gear = document.querySelector('.gear-btn');
  out.gearVisible = !!gear && !!gear.offsetParent;
  gear.click(); await sleep(400);
  const d = document.querySelector('.drawer');
  const rd = d.getBoundingClientRect(), rt = document.querySelector('.topbar').getBoundingClientRect();
  out.drawerWidth = Math.round(rd.width);
  out.drawerBelowTopbar = rd.top >= rt.bottom - 1;
  out.drawerNoHScroll = d.scrollWidth <= d.clientWidth;
  out.drawerSections = [...d.querySelectorAll('h4')].map(h => h.textContent).join(',');
  out.drawerHint = d.querySelector('header .faint')?.textContent ?? '';
  out.gearClicksToTheme = 2; // ⚙ → 點主題卡
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); await sleep(200);
  out.closedByEsc = !document.querySelector('.drawer');
  gear.click(); await sleep(300);
  document.querySelector('.drawer-backdrop').dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); await sleep(200);
  out.closedByOutside = !document.querySelector('.drawer');
  gear.click(); await sleep(300);
  document.querySelector('.drawer header .icon').click(); await sleep(200);
  out.closedByX = !document.querySelector('.drawer');

  // 主題:切到高對比,1 秒內生效、Toast、含彈窗(關於)
  gear.click(); await sleep(300);
  const t0 = performance.now();
  document.querySelector('.theme-contrast').click();
  const bg = () => getComputedStyle(document.body).backgroundColor;
  while (document.documentElement.dataset.theme !== 'contrast' && performance.now() - t0 < 3000) await sleep(20);
  out.contrastMs = Math.round(performance.now() - t0);
  await sleep(100);
  out.contrastToast = document.querySelector('.toast')?.innerText ?? '';
  out.contrastBodyBg = bg();
  out.contrastPanelBg = getComputedStyle(document.querySelector('.drawer')).backgroundColor;
  out.contrastStored = localStorage.getItem('poe2auto:theme');
  window.__p2Shot = 'contrast-settings'; console.log('__SHOT__:contrast-settings'); await sleep(500);
  out.toastGone = await (async () => { await sleep(2200); return !document.querySelector('.toast'); })();
  document.querySelector('.drawer header .icon').click(); await sleep(200);
  return out;
})()`;

const RECENT_SCRIPT = `(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const out = {};
  const nav = label => [...document.querySelectorAll('.side-nav > button')].find(b => b.querySelector('.side-nav-label')?.textContent === label);
  const recent = () => [...document.querySelectorAll('.side-nav-recent .recent-item')].map(b => b.querySelector('.side-nav-label').textContent);
  localStorage.removeItem('poe2auto:recent'); // 模擬第一次使用:沒有紀錄(通知畫面重讀)
  window.dispatchEvent(new StorageEvent('storage', { key: 'poe2auto:recent' }));
  nav('總覽')?.click(); await sleep(300);
  out.recentBeforeAny = recent();
  out.recentAreaBefore = !!document.querySelector('.side-nav-recent');
  for (const p of ['技能', '裝備', '天賦樹', '體檢與加強']) { nav(p).click(); await sleep(500); }
  nav('總覽').click(); await sleep(300);
  out.recent4 = recent();
  out.recentPerPage = [...document.querySelectorAll('.side-nav-recent .side-nav-icon svg')].length;
  window.__keepRecent = 1;
  return out;
})()`;

const RECENT_TOGGLE_SCRIPT = `(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const out = {};
  document.querySelector('.gear-btn').click(); await sleep(300);
  const box = document.querySelector('.drawer-check input');
  box.click(); await sleep(300);
  out.areaAfterOff = !!document.querySelector('.side-nav-recent');
  out.toastOnToggle = document.querySelector('.toast')?.innerText ?? '';
  box.click(); await sleep(300);
  out.areaAfterOn = [...document.querySelectorAll('.side-nav-recent .recent-item')].length;
  document.querySelector('.drawer header .icon').click(); await sleep(200);
  return out;
})()`;

export async function smokeSettings(win: BrowserWindow, out: string): Promise<Record<string, unknown>> {
  const r: Record<string, unknown> = {};
  await win.webContents.executeJavaScript(`localStorage.removeItem('poe2auto:theme'); document.documentElement.removeAttribute('data-theme')`);
  Object.assign(r, await win.webContents.executeJavaScript(RECENT_SCRIPT));
  await shot(win, out, 'recent');
  Object.assign(r, await win.webContents.executeJavaScript(RECENT_TOGGLE_SCRIPT));
  // 高對比下抽查 5 頁(內文與輔助說明對比)
  Object.assign(r, await win.webContents.executeJavaScript(SETTINGS_SCRIPT));
  const contrast: Record<string, unknown> = {};
  for (const page of ['總覽', '技能', '裝備', '體檢與加強', '戰鬥設定']) {
    await win.webContents.executeJavaScript(`[...document.querySelectorAll('.side-nav > button')].find(b => b.querySelector('.side-nav-label')?.textContent === '${page}').click()`);
    await sleepMs(900);
    contrast[page] = await win.webContents.executeJavaScript(CONTRAST_SCRIPT);
    if (page === '總覽') await shot(win, out, 'contrast-overview');
    if (page === '體檢與加強') await shot(win, out, 'contrast-checkup');
  }
  r.contrast = contrast;
  // 高對比下開關於(彈窗)
  await win.webContents.executeJavaScript(`(async () => { document.querySelector('.app-footer .link').click(); await new Promise(r => setTimeout(r, 400)); })()`);
  r.contrastModalBg = await win.webContents.executeJavaScript(`getComputedStyle(document.querySelector('.modal')).backgroundColor`);
  r.contrastModal = await win.webContents.executeJavaScript(CONTRAST_SCRIPT);
  await shot(win, out, 'contrast-modal');
  await win.webContents.executeJavaScript(`document.querySelector('.modal header .icon').click()`);
  // 選回暗色 → 回到原本配色
  await win.webContents.executeJavaScript(`(async () => { document.querySelector('.gear-btn').click(); await new Promise(r => setTimeout(r, 300)); document.querySelector('.theme-dark').click(); await new Promise(r => setTimeout(r, 300)); })()`);
  r.darkRestored = await win.webContents.executeJavaScript(`({ theme: document.documentElement.dataset.theme ?? 'dark', bg: getComputedStyle(document.body).backgroundColor, toast: document.querySelector('.toast')?.innerText ?? '' })`);
  await win.webContents.executeJavaScript(`document.querySelector('.drawer header .icon').click()`);
  await sleepMs(200);
  return r;
}

// ---- 9 種尺寸/縮放 × 各頁 ----
const PAGE_CHECK = `(() => {
  const vis = el => { const cs = getComputedStyle(el); return cs.display !== 'none' && cs.visibility !== 'hidden' && (el.offsetParent || cs.position === 'fixed'); };
  const hasTip = el => { for (let e = el; e && e !== document.body; e = e.parentElement) if (e.title || e.dataset?.tip || e.getAttribute('aria-label')) return true; return false; };
  const name = el => (el.className && typeof el.className === 'string' ? '.' + el.className.split(' ')[0] : el.tagName.toLowerCase()) + ':' + (el.innerText || '').trim().slice(0, 20).replace(/\\n/g, ' ');
  const clipped = [], noTip = [], innerScroll = [];
  for (const el of document.querySelectorAll('body *')) {
    if (el.closest('svg') || el.tagName === 'CANVAS' || !vis(el)) continue;
    const cs = getComputedStyle(el);
    if (el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1) {
      if (cs.overflowX === 'hidden' || cs.overflowX === 'clip') {
        if ((el.innerText || '').trim() === '') continue;
        if (cs.textOverflow === 'ellipsis') { if (!hasTip(el)) noTip.push(name(el)); } else clipped.push(name(el));
      } else if (cs.overflowX === 'auto' || cs.overflowX === 'scroll') innerScroll.push(name(el));
    }
    // 文字被按鈕邊界切到(按鈕文字不得換行)
    if (el.tagName === 'BUTTON' && el.innerText.trim() && cs.whiteSpace !== 'nowrap' && el.getClientRects()[0] && el.scrollHeight > el.clientHeight + 2 && cs.overflowY === 'hidden') clipped.push('btn-v:' + name(el));
  }
  const de = document.documentElement;
  return { innerW: window.innerWidth, innerH: window.innerHeight, scrollW: de.scrollWidth, hScroll: de.scrollWidth > window.innerWidth + 1, clipped: [...new Set(clipped)].slice(0, 8), ellipsisNoTitle: [...new Set(noTip)].slice(0, 8), innerScroll: [...new Set(innerScroll)].slice(0, 6) };
})()`;

const PAGES: Array<[string, boolean]> = [
  ['總覽', false], ['技能', false], ['裝備', false], ['天賦樹', false], ['戰鬥設定', false],
  ['體檢與加強', false], ['換裝備', false], ['做裝', false],
  ['物品檢查', true], ['練功路線', true], ['比較', true], ['裝備工坊', true],
];
export const SIZES: Array<[number, number]> = [[900, 600], [1280, 800], [1920, 1080]];
export const ZOOMS = [1, 1.25, 1.5];

export async function smokeLayout(win: BrowserWindow, out: string): Promise<Record<string, unknown>> {
  const rows: Array<Record<string, unknown>> = [];
  const [w0, h0] = win.getContentSize();
  for (const [w, h] of SIZES) {
    for (const z of ZOOMS) {
      win.setContentSize(w, h);
      win.webContents.setZoomFactor(z);
      await sleepMs(700);
      const pages: Record<string, unknown> = {};
      let vp = '';
      for (const [label, more] of PAGES) {
        await win.webContents.executeJavaScript(`(async () => {
          const sleep = ms => new Promise(r => setTimeout(r, ms));
          if (${more} && ![...document.querySelectorAll('.side-nav > button')].some(b => b.querySelector('.side-nav-label')?.textContent === '${label}')) document.querySelector('.side-nav-more')?.click();
          await sleep(100);
          [...document.querySelectorAll('.side-nav > button')].find(b => (b.querySelector('.side-nav-label')?.textContent ?? '').startsWith('${label}'))?.click();
          window.scrollTo(0, 0);
        })()`);
        await sleepMs(label === '天賦樹' ? 1500 : 650);
        const res = await win.webContents.executeJavaScript(PAGE_CHECK) as Record<string, unknown>;
        vp = `${res.innerW}x${res.innerH}`;
        pages[label] = res;
        if (w === 900 && z === 1.5 && (label === '總覽' || label === '體檢與加強')) await shot(win, out, `size-900-150-${label === '總覽' ? 'overview' : 'checkup'}`);
        if (w === 900 && z === 1 && label === '總覽') await shot(win, out, 'size-900-100-overview');
      }
      // 面板與導覽(首次導覽)也要不跑版:900x600 @150%(=600x400 CSS px)開 ⚙ 面板
      let drawer: unknown;
      await win.webContents.executeJavaScript(`document.querySelector('.gear-btn').click()`);
      await sleepMs(400);
      drawer = await win.webContents.executeJavaScript(`(() => { const d = document.querySelector('.drawer'); const r = d.getBoundingClientRect(); return { w: Math.round(r.width), right: Math.round(r.right), vw: window.innerWidth, hScroll: d.scrollWidth > d.clientWidth, docHScroll: document.documentElement.scrollWidth > window.innerWidth + 1 }; })()`);
      if (w === 900 && z === 1.5) await shot(win, out, 'size-900-150-drawer');
      await win.webContents.executeJavaScript(`document.querySelector('.drawer header .icon').click()`);
      rows.push({ size: `${w}x${h}`, zoom: z, viewportCss: vp, drawer, pages });
    }
  }
  win.webContents.setZoomFactor(1);
  win.setContentSize(w0, h0);
  await sleepMs(500);
  fs.writeFileSync(png(out, 'layout').replace(/\.png$/i, '.json'), JSON.stringify(rows, null, 2));
  const bad = rows.flatMap(r => Object.entries(r.pages as Record<string, Record<string, unknown>>)
    .filter(([, p]) => p.hScroll || (p.clipped as string[]).length || (p.ellipsisNoTitle as string[]).length)
    .map(([k, p]) => `${r.size}@${r.zoom} ${k}: ${p.hScroll ? 'hscroll ' : ''}${(p.clipped as string[]).join('|')} ${(p.ellipsisNoTitle as string[]).join('|')}`));
  return { combos: rows.length, bad };
}
