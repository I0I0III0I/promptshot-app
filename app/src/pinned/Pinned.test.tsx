// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Pinned } from './Pinned';
const { readFileSync } = await vi.importActual<{ readFileSync: (path: string, encoding: string) => string }>('node:fs');
const pinnedCss = readFileSync('src/pinned/pinned.css', 'utf8');
it('fond du PsRoot transparent seulement pour la flottante, pas pour les contrôles', async () => {
  const style = document.createElement('style');
  style.textContent = `.ps-root { background: rgb(1, 2, 3); } ${pinnedCss}`;
  document.head.append(style);
  host.className = 'ps-root';
  try {
    await act(async () => root.render(<Pinned />));
    expect(getComputedStyle(host).backgroundColor).toBe('rgba(0, 0, 0, 0)');
    await act(async () => root.render(null));
    expect(getComputedStyle(host).backgroundColor).toBe('rgb(1, 2, 3)');
  } finally { style.remove(); }
});
const native = vi.hoisted(() => ({ invoke: vi.fn(), listen: vi.fn(), unlisten: vi.fn(), event: null as null | ((e: { payload: { locked: boolean; revision: number; recoveryReady: boolean } }) => void) }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: native.invoke }));
vi.mock('@tauri-apps/api/event', () => ({ listen: native.listen }));
let host: HTMLDivElement, root: Root;
const close = () => host.querySelector<HTMLButtonElement>('[aria-label="Fermer"]')!;
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  native.invoke.mockReset();
  native.invoke.mockImplementation(c => Promise.resolve(c === 'pinned_lock_status' ? { locked: false, revision: 0, recoveryReady: true } : 'data:image/png;base64,U1lOVEg='));
  native.event = null;
  native.unlisten.mockReset();
  native.listen.mockReset().mockImplementation((_name, callback) => { native.event = callback; return Promise.resolve(native.unlisten); });
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });
it('lit uniquement son snapshot sans ID et permet la fermeture indépendante', async () => {
  await act(async () => root.render(<Pinned />));
  expect(native.invoke.mock.calls).toEqual([['pinned_read']]);
  const img = host.querySelector('img')!;
  expect(img.getAttribute('src')).toBe('data:image/png;base64,U1lOVEg=');
  expect(img.style.objectFit).toBe('contain');
  await act(async () => close().click());
  expect(native.invoke.mock.calls.at(-1)).toEqual(['pinned_close']);
  expect(native.invoke.mock.calls.some(([c]) => c.startsWith('quick_') || c.startsWith('project_'))).toBe(false);
});
it('règle la taille via le caller sans réécrire la source', async () => {
  await act(async () => root.render(<Pinned />));
  await changeRange('Taille', '120');
  expect(native.invoke).toHaveBeenCalledWith('pinned_resize', { percent: 120 });
  expect(host.querySelector('img')!.getAttribute('src')).toBe('data:image/png;base64,U1lOVEg=');
});
const range = (label: string) => host.querySelector<HTMLInputElement>(label === 'Taille' ? 'input[role="spinbutton"]' : `input[aria-label="${label}"]`)!;
const changeRange = async (label: string, value: string) => {
  if (label === 'Taille') await act(async () => range(label).focus());
  await act(async () => {
    const input = range(label);
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  if (label === 'Taille') {
    await act(async () => range(label).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
    await act(async () => range(label).blur());
  }
};
it('opacité image seulement, réinitialisation et contrôles toujours visibles', async () => {
  await act(async () => root.render(<Pinned />));
  expect(range('Opacité')).not.toBeNull();
  await changeRange('Opacité', '20');
  expect(host.querySelector('img')!.style.opacity).toBe('0.2');
  expect(host.querySelector('section')!.style.opacity).toBe('');
  expect(host.querySelector('[role="toolbar"]')!.getAttribute('style')).toBeNull();
  expect(native.invoke.mock.calls).toEqual([['pinned_read']]);
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Réinitialiser taille et opacité"]')!.click());
  expect(host.querySelector('img')!.style.opacity).toBe('1');
  expect(native.invoke).toHaveBeenCalledWith('pinned_resize', { percent: 100 });
});
it('flèches physiques, Maj accélère, sans détourner les sliders ni les modificateurs système', async () => {
  await act(async () => root.render(<Pinned />));
  const section = host.querySelector('section')!;
  expect(section.tabIndex).toBe(0);
  await act(async () => section.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true })));
  expect(native.invoke).toHaveBeenLastCalledWith('pinned_move', { direction: 'left', accelerated: false });
  await act(async () => section.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', shiftKey: true, bubbles: true })));
  expect(native.invoke).toHaveBeenLastCalledWith('pinned_move', { direction: 'up', accelerated: true });
  const count = native.invoke.mock.calls.length;
  await act(async () => {
    range('Taille').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    section.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', ctrlKey: true, bubbles: true }));
    close().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
  });
  expect(native.invoke.mock.calls).toHaveLength(count);
});
it('erreur taille et déplacement visibles et fermeture conservée', async () => {
  native.invoke.mockImplementation(c => c === 'pinned_read' ? Promise.resolve('data:image/png;base64,U1lOVEg=') : Promise.reject('SYNTH géométrie refusée'));
  await act(async () => root.render(<Pinned />));
  await changeRange('Taille', '120');
  expect(range('Taille').getAttribute('aria-valuenow')).toBe('100');
  expect(host.querySelector('[role="alert"]')?.textContent).toContain('Taille impossible');
  await act(async () => host.querySelector('section')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })));
  expect(host.querySelector('[role="alert"]')?.textContent).toContain('Déplacement impossible');
  expect(close()).not.toBeNull();
});
it('coalesce tailles rapides et ignore réponse et travail restant après démontage', async () => {
  let resolve!: () => void;
  native.invoke.mockImplementation(c => c === 'pinned_read' ? Promise.resolve('data:image/png;base64,U1lOVEg=') : new Promise<void>(r => { resolve = r; }));
  await act(async () => root.render(<Pinned />));
  await changeRange('Taille','110');
  await changeRange('Taille','120');
  await changeRange('Taille','150');
  expect(native.invoke.mock.calls.filter(([c]) => c === 'pinned_resize')).toHaveLength(1);
  await act(async () => resolve());
  expect(native.invoke).toHaveBeenLastCalledWith('pinned_resize', { percent: 150 });
  await changeRange('Taille','50');
  await act(async () => root.render(null));
  await act(async () => resolve());
  expect(native.invoke.mock.calls.filter(([c]) => c === 'pinned_resize')).toHaveLength(2);
});
it('affiche erreur de lecture et reste refermable', async () => {
  native.invoke.mockRejectedValue('SYNTH lecture refusée');
  await act(async () => root.render(<Pinned />));
  expect(host.querySelector('[role="alert"]')?.textContent).toContain('SYNTH lecture refusée');
  expect(close()).not.toBeNull();
});
it('erreur image visible', async () => {
  await act(async () => root.render(<Pinned />));
  await act(async () => host.querySelector('img')!.dispatchEvent(new Event('error')));
  expect(host.querySelector('[role="alert"]')?.textContent).toContain('Image indisponible');
});
it('bloque la double fermeture et rend le refus récupérable', async () => {
  let reject!: (reason: string) => void;
  const pending = new Promise<void>((_, r) => { reject = r; });
  native.invoke.mockImplementation(c => c === 'pinned_close' ? pending : Promise.resolve('data:image/png;base64,U1lOVEg='));
  await act(async () => root.render(<Pinned />));
  await act(async () => { close().click(); close().click(); });
  expect(native.invoke.mock.calls.filter(([c]) => c === 'pinned_close')).toHaveLength(1);
  await act(async () => reject('SYNTH fermeture refusée'));
  expect(host.querySelector('[role="alert"]')?.textContent).toContain('SYNTH fermeture refusée');
  await act(async () => close().click());
  expect(native.invoke.mock.calls.filter(([c]) => c === 'pinned_close')).toHaveLength(2);
});
it('ne présente ni contrôle ni prose de clic traversant et ne souscrit plus au verrou', async () => {
  await act(async () => root.render(<Pinned />));
  expect(host.querySelector('[role="switch"]')).toBeNull();
  expect(host.textContent).not.toMatch(/Clic traversant|commande séparée|Bordure opaque|Rendre les flottantes/);
  expect(native.listen).not.toHaveBeenCalled();
  expect(native.invoke.mock.calls).toEqual([['pinned_read']]);
  expect(close()).not.toBeNull();
});
it('révèle intégralement le contrôle focalisé dans le panneau défilant (contrat DOM, pas géométrie)', async () => {
  const reveal = vi.fn();
  const original = HTMLElement.prototype.scrollIntoView;
  HTMLElement.prototype.scrollIntoView = reveal;
  try {
    await act(async () => root.render(<Pinned />));
    for (const control of host.querySelectorAll<HTMLElement>('.ps-pinned__controls button:not(:disabled), .ps-pinned__controls input:not(:disabled)')) {
      await act(async () => control.focus());
      expect(reveal).toHaveBeenLastCalledWith({ block: 'nearest', inline: 'nearest' });
      expect(reveal.mock.instances.at(-1)).toBe(control);
    }
  } finally { HTMLElement.prototype.scrollIntoView = original; }
});
it('le curseur suit le dernier geste sans attendre une ancienne réponse native', async () => {
  let resolve!: () => void;
  const original = native.invoke.getMockImplementation()!;
  native.invoke.mockImplementation((c, ...args) => c === 'pinned_resize' ? new Promise<void>(r => { resolve = r; }) : original(c, ...args));
  await act(async () => root.render(<Pinned />));
  await changeRange('Taille', '110');
  expect(range('Taille').getAttribute('aria-valuenow')).toBe('110');
  await changeRange('Taille', '150');
  expect(range('Taille').getAttribute('aria-valuenow')).toBe('150');
  await act(async () => resolve());
  expect(range('Taille').getAttribute('aria-valuenow')).toBe('150');
  await act(async () => resolve());
});
it('les boutons officiels plus/moins appliquent le pas de 10 sans piste mouvante', async () => {
  await act(async () => root.render(<Pinned />));
  const plus = host.querySelector('[aria-label="Augmenter Taille"]')!;
  await act(async () => plus.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 })));
  await act(async () => window.dispatchEvent(new MouseEvent('pointerup')));
  expect(native.invoke).toHaveBeenLastCalledWith('pinned_resize', { percent: 110 });
  expect(host.querySelector('input[aria-label="Taille"][type="range"]')).toBeNull();
});
it('image accessible directement au clavier et consigne sans jargon', async () => {
  await act(async () => root.render(<Pinned />));
  const image = host.querySelector('img')!;
  expect(image.tabIndex).toBe(0);
  await act(async () => image.click());
  expect(document.activeElement).toBe(image);
  expect(image.title).toContain('Cliquez sur l’image');
  await act(async () => document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })));
  expect(native.invoke).toHaveBeenLastCalledWith('pinned_move', { direction: 'right', accelerated: false });
});
it('ignore une lecture arrivée après démontage', async () => {
  let resolve!: (value: string) => void;
  native.invoke.mockReturnValue(new Promise<string>(r => { resolve = r; }));
  await act(async () => root.render(<Pinned />));
  await act(async () => root.render(null));
  await act(async () => resolve('data:image/png;base64,U1lOVEg='));
  expect(host.textContent).toBe('');
});
