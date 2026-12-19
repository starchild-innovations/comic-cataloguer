
import { Router } from 'express';
import Comic from '../models/Comic.js';
import archiver from 'archiver';

const router = Router();

router.post('/export', async (req, res, next) => {
  try {
    const { ids = [], options = { format: 'json', includeImages: 'thumb' } } = req.body || {};
    // A comic removed from the library is not exported, even if it was still
    // ticked when it was removed.
    const docs = await Comic.find({ _id: { $in: ids }, deletedAt: null });

    res.setHeader('Content-Disposition', `attachment; filename="export_${Date.now()}.zip"`);
    res.setHeader('Content-Type', 'application/zip');

    const archive = archiver('zip');
    archive.on('error', err => next(err));
    archive.pipe(res);

    // Data
    const payload = docs.map(d => ({
      _id: d._id,
      enriched: d.enriched,
      aiEnriched: d.aiEnriched,
      userEdits: d.userEdits,
      condition: d.condition,
      pricing: d.pricing,
      tags: d.tags,
      status: d.status
    }));

    archive.append(Buffer.from(JSON.stringify(payload, null, 2)), { name: options.format === 'csv' ? 'data.json' : 'data.json' });

    if (options.includeImages) {
      for (const d of docs) {
        const p = options.includeImages === 'display' ? d.files.displayPath : d.files.thumbPath;
        if (p) archive.file(p, { name: `${d._id}/${options.includeImages}.jpg` });
      }
    }

    await archive.finalize();
  } catch (e) { next(e); }
});

export default router;
