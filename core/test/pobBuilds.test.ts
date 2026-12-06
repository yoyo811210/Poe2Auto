// Path of Building save-file reader (desktop/src/pobBuilds.ts), on temp folders only.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';
import { listPobBuilds, pobFolders, readPobBuild } from '../src/pobBuilds.ts';
import { PobWorker } from '../src/worker.ts';

const sampleCode = fs.readFileSync(fileURLToPath(new URL('../fixtures/sample-build.txt', import.meta.url)), 'utf8').trim();
const sampleXml = inflateSync(Buffer.from(sampleCode.replace(/-/g, '+').replace(/_/g, '/'), 'base64')).toString('utf8');
const docs = fs.mkdtempSync(path.join(os.tmpdir(), 'poe2auto-pob-'));
after(() => fs.rmSync(docs, { recursive: true, force: true }));

const userPath = path.join(docs, 'Path of Building (PoE2)');
const builds = path.join(userPath, 'Builds');
const custom = path.join(docs, 'MyPoB');
fs.mkdirSync(path.join(builds, 'Leveling'), { recursive: true });
fs.mkdirSync(custom, { recursive: true });
fs.writeFileSync(path.join(builds, 'Leveling', 'Ranger LA.xml'), sampleXml);
fs.writeFileSync(path.join(builds, 'PoE1 build.xml'), '<?xml version="1.0"?><PathOfBuilding><Build level="90"/></PathOfBuilding>');
fs.writeFileSync(path.join(builds, 'notes.txt'), 'not a build');
fs.writeFileSync(path.join(custom, 'Other.xml'), sampleXml);
fs.writeFileSync(path.join(userPath, 'Settings.xml'), `<?xml version="1.0"?><PathOfBuilding2><Misc buildPath="${custom.replace(/&/g, '&amp;')}"/></PathOfBuilding2>`);

test('finds PoE2 saves in the default and PoB-configured folders, skipping others', () => {
  const folders = pobFolders(docs, []);
  assert.deepEqual(folders.map(f => f.source), ['default', 'pob-settings']);
  assert.ok(folders.every(f => f.exists));
  const list = listPobBuilds(folders);
  assert.deepEqual(list.map(b => b.name).sort(), ['Other', 'Ranger LA']);
  const la = list.find(b => b.name === 'Ranger LA')!;
  assert.equal(la.folder, 'Leveling');
  assert.ok((la.level ?? 0) > 0 && la.className, JSON.stringify(la));
});

test('reads a save as a build code the engine can analyse; refuses files outside the folders', async () => {
  const folders = pobFolders(docs, []);
  const file = path.join(builds, 'Leveling', 'Ranger LA.xml');
  const code = readPobBuild(file, folders);
  assert.equal(inflateSync(Buffer.from(code.replace(/-/g, '+').replace(/_/g, '/'), 'base64')).toString('utf8'), sampleXml);
  assert.throws(() => readPobBuild(path.join(builds, '..', 'Settings.xml'), folders));
  assert.throws(() => readPobBuild(path.join(builds, 'notes.txt'), folders));
  assert.throws(() => readPobBuild(path.join(builds, 'PoE1 build.xml'), folders));
  const w = new PobWorker({ engineDir: fileURLToPath(new URL('../../engine', import.meta.url)) });
  await w.ready;
  try {
    const a = await w.call<{ overview: Record<string, number> }>('analyze', { code });
    assert.ok(Number(a.overview.CombinedDPS) > 0);
  } finally {
    await w.close();
  }
});
