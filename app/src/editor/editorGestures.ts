// Gestes « standard » de l'éditeur (E6), purs et testables : contrainte Maj, déplacement,
// copier-coller, magnétisme, sélection au lasso. Aucune dépendance au DOM ni à Konva.
import { annotationFromNode, annotationNodeMatrix } from './annotationTransform';
import type { Annotation, EditorDocument, Point, Rect } from './model/types';

export type Constrained = 'box' | 'angle' | 'none';

/** Maj : carré / cercle pour les cadres, pas de 45° pour les lignes et flèches. */
export function constrainPoint(start: Point, p: Point, kind: Constrained): Point {
  const dx = p.x - start.x, dy = p.y - start.y;
  if (kind === 'box') {
    const side = Math.max(Math.abs(dx), Math.abs(dy));
    return { x: start.x + Math.sign(dx || 1) * side, y: start.y + Math.sign(dy || 1) * side };
  }
  if (kind === 'angle') {
    const length = Math.hypot(dx, dy), step = Math.PI / 4;
    const angle = Math.round(Math.atan2(dy, dx) / step) * step;
    return { x: start.x + Math.round(Math.cos(angle) * length * 1e6) / 1e6, y: start.y + Math.round(Math.sin(angle) * length * 1e6) / 1e6 };
  }
  return p;
}

/** Déplacement en coordonnées du document, quel que soit le repère local de l'annotation. */
export function translateAnnotation(a: Annotation, dx: number, dy: number): Annotation {
  const [m0, m1, m2, m3, m4, m5] = annotationNodeMatrix(a);
  return annotationFromNode(a, [m0, m1, m2, m3, m4 + dx, m5 + dy]);
}

export function translateSelection(doc: EditorDocument, ids: ReadonlySet<string>, dx: number, dy: number): EditorDocument {
  if (!ids.size || (!dx && !dy)) return doc;
  let changed = false;
  const annotations = doc.annotations.map(a => {
    if (!ids.has(a.id) || a.locked) return a;
    changed = true;
    return translateAnnotation(a, dx, dy);
  });
  return changed ? { ...doc, annotations } : doc;
}

/** Supprime plusieurs annotations en une seule entrée d'historique ; compteurs renumérotés. */
export function removeSelection(doc: EditorDocument, ids: ReadonlySet<string>): EditorDocument {
  const kept = doc.annotations.filter(a => !ids.has(a.id));
  return kept.length === doc.annotations.length ? doc : { ...doc, annotations: renumberCounters(kept) };
}

/** Les compteurs restent numérotés 1, 2, 3… dans l'ordre de peinture (contrat .pshot). */
export function renumberCounters(annotations: readonly Annotation[]): Annotation[] {
  let n = 0;
  return annotations.map(a => a.type === 'counter' ? (a.number === ++n ? a : { ...a, number: n }) : a);
}

/** Colle des copies décalées, au premier plan, avec de nouveaux identifiants. */
export function pasteAnnotations(doc: EditorDocument, clipboard: readonly Annotation[], offset: number, newId: () => string): { doc: EditorDocument; ids: string[] } {
  const ids: string[] = [];
  const copies = clipboard.map(a => {
    const id = newId(); ids.push(id);
    const { locked: _locked, hidden: _hidden, ...rest } = a;
    return translateAnnotation({ ...rest, id } as Annotation, offset, offset);
  });
  return { doc: { ...doc, annotations: renumberCounters([...doc.annotations, ...copies]) }, ids };
}

export interface Guide { axis: 'x' | 'y'; at: number; from: number; to: number }

/**
 * Magnétisme : aligne les bords et centres du cadre déplacé sur ceux des autres
 * cadres (même repère, pixels écran). Renvoie la correction et les guides à dessiner.
 */
export function snapRect(moving: Rect, others: readonly Rect[], tolerance: number): { dx: number; dy: number; guides: Guide[] } {
  const xs = (r: Rect) => [r.x, r.x + r.w / 2, r.x + r.w];
  const ys = (r: Rect) => [r.y, r.y + r.h / 2, r.y + r.h];
  let bestX: { d: number; at: number } | null = null, bestY: { d: number; at: number } | null = null;
  for (const o of others) {
    for (const a of xs(moving)) for (const b of xs(o)) { const d = b - a; if (Math.abs(d) <= tolerance && (!bestX || Math.abs(d) < Math.abs(bestX.d))) bestX = { d, at: b }; }
    for (const a of ys(moving)) for (const b of ys(o)) { const d = b - a; if (Math.abs(d) <= tolerance && (!bestY || Math.abs(d) < Math.abs(bestY.d))) bestY = { d, at: b }; }
  }
  const dx = bestX?.d ?? 0, dy = bestY?.d ?? 0;
  const moved = { ...moving, x: moving.x + dx, y: moving.y + dy };
  const guides: Guide[] = [];
  if (bestX) {
    const hits = others.filter(o => xs(o).some(v => Math.abs(v - bestX!.at) < 0.5));
    const top = Math.min(moved.y, ...hits.map(o => o.y)), bottom = Math.max(moved.y + moved.h, ...hits.map(o => o.y + o.h));
    guides.push({ axis: 'x', at: bestX.at, from: top, to: bottom });
  }
  if (bestY) {
    const hits = others.filter(o => ys(o).some(v => Math.abs(v - bestY!.at) < 0.5));
    const left = Math.min(moved.x, ...hits.map(o => o.x)), right = Math.max(moved.x + moved.w, ...hits.map(o => o.x + o.w));
    guides.push({ axis: 'y', at: bestY.at, from: left, to: right });
  }
  return { dx, dy, guides };
}

export function intersects(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/** Document tel qu'il sort : les calques masqués ne sont ni affichés ni exportés. */
export function visibleDocument(doc: EditorDocument): EditorDocument {
  return doc.annotations.some(a => a.hidden) ? { ...doc, annotations: doc.annotations.filter(a => !a.hidden) } : doc;
}

/** Titre lisible d'une capture non enregistrée (pas d'horodatage brut). */
export function captureTitle(at: number, now = Date.now()): string {
  const d = new Date(at), today = new Date(now);
  const time = d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  const same = d.toDateString() === today.toDateString();
  return same ? `Capture d’aujourd’hui, ${time}` : `Capture du ${d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: d.getFullYear() === today.getFullYear() ? undefined : 'numeric' })}, ${time}`;
}

/**
 * X1 : jamais d'erreur brute (codes, piles, « Error: », chemins internes) devant l'utilisateur.
 * Les messages natifs déjà rédigés en français passent ; les autres reçoivent le repli.
 */
export function friendlyError(error: unknown, fallback: string): string {
  const raw = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  const text = raw.trim();
  if (text) console.debug('[PromptShot]', fallback, raw);
  if (!text || text.length > 160 || !/\s/.test(text)) return fallback;
  // Codes, piles, chemins système (C:\…, \\serveur, /…/), identifiants internes : détail en console uniquement.
  if (/0x[0-9a-f]{4,}|\b(?:Error|TypeError|undefined|null|NaN|panicked|os error|HRESULT|Invalid \.pshot|unexpected|expected|WGC|IPC|COM|HWND|worker|asset|natif|native)\b|[{}<>]|\\|::|\b[A-Za-z]:[\\/]|\/[\w.-]+\/[\w.-]+/i.test(text)) return fallback;
  // Les messages anglais du système sont remplacés ; un message court sans jargon est supposé rédigé pour l'utilisateur.
  if (/\b(?:the|failed|cannot|could|unable|invalid|not found|denied|missing|timeout|is|was|with|must|should|unknown|duplicate|required|overflow|mismatch|reference)\b/i.test(text)) return fallback;
  return text.endsWith('.') ? text : `${text}.`;
}
