/** Snapshots must be immutable values: history never mutates or clones them. */
export interface History<T> {
  readonly past: readonly T[];
  readonly present: T;
  readonly future: readonly T[];
  readonly limit: number;
}
export function createHistory<T>(present: T, limit = 100): History<T> {
  if (!Number.isSafeInteger(limit) || limit < 0) throw new Error('Invalid history limit');
  return { past: [], present, future: [], limit };
}
export function canUndo<T>(h: History<T>): boolean { return h.past.length > 0; }
export function canRedo<T>(h: History<T>): boolean { return h.future.length > 0; }
export function push<T>(h: History<T>, present: T): History<T> {
  if (Object.is(h.present, present)) return h;
  return { ...h, past: h.limit === 0 ? [] : [...h.past, h.present].slice(-h.limit), present, future: [] };
}
export function undo<T>(h: History<T>): History<T> {
  if (!canUndo(h)) return h;
  return { ...h, past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future] };
}
export function redo<T>(h: History<T>): History<T> {
  if (!canRedo(h)) return h;
  return { ...h, past: [...h.past, h.present].slice(-h.limit), present: h.future[0], future: h.future.slice(1) };
}
