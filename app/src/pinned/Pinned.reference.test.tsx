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
// Empreintes des fichiers du DS (contenu normalisé LF : indépendant de core.autocrlf).
// Mises à jour par le lot B premium : barre de défilement fine et neutre (E10).
it('les composants et utilitaires raccordés restent identiques aux blobs officiels du design system', () => {
  const files = {
    'components/GooeyScroll.tsx': '942f66e572749d8b5d2b526a4338812f6005383660015424a54058dab38eb1cb',
    'components/NumberField.tsx': '7262eb4a89874d8e1e656e8709de1a6ad33cb24e7abbabf9e61770d06063ff68',
    'lib/liquidPhysics.ts': '0b9374ff2e5bbea3bc35fb3fcc688aeb4a67eef8f225a72cc815afa7f4ba0caf',
    'lib/numberUtils.ts': 'e8900dbccb083bad5c7f9e656c296b2d1147022a0fc119151f475257610934ac',
    'styles/promptshot.css': '46b1a8a9139a35b5ecf10fdd56e3a255204226dac90a3cfba119a10ee685fc2d',
  };
  for (const [file, hash] of Object.entries(files)) {
    const lf = (bytes: Uint8Array) => new TextEncoder().encode(new TextDecoder().decode(bytes).replace(/\r\n/g, '\n'));
    const source = readFileSync('../design/promptshot-ui/src/' + file);
    expect(createHash('sha256').update(lf(source)).digest('hex')).toBe(hash);
    expect(createHash('sha256').update(lf(readFileSync('src/ds/' + file))).digest('hex')).toBe(hash);
  }
  expect(readFileSync('scripts/sync-ds.mjs', 'utf8')).toContain("'flow', 'lib'");
});
