import type { ArrowAnnotation, LineAnnotation, HexColor, Point } from './model/types';

export interface ArrowHead {
  readonly at: 'start' | 'end';
  /** Head envelope: tip, left wing, right wing (the painted head is swept back between them). */
  readonly points: readonly [Point, Point, Point];
}
export interface ArrowGeometry {
  /** Editing curve: 33 samples for curves (exact endpoints and t = 0.5), 2 otherwise. */
  readonly points: readonly Point[];
  /** Painted shaft centerline, from the tail to the base of each head. */
  readonly shaftPoints: readonly Point[];
  readonly heads: readonly ArrowHead[];
  /** Nominal stroke width (thin: half the thickness). */
  readonly strokeWidth: number;
  /** Closed outline of the whole arrow (tapered shaft + swept heads): ONE fill, ONE shadow.
   * Empty for the thin style and for degenerate arrows. */
  readonly outline: readonly Point[];
  /** Open polylines stroked at strokeWidth with round caps/joins (thin style, or a
   * degenerate arrow without heads). */
  readonly strokes: readonly (readonly Point[])[];
  readonly color: HexColor;
  readonly opacity: number;
}

/** Head proportions for a stroke thickness: the head grows SLOWER than the stroke
 * (power 0.6), bounded to 12..110 px long, always at least ~2x the stroke wide.
 * 2 px → ~20 px, 8 px → ~37 px, 32 px → ~75 px (the legacy rule was 4x the stroke). */
export function arrowHeadSize(thickness: number): { length: number; halfWidth: number } {
  const t = Math.max(0, thickness);
  const length = Math.min(110, Math.max(12, 7 + 8.5 * t ** 0.6));
  return { length, halfWidth: Math.max(length * 0.48, t * 0.95 + 2) };
}

const CURVE_SAMPLES = 32;
const OUTLINE_SAMPLES = 96;

function quadratic(start: Point, control: Point, end: Point, n: number): Point[] {
  return Array.from({ length: n + 1 }, (_, i) => {
    if (i === 0) return start;
    if (i === n) return end;
    const t = i / n, u = 1 - t;
    return { x: u * u * start.x + 2 * u * t * control.x + t * t * end.x, y: u * u * start.y + 2 * u * t * control.y + t * t * end.y };
  });
}
function cumulative(points: readonly Point[]): number[] {
  const d = [0];
  for (let i = 1; i < points.length; i++) d.push(d[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y));
  return d;
}
function pointAt(points: readonly Point[], d: readonly number[], s: number): Point {
  if (s <= 0) return points[0];
  if (s >= d.at(-1)!) return points.at(-1)!;
  let i = 1;
  while (d[i] < s) i++;
  const span = d[i] - d[i - 1], t = span > 0 ? (s - d[i - 1]) / span : 0;
  return { x: points[i - 1].x + t * (points[i].x - points[i - 1].x), y: points[i - 1].y + t * (points[i].y - points[i - 1].y) };
}
/** Sub-polyline between arc lengths a < b, interpolating both cuts. */
function slice(points: readonly Point[], d: readonly number[], a: number, b: number): Point[] {
  if (b <= a) return [];
  return [pointAt(points, d, a), ...points.filter((_, i) => d[i] > a && d[i] < b), pointAt(points, d, b)];
}

/** Pure local-frame geometry in physical pixels; apply annotation.transform to the
 * entire result exactly once when drawing (shared by the Konva preview and export).
 * Styles: standard = tapered shaft (thin tail → full width) with a swept head;
 * curved = same along the quadratic; double = uniform shaft, two heads;
 * thin = uniform half-width line with an open chevron head.
 * Head size follows arrowHeadSize, reduced on short arrows so it never overshoots
 * the tail; each head is oriented on the painted shaft (chord from its base to its
 * tip), so a thick curved arrow never shows a broken head. A zero chord falls back
 * to the terminal tangent, then to start→end. Collapsed arrows and zero-width
 * strokes have no heads. No input object is modified.
 * @throws RangeError for nonfinite inputs/results or negative thickness.
 */
export function arrowGeometry(annotation: ArrowAnnotation | LineAnnotation): ArrowGeometry {
  const { start, end, color, opacity } = annotation;
  const control = annotation.control ?? { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
  const style = annotation.type === 'arrow' ? annotation.style : 'standard';
  const requireFinite = (values: readonly number[]) => {
    if (!values.every(Number.isFinite)) throw new RangeError('Arrow geometry must remain finite');
  };
  const finitePoints = (points: readonly Point[]) => requireFinite(points.flatMap(p => [p.x, p.y]));
  requireFinite([start.x, start.y, end.x, end.y, control.x, control.y, annotation.thickness, opacity]);
  if (annotation.thickness < 0) throw new RangeError('Arrow thickness must be nonnegative');
  const thickness = annotation.thickness;
  const strokeWidth = thickness * (style === 'thin' ? 0.5 : 1);
  const curved = annotation.type === 'line' ? !!annotation.control : annotation.style === 'curved' || annotation.curved === true;
  const points = curved ? quadratic(start, control, end, CURVE_SAMPLES) : [start, end];
  finitePoints(points);
  if (annotation.type === 'line') return { points, shaftPoints: points, heads: [], strokeWidth, outline: [], strokes: [points], color, opacity };

  const path = curved ? quadratic(start, control, end, OUTLINE_SAMPLES) : points;
  const d = cumulative(path);
  const total = d.at(-1)!;
  requireFinite([total, arrowHeadSize(thickness).length]);
  // Collapsed (or numerically collapsed: a quadratic through one point can drift by
  // a few ulps) arrows have no direction and therefore no head.
  const span = Math.max(Math.abs(start.x), Math.abs(start.y), Math.abs(end.x), Math.abs(end.y), Math.abs(control.x), Math.abs(control.y), 1);
  if (total <= span * 1e-12 || strokeWidth === 0) {
    return { points, shaftPoints: points, heads: [], strokeWidth, outline: [], strokes: strokeWidth > 0 ? [points] : [], color, opacity };
  }
  const double = style === 'double';
  // A9 : une flèche droite très courte (glisser de 6–12 px) garde une direction lisible :
  // le tracé peint est prolongé côté queue jusqu'à une longueur minimale (tête + tige),
  // la pointe reste où l'utilisateur l'a posée ; la courbe d'édition est inchangée.
  const minimum = Math.max(16, thickness * 3.2);
  if (!curved && total < minimum) {
    const ux = (end.x - start.x) / total, uy = (end.y - start.y) / total;
    const from = double ? { x: (start.x + end.x) / 2 - ux * minimum / 2, y: (start.y + end.y) / 2 - uy * minimum / 2 } : { x: end.x - ux * minimum, y: end.y - uy * minimum };
    const to = double ? { x: from.x + ux * minimum, y: from.y + uy * minimum } : end;
    if ([from.x, from.y, to.x, to.y].every(Number.isFinite) && Math.hypot(to.x - from.x, to.y - from.y) > total) {
      return { ...arrowGeometry({ ...annotation, start: from, end: to }), points };
    }
  }
  const size = arrowHeadSize(thickness);
  // Short arrows: the head(s) shrink instead of overshooting the tail. Very short ones
  // (A9, under ~24 px) give the head a larger share of the length, and the head is never
  // wider than it is long (else a 6–12 px arrow reads as a directionless diamond).
  const shortness = Math.max(0, Math.min(1, (24 - total) / 18));
  const share = (double ? 0.4 : 0.55) + shortness * (double ? 0.05 : 0.17);
  const length = Math.min(size.length, total * share);
  const scale = length / size.length;
  const shaftHalf = (style === 'thin' ? strokeWidth : thickness) / 2;
  const halfWidth = Math.min(Math.max(size.halfWidth * scale, shaftHalf * 1.35), Math.max(length * 0.62, shaftHalf * 1.12));

  /** Head at one end: axis on the chord from the curve point `length` back to the tip. */
  const headAt = (at: ArrowHead['at']) => {
    const tip = at === 'end' ? end : start;
    const base = pointAt(path, d, at === 'end' ? total - length : length);
    let ux = tip.x - base.x, uy = tip.y - base.y;
    if (Math.hypot(ux, uy) === 0) {
      const from = at === 'end' ? (curved ? control : start) : (curved ? control : end);
      ux = tip.x - from.x; uy = tip.y - from.y;
      if (Math.hypot(ux, uy) === 0) { ux = at === 'end' ? end.x - start.x : start.x - end.x; uy = at === 'end' ? end.y - start.y : start.y - end.y; }
    }
    const chord = Math.hypot(ux, uy);
    requireFinite([ux, uy, chord]);
    ux /= chord; uy /= chord;
    const nx = -uy, ny = ux;
    const back = { x: tip.x - ux * length, y: tip.y - uy * length };
    const left = { x: back.x + nx * halfWidth, y: back.y + ny * halfWidth };
    const right = { x: back.x - nx * halfWidth, y: back.y - ny * halfWidth };
    const head: ArrowHead = { at, points: [tip, left, right] };
    finitePoints(head.points);
    return { head, tip, back, ux, uy, nx, ny };
  };

  const endHead = headAt('end');
  const startHead = double ? headAt('start') : null;
  const heads = startHead ? [startHead.head, endHead.head] : [endHead.head];

  if (style === 'thin') {
    // Open chevron, slightly smaller than the filled head, stroked with the shaft.
    const k = 0.72;
    const wing = (sign: number) => ({
      x: endHead.tip.x - endHead.ux * length * k + sign * endHead.nx * halfWidth * k,
      y: endHead.tip.y - endHead.uy * length * k + sign * endHead.ny * halfWidth * k,
    });
    const chevron = [wing(1), endHead.tip, wing(-1)];
    finitePoints(chevron);
    return { points, shaftPoints: path, heads, strokeWidth, outline: [], strokes: [path, chevron], color, opacity };
  }

  // Painted shaft: from the tail (or the start head's base) to the end head's base.
  const shaft = slice(path, d, startHead ? length : 0, total - length);
  const shaftPoints = shaft.length ? shaft : [startHead ? startHead.back : start, endHead.back];
  const sd = cumulative(shaftPoints), shaftLength = sd.at(-1)!;
  // Taper: thin tail growing to full width at the head (not on double arrows).
  const tail = double ? shaftHalf : Math.max(0.5, shaftHalf * 0.38);
  const widthAt = (s: number) => {
    if (double || shaftLength === 0) return shaftHalf;
    const t = s / shaftLength;
    return tail + (shaftHalf - tail) * (1 - (1 - t) ** 1.6);
  };
  const normals = shaftPoints.map((_, i) => {
    if (i === shaftPoints.length - 1) return { x: endHead.nx, y: endHead.ny };
    if (i === 0 && startHead) return { x: -startHead.nx, y: -startHead.ny };
    const a = shaftPoints[Math.max(0, i - 1)], b = shaftPoints[Math.min(shaftPoints.length - 1, i + 1)];
    const dx = b.x - a.x, dy = b.y - a.y, n = Math.hypot(dx, dy) || 1;
    return { x: -dy / n, y: dx / n };
  });
  const left = shaftPoints.map((p, i) => ({ x: p.x + normals[i].x * widthAt(sd[i]), y: p.y + normals[i].y * widthAt(sd[i]) }));
  const right = shaftPoints.map((p, i) => ({ x: p.x - normals[i].x * widthAt(sd[i]), y: p.y - normals[i].y * widthAt(sd[i]) }));

  /** Swept head polygon, from the shaft's left edge round the tip to its right edge. */
  // The shaft side arriving at a head is always on that head's +normal.
  const sweep = (h: ReturnType<typeof headAt>, half: number): Point[] => {
    const notch = length * 0.2;
    const j = (sign: number) => ({ x: h.back.x + h.ux * notch + sign * h.nx * half, y: h.back.y + h.uy * notch + sign * h.ny * half });
    const w = (sign: number) => ({ x: h.back.x + sign * h.nx * halfWidth, y: h.back.y + sign * h.ny * halfWidth });
    return [j(1), w(1), h.tip, w(-1), j(-1)];
  };
  const outline: Point[] = [...left, ...sweep(endHead, shaftHalf), ...[...right].reverse()];
  if (startHead) outline.push(...sweep(startHead, shaftHalf));
  else {
    // Round tail cap.
    const n = normals[0], c = shaftPoints[0];
    const a0 = Math.atan2(-n.y, -n.x);
    for (let i = 1; i < 12; i++) {
      const a = a0 - (Math.PI * i) / 12;
      outline.push({ x: c.x + Math.cos(a) * tail, y: c.y + Math.sin(a) * tail });
    }
  }
  finitePoints(outline);
  return { points, shaftPoints, heads, strokeWidth, outline, strokes: [], color, opacity };
}
