export function summarizeComps(comps) {
  const rows = (Array.isArray(comps) ? comps : []).filter(c => Number.isFinite(c?.price));
  if (!rows.length) return null;

  const nums = rows.map(r => r.price).sort((a,b)=>a-b);
  const q = (p)=> nums[Math.max(0, Math.min(nums.length-1, Math.floor(p*(nums.length-1))))];
  const q1 = q(0.25), med = q(0.5), q3 = q(0.75);
  const iqr = q3 - q1 || 1;

  // Winsorize to reduce outliers
  const lo = q1 - 1.5*iqr, hi = q3 + 1.5*iqr;
  const trimmed = nums.map(n => Math.max(lo, Math.min(hi, n)));

  const mean = trimmed.reduce((s,n)=>s+n,0)/trimmed.length;
  const low  = Math.round(q1);
  const mid  = Math.round(med);
  const high = Math.round(q3);
  const suggested = Math.round((mid + mean)/2);

  return {
    suggested, low, mid, high,
    sample: rows.length,
    bands: { q1, median: med, q3 },
    factors: ['Based on local comps (IQR)']
  };
}
