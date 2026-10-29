import { describe, expect, it } from 'vitest';
import { pixelate, type RasterImage } from './index';

const img = (width: number, height: number, data: number[]): RasterImage => ({ width, height, data: new Uint8ClampedArray(data) });
function pattern(width: number, height: number, phase = 0): RasterImage {
  return img(width, height, Array.from({ length: width * height }, (_, i) => (i + phase) % 2 ? [240, 200, 160, 128] : [0, 20, 40, 254]).flat());
}

describe('irreversible pixelation', () => {
  it('replaces every RGBA channel by the exact rounded block mean, including partial blocks', () => {
    const src = img(3, 2, [0, 10, 20, 30, 10, 20, 30, 40, 100, 110, 120, 130, 20, 30, 40, 50, 30, 40, 50, 60, 200, 210, 220, 230]);
    expect(pixelate(src, { x: 0, y: 0, width: 3, height: 2 }, 2)).toEqual(img(3, 2, [15, 25, 35, 45, 15, 25, 35, 45, 150, 160, 170, 180, 15, 25, 35, 45, 15, 25, 35, 45, 150, 160, 170, 180]));
  });
  it('maps different fine-band inputs with equal block means to identical full RGBA outputs', () => {
    const rect = { x: 0, y: 0, width: 48, height: 24 };
    const a = pattern(48, 24), b = pattern(48, 24, 1);
    expect(a.data).not.toEqual(b.data);
    const out = pixelate(a, rect, 12);
    expect(out).toEqual(pixelate(b, rect, 12));
    for (let i = 0; i < out.data.length; i += 4) expect(Array.from(out.data.subarray(i, i + 4))).toEqual([120, 110, 100, 191]);
  });
  it('anchors the grid at the clipped selection and preserves every outside byte', () => {
    const src = pattern(5, 4), snapshot = src.data.slice();
    const out = pixelate(src, { x: 1, y: 1, width: 3, height: 2 }, 2);
    for (let y = 0; y < 4; y++) for (let x = 0; x < 5; x++) {
      if (x < 1 || x >= 4 || y < 1 || y >= 3) {
        const i = (y * 5 + x) * 4;
        expect(out.data.slice(i, i + 4)).toEqual(snapshot.slice(i, i + 4));
      }
    }
    expect(src.data).toEqual(snapshot); expect(out.data).not.toBe(src.data);
    expect(pixelate(src, { x: -2, y: -2, width: 7, height: 6 }, 2)).toEqual(pixelate(src, { x: 0, y: 0, width: 5, height: 4 }, 2));
  });
  it('returns detached copies for empty or outside rectangles and rejects invalid parameters', () => {
    const src = pattern(2, 2);
    for (const rect of [{ x: 9, y: 9, width: 2, height: 2 }, { x: 0, y: 0, width: 0, height: 2 }]) {
      const out = pixelate(src, rect, 2); expect(out).toEqual(src); expect(out.data).not.toBe(src.data);
    }
    for (const size of [0, 1, -1, 1.5, NaN]) expect(() => pixelate(src, { x: 0, y: 0, width: 2, height: 2 }, size)).toThrow(RangeError);
    for (const rect of [{ x: NaN, y: 0, width: 1, height: 1 }, { x: 0, y: 0, width: -1, height: 1 }, { x: 0.1, y: 0, width: 1, height: 1 }]) expect(() => pixelate(src, rect, 2)).toThrow(RangeError);
  });
});
