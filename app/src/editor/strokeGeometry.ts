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

function validateStroke(points: readonly Point[]): void {
  for (const point of points) {
    if (![point.x, point.y].every(v => Number.isFinite(v) && Math.abs(v) <= Number.MAX_SAFE_INTEGER)) {
      throw new RangeError('Stroke coordinates must be finite and within safe integer bounds');
    }
  }
}
/** Arc-length resampling (exact endpoints), at most MAX_SAMPLES samples. */
const MAX_SAMPLES = 4096;
function resample(points: readonly Point[], spacing: number): Point[] {
  const unique = points.filter((p, i) => i === 0 || p.x !== points[i - 1].x || p.y !== points[i - 1].y);
  if (unique.length < 2) return unique.map(p => ({ x: p.x, y: p.y }));
  const d = [0];
  for (let i = 1; i < unique.length; i++) d.push(d[i - 1] + Math.hypot(unique[i].x - unique[i - 1].x, unique[i].y - unique[i - 1].y));
  const total = d.at(-1)!;
  const step = Math.max(spacing, total / MAX_SAMPLES);
  const count = Math.max(1, Math.round(total / step));
  const out: Point[] = [];
  let j = 1;
  for (let k = 0; k <= count; k++) {
    const s = (total * k) / count;
    if (k === 0) { out.push({ ...unique[0] }); continue; }
    if (k === count) { out.push({ ...unique.at(-1)! }); continue; }
    while (d[j] < s) j++;
    const t = (s - d[j - 1]) / (d[j] - d[j - 1]);
    out.push({ x: unique[j - 1].x + t * (unique[j].x - unique[j - 1].x), y: unique[j - 1].y + t * (unique[j].y - unique[j - 1].y) });
  }
  return out;
}

/** Strongest smoothing radius, in physical pixels (amount = 1). */
export const SMOOTHING_RADIUS = 28;
const SPACING = 2;

/** Curve smoothing shared by preview, export and bounds: the stroke is resampled every
 * 2 px, then low-passed by two Gaussian passes whose radius is amount × 28 px; the
 * window shrinks symmetrically near the ends, so both endpoints stay exact.
 * amount = 0 keeps the drawn polyline (resampled). Output is in physical pixels.
 * (Legacy: one 3-point average, which left the stroke angular even at the maximum.) */
export function smoothStroke(points: readonly Point[], amount: number): Point[] {
  if (!Number.isFinite(amount)) throw new RangeError('Smoothing must be finite');
  amount = Math.max(0, Math.min(1, amount));
  validateStroke(points);
  const radius = Math.round((amount * SMOOTHING_RADIUS) / SPACING);
  // No smoothing requested (or nothing to smooth): the raw stroke, detached.
  if (points.length < 3 || radius < 1) return points.map(p => ({ x: p.x, y: p.y }));
  let samples = resample(points, SPACING);
  const n = samples.length;
  if (n < 3) return samples;
  const sigma = radius / 2;
  const weights = Array.from({ length: radius + 1 }, (_, k) => Math.exp(-(k * k) / (2 * sigma * sigma)));
  for (let pass = 0; pass < 2; pass++) {
    samples = samples.map((p, i) => {
      const r = Math.min(radius, i, n - 1 - i);
      if (r === 0) return p;
      let x = 0, y = 0, sum = 0;
      for (let k = -r; k <= r; k++) { const w = weights[Math.abs(k)]; x += samples[i + k].x * w; y += samples[i + k].y * w; sum += w; }
      return { x: x / sum, y: y / sum };
    });
  }
  return samples;
}

/** Closed outline of a pencil stroke: smoothed centerline, round caps and joins, and a
 * pen-like variable width (thin entry, full body, tapered exit). One fill, one shadow.
 * Width never falls below 45 % of the thickness. A single point is a round dot. */
export function pencilOutline(points: readonly Point[], thickness: number, smoothing: number): Point[] {
  const c = smoothStroke(points, smoothing);
  const half = Math.max(0, thickness) / 2;
  if (!c.length || half === 0) return [];
  const circle = (p: Point, r: number) => Array.from({ length: 24 }, (_, i) => ({ x: p.x + Math.cos((i / 24) * Math.PI * 2) * r, y: p.y + Math.sin((i / 24) * Math.PI * 2) * r }));
  if (c.length === 1) return circle(c[0], half);
  const d = [0];
  for (let i = 1; i < c.length; i++) d.push(d[i - 1] + Math.hypot(c[i].x - c[i - 1].x, c[i].y - c[i - 1].y));
  const total = d.at(-1)!;
  const entry = Math.min(total * 0.2, thickness * 2.5 + 4), exit = Math.min(total * 0.3, thickness * 3 + 8);
  const ease = (t: number) => 1 - (1 - Math.max(0, Math.min(1, t))) ** 2;
  const widthAt = (s: number) => half * Math.min(entry > 0 ? 0.6 + 0.4 * ease(s / entry) : 1, exit > 0 ? 0.45 + 0.55 * ease((total - s) / exit) : 1);
  // Segment normals (left of travel direction).
  const seg = c.slice(1).map((p, i) => { const dx = p.x - c[i].x, dy = p.y - c[i].y, l = Math.hypot(dx, dy) || 1; return { x: -dy / l, y: dx / l }; });
  const left: Point[] = [], right: Point[] = [];
  const arc = (out: Point[], p: Point, r: number, from: Point, to: Point, sign: number) => {
    const a0 = Math.atan2(from.y, from.x);
    let delta = Math.atan2(to.y, to.x) - a0;
    while (delta > Math.PI) delta -= 2 * Math.PI;
    while (delta < -Math.PI) delta += 2 * Math.PI;
    const steps = Math.max(1, Math.ceil(Math.abs(delta) / 0.3));
    for (let k = 0; k <= steps; k++) { const a = a0 + (delta * k) / steps; out.push({ x: p.x + sign * Math.cos(a) * r, y: p.y + sign * Math.sin(a) * r }); }
  };
  for (let i = 0; i < c.length; i++) {
    const w = widthAt(d[i]), p = c[i];
    const a = seg[Math.max(0, i - 1)], b = seg[Math.min(seg.length - 1, i)];
    const turn = a.x * b.y - a.y * b.x, dot = a.x * b.x + a.y * b.y;
    if (i === 0 || i === c.length - 1 || dot > 0.9) {
      const mx = a.x + b.x, my = a.y + b.y, ml = Math.hypot(mx, my) || 1;
      const k = w / Math.max(0.5, (mx / ml) * b.x + (my / ml) * b.y);
      left.push({ x: p.x + (mx / ml) * k, y: p.y + (my / ml) * k });
      right.push({ x: p.x - (mx / ml) * k, y: p.y - (my / ml) * k });
    } else if (turn > 0) {
      // Turning towards the +normal side: the −normal side is outside → round join there.
      arc(right, p, w, a, b, -1);
      left.push({ x: p.x + ((a.x + b.x) / 2) * w, y: p.y + ((a.y + b.y) / 2) * w });
    } else {
      arc(left, p, w, a, b, 1);
      right.push({ x: p.x - ((a.x + b.x) / 2) * w, y: p.y - ((a.y + b.y) / 2) * w });
    }
  }
  const outline: Point[] = [...left];
  // Half-turn through the travel direction (rotate the normal clockwise).
  outline.push(...halfTurn(c.at(-1)!, widthAt(total), seg.at(-1)!, -1));
  outline.push(...right.reverse());
  outline.push(...halfTurn(c[0], widthAt(0), { x: -seg[0].x, y: -seg[0].y }, -1));
  return outline;
}
/** Semicircle from p + n·r to p − n·r, sweeping through the side `sign` rotates n to. */
function halfTurn(p: Point, r: number, n: Point, sign: number): Point[] {
  const a0 = Math.atan2(n.y, n.x);
  return Array.from({ length: 13 }, (_, k) => { const a = a0 + (sign * Math.PI * k) / 12; return { x: p.x + Math.cos(a) * r, y: p.y + Math.sin(a) * r }; });
}
