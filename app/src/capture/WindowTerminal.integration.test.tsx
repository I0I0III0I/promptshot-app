// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Overlay } from './Overlay';
const native = vi.hoisted(() => ({ invoke: vi.fn(), listen: vi.fn(), show: vi.fn(), hide: vi.fn(), setFocus: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: native.invoke }));
vi.mock('@tauri-apps/api/event', () => ({ listen: native.listen }));
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => native }));
let roots: Root[], hosts: HTMLDivElement[], events: Map<string, Set<(e: { payload: any }) => void>>;
const selected = { hwnd: 73, title: 'SYNTH owned', x: 0, y: 0, w: 400, h: 300 };
const emit = (name: string, payload: unknown) => { for (const fn of [...events.get(name) ?? []]) fn({ payload }); };
const button = (i: number, text: string) => [...hosts[i].querySelectorAll('button')].find(b => b.textContent?.includes(text))!;
const start = (sessionId: string) => emit('capture-start', { sessionId, mode: 'window', active: 0, windows: [selected] });
async function pick() {
  await act(async () => button(0, 'Transparente').click());
  await act(async () => {
    const surface = hosts[0].querySelector('[aria-label="Capture de fenêtre"]')!.parentElement!.parentElement!;
    const event = new Event('pointerdown', { bubbles: true });
    Object.assign(event, { button: 0, clientX: 30, clientY: 30 }); surface.dispatchEvent(event);
  });
}
beforeEach(async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.stubGlobal('requestAnimationFrame', () => 0);
  events = new Map(); roots = []; hosts = [];
  for (const fn of Object.values(native)) fn.mockReset();
  native.listen.mockImplementation(async (name, fn) => { const set = events.get(name) ?? new Set(); events.set(name, set); set.add(fn); return () => set.delete(fn); });
  native.invoke.mockImplementation(async (cmd, args) => {
    if (cmd === 'selection_relay') return {sessionId:args.sessionId,active:0,revision:1,snapshot:null};
    if (cmd === 'overlay_monitor') return { index: args.index, primary:args.index===0, x: 0, y: 0, w: 800, h: 600, scale: 1 };
    if (cmd === 'reserve_window_transparent') return 101;
    if (cmd === 'finish_window_transparent') emit('window-transparent-started', { sessionId: '11', requestId: 101, initiator: 'overlay-0' });
  });
  for (let i = 0; i < 2; i++) {
    const host = document.createElement('div'); document.body.append(host); hosts.push(host);
    const root = createRoot(host); roots.push(root);
    await act(async () => root.render(<Overlay index={i} />));
  }
  await act(async () => start('11'));
});
afterEach(async () => { await act(async () => roots.forEach(root => root.unmount())); hosts.forEach(host => host.remove()); vi.unstubAllGlobals(); });
it('consumes the sibling frozen selection at native dispatch while retaining only the initiating progress HUD', async () => {
  await pick();
  expect(hosts[0].querySelector('[role="status"]')).not.toBeNull();
  expect(hosts[1].textContent).toBe('');
  // Native owns visibility, serialized before worker/terminal; no queued renderer show can resurrect a window.
  expect(native.show).not.toHaveBeenCalled(); expect(native.setFocus).not.toHaveBeenCalled();
});
it.each(['capture-done', 'window-transparent-cancelled'])('%s consumes both overlays without unscoped cancellation', async name => {
  await pick();
  await act(async () => emit(name, { requestId: 101, transparent: true, mode: 'window' }));
  expect(hosts.map(host => host.textContent)).toEqual(['', '']);
  expect(native.invoke.mock.calls.some(([cmd]) => cmd === 'cancel_capture')).toBe(false);
  expect(native.show).not.toHaveBeenCalled(); expect(native.hide).not.toHaveBeenCalled();
});
it('retains the consumed initiating error HUD only and closes it explicitly', async () => {
  await pick();
  await act(async () => emit('window-transparent-error', { requestId: 101, error: 'SYNTH Timeout' }));
  expect(hosts[1].textContent).toBe('');
  expect(hosts[0].querySelector('[role="alert"]')?.textContent).toContain('Timeout');
  expect(button(0, 'Opaque').closest('fieldset')?.disabled).toBe(true);
  await act(async () => button(0, 'Fermer').click());
  expect(native.hide).not.toHaveBeenCalled(); // dismissal must be scoped natively, not a late renderer hide
  expect(native.invoke).toHaveBeenCalledWith('cancel_window_transparent', { requestId: 101, dismiss: true });
  expect(hosts.map(host => host.textContent)).toEqual(['', '']);
  expect(native.invoke.mock.calls.some(([cmd]) => cmd === 'cancel_capture')).toBe(false);
});
it('keeps the correlated terminal error when a late dispatch rejection arrives', async () => {
  let reject!: (error: Error) => void;
  native.invoke.mockImplementation((cmd, args) => {
    if (cmd === 'selection_relay') return Promise.resolve({sessionId:args.sessionId,active:0,revision:1,snapshot:null});
    if (cmd === 'overlay_monitor') return Promise.resolve({ index: args.index, primary:args.index===0, x: 0, y: 0, w: 800, h: 600, scale: 1 });
    if (cmd === 'reserve_window_transparent') return Promise.resolve(101);
    if (cmd === 'finish_window_transparent') {
      emit('window-transparent-started', { sessionId: '11', requestId: 101, initiator: 'overlay-0' });
      return new Promise<void>((_, no) => { reject = no; });
    }
    return Promise.resolve();
  });
  await pick();
  await act(async () => emit('window-transparent-error', { requestId: 101, error: 'SYNTH authoritative terminal' }));
  await act(async () => reject(new Error('SYNTH obsolete dispatch reply')));
  expect(hosts[0].querySelector('[role="alert"]')?.textContent).toContain('authoritative terminal');
  expect(hosts[1].textContent).toBe('');
});

it.each(['resolve', 'reject'])('ignores late dispatch %s, old consumption and terminal broadcasts after retrigger', async outcome => {
  let yes!: () => void, no!: (e: Error) => void;
  native.invoke.mockImplementation((cmd, args) => {
    if (cmd === 'selection_relay') return Promise.resolve({sessionId:args.sessionId,active:0,revision:1,snapshot:null});
    if (cmd === 'overlay_monitor') return Promise.resolve({ index: args.index, primary:args.index===0, x: 0, y: 0, w: 800, h: 600, scale: 1 });
    if (cmd === 'reserve_window_transparent') return Promise.resolve(101);
    if (cmd === 'finish_window_transparent') return new Promise<void>((resolve, reject) => { yes = resolve; no = reject; });
    return Promise.resolve();
  });
  await pick(); await act(async () => start('12'));
  await act(async () => {
    emit('window-transparent-started', { sessionId: '11', requestId: 101, initiator: 'overlay-0' });
    emit('capture-done', { requestId: 101, transparent: true, mode: 'window' });
    emit('window-transparent-error', { requestId: 101, error: 'stale' });
    emit('window-transparent-cancelled', { requestId: 101 });
    if (outcome === 'resolve') yes(); else no(new Error('stale'));
  });
  expect(button(0, 'Opaque').getAttribute('aria-checked')).toBe('true');
  expect(hosts[1].querySelector('[aria-label="Source de fenêtre"]')).toBeNull();
  for (let i = 0; i < 2; i++) { expect(hosts[i].firstElementChild).not.toBeNull(); expect(hosts[i].querySelector('[role="alert"]')).toBeNull(); }
  expect(native.show).not.toHaveBeenCalled(); expect(native.hide).not.toHaveBeenCalled();
  expect(native.invoke.mock.calls.some(([cmd]) => cmd === 'cancel_capture')).toBe(false);
});
