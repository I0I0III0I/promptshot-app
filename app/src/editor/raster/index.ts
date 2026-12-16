/** Pure, detached RGBA buffers: never modifies or retains an input buffer. */
export interface RasterImage { width: number; height: number; data: Uint8ClampedArray }
export interface Rect { x: number; y: number; width: number; height: number }
export type RotationDirection = 'cw' | 'ccw';
export type CombineDirection = 'horizontal' | 'vertical';
export type Alignment = 'start' | 'center' | 'end';

function integer(value: number, min: number, name: string): void {
  if (!Number.isSafeInteger(value) || value < min) throw new RangeError(`${name} must be an integer >= ${min}`);
}
function validate(img: RasterImage): void {
  integer(img.width, 1, 'width'); integer(img.height, 1, 'height');
  if (!(img.data instanceof Uint8ClampedArray) || img.data.length !== img.width * img.height * 4) {
    throw new RangeError('Expected width * height * 4 RGBA bytes');
  }
}
function create(width: number, height: number): RasterImage {
  integer(width, 1, 'width'); integer(height, 1, 'height');
  return { width, height, data: new Uint8ClampedArray(width * height * 4) };
}
function copy(img: RasterImage): RasterImage { return { ...img, data: img.data.slice() }; }
function remap(img: RasterImage, width: number, height: number, position: (x: number, y: number) => [number, number]): RasterImage {
  validate(img);
  const out = create(width, height);
  for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) {
    const [dx, dy] = position(x, y), i = (y * img.width + x) * 4;
    out.data.set(img.data.subarray(i, i + 4), (dy * width + dx) * 4);
  }
  return out;
}
export function rotate90(img: RasterImage, direction: RotationDirection): RasterImage {
  if (direction !== 'cw' && direction !== 'ccw') throw new RangeError('Invalid rotation direction');
  return remap(img, img.height, img.width, (x, y) => direction === 'cw' ? [img.height - 1 - y, x] : [y, img.width - 1 - x]);
}
export function flipH(img: RasterImage): RasterImage {
  return remap(img, img.width, img.height, (x, y) => [img.width - 1 - x, y]);
}
export function flipV(img: RasterImage): RasterImage {
  return remap(img, img.width, img.height, (x, y) => [x, img.height - 1 - y]);
}
function clipped(img: RasterImage, rect: Rect): Rect {
  validate(img);
  integer(rect.x, -Number.MAX_SAFE_INTEGER, 'x'); integer(rect.y, -Number.MAX_SAFE_INTEGER, 'y');
  integer(rect.width, 0, 'rect.width'); integer(rect.height, 0, 'rect.height');
  const x = Math.max(0, Math.min(img.width, rect.x)), y = Math.max(0, Math.min(img.height, rect.y));
  return { x, y, width: Math.max(0, Math.min(img.width, rect.x + rect.width) - x), height: Math.max(0, Math.min(img.height, rect.y + rect.height) - y) };
}
/** Each clipped block becomes its rounded RGBA arithmetic mean; no source detail is retained. */
export function pixelate(img: RasterImage, rect: Rect, blockSize: number): RasterImage {
  integer(blockSize, 2, 'blockSize');
  const roi = clipped(img, rect), out = copy(img);
  for (let by = roi.y; by < roi.y + roi.height; by += blockSize) for (let bx = roi.x; bx < roi.x + roi.width; bx += blockSize) {
    const right = Math.min(bx + blockSize, roi.x + roi.width), bottom = Math.min(by + blockSize, roi.y + roi.height);
    const sums = [0, 0, 0, 0], count = (right - bx) * (bottom - by);
    for (let y = by; y < bottom; y++) for (let x = bx; x < right; x++) {
      const i = (y * img.width + x) * 4;
      for (let c = 0; c < 4; c++) sums[c] += img.data[i + c];
    }
    const mean = sums.map(sum => Math.round(sum / count));
    for (let y = by; y < bottom; y++) for (let x = bx; x < right; x++) out.data.set(mean, (y * img.width + x) * 4);
  }
  return out;
}
/** Minimum in physical pixels, not CSS pixels. See README.md for privacy limits. */
export const MIN_BLUR_RADIUS = 12;

// Sliding sums with edge replication: O(width * height), independent of radius.
function boxAxis(src: Uint8ClampedArray, dst: Uint8ClampedArray, width: number, height: number, radius: number, horizontal: boolean): void {
  const length = horizontal ? width : height, lines = horizontal ? height : width;
  const stride = horizontal ? 4 : width * 4, lineStride = horizontal ? width * 4 : 4;
  const kernel = radius * 2 + 1;
  for (let line = 0; line < lines; line++) for (let c = 0; c < 4; c++) {
    const start = line * lineStride + c;
    let sum = src[start] * (radius + 1);
    for (let p = 1; p <= Math.min(radius, length - 1); p++) sum += src[start + p * stride];
    sum += Math.max(0, radius - length + 1) * src[start + (length - 1) * stride];
    for (let p = 0; p < length; p++) {
      dst[start + p * stride] = Math.round(sum / kernel);
      sum += src[start + Math.min(length - 1, p + radius + 1) * stride]
        - src[start + Math.max(0, p - radius) * stride];
    }
  }
}
/** Lossy block reduction BEFORE three separable box passes (approximate Gaussian). */
export function blur(img: RasterImage, rect: Rect, radius: number): RasterImage {
  integer(radius, 1, 'radius');
  const roi = clipped(img, rect), effective = Math.max(MIN_BLUR_RADIUS, radius);
  const out = pixelate(img, roi, effective);
  if (!roi.width || !roi.height) return out;
  const bytes = roi.width * roi.height * 4;
  const a = new Uint8ClampedArray(bytes), b = new Uint8ClampedArray(bytes);
  for (let y = 0; y < roi.height; y++) {
    const i = ((roi.y + y) * img.width + roi.x) * 4;
    a.set(out.data.subarray(i, i + roi.width * 4), y * roi.width * 4);
  }
  for (let pass = 0; pass < 3; pass++) {
    boxAxis(a, b, roi.width, roi.height, effective, true);
    boxAxis(b, a, roi.width, roi.height, effective, false);
  }
  for (let y = 0; y < roi.height; y++) {
    out.data.set(a.subarray(y * roi.width * 4, (y + 1) * roi.width * 4), ((roi.y + y) * img.width + roi.x) * 4);
  }
  return out;
}
/** "Soft" blur: the SAME secure redaction inside the rectangle (block reduction then
 * three box passes, radius >= 12), whose edge then fades into the surroundings over
 * a feather band OUTSIDE the rectangle. Inside pixels are never less redacted than
 * blur(); only the neighbourhood is softened. Feather = max(6, 0.75 × radius). */
export function softBlur(img: RasterImage, rect: Rect, radius: number): RasterImage {
  integer(radius, 1, 'radius');
  const roi = clipped(img, rect);
  if (!roi.width || !roi.height) return blur(img, roi, radius);
  const feather = Math.max(6, Math.round(Math.max(MIN_BLUR_RADIUS, radius) * 0.75));
  const outer = clipped(img, { x: roi.x - feather, y: roi.y - feather, width: roi.width + feather * 2, height: roi.height + feather * 2 });
  const blurred = blur(img, outer, radius), out = copy(img);
  for (let y = outer.y; y < outer.y + outer.height; y++) for (let x = outer.x; x < outer.x + outer.width; x++) {
    const dx = Math.max(roi.x - x, 0, x - (roi.x + roi.width - 1)), dy = Math.max(roi.y - y, 0, y - (roi.y + roi.height - 1));
    const t = Math.max(0, 1 - Math.hypot(dx, dy) / feather);
    const w = t * t * (3 - 2 * t), i = (y * img.width + x) * 4;
    for (let c = 0; c < 4; c++) out.data[i + c] = Math.round(img.data[i + c] * (1 - w) + blurred.data[i + c] * w);
  }
  return out;
}
/** Area-coverage resampling, including enlargement; premultiplied alpha avoids color halos. */
export function resize(img: RasterImage, width: number, height: number): RasterImage {
  validate(img);
  const out = create(width, height);
  if (width === img.width && height === img.height) return copy(img);
  const sx = img.width / width, sy = img.height / height;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const left = x * sx, right = Math.min(img.width, (x + 1) * sx);
    const top = y * sy, bottom = Math.min(img.height, (y + 1) * sy);
    let alpha = 0, r = 0, g = 0, b = 0;
    for (let iy = Math.floor(top); iy < Math.ceil(bottom); iy++) {
      const wy = Math.min(bottom, iy + 1) - Math.max(top, iy);
      for (let ix = Math.floor(left); ix < Math.ceil(right); ix++) {
        const weight = wy * (Math.min(right, ix + 1) - Math.max(left, ix));
        const i = (iy * img.width + ix) * 4, a = img.data[i + 3] * weight;
        alpha += a; r += img.data[i] * a; g += img.data[i + 1] * a; b += img.data[i + 2] * a;
      }
    }
    const i = (y * width + x) * 4;
    out.data[i + 3] = Math.round(alpha / ((right - left) * (bottom - top)));
    if (out.data[i + 3] > 0) {
      out.data[i] = Math.round(r / alpha); out.data[i + 1] = Math.round(g / alpha); out.data[i + 2] = Math.round(b / alpha);
    }
  }
  return out;
}
export function combine(images: readonly RasterImage[], direction: CombineDirection, gap: number, alignment: Alignment): RasterImage {
  if (!images.length) throw new RangeError('At least one image is required');
  if (direction !== 'horizontal' && direction !== 'vertical') throw new RangeError('Invalid combine direction');
  if (!['start', 'center', 'end'].includes(alignment)) throw new RangeError('Invalid alignment');
  integer(gap, 0, 'gap'); images.forEach(validate);
  const horizontal = direction === 'horizontal';
  const main = images.reduce((sum, img) => sum + (horizontal ? img.width : img.height), gap * (images.length - 1));
  const cross = images.reduce((max, img) => Math.max(max, horizontal ? img.height : img.width), 0);
  const out = create(horizontal ? main : cross, horizontal ? cross : main);
  let cursor = 0;
  for (const img of images) {
    const space = cross - (horizontal ? img.height : img.width);
    const offset = alignment === 'start' ? 0 : alignment === 'end' ? space : Math.floor(space / 2);
    const dx = horizontal ? cursor : offset, dy = horizontal ? offset : cursor;
    for (let y = 0; y < img.height; y++) {
      out.data.set(img.data.subarray(y * img.width * 4, (y + 1) * img.width * 4), ((dy + y) * out.width + dx) * 4);
    }
    cursor += (horizontal ? img.width : img.height) + gap;
  }
  return out;
}
export function pixelAt(img: RasterImage, x: number, y: number): string {
  validate(img); integer(x, 0, 'x'); integer(y, 0, 'y');
  if (x >= img.width || y >= img.height) throw new RangeError('Pixel outside image');
  const i = (y * img.width + x) * 4;
  return '#' + Array.from(img.data.subarray(i, i + 3), v => v.toString(16).padStart(2, '0')).join('').toUpperCase();
}
