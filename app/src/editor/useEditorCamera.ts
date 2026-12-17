import { useEffect, useLayoutEffect, useState, type RefObject } from 'react';
import type { EditorDocument, Rect } from './model/types';
import { fitZoom, nextZoom } from './view';
import { createWorkspace, workspaceBounds } from './workspace';
import { useLatest } from './editorHooks';

/**
 * Caméra de l'éditeur : taille de la zone de canevas, cadre suivi, zoom (ajusté par défaut),
 * panoramique, et molette (défilement ; Ctrl + molette : zoom centré sur le pointeur).
 */
export function useEditorCamera(main: RefObject<HTMLElement>, doc: EditorDocument | null) {
  const [zoom, setZoom] = useState<number | null>(null);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [cameraFrame, setCameraFrame] = useState<Rect | null>(null);
  const [view, setView] = useState({ w: 0, h: 0 });

  // Taille de la zone de canevas.
  useLayoutEffect(() => {
    const el = main.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setView({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [main]);

  const frame = cameraFrame ?? { x: 0, y: 0, w: doc?.w ?? 1, h: doc?.h ?? 1 };
  const fit = doc && view.w ? fitZoom(frame.w, frame.h, view.w, view.h) : 1;
  const z = zoom ?? fit;
  const origin = doc ? { x: (view.w - frame.w * z) / 2 - frame.x * z + pan.x, y: (view.h - frame.h * z) / 2 - frame.y * z + pan.y } : { x: 0, y: 0 };
  const resetView = () => { if (doc) setCameraFrame(doc.crop ?? workspaceBounds(createWorkspace(doc))); setZoom(null); setPan({ x: 0, y: 0 }); };

  // Molette : un seul abonnement, qui lit toujours la caméra du dernier rendu.
  const wheel = useLatest((e: WheelEvent) => {
    const node = main.current;
    if (!node || !doc || !(e.target as Element).closest('.ed-stage')) return;
    if (!e.ctrlKey) { e.preventDefault(); setPan(p => ({ x: p.x - e.deltaX, y: p.y - e.deltaY })); return; }
    if (e.deltaY === 0) return;
    const bounds = node.getBoundingClientRect(), point = { x: e.clientX - bounds.left, y: e.clientY - bounds.top };
    e.preventDefault();
    const next = nextZoom(z, e.deltaY < 0 ? 1 : -1);
    const x = point.x - (point.x - origin.x) * next / z, y = point.y - (point.y - origin.y) * next / z;
    setZoom(next); setPan({ x: x - ((view.w - frame.w * next) / 2 - frame.x * next), y: y - ((view.h - frame.h * next) / 2 - frame.y * next) });
  });
  useEffect(() => {
    const node = main.current; if (!node) return;
    const listener = (e: WheelEvent) => wheel.current(e);
    node.addEventListener('wheel', listener, { passive: false });
    return () => node.removeEventListener('wheel', listener);
  }, [main, wheel]);

  return { zoom, setZoom, pan, setPan, cameraFrame, setCameraFrame, view, frame, z, origin, resetView };
}
