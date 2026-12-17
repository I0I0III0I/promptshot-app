/** Calculs d'affichage de l'éditeur (purs, testés) : zoom d'ajustement, matrices <-> attributs Konva. */
import type { Matrix } from './model/types';

/** Zoom « ajusté » : l'image entière tient dans la zone avec une marge, sans dépasser 100 %. */
export function fitZoom(imgW: number, imgH: number, viewW: number, viewH: number, margin = 48): number {
  const z = Math.min((viewW - 2 * margin) / imgW, (viewH - 2 * margin) / imgH, 1);
  return Math.max(z, 0.05);
}

/** Paliers du zoom (boutons + / −). */
export const ZOOM_STEPS = [0.1, 0.25, 0.33, 0.5, 0.67, 0.75, 1, 1.5, 2, 3, 4];
export function nextZoom(z: number, dir: 1 | -1): number {
  if (dir > 0) return ZOOM_STEPS.find((s) => s > z + 1e-6) ?? ZOOM_STEPS[ZOOM_STEPS.length - 1];
  return [...ZOOM_STEPS].reverse().find((s) => s < z - 1e-6) ?? ZOOM_STEPS[0];
}

export interface NodeAttrs { x: number; y: number; rotation: number; scaleX: number; scaleY: number; skewX: number; skewY: number }

/**
 * Décomposition d'une matrice affine [a,b,c,d,e,f] en attributs de nœud Konva (même algorithme que
 * Konva.Transform.decompose) : le nœud rendu porte exactement la transformation de l'annotation.
 */
export function decompose(m: Matrix): NodeAttrs {
  const [a, b, c, d, e, f] = m;
  const delta = a * d - b * c;
  const r: NodeAttrs = { x: e, y: f, rotation: 0, scaleX: 0, scaleY: 0, skewX: 0, skewY: 0 };
  if (a !== 0 || b !== 0) {
    const rr = Math.sqrt(a * a + b * b);
    r.rotation = b > 0 ? Math.acos(a / rr) : -Math.acos(a / rr);
    r.scaleX = rr; r.scaleY = delta / rr;
    r.skewX = (a * c + b * d) / delta; r.skewY = 0;
  } else if (c !== 0 || d !== 0) {
    const s = Math.sqrt(c * c + d * d);
    r.rotation = Math.PI / 2 - (d > 0 ? Math.acos(-c / s) : -Math.acos(c / s));
    r.scaleX = delta / s; r.scaleY = s;
    r.skewX = 0; r.skewY = (a * c + b * d) / delta;
  }
  r.rotation = (r.rotation * 180) / Math.PI;
  return r;
}

/** Recompose (contrôle des tests) : matrice du nœud Konva à partir de ses attributs. */
export function compose(n: NodeAttrs): Matrix {
  const rad = (n.rotation * Math.PI) / 180;
  const cos = Math.cos(rad), sin = Math.sin(rad);
  // Konva : translate · rotate · skew · scale
  const R = [cos, sin, -sin, cos];
  const K = [1, n.skewY, n.skewX, 1];
  const S = [n.scaleX, 0, 0, n.scaleY];
  const mul = (p: number[], q: number[]) => [p[0] * q[0] + p[2] * q[1], p[1] * q[0] + p[3] * q[1], p[0] * q[2] + p[2] * q[3], p[1] * q[2] + p[3] * q[3]];
  const [a, b, c, d] = mul(mul(R, K), S);
  return [a, b, c, d, n.x, n.y];
}

/** Translation ajoutée à une matrice (déplacement d'une annotation, en pixels du document). */
export function translate(m: Matrix, dx: number, dy: number): Matrix {
  return [m[0], m[1], m[2], m[3], m[4] + dx, m[5] + dy];
}

/** Rectangle normalisé à partir de deux coins (tracé dans n'importe quel sens). */
export function rectFrom(x0: number, y0: number, x1: number, y1: number) {
  return { x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0), h: Math.abs(y1 - y0) };
}
