import sharp from 'sharp';

// 64-bit dHash: resize to 9x8 grayscale, compare each pixel to its right neighbor.
// Returns a 16-char hex string. Visually similar images have small Hamming distance.
export async function computeImageHash(input) {
  const data = await sharp(input, { failOn: 'none' })
    .rotate()
    .grayscale()
    .resize(9, 8, { fit: 'fill' })
    .raw()
    .toBuffer();

  let hex = '';
  let nibble = 0;
  let bitCount = 0;
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const left = data[y * 9 + x];
      const right = data[y * 9 + x + 1];
      nibble = (nibble << 1) | (left < right ? 1 : 0);
      bitCount++;
      if (bitCount === 4) {
        hex += nibble.toString(16);
        nibble = 0;
        bitCount = 0;
      }
    }
  }
  return hex;
}

export function hammingDistance(a, b) {
  if (!a || !b || a.length !== b.length) return Infinity;
  let d = 0;
  for (let i = 0; i < a.length; i++) {
    let xor = parseInt(a[i], 16) ^ parseInt(b[i], 16);
    while (xor) { d += xor & 1; xor >>= 1; }
  }
  return d;
}

// Threshold: 0–10 ≈ same image. We use 8 (≈87% bit match) as a conservative default.
export const SIMILAR_THRESHOLD = 8;
