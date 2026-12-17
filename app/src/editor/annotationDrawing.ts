import type { Annotation, Point } from './model/types';
import { arrowGeometry } from './arrowGeometry';
import { pencilOutline } from './strokeGeometry';
import { drawText } from './textDrawing';
import { drawCounter } from './counterDrawing';
import { applyShadow, clearShadow, hasShadow, highlighterAlpha, softShadow } from './annotationStyle';

/** Annotation kinds painted in their own local frame (everything except the raster
 * effects: spotlight and privacy act on the whole composed image). */
export type LocalAnnotation = Exclude<Annotation, { type: 'spotlight' | 'blur' | 'pixelate' }>;
export function isLocalAnnotation(a: Annotation): a is LocalAnnotation {
  return a.type !== 'spotlight' && a.type !== 'blur' && a.type !== 'pixelate';
}

function polyline(ctx: CanvasRenderingContext2D, points: readonly Point[], close = false): void {
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
  if (close) ctx.closePath();
}

/** THE single annotation painter, shared by the Konva preview (called from each
 * node's sceneFunc on the native context, node transform already applied) and the
 * export compositor (after setTransform(annotation.transform)). Geometry is local;
 * the caller's transform, alpha and clip are respected (alpha is multiplied).
 * Rules: one path → one fill or stroke → one soft shadow (never doubled where parts
 * overlap); square rectangles keep mitered corners, rounded ones round joins, in
 * both renderers; highlighter multiplies with flat ends. State is restored. */
export function drawAnnotation(ctx: CanvasRenderingContext2D, a: LocalAnnotation, colors: { light: string; dark: string }): void {
  if (a.type === 'text') { drawText(ctx, a, colors); return; }
  if (a.type === 'counter') { drawCounter(ctx, a); return; }
  ctx.save();
  try {
    ctx.globalAlpha *= a.opacity;
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = a.color;
    ctx.strokeStyle = a.color;
    ctx.lineWidth = a.thickness;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.setLineDash([]);
    clearShadow(ctx);
    const shadow = hasShadow(a);
    switch (a.type) {
      case 'rect':
      case 'rectFill': {
        const radius = Math.max(0, Math.min(a.radius ?? 0, a.w / 2, a.h / 2));
        if (shadow) applyShadow(ctx, softShadow(a.type === 'rectFill' ? 6 : a.thickness, a.color));
        ctx.beginPath();
        if (radius > 0) ctx.roundRect(a.x, a.y, a.w, a.h, radius);
        else { ctx.lineJoin = 'miter'; ctx.miterLimit = 10; ctx.rect(a.x, a.y, a.w, a.h); }
        if (a.type === 'rectFill') ctx.fill(); else ctx.stroke();
        break;
      }
      case 'ellipse':
        if (shadow) applyShadow(ctx, softShadow(a.thickness, a.color));
        ctx.beginPath();
        ctx.ellipse(a.x + a.w / 2, a.y + a.h / 2, Math.abs(a.w / 2), Math.abs(a.h / 2), 0, 0, Math.PI * 2);
        ctx.stroke();
        break;
      case 'line': {
        if (shadow) applyShadow(ctx, softShadow(a.thickness, a.color));
        const g = arrowGeometry(a);
        ctx.beginPath();
        polyline(ctx, g.points);
        ctx.stroke();
        break;
      }
      case 'arrow': {
        const g = arrowGeometry(a);
        if (shadow) applyShadow(ctx, softShadow(a.thickness, a.color));
        if (g.outline.length) {
          ctx.beginPath();
          polyline(ctx, g.outline, true);
          ctx.fill();
          // Soften the corners (tip, wings) without casting a second shadow.
          clearShadow(ctx);
          ctx.lineWidth = Math.min(2, Math.max(0.5, a.thickness * 0.12));
          ctx.stroke();
        } else if (g.strokes.length && g.strokeWidth > 0) {
          ctx.lineWidth = g.strokeWidth;
          ctx.beginPath();
          for (const s of g.strokes) polyline(ctx, s);
          ctx.stroke();
        }
        break;
      }
      case 'pencil': {
        const outline = pencilOutline(a.points, a.thickness, a.smoothing);
        if (!outline.length) break;
        if (shadow) applyShadow(ctx, softShadow(a.thickness, a.color));
        ctx.beginPath();
        polyline(ctx, outline, true);
        ctx.fill();
        break;
      }
      case 'highlighter': {
        // autoSize is a gesture-time heuristic; its resolved width is stored.
        if (!a.points.length) break;
        ctx.globalAlpha = ctx.globalAlpha / (a.opacity || 1) * highlighterAlpha(a.opacity);
        ctx.globalCompositeOperation = 'multiply';
        ctx.lineCap = 'butt';
        ctx.beginPath();
        if (a.points.length === 1) {
          const p = a.points[0];
          ctx.rect(p.x - a.thickness / 4, p.y - a.thickness / 2, a.thickness / 2, a.thickness);
          ctx.fill();
        } else {
          polyline(ctx, a.points);
          ctx.stroke();
        }
        break;
      }
    }
  } finally { ctx.restore(); }
}
