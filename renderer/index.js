import * as API from './components/api.js';
import { initUploader } from './components/uploader.js';
import { initGrid, renderGrid, showSkeletons, showLoadError, getSelection, clearSelection, deselect } from './components/grid.js';
import { initDrawer, refreshDrawer, closeDrawerFor } from './components/drawer.js';
import { initFilters, renderFilterChips, refreshPublishers, clearFilterField } from './components/filters.js';
import { createListLoader } from './components/listLoader.js';
import { toast, clearNotices } from './components/toasts.js';
import { isRunning } from './components/inflight.js';
import { enrichedMessage } from './components/messages.js';
import { initShortcuts } from './components/shortcuts.js';
import { initBulkBar, updateBulkBar } from './components/bulkbar.js';
import { openSettingsDialog } from './components/settingsDialog.js';
import { openDashboard } from './components/dashboard.js';
import { getSettings, updateSettings, applyTheme, onSettingsChange, pricingModeParam } from './components/settings.js';

const state = {
  items: [],
  q: '',
  sort: 'recent',
  filters: {},
  selected: null,
};

applyTheme(getSettings().theme);
// The page size of the list on screen. Every page of one list has to use the same size,
// or comics are repeated or left out.
let pageSize = getSettings().pageSize;
onSettingsChange(s => {
  applyTheme(s.theme);
  if (s.pageSize !== pageSize) load();
});

const list = createListLoader({
  fetchPage: async (page) => {
    if (page === 1) pageSize = getSettings().pageSize;
    const limit = pageSize || 60;
    const res = await API.listComics({ q: state.q, page, limit, sort: state.sort, ...state.filters });
    return { ...res, hasMore: !!res.ok && res.data.length === Number(limit) };
  },
  onStart: () => showSkeletons(getSettings().pageSize > 24 ? 12 : 6),
  onResult: (data, { append }) => {
    state.items = append ? state.items.concat(data) : data;
    if (append) renderGrid(data, onSelect, onAction, { append: true });
    else render();
    fillWindow();
  },
  onError: ({ append, error }) => {
    if (append) {
      toast(error || 'Could not load more comics. Check that the app is still running.', { sticky: true });
      return;
    }
    state.items = [];
    showLoadError(error || 'Could not load your collection. Check that the app is still running, then try again.', load);
  }
});

// The scroll watcher below only reports a change, so a page too short to push the end of
// the list out of sight would be the last one loaded.
function fillWindow() {
  const end = document.getElementById('gridSentinel').getBoundingClientRect().top;
  if (state.items.length && end < window.innerHeight + 200) list.more();
}

function load() {
  refreshPublishers();
  return list.reload();
}

// After an action from outside the drawer: if one of these comics is open in it, the
// drawer shows the new details too.
function changed(ids = []) {
  refreshDrawer(ids);
  return load();
}

function render() {
  const filtered = !!state.q || Object.values(state.filters).some(Boolean);
  renderGrid(state.items, onSelect, onAction, { filtered });
  renderFilterChips(state.filters, (key) => {
    delete state.filters[key];
    clearFilterField(key);
    resetSelection();
    load();
  });
  updateBulkBar(getSelection());
}

function onSelect(id) {
  state.selected = id;
  initDrawer(id, onUpdated);
}
async function onUpdated() { await load(); }

async function onAction(action, id) {
  // A second click while the first is still running: its notice is already on screen.
  if (isRunning(action, id)) return;
  if (action === 'enrich') {
    const t = toast('Enriching…', { progress: true });
    const res = await API.enrich(id, { hint: '' });
    if (res.ok) clearNotices(`enrich ${id}`);
    const said = res.ok ? enrichedMessage(res.data) : (res.error || 'Reading the cover failed');
    t.done(said, { sticky: !res.ok, keep: res.ok && said !== 'Enriched', about: `enrich ${id}` });
    await changed([id]);
  }
  if (action === 'price') {
    const t = toast('Pricing…', { progress: true });
    const settings = getSettings();
    // The server uses the comic's saved condition; the default is only a fallback.
    const res = await API.price(id, { defaultRating: settings.defaultCondition || 7, mode: pricingModeParam(settings) });
    t.done(res.ok ? 'Priced' : (res.error || 'Pricing failed'), { sticky: !res.ok });
    await changed([id]);
  }
  if (action === 'delete') {
    await softDelete(id);
  }
}

async function softDelete(id) {
  const r = await API.remove(id);
  if (!r.ok) return toast(r.error || 'Delete failed', { sticky: true });
  deselect(id);
  closeDrawerFor([id]);
  toast('Removed from the library. Its photos stay in the images folder.', {
    ttl: 8000,
    action: {
      label: 'Undo',
      handler: async () => {
        const rr = await API.restore(id);
        if (rr.ok) { toast('Restored'); await load(); }
        else toast(rr.error || 'Could not restore that comic.', { sticky: true });
      }
    }
  });
  await load();
}

// Topbar wiring
document.getElementById('btnUpload').addEventListener('click', () => {
  document.getElementById('fileInput').click();
});
// In a narrow window the filters are behind this button.
const filtersBtn = document.getElementById('btnFilters');
function showFilters(open) {
  document.getElementById('filtersPanel').classList.toggle('open', open);
  filtersBtn.setAttribute('aria-expanded', String(open));
}
filtersBtn.addEventListener('click', () => showFilters(filtersBtn.getAttribute('aria-expanded') !== 'true'));
document.getElementById('btnSettings').addEventListener('click', openSettingsDialog);
document.getElementById('btnDashboard').addEventListener('click', openDashboard);
document.getElementById('btnTheme').addEventListener('click', () => {
  const next = getSettings().theme === 'dark' ? 'light' : 'dark';
  updateSettings({ theme: next });
});

function resetSelection() {
  clearSelection();
  updateBulkBar([]);
}

document.getElementById('globalSearch').addEventListener('input', debounce((e) => {
  state.q = e.target.value.trim();
  resetSelection();
  load();
}, 250));

document.getElementById('sortSelect').addEventListener('change', (e) => {
  state.sort = e.target.value;
  resetSelection();
  load();
});

// Init modules
initUploader(changed);
initGrid({
  onSelectionChange: (ids) => updateBulkBar(ids)
});
initBulkBar({
  getSelection,
  onClearSelection: () => { clearSelection(); updateBulkBar([]); },
  onChange: changed
});
initFilters(f => {
  state.filters = f;
  showFilters(false);
  resetSelection();
  load();
});
initShortcuts({
  upload: () => document.getElementById('fileInput').click()
});

// Infinite scroll via IntersectionObserver
const sentinel = document.getElementById('gridSentinel');
const io = new IntersectionObserver((entries) => {
  if (entries[0].isIntersecting && state.items.length) list.more();
}, { rootMargin: '200px' });
io.observe(sentinel);

function debounce(fn, ms) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}

load();
