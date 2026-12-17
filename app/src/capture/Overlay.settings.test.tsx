// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { Overlay } from './Overlay';
const native = vi.hoisted(() => ({ invoke: vi.fn(), listen: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: native.invoke }));
vi.mock('@tauri-apps/api/event', () => ({ listen: native.listen }));
let host: HTMLDivElement, root: Root, start: (event: {payload: unknown}) => void;
beforeEach(() => {
 Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }); vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'performance'] });
 vi.stubGlobal('requestAnimationFrame', () => 0);
 native.invoke.mockReset(); native.listen.mockReset();
 native.invoke.mockImplementation(async cmd => cmd === 'overlay_monitor' ? {index:0,x:0,y:0,w:800,h:600,scale:1,primary:true} : []);
 native.listen.mockImplementation(async (name, fn) => { if(name === 'capture-start') start = fn; return () => {}; });
 host = document.createElement('div'); document.body.append(host); root=createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.useRealTimers(); vi.unstubAllGlobals(); });
it.each([[false,false],[true,false],[false,true],[true,true]])('consomme le snapshot natif loupe=%s, viseur=%s', async (showMagnifier,showCrosshair) => {
 await act(async () => root.render(<Overlay index={0} />));
 await act(async () => start({payload:{mode:'area',active:0,showMagnifier,showCrosshair}}));
 await act(async () => host.firstElementChild!.dispatchEvent(new MouseEvent('pointermove',{bubbles:true,clientX:100,clientY:100})));
 expect(!!host.querySelector('[data-testid="loupe"]')).toBe(showMagnifier);
 expect(!!host.querySelector('[data-testid="crosshair-v"]')).toBe(showCrosshair);
 expect(native.invoke.mock.calls.some(([c]) => c === 'magnifier')).toBe(showMagnifier);
});
it('le minuteur consomme 7 secondes et ne déclenche qu’une fois', async () => {
 await act(async () => root.render(<Overlay index={0} />));
 await act(async () => start({payload:{mode:'timer',active:0,seconds:7,sessionId:'81'}}));
 expect(host.querySelector('[data-testid="timer-count"]')?.textContent).toBe('7');
 await act(async () => vi.advanceTimersByTimeAsync(6900));
 expect(native.invoke.mock.calls.filter(([c]) => c==='timer_fire')).toHaveLength(0);
 await act(async () => vi.advanceTimersByTimeAsync(1200));
 expect(native.invoke.mock.calls.filter(([c]) => c==='timer_fire')).toHaveLength(1);
});
