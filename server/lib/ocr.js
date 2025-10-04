
import Tesseract from 'tesseract.js';

export async function maybeOCR(imagePath){
  if (String(process.env.ENABLE_OCR).toLowerCase() !== 'true') return null;
  const { data } = await Tesseract.recognize(imagePath, 'eng', { logger: _m => {} });
  return (data && data.text) ? data.text.slice(0, 4000) : null; // cap length
}
