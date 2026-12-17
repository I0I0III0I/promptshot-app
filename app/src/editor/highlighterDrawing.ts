import type { HighlighterAnnotation } from './model/types';
import { annotationBounds } from './annotationBounds';
import { highlighterAlpha, parseHex } from './annotationStyle';

/** Fond plus clair que ceci : surligneur « marqueur » (multiplication). Plus sombre que
 * DARK_BELOW : surligneur lumineux (écran). Entre les deux : transition continue. */
export const LIGHT_ABOVE = 0.5;
export const DARK_BELOW = 0.22;

/** A13 : mélange d'un pixel de fond (0..255) avec l'encre du surligneur, adapté à la
 * luminance LOCALE du fond (`luminance` : moyenne du voisinage, pour qu'une lettre claire
 * sur fond sombre suive le mode de son fond et reste lisible). Clair → multiplication (le texte sombre reste net, comme un
 * vrai marqueur) ; sombre → écran (la bande s'éclaire au lieu de virer au brun boueux, le
 * texte clair reste clair). `coverage` 0..1 = couverture du tracé × opacité. */
export function blendHighlighterPixel(bg: readonly [number, number, number], ink: readonly [number, number, number], coverage: number, luminance = (0.2126 * bg[0] + 0.7152 * bg[1] + 0.0722 * bg[2]) / 255): [number, number, number] {
  const t = Math.max(0, Math.min(1, (LIGHT_ABOVE - luminance) / (LIGHT_ABOVE - DARK_BELOW)));
  const s = t * t * (3 - 2 * t);
  const out: [number, number, number] = [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    const b = bg[i] / 255, c = ink[i] / 255;
    const multiply = b * c, screen = 1 - (1 - b) * (1 - c);
    const target = multiply + (screen - multiply) * s;
    out[i] = Math.round((b + (target - b) * coverage) * 255);
  }
  return out;
}

/**
 * Peint un surligneur directement dans les pixels composés (aperçu ET export passent par
 * renderComposite) : le tracé est d'abord rendu en masque opaque (UN seul passage : une
 * auto-intersection ne fonce jamais), puis mélangé pixel par pixel selon la luminance
 * locale. Retourne false si le contexte ne permet pas la lecture des pixels (repli).
 */
export function paintHighlighter(
  ctx: CanvasRenderingContext2D,
  a: HighlighterAnnotation,
  createLayer: (w: number, h: number) => { getContext(type: '2d'): unknown } | null,
  /** Pixels de référence pour la luminance (image composée AVANT les surligneurs) : un
   * surligneur qui en croise un autre garde le mode de son fond réel. Défaut : ctx. */
  reference?: () => { readonly data: Uint8ClampedArray; readonly width: number; readonly height: number } | undefined,
): boolean {
  if (!a.points.length || typeof ctx.getImageData !== 'function') return false;
  const bounds = annotationBounds(a);
  if (!bounds) return true;
  const canvas = ctx.canvas as { width?: number; height?: number } | undefined;
  const cw = canvas?.width ?? Infinity, ch = canvas?.height ?? Infinity;
  const x0 = Math.max(0, Math.floor(bounds.x) - 1), y0 = Math.max(0, Math.floor(bounds.y) - 1);
  const x1 = Math.min(cw, Math.ceil(bounds.x + bounds.w) + 1), y1 = Math.min(ch, Math.ceil(bounds.y + bounds.h) + 1);
  const w = x1 - x0, h = y1 - y0;
  if (!(w > 0 && h > 0) || !Number.isFinite(w) || !Number.isFinite(h)) return true;
  const layer = createLayer(w, h);
  const mask = layer?.getContext('2d') as CanvasRenderingContext2D | null | undefined;
  if (!mask || typeof mask.getImageData !== 'function') return false;
  mask.setTransform(1, 0, 0, 1, -x0, -y0);
  mask.transform(...a.transform);
  mask.fillStyle = '#fff'; mask.strokeStyle = '#fff';
  mask.lineWidth = a.thickness; mask.lineCap = 'butt'; mask.lineJoin = 'round';
  mask.beginPath();
  if (a.points.length === 1) {
    const p = a.points[0];
    mask.rect(p.x - a.thickness / 4, p.y - a.thickness / 2, a.thickness / 2, a.thickness);
    mask.fill();
  } else {
    mask.moveTo(a.points[0].x, a.points[0].y);
    for (let i = 1; i < a.points.length; i++) mask.lineTo(a.points[i].x, a.points[i].y);
    mask.stroke();
  }
  const coverage = mask.getImageData(0, 0, w, h).data;
  const pixels = ctx.getImageData(x0, y0, w, h);
  const data = pixels.data;
  // Luminance moyenne du voisinage (fenêtre ~ épaisseur du trait), par table de sommes :
  // le mode suit le FOND (sombre ou clair), pas chaque glyphe.
  const radius = Math.max(6, Math.round(a.thickness * Math.sqrt(Math.abs(a.transform[0] * a.transform[3] - a.transform[1] * a.transform[2]))));
  const ex0 = Math.max(0, x0 - radius), ey0 = Math.max(0, y0 - radius);
  const ex1 = Math.min(cw === Infinity ? x1 + radius : cw, x1 + radius), ey1 = Math.min(ch === Infinity ? y1 + radius : ch, y1 + radius);
  const ew = ex1 - ex0, eh = ey1 - ey0;
  const held = reference?.();
  const around = held ? crop(held, ex0, ey0, ew, eh) : ctx.getImageData(ex0, ey0, ew, eh).data;
  const sat = new Float64Array((ew + 1) * (eh + 1));
  for (let y = 0; y < eh; y++) {
    let row = 0;
    for (let x = 0; x < ew; x++) {
      const j = (y * ew + x) * 4;
      row += around[j + 3] ? (0.2126 * around[j] + 0.7152 * around[j + 1] + 0.0722 * around[j + 2]) / 255 : 0.5;
      sat[(y + 1) * (ew + 1) + x + 1] = sat[y * (ew + 1) + x + 1] + row;
    }
  }
  const mean = (x: number, y: number) => {
    const ax = Math.max(0, x - ex0 - radius), ay = Math.max(0, y - ey0 - radius);
    const bx = Math.min(ew, x - ex0 + radius + 1), by = Math.min(eh, y - ey0 + radius + 1);
    const n = (bx - ax) * (by - ay);
    return n > 0 ? (sat[by * (ew + 1) + bx] - sat[ay * (ew + 1) + bx] - sat[by * (ew + 1) + ax] + sat[ay * (ew + 1) + ax]) / n : 0.5;
  };
  const [r, g, b] = parseHex(a.color);
  const ink = [r, g, b] as const;
  const alpha = highlighterAlpha(a.opacity) * (ctx.globalAlpha ?? 1);
  for (let i = 0; i < data.length; i += 4) {
    const k = coverage[i + 3] / 255 * alpha;
    const px = x0 + (i / 4) % w, py = y0 + Math.floor(i / 4 / w);
    if (k <= 0) continue;
    const under = data[i + 3];
    if (under === 0) { data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = Math.round(k * 255); continue; }
    if (under < 255) data[i + 3] = Math.round(under + k * (255 - under));
    const [nr, ng, nb] = blendHighlighterPixel([data[i], data[i + 1], data[i + 2]], ink, k, mean(px, py));
    data[i] = nr; data[i + 1] = ng; data[i + 2] = nb;
  }
  ctx.putImageData(pixels, x0, y0);
  return true;
}

function crop(source: { readonly data: Uint8ClampedArray; readonly width: number; readonly height: number }, x: number, y: number, w: number, h: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(w * h * 4);
  for (let row = 0; row < h; row++) {
    const sy = y + row; if (sy < 0 || sy >= source.height) continue;
    const from = Math.max(0, x), to = Math.min(source.width, x + w);
    if (to > from) out.set(source.data.subarray((sy * source.width + from) * 4, (sy * source.width + to) * 4), (row * w + from - x) * 4);
  }
  return out;
}
