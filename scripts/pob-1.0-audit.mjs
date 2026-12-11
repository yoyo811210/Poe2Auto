#!/usr/bin/env node
// #291 實測:PoB-PoE2 子模組升級前後是否已含 PoE2 1.0 資料(唯讀、可重跑)。
//
// 用法(在 repo 根目錄):
//   node scripts/pob-1.0-audit.mjs [--refs v0.23.1,<舊鎖定>,<新鎖定>] [--fetch] [--offline] [--out 報告.md]
//
// 預設比對三個版本:
//   v0.23.1  官方 tag
//   master   主分支 superproject 鎖定的子模組 commit(升級前實際使用的版本)
//   index    目前分支 superproject 鎖定(含已暫存)的子模組 commit(升級後)
// --fetch    本機缺少 tag 時,從 GitHub 只抓該 tag(git fetch --no-tags <url> refs/tags/X)
// --offline  不連網,只用 .cache/pob-1.0-audit/web 內既有的網頁快取
//
// 節制連線:每個外部網頁一輩子只抓一次,存到 .cache/pob-1.0-audit/web/(已在 .gitignore),
// 之後重跑都讀快取;兩次請求間隔 2 秒。不碰 GGG 官方市集 API。
// 本腳本只讀 git 物件與網頁快取,不改專案資料轉換、不改傷害計算。

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SUB = path.join(ROOT, 'engine', 'PathOfBuilding-PoE2');
const SUB_PATH = 'engine/PathOfBuilding-PoE2';
const GITHUB = 'https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2.git';
const CACHE = path.join(ROOT, '.cache', 'pob-1.0-audit');
const LUA_HELPER = path.join(ROOT, 'scripts', 'pob-data-stats.lua');
const PAGES = {
  versionUs: 'https://poe2db.tw/us/Version_1.0.0',
  versionTw: 'https://poe2db.tw/tw/Version_1.0.0',
  daggersUs: 'https://poe2db.tw/us/Daggers',
};
const SAMPLE_N = 5;

const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
const flag = (k) => args.includes(k);

const git = (cwd, a, extra = {}) => execFileSync('git', a, { cwd, encoding: 'utf8', maxBuffer: 1 << 30, ...extra });
const tryGit = (cwd, a) => { try { return git(cwd, a, { stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return null; } };

const log = [];
const out = (s = '') => { log.push(s); };

// ---------- 版本解析 ----------
function pinAt(rev) {
  // rev 為 null 時讀 superproject 的 index(含已 git add 尚未 commit 的子模組指標)
  const line = rev ? tryGit(ROOT, ['ls-tree', rev, SUB_PATH]) : tryGit(ROOT, ['ls-files', '--stage', SUB_PATH]);
  return line ? (line.match(/\b[0-9a-f]{40}\b/) || [null])[0] : null;
}
function resolveRef(ref) {
  let sha = tryGit(SUB, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]);
  if (!sha && flag('--fetch') && /^v\d/.test(ref)) {
    git(SUB, ['fetch', '--no-tags', GITHUB, `refs/tags/${ref}:refs/tags/${ref}`], { stdio: 'inherit' });
    sha = tryGit(SUB, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]);
  }
  if (!sha) throw new Error(`子模組內找不到 ${ref};請加 --fetch 從 GitHub 取得該 tag`);
  return sha;
}

// ---------- 解出資料並交給 luajit 統計 ----------
function extract(sha) {
  const dir = path.join(CACHE, 'refs', sha);
  const files = git(SUB, ['ls-tree', '-r', '--name-only', sha, '--', 'src/Data', 'src/TreeData', 'manifest.xml'])
    .split('\n').filter((f) => /^src\/Data\/(Bases|Uniques)\/[^/]+\.lua$/.test(f)
      || /^src\/Data\/(ModItem|Gems|ModRunes)\.lua$/.test(f)
      || /^src\/TreeData\/[^/]+\/tree\.lua$/.test(f) || f === 'manifest.xml');
  if (!fs.existsSync(path.join(dir, '.filelist'))) {
    for (const f of files) {
      const p = path.join(dir, f);
      fs.mkdirSync(path.dirname(p), { recursive: true });
      fs.writeFileSync(p, execFileSync('git', ['show', `${sha}:${f}`], { cwd: SUB, maxBuffer: 1 << 30 }));
    }
    fs.writeFileSync(path.join(dir, '.filelist'), files.join('\n') + '\n');
  }
  const treeFolders = git(SUB, ['ls-tree', '--name-only', sha, 'src/TreeData/']).split('\n').filter(Boolean).map((p) => path.basename(p));
  const manifest = fs.existsSync(path.join(dir, 'manifest.xml')) ? fs.readFileSync(path.join(dir, 'manifest.xml'), 'utf8') : '';
  const version = (manifest.match(/<Version number="([^"]+)"/) || [])[1] || '?';
  const json = execFileSync('luajit', [LUA_HELPER, dir, treeFolders.join(',')], { encoding: 'utf8', maxBuffer: 1 << 30 });
  return { treeFolders, version, stats: JSON.parse(json) };
}

// ---------- 網頁快取(每頁只抓一次) ----------
async function page(key) {
  const url = PAGES[key];
  const file = path.join(CACHE, 'web', url.replace(/^https:\/\//, '').replace(/[^\w.-]+/g, '_') + '.html');
  if (fs.existsSync(file)) return { url, file, html: fs.readFileSync(file, 'utf8'), fetched: false };
  if (flag('--offline')) throw new Error(`--offline 但沒有快取:${url}`);
  await new Promise((r) => setTimeout(r, 2000));
  const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (Poe2Auto data audit; one fetch per page)' } });
  if (!res.ok) throw new Error(`${url} HTTP ${res.status}`);
  const html = await res.text();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, html);
  return { url, file, html, fetched: true };
}
const decode = (s) => s.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&');
const plain = (html) => decode(html.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ');

// 由英文頁抓「New Skill: X.」等清單(取前 N 筆,保留原順序);由繁中頁以相同連結 slug 對出中文名
function listed(usHtml, label, n = SAMPLE_N) {
  const re = new RegExp(`${label}:\\s*([^.]+?)\\s*\\.`, 'g');
  const names = [...plain(usHtml).matchAll(re)].map((m) => m[1].trim());
  return [...new Set(names)].slice(0, n);
}
function zhName(usHtml, twHtml, en) {
  const esc = en.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/'/g, "(?:'|&#39;)");
  const m = usHtml.match(new RegExp(`<a [^>]*href="([^"#]+)"[^>]*>\\s*${esc}\\s*</a>`));
  if (!m) return '';
  const z = twHtml.match(new RegExp(`<a [^>]*href="${m[1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[^>]*>([^<]+)</a>`));
  return z ? decode(z[1]).trim() : '';
}

// ---------- 主流程 ----------
const refsArg = opt('--refs');
const refs = refsArg ? refsArg.split(',') : ['v0.23.1', pinAt('master'), pinAt(null)];
const seen = new Set();
const versions = [];
for (const ref of refs) {
  if (!ref) continue;
  const sha = resolveRef(ref);
  if (seen.has(sha)) continue;
  seen.add(sha);
  const date = git(SUB, ['log', '-1', '--format=%cs', sha]).trim();
  const tags = (tryGit(SUB, ['tag', '--points-at', sha]) || '').split('\n').filter(Boolean).join(',');
  versions.push({ ref, sha, date, tags, ...extract(sha) });
}
const OLD = versions[0];
const NEW = versions[versions.length - 1];

out(`# #291 PoB-PoE2 1.0 實測報告`);
out();
out(`產生指令:\`node scripts/pob-1.0-audit.mjs ${args.join(' ')}\`(產生時間 ${new Date().toISOString()})`);
out();
out(`## 比對版本`);
out();
out(`| 欄 | ref | commit | 日期 | tag | manifest 版本 | TreeData 資料夾 |`);
out(`|---|---|---|---|---|---|---|`);
versions.forEach((v, i) => out(`| ${i} | ${v.ref} | ${v.sha.slice(0, 10)} | ${v.date} | ${v.tags || '-'} | ${v.version} | ${v.treeFolders.join(' ')} |`));
for (const v of versions) if (v.stats.errors.length) out(`\n解析錯誤(${v.ref}):${v.stats.errors.join(';')}`);

const row = (label, f) => `| ${label} | ${versions.map((v) => f(v.stats, v)).join(' | ')} |`;
out();
out(`## 筆數`);
out();
out(`| 類別 | ${versions.map((v) => `${v.tags || v.sha.slice(0, 7)}`).join(' | ')} |`);
out(`|---|${versions.map(() => '---').join('|')}|`);
const allFolders = [...new Set(versions.flatMap((v) => Object.keys(v.stats.tree)))].sort();
for (const f of allFolders) {
  out(row(`天賦樹 ${f} 節點(升華節點)`, (s) => s.tree[f] ? `${s.tree[f].nodes}(${s.tree[f].ascendancyNodes})` : '—'));
  out(row(`天賦樹 ${f} 職業/升華`, (s) => s.tree[f] ? `${s.tree[f].classes}/${s.tree[f].ascendancies}` : '—'));
}
out(row('基底 itemBases', (s) => s.bases.total));
out(row('　其中 Dagger 基底', (s) => s.bases.byType.Dagger || 0));
out(row('　其中 One Hand Sword / Two Hand Sword', (s) => `${s.bases.byType['One Hand Sword'] || 0} / ${s.bases.byType['Two Hand Sword'] || 0}`));
out(row('獨特(Uniques/*.lua)', (s) => s.uniques.total));
out(row('詞綴 ModItem(前綴/後綴)', (s) => `${s.mods.total}(${s.mods.prefix}/${s.mods.suffix})`));
out(row('技能寶石(主動)', (s) => s.gems.active));
out(row('輔助寶石', (s) => s.gems.support));
out(row('其他寶石條目', (s) => s.gems.other));
out(row('符文/鑲嵌物 ModRunes', (s) => s.runes.total));
for (const t of [...new Set(versions.flatMap((v) => Object.keys(v.stats.runes.byType)))].sort())
  out(row(`　其中 ${t}`, (s) => s.runes.byType[t] || 0));

// ---------- 抽樣 ----------
const us = await page('versionUs');
const tw = await page('versionTw');
const dg = await page('daggersUs');
out();
out(`## 外部頁面(快取,每頁只抓一次)`);
out();
for (const p of [us, tw, dg]) {
  const title = decode((p.html.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || '').trim();
  out(`- ${p.url} → 標題「${title}」,${p.fetched ? '本次抓取' : '讀快取'} \`${path.relative(ROOT, p.file).replace(/\\/g, '/')}\``);
}

const has = (list, name) => list.includes(name);
function sampleTable(title, names, pick) {
  out();
  out(`### ${title}`);
  out();
  out(`| 名稱 | 繁中名(poe2db/tw) | ${versions.map((v) => v.tags || v.sha.slice(0, 7)).join(' | ')} | 升級後 src/ 全文 git grep 命中檔數 |`);
  out(`|---|---|${versions.map(() => '---').join('|')}|---|`);
  const res = names.map((n) => {
    const inV = versions.map((v) => has(pick(v.stats), n));
    const hits = (tryGit(SUB, ['grep', '-F', '-l', n, NEW.sha, '--', 'src']) || '').split('\n').filter(Boolean).length;
    out(`| ${n} | ${zhName(us.html, tw.html, n) || '—'} | ${inV.map((b) => (b ? '有' : '無')).join(' | ')} | ${hits} |`);
    return { n, inOld: inV[0], inNew: inV[inV.length - 1] };
  });
  return res;
}
function verdictBySamples(res) {
  const newOnly = res.filter((r) => r.inNew && !r.inOld).length;
  const inNew = res.filter((r) => r.inNew).length;
  if (res.length === 0) return ['無法判定', '外部頁面沒有可抽樣的名稱'];
  if (inNew === 0) return ['仍是舊版', `${res.length} 個 1.0 新增名稱在升級後資料中 0 筆出現`];
  if (inNew === res.length && newOnly === res.length) return ['已含 1.0', `${res.length}/${res.length} 個 1.0 新增名稱升級後出現、升級前不存在`];
  return ['無法判定', `升級後出現 ${inNew}/${res.length}、其中升級前不存在 ${newOnly}/${res.length}`];
}

out();
out(`## 抽樣比對(名稱取自 poe2db.tw/us/Version_1.0.0 原順序前 ${SAMPLE_N} 筆,中文名以同一連結對照 /tw 頁)`);
const verdicts = [];

// 天賦樹
{
  const t = NEW.stats.tree['1_0'];
  const oldHas = !!OLD.stats.tree['1_0'];
  const cls = t ? t.classNames.join(', ') : '';
  const ok = t && t.nodes > 0 && !oldHas;
  verdicts.push(['天賦樹', ok ? '已含 1.0' : (t ? '無法判定' : '仍是舊版'),
    t ? `升級後有 TreeData/1_0(${t.nodes} 節點、${t.classes} 職業:${cls}),升級前${oldHas ? '已有' : '沒有'} 1_0` : '升級後沒有 TreeData/1_0']);
}

// 基底:Daggers 頁的 whiteitem 名單
{
  const names = [...new Set([...dg.html.matchAll(/<a [^>]*class="whiteitem Dagger"[^>]*>([^<]+)<\/a>/g)].map((m) => decode(m[1]).trim()))];
  const missingOld = names.filter((n) => !OLD.stats.bases.names.includes(n));
  const cover = versions.map((v) => `${v.tags || v.sha.slice(0, 7)} ${names.filter((n) => v.stats.bases.names.includes(n)).length}/${names.length}`).join('、');
  out();
  out(`poe2db Daggers 頁 ${names.length} 種基底在 PoB 的覆蓋:${cover};升級前缺的 ${missingOld.length} 種:${missingOld.join(', ')}`);
  const res = sampleTable(`基底(取 poe2db.tw/us/Daggers 中升級前 PoB 沒有的前 ${SAMPLE_N} 種;1.0 頁寫「Added over 20 Dagger base item types」)`, missingOld.slice(0, SAMPLE_N), (s) => s.bases.names);
  const [v, why] = verdictBySamples(res);
  verdicts.push(['基底', v, `${why};poe2db Dagger 覆蓋 ${cover};Dagger 基底數 升級前 ${OLD.stats.bases.byType.Dagger || 0} → 升級後 ${NEW.stats.bases.byType.Dagger || 0}`]);
}

for (const [cat, label, pick] of [
  ['技能寶石', 'New Skill', (s) => s.gems.activeNames],
  ['輔助寶石', 'New Support', (s) => s.gems.supportNames],
  ['獨特', 'New Unique item', (s) => s.uniques.names],
]) {
  const names = listed(us.html, label);
  const res = sampleTable(`${cat}(「${label}: …」)`, names, pick);
  const [v, why] = verdictBySamples(res);
  verdicts.push([cat, v, why]);
}

// 詞綴:1.0 頁「Staff ... up to +4 levels to all Spell Gems (previously +6) ... now prefixes」「Wand ... +3 (previously +4) ... now prefixes」
{
  out();
  out(`### 詞綴(1.0 頁:法杖/魔杖「+N to Level of all Spell Skills」上限下修且改為前綴)`);
  out();
  out(`| 版本 | 魔杖最高 / 類型 | 法杖最高 / 類型 |`);
  out(`|---|---|---|`);
  const summarize = (s, base) => {
    const ms = s.mods.spellLevel.filter((m) => m.bases.split('/').includes(base));
    if (!ms.length) return { max: 0, types: '無此詞綴' };
    return { max: Math.max(...ms.map((m) => m.level)), types: [...new Set(ms.map((m) => m.type))].join('/') };
  };
  for (const v of versions) {
    const w = summarize(v.stats, 'wand'); const st = summarize(v.stats, 'staff');
    out(`| ${v.tags || v.sha.slice(0, 7)} | +${w.max} ${w.types} | +${st.max} ${st.types} |`);
  }
  const w = summarize(NEW.stats, 'wand'); const st = summarize(NEW.stats, 'staff');
  const wOk = w.max === 3 && w.types === 'Prefix';
  const sOk = st.max === 4 && st.types === 'Prefix';
  const anyPrefix = w.types.includes('Prefix') || st.types.includes('Prefix');
  verdicts.push(['詞綴', wOk && sOk ? '已含 1.0' : (!anyPrefix ? '仍是舊版' : '無法判定'),
    `升級後 魔杖 +${w.max} ${w.types}、法杖 +${st.max} ${st.types};1.0 應為 魔杖 +3 Prefix、法杖 +4 Prefix`]);
}

// 符文:「Added new Socketable: X」+「The Legacy of Wanderlust Rune now grants 66% reduced Slowing Potency…」
{
  out();
  out(`### 符文/鑲嵌物`);
  out();
  const socketables = listed(us.html, 'Added new Socketable', 10);
  const res = sampleTable('新鑲嵌物(「Added new Socketable: …」)', socketables, (s) => s.runes.names);
  const legacyRe = /The (Legacy of [^.]+?) Rune now grants (\d+)% ([^(]+?) \(previously/g;
  const legacy = [...plain(us.html).matchAll(legacyRe)].slice(0, SAMPLE_N);
  out();
  out(`| 1.0 頁寫的數值 | ${versions.map((v) => v.tags || v.sha.slice(0, 7)).join(' | ')} |`);
  out(`|---|${versions.map(() => '---').join('|')}|`);
  let legacyNewOk = 0, legacyFound = 0;
  for (const m of legacy) {
    const want = `${m[2]}% ${m[3].trim()}`;
    const cells = versions.map((v) => {
      const lines = v.stats.runes.lines[m[1]];
      if (!lines) return '無此符文';
      return lines.some((l) => l.includes(want)) ? `有「${want}」` : `不同:${lines.join(' / ')}`;
    });
    const nl = NEW.stats.runes.lines[m[1]];
    if (nl) { legacyFound++; if (nl.some((l) => l.includes(want))) legacyNewOk++; }
    out(`| ${m[1]}:${want} | ${cells.join(' | ')} |`);
  }
  const sockOk = res.filter((r) => r.inNew && !r.inOld).length;
  const total = res.length + legacyFound;
  const good = sockOk + legacyNewOk;
  const pinBefore = versions.length > 2 ? versions[versions.length - 2] : null;
  const sockBeforeUpgrade = pinBefore ? res.filter((r) => pinBefore.stats.runes.names.includes(r.n)).length : 0;
  const sameAsPin = pinBefore && JSON.stringify(pinBefore.stats.runes.lines) === JSON.stringify(NEW.stats.runes.lines);
  const v = legacyFound && legacyNewOk === legacyFound && good === total ? '已含 1.0'
    : (legacyFound && legacyNewOk === 0 ? '仍是舊版' : '無法判定');
  verdicts.push(['符文', v,
    `1.0 數值改動符合 ${legacyNewOk}/${legacyFound}(PoB 找得到的 Legacy 符文);新鑲嵌物 ${sockOk}/${res.length} 相對 v0.23.1 新增,但升級前鎖定版已有 ${sockBeforeUpgrade}/${res.length}${pinBefore ? `;ModRunes 內容與升級前鎖定版${sameAsPin ? '完全相同' : '不同'}` : ''}`]);
}

{
  const prev = versions.length > 2 ? versions[versions.length - 2] : OLD;
  out();
  out(`## 升級帶來的新增名稱(${prev.tags || prev.sha.slice(0, 7)} → ${NEW.tags || NEW.sha.slice(0, 7)})`);
  out();
  for (const [label, pick] of [['基底', (s) => s.bases.names], ['主動技能', (s) => s.gems.activeNames], ['輔助', (s) => s.gems.supportNames], ['獨特', (s) => s.uniques.names], ['符文/鑲嵌物', (s) => s.runes.names]]) {
    const before = new Set(pick(prev.stats));
    const added = [...new Set(pick(NEW.stats))].filter((n) => !before.has(n));
    out(`- ${label} +${added.length}:${added.slice(0, 40).join(', ') || '(無)'}${added.length > 40 ? ' …' : ''}`);
  }
}

out();
out(`## 結論(只用三種:已含 1.0/仍是舊版/無法判定)`);
out();
out(`| 類別 | 結論 | 依據 |`);
out(`|---|---|---|`);
for (const [c, v, w] of verdicts) out(`| ${c} | **${v}** | ${w} |`);

const text = log.join('\n') + '\n';
process.stdout.write(text);
if (opt('--out')) fs.writeFileSync(path.resolve(ROOT, opt('--out')), text);
