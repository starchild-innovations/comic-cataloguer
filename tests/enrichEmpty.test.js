import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import express from 'express';

// A stand-in for OpenAI's Responses API, so no test calls the real one.
let reply = '{}';
let calls = 0;
const openai = http.createServer((req, res) => {
  req.on('data', () => {});
  req.on('end', () => {
    calls++;
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({
      id: 'r', object: 'response', model: 'm', status: 'completed',
      output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: reply, annotations: [] }] }]
    }));
  });
});
await new Promise(r => openai.listen(0, '127.0.0.1', r));
process.env.OPENAI_API_KEY = 'test';
process.env.OPENAI_BASE_URL = `http://127.0.0.1:${openai.address().port}/v1`;
process.env.NODE_ENV = 'test';
process.env.ENABLE_OCR = 'false';
process.env.DAILY_ENRICH_LIMIT = '10';

// The daily counter lives in ./data relative to where the app runs; use a scratch folder.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-enrich-'));
const cover = path.join(dir, 'display.jpg');
fs.writeFileSync(cover, Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
const startDir = process.cwd();
process.chdir(dir);
const { default: Comic } = await import('../server/models/Comic.js');
const { default: enrichRoutes } = await import('../server/routes/enrich.js');
const { canEnrich } = await import('../server/lib/limits.js');
process.chdir(startDir);

// One comic kept in memory in place of MongoDB.
let stored = null;
let saves = 0;
const copy = (o) => JSON.parse(JSON.stringify(o));
Comic.findById = async () => {
  if (!stored) return null;
  const doc = copy(stored);
  doc.toObject = () => copy(stored);
  doc.save = async function () {
    saves++;
    stored = copy({ ...this, toObject: undefined, save: undefined });
  };
  return doc;
};

const app = express();
app.use(express.json());
app.use('/api', enrichRoutes);
const server = await new Promise(r => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
const enrich = async (body = {}) => {
  const r = await fetch(`http://127.0.0.1:${server.address().port}/api/enrich/1`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return { status: r.status, ...(await r.json()) };
};
test.after(() => {
  server.close(); server.closeAllConnections(); openai.close(); openai.closeAllConnections();
  fs.rmSync(dir, { recursive: true, force: true });
});
test.beforeEach(() => { calls = 0; saves = 0; });

const fresh = () => ({ _id: '1', status: 'new', files: { displayPath: cover }, userEdits: {}, tags: [], pricing: [], audit: [] });
const priced = () => ({
  _id: '1', status: 'priced', files: { displayPath: cover },
  enriched: { title: 'Batman', series: 'Batman', issueNumber: '423', publisher: 'DC Comics', primaryCharacters: ['Batman'], confidence: 0.9 },
  aiEnriched: { title: 'Batman', series: 'Batman', issueNumber: '423', publisher: 'DC Comics', primaryCharacters: ['Batman'], confidence: 0.9 },
  userEdits: {}, tags: [], audit: [],
  pricing: [{ suggested: 40, low: 30, mid: 40, high: 55 }], latestPriceSuggested: 40
});

test('a cover read with no title or series changes nothing on a new comic, and is not counted', async () => {
  for (const text of ['{}', '{"title":null,"series":"  ","publisher":"Marvel","confidence":0.9}']) {
    reply = text;
    stored = fresh();
    const before = copy(stored);
    const left = (await canEnrich()).remaining;
    const r = await enrich();
    assert.strictEqual(r.status, 502);
    assert.strictEqual(r.ok, false);
    assert.match(r.error, /no title or series, so nothing was changed/);
    assert.strictEqual(saves, 0);
    assert.deepStrictEqual(stored, before);
    assert.strictEqual((await canEnrich()).remaining, left);
  }
  assert.strictEqual(calls, 2);
});

test('a cover read with no title or series keeps a read, priced comic as it was', async () => {
  reply = '{}';
  for (const body of [{}, { dropEdits: true }]) {
    stored = priced();
    stored.userEdits = { issueNumber: '424' };
    stored.enriched.issueNumber = '424';
    const before = copy(stored);
    const r = await enrich(body);
    assert.strictEqual(r.status, 502);
    assert.match(r.error, /nothing was changed/);
    assert.strictEqual(saves, 0);
    assert.deepStrictEqual(stored, before);
    assert.strictEqual(stored.latestPriceSuggested, 40);
    assert.strictEqual(stored.status, 'priced');
  }
});

test('a cover read that names the comic is saved and counted; no confidence is made up', async () => {
  reply = '{"title":"Batman","series":"Batman","issueNumber":"423"}';
  stored = fresh();
  const left = (await canEnrich()).remaining;
  const r = await enrich();
  assert.strictEqual(r.status, 200);
  assert.strictEqual(saves, 1);
  assert.strictEqual(stored.status, 'enriched');
  assert.strictEqual(stored.enriched.title, 'Batman');
  assert.strictEqual(stored.enriched.confidence, null);
  assert.strictEqual((await canEnrich()).remaining, left - 1);

  // A stated confidence, as a number or a word, is kept.
  reply = '{"title":"Batman","confidence":"high"}';
  stored = fresh();
  await enrich();
  assert.strictEqual(stored.enriched.confidence, 0.8);
});
