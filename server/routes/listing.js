
import { Router } from 'express';
import Comic from '../models/Comic.js';
import { listingWithLLM } from '../lib/openai.js';

const router = Router();

router.post('/listing/:id', async (req, res, next) => {
  try {
    const doc = await Comic.findById(req.params.id);
    if (!doc) return res.status(404).json({ ok: false, error: 'Not found' });
    const meta = { ...(doc.enriched||{}), ...(doc.userEdits||{}) };
    const listing = await listingWithLLM(meta);
    if (!listing) return res.status(502).json({ ok: false, error: 'The listing draft failed: the model returned nothing usable. Try again.' });
    res.json({ ok: true, data: listing });
  } catch (e) { next(e); }
});

export default router;
