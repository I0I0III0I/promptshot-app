// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PsRoot } from '../ds/components';
import { Welcome } from './Welcome';
const native = vi.hoisted(() => ({ invoke: vi.fn(), close: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: native.invoke }));
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => ({ close: native.close }) }));
let root: Root, host: HTMLDivElement;
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal('requestAnimationFrame', (cb: () => void) => { cb(); return 0; });
  native.invoke.mockReset(); native.invoke.mockResolvedValue(undefined); native.close.mockReset(); native.close.mockResolvedValue(undefined);
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
const button = (label: string) => Array.from(host.querySelectorAll('button')).find(b => b.textContent === label || b.getAttribute('aria-label') === label)!;

it('dit où est l’app et dessine le raccourci enregistré (S5)', async () => {
  await act(async () => root.render(<PsRoot><Welcome shortcut="Ctrl+Alt+P" /></PsRoot>));
  expect(host.textContent).toContain('PromptShot est prêt');
  expect(host.textContent).toContain('zone de notification');
  // Windows 11 range souvent l’icône sous « ^ » : jamais « près de l’horloge ».
  expect(host.textContent).not.toContain('horloge');
  expect(host.textContent).toContain('si elle est masquée');
  expect(host.querySelector('[aria-label="Ctrl + Alt + P"]')).not.toBeNull();
  expect(native.invoke).toHaveBeenCalledWith('welcome_ready');
});
it('« Essayer maintenant » lance la capture ; Réglages ouvre la fenêtre puis ferme la carte ; Échap ferme', async () => {
  await act(async () => root.render(<PsRoot><Welcome shortcut="Ctrl+Shift+S" /></PsRoot>));
  await act(async () => button('Essayer maintenant').click());
  expect(native.invoke).toHaveBeenCalledWith('welcome_try');
  await act(async () => button('Réglages').click());
  expect(native.invoke).toHaveBeenCalledWith('open_settings');
  expect(native.close).toHaveBeenCalledOnce();
  await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); });
  expect(native.close).toHaveBeenCalledTimes(2);
});
