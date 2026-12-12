import test from 'node:test';
import assert from 'node:assert';
import http from 'node:http';
import express from 'express';

// A stand-in for OpenAI, so no test calls the real one.
let calls = 0;
let during = null;   // runs while the model is "thinking"
const openai = http.createServer((req, res) => {
  let body = '';
  req.on('data', d => { body += d; });
  req.on('end', () => {
    calls++;
    if (during) during();
    const content = /sale listing/.test(body)
      ? JSON.stringify({ title: 'Batman #423', bullets: ['One'], hashtags: ['#batman'] })
      : JSON.stringify({ suggested: 2700, low: 2000, mid: 2700, high: 3000, factors: [], confidence: 0.7 });
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ id: 'c', object: 'chat.completion', model: 'm', choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content } }] }));
  });
});
await new Promise(r => openai.listen(0, '127.0.0.1', r));
process.env.OPENAI_API_KEY = 'test';
process.env.OPENAI_BASE_URL = `http://127.0.0.1:${openai.address().port}/v1`;
process.env.NODE_ENV = 'test';

const { default: Comic } = await import('../server/models/Comic.js');
const { default: priceRoutes } = await import('../server/routes/price.js');
const { default: listingRoutes } = await import('../server/routes/listing.js');
const { hasIdentity, identityFilter } = await import('../server/lib/edits.js');

// One comic kept in memory in place of MongoDB.
let stored = null;
const copy = (o) => JSON.parse(JSON.stringify(o));
const get = (o, path) => path.split('.').reduce((v, k) => (v == null ? v : v[k]), o);
Comic.findById = () => {
  const snap = stored && copy(stored);
  return { lean: async () => snap, then: (ok, no) => Promise.resolve(snap && { ...snap, toObject: () => snap }).then(ok, no) };
};
let beforeWrite = null;   // a change that lands between the last look and the write
Comic.findOneAndUpdate = async (filter, update) => {
  if (beforeWrite) { const f = beforeWrite; beforeWrite = null; f(); }
  const same = Object.entries(filter).every(([k, v]) => JSON.stringify(get(stored, k) ?? null) === JSON.stringify(v));
  if (!same) return null;
  stored.pricing.push(update.$push.pricing);
  Object.assign(stored, update.$set);
  return copy(stored);
};

const app = express();
app.use(express.json());
app.use('/api', priceRoutes, listingRoutes);
const server = await new Promise(r => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
const post = async (path) => {
  const r = await fetch(`http://127.0.0.1:${server.address().port}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  return { status: r.status, ...(await r.json()) };
};
test.after(() => { server.close(); server.closeAllConnections(); openai.close(); openai.closeAllConnections(); });
test.beforeEach(() => {
  calls = 0; during = null; beforeWrite = null;
  stored = { _id: '1', status: 'enriched', enriched: { title: 'Batman', series: 'Batman', issueNumber: '423', primaryCharacters: ['Batman'] }, userEdits: {}, condition: { rating: 7 }, tags: [], pricing: [] };
});

test('a title or a series is enough to say which comic it is', () => {
  assert.strictEqual(hasIdentity({ title: 'Batman' }), true);
  assert.strictEqual(hasIdentity({ series: 'Batman' }), true);
  assert.strictEqual(hasIdentity({ title: '  ', series: null, publisher: 'DC Comics', issueNumber: '3' }), false);
  assert.strictEqual(hasIdentity({}), false);
  assert.strictEqual(hasIdentity(undefined), false);
});

test('a comic with no title or series is not priced or listed, and OpenAI is not called', async () => {
  for (const enriched of [undefined, { title: '', publisher: 'DC Comics' }]) {
    stored.enriched = enriched;
    for (const path of ['/api/price/1', '/api/listing/1']) {
      const r = await post(path);
      assert.strictEqual(r.status, 422);
      assert.strictEqual(r.code, 'NO_IDENTITY');
      assert.match(r.error, /no title or series/);
    }
  }
  assert.strictEqual(calls, 0);
  assert.deepStrictEqual(stored.pricing, []);
});

test('a price for the comic as it was before a correction is not saved', async () => {
  during = () => { stored.enriched.title = 'Different Comic'; stored.tags = ['kept']; };
  const r = await post('/api/price/1');
  assert.strictEqual(r.status, 409);
  assert.match(r.error, /Price it again/);
  assert.strictEqual(stored.latestPriceSuggested, undefined);
  assert.deepStrictEqual(stored.pricing, []);
  assert.strictEqual(stored.status, 'enriched');
  assert.deepStrictEqual(stored.tags, ['kept']);
});

test('a correction that lands just before the price is written is not overtaken', async () => {
  during = () => { beforeWrite = () => { stored.enriched.title = 'Different Comic'; }; };
  const r = await post('/api/price/1');
  assert.strictEqual(r.status, 409);
  assert.deepStrictEqual(stored.pricing, []);
});

test('other edits made while pricing are kept, and the price is saved', async () => {
  during = () => { stored.tags = ['kept']; stored.condition = { rating: 3 }; stored.status = 'listed'; };
  const r = await post('/api/price/1');
  assert.strictEqual(r.status, 200);
  assert.strictEqual(stored.latestPriceSuggested, 2700);
  assert.strictEqual(stored.pricing.length, 1);
  assert.deepStrictEqual([stored.tags, stored.condition, stored.status], [['kept'], { rating: 3 }, 'listed']);
});

test('a listing drafted before a correction is dropped', async () => {
  during = () => { stored.enriched.issueNumber = '424'; };
  const r = await post('/api/listing/1');
  assert.strictEqual(r.status, 409);
  assert.strictEqual(r.data, undefined);
  during = null;
  const again = await post('/api/listing/1');
  assert.strictEqual(again.status, 200);
  assert.strictEqual(again.data.title, 'Batman #423');
});

test('the save query names every field that says which comic it is', () => {
  assert.deepStrictEqual(identityFilter({ title: 'Batman', primaryCharacters: ['Batman'] }), {
    'enriched.title': 'Batman', 'enriched.series': null, 'enriched.issueNumber': null,
    'enriched.publisher': null, 'enriched.primaryCharacters': ['Batman']
  });
});
