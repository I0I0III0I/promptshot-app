/** Loupe du design « Zone + loupe » : grille 11 × 11, cases de 12 px, à 26 px du curseur. */
export const LOUPE_N = 11;
export const LOUPE_CELL = 12;
export const LOUPE_SIZE = LOUPE_N * LOUPE_CELL; // 132 px
export const LOUPE_GAP = 26;
/** Hauteur totale : grille + écart 6 + barre d'infos 22 (design). */
export const LOUPE_H = LOUPE_SIZE + 6 + 22;

/** 0xRRGGBB -> « RRGGBB » ; null hors écran. */
export function hex(c: number | undefined): string | null {
  if (c === undefined || c < 0) return null;
  return c.toString(16).toUpperCase().padStart(6, '0');
}

/**
 * Position (px CSS) du coin haut-gauche de la loupe : en bas à droite du curseur,
 * basculée à gauche / au-dessus quand elle sortirait de l'écran.
 */
export function loupePos(cx: number, cy: number, vw: number, vh: number): [number, number] {
  let x = cx + LOUPE_GAP, y = cy + LOUPE_GAP;
  if (x + LOUPE_SIZE > vw) x = cx - LOUPE_GAP - LOUPE_SIZE;
  if (y + LOUPE_H > vh) y = cy - LOUPE_GAP - LOUPE_H;
  return [Math.max(0, x), Math.max(0, y)];
}
