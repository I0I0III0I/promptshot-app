// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Overlay } from './Overlay';
const native = vi.hoisted(() => ({ invoke: vi.fn(), listen: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: native.invoke }));
vi.mock('@tauri-apps/api/event', () => ({ listen: native.listen }));
let host: HTMLDivElement, root: Root, start: (e: { payload: unknown }) => void;
const mon = { index: 1, name: 'SYNTH AIO', primary: true, x: -2560, y: -1440, w: 2560, h: 1440, scale: 1.5 };
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  Object.defineProperty(window, 'devicePixelRatio', { value: 1.5, configurable: true });
  vi.stubGlobal('requestAnimationFrame', () => 0);
  native.invoke.mockReset(); native.listen.mockReset();
  native.invoke.mockImplementation(async cmd => cmd === 'overlay_monitor' ? mon : undefined);
  native.listen.mockImplementation(async (event, fn) => { if (event === 'capture-start') start = fn; return () => {}; });
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
async function open() {
  await act(async () => root.render(<Overlay index={1} />));
  await act(async () => start({ payload: { mode: 'area', active: 1, allInOne: true, showMagnifier: false, showCrosshair: false } }));
}
function button(text: string) { return [...host.querySelectorAll('button')].find(el => el.textContent?.includes(text))!; }
it('passes native precision settings to the real All-In-One pointer UI', async () => {
  await open();
  await act(async () => {
    const surface = host.querySelector('[data-testid="aio-selection"]')!.parentElement!;
    const event = new Event('pointermove', { bubbles: true });
    Object.assign(event, { clientX: 20, clientY: 20, pointerId: 1 }); surface.dispatchEvent(event);
  });
  expect(host.querySelector('[data-testid="crosshair-v"]')).toBeNull();
  expect(host.querySelector('[data-testid="loupe"]')).toBeNull();
  await act(async () => start({ payload: { mode: 'area', active: 1, allInOne: true, showMagnifier: true, showCrosshair: true } }));
  native.invoke.mockImplementation(async cmd => cmd === 'magnifier' ? Array(121).fill(0x123456) : mon);
  await act(async () => {
    const surface = host.querySelector('[data-testid="aio-selection"]')!.parentElement!;
    const event = new Event('pointermove', { bubbles: true });
    Object.assign(event, { clientX: 20, clientY: 20, pointerId: 1 }); surface.dispatchEvent(event);
  });
  expect(host.querySelector('[data-testid="crosshair-v"]')).not.toBeNull();
  expect(native.invoke).toHaveBeenCalledWith('magnifier', { index: 1, x: 30, y: 30 });
});
it('exposes the irreversible dispatch boundary instead of cancelling an unscoped pending native command', async () => {
  await open();
  native.invoke.mockImplementation(cmd => cmd === 'finish_area' ? new Promise(() => {}) : Promise.resolve(mon));
  await act(async () => button('Capturer').click());
  expect(host.querySelector('[role="status"]')?.textContent).toContain('ne peut plus garantir');
  await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })));
  expect(host.querySelector('[role="alert"]')?.textContent).toContain('déjà transmise');
  expect(native.invoke.mock.calls.some(([cmd]) => cmd === 'cancel_capture')).toBe(false);
});
it.each(['resolve', 'reject'] as const)('ignores a late %s from an old dispatch after retrigger, including remembered geometry', async outcome => {
  await open();
  let resolve!: () => void, reject!: (e: Error) => void;
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  await act(async () => { const f = host.querySelector<HTMLInputElement>('.aio-dimension:first-child input')!; setter.call(f, '640'); f.dispatchEvent(new Event('input', { bubbles: true })); });
  // Use a free ratio to avoid an incompatible remembered locked state.
  await act(async () => button('Libre').click());
  await act(async () => { const f = host.querySelector<HTMLInputElement>('.aio-dimension:first-child input')!; setter.call(f, '640'); f.dispatchEvent(new Event('input', { bubbles: true })); });
  native.invoke.mockImplementation(cmd => cmd === 'finish_area' ? new Promise<void>((yes, no) => { resolve = yes; reject = no; }) : Promise.resolve(mon));
  await act(async () => button('Capturer').click());
  await act(async () => start({ payload: { mode: 'area', active: 1, allInOne: true } }));
  const before = host.querySelector<HTMLInputElement>('.aio-dimension:first-child input')!.value;
  await act(async () => { if (outcome === 'resolve') resolve(); else reject(new Error('SYNTH stale')); });
  expect(host.querySelector('[aria-label="Mode de capture"]')).not.toBeNull();
  expect(host.querySelector('[role="alert"]')).toBeNull();
  await act(async () => start({ payload: { mode: 'area', active: 1, allInOne: true } }));
  expect(host.querySelector<HTMLInputElement>('.aio-dimension:first-child input')!.value).toBe(before);
});
it('keeps Escape before dispatch and ignores a late cancel response after retrigger', async () => {
  await open();
  let resolve!: () => void;
  native.invoke.mockImplementation(cmd => cmd === 'cancel_capture' ? new Promise<void>(yes => { resolve = yes; }) : Promise.resolve(mon));
  await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })));
  expect(native.invoke).toHaveBeenCalledWith('cancel_capture');
  expect(native.invoke.mock.calls.some(([cmd]) => cmd === 'finish_area')).toBe(false);
  await act(async () => start({ payload: { mode: 'area', active: 1, allInOne: true } }));
  await act(async () => resolve());
  expect(host.querySelector('[aria-label="Mode de capture"]')).not.toBeNull();
});

it('opens the real DS HUD from the native snapshot and captures physical geometry, then restores after retrigger', async () => {
  await open();
  expect(host.querySelector('[aria-label="Mode de capture"]')).not.toBeNull();
  expect(host.querySelector<HTMLInputElement>('.aio-dimension:first-child input')?.getAttribute('aria-valuenow')).toBe('1280');
  await act(async () => button('16:9').click());
  await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true })));
  await act(async () => button('Capturer').click());
  expect(native.invoke).toHaveBeenCalledWith('finish_area', { index: 1, rect: { x: -1921, y: -1080, w: 1280, h: 720 } });
  await act(async () => start({ payload: { mode: 'area', active: 1, allInOne: true } }));
  expect(button('Dernière sélection').disabled).toBe(false);
  await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
  expect(native.invoke).toHaveBeenCalledWith('cancel_capture');
  expect(host.textContent).toBe('');
  await act(async () => start({ payload: { mode: 'area', active: 1, allInOne: true } }));
  expect(host.querySelector('[aria-label="Mode de capture"]')).not.toBeNull();
});
it('does not erase the replacement WindowSelect when native mode events precede the invoke reply', async () => {
  await open();
  native.invoke.mockImplementation(async (cmd, args) => {
    if (cmd === 'overlay_monitor') return mon;
    if (cmd === 'all_in_one_choose') start({ payload: { mode: args.mode, active: 1, windows: [] } });
  });
  await act(async () => button('Minuteur : off').click());
  await act(async () => button('Fenêtre').click());
  await act(async () => button('Capturer').click());
  expect(native.invoke).toHaveBeenCalledWith('all_in_one_choose', { mode: 'window', index: 1 });
  expect(host.querySelector('[aria-label="Capture de fenêtre"]')).not.toBeNull();
});
it.each(['screen', 'timer'] as const)('routes %s through the native command without using the area crop', async mode => {
  await open();
  await act(async () => button('Plein écran').click());
  if (mode === 'timer') await act(async () => button('Minuteur : off').click());
  await act(async () => button('Capturer').click());
  expect(native.invoke).toHaveBeenCalledWith('all_in_one_choose', { mode, index: 1 });
  expect(native.invoke.mock.calls.some(([cmd]) => cmd === 'finish_area')).toBe(false);
});
it('keeps the independent option across modes and uses the native duration snapshot', async () => {
  await open();
  await act(async () => start({ payload: { mode: 'area', active: 1, allInOne: true, seconds: 7, sessionId: '41' } }));
  expect(host.querySelector('[role="radiogroup"]')?.textContent).not.toContain('Minuteur');
  await act(async () => button('Minuteur : off').click());
  expect(button('Minuteur : 7s').getAttribute('aria-pressed')).toBe('true');
  await act(async () => button('Plein écran').click());
  await act(async () => button('Zone').click());
  expect(button('Minuteur : 7s').getAttribute('aria-pressed')).toBe('true');
  await act(async () => button('Capturer').click());
  expect(native.invoke.mock.calls.some(([cmd]) => cmd === 'finish_area')).toBe(true);
  expect(native.invoke.mock.calls.some(([cmd]) => cmd === 'timer_fire' || cmd === 'all_in_one_choose')).toBe(false);
});
it('keeps replacement TimerCard when start precedes the choose reply', async () => {
  await open();
  native.invoke.mockImplementation(async cmd => {
    if (cmd === 'overlay_monitor') return mon;
    if (cmd === 'all_in_one_choose') start({ payload: { mode: 'timer', active: 1, seconds: 7, sessionId: '42' } });
  });
  await act(async () => button('Plein écran').click());
  await act(async () => button('Minuteur : off').click());
  await act(async () => button('Capturer').click());
  expect(host.querySelector('[data-testid="timer-count"]')?.textContent).toBe('7');
});
it('shows native errors, blocks duplicate confirms, and keeps the HUD retryable', async () => {
  await open();
  let reject!: (error: Error) => void;
  native.invoke.mockImplementation(cmd => cmd === 'finish_area' ? new Promise((_, no) => { reject = no; }) : Promise.resolve(mon));
  await act(async () => { button('Capturer').click(); window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })); });
  expect(native.invoke.mock.calls.filter(([cmd]) => cmd === 'finish_area')).toHaveLength(1);
  await act(async () => reject(new Error('SYNTH capture denied')));
  expect(host.querySelector('[role="alert"]')?.textContent).toContain('SYNTH capture denied');
  expect(button('Capturer').disabled).toBe(false);
  expect(host.querySelector('[aria-label="Mode de capture"]')).not.toBeNull();
});
it('keeps the ratio indicator derived from the remembered physical state', async () => {
  await open();
  await act(async () => button('16:9').click());
  await act(async () => button('Capturer').click());
  await act(async () => start({ payload: { mode: 'area', active: 1, allInOne: true } }));
  expect(button('16:9').getAttribute('aria-checked')).toBe('true');
});
it('allows an incomplete width draft without capturing stale dimensions, then commits a locked physical size', async () => {
  await open();
  await act(async () => button('16:9').click());
  const field = host.querySelector<HTMLInputElement>('.aio-dimension:first-child input')!;
  const input = async (value: string) => act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await input('');
  expect(host.querySelector('[role="alert"]')?.textContent).toContain('Largeur');
  expect(button('Capturer').disabled).toBe(true);
  await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })));
  expect(native.invoke.mock.calls.some(([cmd]) => cmd === 'finish_area')).toBe(false);
  await input('1600');
  expect(host.querySelector<HTMLInputElement>('.aio-dimension:nth-of-type(2) input')?.getAttribute('aria-valuenow')).toBe('900');
  await act(async () => button('Capturer').click());
  expect(native.invoke).toHaveBeenCalledWith('finish_area', { index: 1, rect: expect.objectContaining({ w: 1600, h: 900 }) });
});
it('confirms from a valid dimensions field with Enter without requiring a pointer click', async () => {
  await open();
  const field = host.querySelector<HTMLInputElement>('.aio-dimension:first-child input')!;
  await act(async () => field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
  expect(native.invoke.mock.calls.filter(([cmd]) => cmd === 'finish_area')).toHaveLength(1);
});


