// Trade rate limiting: published rules, the server's own state header, waits.
// Run: node --test --experimental-test-module-mocks test/tradeApi.test.ts
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';

mock.module('electron', {
  namedExports: {
    app: { getVersion: () => '1.0.0', isPackaged: true, getPath: () => '.' },
    net: { fetch: async () => { throw new Error('no network in tests'); } },
  },
});
const { parseRateRules, waitNeeded, syncRateState } = await import('../src/rateLimit.ts');

test('parses the published rules', () => {
  assert.deepEqual(parseRateRules('5:10:60,15:60:300'), [{ hits: 5, period: 10 }, { hits: 15, period: 60 }]);
  assert.equal(parseRateRules(null), undefined);
});

test('waits when the window is full (one hit kept spare)', () => {
  const now = 100_000;
  const b = { rules: [{ hits: 5, period: 10 }], history: [now - 9000, now - 8000, now - 7000, now - 6000], blockedUntil: 0 };
  assert.ok(waitNeeded(b, now) > 0);
  assert.equal(waitNeeded({ ...b, history: [now - 9000] }, now), 0);
});

test('server state fills in requests made before a restart', () => {
  const now = 100_000;
  const b = { rules: [{ hits: 5, period: 10 }], history: [] as number[], blockedUntil: 0 };
  syncRateState(b, '4:10:0', now);
  assert.equal(b.history.length, 4);
  assert.ok(waitNeeded(b, now) > 0);
});

test('server block is honoured', () => {
  const now = 100_000;
  const b = { rules: [{ hits: 5, period: 10 }], history: [] as number[], blockedUntil: 0 };
  syncRateState(b, '0:10:60', now);
  assert.ok(waitNeeded(b, now) >= 59_000);
});
