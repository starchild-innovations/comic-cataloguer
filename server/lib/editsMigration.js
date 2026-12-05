import Comic from '../models/Comic.js';
import { diffEdits, mergeEdits, IDENTITY_FIELDS } from './edits.js';

// Before v0.1.11, saved corrections lived only in userEdits, so the grid, search,
// filters and dashboard still showed the AI's reading. Fold them into `enriched`
// once, keeping the AI's reading in `aiEnriched`.
export async function migrateEditedDetails() {
  const docs = await Comic.find({ aiEnriched: { $exists: false } }, { enriched: 1, userEdits: 1 }).lean();
  for (const d of docs) {
    const ai = d.enriched || {};
    const edits = diffEdits(d.userEdits || {}, ai);
    await Comic.updateOne(
      { _id: d._id },
      { $set: { aiEnriched: ai, userEdits: edits, enriched: mergeEdits(ai, edits) } }
    );
  }
  return docs.length + await dropStaleSummaries();
}

// v0.1.11 kept the AI's summary after a correction, so a comic corrected to
// Batman could still be found by searching "Venom". Re-merge those once.
async function dropStaleSummaries() {
  const docs = await Comic.find({
    aiEnriched: { $exists: true },
    'enriched.summary': { $nin: [null, ''] },
    $or: IDENTITY_FIELDS.map(f => ({ [`userEdits.${f}`]: { $exists: true } }))
  }, { aiEnriched: 1, userEdits: 1 }).lean();
  for (const d of docs) {
    await Comic.updateOne({ _id: d._id }, { $set: { enriched: mergeEdits(d.aiEnriched, d.userEdits) } });
  }
  return docs.length;
}
