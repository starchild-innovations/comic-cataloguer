import { Router } from 'express';
import Comic from '../models/Comic.js';
import { priceWithLLM } from '../lib/openai.js';
import { heuristicAdjust } from '../lib/pricing.js';

const router = Router();

router.post('/price/:id', async (req, res, next) => {
  try {
    const { id } = req.params;
    const { condition = { rating: 7, notes: '' }, mode } = req.body || {};
    const finalMode = mode || process.env.PRICE_HEURISTIC || 'balanced';

    const doc = await Comic.findById(id);
    if (!doc) return res.status(404).json({ ok: false, error: 'Not found' });

    const meta = doc.userEdits?.title ? { ...doc.enriched, ...doc.userEdits } : (doc.enriched || {});
    console.log('[PRICE] meta:', JSON.stringify(meta));
    console.log('[PRICE] condition:', condition, 'mode:', finalMode);

    const llm = await priceWithLLM({ meta, condition, heuristicNotes: `Mode=${finalMode}` });
    console.log('[PRICE] llm response:', llm);

    if (!llm || !Number.isFinite(llm.suggested)) {
      // Never save a made-up price.
      return res.status(502).json({ ok: false, error: 'The price estimate failed: the model returned no price. Try again.' });
    }
    const base = llm.suggested;
    const h = heuristicAdjust(base, condition.rating, meta, finalMode);
    console.log('[PRICE] heuristic:', h);

    const merged = {
      suggested: llm?.suggested ? Math.round((llm.suggested + h.suggested) / 2) : h.suggested,
      low: Math.min(h.low, llm?.low ?? h.low),
      mid: Math.round(((llm?.mid ?? h.mid) + h.mid) / 2),
      high: Math.max(h.high, llm?.high ?? h.high),
      factors: Array.from(new Set([...(llm?.factors || []), ...h.factors])),
      confidence: Math.min(1, Math.max(0.4, llm?.confidence ?? 0.6))
    };
    console.log('[PRICE] merged:', merged);

    doc.pricing.push({ ...merged, model: process.env.OPENAI_MODEL_TEXT });
    doc.latestPriceSuggested = merged.suggested;
    doc.status = 'priced';
    await doc.save();

    res.json({ ok: true, data: doc });
  } catch (e) { next(e); }
});

export default router;
