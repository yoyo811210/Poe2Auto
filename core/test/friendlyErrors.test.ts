import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { friendlyError } from '../src/index.ts';

// #331 P0-3:5 種常見錯誤都要有「原因 + 下一步」。
const NEXT_ZH = /請|再按|重新|改貼|改用/;
const NEXT_EN = /Please|Wait|Make sure|Check|Paste|Try|restart|use a/i;

test('empty code: cause + next step (zh/en)', () => {
  const e = new Error('bad json: empty build code');
  const zh = friendlyError(e, 'zh'), en = friendlyError(e, 'en');
  assert.match(zh, /空的/); assert.match(zh, NEXT_ZH);
  assert.match(en, /empty/); assert.match(en, NEXT_EN);
});

test('bad format: says what happened, what to do, and that the input is kept', () => {
  for (const m of ['zlib uncompress failed', 'base64 decode error', 'bad json: x']) {
    const zh = friendlyError(new Error(m), 'zh');
    assert.match(zh, /格式不對|被截斷/); assert.match(zh, NEXT_ZH); assert.match(zh, /還留在輸入框/);
    const en = friendlyError(new Error(m), 'en');
    assert.match(en, /wrong format|cut off/); assert.match(en, NEXT_EN); assert.match(en, /still in the box/);
  }
});

test('engine not ready: cause + wait/restart advice', () => {
  for (const m of ['PoB did not start in time', 'worker exited', 'engine not ready', 'pool closed']) {
    const zh = friendlyError(new Error(m), 'zh');
    assert.match(zh, /還沒準備好/); assert.match(zh, /等幾秒/); assert.match(zh, /重新開啟/);
    assert.match(friendlyError(new Error(m), 'en'), /not ready[\s\S]*Wait/);
  }
});

test('link unreadable (desktop/src/main.ts) and market rate limit (desktop/src/tradeApi.ts) messages carry cause + next step', () => {
  const main = readFileSync(new URL('../../desktop/src/main.ts', import.meta.url), 'utf8');
  assert.match(main, /連結讀不到：\$\{link\.site\} 回應 \$\{res\.status\}，連結可能已失效或被刪除。請回到原頁面確認連結還開得起來，或改貼分享碼本身。/);
  assert.match(main, /Check it still opens in a browser, or paste the build code itself/);
  const trade = readFileSync(new URL('../../desktop/src/tradeApi.ts', import.meta.url), 'utf8');
  assert.match(trade, /市集暫時限制查詢（查太頻繁，官方要求稍等）。請等 \$\{secs\} 秒再按搜尋/);
  assert.match(trade, /Wait \$\{secs\} s before searching again/);
});

test('a failed import never overwrites the input box (App.tsx run(): setCode only on success paths)', () => {
  const app = readFileSync(new URL('../../web/src/App.tsx', import.meta.url), 'utf8');
  const start = app.indexOf('async function run(');
  assert.ok(start > 0);
  const body = app.slice(start, app.indexOf('async function loadPlan(', start));
  const catchAt = body.indexOf('catch');
  assert.ok(catchAt > 0);
  assert.ok(!/setCode\(/.test(body.slice(catchAt)), 'the catch branch must not touch the input box');
});
