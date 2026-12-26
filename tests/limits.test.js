import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// The counter lives in ./data relative to where the app runs; use a scratch folder.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-limits-'));
const startDir = process.cwd();
process.chdir(dir);
const { reserveEnrich, releaseEnrich, canEnrich } = await import('../server/lib/limits.js');
process.chdir(startDir);
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

test('parallel cover reads cannot pass the daily limit, and each one is counted', async () => {
  process.env.DAILY_ENRICH_LIMIT = '10';
  const today = new Date().toISOString().slice(0, 10);
  fs.mkdirSync(path.join(dir, 'data'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'data', 'daily_limits.json'), JSON.stringify({ date: today, count: 8 }));

  const results = await Promise.all([1, 2, 3, 4, 5].map(() => reserveEnrich()));
  assert.deepStrictEqual(results.map(r => r.allowed), [true, true, false, false, false]);
  assert.deepStrictEqual(await canEnrich(), { allowed: false, remaining: 0 });

  // A read OpenAI did not answer gives its place back.
  await releaseEnrich();
  assert.deepStrictEqual(await canEnrich(), { allowed: true, remaining: 1 });
});

test('the counter starts again on a new day (UTC)', async () => {
  process.env.DAILY_ENRICH_LIMIT = '2';
  fs.writeFileSync(path.join(dir, 'data', 'daily_limits.json'), JSON.stringify({ date: '2000-01-01', count: 99 }));
  assert.deepStrictEqual(await canEnrich(), { allowed: true, remaining: 2 });
  assert.strictEqual((await reserveEnrich()).allowed, true);
  assert.deepStrictEqual(await canEnrich(), { allowed: true, remaining: 1 });
});

test('a limit that is not a whole number falls back to 100; it does not remove the limit', async () => {
  const today = new Date().toISOString().slice(0, 10);
  const file = path.join(dir, 'data', 'daily_limits.json');
  const warn = console.warn;
  console.warn = () => {};
  try {
    for (const bad of ['2 per day', 'abc', '-5', '1.5', 'Infinity']) {
      process.env.DAILY_ENRICH_LIMIT = bad;
      fs.writeFileSync(file, JSON.stringify({ date: today, count: 100 }));
      assert.deepStrictEqual(await canEnrich(), { allowed: false, remaining: 0 }, bad);
      assert.strictEqual((await reserveEnrich()).allowed, false, bad);
      fs.writeFileSync(file, JSON.stringify({ date: today, count: 99 }));
      assert.deepStrictEqual(await canEnrich(), { allowed: true, remaining: 1 }, bad);
    }
  } finally { console.warn = warn; }

  // Unset or empty is the default too; 0 allows no cover reads.
  fs.writeFileSync(file, JSON.stringify({ date: today, count: 99 }));
  delete process.env.DAILY_ENRICH_LIMIT;
  assert.deepStrictEqual(await canEnrich(), { allowed: true, remaining: 1 });
  process.env.DAILY_ENRICH_LIMIT = '';
  assert.deepStrictEqual(await canEnrich(), { allowed: true, remaining: 1 });
  process.env.DAILY_ENRICH_LIMIT = '0';
  fs.writeFileSync(file, JSON.stringify({ date: today, count: 0 }));
  assert.deepStrictEqual(await canEnrich(), { allowed: false, remaining: 0 });
  assert.strictEqual((await reserveEnrich()).allowed, false);
  process.env.DAILY_ENRICH_LIMIT = ' 3 ';
  assert.deepStrictEqual(await canEnrich(), { allowed: true, remaining: 3 });
});
