import { arrowGeometry } from './arrowGeometry';
import { transformPoint as apply } from './model/ops';
import type { Annotation, Point, Rect } from './model/types';
import { pencilOutline } from './strokeGeometry';

/**
 * Boîte géométrique fiable d'une annotation, en coordonnées du document : la géométrie
 * dessinée (points, contour, pointes, épaisseur du trait) passée par la transformation
 * de l'annotation. Indépendante de Konva (getClientRect ignore l'épaisseur des formes
 * dessinées par sceneFunc et vaut 0 × 0 pour flèches, lignes, crayon et surligneur).
 * Utilisée par la sélection au lasso ET par le magnétisme (E6).
 */
export function annotationBounds(a: Annotation): Rect | null {
  let points: Point[] = [];
  let pad = 0;
  switch (a.type) {
    case 'arrow':
    case 'line': {
      const g = arrowGeometry(a);
      points = [...g.points, ...g.outline, ...g.heads.flatMap(h => h.points), ...g.strokes.flat()];
      pad = Math.max(a.type === 'line' ? a.thickness : g.strokeWidth, 0) / 2;
      break;
    }
    case 'pencil':
      points = pencilOutline(a.points, a.thickness, a.smoothing);
      if (!points.length) { points = [...a.points]; pad = a.thickness / 2; }
      break;
    case 'highlighter':
      points = [...a.points];
      pad = a.thickness / 2;
      break;
    case 'counter':
      points = [{ x: a.x - a.radius, y: a.y - a.radius }, { x: a.x + a.radius, y: a.y + a.radius }];
      break;
    default: {
      const { x, y, w, h } = a;
      points = [{ x, y }, { x: x + w, y }, { x, y: y + h }, { x: x + w, y: y + h }];
      if (a.type === 'rect' || a.type === 'ellipse') pad = a.thickness / 2;
    }
  }
  if (!points.length) return null;
  // Épaisseur appliquée en local (rayon) puis transformée : bornes de la boîte élargie.
  const local: Point[] = pad > 0
    ? points.flatMap(p => [{ x: p.x - pad, y: p.y - pad }, { x: p.x + pad, y: p.y - pad }, { x: p.x - pad, y: p.y + pad }, { x: p.x + pad, y: p.y + pad }])
    : points;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of local) {
    const q = apply(a.transform, p);
    if (!Number.isFinite(q.x) || !Number.isFinite(q.y)) continue;
    x0 = Math.min(x0, q.x); y0 = Math.min(y0, q.y); x1 = Math.max(x1, q.x); y1 = Math.max(y1, q.y);
  }
  if (!Number.isFinite(x0)) return null;
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
