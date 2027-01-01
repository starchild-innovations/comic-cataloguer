// Runs an AI action on several comics, one after another. No page access, so the tests
// can load it.
import { keptCorrections, needsPrice } from './messages.js';

// step(id) returns the server's reply. stopped() is asked before each comic, so Stop
// ends the run after the one being worked on. Returns what happened, for the summaries.
export async function runBatch(ids, step, { onProgress, stopped = () => false } = {}) {
  const r = { total: ids.length, ok: 0, failed: 0, skipped: 0, removed: 0, kept: 0, unpriced: 0, notRun: 0, firstError: '' };
  let done = 0;
  for (const id of ids) {
    if (stopped()) break;
    let res;
    try { res = await step(id); } catch (e) { res = { ok: false, error: e && e.message }; }
    if (res.ok) {
      r.ok++;
      if (keptCorrections(res.data).length) r.kept++;
      if (needsPrice(res.data)) r.unpriced++;
    } else if (res.code === 'REMOVED') r.removed++;
    else if (res.code === 'NO_IDENTITY') r.skipped++;
    else { r.failed++; r.firstError = r.firstError || res.error || ''; }
    done++;
    if (onProgress) onProgress(done, ids.length);
  }
  r.notRun = ids.length - done;
  return r;
}
