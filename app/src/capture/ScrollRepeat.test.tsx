// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Overlay } from './Overlay';
const native = vi.hoisted(() => ({ invoke: vi.fn(), listen: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: native.invoke }));
vi.mock('@tauri-apps/api/event', () => ({ listen: native.listen }));
const listeners = new Map<string, Set<(event: any) => void>>();
let host: HTMLDivElement, root: Root;
const mon = { index: 0, name: 'SYNTH', primary: true, x: 0, y: 0, w: 1920, h: 1080, scale: 1 };
const send = async (name: string, payload: unknown) => act(async () => {
  for (const listener of [...(listeners.get(name) ?? [])]) listener({ payload });
});
const pane = (index: number) => host.querySelector(`[data-screen="${index}"]`)!;
const button = (text: string) => [...pane(0).querySelectorAll('button')].find(b => b.textContent?.includes(text))!;
beforeEach(async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.stubGlobal('requestAnimationFrame', () => 0);
  listeners.clear(); native.invoke.mockReset(); native.listen.mockReset();
  native.invoke.mockImplementation(async (cmd, args) => cmd === 'overlay_monitor' ? { ...mon, index: args.index } : undefined);
  native.listen.mockImplementation(async (name, fn) => {
    const set = listeners.get(name) ?? new Set(); set.add(fn); listeners.set(name, set);
    return () => set.delete(fn);
  });
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  await act(async () => root.render(<><div data-screen="0"><Overlay index={0}/></div><div data-screen="1"><Overlay index={1}/></div></>));
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
const select = (sessionId: string) => send('capture-start', { sessionId, mode: 'area', active: 0, allInOne: true, showMagnifier: false });
const admitted = (sessionId: string, axis = 'vertical') => send('scroll-started', { sessionId, initiator: 'overlay-0', axis });
it('repeats stop then start with two real overlays; old terminals and late stop reply cannot clear the new HUD', async () => {
  await select('1'); await admitted('1', 'horizontal');
  expect(pane(0).querySelector('[role="toolbar"]')?.getAttribute('data-tip')).toContain('Défilement horizontal'); expect(pane(1).textContent).toBe('');
  await send('scroll-progress', { sessionId: '1', status: 'first' });
  await send('scroll-progress', { sessionId: '1', status: 'moved' });
  let finish!: () => void;
  native.invoke.mockImplementation((cmd) => cmd === 'scroll_stop' ? new Promise<void>(resolve => { finish = resolve; }) : Promise.resolve(mon));
  await act(async () => button('Terminer').click());
  expect(native.invoke).toHaveBeenCalledWith('scroll_stop', { sessionId: '1' });
  await send('scroll-ended', { sessionId: '1' });
  expect(pane(0).textContent).toBe('');
  await select('2'); await admitted('2');
  await send('scroll-ended', { sessionId: '1' });
  await send('scroll-started', { sessionId: '1', initiator: 'overlay-1', axis: 'horizontal' });
  await act(async () => finish());
  expect(pane(0).querySelector('[role="toolbar"]')?.getAttribute('data-tip')).toContain('Défilement vertical');
  expect(pane(1).textContent).toBe('');
  expect(button('Acquérir la vue')).toBeUndefined();
  expect(button('Annuler').disabled).toBe(false);
  // Renderer lifecycle never sends an unscoped native hide/cancel on unmount.
  expect(native.invoke.mock.calls.some(([cmd]) => ['cancel_capture', 'hide', 'show'].includes(cmd))).toBe(false);
});
it('repeats cancellation and refuses old progress without remounting the current axis', async () => {
  await select('1'); await admitted('1');
  await act(async () => button('Annuler').click());
  expect(native.invoke).toHaveBeenCalledWith('scroll_cancel', { sessionId: '1' });
  await send('scroll-ended', { sessionId: '1' });
  await select('2'); await admitted('2', 'horizontal');
  await admitted('2', 'vertical');
  await send('scroll-progress', { sessionId: '1', status: 'error', error: 'obsolete' });
  await send('scroll-ended', { sessionId: '1' });
  expect(pane(0).querySelector('[role="toolbar"]')?.getAttribute('data-tip')).toContain('Défilement horizontal');
  expect(pane(0).textContent).not.toContain('obsolete'); expect(pane(1).textContent).toBe('');
});
