import { Router } from 'express';
import Comic from '../models/Comic.js';
import { priceWithLLM, getModels } from '../lib/openai.js';
import { applyPriceMode, pickConditionRating } from '../lib/pricing.js';
import { hasIdentity, sameIdentity, identityFilter } from '../lib/edits.js';

const CHANGED = 'This comic\'s details changed while it was being priced, so that price was not saved. Price it again.';

const router = Router();

router.post('/price/:id', async (req, res, next) => {
  try {
    const { id } = req.params;
    const { condition: requested, defaultRating, mode } = req.body || {};
    const finalMode = mode || process.env.PRICE_HEURISTIC || 'balanced';

    const doc = await Comic.findById(id);
    if (!doc) return res.status(404).json({ ok: false, error: 'Not found' });

    // `enriched` already includes the user's corrections.
    const meta = doc.toObject().enriched || {};
    if (!hasIdentity(meta)) {
      return res.status(422).json({ ok: false, code: 'NO_IDENTITY', error: 'This comic has no title or series yet, so it was not priced. Enrich it, or type a title or series, then try again.' });
    }
    // A request without a condition uses the comic's saved one, then the default.
    const condition = {
      rating: pickConditionRating(requested?.rating, doc.condition?.rating, defaultRating),
      notes: requested?.notes ?? doc.condition?.notes ?? ''
    };
    console.log('[PRICE] meta:', JSON.stringify(meta));
    console.log('[PRICE] condition:', condition, 'mode:', finalMode);

    // The AI gives a neutral estimate; the Conservative / Aggressive setting is applied after.
    const llm = await priceWithLLM({ meta, condition });
    console.log('[PRICE] llm response:', llm);

    if (!llm || !Number.isFinite(llm.suggested)) {
      // Never save a made-up price.
      return res.status(502).json({ ok: false, error: 'The price estimate failed: the model returned no usable price. Try again, or check the comic\'s details first.' });
    }
    const merged = applyPriceMode(llm, finalMode);
    console.log('[PRICE] merged:', merged);

    // The estimate can take a while: save it only if the comic is still the one that
    // was priced. Only the price fields are written, so other edits made meanwhile stay.
    const entry = { at: new Date(), ...merged, model: getModels().text };
    for (let attempt = 0; attempt < 3; attempt++) {
      const now = await Comic.findById(id).lean();
      if (!now) return res.status(404).json({ ok: false, error: 'Not found' });
      if (!sameIdentity(meta, now.enriched || {})) break;
      const set = { latestPriceSuggested: merged.suggested };
      // Marked ready or listed while the estimate ran: keep that.
      if (now.status === doc.status || !['ready', 'listed'].includes(now.status)) set.status = 'priced';
      const saved = await Comic.findOneAndUpdate(
        { _id: id, status: now.status ?? null, ...identityFilter(now.enriched) },
        { $push: { pricing: entry }, $set: set },
        { new: true }
      );
      if (saved) return res.json({ ok: true, data: saved });
      // Something changed between the two queries: look again.
    }
    res.status(409).json({ ok: false, code: 'DETAILS_CHANGED', error: CHANGED });
  } catch (e) { next(e); }
});

export default router;
