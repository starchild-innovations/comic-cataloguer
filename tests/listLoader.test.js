import test from 'node:test';
import assert from 'node:assert';
import { createListLoader } from '../renderer/components/listLoader.js';
import { bulkPriceSummary, PRICE_OUTDATED } from '../renderer/components/messages.js';

// A loader whose replies the test answers by hand, in any order.
function setup() {
  const asked = [];
  const shown = [];
  let errors = 0;
  const state = { q: '' };
  const loader = createListLoader({
    fetchPage: (page) => new Promise((resolve, reject) => asked.push({ q: state.q, page, resolve, reject })),
    onResult: (data, { append }) => shown.push({ data, append }),
    onError: () => { errors++; }
  });
  return { loader, asked, shown, state, errors: () => errors };
}
const tick = () => new Promise(r => setImmediate(r));

test('a search typed while a list is loading ends with the newest results', async () => {
  const s = setup();
  s.state.q = 'old'; s.loader.reload();
  s.state.q = 'new'; s.loader.reload();
  assert.deepStrictEqual(s.asked.map(a => a.q), ['old', 'new']);
  s.asked[1].resolve({ ok: true, data: ['new'], hasMore: false });
  await tick();
  s.asked[0].resolve({ ok: true, data: ['old'], hasMore: true });   // the slow first answer
  await tick();
  assert.deepStrictEqual(s.shown, [{ data: ['new'], append: false }]);
});

test('a next page that arrives after a new search is dropped', async () => {
  const s = setup();
  s.loader.reload();
  s.asked[0].resolve({ ok: true, data: ['a'], hasMore: true });
  await tick();
  s.loader.more();
  s.loader.more();                                                  // already loading: ignored
  assert.deepStrictEqual(s.asked.map(a => a.page), [1, 2]);
  s.state.q = 'new'; s.loader.reload();
  s.asked[1].resolve({ ok: true, data: ['b'], hasMore: true });
  s.asked[2].resolve({ ok: true, data: ['n'], hasMore: false });
  await tick();
  assert.deepStrictEqual(s.shown.map(x => x.data), [['a'], ['n']]);
  s.loader.more();                                                  // no more pages
  assert.strictEqual(s.asked.length, 3);
});

test('a failed request does not stop later ones', async () => {
  const s = setup();
  s.loader.reload();
  s.asked[0].reject(new TypeError('Failed to fetch'));
  await tick();
  assert.strictEqual(s.errors(), 1);
  s.loader.reload();
  s.asked[1].resolve({ ok: true, data: ['a'], hasMore: true });
  await tick();
  s.loader.more();
  s.asked[2].resolve({ ok: false });
  await tick();
  s.loader.more();
  assert.strictEqual(s.asked[3].page, 2);                           // asks for the same page again
});

test('a bulk price says what was skipped and what failed', () => {
  assert.strictEqual(bulkPriceSummary({ total: 3, priced: 3 }), 'Priced 3/3');
  assert.match(bulkPriceSummary({ total: 3, priced: 2, skipped: 1 }), /^Priced 2\/3 \(1 skipped: no title or series yet\. Enrich it/);
  assert.match(bulkPriceSummary({ total: 4, priced: 1, skipped: 2, failed: 1, firstError: 'No credit' }), /2 skipped.*Enrich them.*; 1 failed: No credit\)$/);
});

test('the no-price note does not blame a correction', () => {
  assert.doesNotMatch(PRICE_OUTDATED, /you corrected/);
});
