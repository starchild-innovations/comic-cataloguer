// server/routes/upload.js
import { Router } from 'express';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import crypto from 'node:crypto';
import Comic from '../models/Comic.js';
import { saveAndDerive, removeImageDir, findImage } from '../lib/storage.js';
import { computeImageHash } from '../lib/imageHash.js';
import { findDuplicate } from '../lib/duplicates.js';

const router = Router();

const tmpDir = path.resolve('./data/tmp');
try { fs.mkdirSync(tmpDir, { recursive: true }); } catch {}

// JPEG and PNG only: sharp's prebuilt build can't decode iPhone HEIC photos.
const ACCEPT = /^(image\/jpe?g|image\/png)$/i;
const MAX_MB = 25;
const MAX_FILES = 50;

const upload = multer({
  dest: tmpDir,
  // Browsers send file names as UTF-8; the default turned "Pokémon" into "PokÃ©mon".
  defParamCharset: 'utf8',
  limits: { fileSize: MAX_MB * 1024 * 1024, files: MAX_FILES },
  fileFilter: (req, file, cb) => {
    // Its place in the request, so the page can tell which of its files this was.
    file.position = req.filesSeen = (req.filesSeen ?? -1) + 1;
    // Skip an unsupported file and report it, instead of failing the whole batch.
    if (!ACCEPT.test(file.mimetype)) {
      (req.rejectedFiles ||= []).push({ filename: file.originalname, reason: `${file.mimetype || 'unknown type'} is not supported (JPEG or PNG only)` });
      return cb(null, false);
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

// One import of the same file at a time: a second one waits, then finds the first one's
// comic with its pictures in place instead of taking it for a half-finished import.
const importing = new Map();
async function oneAtATime(key, fn) {
  const before = importing.get(key);
  const run = (before || Promise.resolve()).then(fn);
  const settled = run.catch(() => {});
  importing.set(key, settled);
  try { return await run; }
  finally { if (importing.get(key) === settled) importing.delete(key); }
}

async function hasPictures(doc) {
  for (const kind of ['original', 'display', 'thumb']) if (!(await findImage(doc, kind))) return false;
  return true;
}

// The comic a skipped file looked like, for the notice.
function comicName(doc) {
  const e = doc.enriched || {};
  const name = e.title || e.series || '';
  if (!name) return '';
  return e.issueNumber && !name.includes(`#${e.issueNumber}`) ? `${name} #${e.issueNumber}` : name;
}

router.post('/upload', (req, res, next) => {
  // Similar-looking covers are skipped unless the user asks to keep a second copy.
  const allowSimilar = /^(1|true)$/i.test(String(req.query.allowSimilar || ''));
  upload.array('images', MAX_FILES)(req, res, async (multerErr) => {
    if (multerErr) {
      return res.status(400).json({ ok: false, error: describeMulterError(multerErr) });
    }

    try {
      const files = Array.isArray(req.files) ? req.files : [];
      const errors = [...(req.rejectedFiles || [])];
      if (!files.length) {
        return res.status(400).json({ ok: false, error: errors.length ? nothingImported(errors) : 'No files received (use field "images")', errors });
      }

      const created = [];
      const duplicates = [];
      const restored = [];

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

        await oneAtATime(fileHash, async () => {
          // 1. The very same file first (an exact duplicate), then a look-alike photo.
          // Checking the file first matters: "Import anyway" can keep a second photo of a
          // comic, but never a second copy of the same file, so it must not be offered for one.
          const match = await findDuplicate(Comic, { fileHash, imageHash, allowSimilar });
          let existing = match ? match.doc : null;
          let matchKind = match ? match.kind : null;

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
            // The very same file, but its comic has lost its pictures, or never got them
            // because the app was closed during the import: put them back from this file.
            if (matchKind === 'fileHash' && !(await hasPictures(existing))) {
              const neverImported = !existing.files?.originalPath;
              try {
                existing.files = await saveAndDerive(f, existing._id);
                existing.deletedAt = null;
                await existing.save();
                if (neverImported) created.push(existing);
                else restored.push({ id: String(existing._id), filename: f.originalname });
                console.log(`[UPLOAD] put back the pictures of ${existing._id} from ${f.originalname}`);
              } catch (e) {
                await safeUnlink(f.path);
                errors.push({ filename: f.originalname, reason: e?.message || 'processing failed' });
              }
              return;
            }
            // Existing match (either perceptual or fileHash)
            if (existing.deletedAt) {
              existing.deletedAt = null;
              await existing.save();
              restored.push({ id: String(existing._id), filename: f.originalname });
              console.log(`[UPLOAD] restored duplicate ${existing._id} via ${matchKind} for ${f.originalname}`);
            } else {
              duplicates.push({ id: String(existing._id), filename: f.originalname, position: f.position, similar: matchKind !== 'fileHash', matches: comicName(existing) });
              console.log(`[UPLOAD] skipped duplicate of ${existing._id} via ${matchKind} for ${f.originalname}`);
            }
            await safeUnlink(f.path);
            return;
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
            // Delete the orphaned doc and its image folder so a corrupt upload leaves no junk
            try { await Comic.findByIdAndDelete(doc._id); } catch {}
            await removeImageDir(doc._id);
          }
        });
      }

      const anySuccess = created.length || restored.length;
      const httpStatus = anySuccess || duplicates.length ? 200 : (errors.length ? 400 : 200);
      res.status(httpStatus).json({
        ok: !!(anySuccess || duplicates.length),
        ...(anySuccess || duplicates.length || !errors.length ? {} : { error: nothingImported(errors) }),
        data: created,
        duplicates,
        restored,
        errors
      });
    } catch (e) {
      // Don't leave the uploaded files in data/tmp (for example when MongoDB stopped).
      for (const f of Array.isArray(req.files) ? req.files : []) await safeUnlink(f.path);
      next(e);
    }
  });
});

// Say why nothing was imported, naming the first file that failed.
function nothingImported(errors) {
  const first = errors[0];
  const more = errors.length > 1 ? ` (and ${errors.length - 1} more)` : '';
  return `Nothing imported. ${first.filename}: ${first.reason}${more}`;
}

function describeMulterError(err) {
  if (err?.code === 'LIMIT_FILE_SIZE') return `A file is over ${MAX_MB} MB, so nothing was imported. Leave it out and try again.`;
  if (err?.code === 'LIMIT_FILE_COUNT' || err?.code === 'LIMIT_UNEXPECTED_FILE') {
    return `Import at most ${MAX_FILES} files at a time.`;
  }
  return err?.message || err?.code || 'Upload error';
}

export default router;
