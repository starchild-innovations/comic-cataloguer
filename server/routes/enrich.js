import { Router } from 'express';
import Comic from '../models/Comic.js';
import { maybeOCR } from '../lib/ocr.js';
import { visionEnrich } from '../lib/openai.js';
import { reserveEnrich, releaseEnrich } from '../lib/limits.js';
import { applyReading, hasIdentity } from '../lib/edits.js';

const router = Router();

router.post('/enrich/:id', async (req, res, next) => {
  let reserved = false;
  try {
    const { id } = req.params;
    const { hint, dropEdits } = req.body || {};

    const doc = await Comic.findById(id);
    if (!doc) return res.status(404).json({ ok: false, error: 'Not found' });

    // Count this cover read before calling OpenAI, so parallel reads can't pass the limit.
    const quota = await reserveEnrich();
    if (!quota.allowed) return res.status(429).json({ ok: false, error: 'Daily enrich limit reached. It resets at midnight UTC (DAILY_ENRICH_LIMIT in .env).' });
    reserved = true;

    console.log('[ENRICH] id:', id);
    const ocrText = await maybeOCR(doc.files.displayPath);
    console.log('[ENRICH] ocr length:', (ocrText || '').length, 'hint:', hint ? String(hint).slice(0,120) : '');

    const enriched = await visionEnrich({ displayPath: doc.files.displayPath, ocrText, userHint: hint });
    console.log('[ENRICH] parsed result:', enriched);

    if (!enriched) {
      await releaseEnrich();
      reserved = false;
      return res.status(502).json({ ok: false, error: 'Reading the cover failed: the model returned nothing usable. Try again.' });
    }
    // A reading with no title and no series names no comic. Saving it would mark the
    // comic "enriched" with nothing read, and on a comic that was already read it
    // would replace the good details and drop the price.
    if (!hasIdentity(enriched)) {
      await releaseEnrich();
      reserved = false;
      return res.status(502).json({ ok: false, error: 'Reading the cover found no title or series, so nothing was changed. Try again, or type the details in the drawer.' });
    }

    // The read can take a while: apply it to the comic as it is now, so a correction
    // saved meanwhile is kept.
    const fresh = await Comic.findById(id);
    if (!fresh) return res.status(404).json({ ok: false, error: 'Not found' });
    fresh.rawOcrText = ocrText || null;
    applyReading(fresh, enriched, { dropEdits: dropEdits === true });
    await fresh.save();
    reserved = false;

    res.json({ ok: true, data: fresh });
  } catch (e) {
    if (reserved) { try { await releaseEnrich(); } catch {} }
    next(e);
  }
});

export default router;
