// Which picked or dropped files the importer takes, and how skipped ones are named.
// Kept free of DOM code so tests can load it.

// Mirror the server's accepted MIME list (server/routes/upload.js)
// (HEIC is not accepted: the image library's prebuilt build can't decode it.)
const ACCEPTED_MIME = /^(image\/jpe?g|image\/png)$/i;
const ACCEPTED_EXT = /\.(jpe?g|png)$/i;
export const MAX_BYTES = 25 * 1024 * 1024; // matches the server's limit

export const isAcceptedFile = (f) => ACCEPTED_MIME.test(f.type) || Boolean(f.name && ACCEPTED_EXT.test(f.name));

// Hidden and system files that folders carry along; skipped without a notice.
export const isSystemFile = (f) => Boolean(f.name) && (f.name.startsWith('.') || /^(thumbs\.db|desktop\.ini)$/i.test(f.name));

// Sort files into ones to import and ones to skip (with a reason).
export function sortFiles(files) {
  const list = [];
  const unsupported = [];
  const tooBig = [];
  for (const f of files || []) {
    if (isSystemFile(f)) continue;
    if (!isAcceptedFile(f)) unsupported.push(f);
    else if (f.size > MAX_BYTES) tooBig.push(f);
    else list.push(f);
  }
  return { list, unsupported, tooBig };
}

// "Skipped Cover12.heic" or "Skipped Cover12.heic and 2 more"
export function skippedNames(files) {
  if (!files.length) return '';
  const first = files[0].name || 'a file';
  return files.length === 1 ? `Skipped ${first}` : `Skipped ${first} and ${files.length - 1} more`;
}
