import { Router } from 'express';
import Comic from '../models/Comic.js';
import { summarizeComps } from '../lib/comps.js';
import { fetchCompsFromWeb } from '../lib/fetchers.js';

const router = Router();

// GET /api/comps/:id
router.get('/comps/:id', async (req, res, next) => {
  try {
    const doc = await Comic.findById(req.params.id).lean();
    if (!doc) return res.status(404).json({ ok: false, error: 'Not found' });
    res.json({ ok: true, data: { comps: doc.comps || [], lastCompsAt: doc.lastCompsAt || null } });
  } catch (e) { next(e); }
});

// POST /api/comps/:id/add  { rows: [{price,date,title,conditionHint,url,source}] }
router.post('/comps/:id/add', async (req, res, next) => {
  try {
    const { rows = [] } = req.body || {};
    const doc = await Comic.findById(req.params.id);
    if (!doc) return res.status(404).json({ ok: false, error: 'Not found' });

    const cleaned = rows
      .filter(r => Number.isFinite(Number(r.price)))
      .map(r => ({
        price: Number(r.price),
        date: r.date ? new Date(r.date) : null,
        title: String(r.title || ''),
        conditionHint: String(r.conditionHint || ''),
        source: String(r.source || 'import'),
        url: String(r.url || '')
      }));

    doc.comps = (doc.comps || []).concat(cleaned);
    doc.lastCompsAt = new Date();
    await doc.save();
    res.json({ ok: true, data: { added: cleaned.length, total: doc.comps.length } });
  } catch (e) { next(e); }
});

// POST /api/comps/:id/clear
router.post('/comps/:id/clear', async (req, res, next) => {
  try {
    const doc = await Comic.findById(req.params.id);
    if (!doc) return res.status(404).json({ ok: false, error: 'Not found' });
    doc.comps = [];
    await doc.save();
    res.json({ ok: true, data: { total: 0 } });
  } catch (e) { next(e); }
});

// POST /api/comps/:id/fetch — optional external fetch
router.post('/comps/:id/fetch', async (req, res, next) => {
  try {
    const doc = await Comic.findById(req.params.id);
    if (!doc) return res.status(404).json({ ok: false, error: 'Not found' });

    const meta = doc.userEdits?.title ? { ...doc.enriched, ...doc.userEdits } : (doc.enriched || {});
    const { rows, sourceNote } = await fetchCompsFromWeb(meta);

    if (rows?.length) {
      doc.comps = (doc.comps || []).concat(rows);
      doc.lastCompsAt = new Date();
      await doc.save();
    }

    const summary = summarizeComps(doc.comps || []);
    res.json({ ok: true, data: { added: rows?.length || 0, sourceNote, summary, comps: doc.comps } });
  } catch (e) { next(e); }
});

export default router;
