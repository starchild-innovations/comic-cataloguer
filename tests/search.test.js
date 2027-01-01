import test from 'node:test';
import assert from 'node:assert';
import { parseSearch, searchConditions } from '../server/lib/search.js';

const comic = (id, title, series, issueNumber, more = {}) => ({
  _id: id, tags: more.tags || [],
  enriched: { title, series, issueNumber, coverDate: more.coverDate, primaryCharacters: more.characters || [], summary: more.summary || '' }
});
const LIBRARY = [
  comic('bat423', 'Batman', 'Batman', '423', { coverDate: '1988-09' }),
  comic('bat428', 'Batman', 'Batman', '428', { coverDate: '1988-12', summary: 'Part 1 of 4' }),
  comic('bat404', 'Batman: Year One', 'Batman', '404', { coverDate: '1987-02' }),
  comic('bat1423', 'Batman', 'Batman', '1423'),
  comic('x2099', 'X-Men 2099', 'X-Men 2099', '1', { coverDate: '1993-10' }),
  comic('ff48', 'Fantastic Four', 'Fantastic Four', '#048', { characters: ['Silver Surfer'] }),
  comic('asm300', 'The Amazing Spider-Man', 'Amazing Spider-Man', '300', { characters: ['Venom'], tags: ['key (first)'] })
];

// Stands in for MongoDB text search: whole words, any of them, or every phrase.
async function findText(search) {
  const text = c => [c.enriched.title, c.enriched.series, ...c.enriched.primaryCharacters, c.enriched.summary, ...c.tags].join(' | ').toLowerCase();
  const phrases = [...search.toLowerCase().matchAll(/"([^"]+)"/g)].map(m => m[1]);
  const words = (search.toLowerCase().match(/[a-z0-9]+/g) || []).filter(w => w !== 'the'); // MongoDB skips such words
  return LIBRARY.filter(c => phrases.length
    ? phrases.every(p => text(c).includes(p))
    : words.some(w => (text(c).match(/[a-z0-9]+/g) || []).includes(w))).map(c => c._id);
}

// The few MongoDB operators the conditions use.
function meets(doc, condition) {
  return Object.entries(condition).every(([key, want]) => {
    if (key === '$and') return want.every(c => meets(doc, c));
    if (key === '$or') return want.some(c => meets(doc, c));
    if (key === '$nor') return !want.some(c => meets(doc, c));
    const value = key.split('.').reduce((o, k) => o?.[k], doc);
    if (want.$in) return want.$in.includes(value);
    if (want.$nin) return !want.$nin.includes(value);
    const pattern = new RegExp(want.$regex, want.$options + 'u');
    return [].concat(value ?? []).some(v => pattern.test(v));
  });
}

async function find(q) {
  const conditions = await searchConditions(q, findText);
  return LIBRARY.filter(c => conditions.every(x => meets(c, x))).map(c => c._id);
}

test('an issue number finds that issue only', async () => {
  for (const q of ['423', '#423', 'batman 423', 'Batman #423', 'batman issue 423', '423 bat', '0423']) {
    assert.deepStrictEqual(await find(q), ['bat423'], q);
  }
  assert.deepStrictEqual(await find('48'), ['ff48']); // saved as "#048"
  assert.deepStrictEqual(await find('batman 1'), []); // not "Part 1 of 4" in a summary
  assert.deepStrictEqual(await find('batman 999'), []);
});

test('a number in a title, or the cover year, is found', async () => {
  assert.deepStrictEqual(await find('x-men 2099'), ['x2099']);
  assert.deepStrictEqual(await find('2099'), ['x2099']);
  assert.deepStrictEqual(await find('x-men 2099 1'), ['x2099']);
  assert.deepStrictEqual(await find('batman 1988'), ['bat423', 'bat428']);
  assert.deepStrictEqual(await find('fantastic 4'), ['ff48']);
  assert.deepStrictEqual(await find('fantastic 4 48'), ['ff48']);
});

test('the start of a word is enough', async () => {
  const batmen = ['bat423', 'bat428', 'bat404', 'bat1423'];
  assert.deepStrictEqual(await find('bat'), batmen);
  assert.deepStrictEqual(await find('the bat'), batmen);
  assert.deepStrictEqual(await find('bat ye'), ['bat404']);
  assert.deepStrictEqual(await find('spider-m'), ['asm300']);
  assert.deepStrictEqual(await find('ven'), ['asm300']);
  assert.deepStrictEqual(await find('atman'), []); // the start, not the middle
});

test('whole words still find any of them, and phrases stay exact', async () => {
  assert.deepStrictEqual(await find('venom surfer'), ['ff48', 'asm300']);
  assert.deepStrictEqual(await find('"amazing spider"'), ['asm300']);
  assert.deepStrictEqual(await find('"spider amazing"'), []);
  assert.deepStrictEqual(await find('"year one" 404'), ['bat404']);
});

test('a quoted title with its issue number finds that issue', async () => {
  for (const q of ['"batman 423"', '"Batman #423"', '"batman  0423"']) assert.deepStrictEqual(await find(q), ['bat423'], q);
  assert.deepStrictEqual(await find('"amazing spider-man 300"'), ['asm300']);
  assert.deepStrictEqual(await find('"x-men 2099"'), ['x2099']);
  assert.deepStrictEqual(await find('"batman 999"'), []);
});

test('a dash leaves out what it names, alone or beside other words', async () => {
  assert.deepStrictEqual(await find('-batman'), ['x2099', 'ff48', 'asm300']);
  assert.deepStrictEqual(await find('-batman  -venom'), ['x2099', 'ff48']);
  assert.deepStrictEqual(await find('batman -year'), ['bat423', 'bat428', 'bat1423']);
  assert.deepStrictEqual(await find('batman -"year one"'), ['bat423', 'bat428', 'bat1423']);
  assert.deepStrictEqual(await find('batman -423'), ['bat428', 'bat404', 'bat1423']);
  assert.deepStrictEqual(await find('spider -venom'), []);
});

test('typed symbols are taken as they are, not as a pattern', async () => {
  for (const q of ['.*', 'b.t', '(', '[a', 'b+|q', '^b', '\\', '$', 'a\0b(']) {
    assert.deepStrictEqual(await find(q), [], JSON.stringify(q));
  }
  assert.deepStrictEqual(await find('"key (first)"'), ['asm300']);
});

test('an empty search, or a bare dash, searches nothing', async () => {
  const nothing = { words: [], phrases: [], numbers: [], exclude: [] };
  for (const q of ['', undefined, '-', ' "" ']) {
    assert.deepStrictEqual(parseSearch(q), nothing);
    assert.deepStrictEqual(await searchConditions(q, findText), []);
  }
});

test('a dash with a hyphenated name leaves out that name, not every part of it', async () => {
  assert.deepStrictEqual(await find('-spider-man'), ['bat423', 'bat428', 'bat404', 'bat1423', 'x2099', 'ff48']);
  const asked = [];
  await searchConditions('-spider-man -batman', async (s) => { asked.push(s); return []; });
  assert.deepStrictEqual(asked, ['"spider-man"', 'batman']);
});
