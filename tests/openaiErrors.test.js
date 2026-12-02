import test from 'node:test';
import assert from 'node:assert';
import { describeOpenAIError } from '../server/middleware/error.js';

process.env.OPENAI_API_KEY = process.env.OPENAI_API_KEY || 'test-key-not-used';
const { normalizePriceJSON } = await import('../server/lib/openai.js');

const apiError = (status, code) => Object.assign(new Error(`${status} raw provider text`), { status, code, error: { code }, headers: {} });

test('OpenAI errors are described in plain words', () => {
  assert.match(describeOpenAIError(apiError(401)), /rejected the API key/);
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
