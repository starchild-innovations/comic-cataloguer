import { Router } from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';
import Comic from '../models/Comic.js';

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

    const filePath =
      kind === 'thumb'   ? doc.files.thumbPath :
      kind === 'display' ? doc.files.displayPath :
      doc.files.originalPath;

    if (!filePath) return res.status(404).json({ ok: false, error: 'File not ready' });

    // Extra safety: ensure it lives under IMAGE_DIR (prevents traversal)
    const IMAGE_DIR = path.resolve(process.env.IMAGE_DIR || './data/images');
    const resolved = path.resolve(filePath);
    if (!resolved.startsWith(IMAGE_DIR)) {
      return res.status(403).json({ ok: false, error: 'Forbidden path' });
    }

    // Verify it exists then send. A file that is gone is a plain 404, without
    // the folder it was looked for in.
    try {
      await fs.access(resolved);
    } catch {
      return res.status(404).json({ ok: false, error: 'This image file is missing from the images folder.' });
    }
    res.sendFile(resolved);
  } catch (e) {
    next(e);
  }
});

export default router;
