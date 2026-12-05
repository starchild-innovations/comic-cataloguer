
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

// The price to save, from the AI's estimate. The AI already weighs condition,
// publisher, characters, era and variants, so nothing here weighs them again;
// only the Conservative / Aggressive setting moves it (-10% / +10%).
export const MODE_MULT = { conservative: 0.9, balanced: 1, aggressive: 1.1 };

export function applyPriceMode(llm = {}, mode = 'balanced') {
  const mult = MODE_MULT[mode] ?? 1;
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
    confidence: Math.min(1, Math.max(0.4, Number.isFinite(llm.confidence) ? llm.confidence : 0.6))
  };
}
