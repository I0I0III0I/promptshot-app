// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AreaSelect } from './AreaSelect';

const native = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: native.invoke }));
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn(async () => () => {}) }));
let host: HTMLDivElement;
let root: Root;
const mon = { index: 1, name: 'SYNTH', primary: false, x: 1000, y: -900, w: 1200, h: 900, scale: 1 };
const finished = () => native.invoke.mock.calls.filter(([command]) => command === 'finish_area');
async function pointer(target: Element, type: string, x: number, y: number) {
  await act(async () => target.dispatchEvent(new MouseEvent(type, { bubbles: true, button: 0, clientX: x, clientY: y })));
}
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.stubGlobal('devicePixelRatio', 1);
  Object.defineProperty(HTMLElement.prototype, 'setPointerCapture', { configurable: true, value: vi.fn() });
  native.invoke.mockReset();
  native.invoke.mockImplementation(async command => command === 'magnifier' ? Array(121).fill(0) : undefined);
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

it('keeps a released selection adjustable with keyboard and handles until explicit Enter', async () => {
  const ended = vi.fn();
  await act(async () => root.render(<AreaSelect index={1} mon={mon} onEnd={ended} />));
  const overlay = host.firstElementChild!;
  await pointer(overlay, 'pointerdown', 10, 20);
  await pointer(overlay, 'pointermove', 110, 120);
  await pointer(overlay, 'pointerup', 110, 120);
  expect(finished()).toHaveLength(0);
  expect(ended).not.toHaveBeenCalled();
  expect(host.querySelectorAll('[data-handle]')).toHaveLength(8);
  await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', shiftKey: true })));
  await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' })));
  const handle = host.querySelector('[data-handle="se"]')!;
  await pointer(handle, 'pointerdown', 121, 122);
  await pointer(overlay, 'pointermove', 200, 210);
  await pointer(overlay, 'pointerup', 200, 210);
  expect(finished()).toHaveLength(0);
  expect(host.querySelectorAll('[data-handle]')).toHaveLength(8);
  await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })));
  expect(finished()).toEqual([['finish_area', { index: 1, rect: { x: 1020, y: -879, w: 181, h: 190 } }]]);
  expect(ended).toHaveBeenCalledTimes(1);
});
