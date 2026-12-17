import { describe, expect, it } from 'vitest';
import type { RasterImage } from './index';
import { randomPixelate } from './randomPixelate';

function image(width: number, height: number): RasterImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    data.set([(x * 17 + y * 31) % 256, (x * 71 + y * 13) % 256,
      (x * 29 + y * 43) % 256, (x * 11 + y * 97) % 256], (y * width + x) * 4);
  }
  return { width, height, data };
}

function pixel(img: RasterImage, x: number, y: number): number[] {
  return Array.from(img.data.subarray((y * img.width + x) * 4, (y * img.width + x) * 4 + 4));
}

function mean(img: RasterImage, x: number, y: number, width: number, height: number): number[] {
  const sums = [0, 0, 0, 0];
  for (let iy = y; iy < y + height; iy++) for (let ix = x; ix < x + width; ix++) {
    pixel(img, ix, iy).forEach((value, channel) => { sums[channel] += value; });
  }
  return sums.map(sum => Math.round(sum / (width * height)));
}

describe('randomPixelate', () => {
  it.each([
    { x: 0, y: 0, width: 0, height: 8 }, { x: 0, y: 0, width: 8, height: 0 },
    { x: 8, y: 0, width: 20, height: 8 }, { x: 0, y: 8, width: 8, height: 20 },
    { x: -10, y: -10, width: 3, height: 3 },
    { x: Number.MAX_SAFE_INTEGER, y: Number.MAX_SAFE_INTEGER, width: Number.MAX_SAFE_INTEGER, height: Number.MAX_SAFE_INTEGER },
  ])('returns a detached unchanged buffer for an empty intersection: %j', rect => {
    const src = image(8, 8), out = randomPixelate(src, rect, 2, 0);
    expect(out).toEqual(src);
    expect(out.data).not.toBe(src.data);
    out.data[0] = 255;
    expect(src.data[0]).toBe(0);
  });

  it.each([[1, 1], [1, 3], [3, 1], [3, 3]])('reduces tiny %i x %i ROIs as one partial block', (width, height) => {
    const src = image(6, 6), rect = { x: 1, y: 2, width, height };
    const out = randomPixelate(src, rect, 8, 0);
    for (let y = 0; y < src.height; y++) for (let x = 0; x < src.width; x++) {
      expect(pixel(out, x, y)).toEqual(x >= 1 && x < 1 + width && y >= 2 && y < 2 + height
        ? mean(src, 1, 2, width, height) : pixel(src, x, y));
    }
  });

  it.each([0, -1, 0xffffffff, 0x100000000, Number.MAX_SAFE_INTEGER, -Number.MAX_SAFE_INTEGER])('handles safe integer seed %i deterministically', seed => {
    const src = image(30, 31), rect = { x: 0, y: 0, width: 30, height: 31 };
    expect(randomPixelate(src, rect, 2, seed)).toEqual(randomPixelate(src, rect, 2, seed));
    // Huge but safe block sizes consume the ROI directly, without allocating a grid.
    const out = randomPixelate(src, rect, Number.MAX_SAFE_INTEGER, seed);
    expect(pixel(out, 0, 0)).toEqual(mean(src, 0, 0, 30, 31));
    expect(pixel(out, 29, 30)).toEqual(pixel(out, 0, 0));
  });

  it('changes tiling rather than colors and destroys sub-block detail including hidden RGB', () => {
    const a = image(2, 2), b = { ...a, data: a.data.slice() };
    // Reverse pixel order, not channel order: identical channel sums, different detail.
    for (let p = 0; p < 4; p++) b.data.set(a.data.subarray((3 - p) * 4, (4 - p) * 4), p * 4);
    expect(b.data).not.toEqual(a.data);
    const rect = { x: 0, y: 0, width: 2, height: 2 };
    expect(randomPixelate(a, rect, 2, 42)).toEqual(randomPixelate(b, rect, 2, 42));
    const uniform = image(40, 41);
    for (let p = 0; p < uniform.data.length; p += 4) uniform.data.set([71, 83, 97, 0], p);
    expect(randomPixelate(Object.freeze(uniform), { ...rect, width: 40, height: 41 }, 3, 0)).toEqual(uniform);
    expect(randomPixelate(uniform, { ...rect, width: 40, height: 41 }, 3, 42)).toEqual(uniform);
  });

  it('rejects invalid image, rectangle, block size and seed parameters with RangeError', () => {
    const src = image(8, 8), rect = { x: 0, y: 0, width: 8, height: 8 };
    // NaN first also makes this regression test safe before validation exists.
    for (const size of [NaN, 0, 1, -2, 2.5, Infinity, -Infinity, Number.MAX_SAFE_INTEGER + 1]) {
      expect(() => randomPixelate(src, rect, size, 42)).toThrow(RangeError);
    }
    for (const seed of [NaN, Infinity, -Infinity, 0.5, Number.MAX_SAFE_INTEGER + 1, -Number.MAX_SAFE_INTEGER - 1]) {
      expect(() => randomPixelate(src, rect, 2, seed)).toThrow(RangeError);
    }
    for (const bad of [
      { ...src, width: 0 }, { ...src, height: -1 }, { ...src, width: 1.5 },
      { ...src, height: Infinity }, { ...src, width: Number.MAX_SAFE_INTEGER + 1 },
      { ...src, data: new Uint8ClampedArray(3) },
      { ...src, data: new Uint8Array(src.data) as unknown as Uint8ClampedArray },
    ]) expect(() => randomPixelate(bad, rect, 2, 42)).toThrow(RangeError);
    for (const bad of [
      { ...rect, x: 0.5 }, { ...rect, y: NaN }, { ...rect, x: Infinity },
      { ...rect, x: -Number.MAX_SAFE_INTEGER - 1 }, { ...rect, width: -1 },
      { ...rect, height: -1 }, { ...rect, width: 0.5 }, { ...rect, height: Infinity },
      { ...rect, width: Number.MAX_SAFE_INTEGER + 1 },
    ]) expect(() => randomPixelate(src, bad, 2, 42)).toThrow(RangeError);
    // Invalid parameters must not be silently accepted for an empty selection.
    expect(() => randomPixelate(src, { ...rect, width: 0 }, 1, 42)).toThrow(RangeError);
    expect(() => randomPixelate(src, { ...rect, height: 0 }, 2, NaN)).toThrow(RangeError);
  });

  it.each([
    { x: -3, y: -2, width: 9, height: 8 },
    { x: 7, y: 6, width: 50, height: 50 },
    { x: -20, y: -20, width: 50, height: 50 },
    { x: 2, y: 3, width: 7, height: 5 },
  ])('clips to the ROI and preserves every outside byte: %j', rect => {
    const src = image(12, 11), before = src.data.slice();
    const out = randomPixelate(src, rect, 20, 0);
    const left = Math.max(0, rect.x), top = Math.max(0, rect.y);
    const right = Math.min(src.width, rect.x + rect.width), bottom = Math.min(src.height, rect.y + rect.height);
    const expected = mean(src, left, top, right - left, bottom - top);
    for (let y = 0; y < src.height; y++) for (let x = 0; x < src.width; x++) {
      expect(pixel(out, x, y)).toEqual(x >= left && x < right && y >= top && y < bottom ? expected : pixel(src, x, y));
    }
    expect(src.data).toEqual(before);
  });

  it('anchors random tiling at the clipped corner without reading outside the selection', () => {
    const src = image(25, 23), rect = { x: -3, y: 2, width: 22, height: 19 };
    const clipped = { x: 0, y: 2, width: 19, height: 19 };
    expect(randomPixelate(src, rect, 3, 42)).toEqual(randomPixelate(src, clipped, 3, 42));
    const changedOutside = { ...src, data: src.data.slice() };
    for (let y = 0; y < src.height; y++) for (let x = 0; x < src.width; x++) {
      if (x >= 19 || y < 2 || y >= 21) changedOutside.data.fill(255, (y * src.width + x) * 4, (y * src.width + x) * 4 + 4);
    }
    const a = randomPixelate(src, rect, 3, 42), b = randomPixelate(changedOutside, rect, 3, 42);
    for (let y = 0; y < src.height; y++) for (let x = 0; x < src.width; x++) {
      const inside = x < 19 && y >= 2 && y < 21;
      expect(pixel(a, x, y)).toEqual(inside ? pixel(b, x, y) : pixel(src, x, y));
    }
  });

  it.each([2, 3, 6, 15])('uses the seed for reproducible, irregular rectangular mean blocks of minimum size %i', blockSize => {
    const src = image(96, 80);
    for (let y = 0; y < src.height; y++) for (let x = 0; x < src.width; x++) {
      const i = (y * src.width + x) * 4;
      src.data[i] = x; src.data[i + 1] = y;
    }
    const rect = { x: 0, y: 0, width: src.width, height: src.height };
    const out = randomPixelate(src, rect, blockSize, 42);
    expect(randomPixelate(src, rect, blockSize, 42)).toEqual(out);
    expect(randomPixelate(src, rect, blockSize, 43).data).not.toEqual(out.data);
    const widths = new Set<number>(), heights = new Set<number>();
    let covered = 0;
    for (let y = 0; y < src.height;) {
      let bottom = y + 1;
      while (bottom < src.height && pixel(out, 0, bottom).join() === pixel(out, 0, y).join()) bottom++;
      heights.add(bottom - y);
      expect(bottom - y).toBeGreaterThanOrEqual(blockSize);
      for (let x = 0; x < src.width;) {
        let right = x + 1;
        while (right < src.width && pixel(out, right, y).join() === pixel(out, x, y).join()) right++;
        widths.add(right - x);
        expect(right - x).toBeGreaterThanOrEqual(blockSize);
        const expected = mean(src, x, y, right - x, bottom - y);
        for (let iy = y; iy < bottom; iy++) for (let ix = x; ix < right; ix++) {
          expect(pixel(out, ix, iy)).toEqual(expected);
          covered++;
        }
        x = right;
      }
      y = bottom;
    }
    expect(covered).toBe(src.width * src.height);
    expect(widths.size).toBeGreaterThan(1);
    expect(heights.size).toBeGreaterThan(1);
  });

  it('replaces a minimal block with the rounded arithmetic mean of all RGBA channels', () => {
    const src: RasterImage = { width: 2, height: 2, data: new Uint8ClampedArray([
      0, 20, 200, 0, 100, 40, 100, 40, 200, 60, 0, 80, 255, 81, 101, 121,
    ]) };
    const before = src.data.slice();
    const out = randomPixelate(src, { x: 0, y: 0, width: 2, height: 2 }, 2, 42);
    for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) {
      expect(pixel(out, x, y)).toEqual([139, 50, 100, 60]);
    }
    expect(src.data).toEqual(before);
    expect(out).not.toBe(src);
    expect(out.data).not.toBe(src.data);
  });
});
