import { useCallback, useEffect, useRef, type RefObject } from 'react';
import type Konva from 'konva';
import { call } from '../ipc';
import { QA_REPORTS } from '../qa';
import { canRedo, canUndo, type History } from './model/history';
import type { EditorDocument } from './model/types';

/**
 * Instrumentation de l'éditeur, isolée du composant (axe 5 de l'audit) :
 *  - jalons de démarrage (envoyés avec editor_ready dans tous les builds) ;
 *  - mesure de fluidité pendant un déplacement et rapport d'état editor_report, réservés aux
 *    bancs de test (QA_REPORTS : vitest et build QA uniquement).
 */

/** Jalons d'ouverture antérieurs au premier rendu de l'éditeur (module chargé, écoute prête…). */
export const startupMarks: Record<string, number> = { module_loaded: performance.now() };

/**
 * Intervalles entre images pendant un déplacement (bancs de test). `start` est appelé au début
 * du glisser ; la boucle s'arrête quand `dragging` retombe, et au plus tard au démontage.
 */
export function useDragFrameProbe(dragging: RefObject<boolean>) {
  const frames = useRef<number[]>([]);
  const loopFrame = useRef<number | null>(null);
  useEffect(() => () => { if (loopFrame.current !== null) cancelAnimationFrame(loopFrame.current); loopFrame.current = null; }, []);
  const start = useCallback(() => {
    if (!QA_REPORTS) return;
    frames.current = [];
    let last = performance.now();
    const loop = (t: number) => {
      frames.current.push(t - last); last = t;
      loopFrame.current = dragging.current ? requestAnimationFrame(loop) : null;
    };
    if (loopFrame.current !== null) cancelAnimationFrame(loopFrame.current);
    loopFrame.current = requestAnimationFrame(loop);
  }, [dragging]);
  return { frames, start };
}

export interface QaSnapshot {
  doc: EditorDocument | null;
  hist: History<EditorDocument> | null;
  previewDoc: EditorDocument | null;
  zoom: number;
  origin: { x: number; y: number };
  selected: string | null;
  color: string;
  outputStatus: string;
  outputError: string;
  /** Sortie en cours : lue au moment du rapport, comme un drapeau mutable. */
  outputBusy: RefObject<boolean>;
}

/**
 * État publié pour les bancs de test après chaque rendu (build QA et vitest uniquement) :
 * positions des contrôles, document, sélection, fluidité mesurée.
 */
export function useEditorQaReport(snapshot: QaSnapshot, refs: { main: RefObject<HTMLElement>; transformer: RefObject<Konva.Transformer>; frames: RefObject<number[]> }) {
  // Sans tableau de dépendances : un rapport après chaque rendu, comme les bancs l'attendent.
  useEffect(() => {
    const { doc, hist, previewDoc, zoom, origin, selected, color } = snapshot;
    if (!QA_REPORTS || !doc || !refs.main.current) return;
    const r = refs.main.current.getBoundingClientRect();
    const f = (refs.frames.current ?? []).slice(1).sort((a, b) => a - b);
    void call('editor_report', { data: {
      w: doc.w, h: doc.h, crop: doc.crop, zoom, stage: [r.left, r.top], origin: [origin.x, origin.y], selected,
      workspace: doc.workspace, image: doc.image,
      annotations: doc.annotations, previewAnnotations: previewDoc?.annotations,
      sources: doc.sources?.map(({ w, h, transform }) => ({ w, h, transform })),
      outputStatus: snapshot.outputStatus, outputError: snapshot.outputError, outputBusy: snapshot.outputBusy.current,
      paletteColor: doc.annotations.find(a => a.id === selected)?.color ?? color,
      resizeAnchor: refs.transformer.current?.findOne('.bottom-right')?.getAbsolutePosition() ?? null,
      controls: Array.from(document.querySelectorAll('[role="radio"], aside input, aside button, header button, footer button')).map((el) => {
        const r = el.getBoundingClientRect();
        return { label: el.getAttribute('aria-label') ?? el.textContent, rect: [r.x, r.y, r.width, r.height] };
      }), canUndo: hist ? canUndo(hist) : false, canRedo: hist ? canRedo(hist) : false,
      frames: f.length ? { n: f.length, median: f[Math.floor(f.length / 2)], p95: f[Math.floor(f.length * 0.95)], max: f[f.length - 1] } : null,
    } });
  });
}
