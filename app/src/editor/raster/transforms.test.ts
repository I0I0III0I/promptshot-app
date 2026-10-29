import { describe, expect, it } from 'vitest';
import { rotate90, flipH, flipV, pixelAt, type RasterImage } from './index';

export function image(width: number, height: number, values: number[]): RasterImage {
  return { width, height, data: new Uint8ClampedArray(values.flatMap(v => [v, v + 1, v + 2, 255])) };
}
function reds(img: RasterImage) { return Array.from(img.data).filter((_, i) => i % 4 === 0); }

describe('exact lossless transforms', () => {
  const src = image(3, 2, [1, 2, 3, 4, 5, 6]);
  it('rotates clockwise and counterclockwise with swapped dimensions', () => {
    expect(rotate90(src, 'cw')).toEqual(image(2, 3, [4, 1, 5, 2, 6, 3]));
    expect(rotate90(src, 'ccw')).toEqual(image(2, 3, [3, 6, 2, 5, 1, 4]));
  });
  it('four quarter turns are identity, including alpha', () => {
    const rgba: RasterImage = { width: 2, height: 1, data: new Uint8ClampedArray([1, 2, 3, 4, 5, 6, 7, 8]) };
    let out = rgba;
    for (let i = 0; i < 4; i++) out = rotate90(out, 'cw');
    expect(out).toEqual(rgba);
  });
  it('flips exactly and twice is identity', () => {
    expect(flipH(src)).toEqual(image(3, 2, [3, 2, 1, 6, 5, 4]));
    expect(flipV(src)).toEqual(image(3, 2, [4, 5, 6, 1, 2, 3]));
    expect(flipH(flipH(src))).toEqual(src);
    expect(flipV(flipV(src))).toEqual(src);
  });
  it('never aliases or mutates the input', () => {
    const out = flipH(src); out.data.fill(0);
    expect(reds(src)).toEqual([1, 2, 3, 4, 5, 6]);
  });
  it('reads uppercase RGB, ignores alpha and rejects non-pixel coordinates', () => {
    expect(pixelAt({ width: 1, height: 1, data: new Uint8ClampedArray([10, 171, 255, 0]) }, 0, 0)).toBe('#0AABFF');
    for (const [x, y] of [[-1, 0], [3, 0], [0, 2], [0.5, 0], [NaN, 0]]) {
      expect(() => pixelAt(src, x, y)).toThrow(RangeError);
    }
  });
  it('rejects malformed images', () => {
    expect(() => flipH({ width: 2, height: 2, data: new Uint8ClampedArray(4) })).toThrow(RangeError);
    expect(() => flipV({ width: 0, height: 1, data: new Uint8ClampedArray() })).toThrow(RangeError);
  });
});
