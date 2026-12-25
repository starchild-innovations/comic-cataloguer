import { Router } from 'express';
import path from 'node:path';
import Comic from '../models/Comic.js';
import { findImage } from '../lib/storage.js';

const router = Router();

// GET /api/file/:id/:kind  (kind = thumb | display | original)
router.get('/file/:id/:kind', async (req, res, next) => {
  try {
    const { id, kind } = req.params;
    if (!['thumb', 'display', 'original'].includes(kind)) {
      return res.status(400).json({ ok: false, error: 'Invalid kind' });
    }

    const doc = await Comic.findById(id).lean();
    if (!doc || !doc.files) return res.status(404).json({ ok: false, error: 'Not found' });

    if (!doc.files[`${kind}Path`]) return res.status(404).json({ ok: false, error: 'File not ready' });

    // A file that is gone is a plain 404, without the folder it was looked for in.
    const found = await findImage(doc, kind);
    if (!found) return res.status(404).json({ ok: false, error: 'This image file is missing from the images folder.' });

    // Extra safety: ensure it lives under IMAGE_DIR (prevents traversal)
    const IMAGE_DIR = path.resolve(process.env.IMAGE_DIR || './data/images');
    if (!found.startsWith(IMAGE_DIR + path.sep)) {
      return res.status(403).json({ ok: false, error: 'Forbidden path' });
    }
    res.sendFile(found);
  } catch (e) {
    next(e);
  }
});

export default router;
