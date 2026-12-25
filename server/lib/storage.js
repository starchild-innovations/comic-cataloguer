// server/lib/storage.js
import fsp from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import * as exifr from 'exifr';
import mime from 'mime-types';

const IMAGE_DIR = process.env.IMAGE_DIR || './data/images';

function withWarnings(pipeline, label) {
  pipeline.on('warning', (w) => {
    console.warn(`[sharp:${label}]`, w?.message || w);
  });
  return pipeline;
}

// Where a comic's picture is now. Each comic has its own folder in the images folder,
// so the picture is looked for there first: the full path saved at import is wrong
// once the images folder (or the whole app folder) has been moved. Returns null when
// the file is not there. kind = original | display | thumb
export async function findImage(doc, kind) {
  const saved = doc?.files?.[`${kind}Path`];
  if (!saved) return null;
  const root = path.resolve(process.env.IMAGE_DIR || './data/images');
  const name = String(saved).split(/[\\/]/).pop();
  for (const p of [path.join(root, String(doc._id), name), path.resolve(saved)]) {
    try { await fsp.access(p); return p; } catch {}
  }
  return null;
}

// Uploads left behind when the app was closed in the middle of an import. Only files
// named the way the uploader names them, and old enough not to be in use.
export async function clearOldUploads(dir = path.resolve('./data/tmp'), maxAgeMs = 60 * 60 * 1000) {
  let removed = 0;
  let names = [];
  try { names = await fsp.readdir(dir); } catch { return 0; }
  for (const name of names) {
    if (!/^[0-9a-f]{32}$/.test(name)) continue;
    const p = path.join(dir, name);
    try {
      if (Date.now() - (await fsp.stat(p)).mtimeMs < maxAgeMs) continue;
      await fsp.unlink(p);
      removed++;
    } catch {}
  }
  return removed;
}

export async function ensureDir(p){ await fsp.mkdir(p, { recursive: true }); }

// Remove a comic's image folder (used when an import fails part-way).
export async function removeImageDir(id){
  const root = path.resolve(IMAGE_DIR);
  const dir = path.resolve(root, String(id));
  if (!dir.startsWith(root + path.sep)) return;
  try { await fsp.rm(dir, { recursive: true, force: true }); } catch {}
}

export async function saveAndDerive(file, id){
  const baseDir = path.join(IMAGE_DIR, id.toString());
  await ensureDir(baseDir);

  // figure out extension
  const mt = file.mimetype || 'image/jpeg';
  const extFromMime = mime.extension(mt) || 'jpg';
  const originalExt = extFromMime === 'jpeg' ? 'jpg' : extFromMime;

  // Always keep a copy of the original upload (even if HEIC)
  const originalPath = path.join(baseDir, `original.${originalExt}`);
  await fsp.copyFile(file.path, originalPath);

  // Build a sharp pipeline from the tmp file
  let pipeline = sharp(file.path, { failOn: 'none' }).rotate();
  // Some Windows installs lack HEIC support; fall back to decoding and forcing JPEG
  const isHeic = /heic/i.test(mt) || /\.heic$/i.test(file.originalname || '');
  if (isHeic) {
    // Force JPEG output for downstream steps
    pipeline = pipeline.toFormat('jpeg');
  }

  // Metadata / exif best-effort
  let meta = {};
  let exifData = {};
  try { meta = await pipeline.metadata(); } catch {}
  try { exifData = await exifr.parse(file.path); } catch {}

  // Display (1600px wide JPEG)
  const displayPath = path.join(baseDir, `display.jpg`);
  await withWarnings(sharp(file.path, { failOn: 'none' }), 'display')
    .rotate()
    .resize({ width: 1600, withoutEnlargement: true })
    .jpeg({ quality: 85 })
    .toFile(displayPath);

  // Thumb (square 512 JPEG)
  const thumbPath = path.join(baseDir, `thumb.jpg`);
  await withWarnings(sharp(file.path, { failOn: 'none' }), 'thumb')
    .rotate()
    .resize({ width: 512, height: 512, fit: 'cover', position: 'attention' })
    .jpeg({ quality: 85 })
    .toFile(thumbPath);

  // Cleanup tmp upload
  try { await fsp.unlink(file.path); } catch {}

  return {
    originalPath: path.resolve(originalPath),
    displayPath: path.resolve(displayPath),
    thumbPath: path.resolve(thumbPath),
    mime: mt,
    width: meta.width || null,
    height: meta.height || null,
    exif: exifData || {}
  };
}
