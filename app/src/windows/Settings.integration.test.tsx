// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { Settings } from './Settings';
import { PsRoot } from '../ds/components';
import { defaults } from '../settings/model';
const native = vi.hoisted(() => ({ invoke: vi.fn(), close: vi.fn(), listen: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: native.invoke }));
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => ({ close: native.close, onCloseRequested: native.listen }) }));
let root: Root, host: HTMLDivElement;
let disk = { ...defaults(), saveDirectory: 'C:\\SYNTH' };
const button = (label: string) => Array.from(host.querySelectorAll('button')).find(b => b.textContent === label || b.getAttribute('aria-label') === label)!;
async function click(label: string) { await act(async () => button(label).click()); }
beforeEach(() => {
 Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
 vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
 disk = { ...defaults(), saveDirectory: 'C:\\SYNTH' };
 native.invoke.mockReset(); native.close.mockReset(); native.close.mockResolvedValue(undefined); native.listen.mockReset(); native.listen.mockResolvedValue(() => {});
 native.invoke.mockImplementation(async (cmd, args) => {
  if (cmd === 'get_settings') return disk;
  if (cmd === 'choose_save_directory') return 'C:\\SYNTH selected';
  if (cmd === 'set_settings') { disk = args.settings; return disk; }
 });
 host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
it('annuler le dossier ne salit pas les préférences', async () => {
 const original = native.invoke.getMockImplementation()!;
 native.invoke.mockImplementation((cmd,args) => cmd === 'choose_save_directory' ? Promise.resolve(null) : original(cmd,args));
 await act(async () => root.render(<PsRoot><Settings /></PsRoot>));
 await click('Changer…');
 expect(button('Enregistrer').disabled).toBe(true);
 expect(host.textContent).toContain('C:\\SYNTH');
 expect(native.invoke.mock.calls.filter(([c]) => c === 'set_settings')).toHaveLength(0);
});
it('un échec de sauvegarde reste visible et ne prétend pas appliquer le thème', async () => {
 const original = native.invoke.getMockImplementation()!;
 native.invoke.mockImplementation((cmd,args) => cmd === 'set_settings' ? Promise.reject('SYNTH conflit') : original(cmd,args));
 await act(async () => root.render(<PsRoot><Settings /></PsRoot>));
 await click('Clair'); await click('Enregistrer');
 expect(host.querySelector('[role="alert"]')?.textContent).toContain('SYNTH conflit');
 expect(host.querySelector('[data-theme]')?.getAttribute('data-theme')).toBe('dark');
 expect(button('Enregistrer').disabled).toBe(false);
 expect(host.textContent).toContain('Modifications non enregistrées');
 expect(disk.theme).toBe('system');
});
it('refuse Alt+F4 pendant une modification puis autorise la fermeture après Annuler', async () => {
 await act(async () => root.render(<PsRoot><Settings /></PsRoot>));
 expect(native.listen).toHaveBeenCalledOnce();
 await click('Changer…');
 const event = { preventDefault: vi.fn() };
 await act(async () => native.listen.mock.calls[0][0](event));
 expect(event.preventDefault).toHaveBeenCalledOnce();
 expect(host.querySelector('[role="alert"]')?.textContent).toContain('annulez');
 await click('Annuler'); event.preventDefault.mockClear();
 await act(async () => native.listen.mock.calls[0][0](event));
 expect(event.preventDefault).not.toHaveBeenCalled();
});
it('sélectionne un dossier natif, ne persiste pas avant Enregistrer, relit puis ferme', async () => {
 await act(async () => root.render(<PsRoot><Settings /></PsRoot>));
 await click('Changer…');
 expect(native.invoke.mock.calls.some(([c]) => c === 'choose_save_directory')).toBe(true);
 expect(disk.saveDirectory).toBe('C:\\SYNTH');
 expect(host.textContent).toContain('C:\\SYNTH selected');
 await click('Fermer'); expect(native.close).not.toHaveBeenCalled();
 await click('Enregistrer');
 expect(disk.saveDirectory).toBe('C:\\SYNTH selected');
 expect(native.invoke.mock.calls.slice(-1)[0][0]).toBe('get_settings');
 await click('Fermer'); expect(native.close).toHaveBeenCalledOnce();
});
