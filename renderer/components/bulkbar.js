import * as API from './api.js';
import { toast } from './toasts.js';
import { getSettings, pricingModeParam } from './settings.js';
import { bulkEnrichSummary, bulkPriceSummary, exportSummary, keptCorrections } from './messages.js';
import { REMOVE_HINT } from './grid.js';
import { isRunning, share } from './inflight.js';
import { closeDrawerFor } from './drawer.js';

let barEl;
let getIds = () => [];
let onClear = () => {};
let onChanged = () => {};

export function initBulkBar({ getSelection, onClearSelection, onChange }) {
  barEl = document.getElementById('bulkBar');
  getIds = getSelection;
  onClear = onClearSelection;
  onChanged = onChange;
}

export function updateBulkBar(ids) {
  if (!barEl) return;
  if (!ids.length) {
    barEl.hidden = true;
    barEl.replaceChildren();
    return;
  }
  barEl.hidden = false;
  barEl.replaceChildren();

  const count = document.createElement('span');
  count.className = 'count';
  count.textContent = `${ids.length} selected`;
  barEl.appendChild(count);

  const enrichBtn = mkBtn('Enrich', async () => bulkEnrich());
  const priceBtn = mkBtn('Price', async () => bulkPrice());
  const exportBtn = mkBtn('Export ZIP', async () => bulkExport(), 'btn-secondary');
  const deleteBtn = mkBtn('Delete', async () => bulkDelete(), 'btn-danger');
  deleteBtn.title = REMOVE_HINT;
  const clearBtn = mkBtn('Clear', () => onClear(), 'btn-ghost');

  const spacer = document.createElement('span');
  spacer.className = 'spacer';

  barEl.append(enrichBtn, priceBtn, exportBtn, deleteBtn, spacer, clearBtn);
}

function mkBtn(text, handler, cls = '') {
  const b = document.createElement('button');
  if (cls) b.className = cls;
  b.textContent = text;
  // One bulk action of a kind at a time: a double click must not start it twice.
  b.addEventListener('click', () => { if (!isRunning('bulk', text)) share('bulk', text, handler); });
  return b;
}

async function bulkEnrich() {
  const ids = getIds();
  if (!ids.length) return;

  // Pre-check daily quota — warn if batch exceeds remaining
  try {
    const lim = await API.enrichLimit();
    if (lim.ok && lim.data && Number.isFinite(lim.data.remaining)) {
      if (lim.data.remaining <= 0) {
        toast('Daily enrich limit reached, so the batch did not run. The limit resets at midnight UTC (DAILY_ENRICH_LIMIT in .env).', { sticky: true });
        return;
      }
      if (ids.length > lim.data.remaining) {
        const ok = confirm(
          `Daily enrich quota: ${lim.data.remaining} remaining, ${ids.length} selected. ` +
          `Continue and let the rest fail?`
        );
        if (!ok) return;
      }
    }
  } catch {}

  const t = toast(`Enriching 0/${ids.length}…`, { progress: true });
  let done = 0, failed = 0, kept = 0, firstError = '';
  for (const id of ids) {
    try {
      const r = await API.enrich(id, { hint: '' });
      if (!r.ok) { failed++; firstError = firstError || r.error; }
      else if (keptCorrections(r.data).length) kept++;
    } catch (e) { failed++; firstError = firstError || (e && e.message); }
    done++;
    t.update(done / ids.length);
  }
  t.done(bulkEnrichSummary({ total: ids.length, failed, kept, firstError }), { sticky: failed > 0, keep: kept > 0 });
  onChanged(ids);
}

async function bulkPrice() {
  const ids = getIds();
  if (!ids.length) return;
  const settings = getSettings();
  // Each comic is priced at its own saved condition; the default is only a fallback.
  const defaultRating = settings.defaultCondition || 7;
  const mode = pricingModeParam(settings);
  const t = toast(`Pricing 0/${ids.length}…`, { progress: true });
  let done = 0, skipped = 0, failed = 0, firstError = '';
  for (const id of ids) {
    try {
      const r = await API.price(id, { defaultRating, mode });
      if (r.code === 'NO_IDENTITY') skipped++;
      else if (!r.ok) { failed++; firstError = firstError || r.error; }
    } catch (e) { failed++; firstError = firstError || (e && e.message); }
    done++;
    t.update(done / ids.length);
  }
  const priced = done - skipped - failed;
  t.done(bulkPriceSummary({ total: ids.length, priced, skipped, failed, firstError }), { sticky: skipped + failed > 0 });
  onChanged(ids);
}

async function bulkExport() {
  const ids = getIds();
  if (!ids.length) return;
  const t = toast('Building zip…', { progress: true });
  const r = await API.exportSelected(ids);
  if (!r.ok) return t.done(r.error || 'Export failed', { sticky: true });
  const msg = exportSummary({ selected: ids.length, comics: r.comics, missingImages: r.missingImages });
  t.done(msg, { sticky: r.missingImages > 0 || r.comics < ids.length });
}

async function bulkDelete() {
  const ids = getIds();
  if (!ids.length) return;
  const r = await API.bulkDelete(ids);
  if (!r.ok) return toast(r.error || 'Bulk delete failed', { sticky: true });

  // TTL scales with batch size: 8s minimum, +1s per 25 items, capped at 60s
  const ttl = Math.min(60_000, 8_000 + Math.floor(ids.length / 25) * 1_000);

  toast(`Removed ${ids.length} from the library. Their photos stay in the images folder.`, {
    ttl,
    action: {
      label: 'Undo',
      handler: async () => {
        const t = toast(`Restoring 0/${ids.length}…`, { progress: true });
        let done = 0, failed = 0, firstError = '';
        for (const id of ids) {
          try {
            const rr = await API.restore(id);
            if (!rr.ok) { failed++; firstError = firstError || rr.error; }
          } catch (e) { failed++; firstError = firstError || (e && e.message); }
          done++;
          t.update(done / ids.length);
        }
        t.done(`Restored ${done - failed}/${ids.length}${failed ? ` (${failed} failed${firstError ? `: ${firstError}` : ''})` : ''}`, { sticky: failed > 0 });
        onChanged();
      }
    }
  });
  closeDrawerFor(ids);
  onClear();
  onChanged();
}
