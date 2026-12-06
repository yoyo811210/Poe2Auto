// Accuracy regression: fixed builds (core/fixtures/accuracy/*.txt) must keep giving the same key
// numbers. Catches changes in our own engine glue (worker.lua) that shift PoB's results.
// When the bundled PoB itself is updated on purpose, refresh the expected numbers with:
//   UPDATE_ACCURACY=1 node --test test/accuracy.test.ts
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PobWorker } from '../src/worker.ts';

const DIR = fileURLToPath(new URL('../fixtures/accuracy', import.meta.url));
const EXPECTED = path.join(DIR, 'expected.json');
const KEYS = ['FullDPS', 'CombinedDPS', 'TotalDPS', 'TotalDot', 'Speed', 'CritChance', 'Life', 'EnergyShield', 'Mana', 'Spirit',
  'TotalEHP', 'FireResist', 'ColdResist', 'LightningResist', 'ChaosResist', 'Armour', 'Evasion'];
/** Relative tolerance (floating point and table order only; real changes are far bigger). */
const TOLERANCE = 0.001;

let w: PobWorker;
before(async () => {
  w = new PobWorker({ engineDir: fileURLToPath(new URL('../../engine', import.meta.url)), timeoutMs: 120_000 });
  await w.ready;
});
after(async () => { await w.close(); });

test('fixture builds keep their numbers', async () => {
  const files = fs.readdirSync(DIR).filter(f => f.endsWith('.txt')).sort();
  assert.ok(files.length >= 3, 'fixtures present');
  const got: Record<string, Record<string, number>> = {};
  for (const f of files) {
    const code = fs.readFileSync(path.join(DIR, f), 'utf8').trim();
    const r = await w.call<{ stats: Record<string, number> }>('load_code', { code, keys: KEYS });
    got[f] = Object.fromEntries(KEYS.map(k => [k, Number(r.stats[k]) || 0]));
  }
  if (process.env.UPDATE_ACCURACY || !fs.existsSync(EXPECTED)) {
    fs.writeFileSync(EXPECTED, JSON.stringify(got, null, 2) + '\n');
    return;
  }
  const expected = JSON.parse(fs.readFileSync(EXPECTED, 'utf8')) as typeof got;
  const problems: string[] = [];
  for (const [f, stats] of Object.entries(expected)) {
    for (const [k, v] of Object.entries(stats)) {
      const now = got[f]?.[k] ?? 0;
      const tol = Math.max(Math.abs(v) * TOLERANCE, 0.01);
      if (Math.abs(now - v) > tol) problems.push(`${f} ${k}: expected ${v}, got ${now}`);
    }
  }
  assert.deepEqual(problems, []);
});
