// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
const { readFileSync } = await vi.importActual<{ readFileSync: { (path: string, encoding: string): string; (path: string): Uint8Array } }>('node:fs');
const { createHash } = await vi.importActual<{ createHash: (algorithm: string) => { update: (bytes: Uint8Array) => { digest: (encoding: string) => string } } }>('node:crypto');
const pinnedCss = readFileSync('src/pinned/pinned.css', 'utf8');
// pinned_read renvoie des octets PNG bruts (axe 7), affichés via une URL blob:.
const native = vi.hoisted(() => ({ invoke: vi.fn(() => Promise.resolve(new Uint8Array([0x89, 0x50, 0x4e, 0x47]).buffer)) }));
Object.assign(URL, { createObjectURL: () => 'blob:http://tauri.localhost/SYNTH', revokeObjectURL: () => {} });
vi.mock('@tauri-apps/api/core', () => ({ invoke: native.invoke }));
import { Pinned } from './Pinned';
// C8 : la barre noire opaque I06 au-dessus de l'image est remplacée par la matière flottante commune
// (`.ps-float`) superposée à l'image au survol, comme dans la maquette « Floating Screenshots ».
it('barre de la maquette dans l’image, matière commune, sans panneau ni titre ni clic traversant', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const host = document.createElement('div'); document.body.append(host);
  const root = createRoot(host);
  const style = document.createElement('style'); style.textContent = pinnedCss; document.head.append(style);
  try {
    await act(async () => root.render(<Pinned />));
    const bar = host.querySelector('[role="toolbar"].ps-float');
    expect(bar).not.toBeNull();
    expect(bar!.closest('.pt-frame')).not.toBeNull();
    expect(host.querySelector('.ps-titlebar')).toBeNull();
    for (const label of ['Fermer', 'Opacité', 'Copier', 'Annoter', 'Plus d’options']) expect(bar!.querySelector(`[aria-label^="${label}"]`)).not.toBeNull();
    expect(host.textContent).not.toMatch(/Clic traversant|Relâchez le curseur|Verrouill/);
    expect(getComputedStyle(bar!).height).toBe('36px');
    expect(getComputedStyle(host.querySelector('.pt-frame')!).borderRadius).toBe('6px');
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
    // promptshot.css n'est plus figé : le chantier premium y ajoute des jetons (section 10, matière flottante).
  };
  for (const [file, hash] of Object.entries(files)) {
    // Les blobs officiels sont en LF ; une extraction Windows (autocrlf) les livre en CRLF.
    const lf = (bytes: Uint8Array) => new TextEncoder().encode(new TextDecoder().decode(bytes).replace(/\r\n/g, '\n'));
    expect(createHash('sha256').update(lf(readFileSync('../design/promptshot-ui/src/' + file))).digest('hex')).toBe(hash);
    expect(createHash('sha256').update(lf(readFileSync('src/ds/' + file))).digest('hex')).toBe(hash);
  }
  expect(readFileSync('scripts/sync-ds.mjs', 'utf8')).toContain("'flow', 'lib'");
});
