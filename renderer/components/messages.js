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

// What Enrich on a card says when it worked.
export function enrichedMessage(comic) {
  const kept = keptCorrections(comic);
  if (!kept.length) return 'Enriched';
  return `The cover was read, but your saved corrections were kept (${kept.join(', ')}). To replace them with a new reading, open the comic and use Re-enrich.`;
}

// The line a bulk Enrich ends with. kept is how many of those read kept a correction.
export function bulkEnrichSummary({ total, failed = 0, kept = 0, firstError = '' }) {
  const notes = [];
  if (kept) notes.push(`${kept} kept your corrections; to replace them, open a comic and use Re-enrich`);
  if (failed) notes.push(`${failed} failed${firstError ? `: ${firstError}` : ''}`);
  return `Enriched ${total - failed}/${total}${notes.length ? ` (${notes.join('; ')})` : ''}`;
}

// The line a bulk price ends with. Comics with nothing to price from are skipped, not failed.
export function bulkPriceSummary({ total, priced, skipped = 0, failed = 0, firstError = '' }) {
  const notes = [];
  if (skipped) notes.push(`${skipped} skipped: no title or series yet. Enrich ${skipped === 1 ? 'it' : 'them'} or type one, then price again`);
  if (failed) notes.push(`${failed} failed${firstError ? `: ${firstError}` : ''}`);
  return `Priced ${priced}/${total}${notes.length ? ` (${notes.join('; ')})` : ''}`;
}
