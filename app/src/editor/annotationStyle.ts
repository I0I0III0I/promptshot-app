import type { Annotation } from './model/types';

/** Shared premium paint rules, used by BOTH the Konva preview and the PNG export.
 * Every rule here is pure or acts on a native Canvas2D context only: the preview
 * calls the same functions inside Konva sceneFuncs, so what is seen is what is exported.
 */

/** Parse #rgb, #rgba, #rrggbb or #rrggbbaa to 0..255 channels (alpha 0..1). */
export function parseHex(color: string): [number, number, number, number] {
  const hex = color.slice(1);
  const full = hex.length <= 4 ? [...hex].map(c => c + c).join('') : hex;
  const v = (i: number) => parseInt(full.slice(i, i + 2), 16);
  const rgb: [number, number, number, number] = [v(0), v(2), v(4), full.length === 8 ? v(6) / 255 : 1];
  return rgb.every(Number.isFinite) ? rgb : [0, 0, 0, 1];
}

/** WCAG relative luminance of an sRGB color (alpha ignored). */
export function relativeLuminance(color: string): number {
  const [r, g, b] = parseHex(color).map((value, i) => {
    if (i === 3) return value;
    const s = value / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return r * 0.2126 + g * 0.7152 + b * 0.0722;
}

/** Saturated colors (red, orange, blue, violet, pink, teal) keep a WHITE ink up to this
 * luminance, as on CleanShot-style labels; only light ones (yellow, lime, cyan) take a
 * dark ink. The legacy 0.179 WCAG midpoint put black on red and blue. */
export const LIGHT_COLOR_LUMINANCE = 0.45;
/** Neutral (low-chroma) colors keep the exact WCAG crossover: black on light grays. */
export const NEUTRAL_LUMINANCE = 0.179;
export function chroma(color: string): number {
  const [r, g, b] = parseHex(color);
  return (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
}
export function isLightColor(color: string): boolean {
  return relativeLuminance(color) > (chroma(color) < 0.25 ? NEUTRAL_LUMINANCE : LIGHT_COLOR_LUMINANCE);
}
export function isDarkColor(color: string): boolean { return relativeLuminance(color) < 0.03; }

/** THE single ink rule for anything written on a colored fill (counters, text boxes). */
export function inkOn(color: string, inks: { light: string; dark: string }): string {
  return isLightColor(color) ? inks.dark : inks.light;
}

/** Uniform scale of the current transform (device pixels per local pixel).
 * Canvas shadows ignore the transform: they must be scaled by hand so that the
 * zoomed preview and the 1:1 export carry the same shadow in document pixels. */
export function deviceScale(ctx: CanvasRenderingContext2D): number {
  const getTransform = (ctx as { getTransform?: () => DOMMatrix }).getTransform;
  if (typeof getTransform !== 'function') return 1;
  const m = getTransform.call(ctx) as DOMMatrix | undefined;
  if (!m || typeof m !== 'object') return 1;
  const det = Math.abs(m.a * m.d - m.b * m.c);
  return Number.isFinite(det) && det > 0 ? Math.sqrt(det) : 1;
}

/** Annotation types drawing a soft drop shadow when `shadow` is absent. */
const SHADOW_BY_DEFAULT = new Set<Annotation['type']>(['rect', 'rectFill', 'ellipse', 'line', 'arrow', 'pencil', 'counter', 'text']);
/** Absent = premium default (on for shapes, strokes, counters and text). Highlighter,
 * spotlight and privacy never cast a shadow. */
export function hasShadow(a: Annotation): boolean {
  if (!SHADOW_BY_DEFAULT.has(a.type)) return false;
  return (a as { shadow?: boolean }).shadow ?? true;
}

export interface SoftShadow { readonly blur: number; readonly offsetY: number; readonly color: string }
/** Soft shadow in LOCAL pixels for a mark of characteristic size `size` (stroke width,
 * or a fraction of a font/badge size). Grows slower than the mark, bounded both ways.
 * Very dark inks get a faint light halo instead, so black stays visible on black. */
export function softShadow(size: number, color: string): SoftShadow {
  const s = Math.max(0, Number.isFinite(size) ? size : 0);
  const blur = Math.min(18, Math.max(4, 3 + s * 1.1));
  const offsetY = Math.min(5, Math.max(1, 0.8 + s * 0.28));
  return isDarkColor(color)
    ? { blur: blur * 0.8, offsetY: 0, color: 'rgba(255,255,255,0.30)' }
    : { blur, offsetY, color: 'rgba(0,0,0,0.34)' };
}

/** Apply a local-pixel shadow to the context, compensating the current transform. */
export function applyShadow(ctx: CanvasRenderingContext2D, shadow: SoftShadow | null): void {
  if (!shadow) { clearShadow(ctx); return; }
  const k = deviceScale(ctx);
  ctx.shadowColor = shadow.color;
  ctx.shadowBlur = shadow.blur * k;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = shadow.offsetY * k;
}
export function clearShadow(ctx: CanvasRenderingContext2D): void {
  ctx.shadowColor = 'rgba(0,0,0,0)';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 0;
}

/** Highlighter: multiply blending (text stays crisp, crossings of ONE stroke never
 * darken) at an intensity derived from the stored opacity (legacy default 0.35 → 0.7). */
export function highlighterAlpha(opacity: number): number {
  return Math.max(0, Math.min(1, opacity * 2));
}
