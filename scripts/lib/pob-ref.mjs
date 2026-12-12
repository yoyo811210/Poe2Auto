// 共用:從 PoB-PoE2 子模組的 git 物件解出指定版本的資料檔,交給 luajit(scripts/pob-data-stats.lua)統計。
// 只讀 git 物件,不 checkout、不改子模組。解出的檔案快取在 .cache/pob-1.0-audit/refs/<sha>/(gitignored)。
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const SUB = path.join(ROOT, 'engine', 'PathOfBuilding-PoE2');
export const SUB_PATH = 'engine/PathOfBuilding-PoE2';
export const GITHUB = 'https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2.git';
export const CACHE = path.join(ROOT, '.cache', 'pob-1.0-audit');
const LUA_HELPER = path.join(ROOT, 'scripts', 'pob-data-stats.lua');

export const git = (cwd, a, extra = {}) => execFileSync('git', a, { cwd, encoding: 'utf8', maxBuffer: 1 << 30, ...extra });
export const tryGit = (cwd, a) => { try { return git(cwd, a, { stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return null; } };

/** superproject 在 rev 鎖定的子模組 commit;rev 為 null 時讀 index(含已 git add 尚未 commit 的指標)。 */
export function pinAt(rev) {
  const line = rev ? tryGit(ROOT, ['ls-tree', rev, SUB_PATH]) : tryGit(ROOT, ['ls-files', '--stage', SUB_PATH]);
  return line ? (line.match(/\b[0-9a-f]{40}\b/) || [null])[0] : null;
}

/** ref(tag、分支、sha)→ commit sha;fetch=true 時本機缺 tag 會從 GitHub 只抓該 tag。 */
export function resolveRef(ref, { fetch = false } = {}) {
  let sha = tryGit(SUB, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]);
  if (!sha && fetch && /^v\d/.test(ref)) {
    git(SUB, ['fetch', '--no-tags', GITHUB, `refs/tags/${ref}:refs/tags/${ref}`], { stdio: 'inherit' });
    sha = tryGit(SUB, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]);
  }
  if (!sha) throw new Error(`子模組內找不到 ${ref};請加 --fetch 從 GitHub 取得該 tag`);
  return sha;
}

/** 解出 sha 的資料檔並統計;detail=true 另輸出寶石 id→名稱、天賦節點 id→名稱。 */
export function extract(sha, { detail = false } = {}) {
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
  const luaArgs = [LUA_HELPER, dir, treeFolders.join(',')];
  if (detail) luaArgs.push('detail');
  const json = execFileSync('luajit', luaArgs, { encoding: 'utf8', maxBuffer: 1 << 30 });
  return { treeFolders, version, stats: JSON.parse(json) };
}
