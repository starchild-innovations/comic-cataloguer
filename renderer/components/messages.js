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
export function lookAlikeNotice(skipped, max = 5) {
  const names = skipped.slice(0, max).map(s => `${s.filename} (looks like ${s.matches || 'a comic with no title yet'})`);
  const more = skipped.length - names.length;
  return `${skipped.length} ${skipped.length === 1 ? 'photo was' : 'photos were'} not imported, because ${skipped.length === 1 ? 'it looks like a comic' : 'they look like comics'} you already have: `
    + `${names.join(', ')}${more > 0 ? ` and ${more} more` : ''}. Different issues can share a cover layout, so check before you close this.`;
}

// The line a bulk price ends with. Comics with nothing to price from are skipped, not failed.
export function bulkPriceSummary({ total, priced, skipped = 0, failed = 0, firstError = '' }) {
  const notes = [];
  if (skipped) notes.push(`${skipped} skipped: no title or series yet. Enrich ${skipped === 1 ? 'it' : 'them'} or type one, then price again`);
  if (failed) notes.push(`${failed} failed${firstError ? `: ${firstError}` : ''}`);
  return `Priced ${priced}/${total}${notes.length ? ` (${notes.join('; ')})` : ''}`;
}
