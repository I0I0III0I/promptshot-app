import type { Rect, TextAnnotation } from './model/types';

export interface TextLine { readonly text: string; readonly x: number; readonly y: number }
export interface TextLayout {
  readonly font: string;
  readonly lineHeight: number;
  readonly lines: readonly TextLine[];
  readonly clip: Rect;
}

function textFont(annotation: TextAnnotation): string {
  const family = annotation.style === 'mono' ? 'Geist Mono Variable' : annotation.fontFamily;
  return `${annotation.fontSize}px ${JSON.stringify(family)}`;
}

/** Pure local-document layout. Measure using the returned font (no DOM required).
 * Whitespace is retained; newline delimiters become line breaks, not glyphs.
 * All overflowing lines remain available: clipping never edits the source text.
 */
export function layoutText(annotation: TextAnnotation, measureText: (text: string) => number): TextLayout {
  if (annotation.style === 'banner' || annotation.style === 'speech') {
    // Reserve the silhouette's diagonal corners/tail, not just its outer bounds.
    const pad = Math.min(annotation.fontSize * 0.2, annotation.w / 8, annotation.h / 8);
    const notch = Math.min(annotation.fontSize * 0.4, annotation.w / 4, annotation.h / 4);
    const tail = annotation.style === 'speech' ? Math.min(annotation.fontSize * 0.6, annotation.w / 4, annotation.h / 4) : 0;
    const side = annotation.style === 'banner' ? notch + pad : pad;
    const inner = { x: annotation.x + side, y: annotation.y + pad, w: Math.max(0, annotation.w - side * 2), h: Math.max(0, annotation.h - pad * 2 - tail) };
    // Uniform font fitting, never Canvas maxWidth glyph distortion. The stored
    // size remains the user's maximum; source text and local family are intact.
    let size = annotation.fontSize;
    let result: TextLayout;
    for (let attempt = 0; ; attempt++) {
      result = layoutText({ ...annotation, ...inner, style: 'plain', fontSize: size }, text => measureText(text) * size / annotation.fontSize);
      const height = result.lines.length * result.lineHeight;
      if (height <= inner.h || size <= 1 || attempt >= 30) break;
      size = Math.max(1, size * Math.min(0.95, inner.h / height));
    }
    return result;
  }
  const lineHeight = annotation.fontSize * 1.2;
  const clip = { x: annotation.x, y: annotation.y, w: Math.max(0, annotation.w), h: Math.max(0, annotation.h) };
  const x = clip.x + (annotation.align === 'center' ? clip.w / 2 : annotation.align === 'right' ? clip.w : 0);
  const lines: TextLine[] = [];
  const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  let text = '';
  const emit = () => {
    lines.push({ text, x, y: clip.y + lines.length * lineHeight });
    text = '';
  };
  for (const paragraph of annotation.text.split(/\r\n|[\r\n]/u)) {
    for (const token of paragraph.match(/\s+|\S+/gu) ?? []) {
      if (text && measureText(text + token) > clip.w) emit();
      if (measureText(token) <= clip.w) {
        text += token;
      } else {
        for (const { segment } of segmenter.segment(token)) {
          if (text && measureText(text + segment) > clip.w) emit();
          text += segment;
        }
      }
    }
    emit();
  }
  return { font: textFont(annotation), lineHeight, lines, clip };
}

function backgroundInk(color: string, inks: { light: string; dark: string }): string {
  const hex = color.slice(1);
  const rgb = hex.length === 3 || hex.length === 4
    ? hex.slice(0, 3).split('').map(value => value + value).join('')
    : hex.slice(0, 6);
  const channels = [0, 2, 4].map(offset => {
    const value = parseInt(rgb.slice(offset, offset + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  const luminance = channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
  return luminance > 0.179 ? inks.dark : inks.light;
}

/** Reusable Canvas2D renderer, with no React/DOM/font-loading side effects.
 * The caller loads local fonts and applies annotation.transform before calling.
 * Presets use only the annotation color and caller-resolved design-system inks.
 * Geometry is in physical local pixels; native shadows follow Canvas2D semantics.
 * Like other immediate-mode Canvas helpers, this consumes the current path;
 * drawing state (including the caller's transform/clip/alpha) is saved/restored.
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
    // Do not inherit a previous annotation's shadow.
    ctx.shadowColor = inks.dark;
    ctx.shadowBlur = 0;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;
    const layout = layoutText(annotation, text => ctx.measureText(text).width);
    ctx.font = layout.font;
    const { x, y, w, h } = annotation;
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();

    switch (annotation.style) {
      case 'filled':
        ctx.fillRect(x, y, w, h);
        ctx.fillStyle = backgroundInk(annotation.color, inks);
        break;
      case 'banner': {
        // Label silhouette with clipped diagonal corners; stays inside the box.
        const notch = Math.min(annotation.fontSize * 0.4, w / 4, h / 4);
        ctx.beginPath();
        ctx.moveTo(x + notch, y);
        ctx.lineTo(x + w, y);
        ctx.lineTo(x + w - notch, y + h);
        ctx.lineTo(x, y + h);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = backgroundInk(annotation.color, inks);
        break;
      }
      case 'speech': {
        // A speech bubble with a bottom-left tail, wholly within local bounds.
        const tail = Math.min(annotation.fontSize * 0.6, w / 4, h / 4);
        const bottom = y + h - tail;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + w, y);
        ctx.lineTo(x + w, bottom);
        ctx.lineTo(x + tail * 2, bottom);
        ctx.lineTo(x + tail, y + h);
        ctx.lineTo(x + tail, bottom);
        ctx.lineTo(x, bottom);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = backgroundInk(annotation.color, inks);
        break;
      }
      case 'outlined':
        ctx.fillStyle = inks.light;
        break;
      case 'shadow':
        ctx.shadowBlur = annotation.fontSize * 0.2;
        ctx.shadowOffsetX = annotation.fontSize * 0.1;
        ctx.shadowOffsetY = annotation.fontSize * 0.1;
        break;
      case 'plain':
      case 'mono':
        break;
      default: {
        const unsupported: never = annotation.style;
        throw new Error(`Unsupported text style: ${unsupported}`);
      }
    }
    for (const line of layout.lines) {
      if (annotation.style === 'outlined') ctx.strokeText(line.text, line.x, line.y);
      // No maxWidth argument: wrapping/clipping, never horizontal glyph squeezing.
      ctx.fillText(line.text, line.x, line.y);
    }
  } finally {
    ctx.restore();
  }
}
