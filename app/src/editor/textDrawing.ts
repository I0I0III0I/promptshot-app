import type { Point, Rect, TextAnnotation } from './model/types';
import { applyShadow, clearShadow, deviceScale, hasShadow, inkOn, isDarkColor, isLightColor, relativeLuminance, softShadow } from './annotationStyle';

export interface TextLine { readonly text: string; readonly x: number; readonly y: number }
export interface TextLayout {
  readonly font: string;
  readonly lineHeight: number;
  readonly lines: readonly TextLine[];
  /** Glyph clip (the annotation box, or the fitted background box for box styles). */
  readonly clip: Rect;
  /** Box styles only: background box fitted to the text (never larger than the annotation). */
  readonly box?: Rect;
  /** Font size actually used (box styles shrink to fit; never above the stored size). */
  readonly fontSize: number;
}

/** Text weight of every preset (design system .ann-text: 600). */
export const TEXT_WEIGHT = 600;
const BOX_STYLES = new Set<TextAnnotation['style']>(['filled', 'banner', 'speech']);
export function isBoxStyle(style: TextAnnotation['style']): boolean { return BOX_STYLES.has(style); }

/** Police CSS d'une annotation texte : UNIQUE source pour la mesure du cadre (éditeur),
 * la zone de saisie HTML et le rendu canevas (aperçu et export). Graisse 600 comprise. */
export function textFont(annotation: Pick<TextAnnotation, 'style' | 'fontFamily' | 'fontSize'>, size = annotation.fontSize): string {
  const family = annotation.style === 'mono' ? 'Geist Mono Variable' : annotation.fontFamily;
  return `${TEXT_WEIGHT} ${size}px ${JSON.stringify(family)}`;
}

/** Box metrics, proportional to the font (design system: 5/9 px padding, 6 px radius
 * at 14 px). Banner is a pill; speech keeps room for its tail below the box. */
export function textBoxMetrics(style: TextAnnotation['style'], fontSize: number): { padX: number; padY: number; radius: number; tail: number } {
  const padY = fontSize * 0.34, padX = fontSize * (style === 'banner' ? 0.78 : 0.62);
  return { padX, padY, radius: style === 'banner' ? Infinity : fontSize * (style === 'speech' ? 0.55 : 0.42), tail: style === 'speech' ? fontSize * 0.55 : 0 };
}

function wrap(annotation: TextAnnotation, measureText: (text: string) => number, width: number, origin: Point, lineHeight: number, top: number): TextLine[] {
  const x = origin.x + (annotation.align === 'center' ? width / 2 : annotation.align === 'right' ? width : 0);
  const lines: TextLine[] = [];
  const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  let text = '';
  const emit = () => {
    lines.push({ text, x, y: origin.y + top + lines.length * lineHeight });
    text = '';
  };
  for (const paragraph of annotation.text.split(/\r\n|[\r\n]/u)) {
    for (const token of paragraph.match(/\s+|\S+/gu) ?? []) {
      if (text && measureText(text + token) > width) emit();
      if (measureText(token) <= width) {
        text += token;
      } else {
        for (const { segment } of segmenter.segment(token)) {
          if (text && measureText(text + segment) > width) emit();
          text += segment;
        }
      }
    }
    emit();
  }
  return lines;
}

/** Pure local-document layout. Measure using the returned font (no DOM required).
 * Whitespace is retained; newline delimiters become line breaks, not glyphs.
 * All overflowing lines remain available: clipping never edits the source text.
 * Box styles (filled, banner, speech) wrap inside proportional padding, shrink the
 * font uniformly if needed, and return a background box FITTED to the text,
 * anchored on the annotation's top edge and horizontal alignment.
 */
export function layoutText(annotation: TextAnnotation, measureText: (text: string) => number): TextLayout {
  if (!isBoxStyle(annotation.style)) {
    const lineHeight = annotation.fontSize * 1.2;
    const clip = { x: annotation.x, y: annotation.y, w: Math.max(0, annotation.w), h: Math.max(0, annotation.h) };
    return { font: textFont(annotation), lineHeight, lines: wrap(annotation, measureText, clip.w, clip, lineHeight, 0), clip, fontSize: annotation.fontSize };
  }
  const w = Math.max(0, annotation.w), h = Math.max(0, annotation.h);
  let size = annotation.fontSize;
  for (let attempt = 0; ; attempt++) {
    const m = textBoxMetrics(annotation.style, size);
    const padX = Math.min(m.padX, w / 4), padY = Math.min(m.padY, h / 4), tail = Math.min(m.tail, h / 4);
    const innerW = Math.max(0, w - padX * 2), innerH = Math.max(0, h - padY * 2 - tail);
    const lineHeight = size * 1.2;
    // Measurements are made with the stored size: scale them uniformly.
    const measure = (text: string) => measureText(text) * size / annotation.fontSize;
    const lines = wrap(annotation, measure, innerW, { x: 0, y: 0 }, lineHeight, 0);
    const contentH = lines.length * lineHeight;
    if (contentH <= innerH || size <= 1 || attempt >= 30) {
      const contentW = Math.min(innerW, Math.max(0, ...lines.map(l => measure(l.text.replace(/\s+$/u, '')))));
      const boxW = Math.min(w, contentW + padX * 2), boxH = Math.min(h - tail, contentH + padY * 2);
      const bx = annotation.x + (annotation.align === 'center' ? (w - boxW) / 2 : annotation.align === 'right' ? w - boxW : 0);
      const by = annotation.y;
      const box = { x: bx, y: by, w: boxW, h: Math.max(0, boxH) };
      const ax = annotation.align === 'center' ? bx + boxW / 2 : annotation.align === 'right' ? bx + boxW - padX : bx + padX;
      // Half-leading on top so the glyphs sit optically centred in the box.
      const top = by + padY + (lineHeight - size) / 2;
      return {
        font: textFont(annotation, size), lineHeight, fontSize: size, box,
        lines: lines.map((l, i) => ({ text: l.text, x: ax, y: top + i * lineHeight })),
        clip: box,
      };
    }
    size = Math.max(1, size * Math.min(0.95, innerH / contentH));
  }
}

/** Natural size of a text annotation at its stored font size, wrapping only at
 * `maxWidth` (default: unbounded) — for an editor that fits the frame to the text. */
export function fitTextBox(annotation: TextAnnotation, measureText: (text: string) => number, maxWidth = Infinity): { w: number; h: number } {
  const box = isBoxStyle(annotation.style);
  const m = box ? textBoxMetrics(annotation.style, annotation.fontSize) : { padX: annotation.fontSize * 0.1, padY: 0, tail: 0 };
  const lines = wrap(annotation, measureText, Math.max(0, maxWidth - m.padX * 2), { x: 0, y: 0 }, 1, 0);
  const contentW = Math.max(0, ...lines.map(l => measureText(l.text.replace(/\s+$/u, ''))));
  return { w: Math.ceil(contentW + m.padX * 2), h: Math.ceil(lines.length * annotation.fontSize * 1.2 + m.padY * 2 + m.tail) };
}

/** Background silhouette of a box style, as ONE path (one fill, one shadow). The speech
 * bubble is ONE closed contour whose bottom edge detours through the tail (A5): no seam
 * between two overlapping sub-paths. */
function boxPath(ctx: CanvasRenderingContext2D, style: TextAnnotation['style'], box: Rect, fontSize: number): void {
  const m = textBoxMetrics(style, fontSize);
  const r = Math.max(0, Math.min(m.radius, box.w / 2, box.h / 2));
  ctx.beginPath();
  if (style !== 'speech' || !(box.w > 0 && box.h > 0)) {
    ctx.roundRect(box.x, box.y, box.w, box.h, r);
    return;
  }
  const { x, y, w, h } = box, bottom = y + h, tail = m.tail;
  const a = Math.min(x + r + fontSize * 0.15, x + w / 2), b = Math.min(a + fontSize * 0.75, x + w - r);
  const tip = { x: a - fontSize * 0.12, y: bottom + tail };
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, bottom, r);
  ctx.arcTo(x + w, bottom, x, bottom, r);
  ctx.lineTo(Math.max(b, a), bottom);
  ctx.quadraticCurveTo(a + fontSize * 0.45, bottom + tail * 0.75, tip.x, tip.y);
  ctx.quadraticCurveTo(a + fontSize * 0.02, bottom + tail * 0.55, a, bottom);
  ctx.arcTo(x, bottom, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** A7 : halo de lisibilité du style « ombre », adapté à la luminance de l'encre.
 * Encre claire → contour sombre dense ; encre moyenne → contour discret ; encre très
 * sombre → contour clair. Largeur et flou en pixels locaux (le flou est compensé par l'appelant). */
export function shadowContour(color: string, fontSize: number): { color: string; width: number; blur: number; alpha: number } {
  const width = Math.max(1.5, fontSize * 0.11), blur = Math.max(1, fontSize * 0.05);
  if (isDarkColor(color)) return { color: 'rgba(255,255,255,0.5)', width, blur, alpha: 0.5 };
  const luminance = relativeLuminance(color);
  const alpha = Math.round(Math.min(0.75, Math.max(0.15, 0.15 + (luminance - 0.2) * 0.9)) * 100) / 100;
  return { color: `rgba(0,0,0,${alpha})`, width, blur, alpha };
}

/** A7 : contour de lisibilité du style simple : sombre sous une encre claire, clair sous
 * une encre très sombre, aucun pour une encre moyenne (l'ombre douce suffit). */
export function legibilityRing(color: string, fontSize: number): { color: string; width: number } | null {
  const width = Math.max(1.25, fontSize * 0.085);
  if (isDarkColor(color)) return { color: 'rgba(255,255,255,0.5)', width };
  const luminance = relativeLuminance(color);
  if (luminance < 0.45) return null;
  const alpha = Math.round(Math.min(0.5, 0.28 + (luminance - 0.45) * 0.45) * 100) / 100;
  return { color: `rgba(0,0,0,${alpha})`, width };
}

/** Reusable Canvas2D renderer shared by the Konva preview and the export, with no
 * React/DOM/font-loading side effects. The caller loads local fonts and applies
 * annotation.transform before calling. Presets use only the annotation color and
 * caller-resolved design-system inks. Shadows/halos are given in local pixels and
 * compensated for the current transform. Consumes the current path; drawing state
 * (including the caller's transform/clip/alpha) is saved/restored.
 *  - filled / banner / speech: fitted rounded box (speech: with tail), soft shadow,
 *    ink from the shared inkOn rule (white on saturated colors).
 *  - outlined: round-joined contrasting outline drawn BEHIND the colored glyphs.
 *  - shadow: soft drop shadow (a light glow for very dark text).
 *  - plain / mono: discreet legibility halo.
 */
export function drawText(
  ctx: CanvasRenderingContext2D,
  annotation: TextAnnotation,
  inks: { light: string; dark: string },
): void {
  ctx.save();
  try {
    ctx.font = textFont(annotation);
    ctx.textAlign = annotation.align;
    ctx.textBaseline = 'top';
    ctx.direction = 'ltr';
    ctx.globalAlpha *= annotation.opacity;
    ctx.fillStyle = annotation.color;
    ctx.strokeStyle = annotation.color;
    ctx.lineWidth = annotation.thickness;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    // Do not inherit a previous annotation's shadow.
    clearShadow(ctx);
    const layout = layoutText(annotation, text => ctx.measureText(text).width);
    ctx.font = layout.font;
    const size = layout.fontSize;
    const light = isLightColor(annotation.color), dark = isDarkColor(annotation.color);
    const halo = (alpha: number, blur: number, offsetY = 0) => {
      const k = deviceScale(ctx);
      ctx.shadowColor = dark ? `rgba(255,255,255,${alpha})` : `rgba(0,0,0,${light ? alpha : alpha * 0.8})`;
      ctx.shadowBlur = blur * k;
      ctx.shadowOffsetY = offsetY * k;
    };
    if (layout.box) {
      if (hasShadow(annotation)) applyShadow(ctx, softShadow(size * 0.2, annotation.color));
      boxPath(ctx, annotation.style, layout.box, size);
      ctx.fill();
      clearShadow(ctx);
      ctx.fillStyle = inkOn(annotation.color, inks);
      const { x, y, w, h } = layout.box;
      ctx.beginPath();
      ctx.rect(x, y, w, h);
      ctx.clip();
    } else {
      // Room for the outline/halo around the glyphs, but never the whole canvas.
      // Never truncate text vertically: the clip covers every laid-out line.
      const margin = size * 0.6;
      const { x, y, w } = annotation;
      const h = Math.max(annotation.h, layout.lines.length * layout.lineHeight);
      ctx.beginPath();
      ctx.rect(x - margin, y - margin, w + margin * 2, h + margin * 2);
      ctx.clip();
    }
    switch (annotation.style) {
      case 'outlined': {
        ctx.strokeStyle = inkOn(annotation.color, inks);
        ctx.lineWidth = Math.max(2, size * 0.16);
        if (hasShadow(annotation)) applyShadow(ctx, softShadow(size * 0.12, ctx.strokeStyle));
        for (const line of layout.lines) ctx.strokeText(line.text, line.x, line.y);
        clearShadow(ctx);
        break;
      }
      case 'shadow': {
        // A7 : une ombre seule ne dessine pas le bord d'une encre claire (lime, jaune, blanc)
        // sur une capture claire. Un halo serré, d'autant plus dense que l'encre est claire
        // (clair derrière une encre très sombre), précède l'ombre douce ; même tracé à l'aperçu
        // et à l'export (drawText est partagé).
        const contour = shadowContour(annotation.color, size);
        const k = deviceScale(ctx);
        // Petit texte : contour net (sans flou) et ombre resserrée, sinon le halo gris
        // déborde et salit les lettres (A7).
        const small = size < 28;
        ctx.strokeStyle = contour.color;
        ctx.lineWidth = contour.width;
        ctx.shadowColor = contour.color;
        ctx.shadowBlur = small ? 0 : contour.blur * k;
        ctx.shadowOffsetY = 0;
        for (const line of layout.lines) ctx.strokeText(line.text, line.x, line.y);
        if (small) halo(0.42, Math.max(1.5, size * 0.16), dark ? 0 : Math.max(0.75, size * 0.06));
        else halo(0.55, Math.max(3, size * 0.3), dark ? 0 : Math.max(1, size * 0.07));
        break;
      }
      case 'plain':
      case 'mono':
        // Legibility halo (switchable with the annotation shadow); stronger behind light
        // text, which would otherwise vanish on a light capture.
        if (hasShadow(annotation)) {
          // A7 : halo de lisibilité adapté à la luminance de l'encre. Encre claire (blanc,
          // jaune, lime) ou très sombre : fin contour net de contraste (lisible sur une
          // capture de même luminance), puis une ombre douce discrète. Encre moyenne : ombre seule.
          const ring = legibilityRing(annotation.color, size);
          if (ring) {
            const k = deviceScale(ctx);
            ctx.strokeStyle = ring.color;
            ctx.lineWidth = ring.width;
            ctx.shadowColor = ring.color;
            ctx.shadowBlur = 0.6 * k;
            ctx.shadowOffsetY = 0;
            for (const line of layout.lines) ctx.strokeText(line.text, line.x, line.y);
          }
          halo(light ? 0.45 : 0.38, Math.max(2, size * (light ? 0.1 : 0.14)));
        }
        break;
      case 'filled':
      case 'banner':
      case 'speech':
        break;
      default: {
        const unsupported: never = annotation.style;
        throw new Error(`Unsupported text style: ${unsupported}`);
      }
    }
    // No maxWidth argument: wrapping/clipping, never horizontal glyph squeezing.
    for (const line of layout.lines) ctx.fillText(line.text, line.x, line.y);
  } finally {
    ctx.restore();
  }
}
