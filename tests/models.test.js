import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

// A stand-in for OpenAI that holds to its documented rules: gpt-6-luna takes the effort
// "none", other gpt-6 models do not, older models take no effort at all, and a
// temperature is refused while a model reasons.
const asked = [];
const refuse = (res, param) => {
  res.writeHead(400, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ error: { message: `Unsupported parameter: '${param}' is not supported with this model.`, type: 'invalid_request_error', param, code: 'unsupported_parameter' } }));
};
const openai = http.createServer((req, res) => {
  let body = '';
  req.on('data', (d) => { body += d; });
  req.on('end', () => {
    const j = JSON.parse(body);
    const isResponses = req.url.endsWith('/responses');
    const effort = isResponses ? j.reasoning?.effort : j.reasoning_effort;
    asked.push({ model: j.model, effort, temperature: j.temperature });
    // OpenAI's pages do not say whether gpt-6-luna takes JSON mode; this one stands in for a model that does not.
    if (j.model === 'no-json-mode') {
      if (j.text?.format) return refuse(res, 'text.format');
      if (j.response_format) return refuse(res, 'response_format');
    }
    const reasons = /^gpt-6/.test(j.model);
    if (effort !== undefined && (!reasons || (effort === 'none' && j.model !== 'gpt-6-luna'))) return refuse(res, 'reasoning.effort');
    if (j.temperature !== undefined && reasons && effort !== 'none') return refuse(res, 'temperature');
    res.writeHead(200, { 'content-type': 'application/json' });
    const text = isResponses ? '{"title":"Batman"}' : '{"suggested":40,"title":"Batman #423","bullets":["Raw copy"]}';
    res.end(JSON.stringify(isResponses
      ? { id: 'r', object: 'response', model: j.model, output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text, annotations: [] }] }] }
      : { id: 'c', object: 'chat.completion', model: j.model, choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: text } }] }));
  });
});
await new Promise(r => openai.listen(0, '127.0.0.1', r));
process.env.OPENAI_API_KEY = 'test';
process.env.OPENAI_BASE_URL = `http://127.0.0.1:${openai.address().port}/v1`;
// Empty values stop dotenv from filling these in from a local .env.
process.env.OPENAI_MODEL_VISION = '';
process.env.OPENAI_MODEL_TEXT = '';
const { visionEnrich, priceWithLLM, listingWithLLM } = await import('../server/lib/openai.js');
const { retiredModelWarnings, shutdownDate, DEFAULT_MODEL } = await import('../server/lib/models.js');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-models-'));
const cover = path.join(dir, 'display.jpg');
fs.writeFileSync(cover, Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
test.after(() => { openai.close(); openai.closeAllConnections(); fs.rmSync(dir, { recursive: true, force: true }); });
test.beforeEach(() => { asked.length = 0; });

const all = async () => {
  assert.strictEqual((await visionEnrich({ displayPath: cover })).title, 'Batman');
  assert.strictEqual((await priceWithLLM({ meta: { title: 'Batman' }, condition: { rating: 7 } })).suggested, 40);
  assert.strictEqual((await listingWithLLM({ title: 'Batman' })).title, 'Batman #423');
};

test('the default model is asked without reasoning, and right the first time', async () => {
  await all();
  assert.deepStrictEqual(asked, [
    { model: 'gpt-6-luna', effort: 'none', temperature: undefined },
    { model: 'gpt-6-luna', effort: 'none', temperature: 0.2 },
    { model: 'gpt-6-luna', effort: 'none', temperature: 0.2 }
  ]);
});

test('a model set in .env is used as set, and never sent the effort setting', async () => {
  for (const model of ['gpt-4o', 'gpt-6.1-terra']) {
    asked.length = 0;
    process.env.OPENAI_MODEL_VISION = process.env.OPENAI_MODEL_TEXT = model;
    try { await all(); }
    finally { process.env.OPENAI_MODEL_VISION = process.env.OPENAI_MODEL_TEXT = ''; }
    assert.ok(asked.every(a => a.model === model && a.effort === undefined), JSON.stringify(asked));
  }
});

test('a model that refuses JSON mode is asked again without it, then without it from the start', async () => {
  process.env.OPENAI_MODEL_VISION = process.env.OPENAI_MODEL_TEXT = 'no-json-mode';
  try {
    await all();
    assert.strictEqual(asked.length, 5); // cover: new style, old style, plain; price: with, without; listing: without
    asked.length = 0;
    await all();
    assert.strictEqual(asked.length, 3);
    assert.ok(asked.slice(1).every(a => a.temperature === 0.2), 'a refused JSON mode does not drop the temperature');
  } finally { process.env.OPENAI_MODEL_VISION = process.env.OPENAI_MODEL_TEXT = ''; }
});

test('a model OpenAI has retired, or is about to, is named at startup', () => {
  const before = new Date('2026-12-26T12:00:00Z'), after = new Date('2027-01-14T00:00:00Z');
  const env = { OPENAI_MODEL_VISION: 'gpt-4o', OPENAI_MODEL_TEXT: 'gpt-5-mini' };
  const [vision, text] = retiredModelWarnings(env, before);
  assert.match(vision, /OPENAI_MODEL_VISION is set to gpt-4o, a model OpenAI shuts down on 14 January 2027\. From then on covers can't be read with it\. .*gpt-6-luna/);
  assert.match(text, /OPENAI_MODEL_TEXT is set to gpt-5-mini, a model OpenAI shut down on 11 December 2026, so prices and listings can't be made with it\./);
  assert.match(retiredModelWarnings(env, after)[0], /shut down on 14 January 2027, so covers can't be read/);
  // The setting itself is not changed.
  assert.strictEqual(env.OPENAI_MODEL_VISION, 'gpt-4o');
  assert.deepStrictEqual(retiredModelWarnings({}, before), []);
  assert.deepStrictEqual(retiredModelWarnings({ OPENAI_MODEL_VISION: DEFAULT_MODEL, OPENAI_MODEL_TEXT: 'gpt-5.4-mini' }, before), []);
  // A dated version goes with its model; other models that start the same do not.
  assert.strictEqual(shutdownDate('gpt-4o-mini-2024-07-18').toISOString().slice(0, 10), '2027-01-14');
  assert.strictEqual(shutdownDate('gpt-4o-2024-05-13').toISOString().slice(0, 10), '2026-10-23');
  for (const other of ['gpt-5.4', 'gpt-4o-transcribe', 'my-own-model', '', undefined, 'toString']) assert.strictEqual(shutdownDate(other), null, String(other));
});
