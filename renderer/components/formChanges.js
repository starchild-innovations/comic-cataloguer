// What the user changed in the drawer since it was filled. No page access, so the
// tests can load it.

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

// Both arguments are { userEdits, tags, condition } as read from the form. Returns the
// same shape with only what differs, so saving never writes back a field the user did
// not touch: the comic may have been read or priced since the drawer was filled.
export function changedSince(before, now) {
  const out = {};
  const edits = Object.entries(now.userEdits || {}).filter(([k, v]) => !same(before.userEdits?.[k], v));
  if (edits.length) out.userEdits = Object.fromEntries(edits);
  if (!same(before.tags, now.tags)) out.tags = now.tags;
  if (!same(before.condition, now.condition)) out.condition = now.condition;
  return out;
}

// The names of the form's fields whose text differs between two { name: text } maps.
export function changedFields(before = {}, now = {}) {
  return Object.keys(now).filter(name => now[name] !== before[name]);
}
