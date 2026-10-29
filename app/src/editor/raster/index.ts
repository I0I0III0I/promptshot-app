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
export function pixelAt(img: RasterImage, x: number, y: number): string {
  validate(img); integer(x, 0, 'x'); integer(y, 0, 'y');
  if (x >= img.width || y >= img.height) throw new RangeError('Pixel outside image');
  const i = (y * img.width + x) * 4;
  return '#' + Array.from(img.data.subarray(i, i + 3), v => v.toString(16).padStart(2, '0')).join('').toUpperCase();
}
