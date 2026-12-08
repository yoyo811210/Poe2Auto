import test from 'node:test';
import assert from 'node:assert/strict';
import { libNote } from '../../web/src/libNote.ts';

const zh = { gem: (s: string) => `寶${s}`, monster: (s: string) => `獸${s}` };
const en = { gem: (s: string) => s, monster: (s: string) => s };

test('library notes stored in Chinese are rebuilt in English', () => {
  assert.equal(libNote("血統輔助：Rakiata's Flow 取代 Heft（DPS +20%）", false, en), "Lineage support: Rakiata's Flow replaces Heft (DPS +20%)");
  assert.equal(libNote('主技能改算「Ice Fragments」（原本的技能本身沒有傷害）', false, en), 'Main skill set to "Ice Fragments" (the first one deals no damage itself)');
  assert.equal(libNote('同伴：Quadrilla（Tame Beast 抓到後的野獸）', false, en), 'Companion: Quadrilla (the beast Tame Beast captures)');
});

test('library notes use translated gem and monster names in Chinese', () => {
  assert.equal(libNote('血統輔助：A 取代 B（DPS +6%）', true, zh), '血統輔助：寶A 取代 寶B（DPS +6%）');
  assert.equal(libNote('幽魂：Wolf（Summon Spectre 綁定的怪物）', true, zh), '幽魂：獸Wolf（寶Summon Spectre綁定的怪物）');
});
