const KEY = 'comicCataloguer.settings.v1';

const DEFAULTS = {
  theme: 'dark',
  autoEnrichOnImport: false,
  pricingMode: 'balanced',
  defaultCondition: 7,
  pageSize: 60
};

let cache = null;
const listeners = new Set();

export function getSettings() {
  if (cache) return cache;
  try {
    const raw = localStorage.getItem(KEY);
    cache = { ...DEFAULTS, ...(raw ? JSON.parse(raw) : {}) };
  } catch {
    cache = { ...DEFAULTS };
  }
  return cache;
}

export function updateSettings(patch) {
  cache = { ...getSettings(), ...patch };
  try { localStorage.setItem(KEY, JSON.stringify(cache)); } catch {}
  listeners.forEach(fn => { try { fn(cache); } catch {} });
  return cache;
}

export function onSettingsChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme === 'light' ? 'light' : 'dark');
}
