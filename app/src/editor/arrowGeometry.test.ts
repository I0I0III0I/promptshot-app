import { describe, expect, it } from 'vitest';
import { arrowGeometry } from './arrowGeometry';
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
    const control = transformPoint(matrix, input.control);
    expectAligned(headDirection([tip, left, right]), { x: tip.x - control.x, y: tip.y - control.y });
    expect(JSON.stringify(input)).toBe(before);
  });

  it('omits heads for zero thickness and rejects negative thickness', () => {
    const result = arrowGeometry(arrow({ thickness: 0 }));
    expect(result.strokeWidth).toBe(0);
    expect(result.heads).toEqual([]);
    expect(() => arrowGeometry(arrow({ thickness: -1 }))).toThrow(RangeError);
  });
  it('rejects head-coordinate overflow', () => {
    expect(() => arrowGeometry(arrow({
      start: { x: 1.6e308, y: 0 }, end: { x: 1.5e308, y: 0 }, thickness: 2e307,
    }))).toThrow(RangeError);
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
    expect(() => arrowGeometry(arrow({ thickness: Number.MAX_VALUE }))).toThrow(RangeError);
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
  it('halves thickness for thin arrows and scales their filled head consistently', () => {
    const standard = arrowGeometry(arrow());
    const thin = arrowGeometry(arrow({ style: 'thin' }));
    expect(thin.strokeWidth).toBe(2);
    expect(thin.points).toEqual(standard.points);
    expect(thin.heads).toHaveLength(1);
    expect(Math.hypot(...Object.values(headDirection(thin.heads[0].points))))
      .toBe(Math.hypot(...Object.values(headDirection(standard.heads[0].points))) / 2);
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
    expectAligned(headDirection(result.heads[0].points), { x: 50, y: -80 });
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
