import type { ArrowAnnotation, LineAnnotation, HexColor, Point } from './model/types';

export interface ArrowHead {
  readonly at: 'start' | 'end';
  /** Filled triangle: tip, left base corner, right base corner. */
  readonly points: readonly [Point, Point, Point];
}
export interface ArrowGeometry {
  readonly points: readonly Point[];
  /** Painted shaft, shortened beneath each filled head; points retains the full curve for editing. */
  readonly shaftPoints: readonly Point[];
  readonly heads: readonly ArrowHead[];
  readonly strokeWidth: number;
  readonly color: HexColor;
  readonly opacity: number;
}

/** Pure local-frame geometry in physical pixels; apply annotation.transform to
 * the entire result (shaft, filled heads AND stroke) exactly once when drawing.
 * Only curved uses control: a quadratic sampled at 32 equal parameter steps,
 * including the exact endpoints and t=0.5. Other styles use a straight shaft.
 * Heads are filled triangles, length 4x and full width 4x effective strokeWidth;
 * thin halves the annotation thickness, double adds an outward start head.
 * A zero terminal derivative uses the chord's limiting direction. Collapsed
 * arrows and zero-width strokes have no heads. No input object is modified.
 * @throws RangeError for nonfinite inputs/results or negative thickness.
 */
export function arrowGeometry(annotation: ArrowAnnotation | LineAnnotation): ArrowGeometry {
  const { start, end, color, opacity } = annotation;
  const control = annotation.control ?? {x:(start.x+end.x)/2,y:(start.y+end.y)/2};
  const style = annotation.type === 'arrow' ? annotation.style : 'standard';
  const requireFinite = (values: readonly number[]) => {
    if (!values.every(Number.isFinite)) throw new RangeError('Arrow geometry must remain finite');
  };
  requireFinite([start.x, start.y, end.x, end.y, control.x, control.y, annotation.thickness, opacity]);
  if (annotation.thickness < 0) throw new RangeError('Arrow thickness must be nonnegative');
  const strokeWidth = annotation.thickness * (style === 'thin' ? 0.5 : 1);
  const curved = annotation.type === 'line' ? !!annotation.control : annotation.style === 'curved' || annotation.curved === true;
  const points = curved ? Array.from({ length: 33 }, (_, i) => {
    if (i === 0) return start;
    if (i === 32) return end;
    const t = i / 32;
    const u = 1 - t;
    return { x: u * u * start.x + 2 * u * t * control.x + t * t * end.x,
      y: u * u * start.y + 2 * u * t * control.y + t * t * end.y };
  }) : [start, end];
  if (annotation.type === 'line') {
    requireFinite(points.flatMap(point => [point.x, point.y]));
    return {points,shaftPoints:points,heads:[],strokeWidth,color,opacity};
  }
  let dx = end.x - (curved ? control.x : start.x);
  let dy = end.y - (curved ? control.y : start.y);
  if (dx === 0 && dy === 0) {
    dx = end.x - start.x;
    dy = end.y - start.y;
  }
  const distance = Math.hypot(dx, dy);
  requireFinite([distance, strokeWidth * 4]);
  requireFinite(points.flatMap(point => [point.x, point.y]));
  if (distance === 0 || strokeWidth === 0) return { points, shaftPoints: points, heads: [], strokeWidth, color, opacity };
  const ux = dx / distance;
  const uy = dy / distance;
  const length = strokeWidth * 4;
  const halfWidth = strokeWidth * 2;
  let sx = curved ? start.x - control.x : start.x - end.x;
  let sy = curved ? start.y - control.y : start.y - end.y;
  if (sx === 0 && sy === 0) { sx = start.x - end.x; sy = start.y - end.y; }
  const sd = Math.hypot(sx, sy);
  requireFinite([sx, sy, sd]);
  const head = (at: ArrowHead['at'], tip: Point, x: number, y: number): ArrowHead => {
    const base = { x: tip.x - x * length, y: tip.y - y * length };
    const triangle: ArrowHead['points'] = [tip,
      { x: base.x - y * halfWidth, y: base.y + x * halfWidth },
      { x: base.x + y * halfWidth, y: base.y - x * halfWidth },
    ];
    requireFinite(triangle.flatMap(point => [point.x, point.y]));
    return { at, points: triangle };
  };
  const shaftPoints = [...trimShaft(points, annotation.style === 'double' ? strokeWidth * 2 : 0, strokeWidth * 2)];
  // Join on the head axis, not on an off-axis arc-length sample. Recess the
  // round cap into the triangle; each end has its own quadratic tangent.
  if (shaftPoints.length) {
    shaftPoints[shaftPoints.length - 1] = { x: end.x - ux * strokeWidth * 2, y: end.y - uy * strokeWidth * 2 };
    if (annotation.style === 'double') shaftPoints[0] = { x: start.x - sx / sd * strokeWidth * 2, y: start.y - sy / sd * strokeWidth * 2 };
  }
  return {
    points, shaftPoints, strokeWidth, color, opacity,
    heads: annotation.style === 'double'
      ? [head('start', start, sx / sd, sy / sd), head('end', end, ux, uy)]
      : [head('end', end, ux, uy)],
  };
}

/** Cut by arc length, interpolating the cut rather than dropping sampled segments.
 * Two stroke widths recess even a round cap into the broad part of the head.
 * Very short arrows consist of their filled heads, never a protruding shaft. */
function trimShaft(points: readonly Point[], start: number, end: number): readonly Point[] {
  const distances = [0];
  for (let i = 1; i < points.length; i++) distances.push(distances[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y));
  const last = distances.at(-1)! - end;
  if (last <= start) return [];
  const at = (distance: number): Point => {
    const i = distances.findIndex((d, index) => index > 0 && d >= distance);
    const t = (distance - distances[i - 1]) / (distances[i] - distances[i - 1]);
    return { x: points[i - 1].x + t * (points[i].x - points[i - 1].x), y: points[i - 1].y + t * (points[i].y - points[i - 1].y) };
  };
  return [start === 0 ? points[0] : at(start), ...points.filter((_, i) => distances[i] > start && distances[i] < last), at(last)];
}
