import * as API from './components/api.js';
import { initUploader } from './components/uploader.js';
import { initGrid, renderGrid, showSkeletons, getSelection, clearSelection } from './components/grid.js';
import { initDrawer } from './components/drawer.js';
import { initFilters, renderFilterChips } from './components/filters.js';
import { toast } from './components/toasts.js';
import { initShortcuts } from './components/shortcuts.js';
import { initBulkBar, updateBulkBar } from './components/bulkbar.js';
import { openSettingsDialog } from './components/settingsDialog.js';
import { openDashboard } from './components/dashboard.js';
import { getSettings, updateSettings, applyTheme, onSettingsChange, pricingModeParam } from './components/settings.js';

const state = {
  items: [],
  page: 1,
  q: '',
  sort: 'recent',
  filters: {},
  selected: null,
  loading: false,
  hasMore: true,
};

applyTheme(getSettings().theme);
onSettingsChange(s => applyTheme(s.theme));

async function load({ append = false } = {}) {
  if (state.loading) return;
  state.loading = true;
  if (!append) {
    state.page = 1;
    state.hasMore = true;
    showSkeletons(getSettings().pageSize > 24 ? 12 : 6);
  }
  const params = {
    q: state.q,
    page: state.page,
    limit: getSettings().pageSize || 60,
    sort: state.sort,
    ...state.filters
  };
  const res = await API.listComics(params);
  if (res.ok) {
    if (append) state.items = state.items.concat(res.data);
    else state.items = res.data;
    state.hasMore = res.data.length === Number(params.limit);
    render();
  } else {
    toast('Could not load your collection. Check that the app is still running, then try again.', { sticky: true });
  }
  state.loading = false;
}

function render() {
  const filtered = !!state.q || Object.values(state.filters).some(Boolean);
  renderGrid(state.items, onSelect, onAction, { filtered });
  renderFilterChips(state.filters, (key) => {
    delete state.filters[key];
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
  if (action === 'enrich') {
    const t = toast('Enriching…', { progress: true });
    const res = await API.enrich(id, { hint: '' });
    t.done(res.ok ? 'Enriched' : (res.error || 'Reading the cover failed'), { sticky: !res.ok });
    await load();
  }
  if (action === 'price') {
    const t = toast('Pricing…', { progress: true });
    const settings = getSettings();
    // The server uses the comic's saved condition; the default is only a fallback.
    const res = await API.price(id, { defaultRating: settings.defaultCondition || 7, mode: pricingModeParam(settings) });
    t.done(res.ok ? 'Priced' : (res.error || 'Pricing failed'), { sticky: !res.ok });
    await load();
  }
  if (action === 'delete') {
    await softDelete(id);
  }
}

async function softDelete(id) {
  const r = await API.remove(id);
  if (!r.ok) return toast(r.error || 'Delete failed', { sticky: true });
  toast('Deleted', {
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
initUploader(load);
initGrid({
  onSelectionChange: (ids) => updateBulkBar(ids)
});
initBulkBar({
  getSelection,
  onClearSelection: () => { clearSelection(); updateBulkBar([]); },
  onChange: load
});
initFilters(f => {
  state.filters = f;
  resetSelection();
  load();
});
initShortcuts({
  upload: () => document.getElementById('fileInput').click()
});

// Infinite scroll via IntersectionObserver
const sentinel = document.getElementById('gridSentinel');
const io = new IntersectionObserver(async (entries) => {
  if (entries[0].isIntersecting && state.hasMore && !state.loading && state.items.length) {
    state.page += 1;
    state.loading = true;
    const params = {
      q: state.q,
      page: state.page,
      limit: getSettings().pageSize || 60,
      sort: state.sort,
      ...state.filters
    };
    const res = await API.listComics(params);
    if (res.ok) {
      state.items = state.items.concat(res.data);
      state.hasMore = res.data.length === Number(params.limit);
      renderGrid(res.data, onSelect, onAction, { append: true });
    }
    state.loading = false;
  }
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
