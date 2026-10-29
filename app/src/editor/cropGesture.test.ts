import { describe, expect, it } from 'vitest';
import { cropGesture } from './cropGesture';

const bounds = { w: 400, h: 300 };
const free = { ratio: null, snap: 0 };

describe('cropGesture', () => {
  it('clamps both endpoints before normalizing every drag quadrant', () => {
    for (const [start, end] of [
      [{ x: -20, y: -10 }, { x: 420, y: 330 }],
      [{ x: 420, y: -10 }, { x: -20, y: 330 }],
      [{ x: -20, y: 330 }, { x: 420, y: -10 }],
      [{ x: 420, y: 330 }, { x: -20, y: -10 }],
    ]) expect(cropGesture(start, end, bounds, free)).toEqual({ x: 0, y: 0, w: 400, h: 300 });
  });

  it('returns null for subpixel or zero-area drags', () => {
    for (const end of [{ x: 10, y: 40 }, { x: 40, y: 10 }, { x: 10.9, y: 40 }, { x: 40, y: 10.9 }]) {
      expect(cropGesture({ x: 10, y: 10 }, end, bounds, free)).toBeNull();
    }
  });

  it('rejects nonfinite coordinates, invalid bounds, ratio and snap', () => {
    for (const n of [NaN, Infinity, -Infinity]) {
      expect(cropGesture({ x: n, y: 10 }, { x: 100, y: 100 }, bounds, free)).toBeNull();
      expect(cropGesture({ x: 10, y: 10 }, { x: 100, y: n }, bounds, free)).toBeNull();
    }
    for (const w of [0, -1, 10.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
      expect(cropGesture({ x: 10, y: 10 }, { x: 100, y: 100 }, { w, h: 300 }, free)).toBeNull();
    }
    for (const ratio of [0, -1, NaN, Infinity, -Infinity]) {
      expect(cropGesture({ x: 10, y: 10 }, { x: 100, y: 100 }, bounds, { ratio, snap: 0 })).toBeNull();
    }
    for (const snap of [-1, NaN, Infinity, -Infinity]) {
      expect(cropGesture({ x: 10, y: 10 }, { x: 100, y: 100 }, bounds, { ratio: null, snap })).toBeNull();
    }
  });
  it.each([1, 16 / 9, 4 / 3])('uses ratio %s in all four quadrants', ratio => {
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
      const rect = cropGesture({ x: 200, y: 150 }, { x: 200 + sx * 80, y: 150 + sy * 30 }, bounds, { ratio, snap: 0 });
      const w = 80;
      const h = Math.round(w / ratio);
      expect(rect).toEqual({ x: sx < 0 ? 200 - w : 200, y: sy < 0 ? 150 - h : 150, w, h });
    }
  });

  it('uses the vertical displacement when it dominates the chosen ratio', () => {
    expect(cropGesture({ x: 20, y: 20 }, { x: 40, y: 110 }, bounds, { ratio: 16 / 9, snap: 0 }))
      .toEqual({ x: 20, y: 20, w: 160, h: 90 });
  });

  it('shrinks both ratio dimensions together at the canvas boundary', () => {
    expect(cropGesture({ x: 350, y: 200 }, { x: 600, y: 500 }, bounds, { ratio: 1, snap: 0 }))
      .toEqual({ x: 350, y: 200, w: 50, h: 50 });
    expect(cropGesture({ x: 350, y: 200 }, { x: -100, y: -100 }, bounds, { ratio: 4 / 3, snap: 0 }))
      .toEqual({ x: 83, y: 0, w: 267, h: 200 });
  });

  it('snaps free endpoints to their nearest canvas edges in physical pixels', () => {
    expect(cropGesture({ x: 3, y: 4 }, { x: 396, y: 296 }, bounds, { ratio: null, snap: 4 }))
      .toEqual({ x: 0, y: 0, w: 400, h: 300 });
    expect(cropGesture({ x: 395, y: 295 }, { x: 5, y: 5 }, bounds, { ratio: null, snap: 4 }))
      .toEqual({ x: 5, y: 5, w: 390, h: 290 });
    expect(cropGesture({ x: 5, y: 5 }, { x: 15, y: 15 }, { w: 20, h: 20 }, { ratio: null, snap: 20 }))
      .toEqual({ x: 0, y: 0, w: 20, h: 20 });
  });

  it('snaps the ratio anchor and expands the moving edge without breaking the ratio', () => {
    expect(cropGesture({ x: 3, y: 4 }, { x: 396, y: 220 }, bounds, { ratio: 16 / 9, snap: 4 }))
      .toEqual({ x: 0, y: 0, w: 400, h: 225 });
    expect(cropGesture({ x: 100, y: 200 }, { x: 395, y: 295 }, bounds, { ratio: 4, snap: 5 }))
      .toEqual({ x: 100, y: 200, w: 300, h: 75 });
    expect(cropGesture({ x: 397, y: 297 }, { x: 4, y: 80 }, bounds, { ratio: 16 / 9, snap: 4 }))
      .toEqual({ x: 0, y: 75, w: 400, h: 225 });
  });

  it('snaps a feasible horizontal edge and ignores an incompatible second edge', () => {
    expect(cropGesture({ x: 50, y: 50 }, { x: 290, y: 297 }, bounds, { ratio: 1, snap: 4 }))
      .toEqual({ x: 50, y: 50, w: 250, h: 250 });
    expect(cropGesture({ x: 10, y: 10 }, { x: 398, y: 298 }, bounds, { ratio: 1, snap: 4 }))
      .toEqual({ x: 10, y: 10, w: 290, h: 290 });
  });

  it('does not inflate a tiny gesture with snapping', () => {
    expect(cropGesture({ x: 1, y: 1 }, { x: 1.5, y: 1.5 }, bounds, { ratio: 1, snap: 10 })).toBeNull();
  });

  it('does not mutate frozen inputs and returns a fresh deterministic value', () => {
    const start = Object.freeze({ x: 12.25, y: 13.75 });
    const end = Object.freeze({ x: 397.5, y: 298.5 });
    const canvas = Object.freeze({ w: 400, h: 300 });
    const options = Object.freeze({ ratio: 4 / 3, snap: 3 });
    const first = cropGesture(start, end, canvas, options);
    expect(first).not.toBeNull();
    const second = cropGesture(start, end, canvas, options);
    expect(second).toEqual(first);
    expect(second).not.toBe(first);
    expect(start).toEqual({ x: 12.25, y: 13.75 });
    expect(end).toEqual({ x: 397.5, y: 298.5 });
    expect(canvas).toEqual(bounds);
    expect(options).toEqual({ ratio: 4 / 3, snap: 3 });
  });

  it('keeps deterministic integer crops inside the canvas across a geometry matrix', () => {
    const coordinates = [-100, 0, 0.4, 1, 37.7, 150, 299.6, 400, 700];
    for (const ratio of [null, 1, 16 / 9, 4 / 3, 3 / 4, 9 / 16, 0.01, 100, Number.MIN_VALUE, Number.MAX_VALUE]) {
      for (const snap of [0, 0.5, 4, 500]) {
        for (const x of coordinates) for (const y of coordinates) {
          const start = { x, y };
          const end = { x: 400 - y, y: 300 - x };
          const rect = cropGesture(start, end, bounds, { ratio, snap });
          expect(cropGesture(start, end, bounds, { ratio, snap })).toEqual(rect);
          if (!rect) continue;
          expect(Object.values(rect).every(Number.isSafeInteger)).toBe(true);
          expect(rect.x).toBeGreaterThanOrEqual(0);
          expect(rect.y).toBeGreaterThanOrEqual(0);
          expect(rect.w).toBeGreaterThan(0);
          expect(rect.h).toBeGreaterThan(0);
          expect(rect.x + rect.w).toBeLessThanOrEqual(bounds.w);
          expect(rect.y + rect.h).toBeLessThanOrEqual(bounds.h);
          if (ratio !== null) {
            // Physical-pixel error on the short axis, not a ratio-unit epsilon.
            const error = ratio >= 1 ? Math.abs(rect.h - rect.w / ratio) : Math.abs(rect.w - rect.h * ratio);
            expect(error).toBeLessThanOrEqual(1);
          }
        }
      }
    }
  });

  it('rejects invalid coordinates in either component of either endpoint', () => {
    for (const value of [NaN, Infinity, -Infinity]) for (const axis of ['x', 'y'] as const) {
      const valid = { x: 20, y: 30 };
      const invalid = { ...valid, [axis]: value };
      expect(cropGesture(invalid, valid, bounds, free)).toBeNull();
      expect(cropGesture(valid, invalid, bounds, free)).toBeNull();
    }
    for (const h of [0, -1, 1.5, NaN, Infinity]) {
      expect(cropGesture({ x: 1, y: 1 }, { x: 100, y: 100 }, { w: 400, h }, free)).toBeNull();
    }
  });

  it('returns null if clamping or snapping collapses the selection', () => {
    expect(cropGesture({ x: -30, y: -30 }, { x: -2, y: -2 }, bounds, free)).toBeNull();
    expect(cropGesture({ x: 1, y: 1 }, { x: 3, y: 3 }, bounds, { ratio: null, snap: 4 })).toBeNull();
    expect(cropGesture({ x: 0, y: 0 }, { x: 100, y: 100 }, bounds, { ratio: 1000, snap: 0 })).toBeNull();
  });

  it('normalizes a free drag into an integer rectangle', () => {
    expect(cropGesture({ x: 20.2, y: 30.2 }, { x: 100.4, y: 90.4 }, bounds, free))
      .toEqual({ x: 20, y: 30, w: 80, h: 60 });
  });
});
