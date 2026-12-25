
import fs from 'node:fs/promises';
import path from 'node:path';
import { createWorker } from 'tesseract.js';

const RETRY_AFTER_MS = 10 * 60 * 1000;
let failedAt = 0;

// tesseract.js reports a failed language download only through errorHandler: without
// one it throws outside any promise (which ended the whole server), and with one its
// own promise never settles. So the handler is what rejects here.
function startWorker() {
  // The language data is kept with the app's other data, not in the project folder.
  const cachePath = path.resolve('./data/ocr');
  return new Promise((resolve, reject) => {
    fs.mkdir(cachePath, { recursive: true })
      .then(() => createWorker('eng', 1, { cachePath, logger: () => {}, errorHandler: reject }))
      .then(resolve, reject);
  });
}

async function readText(imagePath) {
  const worker = await startWorker();
  try {
    const { data } = await worker.recognize(imagePath);
    return data && data.text;
  } finally {
    await worker.terminate();
  }
}

// The words on the cover, or null. OCR only helps the AI's reading, so when it fails
// (most often: no connection for the first download) the cover is read without it,
// and OCR is not tried again for ten minutes.
export async function maybeOCR(imagePath, read = readText) {
  if (String(process.env.ENABLE_OCR).trim().toLowerCase() !== 'true') return null;
  if (failedAt && Date.now() - failedAt < RETRY_AFTER_MS) return null;
  try {
    const text = await read(imagePath);
    failedAt = 0;
    return text ? text.slice(0, 4000) : null; // cap length
  } catch (err) {
    failedAt = Date.now();
    console.warn('[OCR] failed, so covers are read without it for the next 10 minutes:', (err && err.message) || err);
    return null;
  }
}
