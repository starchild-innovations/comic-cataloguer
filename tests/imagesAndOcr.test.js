import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { findImage, clearOldUploads } from '../server/lib/storage.js';
import { maybeOCR } from '../server/lib/ocr.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-images-'));
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

test('a picture is found after the images folder has moved', async () => {
  process.env.IMAGE_DIR = path.join(dir, 'new');
  const here = path.join(dir, 'new', 'a1', 'thumb.jpg');
  fs.mkdirSync(path.dirname(here), { recursive: true });
  fs.writeFileSync(here, 'x');
  for (const saved of ['C:\\old\\images\\a1\\thumb.jpg', '/old/images/a1/thumb.jpg']) {
    assert.strictEqual(await findImage({ _id: 'a1', files: { thumbPath: saved } }, 'thumb'), here);
  }
  assert.strictEqual(await findImage({ _id: 'b2', files: { thumbPath: '/old/images/b2/thumb.jpg' } }, 'thumb'), null);
  assert.strictEqual(await findImage({ _id: 'c3' }, 'thumb'), null);
});

test('only old leftover uploads are cleared', async () => {
  const tmp = path.join(dir, 'tmp');
  fs.mkdirSync(tmp);
  const old = new Date(Date.now() - 2 * 60 * 60 * 1000);
  for (const [name, aged] of [['a'.repeat(32), true], ['b'.repeat(32), false], ['notes.txt', true]]) {
    fs.writeFileSync(path.join(tmp, name), 'x');
    if (aged) fs.utimesSync(path.join(tmp, name), old, old);
  }
  assert.strictEqual(await clearOldUploads(tmp), 1);
  assert.deepStrictEqual(fs.readdirSync(tmp).sort(), ['b'.repeat(32), 'notes.txt']);
  assert.strictEqual(await clearOldUploads(path.join(dir, 'none')), 0);
});

test('a failed OCR leaves the cover to be read without it, and is not retried at once', async () => {
  let tries = 0;
  const offline = async () => { tries++; throw new Error('fetch failed'); };
  process.env.ENABLE_OCR = 'false';
  assert.strictEqual(await maybeOCR('x.jpg', offline), null);
  assert.strictEqual(tries, 0);
  process.env.ENABLE_OCR = 'true';
  assert.strictEqual(await maybeOCR('x.jpg', async () => 'x'.repeat(5000)).then(t => t.length), 4000);
  assert.strictEqual(await maybeOCR('x.jpg', offline), null);
  assert.strictEqual(await maybeOCR('x.jpg', offline), null);
  assert.strictEqual(tries, 1);
});
