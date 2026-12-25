import test from 'node:test';
import assert from 'node:assert';
import { findDuplicate, whichCopyToRemove } from '../server/lib/duplicates.js';

// A stand-in for the Comic model holding one imported cover.
function collection(docs) {
  return {
    findOne: async (q) => docs.find(d => d.fileHash === q.fileHash && (q.deletedAt === undefined || !d.deletedAt)) || null,
    find: (q) => ({ lean: async () => docs.filter(d => d.imageHash && (!q || q.deletedAt !== null || !d.deletedAt)) }),
    findById: async (id) => docs.find(d => d._id === id) || null
  };
}
const spidey = { _id: 'c1', fileHash: 'aaa', imageHash: 'ffff0000ffff0000' };

test('the very same file is an exact duplicate, with or without "Import anyway"', async () => {
  const Comic = collection([spidey]);
  for (const allowSimilar of [false, true]) {
    const match = await findDuplicate(Comic, { fileHash: 'aaa', imageHash: spidey.imageHash, allowSimilar });
    assert.strictEqual(match.kind, 'fileHash');
    assert.strictEqual(match.doc._id, 'c1');
  }
});

test('a different photo of the same cover is a look-alike that "Import anyway" lets through', async () => {
  const Comic = collection([spidey]);
  const rephoto = { fileHash: 'bbb', imageHash: 'ffff0000ffff0001' };   // one bit apart
  const match = await findDuplicate(Comic, { ...rephoto, allowSimilar: false });
  assert.match(match.kind, /^perceptual/);
  assert.strictEqual(match.doc._id, 'c1');
  assert.strictEqual(await findDuplicate(Comic, { ...rephoto, allowSimilar: true }), null);
});

test('a different cover matches nothing', async () => {
  const Comic = collection([spidey]);
  assert.strictEqual(await findDuplicate(Comic, { fileHash: 'ccc', imageHash: '0000ffff0000ffff', allowSimilar: false }), null);
  assert.strictEqual(await findDuplicate(Comic, { fileHash: 'ccc', imageHash: null, allowSimilar: false }), null);
});

test('a new photo of a deleted comic is not matched to it; only the very same file is', async () => {
  const deleted = { ...spidey, deletedAt: new Date() };
  const Comic = collection([deleted]);
  // A re-shot photo (one bit apart) imports as a new comic instead of bringing back the old one.
  assert.strictEqual(await findDuplicate(Comic, { fileHash: 'bbb', imageHash: 'ffff0000ffff0001', allowSimilar: false }), null);
  // The very same file still finds it, so the upload can restore it.
  const exact = await findDuplicate(Comic, { fileHash: 'aaa', imageHash: deleted.imageHash, allowSimilar: false });
  assert.strictEqual(exact.kind, 'fileHash');
  assert.strictEqual(exact.doc._id, 'c1');
});

test('of two comics with the same file, the one still in the collection is matched', async () => {
  const Comic = collection([{ ...spidey, _id: 'old', deletedAt: new Date() }, { ...spidey, _id: 'live' }]);
  assert.strictEqual((await findDuplicate(Comic, { fileHash: 'aaa' })).doc._id, 'live');
});

test('the copy with the user\'s work is the one that stays', () => {
  const plain = { status: 'enriched', userEdits: {}, pricing: [], tags: [] };
  assert.strictEqual(whichCopyToRemove(plain, plain), 'second');
  for (const work of [{ userEdits: { title: 'x' } }, { latestPriceSuggested: 40 }, { tags: ['box 4'] }, { condition: { rating: 9 } }, { status: 'listed' }]) {
    assert.strictEqual(whichCopyToRemove(plain, { ...plain, ...work }), 'first');
    assert.strictEqual(whichCopyToRemove({ ...plain, ...work }, plain), 'second');
    assert.strictEqual(whichCopyToRemove({ ...plain, ...work }, { ...plain, ...work }), null);
  }
});
