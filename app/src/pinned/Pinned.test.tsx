// @vitest-environment jsdom
// C3/C4/C13 : réécrit. L'ancien contrat (fenêtre fixe 640×480 = « 100 % », barre noire séparée au-dessus,
// NumberField 50–150 %, liseré lime permanent, erreurs brutes) est remplacé par : 100 % = pixels réels,
// barre au survol dans l'image, menu contextuel, poignée réelle, messages lisibles.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Pinned, PAD } from './Pinned';
const { readFileSync } = await vi.importActual<{ readFileSync: (path: string, encoding: string) => string }>('node:fs');
const pinnedCss = readFileSync('src/pinned/pinned.css', 'utf8');
const native = vi.hoisted(() => ({ invoke: vi.fn(), startDragging: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: native.invoke }));
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => ({ startDragging: native.startDragging }) }));
let host: HTMLDivElement, root: Root;
// Axe 7 : pinned_read renvoie les octets PNG bruts ; la flottante les affiche via une URL blob:.
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x53, 0x59, 0x4e]).buffer;
const SRC = 'blob:http://tauri.localhost/SYNTH-pinned';
const blobs = vi.hoisted(() => ({ create: vi.fn(), revoke: vi.fn() }));
const button = (label: string) => host.querySelector<HTMLButtonElement>(`[aria-label^="${label}"]`)!;
const section = () => host.querySelector<HTMLElement>('.ps-pinned')!;
const key = (k: string, extra: KeyboardEventInit = {}) => act(async () => { section().dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, ...extra })); });
function viewport(w: number, h: number, dpr = 1) {
  Object.defineProperty(window, 'innerWidth', { value: w, configurable: true });
  Object.defineProperty(window, 'innerHeight', { value: h, configurable: true });
  Object.defineProperty(window, 'devicePixelRatio', { value: dpr, configurable: true });
}
async function render(natural = { w: 800, h: 450 }) {
  await act(async () => root.render(<Pinned />));
  const img = host.querySelector('img')!;
  Object.defineProperty(img, 'naturalWidth', { value: natural.w, configurable: true });
  Object.defineProperty(img, 'naturalHeight', { value: natural.h, configurable: true });
  await act(async () => { img.dispatchEvent(new Event('load')); });
}
beforeEach(() => {
  blobs.create.mockReset().mockReturnValue(SRC); blobs.revoke.mockReset();
  Object.assign(URL, { createObjectURL: blobs.create, revokeObjectURL: blobs.revoke });
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  viewport(800 + 2 * PAD, 450 + 2 * PAD);
  native.invoke.mockReset(); native.startDragging.mockReset().mockResolvedValue(undefined);
  native.invoke.mockImplementation(c => Promise.resolve(c === 'pinned_read' ? PNG : c === 'pinned_action' ? null : undefined));
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

it('fond du PsRoot transparent seulement pour la flottante', async () => {
  const style = document.createElement('style');
  style.textContent = `.ps-root { background: rgb(1, 2, 3); } ${pinnedCss}`;
  document.head.append(style); host.className = 'ps-root';
  try {
    await act(async () => root.render(<Pinned />));
    expect(getComputedStyle(host).backgroundColor).toBe('rgba(0, 0, 0, 0)');
    await act(async () => root.render(null));
    expect(getComputedStyle(host).backgroundColor).toBe('rgb(1, 2, 3)');
  } finally { style.remove(); }
});
it('lit uniquement son snapshot sans ID et se ferme indépendamment', async () => {
  await render();
  expect(native.invoke.mock.calls).toEqual([['pinned_read']]);
  expect(host.querySelector('img')!.getAttribute('src')).toBe(SRC);
  await act(async () => button('Fermer').click());
  expect(native.invoke.mock.calls.at(-1)).toEqual(['pinned_close']);
  expect(native.invoke.mock.calls.some(([c]) => c.startsWith('quick_') || c.startsWith('project_'))).toBe(false);
});
it('C3 : la taille affichée se déduit des pixels réels (100 % = 1 px image par px physique), à tout DPI', async () => {
  await render();
  expect(host.querySelector('[data-testid="pinned-info"]')?.textContent).toBe('800 × 450 · 100 %');
  // 150 % d'échelle Windows : 400 px CSS = 600 px physiques = 75 % d'une image de 800 px.
  viewport(400 + 2 * PAD, 225 + 2 * PAD, 1.5);
  await act(async () => { window.dispatchEvent(new Event('resize')); });
  expect(host.querySelector('[data-testid="pinned-info"]')?.textContent).toBe('800 × 450 · 75 %');
});
it('C3 : taille d’origine (0), Ctrl+molette et poignée gardent le ratio par construction', async () => {
  viewport(400 + 2 * PAD, 225 + 2 * PAD);
  await render();
  await key('0');
  expect(native.invoke).toHaveBeenCalledWith('pinned_resize', { percent: 100 });
  await act(async () => { section().dispatchEvent(Object.assign(new WheelEvent('wheel', { deltaY: -100, ctrlKey: true, bubbles: true, cancelable: true }))); });
  expect(native.invoke).toHaveBeenLastCalledWith('pinned_resize', { percent: 110 });
  native.invoke.mockClear();
  const grip = host.querySelector<HTMLElement>('.pt-grip')!;
  Object.assign(grip, { setPointerCapture: vi.fn(), releasePointerCapture: vi.fn() });
  const ptr = (type: string, screenX: number) => act(async () => { const e = new Event(type, { bubbles: true }); Object.assign(e, { button: 0, pointerId: 3, screenX }); grip.dispatchEvent(e); });
  await ptr('pointerdown', 500); await ptr('pointermove', 700); await ptr('pointerup', 700);
  // Image de 400 px CSS + 200 px glissés = 600 px pour 800 px réels → 75 % ; la hauteur suit le ratio côté natif.
  expect(native.invoke.mock.calls.filter(([c]) => c === 'pinned_resize')[0]).toEqual(['pinned_resize', { percent: 75 }]);
  expect(native.startDragging).not.toHaveBeenCalled();
});
it('C4 : Copier et Annoter dans la barre, avec retour visible', async () => {
  await render();
  await act(async () => button('Copier').click());
  expect(native.invoke).toHaveBeenCalledWith('pinned_action', { action: 'copy' });
  expect(host.querySelector('.pt-notice')?.textContent).toBe('Copiée');
  await act(async () => button('Annoter').click());
  expect(native.invoke).toHaveBeenCalledWith('pinned_action', { action: 'annotate' });
  await key('c', { ctrlKey: true });
  expect(native.invoke.mock.calls.filter(([c, a]) => c === 'pinned_action' && a.action === 'copy')).toHaveLength(2);
});
it('C4 : menu contextuel de la maquette, sans verrouillage ni clic traversant', async () => {
  await render();
  await act(async () => { section().dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 30, clientY: 40 })); });
  const menu = host.querySelector('[role="menu"]')!;
  const labels = [...menu.querySelectorAll('button')].map(b => b.textContent);
  for (const l of ['Toujours au premier plan', 'Taille d’origine', 'Copier', 'Enregistrer', 'Annoter', 'Fermer']) expect(labels.some(t => t?.startsWith(l))).toBe(true);
  expect(menu.textContent).not.toMatch(/Verrouiller|traversant/);
  await act(async () => [...menu.querySelectorAll('button')].find(b => b.textContent?.startsWith('Toujours'))!.click());
  expect(native.invoke).toHaveBeenCalledWith('pinned_action', { action: 'topmost', on: false });
  expect(host.querySelector('[role="menu"]')).toBeNull();
  await act(async () => { section().dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 30, clientY: 40 })); });
  await key('Escape');
  expect(host.querySelector('[role="menu"]')).toBeNull();
  expect(native.invoke.mock.calls.some(([c]) => c === 'pinned_close')).toBe(false);
  await act(async () => [...host.querySelectorAll('[role="menu"] button')].length);
});
it('glisser l’image déplace la fenêtre ; flèches 1 px, Maj 10 px', async () => {
  await render();
  await act(async () => { const e = new Event('pointerdown', { bubbles: true }); Object.assign(e, { button: 0 }); host.querySelector('img')!.dispatchEvent(e); });
  expect(native.startDragging).toHaveBeenCalledTimes(1);
  await key('ArrowLeft');
  expect(native.invoke).toHaveBeenCalledWith('pinned_move', { direction: 'left', accelerated: false });
  await key('ArrowDown', { shiftKey: true });
  expect(native.invoke).toHaveBeenCalledWith('pinned_move', { direction: 'down', accelerated: true });
});
it('coalesce les tailles rapides et ignore le travail restant après démontage', async () => {
  let resolve!: () => void;
  native.invoke.mockImplementation(c => c === 'pinned_read' ? Promise.resolve(PNG) : new Promise<void>(r => { resolve = r; }));
  await render();
  await key('+', { ctrlKey: true }); await key('+', { ctrlKey: true }); await key('+', { ctrlKey: true });
  expect(native.invoke.mock.calls.filter(([c]) => c === 'pinned_resize')).toHaveLength(1);
  await act(async () => resolve());
  expect(native.invoke).toHaveBeenLastCalledWith('pinned_resize', { percent: 130 });
  await key('-', { ctrlKey: true });
  await act(async () => root.render(null));
  await act(async () => resolve());
  expect(native.invoke.mock.calls.filter(([c]) => c === 'pinned_resize')).toHaveLength(2);
});
it('X1 : erreurs lisibles (jamais le message brut) et fenêtre toujours refermable', async () => {
  native.invoke.mockRejectedValue('SYNTH lecture refusée');
  await act(async () => root.render(<Pinned />));
  expect(host.querySelector('[role="alert"]')?.textContent).toContain('plus disponible');
  expect(host.textContent).not.toContain('SYNTH');
  expect(button('Fermer')).not.toBeNull();
});
it('X1 : copie refusée par le presse-papiers → phrase actionnable', async () => {
  await render();
  native.invoke.mockImplementation(c => c === 'pinned_action' ? Promise.reject('presse-papiers : OpenClipboard 0x800401D0') : Promise.resolve());
  await act(async () => button('Copier').click());
  expect(host.querySelector('[role="alert"]')?.textContent).toContain('presse-papiers est utilisé');
  expect(host.textContent).not.toContain('0x800401D0');
});
it('bloque la double fermeture et rend le refus récupérable', async () => {
  let reject!: (reason: string) => void;
  const pending = new Promise<void>((_, r) => { reject = r; });
  native.invoke.mockImplementation(c => c === 'pinned_close' ? pending : Promise.resolve(PNG));
  await render();
  await act(async () => { button('Fermer').click(); button('Fermer').click(); });
  expect(native.invoke.mock.calls.filter(([c]) => c === 'pinned_close')).toHaveLength(1);
  await act(async () => reject('SYNTH refus'));
  expect(host.querySelector('[role="alert"]')).not.toBeNull();
  native.invoke.mockImplementation(() => Promise.resolve());
  await act(async () => button('Fermer').click());
  expect(native.invoke.mock.calls.filter(([c]) => c === 'pinned_close')).toHaveLength(2);
});
it('C13 : liseré et poignée seulement au survol/focus, poignée réellement active', () => {
  expect(pinnedCss).toMatch(/\.pt-frame::after[^}]*opacity: 0/);
  expect(pinnedCss).toMatch(/\.pt-frame:hover \.pt-grip \{ opacity: 1; \}/);
  expect(pinnedCss).not.toMatch(/pointer-events: none; visibility: hidden/);
});
it('ignore une lecture arrivée après démontage', async () => {
  let resolve!: (v: ArrayBuffer) => void;
  native.invoke.mockImplementation(() => new Promise(r => { resolve = r; }));
  await act(async () => root.render(<Pinned />));
  await act(async () => root.render(null));
  await act(async () => resolve(PNG));
  expect(host.querySelector('img')).toBeNull();
  expect(blobs.create).not.toHaveBeenCalled();
});
it('axe 7 : affiche les octets bruts via une URL blob: libérée au démontage', async () => {
  await render();
  expect(blobs.create).toHaveBeenCalledTimes(1);
  const blob = blobs.create.mock.calls[0][0] as Blob;
  expect(blob.type).toBe('image/png');
  expect(new Uint8Array(await blob.arrayBuffer())).toEqual(new Uint8Array(PNG));
  expect(blobs.revoke).not.toHaveBeenCalled();
  await act(async () => root.render(null));
  expect(blobs.revoke).toHaveBeenCalledWith(SRC);
});
it('lecture refusée : journalisée et expliquée, jamais avalée', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    native.invoke.mockImplementation(() => Promise.reject('aucun original attribué à cette fenêtre'));
    await act(async () => root.render(<Pinned />));
    expect(host.querySelector('[role="alert"]')?.textContent).toBe('Cette capture n’est plus disponible.');
    expect(log).toHaveBeenCalledWith('[PromptShot] lecture de la flottante', 'aucun original attribué à cette fenêtre');
  } finally { log.mockRestore(); }
});
