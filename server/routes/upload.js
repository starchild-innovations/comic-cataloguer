// server/routes/upload.js
import { Router } from 'express';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import crypto from 'node:crypto';
import Comic from '../models/Comic.js';
import { saveAndDerive } from '../lib/storage.js';
import { computeImageHash, hammingDistance, SIMILAR_THRESHOLD } from '../lib/imageHash.js';

const router = Router();

const tmpDir = path.resolve('./data/tmp');
try { fs.mkdirSync(tmpDir, { recursive: true }); } catch {}

const ACCEPT = /^(image\/jpe?g|image\/png|image\/heic)$/i;

const upload = multer({
  dest: tmpDir,
  limits: { fileSize: 25 * 1024 * 1024, files: 50 },
  fileFilter: (_req, file, cb) => {
    if (!ACCEPT.test(file.mimetype)) {
      return cb(new multer.MulterError('LIMIT_UNEXPECTED_FILE', `Unsupported type: ${file.mimetype}`));
    }
    cb(null, true);
  }
});

async function safeUnlink(p) { try { await fsp.unlink(p); } catch {} }

function hashFile(p) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    const s = fs.createReadStream(p);
    s.on('data', d => h.update(d));
    s.on('error', reject);
    s.on('end', () => resolve(h.digest('hex')));
  });
}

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
      const duplicates = [];
      const restored = [];
      const errors = [];

      for (const f of files) {
        if (!ACCEPT.test(f.mimetype)) {
          await safeUnlink(f.path);
          errors.push({ filename: f.originalname, reason: `Unsupported type ${f.mimetype}` });
          continue;
        }

        // Hash for dedup: exact-byte (cheap) + perceptual (catches re-encoded copies)
        let fileHash, imageHash;
        try {
          fileHash = await hashFile(f.path);
        } catch (e) {
          await safeUnlink(f.path);
          errors.push({ filename: f.originalname, reason: e?.message || 'Hash failed' });
          continue;
        }
        try { imageHash = await computeImageHash(f.path); } catch {}

        // 1. Perceptual match against existing docs (best-effort; non-atomic)
        let existing = null;
        let matchKind = null;
        if (imageHash) {
          const candidates = await Comic.find(
            { imageHash: { $exists: true, $ne: null } },
            { imageHash: 1, deletedAt: 1 }
          ).lean();
          let best = null, bestDist = Infinity;
          for (const c of candidates) {
            const d = hammingDistance(imageHash, c.imageHash);
            if (d < bestDist) { best = c; bestDist = d; }
          }
          if (best && bestDist <= SIMILAR_THRESHOLD) {
            existing = await Comic.findById(best._id);
            matchKind = `perceptual(d=${bestDist})`;
          }
        }

        // 2. Atomic upsert by fileHash. This collapses find-then-insert into a single
        // operation so two concurrent uploads of the same bytes can never both insert.
        let wasInsert = false;
        if (!existing) {
          const result = await Comic.findOneAndUpdate(
            { fileHash },
            { $setOnInsert: { status: 'new', fileHash, imageHash } },
            { upsert: true, new: true, includeResultMetadata: true }
          );
          existing = result.value;
          wasInsert = !result.lastErrorObject?.updatedExisting;
          if (!wasInsert) matchKind = 'fileHash';
        }

        if (!wasInsert) {
          // Existing match (either perceptual or fileHash)
          if (existing.deletedAt) {
            existing.deletedAt = null;
            await existing.save();
            restored.push({ id: String(existing._id), filename: f.originalname });
            console.log(`[UPLOAD] restored duplicate ${existing._id} via ${matchKind} for ${f.originalname}`);
          } else {
            duplicates.push({ id: String(existing._id), filename: f.originalname });
            console.log(`[UPLOAD] skipped duplicate of ${existing._id} via ${matchKind} for ${f.originalname}`);
          }
          await safeUnlink(f.path);
          continue;
        }

        console.log(`[UPLOAD] new doc ${existing._id} for ${f.originalname} fileHash=${fileHash.slice(0, 12)}… imageHash=${imageHash || 'n/a'}`);
        const doc = existing;

        try {
          const fileInfo = await saveAndDerive(f, doc._id);
          doc.files = fileInfo;
          await doc.save();
          created.push(doc);
        } catch (e) {
          await safeUnlink(f.path);
          errors.push({ filename: f.originalname, reason: e?.message || 'processing failed' });
          // Delete the orphaned doc so a spoofed/corrupt upload doesn't leave junk in DB
          try { await Comic.findByIdAndDelete(doc._id); } catch {}
        }
      }

      const anySuccess = created.length || restored.length;
      const httpStatus = anySuccess || duplicates.length ? 200 : (errors.length ? 400 : 200);
      res.status(httpStatus).json({
        ok: !!(anySuccess || duplicates.length),
        data: created,
        duplicates,
        restored,
        errors
      });
    } catch (e) {
      next(e);
    }
  });
});

export default router;
