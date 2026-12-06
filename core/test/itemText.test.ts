import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { looksLikeItemText, toEnglishItemText } from '../src/itemText.ts';
import type { ZhNames } from '../src/zhNames.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const zh = JSON.parse(fs.readFileSync(path.join(root, 'shared/zh-names.json'), 'utf8')) as ZhNames;

const ZH_RING = `物品種類: 戒指
稀有度: 稀有
災難 環
紅玉戒指
--------
需求:
等級: 40
--------
物品等級: 75
--------
+25% 火焰抗性 (implicit)
--------
+80 最大生命
增加 10% 移動速度
攻擊附加 5 至 10 物理傷害
奇怪的詞綴
`;

test('detects copied items', () => {
  assert.ok(looksLikeItemText(ZH_RING));
  assert.ok(looksLikeItemText('Item Class: Rings\nRarity: Rare\nFoo\nRuby Ring\n--------\nItem Level: 1'));
  assert.ok(!looksLikeItemText('eNrtfWt...'));
  assert.ok(!looksLikeItemText(42));
});

test('translates Taiwan client item text to English', () => {
  const r = toEnglishItemText(ZH_RING, zh);
  assert.equal(r.lang, 'zh');
  assert.equal(r.base, 'Ruby Ring');
  assert.match(r.text, /^Rarity: Rare\nRare Item\nRuby Ring\n/);
  assert.match(r.text, /Requires: Level 40/);
  assert.match(r.text, /Item Level: 75/);
  assert.match(r.text, /\+25% to Fire Resistance \(implicit\)/);
  assert.match(r.text, /\+80 to maximum Life/);
  assert.match(r.text, /10% increased Movement Speed/);
  assert.match(r.text, /Adds 5 to 10 Physical Damage to Attacks/);
  assert.deepEqual(r.dropped, ['奇怪的詞綴']);
});

test('passes English text through and strips advanced-copy extras', () => {
  const r = toEnglishItemText('Item Class: Rings\nRarity: Rare\nDoom Loop\nRuby Ring\n--------\n{ Prefix Modifier "Healthy" (Tier: 3) }\n+80(70-89) to maximum Life', zh);
  assert.equal(r.lang, 'en');
  assert.equal(r.base, 'Ruby Ring');
  assert.match(r.text, /\n\+80 to maximum Life$/);
  assert.doesNotMatch(r.text, /Prefix Modifier/);
});

test('recognises waystones', () => {
  assert.ok(toEnglishItemText('Item Class: Waystones\nRarity: Rare\nX\nWaystone (Tier 15)\n--------\nWaystone Tier: 15', zh).isWaystone);
});
