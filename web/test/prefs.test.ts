// 工具偏好(#334):最近用過、主題、導覽已看、顯示最近用過開關。
import test from 'node:test';
import assert from 'node:assert/strict';
import { getRecent, getShowRecent, getTheme, getTourSeen, pushRecent, recordRecent, setShowRecent, setTheme, setTourSeen } from '../src/prefs.ts';

test('最近用過:最新在前、不重複、最多 3 個、不含總覽', () => {
  let l: string[] = [];
  for (const id of ['skills', 'items', 'tree', 'market']) l = pushRecent(l, id);
  assert.deepEqual(l, ['market', 'tree', 'items']);
  assert.deepEqual(pushRecent(l, 'items'), ['items', 'market', 'tree']);
  assert.deepEqual(pushRecent(l, 'overview'), l);
});

test('最近用過:記錄後讀得回來,沒紀錄時是空的', () => {
  assert.deepEqual(getRecent(), []);
  recordRecent('skills'); recordRecent('overview'); recordRecent('items');
  assert.deepEqual(getRecent(), ['items', 'skills']);
});

test('主題預設暗色,切換後保留', () => {
  assert.equal(getTheme(), 'dark');
  setTheme('contrast');
  assert.equal(getTheme(), 'contrast');
  setTheme('dark');
  assert.equal(getTheme(), 'dark');
});

test('導覽預設沒看過,看過後記住,可重置', () => {
  assert.equal(getTourSeen(), false);
  setTourSeen(true);
  assert.equal(getTourSeen(), true);
  setTourSeen(false);
  assert.equal(getTourSeen(), false);
});

test('顯示最近用過預設開啟,可關閉', () => {
  assert.equal(getShowRecent(), true);
  setShowRecent(false);
  assert.equal(getShowRecent(), false);
  setShowRecent(true);
});
