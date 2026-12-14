import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('../../', import.meta.url);
const read = (p: string) => readFileSync(new URL(p, root), 'utf8');
const css = read('web/src/styles.css');
const spec = read('docs/ui-optimization-plan.md');
const start = css.indexOf(':root');
const rootBlock = css.slice(start, css.indexOf('\n}', start));
const v = (name: string) => rootBlock.match(new RegExp('--' + name + ':\\s*([^;]+);'))?.[1].trim();

// 規格書 §2.2 / §3.3 色票 → styles.css :root 變數(逐項對照)
const COLORS: Record<string, string> = {
  bg: '#0a0a0a', panel: '#131210', 'panel-2': '#1b1915', gold: '#d6a84e', 'gold-2': '#f0c873',
  text: '#ece6d8', muted: '#a79f8d', pos: '#7fd27f', warn: '#e0b04a', neg: '#ff5a5a', info: '#8fb7d6',
};
for (const [name, hex] of Object.entries(COLORS)) {
  test(`色票 --${name} = ${hex}(規格書有此值)`, () => {
    assert.equal(v(name)?.toLowerCase(), hex);
    assert.ok(spec.toLowerCase().includes(hex), `規格書找不到 ${hex}`);
  });
}

test('字級 5 級 12/14/16/20/24,間距 4/8/12/16/24,圓角 8/6', () => {
  assert.deepEqual(['fs-1', 'fs-2', 'fs-3', 'fs-4', 'fs-5'].map(v), ['12px', '14px', '16px', '20px', '24px']);
  assert.deepEqual(['sp-1', 'sp-2', 'sp-3', 'sp-4', 'sp-5'].map(v), ['4px', '8px', '12px', '16px', '24px']);
  assert.equal(v('radius'), '8px');
  assert.equal(v('radius-btn'), '6px');
  assert.ok(spec.includes('只用 4 / 8 / 12 / 16 / 24'));
  assert.ok(spec.includes('8(卡片)/ 6(按鈕、輸入框)'));
});

function allCss(dir: URL): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(e =>
    e.isDirectory() ? allCss(new URL(e.name + '/', dir)) : e.name.endsWith('.css') ? [fileURLToPath(new URL(e.name, dir))] : []);
}
test('全站 CSS 沒有小於 12px 的 font-size', () => {
  const files = allCss(new URL('web/src/', root));
  assert.ok(files.length > 1);
  for (const f of files) {
    for (const m of readFileSync(f, 'utf8').matchAll(/font-size:\s*(\d+(?:\.\d+)?)px/g)) {
      assert.ok(Number(m[1]) >= 12, f + ': ' + m[0]);
    }
  }
});

test('提示橫幅(剪貼簿提示/流派庫預覽/PoB 提示)內不放金實心 .primary 按鈕', () => {
  const app = read('web/src/App.tsx');
  const s = app.indexOf('const notices: Notice[]');
  const e = app.indexOf('const noticeArea');
  assert.ok(s > 0 && e > s);
  assert.ok(!/className="primary/.test(app.slice(s, e)), '提示區內仍有 primary 按鈕');
});
