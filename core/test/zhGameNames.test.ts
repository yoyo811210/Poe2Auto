import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (f: string) => JSON.parse(fs.readFileSync(new URL(`../../shared/${f}`, import.meta.url), 'utf8'));

test('every pet in the bundled library and the item property labels have an official Chinese name', () => {
  const zh = read('zh-game-names.json');
  const pets = new Set<string>();
  JSON.stringify(read('library/library.json'), (k, v) => {
    if (k === 'pets') for (const o of v?.options ?? []) pets.add(o.name);
    return v;
  });
  assert.deepEqual([...pets].filter(p => !zh.monsters[p]), []);
  for (const label of ['Armour', 'Evasion Rating', 'Energy Shield', 'Physical Damage', 'Attacks per Second']) assert.ok(zh.labels[label], label);
});
