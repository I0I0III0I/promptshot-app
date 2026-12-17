import type { EditorDocument, SpotlightAnnotation } from './model/types';
import { redactPreview } from './privacyPreview';
import { drawAnnotation, isLocalAnnotation } from './annotationDrawing';
import { deviceScale } from './annotationStyle';
import { paintHighlighter } from './highlighterDrawing';

/** Offscreen layer factory (export passes its own; browsers use OffscreenCanvas). */
export type LayerFactory = (w: number, h: number) => { getContext(type: '2d'): unknown } | null;
const defaultLayer: LayerFactory = (w, h) => {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h) as unknown as ReturnType<LayerFactory>;
  if (typeof document !== 'undefined') { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
  return null;
};

/** Spotlight hole: corner radius and soft edge, in local pixels. */
export const SPOTLIGHT_RADIUS = 10;
export const SPOTLIGHT_FEATHER = 8;

/** Spotlights sharing one veil: from `index` to the next privacy effect (which
 * rewrites pixels and therefore ends a veil). Both renderers use this grouping. */
export function spotlightGroup(annotations: EditorDocument['annotations'], index: number): SpotlightAnnotation[] {
  const group: SpotlightAnnotation[] = [];
  for (let i = index; i < annotations.length; i++) {
    const a = annotations[i];
    if (a.type === 'blur' || a.type === 'pixelate') break;
    if (a.type === 'spotlight') group.push(a);
  }
  return group;
}

/** ONE veil for a group of spotlights: no hole is dimmed by another spotlight's veil.
 * Opacity = the strongest dimOpacity × opacity of the group; holes have rounded corners and a
 * feathered edge (destination-out with a transform-compensated blur). Without an
 * offscreen layer, falls back to hard-edged holes on the same veil. */
function drawVeil(ctx: CanvasRenderingContext2D, spots: readonly SpotlightAnnotation[], w: number, h: number, color: string, createLayer: LayerFactory): void {
  const dim = Math.max(0, Math.min(1, Math.max(...spots.map(s => s.dimOpacity * s.opacity))));
  if (dim === 0) return;
  const hole = (c: CanvasRenderingContext2D, s: SpotlightAnnotation, inset: number) => {
    const r = Math.max(0, Math.min(SPOTLIGHT_RADIUS, s.w / 2, s.h / 2));
    c.roundRect(s.x + inset, s.y + inset, Math.max(0, s.w - inset * 2), Math.max(0, s.h - inset * 2), Math.max(0, r - inset));
  };
  let layer: ReturnType<LayerFactory> = null;
  try { layer = createLayer(w, h); } catch { layer = null; }
  const l = layer?.getContext('2d') as CanvasRenderingContext2D | null | undefined;
  ctx.save();
  try {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = dim;
    if (!l) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.rect(0, 0, w, h);
      for (const s of spots) { ctx.save(); ctx.setTransform(...s.transform); hole(ctx, s, 0); ctx.restore(); }
      ctx.fill('evenodd');
      return;
    }
    l.fillStyle = color;
    l.fillRect(0, 0, w, h);
    l.globalCompositeOperation = 'destination-out';
    l.fillStyle = '#000';
    for (const s of spots) {
      l.setTransform(...s.transform);
      const k = deviceScale(l);
      l.shadowColor = '#000';
      l.shadowBlur = SPOTLIGHT_FEATHER * k;
      l.beginPath();
      // The blur extends outwards: inset by half the feather so the perceived edge
      // stays on the rectangle the user drew.
      hole(l, s, Math.min(SPOTLIGHT_FEATHER / 2, s.w / 4, s.h / 4));
      l.fill();
    }
    ctx.drawImage(layer as unknown as CanvasImageSource, 0, 0);
  } finally { ctx.restore(); }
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
 * Local annotations are painted by drawAnnotation, the painter the Konva preview
 * also uses. Spotlights between two privacy effects share ONE veil, painted at the
 * first of them (see spotlightGroup).
 */
function readReference(ctx: CanvasRenderingContext2D, w: number, h: number): ImageData | undefined {
  try { return typeof ctx.getImageData === 'function' && w > 0 && h > 0 ? ctx.getImageData(0, 0, w, h) : undefined; } catch { return undefined; }
}

export function renderComposite(
  ctx: CanvasRenderingContext2D,
  doc: EditorDocument,
  source: CanvasImageSource,
  colors: { light: string; dark: string },
  resolveSource: (ref: string) => CanvasImageSource | undefined = () => undefined,
  createLayer: LayerFactory = defaultLayer,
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
    let veiled = false;
    // Luminance de référence des surligneurs : pixels composés avant une suite de surligneurs
    // (relue dès qu'une autre annotation a modifié les pixels), pour qu'un croisement de
    // surligneurs garde le mode de son fond réel.
    let reference: ImageData | undefined;
    doc.annotations.forEach((annotation, index) => {
      if (annotation.type !== 'highlighter') reference = undefined;
      ctx.save();
      try {
        if (annotation.type === 'blur' || annotation.type === 'pixelate') {
          veiled = false;
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          const pixels = ctx.getImageData(0, 0, doc.w, doc.h);
          const redacted = redactPreview({ width: doc.w, height: doc.h, data: pixels.data }, [annotation]);
          const replacement = ctx.createImageData(doc.w, doc.h);
          replacement.data.set(redacted.data);
          ctx.putImageData(replacement, 0, 0);
        } else if (annotation.type === 'spotlight') {
          if (!veiled) drawVeil(ctx, spotlightGroup(doc.annotations, index), doc.w, doc.h, colors.dark, createLayer);
          veiled = true;
        } else if (annotation.type === 'highlighter' && (ctx.setTransform(1, 0, 0, 1, 0, 0), paintHighlighter(ctx, annotation, createLayer, () => reference ??= readReference(ctx, doc.w, doc.h)))) {
          // A13 : mélange adapté à la luminance locale, un seul passage par tracé.
        } else if (isLocalAnnotation(annotation)) {
          ctx.setTransform(...annotation.transform);
          drawAnnotation(ctx, annotation, colors);
        }
      } finally { ctx.restore(); }
    });
  } finally { ctx.restore(); }
}
