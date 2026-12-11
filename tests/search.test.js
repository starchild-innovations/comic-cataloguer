import test from 'node:test';
import assert from 'node:assert';
import { parseSearch } from '../server/lib/search.js';

test('a search with words to find goes to text search as typed', () => {
  assert.deepStrictEqual(parseSearch('spider -venom'), { text: 'spider -venom', exclude: [] });
  assert.deepStrictEqual(parseSearch('"amazing spider" -venom'), { text: '"amazing spider" -venom', exclude: [] });
  assert.deepStrictEqual(parseSearch('venom'), { text: 'venom', exclude: [] });
});

test('a search made only of exclusions lists what to leave out', () => {
  assert.deepStrictEqual(parseSearch('-venom'), { text: null, exclude: ['venom'] });
  assert.deepStrictEqual(parseSearch(' -venom  -batman '), { text: null, exclude: ['venom', 'batman'] });
  assert.deepStrictEqual(parseSearch('-"first venom"'), { text: null, exclude: ['"first venom"'] });
});

test('an empty search, or a bare dash, searches nothing', () => {
  assert.deepStrictEqual(parseSearch(''), { text: null, exclude: [] });
  assert.deepStrictEqual(parseSearch(undefined), { text: null, exclude: [] });
  assert.deepStrictEqual(parseSearch('-'), { text: null, exclude: [] });
});
