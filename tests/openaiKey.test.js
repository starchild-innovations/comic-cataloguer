import test from 'node:test';
import assert from 'node:assert';

// No key: loading the module must not throw (the app should still start), and an
// AI action should say plainly what is missing. An empty value stops dotenv from
// filling it in from a local .env.
process.env.OPENAI_API_KEY = '';
const { getClient, priceWithLLM } = await import('../server/lib/openai.js');

test('the app loads without an OpenAI key', () => {
  assert.strictEqual(typeof getClient, 'function');
});

test('an AI action without a key says OPENAI_API_KEY is not set', async () => {
  await assert.rejects(() => priceWithLLM({ meta: {}, condition: { rating: 7 } }), /OPENAI_API_KEY is not set/);
});
