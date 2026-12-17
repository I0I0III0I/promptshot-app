import { describe, expect, it } from 'vitest';
import { createSelection, setDimension, captureRequest, pointerSelection, setRatio } from './allInOne';
import { toPhys, type Handle } from './geometry';
const mon = { index: 1, name: 'SYNTH', primary: false, x: -2560, y: -1440, w: 2560, h: 1440, scale: 1.5 };
describe('All-In-One physical model', () => {
  it('edits integer physical dimensions, independently of CSS DPI and negative origins', () => {
    const state = createSelection(mon, { x: 100, y: 80, w: 640, h: 360 });
    const sized = setDimension(state, 'w', 1280);
    expect(sized.rect).toEqual({ x: 100, y: 80, w: 1280, h: 360 });
    expect(captureRequest(sized)).toEqual({ mode: 'area', index: 1, rect: { x: -2460, y: -1360, w: 1280, h: 360 } });
    for (const bad of [0, -1, 2.5, NaN, Infinity, 3000]) expect(() => setDimension(state, 'w', bad)).toThrow();
  });
  it('keeps a locked rational aspect in whole pixels and rejects impossible dimensions atomically', async () => {
    const api = await import('./allInOne');
    expect(api).toHaveProperty('setRatio');
    const state = api.setRatio(createSelection(mon, { x: 1900, y: 1000, w: 640, h: 360 }), '16:9');
    expect(setDimension(state, 'w', 1280).rect).toEqual({ x: 1280, y: 720, w: 1280, h: 720 });
    expect(setDimension(state, 'h', 900).rect).toMatchObject({ w: 1600, h: 900 });
    expect(() => setDimension(state, 'w', 1279)).toThrow();
    expect(() => setDimension(state, 'w', 2560 + 16)).toThrow();
    const unlocked = api.setLocked(state, false);
    expect(setDimension(unlocked, 'w', 1279).rect).toMatchObject({ w: 1279, h: 360 });
    const custom = api.setLocked(createSelection(mon, { x: 0, y: 0, w: 1000, h: 333 }), true);
    expect(setDimension(custom, 'w', 2000).rect).toMatchObject({ w: 2000, h: 666 });
  });
  it('restores only successful physical selections on an unchanged monitor topology', async () => {
    const api = await import('./allInOne');
    expect(api).toHaveProperty('rememberSelection');
    const state = createSelection(mon, { x: 100, y: 80, w: 640, h: 360 });
    const remembered = api.rememberSelection(state);
    state.rect.w = 1;
    expect(api.restoreSelection(mon, remembered)?.rect.w).toBe(640);
    expect(api.restoreSelection({ ...mon, scale: 2 }, remembered)?.rect.w).toBe(640);
    for (const changed of [{ ...mon, x: 0 }, { ...mon, w: 1920 }, { ...mon, name: 'other' }]) expect(api.restoreSelection(changed, remembered)).toBeNull();
    expect(api.restoreSelection(mon, null)).toBeNull();
  });
  it('routes implemented capture modes including manual vertical scroll, never pin placeholders', async () => {
    const api = await import('./allInOne');
    expect(api).toHaveProperty('selectMode');
    const state = createSelection(mon, { x: 100, y: 80, w: 640, h: 360 });
    for (const mode of ['area', 'window', 'screen', 'ocr', 'scroll'] as const) expect(captureRequest(api.selectMode(state, mode)).mode).toBe(mode);
    for (const mode of ['timer', 'pinned', '', '__proto__']) expect(() => api.selectMode(state, mode)).toThrow();
    expect(captureRequest(api.selectMode(state, 'screen')).rect).toEqual({ x: -2560, y: -1440, w: 2560, h: 1440 });
  });
  it.each([1, 1.25, 1.5, 2])('keeps physical crop pixels identical at DPR %s across separate monitor origins', dpr => {
    for (const monitor of [mon, { ...mon, index: 0, name: 'SYNTH primary', x: 0, y: 0, scale: dpr }]) {
      const state = createSelection({ ...monitor, scale: dpr }, { x: 150, y: 90, w: 640, h: 360 });
      expect(captureRequest(state).rect).toEqual({ x: monitor.x + 150, y: monitor.y + 90, w: 640, h: 360 });
      expect(captureRequest(state).index).toBe(monitor.index);
    }
  });
  it.each([1, 1.25, 1.5, 2])('draws and resizes half-open physical pixels (C14: 640 px drag = 640 px) at DPR %s, including reversed corners and bounds', dpr => {
    const state = createSelection(mon, { x: 100, y: 80, w: 640, h: 360 });
    const a = toPhys(150 / dpr, 90 / dpr, dpr, mon.w, mon.h);
    const p = toPhys(790 / dpr, 450 / dpr, dpr, mon.w, mon.h);
    expect(pointerSelection(state, state.rect, a, p)).toEqual({ x: 150, y: 90, w: 640, h: 360 });
    expect(pointerSelection(state, state.rect, p, a)).toEqual({ x: 150, y: 90, w: 640, h: 360 });
    for (const handle of ['n', 's', 'w', 'e', 'nw', 'ne', 'sw', 'se'] as Handle[]) {
      const q = toPhys(99999, -100, dpr, mon.w, mon.h);
      const r = pointerSelection(state, state.rect, a, q, handle);
      expect(() => createSelection(mon, r)).not.toThrow();
      if (!handle.includes('w') && !handle.includes('e')) expect(r.w).toBe(640);
      if (!handle.includes('n') && !handle.includes('s')) expect(r.h).toBe(360);
    }
  });
  it('keeps exact reduced ratios for drawing, crossed handles, and repeated bounded resizing', () => {
    for (const preset of ['1:1', '4:3', '16:9', '9:16'] as const) {
      const state = setRatio(createSelection(mon, { x: 300, y: 200, w: 640, h: 360 }), preset);
      const [rw, rh] = state.ratio!;
      for (const p of [[0, 0], [2559, 1439], [333, 222], [1000, 50]] as [number, number][]) {
        for (const handle of [undefined, 'n', 's', 'w', 'e', 'nw', 'ne', 'sw', 'se'] as (Handle | undefined)[]) {
          const r = pointerSelection(state, state.rect, [300, 200], p, handle);
          expect(r.w * rh).toBe(r.h * rw);
          expect(() => createSelection(mon, r)).not.toThrow();
        }
      }
    }
  });
  it('rejects malformed physical selections before publishing any request', () => {
    for (const rect of [
      { x: -1, y: 0, w: 1, h: 1 }, { x: 0, y: 0, w: 0, h: 1 },
      { x: 0.5, y: 0, w: 1, h: 1 }, { x: 2500, y: 0, w: 100, h: 10 },
      { x: 0, y: 0, w: NaN, h: 1 }, { x: 0, y: 0, w: 1, h: Infinity },
    ]) expect(() => createSelection(mon, rect)).toThrow();
  });
});

describe('C1 : écran de zone vierge', () => {
  it('starts empty: nothing is captured until a zone is drawn, while screen/window modes stay available', async () => {
    const { emptySelection, selectMode } = await import('./allInOne');
    const empty = emptySelection(mon);
    expect(empty.empty).toBe(true);
    expect(() => captureRequest(empty)).toThrow(/Tracez/);
    expect(() => captureRequest(selectMode(empty, 'ocr'))).toThrow(/Tracez/);
    expect(captureRequest(selectMode(empty, 'screen'))).toMatchObject({ mode: 'screen', index: 1 });
    expect(setDimension(empty, 'w', 500).empty).toBe(false);
  });
  it('restoring the remembered zone ends the empty state', async () => {
    const { emptySelection, restoreSelection, rememberSelection } = await import('./allInOne');
    const previous = rememberSelection(createSelection(mon, { x: 10, y: 20, w: 300, h: 200 }));
    const restored = restoreSelection(mon, previous)!;
    expect(restored.empty).toBeFalsy();
    expect(restored.rect).toEqual({ x: 10, y: 20, w: 300, h: 200 });
    expect(emptySelection(mon).rect.w).toBeGreaterThan(0);
  });
});
