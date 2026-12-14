// #332 導覽/頂列/工具箱結構檢查(讀原始碼,不需啟動畫面)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p: string) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');
const app = read('App.tsx');
const toolbox = read('components/toolbox/Toolbox.tsx');

const block = (name: string) => app.split(`const ${name}: NavPage[] = [`)[1]?.split('\n  ];')[0] ?? '';
const ids = (b: string) => [...b.matchAll(/\{ id: '(\w+)'/g)].map(m => m[1]);

test('導覽常駐項目 = 9(我的配裝 5 + 變強 3 + 換流派 1)', () => {
  assert.equal(ids(block('mainPages')).length, 5);
  assert.equal(ids(block('improvePages')).length, 3);
  assert.match(app, /className=\{`switch-tab /);
});

test('更多▾ 收 4 頁;做裝只在導覽出現一次', () => {
  assert.deepEqual(ids(block('morePages')), ['check', 'leveling', 'compare', 'workshop']);
  const all = [...ids(block('mainPages')), ...ids(block('improvePages')), ...ids(block('morePages'))];
  assert.equal(all.filter(x => x === 'craft').length, 1);
});

test('市集改名換裝備並保留舊名小字;沒有舊的「做裝指南」入口', () => {
  assert.match(app, /t\('換裝備'.*legacy: t\('原：市集'/s);
  assert.doesNotMatch(app, /label: t\('做裝指南'/);
});

test('工具箱剩 4 項,沒有做裝求解', () => {
  assert.equal([...toolbox.matchAll(/\{ id: '\w+', icon:/g)].length, 4);
  assert.doesNotMatch(toolbox, /zh: '做裝求解'|CraftTab/);
});

test('頂列:分析在空白時停用;來源▾ 與 ⋯更多 為下拉選單', () => {
  assert.match(app, /disabled=\{busy \|\| !code\.trim\(\)\}/);
  assert.match(app, /className="source-menu"/);
  assert.match(app, /className="more-menu"/);
});

test('SetsBar 獨立於角色列之外', () => {
  const charSection = app.split('<section className="character">')[1].split('</section>')[0];
  assert.doesNotMatch(charSection, /SetsBar/);
});
