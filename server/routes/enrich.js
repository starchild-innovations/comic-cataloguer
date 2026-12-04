import { Router } from 'express';
import Comic from '../models/Comic.js';
import { maybeOCR } from '../lib/ocr.js';
import { visionEnrich } from '../lib/openai.js';
import { canEnrich, incEnrich } from '../lib/limits.js';
import { diffEdits, mergeEdits } from '../lib/edits.js';

const router = Router();

router.post('/enrich/:id', async (req, res, next) => {
  try {
    const { id } = req.params;
    const { hint, dropEdits } = req.body || {};

    const quota = await canEnrich();
    if (!quota.allowed) return res.status(429).json({ ok: false, error: 'Daily enrich limit reached' });

    const doc = await Comic.findById(id);
    if (!doc) return res.status(404).json({ ok: false, error: 'Not found' });

    console.log('[ENRICH] id:', id);
    const ocrText = await maybeOCR(doc.files.displayPath);
    console.log('[ENRICH] ocr length:', (ocrText || '').length, 'hint:', hint ? hint.slice(0,120) : '');

    const enriched = await visionEnrich({ displayPath: doc.files.displayPath, ocrText, userHint: hint });
    console.log('[ENRICH] parsed result:', enriched);

    if (!enriched) return res.status(502).json({ ok: false, error: 'Reading the cover failed: the model returned nothing usable. Try again.' });

    doc.rawOcrText = ocrText || null;
    // The user's saved corrections still win, unless they chose to replace them.
    const prev = doc.toObject().userEdits || {};
    let edits = diffEdits(prev, enriched);
    if (dropEdits === true && Object.keys(prev).length) {
      doc.audit.push({ at: new Date(), field: 'userEdits', from: prev, to: {} });
      edits = {};
    }
    doc.aiEnriched = enriched;
    doc.userEdits = edits;
    doc.enriched = mergeEdits(enriched, edits);
    if (doc.status === 'new') doc.status = 'enriched';
    await doc.save();
    await incEnrich();

    res.json({ ok: true, data: doc });
  } catch (e) { next(e); }
});

export default router;
