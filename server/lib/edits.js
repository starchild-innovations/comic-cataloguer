// Corrections a user saves in the drawer win over the AI's reading.
//   enriched   = the details the app shows, searches, filters, sorts and prices from
//   aiEnriched = the AI's latest reading of the cover
//   userEdits  = only the fields the user changed from that reading
export const EDIT_FIELDS = ['title', 'series', 'issueNumber', 'publisher', 'coverDate', 'primaryCharacters', 'variant', 'barcode'];

function norm(field, v) {
  if (field === 'primaryCharacters') {
    const arr = Array.isArray(v) ? v : (v == null || v === '' ? [] : String(v).split(','));
    return arr.map(s => String(s ?? '').trim()).filter(Boolean).join(',');
  }
  if (field === 'variant') return String((v && v.label) || '').trim();
  return v == null ? '' : String(v).trim();
}

function clean(field, v) {
  if (field === 'primaryCharacters') {
    const s = norm(field, v);
    return s ? s.split(',') : [];
  }
  if (field === 'variant') {
    const label = norm(field, v);
    return { isVariant: !!label, label };
  }
  return norm(field, v);
}

// The fields of `input` that differ from the AI's reading. Fields not in `input`
// keep their earlier correction from `previous`.
export function diffEdits(input = {}, ai = {}, previous = {}) {
  const src = input && typeof input === 'object' ? input : {};
  const base = ai || {};
  const out = {};
  for (const f of EDIT_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(src, f)) {
      if (norm(f, src[f]) !== norm(f, base[f])) out[f] = clean(f, src[f]);
    } else if (previous && Object.prototype.hasOwnProperty.call(previous, f)) {
      out[f] = previous[f];
    }
  }
  return out;
}

// Fields that say which comic this is. When the user corrects one, the AI's
// summary and keywords describe the comic it thought it saw, so the shown
// details leave them out (they stay in aiEnriched).
export const IDENTITY_FIELDS = ['title', 'series', 'issueNumber', 'publisher', 'primaryCharacters'];

export function hasIdentityEdits(edits = {}) {
  return IDENTITY_FIELDS.some(f => edits && Object.prototype.hasOwnProperty.call(edits, f));
}

// True when two sets of corrections disagree about which comic it is. A price
// estimated before such a change was for a different comic.
export function identityChanged(previous = {}, next = {}) {
  const has = (o, f) => !!o && Object.prototype.hasOwnProperty.call(o, f);
  return IDENTITY_FIELDS.some(f =>
    has(previous, f) !== has(next, f) || (has(next, f) && norm(f, previous[f]) !== norm(f, next[f])));
}

export function mergeEdits(ai = {}, edits = {}) {
  const merged = { ...(ai || {}), ...(edits || {}) };
  if (hasIdentityEdits(edits)) {
    merged.summary = '';
    merged.keywords = [];
  }
  return merged;
}

// The same name written another way: capitals, the order of the characters, and
// "Marvel" for "Marvel Comics".
function loose(field, v) {
  const s = norm(field, v).toLowerCase();
  if (field === 'primaryCharacters') return s.split(',').sort().join(',');
  if (field === 'publisher') return s.replace(/\s+comics$/, '');
  return s;
}

// True when two sets of shown details describe the same comic.
export function sameIdentity(a = {}, b = {}) {
  return IDENTITY_FIELDS.every(f => loose(f, a?.[f]) === loose(f, b?.[f]));
}

// True when the details name a comic at all. Without a title or a series there is
// nothing to price or describe: the model would only make something up.
export function hasIdentity(details = {}) {
  return !!(norm('title', details?.title) || norm('series', details?.series));
}

// A query that matches a comic only while it still shows exactly these details.
export function identityFilter(details = {}) {
  return Object.fromEntries(IDENTITY_FIELDS.map(f => [`enriched.${f}`, details?.[f] ?? null]));
}

// Applies a new AI reading of the cover to a comic (a Mongoose document or a
// plain object with an `audit` array). Saved corrections still win unless
// dropEdits is set. If the comic it now shows is a different one, its saved
// price was for the old one and no longer counts (it stays in the history).
export function applyReading(doc, reading, { dropEdits = false } = {}) {
  const before = typeof doc.toObject === 'function' ? doc.toObject() : doc;
  const prev = { ...(before.userEdits || {}) };
  const shownBefore = before.enriched || {};
  const notes = [];
  let edits = diffEdits(prev, reading);
  if (dropEdits && Object.keys(prev).length) {
    notes.push({ field: 'userEdits', from: prev, to: {} });
    edits = {};
  }
  const shown = mergeEdits(reading, edits);
  doc.aiEnriched = reading;
  doc.userEdits = edits;
  doc.enriched = shown;
  if (doc.status === 'new') doc.status = 'enriched';
  if (before.latestPriceSuggested != null && !sameIdentity(shownBefore, shown)) {
    notes.push({ field: 'latestPriceSuggested', from: before.latestPriceSuggested, to: null });
    doc.latestPriceSuggested = undefined;
    if (doc.status === 'priced') doc.status = 'enriched';
  }
  for (const n of notes) doc.audit.push({ at: new Date(), ...n });
  return doc;
}
