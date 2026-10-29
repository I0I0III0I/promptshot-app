import type { Point, Rect } from './model/types';

/**
 * Pure physical-pixel drag geometry. Invalid/nonfinite inputs return null; bounds
 * must be positive safe integers, ratio null (free) or positive W/H, snap >= 0.
 * Clamp both pointers first; reject either raw span < 1px before snapping.
 * Snap the anchor to its nearest edge within inclusive tolerance (ties: 0).
 * Free mode snaps the endpoint likewise, then rounds the normalized edges.
 * Ratio mode rounds the anchor, keeps the original drag quadrant, expands the
 * dominant span to enclose the pointer, then uniformly shrinks to fit the canvas.
 * A moving edge within tolerance expands BOTH dimensions only if the ratio fits;
 * prefer the smaller expansion if two edges qualify. Incompatible snaps lose to
 * ratio/bounds. Round dimensions to nearest integers (Math.round); short-axis
 * ratio error is <= 1px: |h-w/ratio| for landscape, |w-h*ratio| for portrait.
 * Return null for a collapsed result or a ratio dimension < 1px before rounding.
 * Inputs are never mutated; no CSS zoom/DPI conversion is performed here.
 */
export function cropGesture(
  start: Point, end: Point, bounds: { w: number; h: number },
  options: { ratio: number | null; snap: number },
): Rect | null {
  if (![start.x, start.y, end.x, end.y, options.snap].every(Number.isFinite)
    || ![bounds.w, bounds.h].every(n => Number.isSafeInteger(n) && n > 0)
    || options.snap < 0
    || (options.ratio !== null && (!Number.isFinite(options.ratio) || options.ratio <= 0))) return null;
  let ax = Math.max(0, Math.min(bounds.w, start.x));
  let ay = Math.max(0, Math.min(bounds.h, start.y));
  let bx = Math.max(0, Math.min(bounds.w, end.x));
  let by = Math.max(0, Math.min(bounds.h, end.y));
  if (Math.abs(bx - ax) < 1 || Math.abs(by - ay) < 1) return null;
  const sx = bx < ax ? -1 : 1, sy = by < ay ? -1 : 1;
  const snapEdge = (value: number, size: number): number => {
    const edge = value <= size / 2 ? 0 : size;
    return Math.abs(value - edge) <= options.snap ? edge : value;
  };
  ax = snapEdge(ax, bounds.w); ay = snapEdge(ay, bounds.h);
  if (options.ratio !== null) {
    const ratio = options.ratio;
    const x = Math.round(ax), y = Math.round(ay);
    const maxW = sx < 0 ? x : bounds.w - x;
    const maxH = sy < 0 ? y : bounds.h - y;
    let w: number, h: number;
    if (ratio >= 1) {
      w = Math.min(maxW, maxH * ratio, Math.max(Math.abs(bx - x), Math.abs(by - y) * ratio));
      h = w / ratio;
    } else {
      h = Math.min(maxH, maxW / ratio, Math.max(Math.abs(by - y), Math.abs(bx - x) / ratio));
      w = h * ratio;
    }
    // Expand to the nearest feasible edge; never independently distort a ratio.
    const edgeWidths: number[] = [];
    if (maxW - w <= options.snap && maxW / ratio <= maxH) edgeWidths.push(maxW);
    if (maxH - h <= options.snap && maxH * ratio <= maxW) edgeWidths.push(maxH * ratio);
    if (edgeWidths.length) {
      w = Math.min(...edgeWidths);
      h = w / ratio;
    }
    if (w < 1 || h < 1) return null;
    w = Math.round(w); h = Math.round(h);
    return { x: sx < 0 ? x - w : x, y: sy < 0 ? y - h : y, w, h };
  }
  bx = snapEdge(bx, bounds.w); by = snapEdge(by, bounds.h);
  const x = Math.round(Math.min(ax, bx));
  const y = Math.round(Math.min(ay, by));
  const w = Math.round(Math.max(ax, bx)) - x;
  const h = Math.round(Math.max(ay, by)) - y;
  return w > 0 && h > 0 ? { x, y, w, h } : null;
}
