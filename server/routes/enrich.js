import { Router } from 'express';
import Comic from '../models/Comic.js';
import { maybeOCR } from '../lib/ocr.js';
import { visionEnrich } from '../lib/openai.js';
import { reserveEnrich, releaseEnrich } from '../lib/limits.js';
import { applyReading, hasIdentity } from '../lib/edits.js';
import { findImage } from '../lib/storage.js';
import { begin } from '../lib/busy.js';

const router = Router();

router.post('/enrich/:id', async (req, res, next) => {
  let reserved = false;
  let finish;
  try {
    const { id } = req.params;
    const { hint, dropEdits } = req.body || {};

    const doc = await Comic.findById(id);
    if (!doc) return res.status(404).json({ ok: false, error: 'Not found' });
    // Removed while it waited its turn in a batch: don't pay to read it.
    if (doc.deletedAt) return res.status(409).json({ ok: false, code: 'REMOVED', error: 'This comic was removed from the library, so its cover was not read.' });
    // Two windows can ask for the same comic; each read is billed.
    finish = begin(`enrich ${id}`);
    if (!finish) return res.status(409).json({ ok: false, code: 'BUSY', error: 'This cover is already being read. Wait for that to finish.' });

    const displayPath = await findImage(doc, 'display');
    if (!displayPath) {
      return res.status(422).json({ ok: false, code: 'NO_PICTURE', error: 'This comic\'s picture is missing from the images folder, so the cover was not read. Import the same photo file again to put it back.' });
    }

    // Count this cover read before calling OpenAI, so parallel reads can't pass the limit.
    const quota = await reserveEnrich();
    if (!quota.allowed) return res.status(429).json({ ok: false, error: 'Daily enrich limit reached. It resets at midnight UTC (DAILY_ENRICH_LIMIT in .env).' });
    reserved = true;

    console.log('[ENRICH] id:', id);
    const ocrText = await maybeOCR(displayPath);
    console.log('[ENRICH] ocr length:', (ocrText || '').length, 'hint:', hint ? String(hint).slice(0,120) : '');

    const enriched = await visionEnrich({ displayPath, ocrText, userHint: hint });
    // OpenAI answered, so this read is billed: it counts whatever becomes of it below.
    reserved = false;
    console.log('[ENRICH] parsed result:', enriched);

    if (!enriched) {
      return res.status(502).json({ ok: false, error: 'Reading the cover failed: the model returned nothing usable. Try again.' });
    }
    // A reading with no title and no series names no comic. Saving it would mark the
    // comic "enriched" with nothing read, and on a comic that was already read it
    // would replace the good details and drop the price.
    if (!hasIdentity(enriched)) {
      return res.status(502).json({ ok: false, error: 'Reading the cover found no title or series, so nothing was changed. Try again, or type the details in the drawer.' });
    }

    // The read can take a while: apply it to the comic as it is now, so a correction
    // saved meanwhile is kept.
    const fresh = await Comic.findById(id);
    if (!fresh) return res.status(404).json({ ok: false, error: 'Not found' });
    fresh.rawOcrText = ocrText || null;
    applyReading(fresh, enriched, { dropEdits: dropEdits === true });
    await fresh.save();

    res.json({ ok: true, data: fresh });
  } catch (e) {
    // Not counted when OpenAI gave an error or no reply. A refusal, or a reply that could
    // not be read, is an answer (err.answered).
    if (reserved && !e?.answered) { try { await releaseEnrich(); } catch {} }
    next(e);
  } finally {
    if (finish) finish();
  }
});

export default router;
