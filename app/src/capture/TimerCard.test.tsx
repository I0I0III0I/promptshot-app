// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Overlay } from './Overlay';
const native = vi.hoisted(() => ({ invoke: vi.fn(), listen: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: native.invoke }));
vi.mock('@tauri-apps/api/event', () => ({ listen: native.listen }));
let host: HTMLDivElement, root: Root, start: (e: {payload: unknown}) => void;
const mon = { index: 1, name: 'SYNTH', primary: false, x: -100, y: 0, w: 100, h: 100, scale: 1 };
beforeEach(async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.useFakeTimers({toFake:['setInterval','clearInterval','performance']});
  vi.stubGlobal('requestAnimationFrame', () => 0);
  native.invoke.mockReset(); native.listen.mockReset();
  native.invoke.mockImplementation(async cmd => cmd === 'overlay_monitor' ? mon : undefined);
  native.listen.mockImplementation(async (event, fn) => { if(event === 'capture-start') start=fn; return () => {}; });
  host=document.createElement('div'); document.body.append(host); root=createRoot(host);
  await act(async () => root.render(<Overlay index={1}/>));
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.useRealTimers(); vi.unstubAllGlobals(); });
async function open(id='71', seconds=3) { await act(async () => start({payload:{mode:'timer',active:1,seconds,sessionId:id}})); }
async function key(key: string) { await act(async () => window.dispatchEvent(new KeyboardEvent('keydown',{key}))); }
function button(text: string) { return [...host.querySelectorAll('button')].find(b=>b.textContent?.startsWith(text))!; }
it('fires once at the monotonic deadline with exact generation, not before', async () => {
  await open('71',7);
  await act(async () => vi.advanceTimersByTime(6900));
  expect(native.invoke.mock.calls.filter(([c])=>c==='timer_fire')).toHaveLength(0);
  await act(async () => vi.advanceTimersByTime(100));
  expect(native.invoke).toHaveBeenCalledWith('timer_fire',{sessionId:'71'});
  await act(async () => vi.advanceTimersByTime(2000));
  expect(native.invoke.mock.calls.filter(([c])=>c==='timer_fire')).toHaveLength(1);
});
it.each(['Escape','Annuler'])('cancels before deadline scoped via %s and never fires', async action => {
  await open();
  if(action==='Escape') await key(action); else await act(async () => button(action).click());
  expect(native.invoke).toHaveBeenCalledWith('cancel_capture',{sessionId:'71'});
  await act(async () => vi.advanceTimersByTime(5000));
  expect(native.invoke.mock.calls.some(([c])=>c==='timer_fire')).toBe(false);
});
it('keeps pending UI, prevents double fire, and permits scoped Escape during admission wait', async () => {
  await open(); let resolve!:()=>void;
  native.invoke.mockImplementation(cmd => cmd==='timer_fire'?new Promise<void>(yes=>{resolve=yes;}):Promise.resolve(mon));
  await key('Enter'); await key('Enter');
  expect(host.querySelector('[role="dialog"]')).not.toBeNull();
  expect(native.invoke.mock.calls.filter(([c])=>c==='timer_fire')).toHaveLength(1);
  await key('Escape');
  expect(native.invoke).toHaveBeenCalledWith('cancel_capture',{sessionId:'71'});
  await open('72'); await act(async () => resolve());
  expect(host.querySelector('[data-testid="timer-count"]')?.textContent).toBe('3');
});
it.each(['timer_fire','cancel_capture'])('shows %s rejection and supports explicit retry without disappearing', async cmd => {
  await open(); native.invoke.mockRejectedValueOnce(new Error('SYNTH denied'));
  if(cmd==='timer_fire') await key('Enter'); else await key('Escape');
  // X1 : phrase actionnable, jamais le message brut.
  expect(host.querySelector('[role="alert"]')?.textContent).toMatch(/n’a pas pu partir|Annulation impossible/);
  expect(host.textContent).not.toContain('SYNTH denied');
  expect(host.querySelector('[role="dialog"]')).not.toBeNull();
  await key('Enter');
  expect(native.invoke).toHaveBeenCalledWith('timer_fire',{sessionId:'71'});
});
it('unmount/retrigger cancels the old clock and late rejection cannot alter a new card', async () => {
  await open(); let reject!:(e:Error)=>void;
  native.invoke.mockImplementation(cmd=>cmd==='timer_fire'?new Promise<void>((_,no)=>{reject=no;}):Promise.resolve(mon));
  await key('Enter'); await open('72',7);
  await act(async () => reject(new Error('SYNTH old')));
  expect(host.querySelector('[role="alert"]')).toBeNull();
  await act(async () => vi.advanceTimersByTime(3000));
  expect(native.invoke.mock.calls.filter(([c])=>c==='timer_fire')).toHaveLength(1);
});
it('legacy event without identity fails closed rather than issuing global cancellation', async () => {
  await act(async () => start({payload:{mode:'timer',active:1,seconds:3}}));
  await key('Escape'); await key('Enter');
  expect(native.invoke.mock.calls.some(([c])=>c==='timer_fire'||c==='cancel_capture')).toBe(false);
  expect(host.querySelector('[role="alert"]')?.textContent).toContain('n’est plus actif');
});
it('C12/C6 shows a single count with a progress ring, and the timed zone instead of a full scrim', async () => {
  await act(async () => start({payload:{mode:'timer',active:1,seconds:5,sessionId:'73',rect:{x:-90,y:10,w:40,h:30}}}));
  expect(host.querySelectorAll('[data-testid="timer-count"]')).toHaveLength(1);
  expect(host.querySelector('.ps-timer__ring')).not.toBeNull();
  expect(host.querySelector<HTMLElement>('[data-testid="timer-zone"]')?.style.left).toBe('10px');
  expect(host.textContent).toContain('Zone · 40 × 30 px');
  await act(async () => vi.advanceTimersByTime(2500));
  expect(Number(host.querySelector<SVGCircleElement>('.ps-timer__ring')?.style.strokeDashoffset)).toBeGreaterThan(0);
  await act(async () => vi.advanceTimersByTime(2600));
  expect(native.invoke).toHaveBeenCalledWith('timer_fire',{sessionId:'73'});
});
