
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

test('the pricing setting is read in any case', async () => {
  const { priceMode } = await import('../server/lib/pricing.js');
  assert.strictEqual(priceMode(' Aggressive '), 'aggressive');
  assert.strictEqual(priceMode('toString'), 'balanced');
  assert.strictEqual(priceMode(undefined), 'balanced');
});

test('an export marks estimates made before the comic was corrected', async () => {
  const { markOutdated } = await import('../server/lib/pricing.js');
  const pricing = [{ at: '2026-01-01', suggested: 400 }, { at: '2026-01-03', suggested: 50 }];
  const audit = [{ field: 'latestPriceSuggested', from: 400, to: null, at: '2026-01-02' }];
  assert.deepStrictEqual(markOutdated({ pricing, audit, latestPriceSuggested: 50 }).map(p => !!p.outdated), [true, false]);
  assert.deepStrictEqual(markOutdated({ pricing, audit }).map(p => !!p.outdated), [true, true]);
  assert.deepStrictEqual(markOutdated({ pricing, latestPriceSuggested: 50 }).map(p => !!p.outdated), [false, false]);
});
