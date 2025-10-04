
import mongoose from 'mongoose';
import dotenv from 'dotenv';
import Comic from '../server/models/Comic.js';

dotenv.config();
await mongoose.connect(process.env.MONGODB_URI, { dbName: 'comic_cataloguer' });

const fake = n => Array.from({length:n}).map((_,i)=>({
  files: {
    originalPath: '', displayPath: '', thumbPath: '', mime: 'image/jpeg', width: 800, height: 1200, exif: {}
  },
  enriched: {
    title: `Sample #${i+1}`,
    series: 'Sample Series',
    issueNumber: String(i+1),
    publisher: i%2? 'Marvel':'DC',
    coverDate: `199${i}-01`,
    primaryCharacters: i%2? ['Spider-Man']: ['Batman'],
    variant: { isVariant: false, label: '' },
    barcode: '', summary: 'Demo item for UI.', keywords: ['sample'], confidence: 0.5
  },
  condition: { rating: 7, notes: '' },
  status: 'enriched'
}));

await Comic.insertMany(fake(10));
console.log('Seeded 10 items');
process.exit(0);
