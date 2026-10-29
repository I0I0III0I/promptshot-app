import type { ArrowAnnotation, HexColor, Point } from './model/types';

export interface ArrowHead {
  readonly at: 'start' | 'end';
  /** Filled triangle: tip, left base corner, right base corner. */
  readonly points: readonly [Point, Point, Point];
}
export interface ArrowGeometry {
  readonly points: readonly Point[];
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
export function arrowGeometry(annotation: ArrowAnnotation): ArrowGeometry {
  const { start, end, control, color, opacity } = annotation;
  const requireFinite = (values: readonly number[]) => {
    if (!values.every(Number.isFinite)) throw new RangeError('Arrow geometry must remain finite');
  };
  requireFinite([start.x, start.y, end.x, end.y, control.x, control.y, annotation.thickness, opacity]);
  if (annotation.thickness < 0) throw new RangeError('Arrow thickness must be nonnegative');
  const strokeWidth = annotation.thickness * (annotation.style === 'thin' ? 0.5 : 1);
  const curved = annotation.style === 'curved';
  const points = curved ? Array.from({ length: 33 }, (_, i) => {
    if (i === 0) return start;
    if (i === 32) return end;
    const t = i / 32;
    const u = 1 - t;
    return { x: u * u * start.x + 2 * u * t * control.x + t * t * end.x,
      y: u * u * start.y + 2 * u * t * control.y + t * t * end.y };
  }) : [start, end];
  let dx = end.x - (curved ? control.x : start.x);
  let dy = end.y - (curved ? control.y : start.y);
  if (dx === 0 && dy === 0) {
    dx = end.x - start.x;
    dy = end.y - start.y;
  }
  const distance = Math.hypot(dx, dy);
  requireFinite([distance, strokeWidth * 4]);
  requireFinite(points.flatMap(point => [point.x, point.y]));
  if (distance === 0 || strokeWidth === 0) return { points, heads: [], strokeWidth, color, opacity };
  const ux = dx / distance;
  const uy = dy / distance;
  const length = strokeWidth * 4;
  const halfWidth = strokeWidth * 2;
  const head = (at: ArrowHead['at'], tip: Point, sign: number): ArrowHead => {
    const x = ux * sign;
    const y = uy * sign;
    const base = { x: tip.x - x * length, y: tip.y - y * length };
    const triangle: ArrowHead['points'] = [tip,
      { x: base.x - y * halfWidth, y: base.y + x * halfWidth },
      { x: base.x + y * halfWidth, y: base.y - x * halfWidth },
    ];
    requireFinite(triangle.flatMap(point => [point.x, point.y]));
    return { at, points: triangle };
  };
  return {
    points, strokeWidth, color, opacity,
    heads: annotation.style === 'double'
      ? [head('start', start, -1), head('end', end, 1)]
      : [head('end', end, 1)],
  };
}
