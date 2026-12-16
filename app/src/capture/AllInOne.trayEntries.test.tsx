// @vitest-environment jsdom
// S3 : « Défilante » et « Copier du texte » du menu de notification ouvrent le tout-en-un sur le bon mode.
// Vrais Overlay/AIO/DS ; seule la frontière IPC native est doublée.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
const native = vi.hoisted(() => ({ invoke: vi.fn(), listen: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: native.invoke }));
vi.mock('@tauri-apps/api/event', () => ({ listen: native.listen }));
import { Overlay } from './Overlay';
import { COPY_TOAST_MS } from './AllInOneHud';
import { drawDefault } from './aioTestKit';

let host: HTMLDivElement, root: Root, start: (e: { payload: unknown }) => void;
const mon = { index: 0, name: 'SYNTH', primary: true, x: 0, y: 0, w: 2560, h: 1440, scale: 1 };
const clipboard = vi.fn();
const button = (text: string) => Array.from(host.querySelectorAll('button')).find(b => b.textContent?.includes(text));
const checked = () => host.querySelector('[aria-label="Mode de capture"] [aria-checked="true"]')?.textContent;
const calls = (cmd: string) => native.invoke.mock.calls.filter(([c]) => c === cmd);
async function open(extra: Record<string, unknown>) {
  await act(async () => root.render(<Overlay index={0} />));
  await act(async () => start({ payload: { sessionId: '7', mode: 'area', active: 0, allInOne: true, showMagnifier: false, showCrosshair: false, ...extra } }));
}

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  Object.defineProperty(window, 'devicePixelRatio', { value: 1, configurable: true });
  vi.stubGlobal('requestAnimationFrame', () => 0);
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: clipboard } });
  clipboard.mockReset();
  native.invoke.mockReset(); native.listen.mockReset();
  native.listen.mockImplementation(async (event, fn) => { if (event === 'capture-start') start = fn; return () => {}; });
  native.invoke.mockImplementation(async (cmd, args) => cmd === 'overlay_monitor' ? mon
    : cmd === 'all_in_one_copy_text' ? { sessionId: args.sessionId, lines: 3, language: 'fr-FR' } : undefined);
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); vi.useRealTimers(); });

it('opens directly on Défilement when the tray asks for a scrolling capture', async () => {
  await open({ initialMode: 'scroll' });
  expect(checked()).toBe('Défilement');
  expect(host.querySelector('[aria-label="Axe de défilement"]')).not.toBeNull();
  await drawDefault(host, mon);
  await act(async () => button('Capturer')!.click());
  expect(calls('scroll_start')).toHaveLength(1);
  expect(calls('scroll_start')[0][1]).toMatchObject({ sessionId: '7', index: 0 });
});

it('copies recognized text natively, confirms with a toast, then ends without the recognition panel', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout'] });
  await open({ initialMode: 'ocr', copyText: true });
  expect(checked()).toBe('Texte');
  await drawDefault(host, mon);
  await act(async () => button('Copier le texte')!.click());
  expect(calls('all_in_one_copy_text')).toHaveLength(1);
  expect(calls('all_in_one_copy_text')[0][1]).toMatchObject({ sessionId: '7', index: 0, rect: { w: 1280, h: 720 } });
  // Le natif choisit la langue et écrit le presse-papiers ; ni panneau ni API presse-papiers du navigateur.
  expect(calls('all_in_one_ocr')).toHaveLength(0);
  expect(clipboard).not.toHaveBeenCalled();
  expect(host.querySelector('[aria-label="Reconnaissance locale"]')).toBeNull();
  expect(host.querySelector('[role="status"]')?.textContent).toBe('Texte copié · 3 lignes');
  expect(host.querySelector('[data-testid="aio-surface"]')).toBeNull();
  await act(async () => { vi.advanceTimersByTime(COPY_TOAST_MS); });
  expect(host.textContent).toBe('');
});

it.each([
  ['no_text', 'Aucun texte reconnu dans cette zone. Tracez une autre zone.'],
  ['clipboard_unavailable', 'Le presse-papiers est occupé par une autre application. Réessayez.'],
  ['ocr_failed', 'La reconnaissance du texte a échoué. Réessayez.'],
])('keeps the selection editable with a human message on %s', async (code, message) => {
  native.invoke.mockImplementation(async cmd => cmd === 'overlay_monitor' ? mon
    : cmd === 'all_in_one_copy_text' ? Promise.reject({ code, message: 'PRIVATE RAW ERROR' }) : undefined);
  await open({ initialMode: 'ocr', copyText: true });
  await drawDefault(host, mon);
  await act(async () => button('Copier le texte')!.click());
  expect(host.querySelector('[role="alert"]')?.textContent).toBe(message);
  expect(host.textContent).not.toContain('PRIVATE RAW');
  expect(button('Copier le texte')!.disabled).toBe(false);
  await act(async () => button('Copier le texte')!.click());
  expect(calls('all_in_one_copy_text')).toHaveLength(2);
});

it('keeps the ordinary all-in-one (Zone, recognition panel) without an initial mode', async () => {
  await open({});
  expect(checked()).toBe('Zone');
  await act(async () => button('Texte')!.click());
  expect(button('Reconnaître le texte')).toBeDefined();
  expect(button('Copier le texte')).toBeUndefined();
});
