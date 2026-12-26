import test from 'node:test';
import assert from 'node:assert';
import { describeOpenAIError } from '../server/middleware/error.js';
import { applyPriceMode } from '../server/lib/pricing.js';

process.env.OPENAI_API_KEY = process.env.OPENAI_API_KEY || 'test-key-not-used';
const { normalizePriceJSON } = await import('../server/lib/openai.js');

const apiError = (status, code) => Object.assign(new Error(`${status} raw provider text`), { status, code, error: { code }, headers: {} });

test('OpenAI errors are described in plain words', () => {
  assert.match(describeOpenAIError(apiError(401)), /rejected the API key/);
  // The key is read once at startup, so a fixed .env needs a restart.
  assert.match(describeOpenAIError(apiError(401)), /then restart the app\.$/);
  assert.match(describeOpenAIError(apiError(429, 'insufficient_quota')), /no credit left/);
  assert.match(describeOpenAIError(apiError(429, 'rate_limit_exceeded')), /rate-limiting/);
  assert.match(describeOpenAIError(apiError(404, 'model_not_found')), /does not recognise the model/);
  assert.strictEqual(describeOpenAIError(new Error('plain')), null);
});

test('a reply without a price is no price, not $12', () => {
  assert.strictEqual(normalizePriceJSON({ factors: ['x'], confidence: 'high' }), null);
  assert.strictEqual(normalizePriceJSON({ low: 10, high: 30 }).suggested, 20);
  assert.strictEqual(normalizePriceJSON({ suggested: '45' }).suggested, 45);
});

test('a price keeps the confidence the AI stated, and none is made up', () => {
  const stated = (confidence) => applyPriceMode(normalizePriceJSON({ suggested: 40, confidence })).confidence;
  for (const none of [undefined, null, '', 'not sure', NaN, {}]) assert.strictEqual(stated(none), null, String(none));
  assert.strictEqual(stated(0.1), 0.1);
  assert.strictEqual(stated(0), 0);
  assert.strictEqual(stated('0.25'), 0.25);
  assert.strictEqual(stated('low'), 0.4);
  assert.strictEqual(stated('High'), 0.8);
  assert.strictEqual(stated(1.4), 1);
});

test('an estimate of $0 is no price, not $1', () => {
  assert.strictEqual(normalizePriceJSON({ suggested: 0, low: 0, mid: 0, high: 0, factors: ['x'], confidence: 0.5 }), null);
  assert.strictEqual(normalizePriceJSON({ suggested: 0, low: 0, high: 1 }), null);
  assert.strictEqual(normalizePriceJSON({ low: 0, high: 0 }), null);
  assert.strictEqual(normalizePriceJSON({ suggested: -5 }), null);
  assert.strictEqual(normalizePriceJSON({ suggested: 2, low: 0, high: 4 }).suggested, 2);
});

test('a refusal from either API is found, and an ordinary answer is not one', async () => {
  const { refusalOf } = await import('../server/lib/openai.js');
  const responses = { output: [{ type: 'message', content: [{ type: 'refusal', refusal: "I can't help with that." }] }] };
  assert.strictEqual(refusalOf(responses), "I can't help with that.");
  const chat = { choices: [{ message: { content: null, refusal: 'No.' } }] };
  assert.strictEqual(refusalOf(chat), 'No.');
  assert.strictEqual(refusalOf({ output: [{ type: 'message', content: [{ type: 'output_text', text: '{}' }] }] }), null);
  assert.strictEqual(refusalOf({ choices: [{ message: { content: '{"suggested":1}' } }] }), null);
  assert.strictEqual(refusalOf(undefined), null);
});

test('a listing reply in the wrong shape is tidied, not shown broken', async () => {
  const { normalizeListingJSON } = await import('../server/lib/openai.js');
  assert.deepStrictEqual(
    normalizeListingJSON({ title: 'ASM 300', bullets: 'First Venom', hashtags: '#venom #spiderman' }),
    { title: 'ASM 300', bullets: ['First Venom'], hashtags: ['#venom', '#spiderman'] });
  assert.deepStrictEqual(
    normalizeListingJSON({ title: 'X', bullets: ['- a', 2, null, ''], hashtags: null }),
    { title: 'X', bullets: ['a', '2'], hashtags: [] });
  assert.strictEqual(normalizeListingJSON(null), null);
  assert.strictEqual(normalizeListingJSON(['a']), null);
  assert.strictEqual(normalizeListingJSON({ hashtags: ['#x'] }), null);
});

test('no answer from OpenAI is described in plain words', async () => {
  const { APIConnectionTimeoutError, APIConnectionError } = await import('openai');
  assert.match(describeOpenAIError(new APIConnectionTimeoutError()), /did not answer in time/);
  assert.match(describeOpenAIError(new APIConnectionError({ message: 'Connection error.' })), /Could not reach OpenAI/);
});

test('a rejected request says why in OpenAI\'s words', () => {
  const err = Object.assign(new Error('400'), { status: 400, headers: {}, error: { message: 'Unsupported value:\n temperature' } });
  assert.strictEqual(describeOpenAIError(err), 'OpenAI rejected the request (400): Unsupported value: temperature');
  assert.strictEqual(describeOpenAIError(apiError(400)), 'OpenAI rejected the request (400).');
});
