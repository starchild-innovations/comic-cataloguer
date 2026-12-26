import test from 'node:test';
import assert from 'node:assert';
import { changedSince, changedFields } from '../renderer/components/formChanges.js';
import { share, isRunning } from '../renderer/components/inflight.js';
import { lookAlikeNotice, enrichedMessage, bulkEnrichSummary } from '../renderer/components/messages.js';

const blank = () => ({
  userEdits: { title: '', series: '', primaryCharacters: [], variant: { isVariant: false, label: '' } },
  tags: [], condition: { rating: 7, notes: '' }
});

test('saving sends only what was changed, so blanks never replace a newer reading', () => {
  const now = blank();
  now.tags = ['box 4'];
  assert.deepStrictEqual(changedSince(blank(), now), { tags: ['box 4'] });
  assert.deepStrictEqual(changedSince(blank(), blank()), {});
  now.userEdits.title = 'Batman';
  now.userEdits.primaryCharacters = ['Batman'];
  assert.deepStrictEqual(changedSince(blank(), now), { userEdits: { title: 'Batman', primaryCharacters: ['Batman'] }, tags: ['box 4'] });
});

test('clearing a field is a change; a condition never saved before is sent', () => {
  const before = blank();
  before.userEdits.title = 'Batman';
  assert.deepStrictEqual(changedSince(before, blank()), { userEdits: { title: '' } });
  const unsaved = { ...blank(), condition: null };
  assert.deepStrictEqual(changedSince(unsaved, blank()), { condition: { rating: 7, notes: '' } });
});

test('the fields being typed in are found by name', () => {
  assert.deepStrictEqual(changedFields({ title: 'a', tags: '' }, { title: 'a', tags: 'signed' }), ['tags']);
});

test('the same action on the same comic runs once at a time', async () => {
  let calls = 0, finish;
  const start = () => { calls++; return new Promise(r => { finish = r; }); };
  const first = share('price', '1', start);
  const second = share('price', '1', start);
  assert.strictEqual(calls, 1);
  assert.strictEqual(isRunning('price', '1'), true);
  assert.strictEqual(isRunning('price', '2'), false);
  finish('done');
  assert.deepStrictEqual(await Promise.all([first, second]), ['done', 'done']);
  assert.strictEqual(isRunning('price', '1'), false);
  await assert.rejects(share('price', '1', async () => { throw new Error('no'); }), /no/);
  assert.strictEqual(isRunning('price', '1'), false);
});

test('the look-alike notice names every file and what it looks like', () => {
  assert.match(lookAlikeNotice([{ filename: 'a.jpg', matches: 'Batman #423' }]), /^1 photo was not imported, because it looks like a comic you already have: a\.jpg \(looks like Batman #423\)\./);
  const many = Array.from({ length: 30 }, (_, i) => ({ filename: `photo ${i}.jpg`, matches: '' }));
  const notice = lookAlikeNotice(many);
  assert.match(notice, /^30 photos were not imported.*photo 0\.jpg \(looks like a comic with no title yet\)/);
  for (const { filename } of many) assert.ok(notice.includes(`${filename} (`), filename);
});

test('a cover read that changed nothing because of saved corrections says so', () => {
  assert.strictEqual(enrichedMessage({ userEdits: {} }), 'Enriched');
  assert.strictEqual(enrichedMessage({}), 'Enriched');
  // An older version could save blanks over a reading, keeping only the title.
  const said = enrichedMessage({ userEdits: { series: '', issueNumber: '', publisher: '' } });
  assert.doesNotMatch(said, /^Enriched/);
  assert.match(said, /corrections were kept \(series, issue #, publisher\).*use Re-enrich/);
  assert.strictEqual(bulkEnrichSummary({ total: 3 }), 'Enriched 3/3');
  assert.match(bulkEnrichSummary({ total: 3, kept: 1 }), /^Enriched 3\/3 \(1 kept your corrections; /);
  assert.match(bulkEnrichSummary({ total: 3, kept: 1, failed: 2, firstError: 'No key' }), /^Enriched 1\/3 \(1 kept .*; 2 failed: No key\)$/);
});
