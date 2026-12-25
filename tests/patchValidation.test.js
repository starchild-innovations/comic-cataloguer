import test from 'node:test';
import assert from 'node:assert';
import express from 'express';

process.env.NODE_ENV = 'test';

const { default: Comic } = await import('../server/models/Comic.js');
const { default: comicRoutes } = await import('../server/routes/comics.js');
const { default: errorMiddleware } = await import('../server/middleware/error.js');

// One real Comic document kept in memory in place of MongoDB. save() runs Mongoose's
// own checks, as a real save would, and stores nothing.
let saved = 0;
function freshDoc() {
  const doc = new Comic({ enriched: { title: 'Kept' }, status: 'enriched' });
  doc.save = async function () { await this.validate(); saved++; return this; };
  return doc;
}
let current = freshDoc();
Comic.findById = async () => current;

const app = express();
app.use(express.json());
app.use('/api', comicRoutes);
app.use(errorMiddleware);
const server = await new Promise(r => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
const base = () => `http://127.0.0.1:${server.address().port}`;
test.after(() => { server.close(); server.closeAllConnections(); });

async function patch(body) {
  current = freshDoc();
  saved = 0;
  const r = await fetch(`${base()}/api/comics/${current._id}`, {
    method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body)
  });
  return { status: r.status, body: await r.json() };
}

test('a status that does not exist is a plain 400 that lists the real ones', async () => {
  const r = await patch({ status: 'bogus' });
  assert.strictEqual(r.status, 400);
  assert.deepStrictEqual(r.body, { ok: false, error: 'Not saved: status must be one of: new, enriched, priced, ready, listed.' });
  assert.strictEqual(saved, 0);
});

test('a condition rating that is not a number is a plain 400', async () => {
  const r = await patch({ condition: { rating: 'abc' } });
  assert.strictEqual(r.status, 400);
  assert.strictEqual(r.body.error, 'Not saved: condition.rating must be a number.');
  assert.ok(!/Cast to|Validation failed|ComicSchema/i.test(r.body.error));
});

test('tags that are not a list of words are a plain 400', async () => {
  const r = await patch({ tags: [{ a: 1 }] });
  assert.strictEqual(r.status, 400);
  assert.strictEqual(r.body.error, 'Not saved: tags must be a list of words.');
});

test('good values are still saved', async () => {
  const r = await patch({ status: 'ready', condition: { rating: 8.5 }, tags: ['keeper'] });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.body.data.status, 'ready');
  assert.strictEqual(saved, 1);
});

test('a condition outside 1 to 10 is a plain 400', async () => {
  for (const rating of [950, 0, -1]) {
    const r = await patch({ condition: { rating } });
    assert.strictEqual(r.status, 400);
    assert.match(r.body.error, /from 1 to 10/);
    assert.strictEqual(saved, 0);
  }
  assert.strictEqual((await patch({ tags: ['x'] })).status, 200);
});

test('every list order ends with the id, so no comic is on two pages', async () => {
  const { SORTS } = await import('../server/routes/comics.js');
  for (const [name, order] of Object.entries(SORTS)) assert.strictEqual(Object.keys(order).at(-1), '_id', name);
});
