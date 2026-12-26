import test from 'node:test';
import assert from 'node:assert';
import { diffEdits, mergeEdits, identityChanged } from '../server/lib/edits.js';
import { applyPriceMode, pickConditionRating } from '../server/lib/pricing.js';
import errorMiddleware from '../server/middleware/error.js';

const ai = {
  title: 'The Amazing Spider-Man', series: 'The Amazing Spider-Man', issueNumber: '300',
  publisher: 'Marvel Comics', coverDate: '1988-05', primaryCharacters: ['Spider-Man', 'Venom'],
  variant: { isVariant: false, label: '' }, barcode: null, summary: 'First full Venom.', confidence: 0.9
};
// What the drawer sends: every field, edited or not.
const form = (over = {}) => ({
  title: ai.title, series: ai.series, issueNumber: ai.issueNumber, publisher: ai.publisher,
  coverDate: ai.coverDate, primaryCharacters: ['Spider-Man', 'Venom'],
  variant: { isVariant: false, label: '' }, barcode: '', ...over
});

test('saving an unchanged form stores no corrections', () => {
  assert.deepStrictEqual(diffEdits(form(), ai), {});
});

test('only the corrected fields are kept, and they win in the shown details', () => {
  const edits = diffEdits(form({ title: 'Detective Comics', publisher: 'DC', primaryCharacters: ['Batman'] }), ai);
  assert.deepStrictEqual(edits, { title: 'Detective Comics', publisher: 'DC', primaryCharacters: ['Batman'] });
  const shown = mergeEdits(ai, edits);
  assert.strictEqual(shown.title, 'Detective Comics');
  assert.strictEqual(shown.publisher, 'DC');
  assert.deepStrictEqual(shown.primaryCharacters, ['Batman']);
  assert.strictEqual(shown.issueNumber, '300');      // untouched fields keep the AI's reading
  assert.strictEqual(shown.summary, '');                 // it described the uncorrected comic
});

test('clearing a field is a correction; spacing alone is not', () => {
  assert.deepStrictEqual(diffEdits(form({ issueNumber: '' }), ai), { issueNumber: '' });
  assert.deepStrictEqual(diffEdits(form({ title: '  The Amazing Spider-Man ' }), ai), {});
  assert.deepStrictEqual(diffEdits(form({ primaryCharacters: [' Spider-Man', 'Venom '] }), ai), {});
});

test('a variant label is a correction with isVariant set', () => {
  assert.deepStrictEqual(diffEdits(form({ variant: { isVariant: true, label: 'Newsstand' } }), ai), { variant: { isVariant: true, label: 'Newsstand' } });
});

test('a partial save keeps earlier corrections', () => {
  const previous = { publisher: 'DC' };
  assert.deepStrictEqual(diffEdits({ title: 'Detective Comics' }, ai, previous), { title: 'Detective Comics', publisher: 'DC' });
});

test('a correction the new AI reading agrees with is dropped', () => {
  const newRead = { ...ai, publisher: 'DC' };
  assert.deepStrictEqual(diffEdits({ publisher: 'DC', title: 'Detective Comics' }, newRead), { title: 'Detective Comics' });
});

test('pricing uses the asked-for condition, else the saved one, else the default', () => {
  assert.strictEqual(pickConditionRating(9, 4, 7), 9);
  assert.strictEqual(pickConditionRating(undefined, 4, 7), 4);   // grid and bulk Price
  assert.strictEqual(pickConditionRating(undefined, undefined, 6), 6);
  assert.strictEqual(pickConditionRating(undefined, null, undefined), 7);
  assert.strictEqual(pickConditionRating('', 3, 7), 3);
  assert.strictEqual(pickConditionRating(15, 4, 7), 10);
});

test('correcting which comic it is hides the AI summary and keywords of the old reading', () => {
  const withKw = { ...ai, keywords: ['venom', 'symbiote'] };
  const shown = mergeEdits(withKw, diffEdits(form({ title: 'Detective Comics', primaryCharacters: ['Batman'] }), withKw));
  assert.strictEqual(shown.summary, '');
  assert.deepStrictEqual(shown.keywords, []);
  assert.strictEqual(withKw.summary, 'First full Venom.');      // the AI's reading is kept as it was
  // A correction that doesn't change which comic it is keeps the summary.
  const dated = mergeEdits(withKw, diffEdits(form({ coverDate: '1988-06' }), withKw));
  assert.strictEqual(dated.summary, 'First full Venom.');
  assert.strictEqual(mergeEdits(withKw, {}).summary, 'First full Venom.');
});

test('a price is out of date only when the correction changes which comic it is', () => {
  const batman = diffEdits(form({ title: 'Batman', series: 'Batman', issueNumber: '404', publisher: 'DC', primaryCharacters: ['Batman'] }), ai);
  assert.strictEqual(identityChanged({}, batman), true);               // first correction
  assert.strictEqual(identityChanged(batman, batman), false);          // saving the same form again
  assert.strictEqual(identityChanged(batman, { ...batman, issueNumber: '405' }), true);
  assert.strictEqual(identityChanged(batman, {}), true);               // the correction was undone
  // Cover date, variant and barcode don't change which comic was priced.
  assert.strictEqual(identityChanged({}, diffEdits(form({ coverDate: '1988-06', barcode: '123' }), ai)), false);
  assert.strictEqual(identityChanged(batman, { ...batman, coverDate: '1987-01' }), false);
  // Spacing alone is not a change.
  assert.strictEqual(identityChanged({ primaryCharacters: ['Batman'] }, { primaryCharacters: [' Batman '] }), false);
});

test("the AI's price is used as given; only the setting moves it", () => {
  const llm = { suggested: 100, low: 80, mid: 100, high: 130, factors: ['First full Venom'], confidence: 0.8 };
  assert.deepStrictEqual(
    { ...applyPriceMode(llm, 'balanced'), factors: undefined },
    { suggested: 100, low: 80, mid: 100, high: 130, factors: undefined, confidence: 0.8 });
  assert.deepStrictEqual(applyPriceMode(llm, 'balanced').factors, ['First full Venom']);
  assert.strictEqual(applyPriceMode(llm, 'conservative').suggested, 90);
  assert.strictEqual(applyPriceMode(llm, 'aggressive').suggested, 110);
  assert.ok(applyPriceMode(llm, 'aggressive').factors.some(f => /Aggressive/.test(f)));
  // a missing or inconsistent range is filled around the suggestion
  const bare = applyPriceMode({ suggested: 50, low: 70 }, 'balanced');
  assert.ok(bare.low <= 50 && bare.high >= 50 && bare.low <= bare.mid && bare.mid <= bare.high, JSON.stringify(bare));
  assert.strictEqual(bare.confidence, null);
});

test('a malformed comic id is a 400 with a plain message, not a 500', () => {
  let status, body;
  const res = { status(s) { status = s; return this; }, json(b) { body = b; return this; } };
  const err = Object.assign(new Error('Cast to ObjectId failed for value "nope"'), { name: 'CastError' });
  errorMiddleware(err, {}, res, () => {});
  assert.strictEqual(status, 400);
  assert.match(body.error, /not valid/);
});

test('a new reading that shows a different comic drops the old price; corrections saved meanwhile are kept', async () => {
  const { applyReading } = await import('../server/lib/edits.js');
  const batman = { title: 'Batman', series: 'Batman', issueNumber: '423', publisher: 'DC Comics', primaryCharacters: ['Batman'] };
  const comic = () => ({
    status: 'priced', latestPriceSuggested: 400, audit: [],
    aiEnriched: ai, userEdits: { ...batman }, enriched: mergeEdits(ai, batman)
  });

  // Re-enrich replacing the corrections: it is Spider-Man again, so the Batman price goes.
  const replaced = applyReading(comic(), ai, { dropEdits: true });
  assert.strictEqual(replaced.enriched.title, 'The Amazing Spider-Man');
  assert.deepStrictEqual(replaced.userEdits, {});
  assert.strictEqual(replaced.latestPriceSuggested, undefined);
  assert.strictEqual(replaced.status, 'enriched');
  assert.deepStrictEqual(replaced.audit.map(a => a.field), ['userEdits', 'latestPriceSuggested']);

  // A plain re-enrich keeps the corrections, so it is still Batman and the price stands.
  const kept = applyReading(comic(), ai);
  assert.strictEqual(kept.enriched.title, 'Batman');
  assert.strictEqual(kept.latestPriceSuggested, 400);
  assert.strictEqual(kept.status, 'priced');

  // No corrections, and the AI now reads another comic: the price goes.
  const plain = { status: 'priced', latestPriceSuggested: 50, audit: [], aiEnriched: ai, userEdits: {}, enriched: { ...ai } };
  applyReading(plain, { ...ai, title: 'Batman', series: 'Batman', issueNumber: '423', publisher: 'DC Comics', primaryCharacters: ['Batman'] });
  assert.strictEqual(plain.latestPriceSuggested, undefined);

  // The same comic read again (only the summary differs) keeps its price.
  const same = { status: 'priced', latestPriceSuggested: 50, audit: [], aiEnriched: ai, userEdits: {}, enriched: { ...ai } };
  applyReading(same, { ...ai, summary: 'Venom, fully.' });
  assert.strictEqual(same.latestPriceSuggested, 50);
  assert.strictEqual(same.status, 'priced');

  // A new comic is marked enriched.
  const fresh = { status: 'new', audit: [], userEdits: {}, enriched: {} };
  applyReading(fresh, ai);
  assert.strictEqual(fresh.status, 'enriched');
});

test('database-unreachable errors get the plain MongoDB message', async () => {
  const { isDatabaseUnreachable, DB_UNREACHABLE } = await import('../server/middleware/error.js');
  const named = (name, message = 'connect ECONNREFUSED 127.0.0.1:27017') => Object.assign(new Error(message), { name });
  assert.strictEqual(isDatabaseUnreachable(named('MongoServerSelectionError')), true);
  assert.strictEqual(isDatabaseUnreachable(named('MongoNetworkError')), true);
  assert.strictEqual(isDatabaseUnreachable(named('MongooseError', 'Operation `comics.find()` buffering timed out after 10000ms')), true);
  assert.strictEqual(isDatabaseUnreachable(named('MongooseError', 'something else')), false);
  assert.strictEqual(isDatabaseUnreachable(new Error('connect ECONNREFUSED')), false);
  let status, body;
  const res = { status(s) { status = s; return this; }, json(b) { body = b; return this; } };
  errorMiddleware(named('MongoServerSelectionError'), {}, res, () => {});
  assert.strictEqual(status, 503);
  assert.strictEqual(body.error, DB_UNREACHABLE);
  assert.doesNotMatch(body.error, /ECONNREFUSED/);
});
