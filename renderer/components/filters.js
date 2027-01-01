import * as API from './api.js';

const SAVED_VIEWS = [
  { name: 'Marvel', filters: { publisher: 'Marvel' } },
  { name: 'DC', filters: { publisher: 'DC' } },
  { name: 'Pre-1980', filters: { yearMax: '1979' } },
  { name: 'Unenriched', filters: { status: 'new' } },
  { name: 'Needs review', filters: { needsReview: '1' } },
  { name: 'Has pricing', filters: { hasPricing: '1' } },
];

export function initFilters(onChange) {
  const el = document.getElementById('filtersPanel');
  el.replaceChildren();

  const h = document.createElement('h3');
  h.style.cssText = 'margin:6px 0 12px 4px;';
  h.textContent = 'Filters';
  el.appendChild(h);

  const fragments = {
    publisher: makeSelect('Publisher', 'fPublisher', [{ v: '', l: 'Any' }]),
    yearMin:   makeInput('Year min', 'fYearMin', '1970'),
    yearMax:   makeInput('Year max', 'fYearMax', String(new Date().getFullYear())),
    chars:     makeInput('Characters (comma)', 'fChars', 'Spider-Man,Batman'),
    status:    makeSelect('Status', 'fStatus', [
      { v: '', l: 'Any' },
      { v: 'new', l: 'new' },
      { v: 'enriched', l: 'enriched' },
      { v: 'priced', l: 'priced' },
      { v: 'ready', l: 'ready' },
      { v: 'listed', l: 'listed' }
    ]),
  };

  el.appendChild(fragments.publisher.wrap);

  const yearRow = document.createElement('div');
  yearRow.className = 'row';
  yearRow.append(fragments.yearMin.wrap, fragments.yearMax.wrap);
  el.appendChild(yearRow);

  el.appendChild(fragments.chars.wrap);
  el.appendChild(fragments.status.wrap);

  el.appendChild(makeCheckbox('Has pricing', 'fHasPricing'));
  el.appendChild(makeCheckbox('Needs review (low confidence)', 'fNeedsReview'));
  el.appendChild(makeCheckbox('Missing data', 'fMissingData'));

  const apply = document.createElement('button');
  apply.textContent = 'Apply';
  apply.addEventListener('click', () => emit());
  el.appendChild(apply);

  const reset = document.createElement('button');
  reset.className = 'btn-secondary';
  reset.style.marginLeft = '8px';
  reset.textContent = 'Reset';
  reset.addEventListener('click', () => { resetAll(); emit(); });
  el.appendChild(reset);

  // Saved views
  const savedHeader = document.createElement('h3');
  savedHeader.style.cssText = 'margin:18px 0 8px 4px; font-size:13px; color:var(--muted)';
  savedHeader.textContent = 'Quick views';
  el.appendChild(savedHeader);

  const savedWrap = document.createElement('div');
  savedWrap.className = 'tags';
  SAVED_VIEWS.forEach(view => {
    const b = document.createElement('button');
    b.className = 'btn-ghost';
    b.style.cssText = 'padding:5px 10px; font-size:12px';
    b.textContent = view.name;
    b.addEventListener('click', () => {
      resetAll();
      applyView(view.filters);
      emit();
    });
    savedWrap.appendChild(b);
  });
  el.appendChild(savedWrap);

  function emit() {
    const params = collect();
    onChange(params);
  }

  function collect() {
    const get = id => el.querySelector('#' + id);
    const params = {
      publisher: get('fPublisher').value || undefined,
      yearMin: get('fYearMin').value || undefined,
      yearMax: get('fYearMax').value || undefined,
      characters: get('fChars').value || undefined,
      status: get('fStatus').value || undefined,
      hasPricing: get('fHasPricing').checked ? '1' : undefined,
      needsReview: get('fNeedsReview').checked ? '1' : undefined,
      missingData: get('fMissingData').checked ? '1' : undefined,
    };
    Object.keys(params).forEach(k => params[k] === undefined && delete params[k]);
    return params;
  }

  function resetAll() {
    el.querySelectorAll('input').forEach(i => {
      if (i.type === 'checkbox') i.checked = false;
      else i.value = '';
    });
    el.querySelectorAll('select').forEach(s => { s.value = ''; });
  }

  function applyView(f) {
    if (f.publisher !== undefined) {
      // "Marvel" is not one of the listed names ("Marvel Comics" is): add it, so the
      // view filters to every publisher starting with it instead of to nothing.
      const sel = el.querySelector('#fPublisher');
      if (f.publisher && ![...sel.options].some(o => o.value === f.publisher)) {
        const opt = document.createElement('option');
        opt.value = f.publisher;
        opt.textContent = `${f.publisher} (all)`;
        sel.insertBefore(opt, sel.options[1] || null);
      }
      sel.value = f.publisher;
    }
    if (f.yearMin !== undefined) el.querySelector('#fYearMin').value = f.yearMin;
    if (f.yearMax !== undefined) el.querySelector('#fYearMax').value = f.yearMax;
    if (f.characters !== undefined) el.querySelector('#fChars').value = f.characters;
    if (f.status !== undefined) el.querySelector('#fStatus').value = f.status;
    if (f.hasPricing !== undefined) el.querySelector('#fHasPricing').checked = !!f.hasPricing;
    if (f.needsReview !== undefined) el.querySelector('#fNeedsReview').checked = !!f.needsReview;
    if (f.missingData !== undefined) el.querySelector('#fMissingData').checked = !!f.missingData;
  }
}

// Empties the form field behind a filter whose chip was removed, so the next Apply
// does not bring it back.
export function clearFilterField(key) {
  const ids = {
    publisher: 'fPublisher', yearMin: 'fYearMin', yearMax: 'fYearMax', characters: 'fChars', status: 'fStatus',
    hasPricing: 'fHasPricing', needsReview: 'fNeedsReview', missingData: 'fMissingData'
  };
  const field = document.getElementById(ids[key]);
  if (!field) return;
  if (field.type === 'checkbox') field.checked = false;
  else field.value = '';
}

// Adds publishers that are new since the list was filled (a first import, for example).
export async function refreshPublishers() {
  let r;
  try { r = await API.publishers(); } catch { return; }
  const sel = document.getElementById('fPublisher');
  if (!r.ok || !sel) return;
  const seen = new Set([...sel.options].map(o => o.value));
  r.data.forEach(p => {
    if (seen.has(p)) return;
    const opt = document.createElement('option');
    opt.value = p; opt.textContent = p;
    sel.appendChild(opt);
  });
}

export function renderFilterChips(filters, onClear) {
  const wrap = document.getElementById('filterChips');
  wrap.replaceChildren();
  const labels = {
    publisher: 'Publisher',
    yearMin: 'Year ≥',
    yearMax: 'Year ≤',
    characters: 'Chars',
    status: 'Status',
    hasPricing: 'Priced',
    needsReview: 'Needs review',
    missingData: 'Missing data',
  };
  const booleanKeys = new Set(['hasPricing', 'needsReview', 'missingData']);
  Object.entries(filters).forEach(([k, v]) => {
    if (!v) return;
    const chip = document.createElement('span');
    chip.className = 'chip';
    const label = labels[k] || k;
    const text = booleanKeys.has(k) ? label : `${label}: ${v}`;
    chip.appendChild(document.createTextNode(text));
    const x = document.createElement('button');
    x.textContent = '✕';
    x.title = 'Remove';
    x.setAttribute('aria-label', `Remove filter ${text}`);
    x.addEventListener('click', () => onClear(k));
    chip.appendChild(x);
    wrap.appendChild(chip);
  });
}

function makeInput(label, id, placeholder = '') {
  const wrap = document.createElement('div');
  wrap.className = 'field';
  const lab = document.createElement('label');
  lab.className = 'label';
  lab.htmlFor = id;
  lab.textContent = label;
  const input = document.createElement('input');
  input.className = 'input';
  input.id = id;
  if (placeholder) input.placeholder = placeholder;
  wrap.append(lab, input);
  return { wrap, input };
}

function makeSelect(label, id, options) {
  const wrap = document.createElement('div');
  wrap.className = 'field';
  const lab = document.createElement('label');
  lab.className = 'label';
  lab.htmlFor = id;
  lab.textContent = label;
  const sel = document.createElement('select');
  sel.className = 'input';
  sel.id = id;
  options.forEach(({ v, l }) => {
    const o = document.createElement('option');
    o.value = v; o.textContent = l;
    sel.appendChild(o);
  });
  wrap.append(lab, sel);
  return { wrap, select: sel };
}

function makeCheckbox(label, id) {
  const wrap = document.createElement('label');
  wrap.className = 'field';
  wrap.style.cssText = 'display:flex; align-items:center; gap:8px; cursor:pointer';
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.id = id;
  input.style.cssText = 'width:auto; margin:0';
  const txt = document.createElement('span');
  txt.className = 'label';
  txt.style.margin = '0';
  txt.textContent = label;
  wrap.append(input, txt);
  return wrap;
}
