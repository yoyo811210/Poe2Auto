// #333 總覽:萬為單位、算不出來顯示「—」、屬性預設 ≤ 12 行
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wan, firstRows, STAT_PREVIEW_ROWS } from '../src/format.ts';

test('wan:萬/億換算;不是數字顯示「—」而不是 0', () => {
  assert.equal(wan(12_500_000), '1,250 萬');
  assert.equal(wan(25_000), '2.5 萬');
  assert.equal(wan(9_999), '9,999');
  assert.equal(wan(150_000_000), '1.50 億');
  assert.equal(wan(undefined), '—');
  assert.equal(wan(NaN), '—');
  assert.equal(wan('x'), '—');
});

test('屬性預設最多 12 行(分隔線不算),結尾不留分隔線', () => {
  const rows: object[] = Array.from({ length: 30 }, (_, i) => (i % 5 === 4 ? { sep: true } : { label: `r${i}` }));
  const out = firstRows(rows, STAT_PREVIEW_ROWS);
  assert.equal(out.filter(r => !('sep' in r)).length, 12);
  assert.ok(!('sep' in out[out.length - 1]));
  assert.equal(firstRows(rows.slice(0, 3), 12).length, 3);
});
