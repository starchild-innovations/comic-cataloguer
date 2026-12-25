import test from 'node:test';
import assert from 'node:assert';
import { changedSince, changedFields } from '../renderer/components/formChanges.js';
import { share, isRunning } from '../renderer/components/inflight.js';
import { lookAlikeNotice } from '../renderer/components/messages.js';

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

test('the look-alike notice names the files and what they look like', () => {
  assert.match(lookAlikeNotice([{ filename: 'a.jpg', matches: 'Batman #423' }]), /^1 photo was not imported, because it looks like a comic you already have: a\.jpg \(looks like Batman #423\)\./);
  const seven = Array.from({ length: 7 }, (_, i) => ({ filename: `${i}.jpg`, matches: '' }));
  assert.match(lookAlikeNotice(seven), /^7 photos were not imported.*0\.jpg \(looks like a comic with no title yet\).*4\.jpg.* and 2 more\./);
});
