import type { CounterAnnotation } from './model/types';
import { applyShadow, clearShadow, hasShadow, isLightColor, parseHex, softShadow } from './annotationStyle';

/** Above this effective badge alpha the backdrop is ignored: the numeral ink depends
 * on the badge color only, so the editor preview and the export always agree. */
const OPAQUE_ENOUGH = 0.75;

/** THE numeral ink rule (shared by preview and export, same threshold as text boxes):
 * white on saturated colors (red, orange, blue, violet, pink), black on light ones
 * (yellow, lime, cyan, white). Only a translucent badge (alpha < 0.75) is composed
 * over the actual backdrop; transparent backdrop pixels use the white export matte. */
export function counterInk(color: string, opacity: number, background: readonly number[] = [255, 255, 255, 255]): '#000000' | '#FFFFFF' {
  const [r, g, b, a] = parseHex(color);
  const alpha = Math.max(0, Math.min(1, opacity)) * a;
  if (alpha >= OPAQUE_ENOUGH) return isLightColor(color) ? '#000000' : '#FFFFFF';
  const backAlpha = (background[3] ?? 255) / 255;
  const mix = [r, g, b].map((c, i) => {
    const back = background[i] * backAlpha + 255 * (1 - backAlpha);
    return Math.round(c * alpha + back * (1 - alpha));
  });
  const hex = '#' + mix.map(v => v.toString(16).padStart(2, '0')).join('');
  return isLightColor(hex) ? '#000000' : '#FFFFFF';
}

/** Numeral size: the badge radius for one digit, smaller for 2 and 3+ digits. */
export function counterFontSize(radius: number, value: number): number {
  const digits = String(value).length;
  return radius * (digits <= 1 ? 1.02 : digits === 2 ? 0.9 : 0.72);
}

/** Premium badge (design system .ann-counter): semibold numeral, soft drop shadow and a
 * thin ring (white on colored badges, faint dark on light ones) so a white badge stays
 * visible on white. Drawn in the annotation's local frame; state is restored. */
export function drawCounter(ctx: CanvasRenderingContext2D, a: CounterAnnotation): void {
  ctx.save();
  try {
    let background: readonly number[] = [255, 255, 255, 255];
    const [, , , colorAlpha] = parseHex(a.color);
    if (a.opacity * colorAlpha < OPAQUE_ENOUGH) {
      try {
        const p = ctx.getTransform().transformPoint({ x: a.x, y: a.y });
        background = [...ctx.getImageData(Math.floor(p.x), Math.floor(p.y), 1, 1).data];
      } catch { /* backdrop unreadable (e.g. tainted): neutral matte */ }
    }
    const ink = counterInk(a.color, a.opacity, background);
    const inherited = ctx.globalAlpha;
    ctx.globalAlpha = inherited * a.opacity;
    clearShadow(ctx);
    if (hasShadow(a)) applyShadow(ctx, { ...softShadow(a.radius * 0.35, '#808080'), color: 'rgba(0,0,0,0.35)' });
    ctx.fillStyle = a.color;
    ctx.beginPath(); ctx.arc(a.x, a.y, a.radius, 0, Math.PI * 2); ctx.fill();
    clearShadow(ctx);
    // Ring, inside the edge.
    const ring = Math.min(3, Math.max(1, a.radius * 0.1));
    ctx.lineWidth = ring;
    ctx.strokeStyle = isLightColor(a.color) ? 'rgba(0,0,0,0.16)' : 'rgba(255,255,255,0.9)';
    ctx.beginPath(); ctx.arc(a.x, a.y, Math.max(0, a.radius - ring / 2), 0, Math.PI * 2); ctx.stroke();
    // Keep the numeral opaque: reducing its opacity defeats the contrast rule.
    ctx.globalAlpha = inherited;
    const size = counterFontSize(a.radius, a.number);
    ctx.font = `600 ${size}px "Geist Variable"`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.direction = 'ltr';
    ctx.fillStyle = ink;
    // Optical centring: lining digits sit slightly above the em-box middle.
    ctx.fillText(String(a.number), a.x, a.y + size * 0.04);
  } finally { ctx.restore(); }
}
