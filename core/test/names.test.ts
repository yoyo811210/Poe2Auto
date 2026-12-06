import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseZhNames, zhNamesLookValid } from '../src/zhNames.ts';

test('parseZhNames splits bases, uniques and gems and skips non-Chinese rows', () => {
  const nd = [
    { name: '冥使之琴', refName: "Death's Harp", namespace: 'UNIQUE' },
    { name: '雙弦弓', refName: 'Dualstring Bow', namespace: 'ITEM' },
    { name: '閃電箭矢', refName: 'Lightning Arrow', namespace: 'GEM' },
    { name: 'Untranslated', refName: 'Foo', namespace: 'ITEM' },
  ].map(x => JSON.stringify(x)).join('\n') + '\nnot json\n';
  const m = parseZhNames(nd, '2026-12-03');
  assert.deepEqual(m.uniques, { "Death's Harp": '冥使之琴' });
  assert.deepEqual(m.bases, { 'Dualstring Bow': '雙弦弓' });
  assert.deepEqual(m.gems, { 'Lightning Arrow': '閃電箭矢' });
  assert.equal(zhNamesLookValid(m), false, 'too small to be a real export');
});

test('bundled zh-names.json is complete', () => {
  const file = fileURLToPath(new URL('../../shared/zh-names.json', import.meta.url));
  const m = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.ok(zhNamesLookValid(m));
  assert.equal(m.gems['Lightning Arrow'], '閃電箭矢');
});
