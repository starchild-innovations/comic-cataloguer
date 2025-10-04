// server/routes/upload.js
import { Router } from 'express';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import mime from 'mime-types';
import Comic from '../models/Comic.js';
import { saveAndDerive } from '../lib/storage.js';

const router = Router();

const tmpDir = path.resolve('./data/tmp');
try { fs.mkdirSync(tmpDir, { recursive: true }); } catch {}

const ACCEPT = /^(image\/jpe?g|image\/png|image\/heic)$/i;

const upload = multer({
  dest: tmpDir,
  limits: { fileSize: 25 * 1024 * 1024, files: 50 },
  fileFilter: (req, file, cb) => {
    if (!ACCEPT.test(file.mimetype)) {
      return cb(new multer.MulterError('LIMIT_UNEXPECTED_FILE', `Unsupported type: ${file.mimetype}`));
    }
    cb(null, true);
  }
});

async function safeUnlink(p) { try { await fsp.unlink(p); } catch {} }

router.post('/upload', (req, res, next) => {
  upload.array('images', 50)(req, res, async (multerErr) => {
    if (multerErr) {
      const message = multerErr?.message || multerErr?.code || 'Upload error';
      return res.status(400).json({ ok: false, error: message });
    }

    try {
      const files = Array.isArray(req.files) ? req.files : [];
      if (!files.length) return res.status(400).json({ ok: false, error: 'No files received (use field "images")' });

      const created = [];
      const errors = [];

      for (const f of files) {
        if (!ACCEPT.test(f.mimetype)) {
          await safeUnlink(f.path);
          errors.push({ filename: f.originalname, reason: `Unsupported type ${f.mimetype}` });
          continue;
        }

        const doc = new Comic({ status: 'new' });
        await doc.save();

        try {
          const fileInfo = await saveAndDerive(f, doc._id);
          doc.files = fileInfo;
          await doc.save();
          created.push(doc);
        } catch (e) {
          await safeUnlink(f.path);
          errors.push({ id: String(doc._id), filename: f.originalname, reason: e?.message || 'processing failed' });
          await doc.save(); // keep the doc; files remain empty
        }
      }

      const httpStatus = created.length ? 200 : 500;
      res.status(httpStatus).json({ ok: !!created.length, data: created, errors });
    } catch (e) {
      next(e);
    }
  });
});

export default router;
