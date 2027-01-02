const KEY = 'comicCataloguer.settings.v1';

const DEFAULTS = {
  theme: 'dark',
  autoEnrichOnImport: false,
  // '' = use the app's PRICE_HEURISTIC (from .env); otherwise the mode the user picked.
  pricingMode: '',
  defaultCondition: 7,
  pageSize: 60
};
export const PRICING_MODES = ['conservative', 'balanced', 'aggressive'];

// Settings saved by earlier versions always held pricingMode 'balanced', the old
// default, even if nobody chose it (any settings change saved it). Such a value
// now means "use the app's default". A mode picked in this version is marked
// pricingModeChosen, and Conservative or Aggressive could only have been chosen.
export function normalizeSettings(saved) {
  const s = { ...DEFAULTS, ...(saved && typeof saved === 'object' ? saved : {}) };
  if (!PRICING_MODES.includes(s.pricingMode)) s.pricingMode = '';
  if (s.pricingMode === 'balanced' && !s.pricingModeChosen) s.pricingMode = '';
  return s;
}

// A number typed in the Settings dialog, kept inside its limits. An empty or unreadable
// field keeps the value it had: Number('') is 0, which would become the lowest one allowed.
export function numberSetting(typed, previous, min, max) {
  const text = String(typed ?? '').trim();
  const n = text === '' ? NaN : Number(text);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : previous;
}

// What to send with a price request: nothing unless the user picked a mode.
export function pricingModeParam(settings) {
  const m = settings && settings.pricingMode;
  return PRICING_MODES.includes(m) ? m : undefined;
}

let cache = null;
const listeners = new Set();

export function getSettings() {
  if (cache) return cache;
  try {
    const raw = localStorage.getItem(KEY);
    cache = normalizeSettings(raw ? JSON.parse(raw) : {});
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
