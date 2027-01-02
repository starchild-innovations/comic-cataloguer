import test from 'node:test';
import assert from 'node:assert';
import { runBatch } from '../renderer/components/batch.js';
import { bulkEnrichSummary, bulkPriceSummary, enrichedMessage, priceNote } from '../renderer/components/messages.js';
import { createListLoader } from '../renderer/components/listLoader.js';
import { changedSince } from '../renderer/components/formChanges.js';
import { begin } from '../server/lib/busy.js';
import { sameIdentity, applyReading } from '../server/lib/edits.js';
import { blanksLast, needsReviewFilter, SORTS } from '../server/routes/comics.js';

test('Stop ends a batch after the comic it is on, and the summary says how many were left', async () => {
  const sent = [];
  let stop = false;
  const r = await runBatch(['a', 'b', 'c', 'd'], async (id) => {
    sent.push(id);
    if (id === 'b') stop = true;
    return { ok: true, data: {} };
  }, { stopped: () => stop });
  assert.deepStrictEqual(sent, ['a', 'b']);
  assert.strictEqual(r.ok, 2);
  assert.strictEqual(bulkEnrichSummary(r), 'Enriched 2/4 (stopped, so 2 were not sent)');
  assert.strictEqual(bulkPriceSummary({ ...r, priced: r.ok }), 'Priced 2/4 (stopped, so 2 were not sent)');
});

test('a batch counts removed, unnamed and failed comics apart, and a lost reply does not end it', async () => {
  const replies = {
    a: { ok: true, data: { pricing: [{}], latestPriceSuggested: null } },
    b: { ok: false, code: 'REMOVED', error: 'x' },
    c: { ok: false, code: 'NO_IDENTITY', error: 'x' },
    d: { ok: false, error: 'No credit' }
  };
  const seen = [];
  const r = await runBatch(['a', 'b', 'c', 'd', 'e'], async (id) => {
    if (id === 'e') throw new Error('offline');
    return replies[id];
  }, { onProgress: (done, total) => seen.push(`${done}/${total}`) });
  assert.deepStrictEqual([r.ok, r.removed, r.skipped, r.failed, r.unpriced, r.notRun, r.firstError], [1, 1, 1, 2, 1, 0, 'No credit']);
  assert.deepStrictEqual(seen, ['1/5', '2/5', '3/5', '4/5', '5/5']);
  assert.match(bulkEnrichSummary({ ...r, total: 4, failed: 1 }), /^Enriched 2\/4 \(1 skipped: no longer in the library; 1 needs a new price, .*; 1 failed: No credit\)$/);
});

test('a reading that leaves a priced comic without a price says so', () => {
  assert.match(enrichedMessage({ pricing: [{ suggested: 9 }], latestPriceSuggested: null }), /^Enriched\. Its old price no longer counts/);
  assert.strictEqual(enrichedMessage({ pricing: [{ suggested: 9 }], latestPriceSuggested: 9 }), 'Enriched');
});

test('a price made for another condition or variant is pointed out', () => {
  const entry = { condition: 9, variant: '' };
  assert.strictEqual(priceNote(entry, { rating: 9, variant: '' }), '');
  assert.strictEqual(priceNote(entry, { rating: 2 }), 'Priced for condition 9; now condition 2. Use Price to get a new estimate.');
  assert.match(priceNote(entry, { rating: 9, variant: '1:50' }), /^Priced for no variant; now variant "1:50"\./);
  // No condition saved: priced at the default, so that is what counts.
  assert.strictEqual(priceNote(entry, { defaultRating: 9 }), '');
  assert.strictEqual(priceNote(entry, { rating: null, defaultRating: 7 }),
    'Priced for condition 9; now no condition (the default, 7, is used). Use Price to get a new estimate.');
  assert.strictEqual(priceNote({}, { rating: 2, variant: '1:50' }), ''); // an older estimate says nothing
});

test('the same comic can be read once at a time, and again afterwards', () => {
  const finish = begin('enrich 1');
  assert.strictEqual(begin('enrich 1'), null);
  const other = begin('enrich 2');
  assert.ok(other);
  other();
  finish();
  const again = begin('enrich 1');
  assert.ok(again);
  again();
});

test('a new reading that only words the details differently keeps the price', () => {
  const shown = { title: 'Batman', series: 'Batman', issueNumber: '423', publisher: 'Marvel Comics', primaryCharacters: ['Batman', 'Robin'] };
  assert.ok(sameIdentity(shown, { ...shown, title: 'BATMAN', publisher: 'Marvel', primaryCharacters: ['robin', 'Batman'] }));
  for (const other of [{ issueNumber: '424' }, { publisher: 'DC Comics' }, { primaryCharacters: ['Batman'] }, { title: '' }]) {
    assert.ok(!sameIdentity(shown, { ...shown, ...other }), JSON.stringify(other));
  }
  const doc = { enriched: shown, userEdits: {}, latestPriceSuggested: 40, status: 'priced', audit: [] };
  applyReading(doc, { ...shown, publisher: 'Marvel' });
  assert.strictEqual(doc.latestPriceSuggested, 40);
  applyReading(doc, { ...shown, issueNumber: '424' });
  assert.strictEqual(doc.latestPriceSuggested, undefined);
});

test('orders that start low put comics without a value last', () => {
  for (const name of ['priceAsc', 'yearAsc', 'publisher']) {
    const order = blanksLast(name).at(-1).$sort;
    assert.deepStrictEqual(Object.keys(order), ['_blank', ...Object.keys(SORTS[name])], name);
  }
  for (const name of ['recent', 'priceDesc', 'toString', 'nonsense']) assert.strictEqual(blanksLast(name), null, name);
});

test('a comic whose identity was corrected leaves Needs review; a saved blank is not a correction', () => {
  const filter = needsReviewFilter();
  assert.deepStrictEqual(filter['enriched.confidence'], { $lt: 0.6 });
  assert.deepStrictEqual(filter['userEdits.title'], { $in: [null, '', []] });
  assert.ok('userEdits.primaryCharacters' in filter && !('userEdits.coverDate' in filter));
});

test('an emptied condition is a change, except on a comic that never had one', () => {
  const none = { rating: null, notes: '' };
  assert.deepStrictEqual(changedSince({ condition: { rating: 9.4, notes: '' } }, { condition: none }), { condition: none });
  assert.deepStrictEqual(changedSince({ condition: none }, { condition: { ...none } }), {});
});

test('a list that cannot be loaded passes on what the server said', async () => {
  const said = [];
  const loader = (reply) => createListLoader({ fetchPage: reply, onResult: () => {}, onError: (e) => said.push(e) });
  await loader(async () => ({ ok: false, error: 'Can\'t reach MongoDB.' })).reload();
  await loader(async () => { throw new TypeError('Failed to fetch'); }).reload();
  assert.strictEqual(said[0].error, 'Can\'t reach MongoDB.');
  assert.notStrictEqual(said[0].append, true);
  assert.strictEqual(said[1].error, '');
});
