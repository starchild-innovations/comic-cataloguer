import * as API from './api.js';
import { toast } from './toasts.js';
import { getSettings } from './settings.js';

// Mirror the server's accepted MIME list (server/routes/upload.js)
// (HEIC is not accepted: the image library's prebuilt build can't decode it.)
const ACCEPTED_MIME = /^(image\/jpe?g|image\/png)$/i;
const ACCEPTED_EXT = /\.(jpe?g|png)$/i;
const MAX_BYTES = 25 * 1024 * 1024; // matches the server's limit
const BATCH = 50;                    // the server takes at most 50 files per request
const isAcceptedFile = (f) => ACCEPTED_MIME.test(f.type) || (f.name && ACCEPTED_EXT.test(f.name));

export function initUploader(onDone) {
  const fileInput = document.getElementById('fileInput');
  const folderInput = document.getElementById('folderInput');
  const dropOverlay = document.getElementById('dropOverlay');

  fileInput.addEventListener('change', (e) => importFiles(e.target.files, onDone, fileInput));
  folderInput.addEventListener('change', (e) => importFiles(e.target.files, onDone, folderInput));

  let dragDepth = 0;
  window.addEventListener('dragenter', (e) => {
    if (!hasFiles(e)) return;
    dragDepth++;
    dropOverlay.hidden = false;
  });
  window.addEventListener('dragleave', () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) dropOverlay.hidden = true;
  });
  window.addEventListener('dragover', (e) => { if (hasFiles(e)) e.preventDefault(); });
  window.addEventListener('drop', async (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    dragDepth = 0;
    dropOverlay.hidden = true;
    const files = await collectFiles(e.dataTransfer);
    if (files.length) importFiles(files, onDone);
  });
}

function hasFiles(e) {
  return e.dataTransfer && [...(e.dataTransfer.types || [])].includes('Files');
}

async function collectFiles(dt) {
  const items = dt.items;
  if (!items) return [...(dt.files || [])];
  const out = [];
  const walkers = [];
  for (const item of items) {
    if (item.kind !== 'file') continue;
    const entry = item.webkitGetAsEntry?.();
    if (entry && entry.isDirectory) {
      walkers.push(walkDir(entry, out));
    } else {
      const f = item.getAsFile();
      if (f && isAcceptedFile(f)) out.push(f);
    }
  }
  await Promise.all(walkers);
  return out;
}

function walkDir(entry, out) {
  return new Promise((resolve) => {
    const reader = entry.createReader();
    const all = [];
    let batches = 0;
    const readBatch = () => {
      reader.readEntries(async (entries) => {
        // readEntries is documented to return up to 100 at a time and signals
        // end-of-stream with an empty array; some implementations are fragile,
        // so we count batches for a sanity warning.
        batches++;
        if (!entries.length) {
          if (batches === 1 && entry.name) {
            // first read empty: directory was empty (normal) — no warning
          }
          await Promise.all(all);
          resolve();
          return;
        }
        for (const e of entries) {
          if (e.isFile) {
            all.push(new Promise(r => e.file(f => {
              if (isAcceptedFile(f)) out.push(f);
              r();
            })));
          } else if (e.isDirectory) {
            all.push(walkDir(e, out));
          }
        }
        readBatch();
      }, (err) => {
        console.warn('[walkDir] readEntries error', err);
        resolve();
      });
    };
    readBatch();
  });
}

async function importFiles(files, onDone, inputEl) {
  const all = [...(files || [])];
  const accepted = all.filter(isAcceptedFile);
  const skipped = all.length - accepted.length;
  const list = accepted.filter(f => !(f.size > MAX_BYTES));
  const tooBig = accepted.length - list.length;
  if (skipped) toast(`Skipped ${skipped} unsupported file(s): JPEG or PNG only (save HEIC photos as JPEG first)`, { sticky: !list.length });
  if (tooBig) toast(`Skipped ${tooBig} file(s) over 25 MB`, { sticky: true });
  if (!list.length) {
    if (!skipped && !tooBig) toast('No image files');
    if (inputEl) inputEl.value = '';
    return;
  }

  const res = await uploadInBatches(list);
  if (inputEl) inputEl.value = '';
  if (!res) return;

  // Covers that look like one already in the collection: offer to keep a second copy.
  const similarNames = new Set(res.duplicates.filter(d => d.similar).map(d => d.filename));
  const similarFiles = list.filter(f => similarNames.has(f.name));
  if (similarFiles.length) {
    toast(`${similarFiles.length} cover${similarFiles.length === 1 ? ' looks' : 's look'} like a comic you already have.`, {
      ttl: 15000,
      action: {
        label: 'Import anyway',
        handler: async () => {
          const again = await uploadInBatches(similarFiles, { allowSimilar: true });
          if (again) onDone && onDone();
        }
      }
    });
  }

  // Auto-enrich if enabled
  const settings = getSettings();
  if (settings.autoEnrichOnImport && res.data.length) {
    autoEnrichBatch(res.data.map(d => d._id), onDone);
  } else {
    onDone && onDone();
  }
  if (inputEl) inputEl.value = '';
}

// Upload in batches of 50 and report the totals, with the first reason a file failed.
async function uploadInBatches(list, opts = {}) {
  const t = toast(`Importing ${list.length}…`, { progress: true });
  const res = { data: [], duplicates: [], restored: [], errors: [] };
  for (let i = 0; i < list.length; i += BATCH) {
    const chunk = list.slice(i, i + BATCH);
    const r = await API.uploadFiles(chunk, frac => t.update((i + frac * chunk.length) / list.length), opts);
    res.data.push(...(r.data || []));
    res.duplicates.push(...(r.duplicates || []));
    res.restored.push(...(r.restored || []));
    if (r.errors && r.errors.length) res.errors.push(...r.errors);
    else if (!r.ok) chunk.forEach(f => res.errors.push({ filename: f.name, reason: r.error || 'Import failed' }));
  }

  const created = res.data.length;
  const dupes = res.duplicates.length;
  const restored = res.restored.length;
  const failed = res.errors.length;
  if (!created && !dupes && !restored) {
    const first = res.errors[0];
    t.done(first ? `Nothing imported. ${first.filename}: ${first.reason}${failed > 1 ? ` (and ${failed - 1} more)` : ''}` : 'Import failed', { sticky: true });
    return null;
  }
  const parts = [`Imported ${created}`];
  if (dupes) parts.push(`${dupes} duplicate${dupes === 1 ? '' : 's'} skipped`);
  if (restored) parts.push(`${restored} restored`);
  if (failed) parts.push(`${failed} failed (${res.errors[0].filename}: ${res.errors[0].reason})`);
  t.done(parts.join(' • '), { sticky: failed > 0 });
  return res;
}

async function autoEnrichBatch(ids, onDone) {
  const t = toast(`Auto-enriching 0/${ids.length}…`, { progress: true });
  let done = 0, failed = 0, firstError = '';
  for (const id of ids) {
    try {
      const r = await API.enrich(id, { hint: '' });
      if (!r.ok) { failed++; firstError = firstError || r.error; }
    } catch (e) { failed++; firstError = firstError || (e && e.message); }
    done++;
    t.update(done / ids.length);
  }
  // Say why ("OpenAI rejected the API key..."), not only how many failed.
  t.done(`Enriched ${done - failed}/${ids.length}${failed ? ` (${failed} failed${firstError ? `: ${firstError}` : ''})` : ''}`, { sticky: failed > 0 });
  onDone && onDone();
}
