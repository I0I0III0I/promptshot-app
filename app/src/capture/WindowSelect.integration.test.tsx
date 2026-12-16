// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Overlay } from './Overlay';
const native = vi.hoisted(() => ({ invoke: vi.fn(), listen: vi.fn(), show: vi.fn(), hide: vi.fn(), setFocus: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: native.invoke }));
vi.mock('@tauri-apps/api/event', () => ({ listen: native.listen }));
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => native }));
const mon = { index: 0, name: 'SYNTH', primary: true, x: -500, y: -100, w: 1000, h: 800, scale: 1 };
const selected = { hwnd: 73, title: 'SYNTH owned', x: -480, y: -80, w: 400, h: 300 };
let host: HTMLDivElement, root: Root;
let events: Map<string, Set<(e: { payload: any }) => void>>;
function emit(name: string, payload: unknown) { for (const fn of [...events.get(name) ?? []]) fn({ payload }); }
function button(text: string) { const b = [...host.querySelectorAll('button')].find(e => e.textContent?.includes(text)); expect(b, text).toBeTruthy(); return b!; }
async function open(allInOne = false) {
  await act(async () => root.render(<Overlay index={0} />));
  await act(async () => emit('capture-start', { mode: allInOne ? 'area' : 'window', allInOne, active: 0, windows: [selected] }));
}
async function pick() {
  await act(async () => {
    const surface = host.querySelector('[aria-label="Capture de fenêtre"]')!.parentElement!.parentElement!;
    const e = new Event('pointerdown', { bubbles: true });
    Object.assign(e, { button: 0, clientX: 30, clientY: 30 }); surface.dispatchEvent(e);
  });
}
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  Object.defineProperty(window, 'devicePixelRatio', { value: 1, configurable: true });
  vi.stubGlobal('requestAnimationFrame', () => 0);
  events = new Map();
  for (const fn of Object.values(native)) fn.mockReset();
  native.invoke.mockImplementation(async (cmd,args) => cmd === 'selection_relay' ? {sessionId:args.sessionId,active:0,revision:1,snapshot:null} : cmd === 'overlay_monitor' ? mon : cmd === 'reserve_window_transparent' ? 101 : undefined);
  native.listen.mockImplementation(async (name, fn) => { const set = events.get(name) ?? new Set(); events.set(name, set); set.add(fn); return () => set.delete(fn); });
  native.show.mockResolvedValue(undefined); native.hide.mockResolvedValue(undefined); native.setFocus.mockResolvedValue(undefined);
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
it.each([false,true])('keeps shadow OFF independent of transparent=%s and scopes its delivery to the current native session', async transparent => {
  await open();
  await act(async()=>emit('capture-start',{mode:'window',active:0,sessionId:'22',windows:[selected]}));
  const shadow=host.querySelector<HTMLButtonElement>('[aria-label="Ombre"]')!;
  expect(shadow.getAttribute('aria-checked')).toBe('true');
  await act(async()=>shadow.click());
  if(transparent)await act(async()=>button('Transparente').click());
  expect(shadow.getAttribute('aria-checked')).toBe('false');
  await pick();
  expect(native.invoke).toHaveBeenCalledWith(transparent?'finish_window_transparent':'finish_window',transparent?{requestId:101,sessionId:'22',presentationShadow:false}:{hwnd:73,sessionId:'22',presentationShadow:false});
  if(transparent)expect(shadow.disabled).toBe(true);
  expect(native.invoke.mock.calls.some(([,p])=>p&&('png' in p||'path' in p))).toBe(false);
  await act(async()=>emit('capture-start',{mode:'window',active:0,sessionId:'23',windows:[selected]}));
  expect(host.querySelector('[aria-label="Ombre"]')?.getAttribute('aria-checked')).toBe('true');
});
it('preserves the legacy opaque API payload when no new UI option is supplied',async()=>{
  const {captureApi}=await import('./api');await captureApi.finishWindow(73);
  expect(native.invoke).toHaveBeenCalledWith('finish_window',{hwnd:73});
});
it('freezes the selected window identity and disables source choices while WGC is busy', async () => {
  await open(); await act(async () => button('Transparente').click()); await pick();
  expect(host.querySelector('[data-testid="window-hit"]')).not.toBeNull();
  expect(button('Opaque').closest('fieldset')?.disabled).toBe(true);
  expect(host.textContent).toContain('SYNTH owned');
  await act(async () => {
    const surface = host.querySelector('[aria-label="Capture de fenêtre"]')!.parentElement!.parentElement!;
    const e = new Event('pointermove', { bubbles: true }); Object.assign(e, { clientX: 900, clientY: 700 }); surface.dispatchEvent(e);
  });
  expect(host.querySelector('[data-testid="window-hit"]')).not.toBeNull();
});

it('routes the real All-In-One Window transition into transparent selection without area capture', async () => {
  await open(true);
  native.invoke.mockImplementation(async (cmd, args) => {
    if (cmd === 'overlay_monitor') return mon;
    if (cmd === 'all_in_one_choose') emit('capture-start', { mode: 'window', active: 0, windows: [selected] });
    if (cmd === 'reserve_window_transparent') return 303;
  });
  // C7 : « Fenêtre » bascule immédiatement (plus de clic sur Capturer).
  await act(async () => button('Fenêtre').click());
  await act(async () => button('Transparente').click()); await pick();
  expect(native.invoke).toHaveBeenCalledWith('all_in_one_choose', { mode: 'window', index: 0 });
  expect(native.invoke).toHaveBeenCalledWith('finish_window_transparent', { requestId: 303, presentationShadow: true });
  expect(native.invoke.mock.calls.some(([cmd]) => cmd === 'finish_area')).toBe(false);
  // X1 : plus de paragraphe d'aide technique, l'explication passe en infobulle.
  expect(host.querySelector('[data-tip*="Annoter"]')).not.toBeNull();
  expect(host.querySelector('[aria-label="Ombre"]')?.getAttribute('aria-checked')).toBe('true');
});

it('blocks duplicate pointer/Enter submission synchronously while reserving and after dispatch', async () => {
  await open(); await act(async () => button('Transparente').click());
  let reserve!: (id: number) => void;
  native.invoke.mockImplementation(cmd => cmd === 'reserve_window_transparent' ? new Promise<number>(yes => { reserve = yes; }) : Promise.resolve(mon));
  await act(async () => {
    const surface = host.querySelector('[aria-label="Capture de fenêtre"]')!.parentElement!.parentElement!;
    for (let click = 0; click < 2; click++) {
      const e = new Event('pointerdown', { bubbles: true }); Object.assign(e, { button: 0, clientX: 30, clientY: 30 }); surface.dispatchEvent(e);
    }
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
  });
  expect(native.invoke.mock.calls.filter(([cmd]) => cmd === 'reserve_window_transparent')).toHaveLength(1);
  await act(async () => reserve(404)); await pick();
  expect(native.invoke.mock.calls.filter(([cmd]) => cmd === 'finish_window_transparent')).toHaveLength(1);
});

it.each(['OpaqueSource', 'Unsupported', 'Timeout', 'PermissionDenied'])('exposes %s without an opaque fallback or automatic background', async error => {
  await open(); await act(async () => button('Transparente').click()); await pick();
  await act(async () => emit('window-transparent-error', { requestId: 101, error: `WGC : ${error}` }));
  expect(host.querySelector('[role="alert"]')?.textContent).toContain('transparence');
  expect(host.textContent).not.toContain(error);
  expect(host.querySelector('[role="status"]')).toBeNull();
  await pick();
  expect(native.invoke.mock.calls.filter(([cmd]) => cmd === 'reserve_window_transparent')).toHaveLength(1);
  expect(native.invoke.mock.calls.some(([cmd]) => cmd === 'finish_window')).toBe(false);
  await act(async () => button('Fermer').click());
  expect(host.textContent).toBe('');
});

it('shows native attestation failure and leaves an explicit V1 choice retryable', async () => {
  await open(); await act(async () => button('Transparente').click());
  native.invoke.mockRejectedValueOnce(new Error('WGC : identité/cadre indisponible'));
  await pick();
  expect(host.querySelector('[role="alert"]')?.textContent).toContain('n’a pas pu être capturée');
  await act(async () => button('Opaque').click()); await pick();
  expect(native.invoke).toHaveBeenCalledWith('finish_window', { hwnd: 73, presentationShadow: true });
});

it('sends scoped Escape once after dispatch and waits for correlated cancellation, not its acknowledgement', async () => {
  await open(); await act(async () => button('Transparente').click()); await pick();
  await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); });
  expect(native.invoke.mock.calls.filter(([cmd]) => cmd === 'cancel_window_transparent')).toEqual([['cancel_window_transparent', { requestId: 101 }]]);
  expect(host.querySelector('[role="status"]')).not.toBeNull();
  await act(async () => emit('window-transparent-cancelled', { requestId: 100 }));
  expect(host.querySelector('[role="status"]')).not.toBeNull();
  await act(async () => emit('window-transparent-cancelled', { requestId: 101 }));
  expect(host.textContent).toBe('');
  expect(native.invoke.mock.calls.some(([cmd]) => cmd === 'cancel_capture')).toBe(false);
});

it.each(['resolve', 'reject'] as const)('ignores old reserve %s after retrigger and never cancels the newer selection', async outcome => {
  await open(); await act(async () => button('Transparente').click());
  let yes!: (id: number) => void, no!: (error: Error) => void;
  native.invoke.mockImplementation(cmd => cmd === 'reserve_window_transparent' ? new Promise<number>((resolve, reject) => { yes = resolve; no = reject; }) : Promise.resolve(mon));
  await pick();
  await act(async () => emit('capture-start', { mode: 'window', active: 0, windows: [selected] }));
  await act(async () => outcome === 'resolve' ? yes(505) : no(new Error('SYNTH stale')));
  expect(button('Opaque').getAttribute('aria-checked')).toBe('true');
  expect(host.querySelector('[role="alert"]')).toBeNull();
  expect(native.hide).not.toHaveBeenCalled();
  expect(native.invoke.mock.calls.some(([cmd]) => cmd === 'cancel_capture' || cmd === 'finish_window_transparent')).toBe(false);
  if (outcome === 'resolve') expect(native.invoke).toHaveBeenCalledWith('cancel_window_transparent', { requestId: 505 });
});

it('retires old listeners and scoped ID on retrigger, ignoring every stale terminal event', async () => {
  await open(); await act(async () => button('Transparente').click()); await pick();
  const stale = [...events.get('capture-done')!][0];
  await act(async () => emit('capture-start', { mode: 'window', active: 0, windows: [selected] }));
  expect(native.invoke).toHaveBeenCalledWith('cancel_window_transparent', { requestId: 101 });
  expect(events.get('capture-done')?.size).toBe(0);
  await act(async () => { stale({ payload: { requestId: 101, transparent: true, mode: 'window' } }); emit('window-transparent-error', { requestId: 101, error: 'SYNTH stale' }); emit('window-transparent-cancelled', { requestId: 101 }); });
  expect(button('Opaque').getAttribute('aria-checked')).toBe('true');
  expect(host.querySelector('[role="alert"]')).toBeNull();
  expect(native.hide).not.toHaveBeenCalled();
});

it.each(['capture-done', 'window-transparent-error', 'window-transparent-cancelled'])('handles synchronous %s before dispatch acknowledgement', async name => {
  await open(); await act(async () => button('Transparente').click());
  native.invoke.mockImplementation(async cmd => {
    if (cmd === 'overlay_monitor') return mon;
    if (cmd === 'reserve_window_transparent') return 606;
    if (cmd === 'finish_window_transparent') emit(name, { requestId: 606, mode: 'window', transparent: true, error: 'SYNTH rejected' });
  });
  await pick();
  if (name === 'window-transparent-error') expect(host.querySelector('[role="alert"]')?.textContent).toContain('transparence');
  else { expect(host.textContent).toBe(''); expect(native.show).not.toHaveBeenCalled(); }
});

it.each(['resolve', 'reject'] as const)('ignores a late dispatch %s after a replacement session', async outcome => {
  await open(); await act(async () => button('Transparente').click());
  let yes!: () => void, no!: (e: Error) => void;
  native.invoke.mockImplementation(cmd => cmd === 'reserve_window_transparent' ? Promise.resolve(707) : cmd === 'finish_window_transparent' ? new Promise<void>((resolve, reject) => { yes = resolve; no = reject; }) : Promise.resolve(mon));
  await pick();
  await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })));
  expect(native.invoke).toHaveBeenCalledWith('cancel_window_transparent', { requestId: 707 });
  await act(async () => emit('capture-start', { mode: 'window', active: 0, windows: [selected] }));
  await act(async () => outcome === 'resolve' ? yes() : no(new Error('SYNTH stale dispatch')));
  expect(button('Opaque').getAttribute('aria-checked')).toBe('true');
  expect(host.querySelector('[role="alert"]')).toBeNull();
  expect(native.show).not.toHaveBeenCalled(); expect(native.hide).not.toHaveBeenCalled();
  expect(native.invoke.mock.calls.some(([cmd]) => cmd === 'cancel_capture')).toBe(false);
});

it('releases a subscription that resolves after retrigger before reserving any HWND', async () => {
  await open(); await act(async () => button('Transparente').click());
  let subscribe!: (stop: () => void) => void; const stop = vi.fn();
  native.listen.mockImplementationOnce(() => new Promise<() => void>(yes => { subscribe = yes; }));
  await pick();
  await act(async () => emit('capture-start', { mode: 'window', active: 0, windows: [selected] }));
  await act(async () => subscribe(stop));
  expect(stop).toHaveBeenCalledOnce();
  expect(native.invoke.mock.calls.some(([cmd]) => cmd.includes('transparent'))).toBe(false);
});

it('does not queue renderer visibility work that could finish after a retrigger', async () => {
  await open(); await act(async () => button('Transparente').click());
  native.show.mockImplementationOnce(() => new Promise<void>(() => {}));
  await pick();
  await act(async () => emit('capture-done', { requestId: 101, mode: 'window', transparent: true }));
  await act(async () => emit('capture-start', { mode: 'window', active: 0, windows: [selected] }));
  expect(button('Opaque').getAttribute('aria-checked')).toBe('true');
  expect(native.show).not.toHaveBeenCalled();
  expect(native.hide).not.toHaveBeenCalled(); expect(native.setFocus).not.toHaveBeenCalled();
});

it('keeps cancellation retryable if its scoped IPC is rejected', async () => {
  await open(); await act(async () => button('Transparente').click()); await pick();
  native.invoke.mockRejectedValueOnce(new Error('SYNTH cancel denied'));
  await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })));
  expect(host.querySelector('[role="alert"]')?.textContent).toContain('Annulation impossible');
  await act(async () => button('Annuler').click());
  expect(native.invoke.mock.calls.filter(([cmd]) => cmd === 'cancel_window_transparent')).toHaveLength(2);
  await act(async () => emit('window-transparent-cancelled', { requestId: 101 }));
  expect(host.textContent).toBe('');
});

it('does not reserve/dispatch if event subscription fails, and cleans earlier listeners', async () => {
  await open(); await act(async () => button('Transparente').click());
  native.listen.mockImplementationOnce(native.listen.getMockImplementation()!).mockRejectedValueOnce(new Error('SYNTH listener unavailable'));
  await pick();
  expect(events.get('capture-done')?.size).toBe(0);
  expect(host.querySelector('[role="alert"]')?.textContent).toContain('n’a pas pu être capturée');
  expect(native.invoke.mock.calls.some(([cmd]) => cmd.includes('transparent'))).toBe(false);
});

it('keeps the native selection reusable after cancellation while reservation is pending', async () => {
  await open(); await act(async () => button('Transparente').click());
  let reserve!: (id: number) => void;
  native.invoke.mockImplementation(cmd => cmd === 'reserve_window_transparent' ? new Promise<number>(yes => { reserve = yes; }) : Promise.resolve(mon));
  await pick();
  await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })));
  await act(async () => reserve(202));
  expect(native.invoke).toHaveBeenCalledWith('cancel_window_transparent', { requestId: 202 });
  expect(native.invoke.mock.calls.some(([cmd]) => cmd === 'cancel_capture' || cmd === 'finish_window_transparent')).toBe(false);
  expect(host.querySelector('[aria-label="Capture de fenêtre"]')).not.toBeNull();
  expect(host.querySelector('[role="status"]')).toBeNull();
  expect(host.textContent).toContain('Demande annulée');
  native.invoke.mockResolvedValue(203);
  await pick();
  expect(native.invoke).toHaveBeenCalledWith('finish_window_transparent', { requestId: 203, presentationShadow: true });
});

it('fails closed for a native reservation ID that cannot be represented exactly in JavaScript', async () => {
  await open(); await act(async () => button('Transparente').click());
  native.invoke.mockResolvedValue(Number.MAX_SAFE_INTEGER + 1);
  await pick();
  expect(native.invoke.mock.calls.some(([cmd]) => cmd === 'finish_window_transparent')).toBe(false);
  expect(host.querySelector('[role="alert"]')?.textContent).toContain('n’a pas pu être capturée');
});

it('keeps explicit opaque V1 default and sends only the native selected HWND', async () => {
  await open();
  expect(button('Opaque').getAttribute('aria-checked')).toBe('true');
  await pick();
  expect(native.invoke).toHaveBeenCalledWith('finish_window', { hwnd: 73, presentationShadow: true });
  expect(native.invoke.mock.calls.some(([cmd]) => cmd.includes('transparent'))).toBe(false);
});
it('reserves the native selected HWND, listens before dispatch, and waits for correlated alpha delivery', async () => {
  await open(); await act(async () => button('Transparente').click());
  native.invoke.mockImplementation(async cmd => {
    if (cmd === 'overlay_monitor') return mon;
    if (cmd === 'reserve_window_transparent') return 101;
    if (cmd === 'finish_window_transparent') {
      expect(events.get('capture-done')?.size).toBe(1);
      expect(events.get('window-transparent-error')?.size).toBe(1);
      expect(events.get('window-transparent-cancelled')?.size).toBe(1);
    }
  });
  await pick();
  expect(native.invoke).toHaveBeenCalledWith('reserve_window_transparent', { hwnd: 73 });
  expect(native.invoke).toHaveBeenCalledWith('finish_window_transparent', { requestId: 101, presentationShadow: true });
  expect(host.querySelector('[role="status"]')?.textContent).toContain('Capture de la fenêtre');
  expect(native.show).not.toHaveBeenCalled(); // native retains the initiating HUD continuously
  await act(async () => {
    emit('capture-done', { requestId: 999, transparent: true, mode: 'window' });
    emit('capture-done', { requestId: 101, transparent: false, mode: 'window' });
    emit('capture-done', { requestId: 101, transparent: true, mode: 'area' });
    emit('capture-done', { mode: 'window' }); // normal V1 completion is never WGC success
  });
  expect(host.querySelector('[role="status"]')).not.toBeNull();
  await act(async () => emit('capture-done', { requestId: 101, transparent: true, mode: 'window' }));
  expect(host.textContent).toBe('');
  expect(native.hide).not.toHaveBeenCalled(); // native terminal owns hiding, before publishing completion
  expect(native.invoke.mock.calls.some(([cmd]) => cmd === 'finish_window')).toBe(false);
});
