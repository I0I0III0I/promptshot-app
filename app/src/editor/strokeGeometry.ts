import type { Point } from './model/types';
import type { RasterImage } from './raster';

/**
 * Local row-ink heuristic, not OCR or font-size recognition. Returns visible ink height
 * in source physical pixels. At most 129 × 129 pixels are read, independent of image size.
 * The caller must map the cursor into the ORIGINAL raster's coordinate frame.
 * Selects the nearest contiguous row component within 12 px, of height 2..96 px;
 * a component cut by the sampling window is uncertain (image-edge clipping is allowed).
 * Invalid/empty raster, out-of-image cursor or absent evidence returns fallback,
 * bounded to 1..128 px (16 for nonfinite fallback). Neither input is modified.
 * Assumes a dominant, near-uniform background. Pictures, gradients, disconnected
 * accents and dense/rotated text can fool it; this is ink extent, not typographic height.
 */
export function estimateTextHeight(image: RasterImage, point: Point, fallback: number): number {
  fallback = Number.isFinite(fallback) ? Math.max(1, Math.min(128, fallback)) : 16;
  const bytes = image.width * image.height * 4;
  if (!Number.isSafeInteger(image.width) || image.width <= 0
    || !Number.isSafeInteger(image.height) || image.height <= 0
    || !Number.isSafeInteger(bytes) || !(image.data instanceof Uint8ClampedArray)
    || image.data.length !== bytes || !Number.isFinite(point.x) || !Number.isFinite(point.y)
    || point.x < 0 || point.y < 0 || point.x >= image.width || point.y >= image.height) return fallback;
  const left = Math.max(0, Math.floor(point.x) - 64);
  const right = Math.min(image.width - 1, Math.floor(point.x) + 64);
  const top = Math.max(0, Math.floor(point.y) - 64);
  const bottom = Math.min(image.height - 1, Math.floor(point.y) + 64);
  const width = right - left + 1;
  const luminances: number[] = [];
  const histogram = new Uint32Array(256);
  for (let y = top; y <= bottom; y++) for (let x = left; x <= right; x++) {
    const i = (y * image.width + x) * 4;
    const alpha = image.data[i + 3] / 255;
    // Composite transparent pixels onto white; hidden RGB is not visual evidence.
    const value = Math.round((image.data[i] * 0.2126 + image.data[i + 1] * 0.7152
      + image.data[i + 2] * 0.0722) * alpha + 255 * (1 - alpha));
    luminances.push(value);
    histogram[value]++;
  }
  let background = 0;
  for (let i = 1; i < histogram.length; i++) if (histogram[i] > histogram[background]) background = i;
  const rows: boolean[] = [];
  for (let row = 0; row <= bottom - top; row++) {
    let ink = 0;
    for (let x = 0; x < width; x++) if (Math.abs(luminances[row * width + x] - background) >= 32) ink++;
    rows.push(ink >= 2 && ink <= width * 0.8);
  }
  let bestHeight = fallback, bestDistance = Infinity;
  for (let row = 0; row < rows.length; row++) {
    if (!rows[row]) continue;
    const start = row;
    while (row + 1 < rows.length && rows[row + 1]) row++;
    const height = row - start + 1;
    const distance = Math.max(top + start - point.y, point.y - (top + row), 0);
    const windowClipped = (start === 0 && top > 0) || (row === rows.length - 1 && bottom < image.height - 1);
    if (!windowClipped && height >= 2 && height <= 96 && distance < bestDistance && distance <= 12) {
      bestDistance = distance;
      bestHeight = height;
    }
  }
  return bestHeight;
}

/** One symmetric low-pass pass; same sample count and exact endpoints, in physical pixels. */
export function smoothStroke(points: readonly Point[], amount: number): Point[] {
  if (!Number.isFinite(amount)) throw new RangeError('Smoothing must be finite');
  amount = Math.max(0, Math.min(1, amount));
  for (const point of points) {
    if (![point.x, point.y].every(v => Number.isFinite(v) && Math.abs(v) <= Number.MAX_SAFE_INTEGER)) {
      throw new RangeError('Stroke coordinates must be finite and within safe integer bounds');
    }
  }
  return points.map((point, i) => {
    if (i === 0 || i === points.length - 1) return { ...point };
    const before = points[i - 1], after = points[i + 1];
    return {
      x: point.x * (1 - amount / 2) + before.x * amount / 4 + after.x * amount / 4,
      y: point.y * (1 - amount / 2) + before.y * amount / 4 + after.y * amount / 4,
    };
  });
}
