let gridEl;
let selection = new Set();
let onSelectionChange = null;

export function initGrid(opts = {}) {
  gridEl = document.getElementById('grid');
  onSelectionChange = opts.onSelectionChange || null;
}

// What "Del" and "Delete" do: the comic is hidden, not erased. There is no trash view.
export const REMOVE_HINT = 'Remove from the library. The photos stay in the images folder.';

export function getSelection() {
  return [...selection];
}

// A comic that was just removed is no longer part of the selection, so a later
// bulk action or export does not act on a comic the grid no longer shows.
export function deselect(id) {
  if (!selection.delete(id)) return;
  document.body.classList.toggle('has-selection', selection.size > 0);
  notifySelection();
}

export function clearSelection() {
  selection.clear();
  document.body.classList.remove('has-selection');
  gridEl?.querySelectorAll('.card.selected').forEach(c => c.classList.remove('selected'));
  gridEl?.querySelectorAll('.card-checkbox').forEach(c => { c.checked = false; });
  notifySelection();
}

export function showSkeletons(count = 12) {
  if (!gridEl) return;
  gridEl.replaceChildren();
  for (let i = 0; i < count; i++) {
    const card = document.createElement('div');
    card.className = 'skeleton-card';
    const t = document.createElement('div'); t.className = 'skeleton-thumb';
    const l1 = document.createElement('div'); l1.className = 'skeleton-line';
    const l2 = document.createElement('div'); l2.className = 'skeleton-line short';
    card.append(t, l1, l2);
    gridEl.appendChild(card);
  }
}

// In place of the loading cards when the list could not be loaded.
export function showLoadError(message, onRetry) {
  if (!gridEl) return;
  const box = document.createElement('div');
  box.className = 'load-error';
  box.setAttribute('role', 'alert');
  const text = document.createElement('p');
  text.textContent = message;
  const retry = document.createElement('button');
  retry.textContent = 'Try again';
  retry.addEventListener('click', onRetry);
  box.append(text, retry);
  gridEl.replaceChildren(box);
}

function fallbackThumbDataURI() {
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="512" height="320">' +
    '<rect width="100%" height="100%" fill="#0b1220"/>' +
    '<text x="50%" y="50%" fill="#9ca3af" font-size="20" text-anchor="middle" dominant-baseline="middle">No image</text>' +
    '</svg>';
  return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
}

export function renderGrid(items, onSelect, onAction, opts = {}) {
  if (!gridEl) return;
  if (!opts.append) gridEl.replaceChildren();

  if (!Array.isArray(items)) return;
  if (!items.length && !opts.append) {
    const empty = document.createElement('div');
    empty.className = 'muted';
    empty.style.padding = '40px';
    empty.textContent = opts.filtered
      ? 'No comics match this search or these filters. Clear them to see your whole collection.'
      : 'No comics yet — drop images here or click Add Comics.';
    gridEl.appendChild(empty);
    return;
  }

  for (const it of items) {
    gridEl.appendChild(buildCard(it, onSelect, onAction));
  }
}

function buildCard(it, onSelect, onAction) {
  const el = document.createElement('div');
  el.className = 'card';
  el.dataset.id = it._id;
  if (selection.has(it._id)) el.classList.add('selected');

  // checkbox (top-left)
  const cbWrap = document.createElement('label');
  cbWrap.className = 'checkbox-wrap';
  const cardTitle = (it.enriched && it.enriched.title) || 'Untitled';
  const cardName = [cardTitle, it.enriched?.issueNumber ? `#${it.enriched.issueNumber}` : ''].filter(Boolean).join(' ');
  const cb = document.createElement('input');
  cb.type = 'checkbox';
  cb.className = 'card-checkbox';
  cb.setAttribute('aria-label', `Select ${cardName}`);
  cb.checked = selection.has(it._id);
  cb.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleSelect(it._id, cb.checked, el);
  });
  cbWrap.appendChild(cb);
  el.appendChild(cbWrap);

  // thumbnail
  const img = document.createElement('img');
  img.className = 'thumb';
  img.alt = '';
  img.loading = 'lazy';
  img.src = it._id ? `/api/file/${it._id}/thumb` : fallbackThumbDataURI();
  img.onerror = () => {
    if (img.src.indexOf('/api/file/') !== -1) img.src = fallbackThumbDataURI();
  };
  el.appendChild(img);

  // quick actions (top-right)
  const quick = document.createElement('div');
  quick.className = 'quick';
  quick.append(
    quickBtn('Enrich', 'enrich'),
    quickBtn('Price', 'price'),
    quickBtn('Del', 'delete', REMOVE_HINT)
  );
  quick.querySelectorAll('button').forEach(btn => {
    btn.setAttribute('aria-label', btn.textContent === 'Del' ? `Remove ${cardName} from the library` : `${btn.textContent} ${cardName}`);
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      onAction && onAction(btn.dataset.act, it._id);
    });
  });
  el.appendChild(quick);

  // meta
  const meta = document.createElement('div');
  meta.className = 'meta';

  // The title is a button, so a card opens with Tab + Enter as well as a click.
  const title = document.createElement('button');
  title.type = 'button';
  title.className = 'title card-open';
  title.textContent = cardTitle;
  title.setAttribute('aria-label', `Open ${cardName}`);
  meta.appendChild(title);

  const seriesText = [
    it.enriched?.series || '',
    it.enriched?.issueNumber ? `#${it.enriched.issueNumber}` : ''
  ].filter(Boolean).join(' ');
  if (seriesText) {
    const s = document.createElement('div');
    s.textContent = seriesText;
    meta.appendChild(s);
  }

  const pubYear = [
    it.enriched?.publisher || '',
    (it.enriched?.coverDate || '').slice(0, 4)
  ].filter(Boolean).join(' • ');
  if (pubYear) {
    const p = document.createElement('div');
    p.textContent = pubYear;
    meta.appendChild(p);
  }

  // bottom row: status + price
  const bottom = document.createElement('div');
  bottom.className = 'row-bottom';
  const status = it.status || 'new';
  const pill = document.createElement('span');
  pill.className = `status-pill s-${status}`;
  pill.textContent = status;
  bottom.appendChild(pill);

  if (Number.isFinite(it.latestPriceSuggested)) {
    const price = document.createElement('span');
    price.className = 'price';
    price.textContent = `$${it.latestPriceSuggested}`;
    bottom.appendChild(price);
  }
  meta.appendChild(bottom);

  el.appendChild(meta);

  // click anywhere on card opens drawer
  el.addEventListener('click', (e) => {
    if (e.target.closest('.checkbox-wrap') || e.target.closest('.quick')) return;
    onSelect && onSelect(it._id);
  });

  return el;
}

function quickBtn(text, act, title) {
  const b = document.createElement('button');
  b.dataset.act = act;
  b.textContent = text;
  if (title) b.title = title;
  return b;
}

function toggleSelect(id, checked, cardEl) {
  if (checked) {
    selection.add(id);
    cardEl.classList.add('selected');
  } else {
    selection.delete(id);
    cardEl.classList.remove('selected');
  }
  document.body.classList.toggle('has-selection', selection.size > 0);
  notifySelection();
}

function notifySelection() {
  if (typeof onSelectionChange === 'function') onSelectionChange([...selection]);
}
