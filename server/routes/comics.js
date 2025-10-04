
import { Router } from 'express';
import Comic from '../models/Comic.js';

const router = Router();

router.get('/comics', async (req, res, next) => {
  try {
    const { q, publisher, yearMin, yearMax, characters, status, page=1, limit=40 } = req.query;
    const filter = {};
    if (publisher) filter['enriched.publisher'] = publisher;
    if (status) filter.status = status;

    if (yearMin || yearMax) {
      const min = yearMin ? String(yearMin) : '0000';
      const max = yearMax ? String(yearMax) : '9999';
      filter['enriched.coverDate'] = { $gte: `${min}`, $lte: `${max}-12-31` };
    }

    if (characters) {
      const arr = Array.isArray(characters) ? characters : String(characters).split(',');
      filter['enriched.primaryCharacters'] = { $in: arr };
    }

    let query = Comic.find(filter).sort({ createdAt: -1 });

    if (q) {
      query = Comic.find({ $text: { $search: q }, ...filter });
    }

    const skip = (Number(page)-1) * Number(limit);
    const data = await query.skip(skip).limit(Number(limit));
    res.json({ ok: true, data });
  } catch (e) { next(e); }
});

router.get('/comics/:id', async (req, res, next) => {
  try {
    const data = await Comic.findById(req.params.id);
    if (!data) return res.status(404).json({ ok: false, error: 'Not found' });
    res.json({ ok: true, data });
  } catch (e) { next(e); }
});

router.patch('/comics/:id', async (req, res, next) => {
  try {
    const allowed = ['enriched','userEdits','condition','tags','status'];
    const input = Object.fromEntries(Object.entries(req.body || {}).filter(([k]) => allowed.includes(k)));

    const doc = await Comic.findById(req.params.id);
    if (!doc) return res.status(404).json({ ok: false, error: 'Not found' });

    const before = doc.toObject();
    for (const [k, v] of Object.entries(input)) {
      doc.set(k, v);
      // audit per field (shallow)
      doc.audit.push({ at: new Date(), field: k, from: before[k], to: v });
    }
    await doc.save();
    res.json({ ok: true, data: doc });
  } catch (e) { next(e); }
});

router.delete('/comics/:id', async (req, res, next) => {
  try {
    const doc = await Comic.findByIdAndDelete(req.params.id);
    if (!doc) return res.status(404).json({ ok: false, error: 'Not found' });
    res.json({ ok: true, data: doc._id });
  } catch (e) { next(e); }
});

export default router;
