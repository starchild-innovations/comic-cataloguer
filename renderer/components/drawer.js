
import * as API from './api.js';
import { toast } from './toasts.js';

export async function initDrawer(id, onUpdated){
  const wrap = document.getElementById('drawer');
  wrap.innerHTML = '<div class="section">Loading…</div>';
  const { ok, data } = await API.getComic(id);
  if (!ok) return wrap.innerHTML = '<div class="section">Failed to load</div>';

  const meta = { ...(data.enriched||{}), ...(data.userEdits||{}) };
  wrap.innerHTML = `
    <div class="header">
      <img class="preview" src="file://${data.files.displayPath}" />
      <div>
        <h2>${meta.title || 'Untitled'}</h2>
        <div class="tags">${(meta.primaryCharacters||[]).map(c=>`<span class="badge">${c}</span>`).join('')}</div>
        <div style="margin-top:8px; color:#9ca3af">${meta.summary||''}</div>
      </div>
    </div>

    <div class="section">
      <div class="row">
        ${field('Title','title', meta.title)}
        ${field('Series','series', meta.series)}
        ${field('Issue #','issueNumber', meta.issueNumber)}
        ${field('Publisher','publisher', meta.publisher)}
        ${field('Cover Date (YYYY-MM)','coverDate', meta.coverDate)}
        ${field('Characters (comma)','primaryCharacters', (meta.primaryCharacters||[]).join(','))}
        ${field('Variant Label','variantLabel', meta.variant?.label || '')}
        ${field('Barcode','barcode', meta.barcode || '')}
      </div>
      ${area('Notes/Tags (comma)','tags', (data.tags||[]).join(','))}
      <div class="row">
        ${field('Condition (1-10)','condition', data.condition?.rating ?? 7, 'number')}
      </div>
      <div style="display:flex; gap:8px; margin-top:10px">
        <button id="saveEdit">Save (S)</button>
        <button id="priceNow">Price (P)</button>
        <button id="listingNow">Listing (L)</button>
      </div>
    </div>

    <div class="section">
      <h3>Pricing history</h3>
      <div>${(data.pricing||[]).map(p=>`<div class="badge">$${p.suggested} (low $${p.low} / high $${p.high})</div>`).join(' ') || '<span class="muted">None</span>'}</div>
    </div>

    <div class="section">
      <h3>Audit trail</h3>
      <div style="max-height:180px; overflow:auto">${(data.audit||[]).slice(-20).map(a=>`<div class="badge">${new Date(a.at).toLocaleString()} • ${a.field}</div>`).join(' ') || '—'}</div>
    </div>
  `;

  document.getElementById('saveEdit').onclick = async () => {
    const payload = collect();
    const res = await API.updateComic(id, payload);
    toast(res.ok ? 'Saved' : 'Save failed');
    onUpdated && onUpdated();
  };

  document.getElementById('priceNow').onclick = async () => {
    const rating = Number(document.querySelector('[name=condition]').value || 7);
    const res = await API.price(id, { condition: { rating, notes: '' } });
    toast(res.ok ? 'Priced' : 'Pricing failed');
    onUpdated && onUpdated();
  };

  document.getElementById('listingNow').onclick = async () => {
    const r = await API.listing(id);
    if (!r.ok) return toast('Listing failed');
    const txt = `${r.data.title}\n- ${r.data.bullets.join('\n- ')}\n${r.data.hashtags.join(' ')}`;
    await navigator.clipboard.writeText(txt);
    toast('Listing copied to clipboard');
  };
}

function field(label, name, value='', type='text'){
  return `<div class="field"><div class="label">${label}</div><input class="input" name="${name}" type="${type}" value="${value??''}"></div>`
}
function area(label, name, value=''){
  return `<div class="field"><div class="label">${label}</div><textarea class="input" name="${name}" rows="3">${value??''}</textarea></div>`
}

function collect(){
  const get = n => document.querySelector(`[name=${n}]`)?.value || '';
  const chars = get('primaryCharacters').split(',').map(s=>s.trim()).filter(Boolean);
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
  const tags = get('tags').split(',').map(s=>s.trim()).filter(Boolean);
  const condition = { rating: Number(get('condition') || 7), notes: '' };
  return { userEdits, tags, condition };
}
