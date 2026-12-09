import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { libNote } from '../../web/src/libNote.ts';

const zh = { gem: (s: string) => `寶${s}`, monster: (s: string) => `獸${s}` };
const en = { gem: (s: string) => s, monster: (s: string) => s };

test('library notes stored in Chinese are rebuilt in English', () => {
  assert.equal(libNote("血統輔助：Rakiata's Flow 取代 Heft（DPS +20%）", false, en), "Lineage support: Rakiata's Flow replaces Heft (DPS +20%)");
  assert.equal(libNote('主技能改算「Ice Fragments」（原本的技能本身沒有傷害）', false, en), 'Main skill set to "Ice Fragments" (the first one deals no damage itself)');
  assert.equal(libNote('同伴：Quadrilla（Tame Beast 抓到後的野獸）', false, en), 'Companion: Quadrilla (the beast Tame Beast captures)');
});

test('no note shipped in library.json stays Chinese in the English UI', () => {
  const notes: string[] = [];
  const walk = (o: unknown): void => {
    if (!o || typeof o !== 'object') return;
    const { warnings } = o as { warnings?: unknown };
    if (Array.isArray(warnings)) notes.push(...warnings.filter((w): w is string => typeof w === 'string'));
    Object.values(o).forEach(walk);
  };
  walk(JSON.parse(readFileSync(new URL('../../shared/library/library.json', import.meta.url), 'utf8')));
  // Same filter as the library detail view: only these notes are displayed.
  const shown = notes.filter(w => /^(同伴：|幽魂：|主技能改算|血統輔助：|Companion: |Spectre: |Main skill set to|Lineage support: )/.test(w));
  assert.ok(shown.length > 0);
  assert.deepEqual(shown.filter(w => /[　-鿿＀-￯]/.test(libNote(w, false, en))), []);
});

test('library notes use translated gem and monster names in Chinese', () => {
  assert.equal(libNote('血統輔助：A 取代 B（DPS +6%）', true, zh), '血統輔助：寶A 取代 寶B（DPS +6%）');
  assert.equal(libNote('幽魂：Wolf（Summon Spectre 綁定的怪物）', true, zh), '幽魂：獸Wolf（寶Summon Spectre綁定的怪物）');
});
