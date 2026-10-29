import type { RasterImage, Rect } from './index';

function integer(value: number, min: number, name: string): void {
  if (!Number.isSafeInteger(value) || value < min) throw new RangeError(`${name} must be an integer >= ${min}`);
}

/**
 * Destructive RGBA means, not sampled source pixels. The seed controls only the
 * rectangular tiling; this is not a cryptographic anonymization guarantee.
 * Blocks have sides in [blockSize, 2 * blockSize], except an ROI dimension
 * smaller than blockSize, which necessarily forms one partial block.
 * One image copy, two visits per ROI pixel, constant auxiliary space.
 */
export function randomPixelate(img: RasterImage, rect: Rect, blockSize: number, seed: number): RasterImage {
  integer(blockSize, 2, 'blockSize');
  integer(seed, -Number.MAX_SAFE_INTEGER, 'seed');
  integer(img.width, 1, 'width'); integer(img.height, 1, 'height');
  if (!(img.data instanceof Uint8ClampedArray) || img.data.length !== img.width * img.height * 4) {
    throw new RangeError('Expected width * height * 4 RGBA bytes');
  }
  integer(rect.x, -Number.MAX_SAFE_INTEGER, 'x'); integer(rect.y, -Number.MAX_SAFE_INTEGER, 'y');
  integer(rect.width, 0, 'rect.width'); integer(rect.height, 0, 'rect.height');
  const out = { ...img, data: img.data.slice() };
  // Safe integer seeds are normalized modulo 2^32. Local Mulberry32 state
  // includes a usable zero seed and never depends on global Math.random().
  let state = seed >>> 0;
  const random = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value ^= value + Math.imul(value ^ (value >>> 7), 61 | value);
    return ((value ^ (value >>> 14)) >>> 0) / 0x100000000;
  };
  const side = (remaining: number): number => {
    // Consume the tail instead of creating a final, potentially one-pixel sliver.
    if (remaining / 2 < blockSize) return remaining;
    return blockSize + Math.floor(random() * (Math.min(blockSize, remaining - 2 * blockSize) + 1));
  };
  const left = Math.max(0, Math.min(img.width, rect.x)), top = Math.max(0, Math.min(img.height, rect.y));
  const right = Math.max(left, Math.min(img.width, rect.x + rect.width));
  const bottom = Math.max(top, Math.min(img.height, rect.y + rect.height));
  if (left === right || top === bottom) return out;
  for (let by = top; by < bottom;) {
    const height = side(bottom - by);
    for (let bx = left; bx < right;) {
      const width = side(right - bx), sums = [0, 0, 0, 0];
      for (let y = by; y < by + height; y++) for (let x = bx; x < bx + width; x++) {
        const i = (y * img.width + x) * 4;
        for (let c = 0; c < 4; c++) sums[c] += img.data[i + c];
      }
      const mean = sums.map(sum => Math.round(sum / (width * height)));
      for (let y = by; y < by + height; y++) for (let x = bx; x < bx + width; x++) {
        out.data.set(mean, (y * img.width + x) * 4);
      }
      bx += width;
    }
    by += height;
  }
  return out;
}
