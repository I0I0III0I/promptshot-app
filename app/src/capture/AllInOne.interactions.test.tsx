// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import { AllInOne } from './AllInOneHud';
import { drawDefault, surface as aioSurface } from './aioTestKit';
const native = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: native.invoke }));
let host: HTMLDivElement, root: Root;
const mon = { index: 77, name: 'SYNTH gestures', primary: false, x: -2400, y: -1200, w: 2400, h: 1200, scale: 1.5 };
let monitorIndex = 76;
beforeEach(async () => {
  mon.index = ++monitorIndex; // isolate the production lifetime-only last-selection memory
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  Object.defineProperty(window, 'devicePixelRatio', { value: 1.5, configurable: true });
  native.invoke.mockReset(); native.invoke.mockResolvedValue(undefined);
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  await act(async () => root.render(<AllInOne mon={mon} onEnd={() => {}} />));
  await drawDefault(host, mon, 1.5); // C1 : écran vierge à l'ouverture, on trace la zone de départ.
  // jsdom has no pointer-capture implementation; DOM dispatch/handlers remain real.
  host.querySelectorAll('*').forEach(el => { Object.assign(el, { setPointerCapture: vi.fn(), releasePointerCapture: vi.fn() }); });
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });
function button(text: string) { return [...host.querySelectorAll('button')].find(el => el.textContent?.includes(text))!; }
function selection() { return host.querySelector<HTMLElement>('[data-testid="aio-selection"]')!; }
function field(axis: string) { return host.querySelector<HTMLInputElement>('#' + [...host.querySelectorAll('label')].find(l => l.textContent === axis)!.htmlFor)!; }
async function input(axis: string, value: string) { await act(async () => { const el = field(axis); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value); el.dispatchEvent(new Event('input', { bubbles: true })); }); }
function pointer(el: Element, type: string, x: number, y: number, id = 1) { const e = new Event(type, { bubbles: true }); Object.assign(e, { clientX: x, clientY: y, pointerId: id, button: 0 }); el.dispatchEvent(e); }
it('renders official liquid dimensions and removes the instructional paragraph', () => {
  expect(host.querySelectorAll('[role="spinbutton"]')).toHaveLength(2);
  expect(host.querySelector('.ps-lscroll--h')).toBeNull();
  expect(host.querySelector('[role="group"][aria-label="Modes et actions de capture"]')).not.toBeNull();
  expect(host.querySelector('[role="group"][aria-label="Dimensions et ratio"]')).not.toBeNull();
  expect(host.textContent).not.toContain('Pendant le tracé');
});
it('creates using final pointerup at fractional DPI and sends negative absolute origin once', async () => {
  const surface = aioSurface(host);
  await act(async () => { pointer(surface, 'pointerdown', 10, 10); pointer(surface, 'pointermove', 20, 20); pointer(surface, 'pointerup', 76, 42); });
  // C14 : bords semi-ouverts (15 → 114 = 99 px ; avant, bornes incluses = 100 px).
  expect(field('Largeur').value).toBe('99'); expect(field('Hauteur').value).toBe('48');
  await act(async () => button('Capturer').click());
  expect(native.invoke).toHaveBeenCalledWith('finish_area', { index: mon.index, rect: { x: -2385, y: -1185, w: 99, h: 48 } });
});
it.each(['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'])('offers real %s resize with final up and bounded ratio', async h => {
  await act(async () => button('16:9').click());
  const handle = host.querySelector(`[data-handle="${h}"]`);
  expect(handle).not.toBeNull();
  const before = field('Largeur').value + ':' + field('Hauteur').value;
  await act(async () => { pointer(handle!, 'pointerdown', 500, 300); pointer(handle!, 'pointerup', h.includes('w') ? 0 : 1500, h.includes('n') ? 0 : 750); });
  const w = Number(field('Largeur').value.replace(/\s/g, '')), height = Number(field('Hauteur').value.replace(/\s/g, ''));
  expect(w * 9).toBe(height * 16); expect(w).toBeLessThanOrEqual(mon.w); expect(height).toBeLessThanOrEqual(mon.h);
  expect(field('Largeur').value + ':' + field('Hauteur').value).not.toBe(before);
});
it.each(['pointercancel', 'lostpointercapture'])('rolls back %s and ignores a later up or another pointer', async cancel => {
  const sel = selection(), before = sel.style.left;
  await act(async () => pointer(sel, 'pointerdown', 500, 300));
  await act(async () => pointer(sel, 'pointermove', 550, 330, 2));
  expect(sel.style.left).toBe(before);
  await act(async () => pointer(sel, 'pointermove', 550, 330));
  expect(sel.style.left).not.toBe(before);
  await act(async () => { pointer(sel, cancel, 550, 330); pointer(sel, 'pointerup', 600, 400); });
  expect(sel.style.left).toBe(before);
});
it('retains each invalid draft through other field, ratio, movement and mode edits', async () => {
  await input('Largeur', ''); await input('Hauteur', '');
  await act(async () => button('1:1').click());
  await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' })));
  expect(button('Capturer').disabled).toBe(true);
  await input('Hauteur', '600');
  expect(button('Capturer').disabled).toBe(true);
  expect(host.querySelector('[role="alert"]')?.textContent).toContain('Largeur');
  await input('Largeur', '600'); expect(button('Capturer').disabled).toBe(false);
});
it('blocks all modes while any numeric draft is invalid rather than silently abandoning it', async () => {
  await input('Largeur', '');
  await act(async () => button('Plein écran').click());
  expect(button('Capturer').disabled).toBe(true);
  await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })));
  expect(native.invoke.mock.calls.some(([cmd]) => cmd === 'all_in_one_choose')).toBe(false);
});
it('does not jump geometry on handle pointerdown before the final coordinate arrives', async () => {
  const sel = selection(), before = [sel.style.left, sel.style.top, sel.style.width, sel.style.height];
  const handle = host.querySelector('[data-handle="se"]')!;
  // Click inside the 8px handle, not exactly on its physical anchor.
  await act(async () => pointer(handle, 'pointerdown', 1200, 600));
  expect([sel.style.left, sel.style.top, sel.style.width, sel.style.height]).toEqual(before);
});
it('uses the existing frozen-frame magnifier at the physical pointer and crosshair', async () => {
  native.invoke.mockResolvedValue(Array(121).fill(0x123456));
  await act(async () => pointer(aioSurface(host), 'pointermove', 10.5, 20.5));
  expect(native.invoke).toHaveBeenCalledWith('magnifier', { index: mon.index, x: 15, y: 30 });
  expect(host.querySelector('[data-testid="loupe"]')).not.toBeNull();
  expect(host.querySelector<HTMLElement>('[data-testid="crosshair-v"]')?.style.left).toBe('10px');
});
