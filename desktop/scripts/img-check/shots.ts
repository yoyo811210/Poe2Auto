// 圖片逐位置檢查:打包時取代 src/smoke.ts(見 run.mjs)。市集一律回示範資料,官方市集網域全部擋掉。
import { app, BrowserWindow, ipcMain, net, protocol, session } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import type { ItemsService } from '../../src/items.ts';
import artMap from '../../../shared/art-map.json';

const OFFICIAL = /pathofexile\.(com|tw)/i;
const blocked: string[] = [];
const guard = <F extends (input: any, init?: any) => any>(real: F) => ((input: any, init?: any) => {
  const url = String(input?.url ?? input);
  if (OFFICIAL.test(url)) { blocked.push(url); return Promise.reject(new Error('img-check: official API blocked')); }
  return real(input, init);
}) as F;
globalThis.fetch = guard(globalThis.fetch);
app.whenReady().then(() => { net.fetch = guard(net.fetch.bind(net)); });

const bases = (artMap as unknown as { bases: Record<string, [string, number, number]> }).bases;
const art = (base: string) => { const [p, w, h] = bases[base]; return { path: p, w, h }; };
const listing = (id: string, name: string, base: string, amount: number, currency: string) => ({
  id, name, typeLine: base, base, rarity: 'RARE', art: art(base), price: { amount, currency }, seller: '示範賣家', whisper: '@demo hi',
  props: [], mods: [{ kind: 'explicit', text: '+80 to maximum Life' }], eval: { ok: true, dpsPct: 5, ehpPct: 8, life: 80 },
});
const LISTINGS = [
  listing('a', '示範一', 'Ruby Ring', 12, 'exalted'),
  listing('b', '示範二', 'Sapphire Ring', 2, 'divine'),
  listing('c', '示範三', 'Topaz Ring', 30, 'chaos'),
];

const HELPERS = `
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const waitFor = async (fn, ms = 60000) => { const t = Date.now(); while (Date.now() - t < ms) { const v = fn(); if (v) return v; await sleep(100); } throw new Error('timeout ' + fn); };
  const $ = s => document.querySelector(s);
  const $$ = s => [...document.querySelectorAll(s)];
  const setVal = (el, v) => { Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, v); el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); };
  const nav = name => $$('.side-nav button').find(b => b.querySelector('.side-nav-label')?.textContent === name).click();
`;

export async function runSmokeTest(win: BrowserWindow, outPng: string, _sample: string, items?: ItemsService): Promise<number> {
  const noArt = !!process.env.IMG_CHECK_404;
  const dir = path.dirname(outPng);
  const prefix = noArt ? '404' : 'on';
  const report: Record<string, unknown> = {};
  const failed: string[] = [];
  const run = (js: string, w = win) => w.webContents.executeJavaScript(`(async () => {${HELPERS}${js}})()`);
  // 記錄畫面上每張圖的名稱、檔名、是否載入成功,供核對有沒有配錯。
  const record = async (name: string, w = win) => {
    report[name] = await run(`return {
      images: $$('img').filter(i => i.getClientRects().length).map(i => [i.alt, i.getAttribute('src').split('/').pop(), i.complete && i.naturalWidth > 0]),
      placeholders: $$('.fixed-art.empty, .icon-placeholder, .icon-fallback').filter(e => e.getClientRects().length).map(e => e.getAttribute('title') || e.getAttribute('aria-label') || e.textContent),
    };`, w);
  };
  const shot = async (name: string, w = win) => {
    await new Promise(r => setTimeout(r, 1500));
    await record(name, w);
    for (let i = 0; i < 6; i++) {
      try { fs.writeFileSync(path.join(dir, `${prefix}-${name}.png`), (await w.webContents.capturePage()).toPNG()); return; }
      catch { await new Promise(r => setTimeout(r, 500)); }
    }
    failed.push(`${name}: capture`);
  };
  const step = async (name: string, fn: () => Promise<void>) => {
    try { await fn(); } catch (err) { failed.push(`${name}: ${String(err)}`); }
  };

  ipcMain.removeHandler('trade:leagues');
  ipcMain.handle('trade:leagues', () => ({ ok: true, value: [{ id: 'Demo', text: '示範聯盟' }] }));
  ipcMain.removeHandler('trade:search');
  ipcMain.handle('trade:search', (_e, req: { previewOnly?: boolean }) => ({
    ok: true,
    value: {
      url: '', league: 'Demo', kind: 'weighted', filterCount: 1, mods: [{ id: 'demo', text: '+# to maximum Life', weight: 1 }],
      ...(req.previewOnly ? {} : { total: LISTINGS.length, listings: LISTINGS, pending: [] }),
    },
  }));
  session.defaultSession.webRequest.onBeforeRequest({ urls: ['<all_urls>', 'file://*/*'] }, (d, done) =>
    done({ cancel: OFFICIAL.test(d.url) || (noArt && /\/tree-art\/Classes/.test(d.url)) }));
  if (noArt) {
    protocol.unhandle('poe2art');
    protocol.handle('poe2art', () => new Response(null, { status: 404 }));
  }

  if (win.webContents.isLoading()) await new Promise<void>(r => win.webContents.once('did-finish-load', () => r()));
  await run(`localStorage.setItem('poe2auto:lang', 'zh');`);
  const reloaded = new Promise<void>(r => win.webContents.once('did-finish-load', () => r()));
  win.webContents.reload();
  await reloaded;
  win.setContentSize(1280, 900);

  await step('start', async () => {
    await run(`await waitFor(() => $$('.hero-pob .pob-list button').length >= 3);`);
    await shot('pob-start');
  });
  await step('overview', async () => {
    await run(`(await waitFor(() => $$('button').find(b => b.textContent.includes('試用範例')))).click(); await waitFor(() => $('.cards') && !$('main.loading'));`);
    await shot('overview-sidebar-resist');
  });
  await step('resist', async () => {
    await run(`$('.checkup-tab').click(); await waitFor(() => $('.ck-subs')); await waitFor(() => !$('.ck-todo .muted'), 180000);
      $$('.ck-subs button').find(b => b.textContent === '數字與風險').click(); await sleep(500);
      ($('.check-title svg')?.closest('li') ?? $('.ck-detail')).scrollIntoView();`);
    await shot('resist-checkup');
  });
  await step('resist-detail', async () => {
    await run(`nav('總覽'); await sleep(500); $$('details summary').find(s => s.textContent.includes('詳細數值'))?.click(); await sleep(500);
      ($('.check-title svg') ?? $('.resist-label')).scrollIntoView({ block: 'center' });`);
    await shot('resist-detail');
  });
  await step('market', async () => {
    await run(`$('.checkup-tab').click(); await waitFor(() => $('.ck-subs'));
      $$('.ck-subs button').find(b => b.textContent === '裝備與符文').click();
      (await waitFor(() => $('.gear-cards .trade-btn'))).click();
      await waitFor(() => $('.market-card .trade-mods li'));
      $('.market-actions .primary').click(); await waitFor(() => $$('.listing').length === 3); window.scrollTo(0, 0);`);
    await shot('market-top');
    await run(`$('.listing-grid').scrollIntoView();`);
    await shot('market-price');
    for (const cur of ['any', 'exalted_divine', 'divine', 'chaos']) {
      await run(`window.scrollTo(0, 0); setVal($$('.trade-price select')[0], '${cur}'); await sleep(300);`);
      await shot(`currency-${cur}`);
      report[`currencyIcons-${cur}`] = await run(`return $$('.trade-price')[0].querySelectorAll('.fixed-art').length;`);
    }
    // 左側欄位的滑過提示。
    await run(`const el = $('.market-slot .item-icon'); const r = el.getBoundingClientRect();
      el.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, clientX: r.x + 10, clientY: r.y + 10 }));`);
    await shot('market-slot-hover');
    await run(`$('.market-slot .item-icon').dispatchEvent(new MouseEvent('mouseout', { bubbles: true }));`);
  });
  await step('budget', async () => {
    await run(`const buttons = $$('.listing-foot button').filter(b => b.textContent.includes('加入預算組合'));
      buttons.forEach(b => b.click()); await waitFor(() => $('.budget-combo'));`);
    await run(`setVal($('.budget-combo input'), '1000'); await waitFor(() => $('.budget-combo table')); $('.budget-combo').scrollIntoView({ block: 'center' });`);
    await shot('budget-combo');
  });
  // 逐欄位點左側清單,記錄「目前裝備」圖框內有沒有被裁掉的文字;頭盔/手套/鞋子另外截圖。
  await step('current-item', async () => {
    const count: number = await run(`return $$('.market-slot').length;`);
    const slots: unknown[] = [];
    for (let i = 0; i < count; i++) {
      const info: { label: string; box: number[] | null; clipped: boolean } = await run(`const b = $$('.market-slot')[${i}]; b.click(); await sleep(800); window.scrollTo(0, 0);
        const el = $('.market-item .item-icon'); const text = el?.querySelector('.icon-fallback');
        return { label: b.querySelector('b').textContent, box: el ? [el.clientWidth, el.clientHeight] : null,
          clipped: !!el && !!text && (el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight) };`);
      slots.push(info);
      if (info.clipped) failed.push(`current-item ${info.label}: clipped`);
      const name = ({ 頭盔: 'helmet', 手套: 'gloves', 鞋子: 'boots' } as Record<string, string>)[info.label];
      if (name) await shot(`current-${name}`);
    }
    report.currentItemSlots = slots;
  });
  await step('compare', async () => {
    await run(`$('.compare-tab').click(); await waitFor(() => $$('.compare .pob-list button').length >= 3); window.scrollTo(0, 0);`);
    await shot('pob-list');
    await run(`$$('.compare .pob-list button').find(b => b.innerText.includes('Demo Deadeye')).click();
      await waitFor(() => $('.compare .snap-table')); window.scrollTo(0, 0);`);
    await shot('compare');
    await run(`$('.snap-gear')?.scrollIntoView();`);
    await shot('compare-gear');
  });
  await step('itemcheck', async () => {
    await run(`$('.check-tab').click(); await waitFor(() => $('.item-check textarea'));
      setVal($('.item-check textarea'), 'Item Class: Rings\\nRarity: Rare\\nDoom Loop\\nRuby Ring\\n--------\\nItem Level: 75\\n--------\\n+25% to Fire Resistance (implicit)\\n--------\\n+80 to maximum Life\\n+40% to Cold Resistance');
      await sleep(100); $('.item-check .row .primary').click(); await waitFor(() => $('.item-eval-table tbody tr'));`);
    await shot('itemcheck');
    // 腰帶欄有裝備:左右兩邊都要有圖。
    await run(`setVal($('.item-check textarea'), 'Item Class: Belts\\nRarity: Rare\\nDemo Cord\\nHeavy Belt\\n--------\\nItem Level: 75\\n--------\\n+80 to maximum Life');
      await sleep(100); $('.item-check .row .primary').click(); await waitFor(() => $('.item-check').innerText.includes('Demo Cord，') && $('.item-eval-table tbody tr'));
      $('.item-verdict').scrollIntoView({ block: 'center' });`);
    await shot('itemcheck-belt');
  });
  await step('popup', async () => {
    const code: string = await run(`return $('.import textarea').value;`);
    const ring = ['Item Class: Rings', 'Rarity: Rare', 'Doom Loop', 'Ruby Ring', '--------', 'Item Level: 75', '--------',
      '+25% to Fire Resistance (implicit)', '--------', '+80 to maximum Life', '+40% to Cold Resistance'].join('\n');
    const popup = await items?.smokePopup(ring, code);
    if (!popup) throw new Error('no popup');
    await shot('popup', popup);
    const belt = ['Item Class: Belts', 'Rarity: Rare', 'Demo Cord', 'Heavy Belt', '--------', 'Item Level: 75', '--------', '+80 to maximum Life'].join('\n');
    const second = await items?.smokePopup(belt, code);
    if (second) { await new Promise(r => setTimeout(r, 2000)); await shot('popup-belt', second); }
  });
  await step('toolbox', async () => {
    await run(`$('.toolbox-btn').click(); await waitFor(() => $('.tb-tab'));`);
    const n: number = await run(`return $$('.tb-tab').length;`);
    for (let i = 0; i < n; i++) {
      await run(`$$('.tb-tab')[${i}].click(); await sleep(2000);`);
      await shot(`toolbox-${i}`);
    }
    // 做裝求解與物價頁的數字卡(.cr-stat / .ec-stat)和金額幣別圖。
    await run(`$$('.tb-tab')[3].click(); await sleep(500);
      $$('.tb-body > div:not([hidden]) button').find(b => b.textContent === '只看匯率')?.click(); await sleep(6000);`);
    await shot('toolbox-econ-rates');
  });

  report.failed = failed;
  report.blockedOfficialRequests = blocked;
  fs.writeFileSync(path.join(dir, `${prefix}-report.json`), JSON.stringify(report, null, 1));
  console.log('[img-check]', prefix, failed.length ? failed.join(' | ') : 'all steps ok');
  return failed.length ? 1 : 0;
}
