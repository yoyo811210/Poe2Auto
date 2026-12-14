import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitNotices, type Notice } from '../src/notices.ts';

const n = (key: string, priority: 1 | 2 | 3 | 4): Notice => ({ key, priority, node: null });

test('提示區只取優先序最高 1 條,其餘進折疊', () => {
  const { top, rest } = splitNotices([n('warnings', 4), n('preview', 3), n('error', 1), n('clip', 2)]);
  assert.equal(top?.key, 'error');
  assert.deepEqual(rest.map(x => x.key), ['clip', 'preview', 'warnings']);
});

test('同優先序維持傳入順序;沒有提示時不顯示', () => {
  assert.deepEqual(splitNotices([n('a', 3), n('b', 3)]).rest.map(x => x.key), ['b']);
  assert.equal(splitNotices([]).top, undefined);
});
