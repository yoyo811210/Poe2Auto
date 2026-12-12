#!/usr/bin/env node
// PoE2 1.0 遷移映射表:比對 PoB-PoE2 升級前後的資料,產生 shared/migration-1.0.json。
// 全部由資料差集產生,不手寫:
//   - 天賦:舊版樹(預設 0_5)有、1.0 樹(1_0)沒有的節點 id;同 id 但名稱不同的節點
//   - 寶石:同 gameId 名稱改變(更名)、舊版有新版無(移除)
//   - 基底、獨特:舊版有、新版沒有的名稱
//   - 官方 patch notes「X: Has been renamed to Y」(讀 .cache/pob-1.0-audit/web 的快取,不連網)
//
// 用法:node scripts/update-migration-1.0.mjs [--old <ref>] [--new <ref>] [--from-tree 0_5] [--to-tree 1_0]
//   --old 預設 master 鎖定的子模組 commit;--new 預設目前 index 鎖定的子模組 commit。
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, CACHE, pinAt, resolveRef, extract } from './lib/pob-ref.mjs';

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };

const oldSha = resolveRef(opt('--old', pinAt('master')));
const newSha = resolveRef(opt('--new', pinAt(null)));
const fromTree = opt('--from-tree', '0_5');
const toTree = opt('--to-tree', '1_0');
if (oldSha === newSha) throw new Error(`--old 與 --new 是同一個 commit(${oldSha}),沒有可比對的差異`);

const O = extract(oldSha, { detail: true });
const N = extract(newSha, { detail: true });
for (const [label, v] of [['old', O], ['new', N]]) if (v.stats.errors.length) throw new Error(`${label} 解析錯誤:${v.stats.errors.join(';')}`);
const oldTree = O.stats.tree[fromTree]?.nodeNames;
const newTree = N.stats.tree[toTree]?.nodeNames;
if (!oldTree) throw new Error(`舊版 ${oldSha.slice(0, 7)} 沒有 TreeData/${fromTree}`);
if (!newTree) throw new Error(`新版 ${newSha.slice(0, 7)} 沒有 TreeData/${toTree}`);

const sortObj = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => Number(a) - Number(b) || a.localeCompare(b)));

// 天賦節點
const passivesRemoved = {};
const passivesRenamed = {};
for (const [id, n] of Object.entries(oldTree)) {
  const m = newTree[id];
  if (!m) passivesRemoved[id] = n.name;
  else if (m.name !== n.name) passivesRenamed[id] = { from: n.name, to: m.name };
}
const notableOrKeystone = (id) => oldTree[id].notable || oldTree[id].keystone;

// 寶石(以 gameId 為準)
const og = O.stats.gems.byId, ng = N.stats.gems.byId;
const gemsRenamed = {}, gemsRemoved = {};
for (const [id, g] of Object.entries(og)) {
  if (!ng[id]) gemsRemoved[id] = g.name;
  else if (ng[id].name !== g.name) gemsRenamed[id] = { from: g.name, to: ng[id].name };
}
const gemsAdded = Object.keys(ng).filter((id) => !og[id]).length;

const diffNames = (a, b) => { const s = new Set(b); return [...new Set(a)].filter((x) => !s.has(x)).sort(); };

// 官方 patch notes 的更名句(只讀快取)
let patchNoteRenames = null;
const notes = path.join(CACHE, 'web', 'poe2db.tw_us_Version_1.0.0.html');
if (fs.existsSync(notes)) {
  const text = fs.readFileSync(notes, 'utf8').replace(/<[^>]+>/g, ' ').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ');
  patchNoteRenames = [...text.matchAll(/([A-Z][\w' -]{2,40}?) ?:\s*Has been renamed to ([^.,]+?)(?:,|\.)/g)]
    .map((m) => ({ from: m[1].trim(), to: m[2].trim() }))
    .filter((r, i, all) => r.from !== r.to && all.findIndex((x) => x.from === r.from && x.to === r.to) === i);
}

const out = {
  generatedBy: 'scripts/update-migration-1.0.mjs',
  source: { old: oldSha, oldVersion: O.version, new: newSha, newVersion: N.version, fromTree, toTree },
  passives: { removed: sortObj(passivesRemoved), renamed: sortObj(passivesRenamed) },
  gems: { renamed: gemsRenamed, removed: gemsRemoved },
  bases: { removed: diffNames(O.stats.bases.names, N.stats.bases.names) },
  uniques: { removed: diffNames(O.stats.uniques.names, N.stats.uniques.names) },
  patchNoteRenames,
};
const file = path.join(ROOT, 'shared', 'migration-1.0.json');
fs.writeFileSync(file, JSON.stringify(out, null, 1) + '\n');

const removedIds = Object.keys(passivesRemoved);
console.log(`來源:${oldSha.slice(0, 7)}(${O.version})TreeData/${fromTree} → ${newSha.slice(0, 7)}(${N.version})TreeData/${toTree}`);
console.log(`天賦:舊樹 ${Object.keys(oldTree).length} 節點,1.0 樹沒有的 ${removedIds.length}(其中天賦/核心 ${removedIds.filter(notableOrKeystone).length}),同 id 改名 ${Object.keys(passivesRenamed).length}`);
console.log(`寶石:改名 ${Object.keys(gemsRenamed).length}、移除 ${Object.keys(gemsRemoved).length}、新增 ${gemsAdded}`);
console.log(`基底移除 ${out.bases.removed.length};獨特移除 ${out.uniques.removed.length}`);
console.log(`patch notes 更名句:${patchNoteRenames ? patchNoteRenames.length : '(沒有快取,略過)'}`);
console.log(`寫入 ${path.relative(ROOT, file).replace(/\\/g, '/')}`);
