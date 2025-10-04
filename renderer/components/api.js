
const base = '';

async function req(path, opts={}){
  const r = await fetch(base + path, { headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', ...opts });
  return r.json();
}

export const listComics = (params={}) => req(`/api/comics?${new URLSearchParams(params).toString()}`);
export const getComic = (id) => req(`/api/comics/${id}`);
export const updateComic = (id, body) => req(`/api/comics/${id}`, { method:'PATCH', body: JSON.stringify(body) });
export const remove = (id) => req(`/api/comics/${id}`, { method:'DELETE' });
export const enrich = (id, body) => req(`/api/enrich/${id}`, { method:'POST', body: JSON.stringify(body) });
export const price = (id, body) => req(`/api/price/${id}`, { method:'POST', body: JSON.stringify(body) });
export const listing = (id) => req(`/api/listing/${id}`, { method:'POST' });
export async function uploadFiles(files){
  const fd = new FormData();
  [...files].forEach(f => fd.append('images', f));
  const r = await fetch('/api/upload', { method: 'POST', body: fd });
  return r.json();
}
