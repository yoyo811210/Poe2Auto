// App self-update against a fake GitHub (no network): version check, checksum, hosts.
// Run: node --test --experimental-test-module-mocks test/appUpdate.test.ts
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const opened: string[] = [];
mock.module('electron', {
  namedExports: {
    app: { getVersion: () => '1.0.0', isPackaged: true },
    shell: { openExternal: async (u: string) => { opened.push(u); } },
  },
});
const { AppSelfUpdater } = await import('../src/appUpdate.ts');

const installer = Buffer.from('fake installer bytes '.repeat(1000));
const sha = createHash('sha256').update(installer).digest('hex');
const ASSET = 'https://github.com/yoyo811210/Poe2Auto/releases/download/v1.2.0/Poe2Auto-Setup-1.2.0.exe';

function fakeFetch(opts: { tag?: string; digest?: string | null; status?: number; assetUrl?: string; body?: Buffer }) {
  return (async (url: string | URL) => {
    const u = String(url);
    if (u.startsWith('https://api.github.com/')) {
      if (opts.status) return new Response('nope', { status: opts.status });
      return Response.json({
        tag_name: opts.tag ?? 'v1.2.0', body: 'Notes', html_url: 'https://github.com/yoyo811210/Poe2Auto/releases/tag/v1.2.0',
        assets: [{ name: 'Poe2Auto-Setup-1.2.0.exe', size: installer.length, browser_download_url: opts.assetUrl ?? ASSET, digest: opts.digest === undefined ? `sha256:${sha}` : opts.digest }],
      });
    }
    return new Response(opts.body ?? installer, { status: 200 });
  }) as typeof fetch;
}

const make = (fetchFn: typeof fetch, installed = true) => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'poe2auto-upd-'));
  return { u: new AppSelfUpdater({ broadcast: () => {}, fetchFn, version: '1.0.0', installed, tempDir }), tempDir };
};

test('finds a newer release and downloads a verified installer', async () => {
  const { u, tempDir } = make(fakeFetch({}));
  const s = await u.check();
  assert.equal(s.state, 'available');
  assert.equal(s.latest, '1.2.0');
  const d = await u.download();
  assert.equal(d.state, 'ready', d.error);
  assert.deepEqual(fs.readFileSync(path.join(tempDir, 'Poe2Auto-Setup-1.2.0.exe')), installer);
  fs.rmSync(tempDir, { recursive: true, force: true });
});

test('same or older version is up to date; no releases yet is fine', async () => {
  assert.equal((await make(fakeFetch({ tag: 'v1.0.0' })).u.check()).state, 'latest');
  assert.equal((await make(fakeFetch({ tag: 'v0.9.0' })).u.check()).state, 'latest');
  assert.equal((await make(fakeFetch({ status: 404 })).u.check()).state, 'latest');
});

test('a tampered download is rejected and not kept', async () => {
  const { u, tempDir } = make(fakeFetch({ body: Buffer.from('evil') }));
  await u.check();
  const d = await u.download();
  assert.equal(d.state, 'error');
  assert.match(d.error ?? '', /checksum/);
  assert.equal(fs.readdirSync(tempDir).length, 0);
});

test('no checksum or a foreign host: refuse to download', async () => {
  const a = make(fakeFetch({ digest: null })).u;
  await a.check();
  assert.match((await a.download()).error ?? '', /no checksum/);
  const b = make(fakeFetch({ assetUrl: 'https://evil.example.com/Poe2Auto-Setup-1.2.0.exe' })).u;
  await b.check();
  assert.match((await b.download()).error ?? '', /unexpected download host/);
});

test('a copy that was not installed only opens the release page', async () => {
  const { u } = make(fakeFetch({}), false);
  await u.check();
  const s = await u.download();
  assert.equal(s.state, 'available');
  assert.equal(opened.at(-1), 'https://github.com/yoyo811210/Poe2Auto/releases/tag/v1.2.0');
});
