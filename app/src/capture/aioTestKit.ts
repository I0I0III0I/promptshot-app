// Outils de test partagés (C1) : l'écran de zone s'ouvre vierge, les tests tracent donc la zone eux-mêmes.
import { act } from 'react';
import { emptySelection } from './allInOne';
import type { Monitor } from './api';

export const surface = (host: ParentNode) => host.querySelector<HTMLElement>('[data-testid="aio-surface"]')!;

export async function pointer(target: Element, type: string, x: number, y: number, extra: Record<string, unknown> = {}) {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.assign(event, { clientX: x, clientY: y, pointerId: 1, button: 0, ...extra });
  await act(async () => { target.dispatchEvent(event); });
}

/** Trace une zone entre deux points CSS sur la surface (pointerdown → pointermove → pointerup). */
export async function drawZone(host: ParentNode, a: [number, number], b: [number, number]) {
  const el = surface(host);
  Object.assign(el, { setPointerCapture: () => {}, releasePointerCapture: () => {} });
  await pointer(el, 'pointerdown', a[0], a[1]);
  await pointer(el, 'pointermove', b[0], b[1]);
  await pointer(el, 'pointerup', b[0], b[1]);
}

/** Trace l'ancienne zone par défaut (centrée, 1280 × 720 physiques) pour les scénarios qui partaient d'elle. */
export async function drawDefault(host: ParentNode, mon: Monitor, dpr = window.devicePixelRatio || 1) {
  const r = emptySelection(mon).rect;
  await drawZone(host, [r.x / dpr, r.y / dpr], [(r.x + r.w) / dpr, (r.y + r.h) / dpr]);
}
