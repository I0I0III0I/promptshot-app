import { describe, expect, it } from 'vitest';
import { smoothStroke, estimateTextHeight, pencilOutline } from './strokeGeometry';
import type { RasterImage } from './raster';

function raster(width = 100, height = 100, background = 255): RasterImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i += 4) data.set([background, background, background, 255], i);
  return { width, height, data };
}

/** Repeated synthetic glyph stems, not a solid rectangle. */
function band(image: RasterImage, top: number, height: number, ink = 0): RasterImage {
  for (let y = Math.max(0, top); y < Math.min(image.height, top + height); y++) {
    for (let x = 0; x < image.width; x++) {
      if (x % 8 < 3) image.data.set([ink, ink, ink, 255], (y * image.width + x) * 4);
    }
  }
  return image;
}

describe('estimateTextHeight', () => {
  it('falls back for uniform, transparent, low contrast, isolated noise and distant ink', () => {
    for (const background of [0, 127, 255]) {
      expect(estimateTextHeight(raster(100, 100, background), { x: 50, y: 50 }, 17)).toBe(17);
    }
    const transparent = band(raster(), 40, 12);
    for (let i = 3; i < transparent.data.length; i += 4) transparent.data[i] = 0;
    const noise = raster();
    noise.data.set([0, 0, 0, 255], (50 * 100 + 50) * 4);
    for (const image of [transparent, noise, band(raster(), 40, 12, 240), band(raster(), 0, 5)]) {
      expect(estimateTextHeight(image, { x: 50, y: 50 }, 17)).toBe(17);
    }
  });
  it('selects the closest row component without merging adjacent text lines', () => {
    const image = band(band(raster(), 20, 5), 40, 14);
    expect(estimateTextHeight(image, { x: 50.5, y: 35.5 }, 17)).toBe(14);
    expect(estimateTextHeight(image, { x: 50, y: 22 }, 17)).toBe(5);
  });
  it('clips the local window at image edges and measures visible ink', () => {
    const image = band(band(raster(), -5, 13), 94, 20);
    expect(estimateTextHeight(image, { x: 0, y: 0 }, 17)).toBe(8);
    expect(estimateTextHeight(image, { x: 99.9, y: 99.9 }, 17)).toBe(6);
  });
  it('does not treat window-truncated or oversized components as measured text', () => {
    expect(estimateTextHeight(band(raster(300, 300), 0, 300), { x: 150, y: 150 }, 17)).toBe(17);
    expect(estimateTextHeight(band(raster(300, 300), 90, 100), { x: 150, y: 150 }, 17)).toBe(17);
  });
  it('validates dimensions, RGBA length and point before reading; sanitizes fallback', () => {
    const valid = raster();
    for (const image of [raster(0, 0), { ...valid, width: 1.5 }, { ...valid, height: Infinity },
      { ...valid, width: Number.MAX_SAFE_INTEGER }, { ...valid, data: new Uint8ClampedArray(4) }]) {
      expect(estimateTextHeight(image, { x: 10, y: 10 }, 17)).toBe(17);
    }
    for (const point of [{ x: NaN, y: 0 }, { x: 0, y: Infinity }, { x: -1, y: 40 }, { x: 100, y: 40 }]) {
      expect(estimateTextHeight(band(raster(), 35, 12), point, 17)).toBe(17);
    }
    expect(estimateTextHeight(valid, { x: 50, y: 50 }, NaN)).toBe(16);
    expect(estimateTextHeight(valid, { x: 50, y: 50 }, Infinity)).toBe(16);
    expect(estimateTextHeight(valid, { x: 50, y: 50 }, -5)).toBe(1);
    expect(estimateTextHeight(valid, { x: 50, y: 50 }, 1e6)).toBe(128);
  });
  it.each([4, 12, 30])('measures a %i px text band in either contrast polarity', height => {
    for (const [background, ink] of [[255, 0], [16, 240]]) {
      const image = band(raster(100, 100, background), 35, height, ink);
      const original = image.data.slice();
      expect(estimateTextHeight(image, { x: 50, y: 35 + height / 2 }, 17)).toBe(height);
      expect(image.data).toEqual(original);
    }
  });
});

describe('smoothStroke', () => {
  it('handles empty/single/two samples and zero smoothing with detached results', () => {
    expect(smoothStroke([], 0)).toEqual([]);
    const points = [{ x: -5, y: 2 }, { x: 3, y: 7 }];
    expect(smoothStroke(points.slice(0, 1), 1)).toEqual(points.slice(0, 1));
    expect(smoothStroke(points, 1)).toEqual(points);
    expect(smoothStroke(points, 0)).toEqual(points);
    expect(smoothStroke(points, 0)[1]).not.toBe(points[1]);
  });
  it('clamps finite amounts and rejects unsafe coordinates or nonfinite amounts', () => {
    const points = [{ x: 0, y: 0 }, { x: 2, y: 8 }, { x: 4, y: 0 }];
    expect(smoothStroke(points, -3)).toEqual(points);
    expect(smoothStroke(points, 5)).toEqual(smoothStroke(points, 1));
    // Smoothing is now arc-length based (resampled every 2 px, A12): stronger = flatter.
    const peak = (amount: number) => Math.max(...smoothStroke(points, amount).map(p => p.y));
    expect(peak(0.5)).toBeLessThan(8);
    expect(peak(1)).toBeLessThan(peak(0.5));
    for (const value of [NaN, Infinity, -Infinity]) {
      expect(() => smoothStroke(points, value)).toThrow(RangeError);
      expect(() => smoothStroke([{ x: value, y: 0 }], 0)).toThrow(RangeError);
    }
    expect(() => smoothStroke([{ x: 1e20, y: 0 }], 0)).toThrow(RangeError);
  });
  it('reduces jitter with fixed endpoints, deterministically without mutating input', () => {
    const points = Object.freeze([
      Object.freeze({ x: 0, y: 0 }), Object.freeze({ x: 2, y: 4 }),
      Object.freeze({ x: 4, y: -4 }), Object.freeze({ x: 6, y: 0 }),
    ]);
    const result = smoothStroke(points, 1);
    expect(result[0]).toEqual({ x: 0, y: 0 });
    expect(result.at(-1)).toEqual({ x: 6, y: 0 });
    expect(Math.max(...result.map(p => Math.abs(p.y)))).toBeLessThan(2);
    expect(smoothStroke(points, 1)).toEqual(result);
    expect(result[0]).not.toBe(points[0]);
    expect(points[1].y).toBe(4);
  });
});

describe('pencilOutline (A12)', () => {
  const stroke = Array.from({ length: 40 }, (_, i) => ({ x: i * 5, y: Math.sin(i / 4) * 20 }));
  it('is a closed, finite polygon whose width varies but never drops under 45 %', () => {
    const outline = pencilOutline(stroke, 8, 0.5);
    expect(outline.length).toBeGreaterThan(stroke.length);
    for (const p of outline) expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true);
    const centre = smoothStroke(stroke, 0.5);
    const mid = centre[Math.floor(centre.length / 2)];
    const nearest = Math.min(...outline.map(p => Math.hypot(p.x - mid.x, p.y - mid.y)));
    expect(nearest).toBeGreaterThan(8 * 0.45 / 2 - 0.5);
    expect(nearest).toBeLessThanOrEqual(4 + 0.5);
  });
  it('draws a round dot for a single point and nothing for an empty stroke', () => {
    const dot = pencilOutline([{ x: 3, y: 4 }], 6, 1);
    expect(dot).toHaveLength(24);
    for (const p of dot) expect(Math.hypot(p.x - 3, p.y - 4)).toBeCloseTo(3, 9);
    expect(pencilOutline([], 6, 1)).toEqual([]);
  });
});
