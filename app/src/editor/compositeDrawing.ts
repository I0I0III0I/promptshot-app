import type { EditorDocument, Point } from './model/types';
import { arrowGeometry } from './arrowGeometry';
import { smoothStroke } from './strokeGeometry';
import { drawText } from './textDrawing';
import { redactPreview } from './privacyPreview';

function polyline(ctx: CanvasRenderingContext2D, points: readonly Point[]): void {
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
}

/** Render source then annotations back-to-front in full document pixels.
 * The caller supplies a document-sized, unclipped Canvas2D target and loaded fonts.
 * No canvas resize, DOM/UI dependency or destructive crop: doc.crop is metadata.
 * Drawing state is restored even on failure; the current path is consumed.
 *
 * Privacy replaces the CURRENT RGBA buffer, never a translucent overlay over the
 * original. Its opacity/mode cannot weaken redaction: both blur modes retain the
 * secure redactPreview policy. Legacy affine masks use its conservative bounds.
 * Annotation matrices act on complete local geometry, including strokes/fonts.
 */
export function renderComposite(
  ctx: CanvasRenderingContext2D,
  doc: EditorDocument,
  source: CanvasImageSource,
  colors: { light: string; dark: string },
  resolveSource: (ref: string) => CanvasImageSource | undefined = () => undefined,
): void {
  ctx.save();
  try {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.filter = 'none';
    ctx.shadowColor = colors.dark;
    ctx.shadowBlur = 0;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;
    ctx.setLineDash([]);
    ctx.lineDashOffset = 0;
    ctx.clearRect(0, 0, doc.w, doc.h);
    ctx.save();
    try {
      ctx.setTransform(...doc.image.transform);
      ctx.drawImage(source, 0, 0, doc.image.w, doc.image.h);
    } finally { ctx.restore(); }
    for (const image of doc.sources ?? []) {
      const original=resolveSource(image.ref);
      if(!original)throw new Error('Source image absente');
      ctx.save();
      try { ctx.setTransform(...image.transform);ctx.drawImage(original,0,0,image.w,image.h); }
      finally {ctx.restore();}
    }
    for (const annotation of doc.annotations) {
      ctx.save();
      try {
        if (annotation.type === 'blur' || annotation.type === 'pixelate') {
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          const pixels = ctx.getImageData(0, 0, doc.w, doc.h);
          const redacted = redactPreview({ width: doc.w, height: doc.h, data: pixels.data }, [annotation]);
          const replacement = ctx.createImageData(doc.w, doc.h);
          replacement.data.set(redacted.data);
          ctx.putImageData(replacement, 0, 0);
        } else {
          ctx.setTransform(...annotation.transform);
          if (annotation.type === 'text') {
            drawText(ctx, annotation, colors);
          } else {
            ctx.globalAlpha = annotation.opacity;
            ctx.fillStyle = annotation.color;
            ctx.strokeStyle = annotation.color;
            ctx.lineWidth = annotation.thickness;
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            switch (annotation.type) {
              case 'rect':
              case 'rectFill':
                ctx.beginPath();
                if (annotation.type === 'rect' && (annotation.radius ?? 0) > 0)
                  ctx.roundRect(annotation.x, annotation.y, annotation.w, annotation.h,
                    Math.min(annotation.radius!, annotation.w / 2, annotation.h / 2));
                else ctx.rect(annotation.x, annotation.y, annotation.w, annotation.h);
                if (annotation.type === 'rectFill') ctx.fill();
                else ctx.stroke();
                break;
              case 'ellipse':
                ctx.beginPath();
                ctx.ellipse(annotation.x + annotation.w / 2, annotation.y + annotation.h / 2,
                  annotation.w / 2, annotation.h / 2, 0, 0, Math.PI * 2);
                ctx.stroke();
                break;
              case 'arrow': {
                const geometry = arrowGeometry(annotation);
                ctx.lineWidth = geometry.strokeWidth;
                polyline(ctx, geometry.points);
                ctx.stroke();
                for (const head of geometry.heads) {
                  polyline(ctx, head.points);
                  ctx.closePath();
                  ctx.fill();
                }
                break;
              }
              case 'pencil':
              case 'highlighter': {
                // autoSize is a gesture-time heuristic; its resolved width is stored.
                const points = annotation.type === 'pencil'
                  ? smoothStroke(annotation.points, annotation.smoothing) : annotation.points;
                if (!points.length) break;
                if (points.length === 1) {
                  ctx.beginPath();
                  ctx.arc(points[0].x, points[0].y, annotation.thickness / 2, 0, Math.PI * 2);
                  ctx.fill();
                } else {
                  polyline(ctx, points);
                  ctx.stroke();
                }
                break;
              }
              case 'counter':
                ctx.beginPath();
                ctx.arc(annotation.x, annotation.y, annotation.radius, 0, Math.PI * 2);
                ctx.fill();
                ctx.font = `${annotation.radius}px "Geist Variable"`;
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.direction = 'ltr';
                ctx.fillStyle = colors.light;
                ctx.fillText(String(annotation.number), annotation.x, annotation.y);
                break;
              case 'spotlight':
                ctx.globalAlpha *= annotation.dimOpacity;
                ctx.fillStyle = colors.dark;
                ctx.setTransform(1, 0, 0, 1, 0, 0);
                ctx.beginPath();
                ctx.rect(0, 0, doc.w, doc.h);
                ctx.setTransform(...annotation.transform);
                ctx.rect(annotation.x, annotation.y, annotation.w, annotation.h);
                ctx.setTransform(1, 0, 0, 1, 0, 0);
                ctx.fill('evenodd');
                break;
              case 'line':
                ctx.beginPath();
                ctx.moveTo(annotation.start.x, annotation.start.y);
                ctx.lineTo(annotation.end.x, annotation.end.y);
                ctx.stroke();
                break;
            }
          }
        }
      } finally { ctx.restore(); }
    }
  } finally { ctx.restore(); }
}
