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
function input(label: string) {
 const id = Array.from(host.querySelectorAll('label')).find(l => l.textContent === label)!.htmlFor;
 return document.getElementById(id) as HTMLInputElement;
}
async function edit(label: string, value: string) {
 await act(async () => {
  const field = input(label);
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, value);
  field.dispatchEvent(new Event('input', { bubbles: true }));
 });
}
it.each(['0', '61', '1.5', ''])('raccorde le minuteur invalide %j au message français et à l’état erreur DS', async value => {
 await act(async () => root.render(<PsRoot><Settings /></PsRoot>));
 await click('Capture'); await edit('Durée du minuteur', value); await click('Enregistrer');
 const field = input('Durée du minuteur');
 expect(field.getAttribute('aria-invalid')).toBe('true');
 expect(field.closest('.ps-input')?.classList.contains('is-error')).toBe(true);
 const note = document.getElementById(field.getAttribute('aria-describedby')!);
 expect(note?.textContent).toBe('Saisissez une durée entière de 1 à 60 secondes pour le minuteur.');
 expect(note?.classList.contains('is-error')).toBe(true);
 expect(host.querySelector('[role="alert"]')?.textContent).toBe(note?.textContent);
 expect(native.invoke.mock.calls.filter(([c]) => c === 'set_settings')).toHaveLength(0);
 expect(disk.timerSeconds).toBe(3);
 await edit('Durée du minuteur', '5');
 expect(field.hasAttribute('aria-invalid')).toBe(false);
 expect(field.hasAttribute('aria-describedby')).toBe(false);
 expect(host.querySelector('[role="alert"]')).toBeNull();
 await click('Enregistrer');
 expect(disk.timerSeconds).toBe(5);
 expect(host.querySelector('[role="status"]')?.textContent).toBe('Réglages enregistrés');
 expect(field.closest('.ps-input')?.classList.contains('is-error')).toBe(false);
});
it('Annuler efface aussi l’erreur du minuteur et restaure le brouillon', async () => {
 await act(async () => root.render(<PsRoot><Settings /></PsRoot>));
 await click('Capture'); await edit('Durée du minuteur', '0'); await click('Enregistrer');
 expect(input('Durée du minuteur').getAttribute('aria-invalid')).toBe('true');
 await click('Annuler');
 expect(input('Durée du minuteur').value).toBe('3');
 expect(input('Durée du minuteur').hasAttribute('aria-invalid')).toBe(false);
 expect(host.querySelector('[role="alert"]')).toBeNull();
});
it.each([
 ['Quick Access', 'Fermeture automatique', '301', 'Saisissez une durée entière de 0 à 300 secondes pour la fermeture automatique (0 = jamais).'],
 ['Quick Access', 'Fermeture automatique', '', 'Saisissez une durée entière de 0 à 300 secondes pour la fermeture automatique (0 = jamais).'],
 ['Raccourcis', 'Raccourci de capture de zone', 'Win+S', 'Raccourci : Ctrl/Alt/Maj + lettre, chiffre ou F1–F24 requis (Win réservé)'],
 ['Raccourcis', 'Raccourci de capture de zone', 'Ctrl+Ctrl+S', 'Modificateur répété'],
])('raccorde aussi la validation locale de %s : %s = %j', async (tab, label, value, message) => {
 await act(async () => root.render(<PsRoot><Settings /></PsRoot>));
 await click(tab); await edit(label, value); await click('Enregistrer');
 const field = input(label);
 expect(field.getAttribute('aria-invalid')).toBe('true');
 expect(field.closest('.ps-input')?.classList.contains('is-error')).toBe(true);
 expect(document.getElementById(field.getAttribute('aria-describedby')!)?.textContent).toBe(message);
 expect(host.querySelector('[role="alert"]')?.textContent).toBe(message);
 expect(native.invoke.mock.calls.filter(([c]) => c === 'set_settings')).toHaveLength(0);
 await click('Annuler');
 expect(field.hasAttribute('aria-invalid')).toBe(false);
 expect(host.querySelector('[role="alert"]')).toBeNull();
 if (tab === 'Quick Access') expect(document.getElementById(field.getAttribute('aria-describedby')!)?.textContent).toBe('0 = jamais. Par défaut : 8 secondes.');
});
it.each(['dark', 'light'] as const)('applique le color-scheme %s résolu par le DS à la surface défilante', async theme => {
 await act(async () => root.render(<PsRoot initial={theme}><Settings initialSettings={{ ...defaults(), theme }} /></PsRoot>));
 const main = host.querySelector('main')!;
 expect(host.querySelector('[data-theme]')?.getAttribute('data-theme')).toBe(theme);
 expect(getComputedStyle(main).colorScheme).toBe(theme);
});
it('suit le thème système résolu et ne change le scrollbar qu’après sauvegarde du thème', async () => {
 let systemLight = true;
 let notify = () => {};
 vi.stubGlobal('matchMedia', () => ({ get matches() { return systemLight; }, addEventListener: (_: string, callback: () => void) => { notify = callback; }, removeEventListener() {} }));
 await act(async () => root.render(<PsRoot initial="system"><Settings /></PsRoot>));
 const scheme = () => getComputedStyle(host.querySelector('main')!).colorScheme;
 expect(scheme()).toBe('light');
 await act(async () => { systemLight = false; notify(); });
 expect(host.querySelector('[data-theme]')?.getAttribute('data-theme')).toBe('dark');
 expect(scheme()).toBe('dark');
 await click('Clair'); expect(scheme()).toBe('dark');
 await click('Enregistrer'); expect(scheme()).toBe('light');
});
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
