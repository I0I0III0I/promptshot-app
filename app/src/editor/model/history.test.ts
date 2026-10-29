import { describe, expect, it } from 'vitest';
import { createHistory, push, undo, redo, canUndo, canRedo } from './history';

describe('immutable history', () => {
  it('undoes and redoes without changing the input, clears redo on branching', () => {
    const initial = createHistory({ n: 0 });
    const next = push(initial, { n: 1 });
    expect(initial.present).toEqual({ n: 0 });
    expect(canUndo(next)).toBe(true);
    const back = undo(next);
    expect(back.present).toEqual(initial.present);
    expect(canRedo(back)).toBe(true);
    expect(redo(back)).toEqual(next);
    expect(canRedo(push(back, { n: 2 }))).toBe(false);
    expect(undo(initial)).toBe(initial);
    expect(redo(initial)).toBe(initial);
  });
  it('bounds snapshots and validates the limit', () => {
    const h = push(push(push(createHistory(0, 2), 1), 2), 3);
    expect(undo(undo(undo(h))).present).toBe(1);
    expect(canUndo(push(createHistory(0, 0), 1))).toBe(false);
    expect(() => createHistory(0, -1)).toThrow();
    expect(() => createHistory(0, 1.5)).toThrow();
    expect(push(h, h.present)).toBe(h);
  });
});
