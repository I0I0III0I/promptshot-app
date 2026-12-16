// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QuickAccess } from './QuickAccess';
import { defaults } from '../settings/model';

const native = vi.hoisted(() => ({ invoke: vi.fn(), listen: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: native.invoke }));
vi.mock('@tauri-apps/api/event', () => ({ listen: native.listen }));
const item = { id: 1, w: 800, h: 600, bytes: 1200, at: 0, mode: 'area', saved: null as string | null, copied: false };
let host: HTMLDivElement;
let root: Root;
let seconds = 1;
let changed: (event: { payload: typeof item[] }) => void;
const calls = (command: string) => native.invoke.mock.calls.filter(([c]) => c === command);
const button = (label: string) => Array.from(host.querySelectorAll('button')).find(b => b.getAttribute('aria-label') === label || b.textContent === label)!;
async function mount() { await act(async () => root.render(<QuickAccess />)); }
async function tick(ms: number) { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); }
async function click(label: string) { await act(async () => button(label).click()); }

beforeEach(() => {
  vi.useFakeTimers();
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  native.invoke.mockReset(); native.listen.mockReset(); seconds = 1;
  native.invoke.mockImplementation(async (command: string) => {
    if (command === 'quick_list') return [item];
    if (command === 'get_settings') return { ...defaults(), quickAccessSeconds: seconds };
  });
  native.listen.mockImplementation(async (name: string, callback: typeof changed) => {
    if (name === 'quick-changed') changed = callback;
    return () => {};
  });
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('Quick Access — composants réels, frontière Tauri simulée', () => {
  // C15 : la mention technique permanente (« Original sans effet… ») a quitté la carte ; l'ombre n'est citée
  // que dans le panneau Infos, en surimpression (la carte garde sa hauteur : la pile ne saute pas).
  it('ombre de présentation : aucune mention sur la carte, citée dans Infos ; aperçu/copie/enregistrement sur l’original', async () => {
    const original=native.invoke.getMockImplementation()!;
    native.invoke.mockImplementation((cmd,args)=>cmd==='quick_list'?Promise.resolve([{...item,presentationShadow:true}]):original(cmd,args));
    await mount();
    expect(host.textContent).not.toMatch(/Original sans effet|Arrière-plan/);
    await click('Infos');
    expect(host.querySelector('[data-testid="qa-info"]')?.textContent).toContain('Ombre ajoutée dans Annoter');
    expect(host.querySelector('[data-testid="qa-info"]')?.closest('.qa-card')).not.toBeNull();
    await click('Infos');
    expect(host.querySelector('img')?.getAttribute('src')).toBe('http://quick.localhost/1');
    await click('Copier');await click('Enregistrer');await click('Annoter');
    expect(calls('quick_copy')[0][1]).toEqual({id:1});expect(calls('quick_save')[0][1]).toEqual({id:1});expect(calls('quick_annotate')[0][1]).toEqual({id:1});
  });
  it('arrondit la taille mesurée vers le haut pour ne pas couper un toast fractionnaire', async () => {
    const measure = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(() => new DOMRect(0, 0, 272, 442.125));
    const width = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(272);
    const height = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(442);
    try {
      await mount();
      expect(calls('quick_layout').at(-1)?.[1]).toMatchObject({ w: 272, h: 443 });
    } finally { measure.mockRestore(); width.mockRestore(); height.mockRestore(); }
  });

  it('ne perd pas les changements de préférences pendant une lecture initiale lente', async () => {
    let resolve!: (value: unknown) => void;
    const pending = new Promise(r => { resolve = r; });
    let preferences!: (event: { payload: unknown }) => void;
    const original = native.invoke.getMockImplementation()!;
    native.invoke.mockImplementation((name, args) => name === 'get_settings' ? pending : original(name, args));
    native.listen.mockImplementation(async (name, fn) => {
      if (name === 'settings-changed') preferences = fn;
      if (name === 'quick-changed') changed = fn;
      return () => {};
    });
    await mount();
    await act(async () => preferences({ payload: { ...defaults(), quickAccessSize: 'large', quickAccessSeconds: 0 } }));
    await act(async () => resolve({ ...defaults(), quickAccessSize: 'small', quickAccessSeconds: 1 }));
    expect((host.querySelector('.qa-stack') as HTMLElement).style.width).toBe('336px');
    await tick(2000); expect(calls('quick_close')).toHaveLength(0);
  });
  it('conserve la pause survol/infos et le délai restant à la reprise', async () => {
    await mount(); await tick(400);
    const card = host.querySelector('[data-testid="qa-card"]')!;
    await act(async () => card.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })));
    await tick(2000);
    expect(calls('quick_close')).toHaveLength(0);
    await click('Infos');
    await act(async () => card.dispatchEvent(new MouseEvent('mouseout', { bubbles: true })));
    await tick(2000);
    expect(calls('quick_close')).toHaveLength(0);
    await click('Infos'); await tick(400);
    expect(calls('quick_close')).toHaveLength(0);
    await tick(300);
    expect(calls('quick_close')).toHaveLength(1);
  });

  it('ne ferme jamais automatiquement si le délai vaut zéro', async () => {
    seconds = 0; await mount(); await tick(60000);
    expect(calls('quick_close')).toHaveLength(0);
    expect(host.querySelector('.qa-progress')).toBeNull();
  });

  it('libère le verrou après un rejet différé et garde une seule erreur lors des reprises échouées', async () => {
    let reject!: (reason: Error) => void;
    const pending = new Promise<void>((_, r) => { reject = r; });
    const original = native.invoke.getMockImplementation()!;
    native.invoke.mockImplementation((name, args) => name === 'quick_copy' ? pending : original(name, args));
    await mount(); await click('Copier'); await tick(3000);
    await act(async () => reject(new Error('SYNTH presse-papiers occupé')));
    expect(host.querySelector('[aria-busy="true"]')).toBeNull();
    await click('Réessayer');
    expect(calls('quick_copy')).toHaveLength(2);
    expect(host.querySelectorAll('[role="alert"]')).toHaveLength(1);
    // X1 : phrase actionnable au lieu du message brut.
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('Le presse-papiers est utilisé par une autre application');
    expect(host.textContent).not.toContain('SYNTH');
    await tick(10000);
    expect(calls('quick_close')).toHaveLength(0);
  });

  it.each(['commande', 'événement'])('redonne le délai complet après succès (%s)', async source => {
    await mount(); await tick(600);
    if (source === 'commande') await click('Copier');
    else await act(async () => changed({ payload: [{ ...item, copied: true }] }));
    await tick(600);
    expect(calls('quick_close')).toHaveLength(0);
    await tick(500);
    expect(calls('quick_close')).toHaveLength(1);
  });

  it.each([
    ['Copier', 'quick_copy'], ['Enregistrer', 'quick_save'], ['Annoter', 'quick_annotate'],
    ['Épingler', 'quick_pin'], ['Fermer', 'quick_close'], ['Glisser', 'quick_drag'],
  ])('annonce l’occupation %s et bloque doubles actions et minuteur tant que la promesse est en cours', async (label, command) => {
    let resolve!: () => void;
    const pending = new Promise<void>(r => { resolve = r; });
    const original = native.invoke.getMockImplementation()!;
    native.invoke.mockImplementation((name, args) => name === command ? pending : original(name, args));
    await mount();
    await act(async () => {
      if (label === 'Glisser') {
        const thumb = host.querySelector('.qa-thumb')!;
        for (let i = 0; i < 2; i++) {
          thumb.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
          thumb.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: 10 }));
        }
      } else { button(label).click(); button(label).click(); }
      button('Copier').click(); button('Enregistrer').click(); button('Annoter').click(); button('Fermer').click();
    });
    expect(host.querySelector('[data-testid="qa-card"]')?.getAttribute('aria-busy')).toBe('true');
    expect(host.textContent).toContain('En cours…');
    await tick(10000);
    expect(native.invoke.mock.calls.filter(([c]) => ['quick_copy', 'quick_save', 'quick_annotate', 'quick_close', 'quick_drag', 'quick_pin'].includes(c))).toEqual([[command, { id: 1 }]]);
    await act(async () => resolve());
    expect(host.querySelector('[aria-busy="true"]')).toBeNull();
    expect(host.querySelector('.ps-badge')).toBeNull();
  });

  it('épingler garde la carte et son original sans copie/enregistrement/annotation implicite', async () => {
    seconds = 0; await mount(); await click('Épingler');
    expect(calls('quick_pin')).toEqual([['quick_pin', { id: 1 }]]);
    expect(host.querySelectorAll('[data-testid="qa-card"]')).toHaveLength(1);
    expect(host.querySelector('img')?.getAttribute('src')).toBe('http://quick.localhost/1');
    for (const command of ['quick_close', 'quick_copy', 'quick_save', 'quick_annotate']) expect(calls(command)).toHaveLength(0);
  });

  it('ne montre le succès qu’après l’événement natif, pas après la résolution de commande', async () => {
    seconds = 0; await mount(); await click('Enregistrer');
    expect(host.querySelector('.ps-badge')).toBeNull();
    await act(async () => changed({ payload: [{ ...item, saved: 'C:/SYNTH/capture.png' }] }));
    expect(host.querySelector('.ps-badge')?.textContent).toBe('Enregistré');
    await click('Copier');
    expect(host.querySelector('.ps-badge')?.textContent).toBe('Enregistré');
    await act(async () => changed({ payload: [{ ...item, copied: true }] }));
    expect(host.querySelector('.ps-badge')?.textContent).toBe('Copié');
  });

  it.each([
    ['Copier', 'quick_copy'], ['Enregistrer', 'quick_save'], ['Annoter', 'quick_annotate'],
    ['Épingler', 'quick_pin'], ['Fermer', 'quick_close'], ['Glisser', 'quick_drag'], ['Minuteur', 'quick_close'],
  ])('rend l’échec %s persistant et permet une reprise sans faux succès', async (label, command) => {
    const original = native.invoke.getMockImplementation()!;
    native.invoke.mockImplementation((name, args) => name === command ? Promise.reject('SYNTH accès refusé') : original(name, args));
    await mount();
    if (label === 'Minuteur') await tick(1100);
    else if (label === 'Glisser') {
      const thumb = host.querySelector('.qa-thumb')!;
      await act(async () => {
        thumb.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 0 }));
        thumb.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: 10 }));
      });
    } else await click(label);
    const alert = host.querySelector('[role="alert"]');
    expect(alert?.classList.contains('ps-toast--danger')).toBe(true);
    // X1 : plus de message brut ; copie/enregistrement expliquent la cause connue, les autres disent quoi faire.
    expect(alert?.textContent).not.toContain('SYNTH');
    expect(alert?.textContent).toContain(({ Copier: 'Accès refusé', Enregistrer: 'Accès refusé', Annoter: 'L’éditeur', Épingler: 'épinglée', Fermer: 'pas fermée', Minuteur: 'pas fermée', Glisser: 'glisser-déposer' } as Record<string, string>)[label]);
    expect(alert?.closest('.qa-hover')).toBeNull();
    expect(host.querySelector('.ps-badge')).toBeNull();
    await tick(10000);
    expect(host.querySelector('[role="alert"]')).toBe(alert);
    expect(calls(command)).toHaveLength(1);
    native.invoke.mockImplementation(original);
    await click('Réessayer');
    // Le glisser doit être relancé bouton enfoncé, jamais simulé après un clic relâché.
    if (label === 'Glisser') {
      const thumb = host.querySelector('.qa-thumb')!;
      await act(async () => {
        thumb.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
        thumb.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: 10 }));
      });
    }
    expect(calls(command)).toHaveLength(2);
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(host.querySelector('.ps-badge')).toBeNull();
  });

  it('suspend le décompte au focus, y compris entre boutons, puis reprend à la sortie', async () => {
    await mount(); await tick(400);
    await act(async () => button('Copier').focus());
    await tick(2000);
    expect(calls('quick_close')).toHaveLength(0);
    await act(async () => button('Annoter').focus());
    await tick(2000);
    expect(calls('quick_close')).toHaveLength(0);
    await act(async () => button('Annoter').blur());
    await tick(400);
    expect(calls('quick_close')).toHaveLength(0);
    await tick(400);
    expect(calls('quick_close')).toHaveLength(1);
  });
});
