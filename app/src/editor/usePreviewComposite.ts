import { useMemo, type RefObject } from 'react';
import { reportError } from '../ipc';
import { renderComposite } from './compositeDrawing';
import { imageLayers } from './imageLayers';
import type { Annotation, EditorDocument, Matrix } from './model/types';
import { createWorkspace, workspaceBounds } from './workspace';
import { useStableByKey } from './editorHooks';

/** Effets qui lisent les pixels composés sous eux : peints par le compositeur, pas par Konva. */
export const isRasterAnnotation = (a: Annotation) =>
  a.type === 'blur' || a.type === 'pixelate' || a.type === 'spotlight' || a.type === 'counter' || a.type === 'highlighter';

/** Annotations de l'aperçu, plus la pastille de compteur en cours de pose (elle aussi composée). */
export function rasterAnnotationsOf(previewDoc: EditorDocument | null, draft: Annotation | null): Annotation[] {
  return [...(previewDoc?.annotations ?? []), ...(draft?.type === 'counter' ? [draft] : [])];
}

/** Indice du dernier effet raster plein canevas (-1 : aucun). */
export function lastRasterIndex(annotations: readonly Annotation[]): number {
  return annotations.reduce((last, a, i) => isRasterAnnotation(a) ? i : last, -1);
}

export interface CompositePreview { canvas: HTMLCanvasElement | null; x: number; y: number; w: number; h: number }

/**
 * Aperçu composé : source et annotations antérieures au dernier effet raster, peintes dans le
 * même ordre que l'export. Spotlight also uses the compositor: a finite dim rectangle in local
 * space cannot cover the document after arbitrary annotation/image resizes. Counters need the
 * actual composed pixels below their translucent badge. The highlighter multiplies with the
 * image: it must be painted on the same canvas.
 *
 * Recalculé seulement quand ses entrées réelles changent : la portion raster (comparée par
 * contenu), l'emprise entière, les images et les couleurs — pas à chaque mouvement de souris.
 */
export function usePreviewComposite({ doc, previewDoc, draft, img, sources, ink }: {
  doc: EditorDocument | null;
  previewDoc: EditorDocument | null;
  draft: Annotation | null;
  img: HTMLCanvasElement | null;
  sources: RefObject<Map<string, HTMLCanvasElement>>;
  ink: { light: string; dark: string };
}) {
  // Seule la pastille de compteur en cours entre dans l'aperçu : les autres brouillons n'y touchent pas.
  const counterDraft = draft?.type === 'counter' ? draft : null;
  const rasterAnnotations = useMemo(() => rasterAnnotationsOf(previewDoc, counterDraft), [previewDoc, counterDraft]);
  const lastPrivacy = useMemo(() => lastRasterIndex(rasterAnnotations), [rasterAnnotations]);
  const rasterSlice = useMemo(() => rasterAnnotations.slice(0, lastPrivacy + 1), [rasterAnnotations, lastPrivacy]);
  // Identité conservée tant que le contenu de la portion raster ne change pas.
  const rasterKey = useMemo(() => JSON.stringify(rasterSlice), [rasterSlice]);
  const stableSlice = useStableByKey(rasterSlice, rasterKey);
  // Emprise de l'espace de travail (toutes les annotations comptent), en pixels entiers.
  const bounds = useMemo(() => {
    if (!previewDoc || lastPrivacy < 0) return null;
    try {
      const b = workspaceBounds(createWorkspace({ ...previewDoc, annotations: rasterAnnotations }));
      const x = Math.floor(b.x), y = Math.floor(b.y);
      return { x, y, w: Math.ceil(b.x + b.w) - x, h: Math.ceil(b.y + b.h) - y, error: undefined };
    } catch (error) { return { x: 0, y: 0, w: 0, h: 0, error: error ?? Error('Emprise indisponible') }; }
  }, [previewDoc, rasterAnnotations, lastPrivacy]);
  // Dépendances primitives : une emprise inchangée ne relance pas la composition.
  const bx = bounds?.x, by = bounds?.y, bw = bounds?.w, bh = bounds?.h, boundsError = bounds?.error;
  const image = previewDoc?.image, docSources = previewDoc?.sources, workspace = previewDoc?.workspace;
  const sourceRef = doc?.image.ref;
  const preview = useMemo<CompositePreview | null>(() => {
    if (!sourceRef || !img || !image || bx === undefined || by === undefined || bw === undefined || bh === undefined) return null;
    try {
      if (boundsError !== undefined) throw boundsError;
      const x = bx, y = by, w = bw, h = bh;
      if (w > 16384 || h > 16384 || w * h > 67108864) throw Error('Aperçu trop grand');
      const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
      const ctx = canvas.getContext('2d')!;
      // Seuls l'image, les sources et l'ordre des images servent ici (pas le fond ni les autres champs).
      const layered: EditorDocument = { image, sources: docSources, workspace, w, h, crop: null, annotations: [] };
      const layers = imageLayers(layered), order = createWorkspace(layered).imageOrder;
      const images = order.map(i => ({ ...layers[i], transform: [layers[i].transform[0], layers[i].transform[1], layers[i].transform[2], layers[i].transform[3], layers[i].transform[4] - x, layers[i].transform[5] - y] as Matrix }));
      const first = order[0] === 0 ? img : sources.current?.get(layers[order[0]].ref); if (!first) throw Error('Source absente');
      renderComposite(ctx, { w, h, crop: null, image: images[0], sources: images.slice(1), annotations: stableSlice.map(a => ({ ...a, transform: [a.transform[0], a.transform[1], a.transform[2], a.transform[3], a.transform[4] - x, a.transform[5] - y] as Matrix })) }, first,
        ink, ref => ref === sourceRef ? img : sources.current?.get(ref));
      return { canvas, x, y, w, h };
    } catch (error) {
      // Aperçu impossible : bandeau « Aperçu indisponible », et l'erreur reste visible dans le journal.
      reportError('aperçu composé', error);
      return { canvas: null, x: 0, y: 0, w: 0, h: 0 };
    }
  }, [img, sources, sourceRef, image, docSources, workspace, bx, by, bw, bh, boundsError, stableSlice, ink]);
  return { preview, lastPrivacy };
}
