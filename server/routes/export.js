
import { Router } from 'express';
import Comic from '../models/Comic.js';
import archiver from 'archiver';
import { findImage } from '../lib/storage.js';
import { markOutdated } from '../lib/pricing.js';

const router = Router();

// How a comic is named in missing_images.txt: its title or series and issue, then its id.
function comicLabel(d) {
  const e = d.enriched || {};
  const name = [e.title || e.series, e.issueNumber ? `#${e.issueNumber}` : ''].filter(Boolean).join(' ');
  return name ? `${name} (${d._id})` : String(d._id);
}

router.post('/export', async (req, res, next) => {
  try {
    const { ids = [], options = { format: 'json', includeImages: 'thumb' } } = req.body || {};
    // A comic removed from the library is not exported, even if it was still
    // ticked when it was removed.
    const docs = await Comic.find({ _id: { $in: ids }, deletedAt: null });

    // Pictures whose file is gone are left out of the zip, and the zip and the app
    // say which, so an export is never short without a word.
    const images = [];
    const missing = [];
    if (options.includeImages) {
      for (const d of docs) {
        const p = await findImage(d, options.includeImages === 'display' ? 'display' : 'thumb');
        if (p) images.push({ p, name: `${d._id}/${options.includeImages}.jpg` });
        else missing.push(comicLabel(d));
      }
    }

    res.setHeader('Content-Disposition', `attachment; filename="export_${Date.now()}.zip"`);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('X-Export-Comics', String(docs.length));
    res.setHeader('X-Export-Missing-Images', String(missing.length));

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
      // The price the app shows now, or null when it has none.
      latestPriceSuggested: d.latestPriceSuggested ?? null,
      pricing: markOutdated(d),
      tags: d.tags,
      status: d.status
    }));

    archive.append(Buffer.from(JSON.stringify(payload, null, 2)), { name: options.format === 'csv' ? 'data.json' : 'data.json' });

    for (const { p, name } of images) archive.file(p, { name });
    if (missing.length) {
      const note = 'These comics are in data.json, but their picture file was missing from the images folder, so it is not in this zip:\r\n'
        + missing.map(m => `- ${m}`).join('\r\n') + '\r\n';
      archive.append(Buffer.from(note), { name: 'missing_images.txt' });
    }

    await archive.finalize();
  } catch (e) { next(e); }
});

export default router;
