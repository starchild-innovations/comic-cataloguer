import { hammingDistance, SIMILAR_THRESHOLD } from './imageHash.js';

// True when the user has put something into this comic that removing it would hide:
// corrections, a price, tags, a condition, or a ready / listed status.
export function hasUserWork(doc = {}) {
  return Object.keys(doc.userEdits || {}).length > 0
    || (doc.pricing || []).length > 0
    || doc.latestPriceSuggested != null
    || (doc.tags || []).length > 0
    || doc.condition?.rating != null
    || ['ready', 'listed'].includes(doc.status);
}

// Which of two comics made from the very same file to remove from the library:
// 'second', 'first', or null when both hold the user's work and neither may go.
export function whichCopyToRemove(first, second) {
  if (!hasUserWork(second)) return 'second';
  return hasUserWork(first) ? null : 'first';
}

// Which comic already in the collection a newly uploaded file matches, if any.
//   kind 'fileHash'        = the very same file, byte for byte. It is never imported
//                            twice, so it is reported as an exact duplicate and
//                            "Import anyway" is not offered for it.
//   kind 'perceptual(d=N)' = a look-alike photo of a comic still in the collection,
//                            skipped unless the user chose "Import anyway" (allowSimilar).
// Only the very same file brings a deleted comic back. A new photo of a deleted
// comic (often a re-shoot of a blurry one) is imported as a new comic, so the
// new photo is kept.
export async function findDuplicate(Comic, { fileHash, imageHash, allowSimilar = false }) {
  // One still in the collection first: a removed copy of the same file must not be
  // brought back beside it.
  const exact = fileHash
    ? (await Comic.findOne({ fileHash, deletedAt: null })) || (await Comic.findOne({ fileHash }))
    : null;
  if (exact) return { doc: exact, kind: 'fileHash' };
  if (!imageHash || allowSimilar) return null;

  // Best-effort and non-atomic: the upsert by fileHash that follows is the atomic guard.
  const candidates = await Comic.find(
    { imageHash: { $exists: true, $ne: null }, deletedAt: null },
    { imageHash: 1, deletedAt: 1 }
  ).lean();
  let best = null, bestDist = Infinity;
  for (const c of candidates) {
    const d = hammingDistance(imageHash, c.imageHash);
    if (d < bestDist) { best = c; bestDist = d; }
  }
  if (best && bestDist <= SIMILAR_THRESHOLD) {
    const doc = await Comic.findById(best._id);
    if (doc) return { doc, kind: `perceptual(d=${bestDist})` };
  }
  return null;
}
