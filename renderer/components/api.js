import { share } from './inflight.js';

const base = '';

async function req(path, opts = {}) {
  const r = await fetch(base + path, {
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    ...opts
  });
  return r.json();
}

export const listComics = (params = {}) => req(`/api/comics?${new URLSearchParams(params).toString()}`);
export const getComic = (id) => req(`/api/comics/${id}`);
export const updateComic = (id, body) => req(`/api/comics/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
export const remove = (id, hard = false) => req(`/api/comics/${id}${hard ? '?hard=1' : ''}`, { method: 'DELETE' });
export const restore = (id) => req(`/api/comics/${id}/restore`, { method: 'POST' });
export const bulkDelete = (ids) => req(`/api/comics/bulk-delete`, { method: 'POST', body: JSON.stringify({ ids }) });
// The three that call OpenAI: one at a time per comic.
export const enrich = (id, body) => share('enrich', id, () => req(`/api/enrich/${id}`, { method: 'POST', body: JSON.stringify(body || {}) }));
export const price = (id, body) => share('price', id, () => req(`/api/price/${id}`, { method: 'POST', body: JSON.stringify(body || {}) }));
export const listing = (id) => share('listing', id, () => req(`/api/listing/${id}`, { method: 'POST' }));
export const publishers = () => req(`/api/comics/publishers`);
export const stats = () => req(`/api/stats`);
export const enrichLimit = () => req(`/api/limits/enrich`);

export async function uploadFiles(files, onProgress, { allowSimilar = false } = {}) {
  return new Promise((resolve) => {
    const fd = new FormData();
    [...files].forEach(f => fd.append('images', f));
    const xhr = new XMLHttpRequest();
    xhr.open('POST', allowSimilar ? '/api/upload?allowSimilar=1' : '/api/upload');
    if (typeof onProgress === 'function' && xhr.upload) {
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable) onProgress(e.loaded / e.total);
      };
    }
    xhr.onload = () => {
      try { resolve(JSON.parse(xhr.responseText)); }
      catch { resolve({ ok: false, error: 'Bad response' }); }
    };
    xhr.onerror = () => resolve({ ok: false, error: 'Upload failed' });
    xhr.send(fd);
  });
}

export async function exportSelected(ids, options = {}) {
  const r = await fetch('/api/export', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids, options: { format: 'json', includeImages: 'thumb', ...options } })
  });
  if (!r.ok) return { ok: false };
  const comics = Number(r.headers.get('X-Export-Comics') ?? ids.length);
  const missingImages = Number(r.headers.get('X-Export-Missing-Images') || 0);
  const blob = await r.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = `export_${Date.now()}.zip`;
  document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 0);
  return { ok: true, comics, missingImages };
}
