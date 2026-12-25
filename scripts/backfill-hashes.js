// One-shot backfill: compute fileHash + imageHash for any Comic that doesn't have them.
// Usage: npm run backfill:hashes [-- --dry-run]
//
// fileHash (SHA-256) catches byte-identical re-imports. A comic whose file is the very
// same file as a comic still in the collection is removed from the library (hidden,
// as Delete does in the app; its record and photos are kept). The copy that holds the
// user's corrections, prices, tags or condition is the one that stays; if both do,
// both stay and are listed.
// imageHash (perceptual dHash) is only used to list look-alike photos: two different
// comics can look alike (same cover layout), so nothing is removed for a look-alike.
// --dry-run changes nothing and prints what would change.

import mongoose from 'mongoose';
import dotenv from 'dotenv';
import fs from 'node:fs';
import crypto from 'node:crypto';
import Comic from '../server/models/Comic.js';
import { whichCopyToRemove } from '../server/lib/duplicates.js';
import { findImage } from '../server/lib/storage.js';
import { computeImageHash, hammingDistance, SIMILAR_THRESHOLD } from '../server/lib/imageHash.js';

dotenv.config();

const DRY_RUN = process.argv.slice(2).includes('--dry-run');

if (!process.env.MONGODB_URI) {
  console.error('MONGODB_URI is not set. Copy .env.example to .env first.');
  process.exit(1);
}

try {
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
} catch {
  const shown = String(process.env.MONGODB_URI).replace(/\/\/[^@/]+@/, '//'); // hide any password
  console.error(`Can't reach MongoDB at ${shown}. Start MongoDB (or check MONGODB_URI in .env), then try again.`);
  process.exit(1);
}
console.log(`Connected to MongoDB${DRY_RUN ? ' (dry run: nothing will be changed)' : ''}`);

function hashFile(p) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    const s = fs.createReadStream(p);
    s.on('data', d => h.update(d));
    s.on('error', reject);
    s.on('end', () => resolve(h.digest('hex')));
  });
}

async function pickPath(doc) {
  for (const kind of ['original', 'display', 'thumb']) {
    const p = await findImage(doc, kind);
    if (p) return p;
  }
  return null;
}

const docs = await Comic.find({
  $or: [
    { fileHash: { $exists: false } },
    { fileHash: null },
    { fileHash: '' },
    { imageHash: { $exists: false } },
    { imageHash: null },
    { imageHash: '' }
  ]
}).sort({ createdAt: 1 });

console.log(`Found ${docs.length} doc(s) needing hash backfill`);

let hashed = 0, skipped = 0, dedupedSoft = 0, keptBoth = 0, lookAlikes = 0;
const fileHashSeen = new Map();   // fileHash -> a comic still in the collection
const removed = new Set();        // ids this run removed (or would)
const imageHashes = [];           // [{ id, hash }] of comics still in the collection

// Compare against comics already hashed too, but only ones not in the trash.
const prior = await Comic.find(
  { deletedAt: null, $or: [{ fileHash: { $exists: true, $ne: null } }, { imageHash: { $exists: true, $ne: null } }] },
  { fileHash: 1, imageHash: 1, userEdits: 1, pricing: 1, latestPriceSuggested: 1, tags: 1, condition: 1, status: 1 }
).lean();
prior.forEach(p => {
  if (p.fileHash) fileHashSeen.set(p.fileHash, p);
  if (p.imageHash) imageHashes.push({ id: String(p._id), hash: p.imageHash });
});

for (const doc of docs) {
  const p = await pickPath(doc);
  if (!p) {
    skipped++;
    continue;
  }

  let fileHash = doc.fileHash;
  let imageHash = doc.imageHash;

  if (!fileHash) {
    try { fileHash = await hashFile(p); }
    catch (e) {
      console.warn(`fileHash failed for ${doc._id}: ${e.message}`);
      skipped++;
      continue;
    }
  }

  if (!imageHash) {
    try { imageHash = await computeImageHash(p); }
    catch (e) {
      console.warn(`imageHash failed for ${doc._id}: ${e.message}`);
    }
  }

  const id = String(doc._id);
  const live = !doc.deletedAt && !removed.has(id);

  // The very same file as a comic still in the collection: an exact duplicate.
  const other = fileHashSeen.get(fileHash);
  const otherId = other && String(other._id);
  if (live && other && otherId !== id) {
    const remove = whichCopyToRemove(other, doc);
    const verb = DRY_RUN ? 'Would remove' : 'Removing';
    if (remove === 'second') {
      console.log(`${verb} ${id} from the library: the same file as ${otherId}`);
      if (!DRY_RUN) {
        doc.fileHash = fileHash;
        if (imageHash) doc.imageHash = imageHash;
        doc.deletedAt = new Date();
        await doc.save();
      }
      removed.add(id);
      dedupedSoft++;
      continue;
    }
    if (remove === 'first') {
      console.log(`${verb} ${otherId} from the library: the same file as ${id}, which has your corrections, prices or tags`);
      if (!DRY_RUN) await Comic.updateOne({ _id: other._id }, { $set: { deletedAt: new Date() } });
      removed.add(otherId);
      const at = imageHashes.findIndex(h => h.id === otherId);
      if (at !== -1) imageHashes.splice(at, 1);
      dedupedSoft++;
    } else {
      console.log(`Same file (both kept): ${id} and ${otherId} both have your corrections, prices or tags`);
      keptBoth++;
    }
  }

  // A look-alike photo is listed only: it may be a different comic with the same cover layout.
  if (live && imageHash) {
    let bestDist = Infinity, bestId = null;
    for (const { id: seenId, hash } of imageHashes) {
      if (seenId === id) continue;
      const d = hammingDistance(imageHash, hash);
      if (d < bestDist) { bestDist = d; bestId = seenId; }
    }
    if (bestId && bestDist <= SIMILAR_THRESHOLD) {
      console.log(`Look-alike (kept): ${id} looks like ${bestId} (distance ${bestDist})`);
      lookAlikes++;
    }
  }

  if (DRY_RUN) {
    console.log(`Would add hashes to ${id}`);
  } else {
    doc.fileHash = fileHash;
    if (imageHash) doc.imageHash = imageHash;
    await doc.save();
  }
  if (live) {
    fileHashSeen.set(fileHash, doc);
    if (imageHash) imageHashes.push({ id, hash: imageHash });
  }
  hashed++;
}

const would = DRY_RUN ? ' (dry run, not changed)' : '';
console.log(`Hashed: ${hashed}${would}`);
console.log(`Removed from the library as exact duplicates (records and photos kept): ${dedupedSoft}${would}`);
if (keptBoth) console.log(`Exact duplicates kept because both copies have your work: ${keptBoth}`);
console.log(`Look-alikes listed (kept): ${lookAlikes}`);
console.log(`Skipped (no readable image): ${skipped}`);

await mongoose.disconnect();
