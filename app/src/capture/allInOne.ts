import type { Monitor } from './api';
import { rectFrom, resize, type Handle, type Pt, type Rect } from './geometry';

export type AllInOneMode = 'area' | 'window' | 'screen' | 'ocr' | 'scroll';
/** `empty` : rien n'est encore tracé (C1). `rect` garde alors une proposition centrée, jamais affichée ni capturée. */
export interface SelectionState { monitor: Monitor; rect: Rect; mode: AllInOneMode; ratio: [number, number] | null; locked: boolean; empty?: boolean }
/** Modes qui exigent une zone tracée. */
export const needsRect = (mode: AllInOneMode) => mode === 'area' || mode === 'ocr' || mode === 'scroll';

export function createSelection(monitor: Monitor, rect: Rect): SelectionState {
  if (![monitor.x, monitor.y, monitor.w, monitor.h, ...Object.values(rect)].every(Number.isSafeInteger) ||
      monitor.w < 1 || monitor.h < 1 || rect.x < 0 || rect.y < 0 || rect.w < 1 || rect.h < 1 ||
      rect.x + rect.w > monitor.w || rect.y + rect.h > monitor.h) throw new Error('Sélection physique hors écran');
  return { monitor: { ...monitor }, rect: { ...rect }, mode: 'area', ratio: null, locked: false };
}
/** Écran vierge (C1) : aucune sélection visible ; la proposition interne est centrée (16:9 au plus 1280 × 720). */
export function emptySelection(monitor: Monitor): SelectionState {
  const w = Math.min(1280, monitor.w), h = Math.min(720, monitor.h);
  return { ...createSelection(monitor, { x: Math.floor((monitor.w - w) / 2), y: Math.floor((monitor.h - h) / 2), w, h }), empty: true };
}
export function setDimension(state: SelectionState, axis: 'w' | 'h', value: number): SelectionState {
  if (!Number.isSafeInteger(value) || value < 1 || value > (axis === 'w' ? state.monitor.w : state.monitor.h)) throw new Error('Dimension physique hors écran');
  const rect = { ...state.rect, [axis]: value };
  if (state.locked && state.ratio) {
    const [rw, rh] = state.ratio;
    const other = axis === 'w' ? value * rh / rw : value * rw / rh;
    if (!Number.isSafeInteger(other) || other < 1 || other > (axis === 'w' ? state.monitor.h : state.monitor.w)) throw new Error('Dimension incompatible avec le ratio verrouillé');
    if (axis === 'w') rect.h = other; else rect.w = other;
  }
  rect.x = Math.min(rect.x, state.monitor.w - rect.w);
  rect.y = Math.min(rect.y, state.monitor.h - rect.h);
  return { ...state, rect, empty: false };
}
export function setLocked(state: SelectionState, locked: boolean): SelectionState {
  return { ...state, locked, ratio: locked ? [state.rect.w, state.rect.h] : null };
}
export type RatioPreset = 'free' | '1:1' | '4:3' | '16:9' | '9:16';
export function setRatio(state: SelectionState, preset: RatioPreset): SelectionState {
  if (preset === 'free') return setLocked(state, false);
  const ratios: Record<Exclude<RatioPreset, 'free'>, [number, number]> = { '1:1': [1, 1], '4:3': [4, 3], '16:9': [16, 9], '9:16': [9, 16] };
  const ratio = ratios[preset];
  if (!ratio) throw new Error('Ratio inconnu');
  const k = Math.max(1, Math.min(Math.floor(state.rect.w / ratio[0]), Math.floor(state.monitor.w / ratio[0]), Math.floor(state.monitor.h / ratio[1])));
  return setDimension({ ...state, ratio, locked: true }, 'w', ratio[0] * k);
}
export function rememberSelection(state: SelectionState): SelectionState {
  return { ...state, monitor: { ...state.monitor }, rect: { ...state.rect }, ratio: state.ratio ? [...state.ratio] : null };
}
export function restoreSelection(monitor: Monitor, previous: SelectionState | null): SelectionState | null {
  if (!previous || (['index', 'name', 'x', 'y', 'w', 'h'] as const).some(key => monitor[key] !== previous.monitor[key])) return null;
  return { ...rememberSelection(previous), monitor: { ...monitor }, mode: 'area', empty: false };
}
export function selectMode(state: SelectionState, mode: string): SelectionState {
  if (!['area', 'window', 'screen', 'ocr', 'scroll'].includes(mode)) throw new Error('Mode de capture indisponible');
  return { ...state, mode: mode as AllInOneMode };
}
/** Physical edges (C14: half-open). Locked edges grow from the opposite corner;
 * side handles keep the orthogonal top/left edge fixed. Quantize to the reduced
 * integer ratio, then cap the common multiplier, never clamp axes independently. */
export function pointerSelection(state: SelectionState, start: Rect, anchor: Pt, p: Pt, handle?: Handle): Rect {
  const raw = handle ? resize(start, handle, p) : rectFrom(anchor, p);
  if (!state.locked || !state.ratio) return raw;
  const gcd = (a: number, b: number): number => b ? gcd(b, a % b) : a;
  const divisor = gcd(...state.ratio);
  const rw = state.ratio[0] / divisor, rh = state.ratio[1] / divisor;
  const ax = handle ? (handle.includes('w') ? start.x + start.w : start.x) : anchor[0];
  const ay = handle ? (handle.includes('n') ? start.y + start.h : start.y) : anchor[1];
  const sx = handle && !handle.includes('w') && !handle.includes('e') ? 1 : p[0] < ax ? -1 : 1;
  const sy = handle && !handle.includes('n') && !handle.includes('s') ? 1 : p[1] < ay ? -1 : 1;
  const maxW = sx < 0 ? ax : state.monitor.w - ax;
  const maxH = sy < 0 ? ay : state.monitor.h - ay;
  const maxK = Math.min(Math.floor(maxW / rw), Math.floor(maxH / rh));
  if (maxK < 1) return start; // No exact integer ratio fits at this anchor.
  const desired = handle === 'n' || handle === 's' ? raw.h / rh
    : handle === 'w' || handle === 'e' ? raw.w / rw : Math.max(raw.w / rw, raw.h / rh);
  const k = Math.max(1, Math.min(maxK, Math.round(desired)));
  const w = rw * k, h = rh * k;
  return { x: sx < 0 ? ax - w : ax, y: sy < 0 ? ay - h : ay, w, h };
}

export function captureRequest(state: SelectionState) {
  if (state.empty && needsRect(state.mode)) throw new Error('Tracez d’abord une zone');
  const rect = state.mode === 'screen' ? { x: 0, y: 0, w: state.monitor.w, h: state.monitor.h } : state.rect;
  return { mode: state.mode, index: state.monitor.index, rect: { ...rect, x: rect.x + state.monitor.x, y: rect.y + state.monitor.y } };
}
