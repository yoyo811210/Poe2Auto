// Runs the app against the built UI (web/dist) in smoke-test mode and reports the result.
// Usage: node scripts/smoke.mjs [out.png] [path-to-app-exe]
// The export step writes into a temporary "Documents" folder, never the real game folder.
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { inflateSync } from 'node:zlib';

const out = path.resolve(process.argv[2] ?? path.join(os.tmpdir(), 'poe2auto-smoke.png'));
const exe = process.argv[3];
fs.rmSync(out, { force: true });

const docs = fs.mkdtempSync(path.join(os.tmpdir(), 'poe2auto-docs-'));
const plannerDir = path.join(docs, 'My Games', 'Path of Exile 2', 'BuildPlanner');
fs.mkdirSync(path.dirname(plannerDir), { recursive: true });
// A Path of Building (PoE2) save for the "PoB saves" list (the sample build as PoB writes it).
const pobDir = path.join(docs, 'Path of Building (PoE2)', 'Builds');
fs.mkdirSync(pobDir, { recursive: true });
const sample = fs.readFileSync(new URL('../../core/fixtures/sample-build.txt', import.meta.url), 'utf8').trim();
fs.writeFileSync(path.join(pobDir, 'Smoke PoB Save.xml'), inflateSync(Buffer.from(sample.replace(/-/g, '+').replace(/_/g, '/'), 'base64')));

const cmd = exe ?? createRequire(import.meta.url)('electron');
const args = exe ? [] : ['.'];
const r = spawnSync(cmd, args, {
  stdio: 'inherit',
  env: { ...process.env, POE2AUTO_SMOKE: out, POE2AUTO_DEV_URL: '', POE2AUTO_DOCUMENTS: docs },
  timeout: 480_000,
});

let ok = r.status === 0 && fs.existsSync(out);
const files = fs.existsSync(plannerDir) ? fs.readdirSync(plannerDir) : [];
if (ok) {
  const builds = files.filter(f => f.endsWith('.build'));
  if (builds.length !== 1 || files.length !== 1) {
    console.log(`expected exactly one .build file in the planner folder, found: ${files.join(', ') || '(none)'}`);
    ok = false;
  } else {
    const plan = JSON.parse(fs.readFileSync(path.join(plannerDir, builds[0]), 'utf8'));
    console.log(`exported ${builds[0]}: ${plan.passives?.length ?? 0} passives, ${plan.skills?.length ?? 0} skills, ${plan.inventory_slots?.length ?? 0} slots`);
    fs.copyFileSync(path.join(plannerDir, builds[0]), out.replace(/\.png$/i, '.build'));
  }
}
fs.rmSync(docs, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
console.log(ok ? `SMOKE OK  screenshot: ${out}` : `SMOKE FAILED (exit ${r.status})`);
process.exit(ok ? 0 : 1);
