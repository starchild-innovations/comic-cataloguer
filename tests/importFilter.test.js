import test from 'node:test';
import assert from 'node:assert';
import { sortFiles, skippedNames, MAX_BYTES } from '../renderer/components/importFilter.js';

const file = (name, type = '', size = 1000) => ({ name, type, size });

test('sortFiles keeps JPEG and PNG, skips other types and files over 25 MB', () => {
  const files = [
    file('a.jpg', 'image/jpeg'), file('b.PNG'), file('c.heic', 'image/heic'),
    file('notes.txt', 'text/plain'), file('huge.jpg', 'image/jpeg', MAX_BYTES + 1)
  ];
  const { list, unsupported, tooBig } = sortFiles(files);
  assert.deepStrictEqual(list.map(f => f.name), ['a.jpg', 'b.PNG']);
  assert.deepStrictEqual(unsupported.map(f => f.name), ['c.heic', 'notes.txt']);
  assert.deepStrictEqual(tooBig.map(f => f.name), ['huge.jpg']);
});

test('hidden and system files from a dropped folder are skipped quietly', () => {
  const { list, unsupported, tooBig } = sortFiles([file('.DS_Store'), file('Thumbs.db'), file('desktop.ini'), file('x.jpeg')]);
  assert.deepStrictEqual(list.map(f => f.name), ['x.jpeg']);
  assert.strictEqual(unsupported.length + tooBig.length, 0);
});

test('skippedNames names the first file and counts the rest', () => {
  assert.strictEqual(skippedNames([]), '');
  assert.strictEqual(skippedNames([file('Cover12.heic')]), 'Skipped Cover12.heic');
  assert.strictEqual(skippedNames([file('Cover12.heic'), file('b.gif'), file('c.tif')]), 'Skipped Cover12.heic and 2 more');
});
