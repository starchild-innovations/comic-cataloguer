import * as API from './components/api.js';
import { initUploader } from './components/uploader.js';
import { initGrid, renderGrid } from './components/grid.js';
import { initDrawer } from './components/drawer.js';
import { initFilters } from './components/filters.js';
import { toast } from './components/toasts.js';
import { initShortcuts } from './components/shortcuts.js';

const state = {
  items: [],
  page: 1,
  q: '',
  filters: {},
  selected: null
};

async function load(){
  const res = await API.listComics({ q: state.q, page: state.page, limit: 60, ...state.filters });
  if (res.ok){ state.items = res.data; render(); }
  else toast('Failed to load');
}

function render(){
  renderGrid(state.items, onSelect, onAction);
}

function onSelect(id){ state.selected = id; initDrawer(id, onUpdated); }
async function onUpdated(){ await load(); }

async function onAction(action, id){
  if (action === 'enrich'){
    const t = toast('Enriching…', { progress:true });
    const res = await API.enrich(id, { hint: '' });
    t.done(res.ok ? 'Enriched' : 'Failed');
    await load();
  }
  if (action === 'price'){
    const t = toast('Pricing…', { progress:true });
    const res = await API.price(id, { condition: { rating: 7, notes: '' } });
    t.done(res.ok ? 'Priced' : 'Failed');
    await load();
  }
  if (action === 'delete'){
    const ok = confirm('Delete this comic?');
    if (!ok) return;
    const res = await API.remove(id);
    toast(res.ok ? 'Deleted' : 'Failed');
    await load();
  }
}

// Topbar
document.getElementById('btnUpload').addEventListener('click', () => document.getElementById('fileInput').click());
document.getElementById('globalSearch').addEventListener('input', (e)=>{ state.q = e.target.value.trim(); load(); });

// Init modules
initUploader(load);
initGrid();
initFilters(f => { state.filters = f; load(); });
initShortcuts({
  upload: () => document.getElementById('fileInput').click(),
});

load();
