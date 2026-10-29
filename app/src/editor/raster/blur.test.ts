import { describe, expect, it } from 'vitest';
import { blur, MIN_BLUR_RADIUS, type RasterImage } from './index';

function generate(width: number, height: number, pixel: (x: number, y: number) => number[]): RasterImage {
  return { width, height, data: new Uint8ClampedArray(Array.from({ length: width * height }, (_, i) => pixel(i % width, Math.floor(i / width))).flat()) };
}
// Mean squared first difference normalized to 255², all channels and both axes.
function highFrequencyEnergy(img: RasterImage): number {
  let sum = 0, count = 0;
  for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) {
    const i = (y * img.width + x) * 4;
    for (const j of [x + 1 < img.width ? i + 4 : -1, y + 1 < img.height ? i + img.width * 4 : -1]) {
      if (j < 0) continue;
      for (let c = 0; c < 4; c++) { sum += (img.data[i + c] - img.data[j + c]) ** 2; count++; }
    }
  }
  return sum / (count * 255 ** 2);
}
const full = (img: RasterImage) => ({ x: 0, y: 0, width: img.width, height: img.height });

describe('destructive secure blur', () => {
  it('destroys high-frequency bands, checkerboards and synthetic fine text below 0.001 normalized energy', () => {
    const glyph = ['01110', '10001', '10101', '11111', '10001', '10001', '10001'];
    const patterns = [
      (x: number) => x % 2,
      (_x: number, y: number) => y % 2,
      (x: number, y: number) => (x + y) % 2,
      (x: number, y: number) => x % 6 < 5 && y % 9 < 7 ? Number(glyph[y % 9][x % 6]) : 0,
    ];
    for (const pattern of patterns) {
      const src = generate(97, 65, (x, y) => Array(4).fill(pattern(x, y) ? 255 : 0));
      const before = highFrequencyEnergy(src), after = highFrequencyEnergy(blur(src, full(src), 1));
      expect(before).toBeGreaterThan(0.1);
      expect(after).toBeLessThan(0.001);
      expect(after).toBeLessThan(before / 100);
    }
  });
  it('has real many-to-one loss before smoothing, including alpha and hidden RGB', () => {
    const a = generate(48, 24, x => x % 2 ? [255, 0, 50, 0] : [0, 100, 200, 255]);
    const b = generate(48, 24, x => x % 2 ? [0, 100, 200, 255] : [255, 0, 50, 0]);
    expect(a).not.toEqual(b);
    expect(blur(a, full(a), 12)).toEqual(blur(b, full(b), 12));
  });
  it('clamps requested radii to the documented minimum, never exposing a weak blur', () => {
    expect(MIN_BLUR_RADIUS).toBe(12);
    const src = generate(41, 31, (x, y) => [x * 6, y * 8, 255, 255]);
    expect(blur(src, full(src), 1)).toEqual(blur(src, full(src), 12));
    expect(blur(src, full(src), 24)).not.toEqual(blur(src, full(src), 12));
  });
  it('does not change any outside byte or use outside pixels as convolution samples', () => {
    const rect = { x: 2, y: 3, width: 23, height: 17 };
    const a = generate(29, 25, (x, y) => [x * 7, y * 9, 33, 255]);
    const snapshot = a.data.slice(), b = { ...a, data: a.data.slice() };
    for (let y = 0; y < a.height; y++) for (let x = 0; x < a.width; x++) {
      if (x >= 2 && x < 25 && y >= 3 && y < 20) continue;
      b.data.fill(0, (y * a.width + x) * 4, (y * a.width + x) * 4 + 4);
    }
    const out = blur(a, rect, 12), other = blur(b, rect, 12);
    for (let y = 0; y < a.height; y++) for (let x = 0; x < a.width; x++) {
      const i = (y * a.width + x) * 4;
      const inside = x >= 2 && x < 25 && y >= 3 && y < 20;
      expect(out.data.slice(i, i + 4)).toEqual((inside ? other.data : snapshot).slice(i, i + 4));
    }
    expect(a.data).toEqual(snapshot); expect(out.data).not.toBe(a.data);
  });
  it('handles clipped, empty and tiny regions and keeps constant RGBA exact', () => {
    const src = generate(3, 2, () => [13, 42, 91, 78]);
    expect(blur(src, { x: -4, y: -4, width: 10, height: 10 }, 1000)).toEqual(src);
    expect(blur(src, { x: 0, y: 0, width: 1, height: 1 }, 1)).toEqual(src);
    const out = blur(src, { x: 30, y: 0, width: 2, height: 2 }, 12);
    expect(out).toEqual(src); expect(out.data).not.toBe(src.data);
    expect(blur(src, { x: 0, y: 0, width: 0, height: 2 }, 12)).toEqual(src);
    for (const radius of [0, -1, 1.5, NaN, Infinity]) expect(() => blur(src, full(src), radius)).toThrow(RangeError);
  });
});
