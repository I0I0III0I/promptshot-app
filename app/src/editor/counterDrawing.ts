import type { CounterAnnotation } from './model/types';

/** WCAG relative luminance after source-over composition. Transparent canvas
 * pixels use white (the neutral export matte), never the editor chrome/theme. */
export function counterInk(color: string, opacity: number, background: readonly number[] = [255, 255, 255, 255]): '#000000' | '#FFFFFF' {
  const hex = color.slice(1);
  const full = hex.length <= 4 ? [...hex].map(c => c + c).join('') : hex;
  const alpha = opacity * (full.length === 8 ? parseInt(full.slice(6, 8), 16) / 255 : 1);
  const backAlpha = (background[3] ?? 255) / 255;
  const rgb = [0, 1, 2].map(i => {
    const back = background[i] * backAlpha + 255 * (1 - backAlpha);
    const s = (parseInt(full.slice(i * 2, i * 2 + 2), 16) * alpha + back * (1 - alpha)) / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  const luminance = rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
  return (luminance + 0.05) / 0.05 >= 1.05 / (luminance + 0.05) ? '#000000' : '#FFFFFF';
}

export function drawCounter(ctx: CanvasRenderingContext2D, a: CounterAnnotation): void {
  ctx.save();
  try {
    const p = ctx.getTransform().transformPoint({ x: a.x, y: a.y });
    const background = ctx.getImageData(Math.floor(p.x), Math.floor(p.y), 1, 1).data;
    const ink = counterInk(a.color, a.opacity, [...background]);
    ctx.globalAlpha = a.opacity;
    ctx.fillStyle = a.color;
    ctx.beginPath(); ctx.arc(a.x, a.y, a.radius, 0, Math.PI * 2); ctx.fill();
    // Keep the numeral opaque: reducing its opacity defeats automatic contrast.
    ctx.globalAlpha = 1;
    ctx.font = `${a.radius}px "Geist Variable"`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.direction = 'ltr';
    ctx.fillStyle = ink;
    ctx.fillText(String(a.number), a.x, a.y);
  } finally { ctx.restore(); }
}
