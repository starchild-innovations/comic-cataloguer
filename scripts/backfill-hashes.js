// One-shot backfill: compute fileHash + imageHash for any Comic that doesn't have them.
// Usage: node scripts/backfill-hashes.js
//
// fileHash (SHA-256) catches byte-identical re-imports.
// imageHash (perceptual dHash) catches re-encoded / resized copies of the same cover.

import mongoose from 'mongoose';
import dotenv from 'dotenv';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import crypto from 'node:crypto';
import Comic from '../server/models/Comic.js';
import { computeImageHash, hammingDistance, SIMILAR_THRESHOLD } from '../server/lib/imageHash.js';

dotenv.config();

if (!process.env.MONGODB_URI) {
  console.error('MONGODB_URI not set');
  process.exit(1);
}

await mongoose.connect(process.env.MONGODB_URI);
console.log('Connected to MongoDB');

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
  const candidates = [
    doc.files?.originalPath,
    doc.files?.displayPath,
    doc.files?.thumbPath
  ].filter(Boolean);
  for (const p of candidates) {
    try { await fsp.access(p); return p; } catch {}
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

let hashed = 0, skipped = 0, dedupedSoft = 0;
const fileHashSeen = new Map();   // fileHash -> earliest doc id
const imageHashes = [];           // [{ id, hash }]

// Pre-load already-hashed docs so backfill dedups against them too
const prior = await Comic.find(
  { $or: [{ fileHash: { $exists: true, $ne: null } }, { imageHash: { $exists: true, $ne: null } }] },
  { fileHash: 1, imageHash: 1, deletedAt: 1 }
).lean();
prior.forEach(p => {
  if (p.fileHash) fileHashSeen.set(p.fileHash, String(p._id));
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

  // Find best match in already-seen
  let dupeOf = fileHashSeen.get(fileHash);
  if (!dupeOf && imageHash) {
    let bestDist = Infinity, bestId = null;
    for (const { id, hash } of imageHashes) {
      if (id === String(doc._id)) continue;
      const d = hammingDistance(imageHash, hash);
      if (d < bestDist) { bestDist = d; bestId = id; }
    }
    if (bestId && bestDist <= SIMILAR_THRESHOLD) dupeOf = bestId;
  }

  if (dupeOf && dupeOf !== String(doc._id)) {
    doc.fileHash = fileHash;
    if (imageHash) doc.imageHash = imageHash;
    if (!doc.deletedAt) doc.deletedAt = new Date();
    await doc.save();
    dedupedSoft++;
    continue;
  }

  doc.fileHash = fileHash;
  if (imageHash) doc.imageHash = imageHash;
  await doc.save();
  fileHashSeen.set(fileHash, String(doc._id));
  if (imageHash) imageHashes.push({ id: String(doc._id), hash: imageHash });
  hashed++;
}

console.log(`Hashed: ${hashed}`);
console.log(`Soft-deleted as duplicates: ${dedupedSoft}`);
console.log(`Skipped (no readable image): ${skipped}`);

await mongoose.disconnect();
