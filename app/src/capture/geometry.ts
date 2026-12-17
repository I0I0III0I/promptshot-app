/**
 * Géométrie de la sélection, en pixels PHYSIQUES locaux à l'écran (règles validées à l'étape 0).
 * La WebView ne donne que la position du pointeur en pixels CSS ; tout le reste est entier et physique.
 *
 * C14 : les rectangles sont des intervalles semi-ouverts [x, x + w) tracés entre deux BORDS.
 * Glisser de 240 px produit 240 px (et non 241) ; le dernier pixel de l'écran colle au bord.
 */
export interface Rect { x: number; y: number; w: number; h: number }
export type Pt = [number, number];
export type Handle = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

/** Pixel physique sous le pointeur. Le +1e-3 absorbe l'arrondi des positions CSS fractionnaires (150 %). */
export function toPhys(cssX: number, cssY: number, dpr: number, w: number, h: number): Pt {
  return [
    Math.min(w - 1, Math.max(0, Math.floor(cssX * dpr + 1e-3))),
    Math.min(h - 1, Math.max(0, Math.floor(cssY * dpr + 1e-3))),
  ];
}

/**
 * Bord physique désigné par le pointeur, dans [0, W]. Le dernier pixel d'un écran (W - 1) colle au bord W :
 * le curseur ne peut jamais dépasser ce pixel, et la sélection doit pourtant pouvoir aller jusqu'au bord.
 */
export function toEdge(cssX: number, cssY: number, dpr: number, w: number, h: number): Pt {
  const [x, y] = toPhys(cssX, cssY, dpr, w, h);
  return [x >= w - 1 ? w : x, y >= h - 1 ? h : y];
}

/** Sélection entre deux bords ; au moins 1 px. Maj : carré (côté = la plus grande des deux distances). */
export function rectFrom(a: Pt, b: Pt, square = false): Rect {
  let dx = b[0] - a[0], dy = b[1] - a[1];
  if (square) {
    const s = Math.max(Math.abs(dx), Math.abs(dy));
    dx = Math.sign(dx || 1) * s; dy = Math.sign(dy || 1) * s;
  }
  const w = Math.max(1, Math.abs(dx)), h = Math.max(1, Math.abs(dy));
  return { x: dx < 0 ? a[0] + dx : a[0], y: dy < 0 ? a[1] + dy : a[1], w, h };
}

export function clamp(r: Rect, W: number, H: number): Rect {
  const w = Math.min(Math.max(1, r.w), W), h = Math.min(Math.max(1, r.h), H);
  return { x: Math.min(Math.max(0, r.x), W - w), y: Math.min(Math.max(0, r.y), H - h), w, h };
}

/** Déplacement de toute la zone (barre d'espace ou glisser à l'intérieur), bornée à l'écran. */
export function move(r: Rect, dx: number, dy: number, W: number, H: number): Rect {
  return clamp({ ...r, x: r.x + dx, y: r.y + dy }, W, H);
}

/** Redimensionnement par une poignée : le bord opposé reste fixe ; la poignée suit le bord désigné. */
export function resize(r: Rect, handle: Handle, p: Pt): Rect {
  let x0 = r.x, y0 = r.y, x1 = r.x + r.w, y1 = r.y + r.h;
  if (handle.includes('w')) x0 = p[0];
  if (handle.includes('e')) x1 = p[0];
  if (handle.includes('n')) y0 = p[1];
  if (handle.includes('s')) y1 = p[1];
  return rectFrom([x0, y0], [x1, y1]);
}

/** Flèches : 1 px, Maj : 10 px. Alt + flèches : redimensionne depuis le coin bas-droit. */
export function nudge(r: Rect, key: string, shift: boolean, alt: boolean, W: number, H: number): Rect | null {
  const d = shift ? 10 : 1;
  const v: Record<string, Pt> = { ArrowLeft: [-d, 0], ArrowRight: [d, 0], ArrowUp: [0, -d], ArrowDown: [0, d] };
  const k = v[key];
  if (!k) return null;
  if (alt) return clamp({ ...r, w: r.w + k[0], h: r.h + k[1] }, W, H);
  return move(r, k[0], k[1], W, H);
}

/** Vrai si le point physique est dans le rectangle (semi-ouvert). */
export function contains(r: Rect, p: Pt): boolean {
  return p[0] >= r.x && p[0] < r.x + r.w && p[1] >= r.y && p[1] < r.y + r.h;
}
