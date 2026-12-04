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

export function mergeEdits(ai = {}, edits = {}) {
  return { ...(ai || {}), ...(edits || {}) };
}
