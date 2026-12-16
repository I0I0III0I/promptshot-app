// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
const { readFileSync } = await vi.importActual<{ readFileSync: { (path: string, encoding: string): string; (path: string): Uint8Array } }>('node:fs');
const { createHash } = await vi.importActual<{ createHash: (algorithm: string) => { update: (bytes: Uint8Array) => { digest: (encoding: string) => string } } }>('node:crypto');
const pinnedCss = readFileSync('src/pinned/pinned.css', 'utf8');
const native = vi.hoisted(() => ({ invoke: vi.fn(() => Promise.resolve('data:image/png;base64,U1lOVEg=')) }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: native.invoke }));
import { Pinned } from './Pinned';
it('reprend la barre horizontale glass et le NumberField officiel, sans panneau ni titre', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const host = document.createElement('div'); document.body.append(host);
  const root = createRoot(host);
  const style = document.createElement('style'); style.textContent = pinnedCss; document.head.append(style);
  try {
    await act(async () => root.render(<Pinned />));
    const bar = host.querySelector('[role="toolbar"].ps-glass');
    expect(bar).not.toBeNull();
    expect(bar!.closest('.ps-lscroll')).toBeNull(); // Reset/Close must never need horizontal scrolling.
    expect(host.querySelector('.ps-titlebar')).toBeNull();
    expect(bar!.querySelector('.ps-num-pm input[role="spinbutton"]')).not.toBeNull();
    expect(bar!.querySelector('.pt-mini input[aria-label="Opacité"]')).not.toBeNull();
    expect(bar!.querySelector('[data-tauri-drag-region]')).not.toBeNull();
    expect(bar!.querySelector('[aria-label="Fermer"]')).not.toBeNull();
    expect(host.textContent).not.toMatch(/Clic traversant|Relâchez le curseur/);
    expect(getComputedStyle(bar!).height).toBe('40px');
    expect(getComputedStyle(bar!).borderRadius).toBe('12px');
    expect(getComputedStyle(host.querySelector('.pt-img')!).borderRadius).toBe('8px');
    expect(getComputedStyle(host.querySelector('.pt-mini')!).width).toBe('88px');
    expect(getComputedStyle(host.querySelector('.pt-mini__thumb')!).width).toBe('12px');
    expect(host.querySelector('input[role="spinbutton"]')!.getAttribute('aria-valuemax')).toBe('150');
  } finally { await act(async () => root.unmount()); host.remove(); style.remove(); }
});
it('les composants et utilitaires raccordés restent identiques aux blobs officiels c30773c', () => {
  const files = {
    'components/GooeyScroll.tsx': '39b5fb4081b1e465f9b5b06520bd5c0c9e174bc11af98d7ebd3b3062fb79c161',
    'components/NumberField.tsx': '7262eb4a89874d8e1e656e8709de1a6ad33cb24e7abbabf9e61770d06063ff68',
    'lib/liquidPhysics.ts': '640217fb6ab992c24dd1f5c21980caf2152e91bad7e5fc3b8ca9d1ece13f4f62',
    'lib/numberUtils.ts': 'e8900dbccb083bad5c7f9e656c296b2d1147022a0fc119151f475257610934ac',
    'styles/promptshot.css': '3b0dbbe8f5e29419d750442c06406b1269121665b99477b985e809f4a4c3e2c5',
  };
  for (const [file, hash] of Object.entries(files)) {
    const source = readFileSync('../design/promptshot-ui/src/' + file);
    expect(createHash('sha256').update(source).digest('hex')).toBe(hash);
    expect(createHash('sha256').update(readFileSync('src/ds/' + file)).digest('hex')).toBe(hash);
  }
  expect(readFileSync('scripts/sync-ds.mjs', 'utf8')).toContain("'flow', 'lib'");
});
