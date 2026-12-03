import fsp from 'node:fs/promises';
import path from 'node:path';
import mongoose from 'mongoose';
import sharp from 'sharp';
import dotenv from 'dotenv';
import Comic from '../server/models/Comic.js';

dotenv.config();
if (!process.env.MONGODB_URI) {
  console.error('MONGODB_URI is not set. Copy .env.example to .env first.');
  process.exit(1);
}
// Same database as the app: the one named in MONGODB_URI. Give up after 5 s
// with the same plain message as the app, not a 30 s wait and a stack trace.
try {
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
} catch {
  const shown = String(process.env.MONGODB_URI).replace(/\/\/[^@/]+@/, '//'); // hide any password
  console.error(`Can't reach MongoDB at ${shown}. Start MongoDB (or check MONGODB_URI in .env), then run npm run seed again.`);
  process.exit(1);
}

const IMAGE_DIR = path.resolve(process.env.IMAGE_DIR || './data/images');
const COLORS = ['#1f2a44', '#6b2737', '#23493f', '#4a3b6b', '#7a4a1e'];
const PUBLISHERS = ['Sample Press', 'Demo Comics'];
const HEROES = [['Captain Example'], ['The Placeholder']];

// A plain made-up cover, so the library has something to show.
function coverSvg(n){
  const bg = COLORS[n % COLORS.length];
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1200">
    <rect width="800" height="1200" fill="${bg}"/>
    <rect x="40" y="40" width="720" height="1120" fill="none" stroke="#e8c26a" stroke-width="8"/>
    <text x="400" y="560" font-family="sans-serif" font-size="96" font-weight="700" fill="#f6efe1" text-anchor="middle">SAMPLE</text>
    <text x="400" y="700" font-family="sans-serif" font-size="140" font-weight="700" fill="#e8c26a" text-anchor="middle">#${n}</text>
    <text x="400" y="1080" font-family="sans-serif" font-size="40" fill="#f6efe1" text-anchor="middle">Demo cover</text>
  </svg>`);
}

const items = Array.from({ length: 10 }).map((_, i) => ({
  files: { originalPath: '', displayPath: '', thumbPath: '', mime: 'image/jpeg', width: 800, height: 1200, exif: {} },
  enriched: {
    title: `Sample #${i + 1}`,
    series: 'Sample Series',
    issueNumber: String(i + 1),
    publisher: PUBLISHERS[i % 2],
    coverDate: `199${i}-01`,
    primaryCharacters: HEROES[i % 2],
    variant: { isVariant: false, label: '' },
    barcode: '', summary: 'Demo item for the interface.', keywords: ['sample'], confidence: 0.5
  },
  condition: { rating: 7, notes: '' },
  status: 'enriched'
}));

const docs = await Comic.insertMany(items);
for (const [i, doc] of docs.entries()) {
  const dir = path.join(IMAGE_DIR, doc._id.toString());
  await fsp.mkdir(dir, { recursive: true });
  const svg = coverSvg(i + 1);
  const originalPath = path.join(dir, 'original.jpg');
  const displayPath = path.join(dir, 'display.jpg');
  const thumbPath = path.join(dir, 'thumb.jpg');
  await sharp(svg).jpeg({ quality: 85 }).toFile(originalPath);
  await sharp(svg).jpeg({ quality: 85 }).toFile(displayPath);
  await sharp(svg).resize({ width: 512, height: 512, fit: 'cover' }).jpeg({ quality: 85 }).toFile(thumbPath);
  doc.files.originalPath = originalPath;
  doc.files.displayPath = displayPath;
  doc.files.thumbPath = thumbPath;
  await doc.save();
}
console.log(`Seeded ${docs.length} demo items with placeholder covers`);
process.exit(0);
