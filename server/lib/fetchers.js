const ALLOW_EXTERNAL_FETCH = String(process.env.ALLOW_EXTERNAL_FETCH || 'false') === 'true';

// Stub: return empty unless explicitly enabled.
export async function fetchCompsFromWeb(meta) {
  if (!ALLOW_EXTERNAL_FETCH) return { rows: [], sourceNote: 'External fetch disabled' };

  // Here you would call marketplaces (e.g., eBay APIs) using their SDKs/REST.
  // Keep this placeholder safe & offline-friendly:
  return { rows: [], sourceNote: 'No providers configured' };
}
