// #333 市集搜尋防護:全部用假回應,不連官方 API
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCoalescer, rateLimitWait, secondsLeft, advancedChanges } from '../src/tradeGuard.ts';

test('連點搜尋 5 次只送出 1 次(執行中)', async () => {
  let sent = 0;
  let release!: (v: string) => void;
  const fake = () => { sent++; return new Promise<string>(r => { release = r; }); };
  const coalesce = createCoalescer();
  const ps = [1, 2, 3, 4, 5].map(() => coalesce('same', fake));
  release('ok');
  assert.deepEqual(await Promise.all(ps), ['ok', 'ok', 'ok', 'ok', 'ok']);
  assert.equal(sent, 1);
});

test('1 秒內同條件合併(已完成也一樣),條件不同或超過 1 秒才再送', async () => {
  let t = 1000; let sent = 0;
  const fake = async () => { sent++; return sent; };
  const coalesce = createCoalescer(() => t);
  await coalesce('a', fake);
  t += 500; await coalesce('a', fake);
  assert.equal(sent, 1);
  await coalesce('b', fake);
  assert.equal(sent, 2);
  t += 1500; await coalesce('b', fake);
  assert.equal(sent, 3);
});

test('失敗後也釋放,不會卡住', async () => {
  let t = 0; let sent = 0;
  const coalesce = createCoalescer(() => t);
  await assert.rejects(coalesce('a', async () => { sent++; throw new Error('x'); }));
  t += 2000;
  await coalesce('a', async () => { sent++; return 1; });
  assert.equal(sent, 2);
});

test('限流訊息解析秒數;一般錯誤不是限流', () => {
  assert.equal(rateLimitWait('市集查詢太頻繁，請 7 秒後再試。'), 7);
  assert.equal(rateLimitWait('Too many trade searches; try again in 25 s.'), 25);
  assert.equal(rateLimitWait('市集暫時限制查詢（查太頻繁，官方要求稍等）。請等 60 秒再按搜尋'), 60);
  assert.equal(rateLimitWait('The trade site is limiting our requests (too many in a short time). Wait 12 s before searching again'), 12);
  assert.equal(rateLimitWait('連線逾時'), undefined);
  assert.equal(rateLimitWait(undefined), undefined);
});

test('倒數秒數無條件進位、不為負', () => {
  assert.equal(secondsLeft(5000, 3100), 2);
  assert.equal(secondsLeft(5000, 5000), 0);
  assert.equal(secondsLeft(5000, 9000), 0);
});

test('進階摘要只列非預設值', () => {
  const base = { server: 'tw', league: '', focus: 'balanced', levelCap: true };
  assert.deepEqual(advancedChanges(base, 'tw'), []);
  assert.deepEqual(advancedChanges({ ...base, server: 'intl', focus: 'dps', levelCap: false, league: 'X' }, 'tw'), ['server', 'league', 'focus', 'levelCap']);
});
