import * as API from './api.js';
import { toast } from './toasts.js';
import { openModal, isModalOpen } from './modal.js';
import { getSettings, pricingModeParam } from './settings.js';

let currentId = null;
let currentOnUpdated = null;
let currentReady = false; // true once form fields are mounted
let currentData = null;
let opener = null;        // what had focus before the drawer opened, to return to on close

const FIELD_LABELS = {
  title: 'title', series: 'series', issueNumber: 'issue #', publisher: 'publisher',
  coverDate: 'cover date', primaryCharacters: 'characters', variant: 'variant label', barcode: 'barcode'
};

export async function initDrawer(id, onUpdated, { focus = true } = {}) {
  currentId = id;
  currentOnUpdated = onUpdated;
  currentReady = false;

  const wrap = document.getElementById('drawer');
  if (focus) {
    const active = document.activeElement;
    if (!active || !wrap.contains(active)) opener = active && active !== document.body ? active : null;
  }
  wrap.classList.add('open');
  wrap.setAttribute('aria-label', 'Comic details');
  wrap.replaceChildren(sectionWithText('Loading…'));

  const { ok, data } = await API.getComic(id);
  // Another comic was opened while this one loaded: its reply must not fill the drawer.
  if (currentId !== id) return;
  if (!ok || !data) {
    wrap.replaceChildren(sectionWithText('Failed to load'));
    return;
  }

  currentData = data;
  const meta = { ...(data.enriched || {}), ...(data.userEdits || {}) };

  wrap.replaceChildren(
    buildHeader(id, meta, data),
    buildEditorSection(meta, data),
    buildPricingSection(data.pricing || [], Number.isFinite(data.latestPriceSuggested)),
    buildAuditSection(data.audit || [])
  );
  currentReady = true;
  // Keyboard users land in the drawer, not at the end of the grid. The drawer
  // itself takes focus (not a field), so the S, P and L shortcuts still work.
  if (focus) {
    wrap.setAttribute('tabindex', '-1');
    wrap.focus({ preventScroll: true });
  }
}

export function closeDrawer() {
  const wrap = document.getElementById('drawer');
  wrap.classList.remove('open');
  wrap.replaceChildren();
  currentId = null;
  currentReady = false;
  currentData = null;
  // Back to the card (or whatever) that opened it, if it is still on the page.
  const back = opener;
  opener = null;
  if (back && back.isConnected) back.focus();
  else {
    const card = document.querySelector('#grid .card-open');
    if (card) card.focus();
  }
}

// Escape closes the drawer. In a field, the first Escape only leaves the field
// (so a stray Escape doesn't throw away typing); a second one closes it.
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || e.defaultPrevented || !currentId || isModalOpen()) return;
  const wrap = document.getElementById('drawer');
  const t = e.target;
  if (t && wrap.contains(t) && ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName)) {
    e.preventDefault();
    const closeBtn = wrap.querySelector('.drawer-close');
    if (closeBtn) closeBtn.focus(); else t.blur();
    return;
  }
  e.preventDefault();
  closeDrawer();
});

function saveCurrent() { if (currentId && currentReady) doSave(currentId, currentOnUpdated); }
function priceCurrent() { if (currentId && currentReady) doPrice(currentId, currentOnUpdated); }
function listingCurrent() { if (currentId && currentReady) doListing(currentId); }

async function doSave(id, onUpdated) {
  const payload = collect();
  const res = await API.updateComic(id, payload);
  if (res.ok) toast('Saved');
  else toast(res.error || 'Save failed', { sticky: true });
  onUpdated && onUpdated();
}

async function doPrice(id, onUpdated) {
  // Save the form first, so the price uses the details and condition shown.
  const saved = await API.updateComic(id, collect());
  if (!saved.ok) return toast(saved.error || 'Could not save your changes, so the comic was not priced.', { sticky: true });
  const ratingEl = document.querySelector('[name=condition]');
  const rating = Number((ratingEl && ratingEl.value) || 7);
  const t = toast('Pricing…', { progress: true });
  const settings = getSettings();
  const res = await API.price(id, { condition: { rating, notes: '' }, mode: pricingModeParam(settings) });
  t.done(res.ok ? 'Priced' : (res.error || 'Pricing failed'), { sticky: !res.ok });
  onUpdated && onUpdated();
  if (res.ok && currentId === id) initDrawer(id, onUpdated, { focus: false });
}

async function doListing(id) {
  // Save the form first, so the listing uses the details shown (as Price does).
  const saved = await API.updateComic(id, collect());
  if (!saved.ok) return toast(saved.error || 'Could not save your changes, so no listing was drafted.', { sticky: true });
  if (currentOnUpdated) currentOnUpdated();
  const t = toast('Drafting listing…', { progress: true });
  const r = await API.listing(id);
  if (!r.ok) return t.done(r.error || 'Listing failed', { sticky: true });
  t.done('Listing drafted');
  if (currentId === id) showListingPane(r.data);
}

async function doReEnrich(id) {
  const hintEl = document.querySelector('[name=hint]');
  const hint = hintEl ? hintEl.value.trim() : '';
  // Saved corrections normally win over a new reading; Re-enrich here replaces them, after asking.
  const edited = Object.keys((currentData && currentData.userEdits) || {});
  let dropEdits = false;
  if (edited.length) {
    const names = edited.map(k => FIELD_LABELS[k] || k).join(', ');
    if (!window.confirm(`Re-enrich replaces your corrections (${names}) with a new reading of the cover. Continue?`)) return;
    dropEdits = true;
  }
  const t = toast('Enriching…', { progress: true });
  const res = await API.enrich(id, { hint, dropEdits });
  t.done(res.ok ? 'Enriched' : (res.error || 'Reading the cover failed'), { sticky: !res.ok });
  if (currentOnUpdated) currentOnUpdated();
  if (res.ok && currentId === id) initDrawer(id, currentOnUpdated, { focus: false });
}

document.addEventListener('shortcut:save', saveCurrent);
document.addEventListener('shortcut:price', priceCurrent);
document.addEventListener('shortcut:listing', listingCurrent);

function buildHeader(id, meta, data) {
  const header = el('div', { class: 'header' });

  const img = el('img', { class: 'preview', src: `/api/file/${id}/display`, alt: `Cover of ${meta.title || 'this comic'}` });
  img.addEventListener('click', () => openLightbox(id));
  img.onerror = () => { img.style.display = 'none'; };
  header.appendChild(img);

  const right = el('div', { style: 'flex:1; min-width:0' });
  right.appendChild(el('h2', {}, meta.title || 'Untitled'));

  const tags = el('div', { class: 'tags' });
  (meta.primaryCharacters || []).forEach(c => tags.appendChild(el('span', { class: 'badge' }, c)));
  if (typeof meta.confidence === 'number') {
    const pct = Math.round(meta.confidence * 100);
    const cls = meta.confidence < 0.6 ? 'badge diff' : 'badge';
    tags.appendChild(el('span', { class: cls, title: 'Enrichment confidence' }, `conf ${pct}%`));
  }
  if (data.status) tags.appendChild(el('span', { class: `status-pill s-${data.status}` }, data.status));
  right.appendChild(tags);

  if (meta.summary) {
    right.appendChild(el('div', { style: 'margin-top:8px; color:var(--muted)' }, meta.summary));
  } else if (data.aiEnriched?.summary) {
    // mergeEdits dropped it: it described the cover before the user's correction.
    right.appendChild(el('div', { style: 'margin-top:8px; color:var(--muted); font-style:italic' },
      "The AI's summary is hidden because you corrected which comic this is. Re-enrich to replace your corrections with a new reading."));
  }

  const closeBtn = el('button', {
    class: 'btn-secondary drawer-close',
    title: 'Close (Esc)',
    'aria-label': 'Close details',
    style: 'padding:4px 8px; position:absolute; top:10px; right:10px'
  }, '✕');
  closeBtn.addEventListener('click', closeDrawer);
  right.appendChild(closeBtn);
  header.style.position = 'relative';

  header.appendChild(right);
  return header;
}

function buildEditorSection(meta, data) {
  const section = el('div', { class: 'section' });
  // The AI's own reading, so a corrected field shows "edited".
  const enriched = data.aiEnriched || data.enriched || {};

  const row = el('div', { class: 'row' });
  row.appendChild(field('Title', 'title', meta.title, 'text', enriched.title));
  row.appendChild(field('Series', 'series', meta.series, 'text', enriched.series));
  row.appendChild(field('Issue #', 'issueNumber', meta.issueNumber, 'text', enriched.issueNumber));
  row.appendChild(field('Publisher', 'publisher', meta.publisher, 'text', enriched.publisher));
  row.appendChild(field('Cover Date (YYYY-MM)', 'coverDate', meta.coverDate, 'text', enriched.coverDate));
  row.appendChild(field('Characters (comma)', 'primaryCharacters',
    (meta.primaryCharacters || []).join(','), 'text',
    (enriched.primaryCharacters || []).join(',')));
  row.appendChild(field('Variant Label', 'variantLabel',
    (meta.variant && meta.variant.label) || '', 'text',
    (enriched.variant && enriched.variant.label) || ''));
  row.appendChild(field('Barcode', 'barcode', meta.barcode || '', 'text', enriched.barcode || ''));
  section.appendChild(row);

  section.appendChild(area('Notes/Tags (comma)', 'tags', (data.tags || []).join(',')));

  const condRow = el('div', { class: 'row' });
  condRow.appendChild(field('Condition (1-10)', 'condition',
    (data.condition && data.condition.rating) ?? getSettings().defaultCondition, 'number'));
  section.appendChild(condRow);

  // Re-enrich hint
  const hintWrap = el('div', { class: 'field' });
  hintWrap.appendChild(el('div', { class: 'label' }, 'Re-enrich hint (optional)'));
  const hintRow = el('div', { style: 'display:flex; gap:8px' });
  const hint = el('input', { class: 'input', name: 'hint', type: 'text', placeholder: 'e.g. "Detective Comics, golden age"' });
  const reBtn = el('button', { class: 'btn-secondary' }, 'Re-enrich');
  reBtn.addEventListener('click', () => doReEnrich(currentId));
  hintRow.append(hint, reBtn);
  hintWrap.appendChild(hintRow);
  section.appendChild(hintWrap);

  // Action buttons
  const buttons = el('div', { style: 'display:flex; gap:8px; margin-top:10px; flex-wrap:wrap' });
  const saveBtn = el('button', {}, 'Save (S)');
  const priceBtn = el('button', {}, 'Price (P)');
  const listingBtn = el('button', {}, 'Listing (L)');
  saveBtn.addEventListener('click', () => doSave(currentId, currentOnUpdated));
  priceBtn.addEventListener('click', () => doPrice(currentId, currentOnUpdated));
  listingBtn.addEventListener('click', () => doListing(currentId));
  buttons.append(saveBtn, priceBtn, listingBtn);
  section.appendChild(buttons);

  // Listing pane (hidden until populated)
  const pane = el('div', { class: 'listing-pane', id: 'listingPane' });
  section.appendChild(pane);

  return section;
}

function showListingPane(listing) {
  const pane = document.getElementById('listingPane');
  if (!pane) return;
  pane.replaceChildren();
  pane.classList.add('open');

  const titleField = el('div', { class: 'field' });
  titleField.appendChild(el('div', { class: 'label' }, 'Title'));
  const titleIn = el('input', { class: 'input', name: 'lstTitle' });
  titleIn.value = listing.title || '';
  titleField.appendChild(titleIn);
  pane.appendChild(titleField);

  const bulletsField = el('div', { class: 'field' });
  bulletsField.appendChild(el('div', { class: 'label' }, 'Bullets (one per line)'));
  const bulletsIn = el('textarea', { class: 'input', name: 'lstBullets', rows: '5' });
  bulletsIn.value = asList(listing.bullets).join('\n');
  bulletsField.appendChild(bulletsIn);
  pane.appendChild(bulletsField);

  const tagsField = el('div', { class: 'field' });
  tagsField.appendChild(el('div', { class: 'label' }, 'Hashtags (space-separated)'));
  const tagsIn = el('input', { class: 'input', name: 'lstTags' });
  tagsIn.value = asList(listing.hashtags).join(' ');
  tagsField.appendChild(tagsIn);
  pane.appendChild(tagsField);

  const buttons = el('div', { style: 'display:flex; gap:8px; flex-wrap:wrap' });
  const copyMd = el('button', {}, 'Copy Markdown');
  const copyEbay = el('button', { class: 'btn-secondary' }, 'Copy eBay HTML');
  const copyText = el('button', { class: 'btn-secondary' }, 'Copy Text');
  copyMd.addEventListener('click', () => copyToClipboard(buildMarkdown()));
  copyEbay.addEventListener('click', () => copyToClipboard(buildEbayHtml()));
  copyText.addEventListener('click', () => copyToClipboard(buildText()));
  buttons.append(copyMd, copyEbay, copyText);
  pane.appendChild(buttons);

  function readPane() {
    return {
      title: titleIn.value,
      bullets: bulletsIn.value.split('\n').map(s => s.trim()).filter(Boolean),
      hashtags: tagsIn.value.split(/\s+/).filter(Boolean)
    };
  }
  function buildMarkdown() {
    const d = readPane();
    return `# ${d.title}\n\n${d.bullets.map(b => `- ${b}`).join('\n')}\n\n${d.hashtags.join(' ')}`;
  }
  function buildText() {
    const d = readPane();
    return `${d.title}\n- ${d.bullets.join('\n- ')}\n${d.hashtags.join(' ')}`;
  }
  function buildEbayHtml() {
    const d = readPane();
    const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    return `<h2>${esc(d.title)}</h2><ul>${d.bullets.map(b => `<li>${esc(b)}</li>`).join('')}</ul><p>${d.hashtags.map(esc).join(' ')}</p>`;
  }
}

// A list from the server, or a single value as a one-item list.
function asList(v) {
  if (Array.isArray(v)) return v.map(String);
  return v == null || v === '' ? [] : [String(v)];
}

async function copyToClipboard(text) {
  try {
    if (!navigator.clipboard?.writeText) throw new Error('Clipboard API unavailable');
    await navigator.clipboard.writeText(text);
    toast('Copied');
  } catch (e) {
    // Fallback: temp textarea + execCommand for environments without clipboard permission
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:absolute; left:-9999px; top:-9999px';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      if (ok) toast('Copied');
      else toast('Copy failed: the clipboard is not available. Select the text and copy it by hand.', { sticky: true });
    } catch {
      toast(`Copy failed: ${e.message || 'permission denied'}`, { sticky: true });
    }
  }
}

function buildPricingSection(pricing, hasCurrentPrice = true) {
  const section = el('div', { class: 'section' });
  section.appendChild(el('h3', {}, 'Pricing history'));

  if (!pricing.length) {
    section.appendChild(el('span', { class: 'muted' }, 'None'));
    return section;
  }

  if (!hasCurrentPrice) {
    // The earlier estimates were for the comic before it was corrected.
    section.appendChild(el('span', { class: 'muted' }, 'No price since you corrected which comic this is. Use Price to get a new estimate.'));
    return section;
  }

  // Sparkline (suggested over time)
  const points = pricing.map(p => Number(p.suggested)).filter(Number.isFinite);
  if (points.length > 1) {
    section.appendChild(buildSparkline(points));
  }

  const last = pricing[pricing.length - 1];
  const summary = el('div', { style: 'margin:6px 0; font-size:13px' });
  summary.appendChild(el('span', { class: 'badge' }, `Latest: $${last.suggested}`));
  summary.appendChild(document.createTextNode(' '));
  summary.appendChild(el('span', { class: 'muted' }, `low $${last.low} • high $${last.high}`));
  section.appendChild(summary);

  if (Array.isArray(last.factors) && last.factors.length) {
    const factors = el('div', { class: 'tags', style: 'margin-top:6px' });
    last.factors.forEach(f => factors.appendChild(el('span', { class: 'badge' }, f)));
    section.appendChild(factors);
  }

  return section;
}

function buildSparkline(points) {
  const w = 360, h = 60, pad = 4;
  const min = Math.min(...points), max = Math.max(...points);
  const range = max - min || 1;
  const step = (w - pad * 2) / Math.max(1, points.length - 1);
  const path = points.map((p, i) => {
    const x = pad + i * step;
    const y = h - pad - ((p - min) / range) * (h - pad * 2);
    return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(' ');

  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('class', 'sparkline');
  svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
  svg.setAttribute('preserveAspectRatio', 'none');

  // Use literal stroke color — CSS var() in SVG presentation attributes is not portable
  const stroke = '#22d3ee';
  const line = document.createElementNS(svgNS, 'path');
  line.setAttribute('d', path);
  line.setAttribute('fill', 'none');
  line.setAttribute('stroke', stroke);
  line.setAttribute('stroke-width', '2');
  svg.appendChild(line);

  const last = points[points.length - 1];
  const lastX = pad + (points.length - 1) * step;
  const lastY = h - pad - ((last - min) / range) * (h - pad * 2);
  const dot = document.createElementNS(svgNS, 'circle');
  dot.setAttribute('cx', lastX); dot.setAttribute('cy', lastY); dot.setAttribute('r', 3);
  dot.setAttribute('fill', stroke);
  svg.appendChild(dot);

  return svg;
}

function buildAuditSection(audit) {
  const section = el('div', { class: 'section' });
  section.appendChild(el('h3', {}, 'Audit trail'));

  const list = el('div', { style: 'max-height:180px; overflow:auto' });
  const entries = audit.slice(-20);
  if (!entries.length) {
    list.appendChild(document.createTextNode('—'));
  } else {
    entries.forEach(a => {
      const text = `${new Date(a.at).toLocaleString()} • ${a.field}`;
      list.appendChild(el('span', { class: 'badge' }, text));
      list.appendChild(document.createTextNode(' '));
    });
  }
  section.appendChild(list);
  return section;
}

function field(label, name, value = '', type = 'text', aiValue) {
  const wrap = el('div', { class: 'field' });
  const labelEl = el('div', { class: 'label' });
  labelEl.appendChild(document.createTextNode(label));
  if (aiValue !== undefined && aiValue !== null && String(aiValue) !== '') {
    const same = String(aiValue) === String(value ?? '');
    const badge = el('span', { class: 'badge ' + (same ? 'ai' : 'diff'), title: same ? 'Matches AI suggestion' : `AI suggested: ${aiValue}` }, same ? 'AI' : 'edited');
    labelEl.appendChild(badge);
  }
  wrap.appendChild(labelEl);
  const input = el('input', { class: 'input', name, type });
  input.value = value == null ? '' : String(value);
  wrap.appendChild(input);
  return wrap;
}

function area(label, name, value = '') {
  const wrap = el('div', { class: 'field' });
  wrap.appendChild(el('div', { class: 'label' }, label));
  const ta = el('textarea', { class: 'input', name, rows: '3' });
  ta.value = value == null ? '' : String(value);
  wrap.appendChild(ta);
  return wrap;
}

function el(tag, attrs = {}, text) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null) continue;
    if (k === 'style') node.setAttribute('style', String(v));
    else node.setAttribute(k, String(v));
  }
  if (text != null) node.textContent = String(text);
  return node;
}

function sectionWithText(text) {
  return el('div', { class: 'section' }, text);
}

function collect() {
  const get = n => {
    const node = document.querySelector(`[name=${n}]`);
    return node ? node.value : '';
  };
  const chars = get('primaryCharacters').split(',').map(s => s.trim()).filter(Boolean);
  const userEdits = {
    title: get('title'),
    series: get('series'),
    issueNumber: get('issueNumber'),
    publisher: get('publisher'),
    coverDate: get('coverDate'),
    primaryCharacters: chars,
    variant: { isVariant: !!get('variantLabel'), label: get('variantLabel') },
    barcode: get('barcode')
  };
  const tags = get('tags').split(',').map(s => s.trim()).filter(Boolean);
  const condition = { rating: Number(get('condition') || 7), notes: '' };
  return { userEdits, tags, condition };
}

function openLightbox(id) {
  const img = document.createElement('img');
  img.src = `/api/file/${id}/original`;
  img.alt = 'cover';
  let zoom = 1, rotate = 0;
  const apply = () => { img.style.transform = `scale(${zoom}) rotate(${rotate}deg)`; };

  const footer = document.createElement('div');
  const zoomIn = document.createElement('button');
  zoomIn.textContent = 'Zoom +';
  zoomIn.addEventListener('click', () => { zoom = Math.min(4, zoom + 0.25); apply(); });
  const zoomOut = document.createElement('button');
  zoomOut.className = 'btn-secondary';
  zoomOut.textContent = 'Zoom −';
  zoomOut.addEventListener('click', () => { zoom = Math.max(0.25, zoom - 0.25); apply(); });
  const rot = document.createElement('button');
  rot.className = 'btn-secondary';
  rot.textContent = 'Rotate';
  rot.addEventListener('click', () => { rotate = (rotate + 90) % 360; apply(); });
  const reset = document.createElement('button');
  reset.className = 'btn-secondary';
  reset.textContent = 'Reset';
  reset.addEventListener('click', () => { zoom = 1; rotate = 0; apply(); });
  footer.append(zoomIn, zoomOut, rot, reset);
  footer.style.cssText = 'display:flex; gap:8px';

  openModal({ body: img, footer, className: 'lightbox', label: 'Cover image' });
}
