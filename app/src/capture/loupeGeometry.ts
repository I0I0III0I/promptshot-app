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

/** Rectangle CSS à éviter (HUD de capture), en px CSS. */
export interface Box { left: number; top: number; right: number; bottom: number }

const overlaps = (x: number, y: number, b: Box) => x < b.right && x + LOUPE_SIZE > b.left && y < b.bottom && y + LOUPE_H > b.top;

/**
 * Position (px CSS) du coin haut-gauche de la loupe : en bas à droite du curseur,
 * basculée à gauche / au-dessus quand elle sortirait de l'écran. C11 : si elle couvrirait
 * le HUD (`avoid`), on essaie les trois autres coins du curseur avant de garder la position.
 */
export function loupePos(cx: number, cy: number, vw: number, vh: number, avoid?: Box | null): [number, number] {
  let x = cx + LOUPE_GAP, y = cy + LOUPE_GAP;
  if (x + LOUPE_SIZE > vw) x = cx - LOUPE_GAP - LOUPE_SIZE;
  if (y + LOUPE_H > vh) y = cy - LOUPE_GAP - LOUPE_H;
  const fit = (v: number, max: number) => Math.max(0, Math.min(v, max));
  const first: [number, number] = [fit(x, vw - LOUPE_SIZE), fit(y, vh - LOUPE_H)];
  if (!avoid || !overlaps(first[0], first[1], avoid)) return [Math.max(0, x), Math.max(0, y)];
  const candidates: Array<[number, number]> = [
    [cx + LOUPE_GAP, cy - LOUPE_GAP - LOUPE_H], [cx - LOUPE_GAP - LOUPE_SIZE, cy - LOUPE_GAP - LOUPE_H],
    [cx - LOUPE_GAP - LOUPE_SIZE, cy + LOUPE_GAP], [cx + LOUPE_GAP, cy + LOUPE_GAP],
  ];
  for (const [ax, ay] of candidates) {
    if (ax < 0 || ay < 0 || ax + LOUPE_SIZE > vw || ay + LOUPE_H > vh) continue;
    if (!overlaps(ax, ay, avoid)) return [ax, ay];
  }
  return [Math.max(0, x), Math.max(0, y)];
}
