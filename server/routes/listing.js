
import { Router } from 'express';
import Comic from '../models/Comic.js';
import { listingWithLLM } from '../lib/openai.js';
import { hasIdentity, sameIdentity } from '../lib/edits.js';

// The details the app shows: the AI's reading with the user's corrections on top.
const shownDetails = (doc) => ({ ...(doc.enriched || {}), ...(doc.userEdits || {}) });

const router = Router();

router.post('/listing/:id', async (req, res, next) => {
  try {
    const doc = await Comic.findById(req.params.id).lean();
    if (!doc) return res.status(404).json({ ok: false, error: 'Not found' });
    if (doc.deletedAt) return res.status(409).json({ ok: false, code: 'REMOVED', error: 'This comic was removed from the library, so no listing was drafted.' });
    const meta = shownDetails(doc);
    if (!hasIdentity(meta)) {
      return res.status(422).json({ ok: false, code: 'NO_IDENTITY', error: 'This comic has no title or series yet, so no listing was drafted. Enrich it, or type a title or series, then try again.' });
    }
    const listing = await listingWithLLM(meta);
    if (!listing) return res.status(502).json({ ok: false, error: 'The listing draft failed: the model returned nothing usable. Try again.' });
    // A draft for the comic as it was before a correction would describe the wrong one.
    const now = await Comic.findById(req.params.id).lean();
    if (!now) return res.status(404).json({ ok: false, error: 'Not found' });
    if (!sameIdentity(meta, shownDetails(now))) {
      return res.status(409).json({ ok: false, code: 'DETAILS_CHANGED', error: 'This comic\'s details changed while the listing was being drafted, so that draft was dropped. Draft it again.' });
    }
    res.json({ ok: true, data: listing });
  } catch (e) { next(e); }
});

export default router;
