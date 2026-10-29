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
