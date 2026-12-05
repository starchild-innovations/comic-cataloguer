
import test from 'node:test';
import assert from 'node:assert';
import { applyPriceMode } from '../server/lib/pricing.js';

test('publisher, characters and era are not added on top of the AI price', () => {
  const llm = { suggested: 40, low: 30, mid: 40, high: 55 };
  // The same AI price gives the same saved price whatever the comic is.
  assert.strictEqual(applyPriceMode(llm, 'balanced').suggested, 40);
});

test('an unknown setting counts as balanced', () => {
  assert.strictEqual(applyPriceMode({ suggested: 40 }, 'whatever').suggested, 40);
});
