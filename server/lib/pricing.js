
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

// Simple heuristic layer used alongside LLM output
export function heuristicAdjust(base, conditionRating = 7, meta = {}, mode = 'balanced'){
  let suggested = base || 10;
  const factors = [];

  // Condition multipliers
  const r = Number(conditionRating || 7);
  let mult = 1.0;
  if (r >= 10) { mult *= 1.4; factors.push('Mint condition boost'); }
  else if (r >= 8) { mult *= 1.15; factors.push('High condition'); }
  else if (r >= 6) { mult *= 0.9; factors.push('Visible wear'); }
  else { mult *= 0.75; factors.push('Low condition penalty'); }

  // Popular publishers / characters
  const pub = (meta.publisher || '').toLowerCase();
  const chars = (meta.primaryCharacters || []).map(c=>c.toLowerCase());
  if (/marvel|dc/.test(pub)) { mult *= 1.1; factors.push('Major publisher'); }
  if (chars.some(c => /(spider-man|batman|superman|wolverine|venom|x-men|avengers)/.test(c))) { mult *= 1.1; factors.push('Popular character'); }

  // Variants
  if (meta.variant?.isVariant) { mult *= 1.1; factors.push('Variant cover'); }

  // Era bump (rough by coverDate)
  const year = (meta.coverDate || '').slice(0,4);
  if (year) {
    const y = Number(year);
    if (y < 1980) { mult *= 1.25; factors.push('Pre-1980 vintage'); }
    else if (y < 1990) { mult *= 1.1; factors.push('1980s era interest'); }
    else if (y < 2000) { mult *= 1.1; factors.push('1990s era interest'); }
  }

  // Aggressiveness
  if (mode === 'conservative') mult *= 0.9;
  if (mode === 'aggressive') mult *= 1.1;

  suggested = Math.max(1, Math.round(suggested * mult));

  const low = Math.max(1, Math.round(suggested * 0.8));
  const high = Math.max(1, Math.round(suggested * 1.25));
  const mid = Math.round((low + high) / 2);

  return { suggested, low, mid, high, factors };
}
