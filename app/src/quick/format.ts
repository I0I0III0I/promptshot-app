/** Textes de la carte d'accès rapide (design : « 1920 × 1080 · PNG · 412 Ko », « il y a 4 min »). */

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} o`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} Ko`;
  return `${(n / (1024 * 1024)).toFixed(1).replace('.', ',')} Mo`;
}

export function formatAgo(atMs: number, nowMs: number): string {
  const s = Math.max(0, Math.round((nowMs - atMs) / 1000));
  if (s < 60) return 'à l’instant';
  const m = Math.floor(s / 60);
  if (m < 60) return `il y a ${m} min`;
  return `il y a ${Math.floor(m / 60)} h`;
}

export function formatMeta(w: number, h: number, bytes: number): string {
  return `${w} × ${h} · PNG · ${formatBytes(bytes)}`;
}

/** Tailles de carte (réglage « Taille ») : largeur en px CSS ; moyenne = design (272 px, vignette 160 px). */
export const CARD_WIDTH = { small: 224, medium: 272, large: 336 } as const;
export type CardSize = keyof typeof CARD_WIDTH;
export const thumbHeight = (size: CardSize) => Math.round((CARD_WIDTH[size] * 160) / 272);
