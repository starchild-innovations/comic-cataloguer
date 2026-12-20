import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';

process.env.NODE_ENV = 'test';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-files-'));
process.env.IMAGE_DIR = dir;

const { default: Comic } = await import('../server/models/Comic.js');
const { default: exportRoutes } = await import('../server/routes/export.js');
const { default: fileRoutes } = await import('../server/routes/files.js');
const { default: errorMiddleware } = await import('../server/middleware/error.js');

// Two comics kept in memory in place of MongoDB; the second was removed from the library.
const comics = [
  { _id: 'a1', enriched: { title: 'Kept' }, deletedAt: null, files: { thumbPath: path.join(dir, 'a1', 'thumb.jpg') } },
  { _id: 'b2', enriched: { title: 'Removed' }, deletedAt: new Date(), files: { thumbPath: path.join(dir, 'b2', 'thumb.jpg') } },
  { _id: 'c3', enriched: { title: 'No file' }, deletedAt: null, files: { thumbPath: path.join(dir, 'c3', 'thumb.jpg') } }
];
for (const id of ['a1', 'b2']) {
  fs.mkdirSync(path.join(dir, id), { recursive: true });
  fs.writeFileSync(path.join(dir, id, 'thumb.jpg'), Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
}
let lastFilter = null;
Comic.find = async (filter) => {
  lastFilter = filter;
  return comics.filter(c => filter._id.$in.includes(c._id) && (!('deletedAt' in filter) || c.deletedAt === filter.deletedAt));
};
Comic.findById = (id) => ({ lean: async () => comics.find(c => c._id === id) || null });

const app = express();
app.use(express.json());
app.use('/api', exportRoutes, fileRoutes);
app.use(errorMiddleware);
const server = await new Promise(r => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
const base = () => `http://127.0.0.1:${server.address().port}`;
test.after(() => { server.close(); server.closeAllConnections(); fs.rmSync(dir, { recursive: true, force: true }); });

test('an export leaves out a comic that was removed from the library', async () => {
  const r = await fetch(`${base()}/api/export`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ids: ['a1', 'b2'], options: { format: 'json', includeImages: 'thumb' } })
  });
  assert.strictEqual(r.status, 200);
  const zip = Buffer.from(await r.arrayBuffer()).toString('latin1');
  assert.strictEqual(lastFilter.deletedAt, null);
  // File names are stored as plain text in a zip.
  assert.ok(zip.includes('data.json'));
  assert.ok(zip.includes('a1/thumb.jpg'));
  assert.ok(!zip.includes('b2/thumb.jpg'));
});

test('an export says which pictures were missing instead of leaving them out silently', async () => {
  const r = await fetch(`${base()}/api/export`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ids: ['a1', 'c3'], options: { format: 'json', includeImages: 'thumb' } })
  });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.headers.get('x-export-comics'), '2');
  assert.strictEqual(r.headers.get('x-export-missing-images'), '1');
  const zip = Buffer.from(await r.arrayBuffer()).toString('latin1');
  assert.ok(zip.includes('a1/thumb.jpg'));
  assert.ok(!zip.includes('c3/thumb.jpg'));
  assert.ok(zip.includes('missing_images.txt'));
});

test('an export with every picture present has no missing list', async () => {
  const r = await fetch(`${base()}/api/export`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ids: ['a1'], options: { format: 'json', includeImages: 'thumb' } })
  });
  assert.strictEqual(r.headers.get('x-export-missing-images'), '0');
  const zip = Buffer.from(await r.arrayBuffer()).toString('latin1');
  assert.ok(!zip.includes('missing_images.txt'));
});

test('the export notice names what was left out', async () => {
  const { exportSummary } = await import('../renderer/components/messages.js');
  assert.strictEqual(exportSummary({ selected: 2, comics: 2, missingImages: 0 }), 'Exported 2 comics');
  assert.strictEqual(
    exportSummary({ selected: 3, comics: 2, missingImages: 1 }),
    'Exported 2 comics (1 not exported: no longer in the library; 1 picture was missing from the images folder and left out; see missing_images.txt in the zip)'
  );
});

test('a picture whose file is gone answers a plain 404, without the folder path', async () => {
  const r = await fetch(`${base()}/api/file/c3/thumb`);
  assert.strictEqual(r.status, 404);
  const text = await r.text();
  assert.deepStrictEqual(JSON.parse(text), { ok: false, error: 'This image file is missing from the images folder.' });
  assert.ok(!text.includes(path.basename(dir)));
  assert.ok(!/ENOENT/.test(text));
});

test('a picture that is there is still sent', async () => {
  const r = await fetch(`${base()}/api/file/a1/thumb`);
  assert.strictEqual(r.status, 200);
  assert.strictEqual((await r.arrayBuffer()).byteLength, 4);
});
