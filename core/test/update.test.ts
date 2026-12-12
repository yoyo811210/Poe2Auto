// PoB auto-update: a fake release built from the local engine, served by a fake fetch.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PobUpdater, compareVersions, engineFiles, parseManifest, selfTestEngine } from '../src/pobUpdate.ts';

const ENGINE = fileURLToPath(new URL('../../engine', import.meta.url));
const POB = path.join(ENGINE, 'PathOfBuilding-PoE2');
const SAMPLE = fs.readFileSync(new URL('../fixtures/sample-build.txt', import.meta.url), 'utf8').trim();
const RAW = 'https://raw.githubusercontent.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/master/';
const sha1 = (b: Buffer | string) => createHash('sha1').update(b).digest('hex');

let tmp: string;
before(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'poe2auto-update-')); });
after(() => { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10 }); });

/**
 * A release manifest matching the local files exactly, except `changed` (path under src/ -> new
 * content). Images are listed too, so the updater has to skip them.
 */
function fakeRelease(version: string, changed: Record<string, string>) {
  const local = parseManifest(fs.readFileSync(path.join(POB, 'manifest.xml'), 'utf8'));
  const lines = local.files
    .filter(f => f.part === 'program' || f.part === 'tree')
    .filter(f => fs.existsSync(path.join(POB, 'src', f.name)))
    .map(f => {
      const body = changed[f.name] ?? fs.readFileSync(path.join(POB, 'src', f.name));
      return `\t<File name="${f.name}" part="${f.part}" sha1="${sha1(body)}" />`;
    });
  const xml = `<?xml version='1.0' encoding='UTF-8'?>\n<PoBVersion>\n\t<Version number="${version}" />\n`
    + `\t<Source part="program" url="https://raw.githubusercontent.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/{branch}/src/" />\n`
    + `\t<Source part="tree" url="https://raw.githubusercontent.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/{branch}/src/" />\n`
    + `${lines.join('\n')}\n</PoBVersion>\n`;
  const requests: string[] = [];
  const fetchFn = (async (input: string | URL) => {
    const url = String(input);
    requests.push(url);
    if (url === `${RAW}manifest.xml`) return new Response(xml);
    const name = decodeURIComponent(url.slice(`${RAW}src/`.length));
    if (url.startsWith(`${RAW}src/`) && changed[name] !== undefined) return new Response(changed[name]);
    return new Response('not found', { status: 404 });
  }) as typeof fetch;
  return { fetchFn, requests };
}

test('manifest parsing and version compare', () => {
  const m = parseManifest(fs.readFileSync(path.join(POB, 'manifest.xml'), 'utf8'));
  assert.match(m.version, /^\d+\.\d+\.\d+$/);
  assert.ok(m.sources.program.includes('{branch}/src/'));
  const files = engineFiles(m);
  assert.ok(files.length > 500 && files.every(f => !/\.(png|zst)$/.test(f.name)), 'images skipped');
  assert.ok(files.some(f => f.name === 'Launch.lua'));
  assert.equal(compareVersions('0.24.0', '0.23.10'), 1);
  assert.equal(compareVersions('0.23.1', '0.23.1'), 0);
  assert.equal(compareVersions('0.9', '0.10'), -1);
  assert.throws(() => parseManifest('<PoBVersion/>'));
});

test('stages a new release, self-tests it, activates it; a broken release is rejected', async () => {
  const marker = '-- poe2auto update test\n';
  const helpers = fs.readFileSync(path.join(POB, 'src', 'Classes', 'TradeHelpers.lua'), 'utf8');
  const good = fakeRelease('99.0.0', { 'Classes/TradeHelpers.lua': marker + helpers });
  const updatesDir = path.join(tmp, 'updates');
  const updater = new PobUpdater({ bundledPob: POB, updatesDir, userAgent: 'test', fetchFn: good.fetchFn });

  assert.equal(updater.activeSrc(), undefined);
  const check = await updater.check();
  assert.equal(check.latest, '99.0.0');
  assert.ok(check.available);

  let last = { done: 0, total: 0, downloaded: 0 };
  const installed = await updater.stage(check, p => { last = p; });
  assert.equal(last.downloaded, 1, 'only the changed file is downloaded');
  assert.equal(last.done, last.total);
  assert.equal(good.requests.filter(u => u.endsWith('.png')).length, 0);
  const staged = path.join(installed.dir, 'src');
  assert.ok(fs.readFileSync(path.join(staged, 'Classes', 'TradeHelpers.lua'), 'utf8').startsWith(marker));
  assert.ok(!fs.existsSync(path.join(staged, 'TreeData', '0_5', 'skills_128_128_BC1.dds.zst')));

  const ok = await selfTestEngine(ENGINE, staged, SAMPLE);
  assert.ok(ok.ok, ok.error);
  // The 0.x sample deals ~730 DPS on PoE2 1.0 data (it was ~910 on Early Access data).
  assert.ok(ok.dps! > 500);

  updater.activate(installed);
  assert.equal(updater.activeSrc(), staged);
  assert.equal(updater.activeVersion(), '99.0.0');
  assert.equal((await updater.check()).available, false, 'already on the newest release');

  // Next release breaks the engine: it must fail the self-test and be skipped from then on.
  const broken = fakeRelease('99.1.0', { 'Launch.lua': 'error("broken release")\n' });
  const updater2 = new PobUpdater({ bundledPob: POB, updatesDir, userAgent: 'test', fetchFn: broken.fetchFn });
  const check2 = await updater2.check();
  assert.ok(check2.available);
  const installed2 = await updater2.stage(check2);
  assert.equal(broken.requests.filter(u => !u.endsWith('manifest.xml')).length, 1, 'unchanged files come from the active update');
  const bad = await selfTestEngine(ENGINE, path.join(installed2.dir, 'src'), SAMPLE);
  assert.equal(bad.ok, false);
  updater2.reject(check2.manifest.id);
  assert.equal(updater2.activeSrc(), staged, 'still on the last good release');
  assert.equal((await updater2.check()).available, false, 'broken release is not offered again');
  assert.ok(!fs.existsSync(installed2.dir), 'broken copy removed');

  updater2.useBundled();
  assert.equal(updater2.activeSrc(), undefined);
});
