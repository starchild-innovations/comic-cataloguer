
// The condition to price with: the one asked for, else the comic's saved one,
// else the default from Settings. Kept within 1-10.
export function pickConditionRating(requested, saved, fallback = 7) {
  for (const v of [requested, saved, fallback]) {
    if (v == null || v === '') continue;
    const n = Number(v);
    if (Number.isFinite(n)) return Math.min(10, Math.max(1, n));
  }
  return 7;
}

// The pricing history as an export shows it: an estimate made before the comic was
// corrected or read again as a different one is marked outdated.
export function markOutdated({ pricing = [], latestPriceSuggested, audit = [] } = {}) {
  const dropped = audit.filter(a => a.field === 'latestPriceSuggested' && a.to == null).map(a => new Date(a.at).getTime());
  const lastDrop = dropped.length ? Math.max(...dropped) : -Infinity;
  return pricing.map(entry => {
    const plain = typeof entry.toObject === 'function' ? entry.toObject() : { ...entry };
    const outdated = latestPriceSuggested == null || new Date(plain.at).getTime() <= lastDrop;
    return outdated ? { ...plain, outdated: true } : plain;
  });
}

// Which pricing mode a setting names, in any case. Anything else is balanced.
export function priceMode(v) {
  const mode = String(v ?? '').trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(MODE_MULT, mode) ? mode : 'balanced';
}

// The price to save, from the AI's estimate. The AI already weighs condition,
// publisher, characters, era and variants, so nothing here weighs them again;
// only the Conservative / Aggressive setting moves it (-10% / +10%).
export const MODE_MULT = { conservative: 0.9, balanced: 1, aggressive: 1.1 };

export function applyPriceMode(llm = {}, mode = 'balanced') {
  const mult = MODE_MULT[priceMode(mode)];
  const r = (v) => Math.max(1, Math.round(v * mult));
  const s = Number(llm.suggested);
  const num = (v, d) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : d);
  const low = Math.min(num(llm.low, s * 0.8), s);
  const high = Math.max(num(llm.high, s * 1.25), s);
  const mid = num(llm.mid, (low + high) / 2);
  const factors = [...(Array.isArray(llm.factors) ? llm.factors : [])];
  if (mult < 1) factors.push('Conservative setting (-10%)');
  if (mult > 1) factors.push('Aggressive setting (+10%)');
  return {
    suggested: r(s), low: r(low), mid: r(mid), high: r(high), factors,
    // As the AI stated it (0 to 1), or null when it stated none.
    confidence: Number.isFinite(llm.confidence) ? Math.min(1, Math.max(0, llm.confidence)) : null
  };
}
