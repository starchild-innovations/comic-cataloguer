import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import express from 'express';
import { apiNotFound } from '../server/middleware/error.js';

test('an unknown /api path is a JSON 404; other paths still get the page', async () => {
  const app = express();
  app.get('/api/known', (_req, res) => res.json({ ok: true, data: 1 }));
  app.use('/api', apiNotFound);
  app.get('*', (_req, res) => res.send('page'));
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const missing = await fetch(`${base}/api/limits`);
    assert.strictEqual(missing.status, 404);
    assert.deepStrictEqual(await missing.json(), { ok: false, error: 'No such API endpoint.' });
    assert.strictEqual((await fetch(`${base}/api/known`)).status, 200);
    const page = await fetch(`${base}/library`);
    assert.strictEqual(page.status, 200);
    assert.strictEqual(await page.text(), 'page');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('the server puts the JSON 404 after the API routes and before the page fallback', () => {
  const src = fs.readFileSync(new URL('../server/index.js', import.meta.url), 'utf8');
  const notFound = src.indexOf("app.use('/api', apiNotFound)");
  assert.ok(notFound > src.lastIndexOf("app.use('/api', limitsRoutes)"));
  assert.ok(notFound < src.indexOf("app.get('*'"));
});

test('the "Year max" hint is this year, not a fixed one', () => {
  const src = fs.readFileSync(new URL('../renderer/components/filters.js', import.meta.url), 'utf8');
  assert.match(src, /makeInput\('Year max', 'fYearMax', String\(new Date\(\)\.getFullYear\(\)\)\)/);
});
