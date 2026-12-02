import * as API from './api.js';
import { toast } from './toasts.js';
import { getSettings } from './settings.js';

// Mirror the server's accepted MIME list (server/routes/upload.js)
const ACCEPTED_MIME = /^(image\/jpe?g|image\/png|image\/heic)$/i;
const ACCEPTED_EXT = /\.(jpe?g|png|heic)$/i;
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
  const list = all.filter(isAcceptedFile);
  const skipped = all.length - list.length;
  if (!list.length) {
    if (skipped) toast(`Skipped ${skipped} unsupported file(s) — JPEG/PNG/HEIC only`);
    else toast('No image files');
    return;
  }
  if (skipped) toast(`Skipped ${skipped} unsupported file(s)`);

  const t = toast(`Importing ${list.length}…`, { progress: true });
  const res = await API.uploadFiles(list, frac => t.update(frac));

  if (!res.ok) {
    t.done(res.error || 'Import failed', { sticky: true });
    if (inputEl) inputEl.value = '';
    return;
  }

  const created = res.data?.length || 0;
  const dupes = res.duplicates?.length || 0;
  const restored = res.restored?.length || 0;
  const failed = res.errors?.length || 0;

  const parts = [`Imported ${created}`];
  if (dupes) parts.push(`${dupes} duplicate${dupes === 1 ? '' : 's'} skipped`);
  if (restored) parts.push(`${restored} restored`);
  if (failed) parts.push(`${failed} failed`);
  t.done(parts.join(' • '));

  // Auto-enrich if enabled
  const settings = getSettings();
  if (settings.autoEnrichOnImport && res.data.length) {
    autoEnrichBatch(res.data.map(d => d._id), onDone);
  } else {
    onDone && onDone();
  }
  if (inputEl) inputEl.value = '';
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
