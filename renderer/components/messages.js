// Wording shared by the drawer and the bulk bar. No page access, so the tests can load it.

// Shown when a comic has earlier estimates but no current price: the comic it shows
// changed, either by a correction or by a new reading of the cover.
export const PRICE_OUTDATED =
  'No current price: the earlier estimates were made before this comic\'s title, series, issue, publisher or characters changed. Use Price to get a new one.';

// The line an export ends with. A comic whose picture file is gone is still in
// data.json, but its picture is not in the zip; missing_images.txt lists them.
export function exportSummary({ selected, comics, missingImages = 0 }) {
  const notes = [];
  const leftOut = Math.max(0, selected - comics);
  if (leftOut) notes.push(`${leftOut} not exported: no longer in the library`);
  if (missingImages) notes.push(`${missingImages} ${missingImages === 1 ? 'picture was' : 'pictures were'} missing from the images folder and left out; see missing_images.txt in the zip`);
  return `Exported ${comics} ${comics === 1 ? 'comic' : 'comics'}${notes.length ? ` (${notes.join('; ')})` : ''}`;
}

// The notice for photos left out because they look like comics already in the library.
// Each is { filename, matches }, where matches is the name of the comic it looked like.
// All of them are named: the notice is the only place that says which photos were left out.
export function lookAlikeNotice(skipped) {
  const names = skipped.map(s => `${s.filename} (looks like ${s.matches || 'a comic with no title yet'})`);
  return `${skipped.length} ${skipped.length === 1 ? 'photo was' : 'photos were'} not imported, because ${skipped.length === 1 ? 'it looks like a comic' : 'they look like comics'} you already have: `
    + `${names.join(', ')}. Different issues can share a cover layout, so check before you close this.`;
}

// The drawer's fields, as they are named to the user.
export const FIELD_LABELS = {
  title: 'title', series: 'series', issueNumber: 'issue #', publisher: 'publisher',
  coverDate: 'cover date', primaryCharacters: 'characters', variant: 'variant label', barcode: 'barcode'
};

// The corrections that won over a new reading of the cover: after a reading, userEdits
// holds only the fields where the two differ. Older versions could also save a blank as a
// correction, so a reading can succeed and still show nothing new.
export const keptCorrections = (comic) => Object.keys((comic && comic.userEdits) || {}).map(k => FIELD_LABELS[k] || k);

// It was priced once, but what it shows has changed since, so no price counts now.
export const needsPrice = (comic) => !!(comic && comic.pricing && comic.pricing.length && comic.latestPriceSuggested == null);

// What to say beside a current price that was made for another condition or variant.
// Estimates made by v0.1.21 and earlier don't say what they were for.
// A comic without a condition is priced at the default from Settings, so it is compared with that.
export function priceNote(entry = {}, { rating, variant, defaultRating } = {}) {
  const was = [], now = [];
  const current = rating ?? defaultRating;
  if (entry.condition != null && current != null && Number(entry.condition) !== Number(current)) {
    was.push(`condition ${entry.condition}`);
    now.push(rating == null ? `no condition (the default, ${current}, is used)` : `condition ${rating}`);
  }
  if (entry.variant != null && String(entry.variant).trim() !== String(variant || '').trim()) {
    was.push(entry.variant ? `variant "${entry.variant}"` : 'no variant');
    now.push(variant ? `variant "${variant}"` : 'no variant');
  }
  return was.length ? `Priced for ${was.join(', ')}; now ${now.join(', ')}. Use Price to get a new estimate.` : '';
}

// What Enrich on a card says when it worked.
export function enrichedMessage(comic) {
  const kept = keptCorrections(comic);
  const price = needsPrice(comic) ? ' Its old price no longer counts, because its details changed: use Price to get a new one.' : '';
  if (!kept.length) return price ? `Enriched.${price}` : 'Enriched';
  return `The cover was read, but your saved corrections were kept (${kept.join(', ')}). To replace them with a new reading, open the comic and use Re-enrich.${price}`;
}

// What both bulk summaries say about comics that were not sent to OpenAI.
function notSent({ removed, notRun }) {
  const notes = [];
  if (removed) notes.push(`${removed} skipped: no longer in the library`);
  if (notRun) notes.push(`stopped, so ${notRun} ${notRun === 1 ? 'was' : 'were'} not sent`);
  return notes;
}

// The line a bulk Enrich ends with. kept is how many of those read kept a correction.
export function bulkEnrichSummary({ total, failed = 0, kept = 0, unpriced = 0, removed = 0, notRun = 0, firstError = '' }) {
  const notes = notSent({ removed, notRun });
  if (kept) notes.push(`${kept} kept your corrections; to replace them, open a comic and use Re-enrich`);
  if (unpriced) notes.push(`${unpriced} ${unpriced === 1 ? 'needs' : 'need'} a new price, because the details changed`);
  if (failed) notes.push(`${failed} failed${firstError ? `: ${firstError}` : ''}`);
  return `Enriched ${total - failed - removed - notRun}/${total}${notes.length ? ` (${notes.join('; ')})` : ''}`;
}

// The line a bulk price ends with. Comics with nothing to price from are skipped, not failed.
export function bulkPriceSummary({ total, priced, skipped = 0, failed = 0, removed = 0, notRun = 0, firstError = '' }) {
  const notes = notSent({ removed, notRun });
  if (skipped) notes.push(`${skipped} skipped: no title or series yet. Enrich ${skipped === 1 ? 'it' : 'them'} or type one, then price again`);
  if (failed) notes.push(`${failed} failed${firstError ? `: ${firstError}` : ''}`);
  return `Priced ${priced}/${total}${notes.length ? ` (${notes.join('; ')})` : ''}`;
}
