import { describe, expect, it } from 'vitest';
import { arrowGeometry, arrowHeadSize } from './arrowGeometry';
import { transformPoint } from './model/ops';
import { IDENTITY, type ArrowAnnotation, type Point, type Matrix } from './model/types';

const arrow = (patch: Partial<ArrowAnnotation> = {}): ArrowAnnotation => ({
  id: 'arrow', type: 'arrow', transform: IDENTITY, color: '#123abc', opacity: 0.6,
  thickness: 4, style: 'standard', start: { x: 10, y: 20 },
  end: { x: 110, y: 20 }, control: { x: 60, y: 100 }, ...patch,
});

const headDirection = (points: readonly [Point, Point, Point]): Point => ({
  x: points[0].x - (points[1].x / 2 + points[2].x / 2),
  y: points[0].y - (points[1].y / 2 + points[2].y / 2),
});
const expectAligned = (actual: Point, expected: Point) => {
  expect(actual.x * expected.y - actual.y * expected.x).toBeCloseTo(0, 8);
  expect(actual.x * expected.x + actual.y * expected.y).toBeGreaterThan(0);
};

describe('arrowGeometry', () => {
  it.each<Matrix>([
    [0, 1, -1, 0, 300, -50], // rotation and translation
    [-2, 0, 0, 3, 300, -50], // reflection and nonuniform resize
    [1, 0.5, 0.25, 1, -90, 70], // shear
  ])('keeps the whole geometry in the local physical frame (%j)', (...matrix) => {
    const input = arrow({ style: 'curved', transform: matrix });
    Object.freeze(input.start);
    Object.freeze(input.end);
    Object.freeze(input.control);
    Object.freeze(input.transform);
    Object.freeze(input);
    const before = JSON.stringify(input);
    const result = arrowGeometry(input);
    expect(result).toEqual(arrowGeometry(arrow({ style: 'curved' })));
    const mapped = result.points.map(point => transformPoint(matrix, point));
    expect(mapped[0]).toEqual(transformPoint(matrix, input.start));
    expect(mapped.at(-1)).toEqual(transformPoint(matrix, input.end));
    const [tip, left, right] = result.heads[0].points.map(point => transformPoint(matrix, point));
    const base = transformPoint(matrix, result.shaftPoints.at(-1)!);
    expectAligned(headDirection([tip, left, right]), { x: tip.x - base.x, y: tip.y - base.y });
    expect(JSON.stringify(input)).toBe(before);
  });

  it('omits heads for zero thickness and rejects negative thickness', () => {
    const result = arrowGeometry(arrow({ thickness: 0 }));
    expect(result.strokeWidth).toBe(0);
    expect(result.heads).toEqual([]);
    expect(() => arrowGeometry(arrow({ thickness: -1 }))).toThrow(RangeError);
  });
  it('keeps heads bounded (no head-coordinate overflow) for huge strokes far from the origin', () => {
    // Legacy heads were 4x the stroke and overflowed; heads are now bounded (A8).
    const g = arrowGeometry(arrow({ start: { x: 1.6e308, y: 0 }, end: { x: 1.5e308, y: 0 }, thickness: 2e307 }));
    for (const p of [...g.outline, ...g.heads.flatMap(h => h.points)]) expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true);
  });
  it.each([NaN, Infinity, -Infinity])('rejects nonfinite geometry values (%s)', value => {
    expect(() => arrowGeometry(arrow({ start: { x: value, y: 0 } }))).toThrow(RangeError);
    expect(() => arrowGeometry(arrow({ end: { x: 0, y: value } }))).toThrow(RangeError);
    expect(() => arrowGeometry(arrow({ control: { x: value, y: 0 } }))).toThrow(RangeError);
    expect(() => arrowGeometry(arrow({ thickness: value }))).toThrow(RangeError);
    expect(() => arrowGeometry(arrow({ opacity: value }))).toThrow(RangeError);
  });
  it('rejects numeric overflow instead of returning nonfinite triangles', () => {
    expect(() => arrowGeometry(arrow({ start: { x: -Number.MAX_VALUE, y: 0 },
      end: { x: Number.MAX_VALUE, y: 0 } }))).toThrow(RangeError);
    const huge = arrowGeometry(arrow({ thickness: Number.MAX_VALUE }));
    for (const p of huge.outline) expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true);
  });
  it.each(['standard', 'curved', 'double', 'thin'] as const)('omits undefined heads on collapsed %s arrows', style => {
    const point = { x: -40, y: 3 };
    const result = arrowGeometry(arrow({ style, start: point, end: point, control: point }));
    expect(result.heads).toEqual([]);
    for (const sample of result.points) expect(sample).toEqual(point);
  });
  it('uses the chord when a curved terminal derivative vanishes', () => {
    const input = arrow({ style: 'curved', control: { x: 110, y: 20 } });
    const result = arrowGeometry(input);
    expectAligned(headDirection(result.heads[0].points), { x: 100, y: 0 });
  });
  it('preserves a noncollapsed curve whose endpoints coincide', () => {
    const result = arrowGeometry(arrow({ style: 'curved', end: { x: 10, y: 20 } }));
    expect(result.heads).toHaveLength(1);
    expectAligned(headDirection(result.heads[0].points), { x: -50, y: -80 });
  });
  it('draws thin arrows as a half-width line with an open chevron (not a scaled-down arrow)', () => {
    const standard = arrowGeometry(arrow());
    const thin = arrowGeometry(arrow({ style: 'thin' }));
    expect(thin.strokeWidth).toBe(2);
    expect(thin.points).toEqual(standard.points);
    expect(thin.outline).toEqual([]);
    expect(thin.strokes).toHaveLength(2);
    const [shaft, chevron] = thin.strokes;
    expect(shaft.at(-1)).toEqual(thin.points.at(-1));
    expect(chevron).toHaveLength(3);
    expect(chevron[1]).toEqual({ x: 110, y: 20 });
    expect(chevron[0].x).toBeLessThan(110);
    expect(chevron[0].y).toBeCloseTo(40 - chevron[2].y, 8);
  });
  it('sizes heads sub-linearly with bounds, never overshooting a short arrow (A8/A9)', () => {
    const length = (t: number) => arrowHeadSize(t).length;
    expect(length(2)).toBeGreaterThanOrEqual(12);
    expect(length(2) / 2).toBeGreaterThan(length(32) / 32 * 3);
    expect(length(32)).toBeLessThan(4 * 32);
    expect(length(500)).toBe(110);
    for (const t of [1, 2, 4, 8, 16, 32, 48]) expect(arrowHeadSize(t).halfWidth * 2).toBeGreaterThanOrEqual(t * 1.9);
    // A9 : un tracé de 12 px est peint sur la longueur minimale lisible (max(16, 3.2 × épaisseur)),
    // pointe conservée au point posé, tête jamais plus longue que 72 % de cette longueur.
    const short = arrowGeometry(arrow({ thickness: 6, end: { x: 22, y: 20 } }));
    const minimum = Math.max(16, 6 * 3.2);
    const [tip, left, right] = short.heads[0].points;
    expect(tip).toEqual({ x: 22, y: 20 });
    expect(tip.x - (left.x + right.x) / 2).toBeLessThanOrEqual(minimum * 0.72 + 1e-9);
    expect(Math.min(...short.outline.map(p => p.x))).toBeGreaterThanOrEqual(22 - minimum - 3);
    expect(short.points).toEqual([{ x: 10, y: 20 }, { x: 22, y: 20 }]);
  });
  it('tapers standard arrows from a thin tail and keeps double arrows uniform', () => {
    const g = arrowGeometry(arrow({ thickness: 10, style: 'curved', control: { x: 160, y: 20 }, end: { x: 310, y: 20 } }));
    const widthAt = (x: number, outline: readonly { x: number; y: number }[]) => {
      const ys = outline.filter(p => Math.abs(p.x - x) < 6).map(p => p.y);
      return Math.max(...ys) - Math.min(...ys);
    };
    expect(widthAt(40, g.outline)).toBeLessThan(widthAt(200, g.outline));
    const d = arrowGeometry(arrow({ thickness: 10, style: 'double', curved: true, control: { x: 160, y: 20 }, end: { x: 310, y: 20 } }));
    expect(widthAt(120, d.outline)).toBeCloseTo(widthAt(200, d.outline), 6);
  });
  it('gives double arrows two filled heads pointing outwards', () => {
    const input = arrow({ style: 'double', end: { x: 70, y: 100 } });
    const result = arrowGeometry(input);
    expect(result.heads.map(head => head.at)).toEqual(['start', 'end']);
    expect(result.heads[0].points[0]).toEqual(input.start);
    expect(result.heads[1].points[0]).toEqual(input.end);
    expectAligned(headDirection(result.heads[0].points), { x: -60, y: -80 });
    expectAligned(headDirection(result.heads[1].points), { x: 60, y: 80 });
    for (const { points: [tip, left, right] } of result.heads) {
      const area = (left.x - tip.x) * (right.y - tip.y) - (left.y - tip.y) * (right.x - tip.x);
      expect(Math.abs(area)).toBeGreaterThan(0);
    }
  });
  it('samples a quadratic curve with exact endpoints, midpoint and terminal tangent', () => {
    const input = arrow({ style: 'curved' });
    const result = arrowGeometry(input);
    expect(result.points.length).toBeGreaterThan(2);
    expect(result.points[0]).toEqual(input.start);
    expect(result.points.at(-1)).toEqual(input.end);
    expect(result.points[(result.points.length - 1) / 2]).toEqual({ x: 60, y: 60 });
    const base = result.shaftPoints.at(-1)!;
    expectAligned(headDirection(result.heads[0].points), { x: input.end.x - base.x, y: input.end.y - base.y });
    // Close to (not exactly on) the terminal tangent: the head follows the visible shaft.
    const [dx, dy] = [headDirection(result.heads[0].points).x, headDirection(result.heads[0].points).y];
    expect(Math.abs(Math.atan2(dy, dx) - Math.atan2(-80, 50))).toBeLessThan(0.35);
  });
  it('returns a straight shaft with exact endpoints and annotation paint', () => {
    const input = arrow();
    const result = arrowGeometry(input);
    expect(result.points).toEqual([input.start, input.end]);
    expect(result.strokeWidth).toBe(4);
    expect(result.color).toBe(input.color);
    expect(result.opacity).toBe(input.opacity);
    expect(result.heads).toHaveLength(1);
    expect(result.heads[0].at).toBe('end');
    expect(result.heads[0].points[0]).toEqual(input.end);
    expect(input).toEqual(arrow());
  });
});
