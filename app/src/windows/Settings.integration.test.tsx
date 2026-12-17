// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { Settings } from './Settings';
import { PsRoot } from '../ds/components';
import { defaults } from '../settings/model';
const native = vi.hoisted(() => ({ invoke: vi.fn(), close: vi.fn(), minimize: vi.fn(), listen: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: native.invoke }));
vi.mock('@tauri-apps/api/app', () => ({ getVersion: () => Promise.resolve('3.0.0') }));
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => ({ close: native.close, minimize: native.minimize, onCloseRequested: native.listen }) }));
let root: Root, host: HTMLDivElement;
let disk = { ...defaults(), saveDirectory: 'C:\\SYNTH' };
const settle = () => act(async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); });
const button = (label: string) => Array.from(host.querySelectorAll('button')).find(b => b.textContent === label || b.getAttribute('aria-label') === label)!;
async function click(label: string) { await act(async () => button(label).click()); await settle(); }
function input(label: string) {
  const byLabel = Array.from(host.querySelectorAll('label')).find(l => l.textContent === label)?.htmlFor;
  return (byLabel ? document.getElementById(byLabel) : host.querySelector(`[aria-label="${label}"]`)) as HTMLInputElement;
}
async function edit(label: string, value: string) {
  await act(async () => {
    const field = input(label);
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
const saves = () => native.invoke.mock.calls.filter(([c]) => c === 'set_settings');
async function key(target: Element, init: KeyboardEventInit) {
  await act(async () => { target.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })); });
  await settle();
}
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal('requestAnimationFrame', (cb: () => void) => { cb(); return 0; });
  disk = { ...defaults(), saveDirectory: 'C:\\SYNTH' };
  native.invoke.mockReset(); native.close.mockReset(); native.close.mockResolvedValue(undefined); native.minimize.mockReset(); native.minimize.mockResolvedValue(undefined); native.listen.mockReset();
  native.invoke.mockImplementation(async (cmd, args) => {
    if (cmd === 'get_settings') return disk;
    if (cmd === 'choose_save_directory') return 'C:\\SYNTH selected';
    if (cmd === 'set_settings') { disk = args.settings; return disk; }
    if (cmd === 'shortcut_conflicts') return [];
    if (cmd === 'check_shortcut') return args.value === 'Ctrl+Alt+K' ? 'taken' : 'free';
    if (cmd === 'set_favorite_color') return args.present ? [...disk.favoriteColors, args.color] : disk.favoriteColors.filter(c => c !== args.color);
  });
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

it('utilise le champ numérique officiel et la surface défilante, sans prose sur les raccourcis', async () => {
  await act(async () => root.render(<PsRoot><Settings /></PsRoot>)); await settle();
  await click('Capture');
  expect(input('Durée du minuteur').getAttribute('role')).toBe('spinbutton');
  expect(host.querySelector('.ps-lscroll__vp')).not.toBeNull();
  await click('Raccourcis');
  expect(host.textContent).not.toContain('Raycast');
});
it.each([['0', 1], ['61', 60], ['1.5', 2], ['', 3]] as const)('enregistre %j dès la validation du champ, borné à %s (application immédiate)', async (value, expected) => {
  await act(async () => root.render(<PsRoot><Settings /></PsRoot>)); await settle();
  await click('Capture');
  await act(async () => input('Durée du minuteur').focus());
  await edit('Durée du minuteur', value);
  await act(async () => input('Durée du minuteur').blur()); await settle();
  expect(Number(input('Durée du minuteur').getAttribute('aria-valuenow'))).toBe(expected);
  expect(disk.timerSeconds).toBe(expected);
});
it('C9 : « Son de capture » est actif par défaut et se coupe dans l’onglet Capture', async () => {
  await act(async () => root.render(<PsRoot><Settings /></PsRoot>)); await settle();
  await click('Capture');
  expect(button('Son de capture').getAttribute('aria-checked')).toBe('true');
  await click('Son de capture');
  expect(disk.captureSound).toBe(false);
  expect(button('Son de capture').getAttribute('aria-checked')).toBe('false');
});
it('un changement de thème est appliqué et enregistré immédiatement, puis confirmé', async () => {
  await act(async () => root.render(<PsRoot><Settings /></PsRoot>)); await settle();
  await click('Clair');
  expect(disk.theme).toBe('light');
  expect(host.querySelector('[data-theme]')?.getAttribute('data-theme')).toBe('light');
  expect(host.querySelector('.settings-status')?.textContent).toContain('Enregistré');
});
it('un échec de sauvegarde revient à l’état enregistré et donne un message lisible (X1 : pas de code brut)', async () => {
  const original = native.invoke.getMockImplementation()!;
  native.invoke.mockImplementation((cmd, args) => cmd === 'set_settings' ? Promise.reject('Os { code: 5, kind: PermissionDenied } os error 5') : original(cmd, args));
  await act(async () => root.render(<PsRoot><Settings /></PsRoot>)); await settle();
  await click('Clair');
  expect(host.querySelector('[data-theme]')?.getAttribute('data-theme')).toBe('dark');
  const alert = host.querySelector('[role="alert"]')?.textContent ?? '';
  expect(alert).toContain('Réessayez');
  expect(alert).not.toMatch(/os error|PermissionDenied/);
  expect(disk.theme).toBe('system');
});
it('un message d’erreur métier du backend est affiché tel quel', async () => {
  const original = native.invoke.getMockImplementation()!;
  native.invoke.mockImplementation((cmd, args) => cmd === 'set_settings' ? Promise.reject('Ce dossier n’est pas accessible en écriture.') : original(cmd, args));
  await act(async () => root.render(<PsRoot><Settings /></PsRoot>)); await settle();
  await click('Changer…');
  expect(host.querySelector('[role="alert"]')?.textContent).toContain('Ce dossier n’est pas accessible en écriture.');
  expect(host.textContent).toContain('C:\\SYNTH');
});
it('annuler le sélecteur de dossier ne change rien', async () => {
  const original = native.invoke.getMockImplementation()!;
  native.invoke.mockImplementation((cmd, args) => cmd === 'choose_save_directory' ? Promise.resolve(null) : original(cmd, args));
  await act(async () => root.render(<PsRoot><Settings /></PsRoot>)); await settle();
  await click('Changer…');
  expect(saves()).toHaveLength(0);
  expect(host.textContent).toContain('C:\\SYNTH');
});
it('choisir un dossier l’enregistre sans étape supplémentaire', async () => {
  await act(async () => root.render(<PsRoot><Settings /></PsRoot>)); await settle();
  await click('Changer…');
  expect(disk.saveDirectory).toBe('C:\\SYNTH selected');
  expect(host.textContent).toContain('C:\\SYNTH selected');
});
it('la fermeture n’est jamais bloquée (plus d’écouteur onCloseRequested) et Réduire fonctionne', async () => {
  await act(async () => root.render(<PsRoot><Settings /></PsRoot>)); await settle();
  expect(native.listen).not.toHaveBeenCalled();
  await click('Clair');
  await click('Fermer'); expect(native.close).toHaveBeenCalledOnce();
  await click('Réduire'); expect(native.minimize).toHaveBeenCalledOnce();
});
it.each(['dark', 'light'] as const)('applique le color-scheme %s résolu par le DS à la surface défilante', async theme => {
  await act(async () => root.render(<PsRoot initial={theme}><Settings initialSettings={{ ...defaults(), theme }} /></PsRoot>));
  expect(host.querySelector('[data-theme]')?.getAttribute('data-theme')).toBe(theme);
  expect(getComputedStyle(host.querySelector('main')!).colorScheme).toBe(theme);
});
it('la recherche filtre les réglages de tous les onglets et Échap l’efface', async () => {
  await act(async () => root.render(<PsRoot><Settings /></PsRoot>)); await settle();
  await edit('Rechercher un réglage', 'minuteur');
  expect(host.textContent).toContain('Capture · Minuteur');
  expect(host.textContent).toContain('Raccourcis · Capture');
  expect(host.textContent).not.toContain('Thème');
  await edit('Rechercher un réglage', 'zzz');
  expect(host.textContent).toContain('Aucun réglage ne correspond');
  await key(input('Rechercher un réglage'), { key: 'Escape' });
  expect(input('Rechercher un réglage').value).toBe('');
  expect(host.textContent).toContain('Thème');
});
it('enregistre un raccourci au clavier, suspend puis rétablit les raccourcis globaux', async () => {
  await act(async () => root.render(<PsRoot><Settings initialTab="shortcuts" /></PsRoot>)); await settle();
  await click('Choisir un raccourci pour Fenêtre');
  expect(native.invoke).toHaveBeenCalledWith('suspend_shortcuts', { suspend: true });
  const box = host.querySelector('.ps-shortcut__box')!;
  await key(box, { key: 'Control', ctrlKey: true });
  expect(box.textContent).toContain('Ctrl');
  await key(box, { key: 'w', code: 'KeyW', ctrlKey: true, shiftKey: true });
  expect(native.invoke).toHaveBeenCalledWith('check_shortcut', { value: 'Ctrl+Shift+W' });
  expect(disk.shortcutWindow).toBe('Ctrl+Shift+W');
  expect(native.invoke).toHaveBeenCalledWith('suspend_shortcuts', { suspend: false });
  expect(host.querySelector('[aria-label="Fenêtre : Ctrl + Maj + W"]')).not.toBeNull();
});
it('refuse une combinaison déjà prise par PromptShot, par une autre application ou réservée', async () => {
  await act(async () => root.render(<PsRoot><Settings initialTab="shortcuts" /></PsRoot>)); await settle();
  await click('Choisir un raccourci pour Zone');
  const box = () => host.querySelector('.ps-shortcut__box')!;
  await key(box(), { key: 's', code: 'KeyS', ctrlKey: true, shiftKey: true });
  expect(host.textContent).toContain('Ctrl + Maj + S est déjà attribué à « Capture tout-en-un »');
  await key(box(), { key: 'k', code: 'KeyK', ctrlKey: true, altKey: true });
  expect(host.textContent).toContain('déjà utilisé par Windows ou par une autre application');
  await key(box(), { key: 'c', code: 'KeyC', ctrlKey: true });
  expect(host.querySelector('.ps-shortcut__message')?.textContent).toMatch(/Ctrl \+ C/);
  expect(saves()).toHaveLength(0);
  await key(box(), { key: 'Escape' });
  expect(host.querySelector('.ps-shortcut__box')).toBeNull();
  expect(disk.shortcutArea).toBe(defaults().shortcutArea);
});
it('signale un raccourci refusé par Windows au démarrage', async () => {
  const original = native.invoke.getMockImplementation()!;
  native.invoke.mockImplementation((cmd, args) => cmd === 'shortcut_conflicts' ? Promise.resolve(['Ctrl+Shift+S']) : original(cmd, args));
  await act(async () => root.render(<PsRoot><Settings initialTab="shortcuts" /></PsRoot>)); await settle();
  expect(host.textContent).toContain('Conflit');
  expect(host.textContent).toContain('Windows a refusé ce raccourci');
});
it('onglet Éditeur : outil par défaut et couleurs favorites câblés', async () => {
  await act(async () => root.render(<PsRoot><Settings initialTab="editor" /></PsRoot>)); await settle();
  await click('Flèche');
  expect(disk.editorDefaultTool).toBe('arrow');
  await click('Ajouter aux favoris');
  expect(native.invoke).toHaveBeenCalledWith('set_favorite_color', { color: '#FF4B3E', present: true });
  expect(host.querySelector('[aria-label="Retirer #FF4B3E des favoris"]')).not.toBeNull();
});
it('À propos : version et commandes de dossiers', async () => {
  await act(async () => root.render(<PsRoot><Settings initialTab="about" /></PsRoot>)); await settle();
  expect(host.textContent).toContain('Version 3.0.0');
  const open = Array.from(host.querySelectorAll('button')).filter(b => b.textContent === 'Ouvrir');
  await act(async () => open[1].click()); await settle();
  expect(native.invoke).toHaveBeenCalledWith('open_folder', { kind: 'config' });
});

it('la recherche trouve la langue de reconnaissance et le fond par défaut, et chaque choix est enregistré', async () => {
  await act(async () => root.render(<PsRoot><Settings /></PsRoot>)); await settle();
  await edit('Rechercher un réglage', 'langue'); await settle();
  expect(host.textContent).toContain('Reconnaissance de texte · Langue');
  await click('Anglais');
  expect(saves().at(-1)![1].settings.ocrLanguage).toBe('en-US');
  await edit('Rechercher un réglage', 'nuit bleue'); await settle();
  expect(host.textContent).toContain('Arrière-plan · Nouvelle capture');
  await click('Nuit bleue');
  expect(saves().at(-1)![1].settings).toMatchObject({ defaultBackground: 'nuit-bleue', ocrLanguage: 'en-US' });
  await edit('Rechercher un réglage', 'marge'); await settle();
  expect(input('Marge du fond').disabled).toBe(false);
  expect(disk.defaultBackground).toBe('nuit-bleue');
});
it('le groupe de fonds se parcourt au clavier (un seul arrêt de tabulation)', async () => {
  await act(async () => root.render(<PsRoot><Settings /></PsRoot>)); await settle();
  await click('Arrière-plan');
  const group = host.querySelector('[role="radiogroup"][aria-label="Fond par défaut"]')!;
  expect(group.querySelectorAll('[tabindex="0"]')).toHaveLength(1);
  await key(group, { key: 'ArrowRight' });
  expect(saves().at(-1)![1].settings.defaultBackground).toBe('tide');
  await key(group, { key: 'Home' });
  expect(saves().at(-1)![1].settings.defaultBackground).toBe('none');
});

/** Notable 1 : chaque réglage enregistré affiche son échec au même endroit, sous sa propre ligne. */
type Step = { tab: string; key: keyof typeof disk; act: () => Promise<void>; start?: Partial<typeof disk> };
const toggle = (label: string) => () => click(label);
const pick = (label: string) => () => click(label);
const number = (label: string, value: string) => async () => {
  await act(async () => input(label).focus()); await edit(label, value);
  await act(async () => input(label).blur()); await settle();
};
const shortcut = (label: string, letter: string) => async () => {
  const opener = host.querySelector(`[aria-label="Choisir un raccourci pour ${label}"]`) ?? host.querySelector(`[aria-label^="${label} : "]`);
  await act(async () => (opener as HTMLButtonElement).click()); await settle();
  await key(host.querySelector('.ps-shortcut__box')!, { key: letter.toLowerCase(), code: `Key${letter}`, ctrlKey: true, shiftKey: true });
};
const STEPS: Step[] = [
  { tab: 'Général', key: 'theme', act: pick('Clair') },
  { tab: 'Général', key: 'launchAtStartup', act: toggle('Lancer au démarrage de Windows') },
  { tab: 'Général', key: 'saveDirectory', act: pick('Changer…') },
  { tab: 'Général', key: 'imageFormat', act: pick('JPG') },
  { tab: 'Raccourcis', key: 'areaShortcut', act: shortcut('Capture tout-en-un', 'Q') },
  { tab: 'Raccourcis', key: 'shortcutArea', act: shortcut('Zone', 'Z') },
  { tab: 'Raccourcis', key: 'shortcutWindow', act: shortcut('Fenêtre', 'W') },
  { tab: 'Raccourcis', key: 'shortcutScreen', act: shortcut('Plein écran', 'E') },
  { tab: 'Raccourcis', key: 'shortcutTimer', act: shortcut('Plein écran avec minuteur', 'T') },
  { tab: 'Raccourcis', key: 'shortcutScroll', act: shortcut('Défilante', 'D') },
  { tab: 'Raccourcis', key: 'shortcutText', act: shortcut('Copier du texte', 'X') },
  { tab: 'Raccourcis', key: 'shortcutHistory', act: shortcut('Ouvrir l’historique', 'H') },
  { tab: 'Capture', key: 'showMagnifier', act: toggle('Afficher la loupe') },
  { tab: 'Capture', key: 'showCrosshair', act: toggle('Afficher le viseur') },
  { tab: 'Capture', key: 'captureSound', act: toggle('Son de capture') },
  { tab: 'Capture', key: 'timerSeconds', act: number('Durée du minuteur', '9') },
  { tab: 'Accès rapide', key: 'quickAccessSeconds', act: number('Fermeture automatique', '20') },
  { tab: 'Accès rapide', key: 'quickAccessPosition', act: pick('Bas droite') },
  { tab: 'Accès rapide', key: 'quickAccessSize', act: pick('Grande') },
  { tab: 'Éditeur', key: 'editorDefaultTool', act: pick('Rectangle') },
  { tab: 'Éditeur', key: 'editorThickness', act: number('Épaisseur du trait', '9') },
  { tab: 'Arrière-plan', key: 'defaultBackground', act: pick('Marée') },
  { tab: 'Arrière-plan', key: 'defaultBackgroundPadding', act: number('Marge du fond', '128'), start: { defaultBackground: 'nuit-bleue' } },
  { tab: 'Reconnaissance de texte', key: 'ocrLanguage', act: pick('Anglais') },
];
it('couvre tous les réglages modifiables de la fenêtre', () => {
  const internal = ['version', 'favoriteColors', 'welcomeShown'];
  expect(STEPS.map(s => s.key).sort()).toEqual(Object.keys(defaults()).filter(k => !internal.includes(k)).sort());
});
it.each(STEPS.map(s => [s.key, s] as const))('un échec d’enregistrement de « %s » s’affiche sous sa ligne, sans bandeau global', async (field, step) => {
  disk = { ...disk, ...step.start };
  const original = native.invoke.getMockImplementation()!;
  native.invoke.mockImplementation((cmd, args) => cmd === 'set_settings' ? Promise.reject('Le disque est plein.') : original(cmd, args));
  await act(async () => root.render(<PsRoot><Settings /></PsRoot>)); await settle();
  await click(step.tab);
  await step.act(); await settle();
  expect(saves().length, `aucun enregistrement tenté pour ${field}`).toBeGreaterThan(0);
  const errors = host.querySelectorAll('.settings-field-error[role="alert"]');
  expect(errors, `erreur silencieuse pour ${field}`).toHaveLength(1);
  expect(errors[0].textContent).toContain('Le disque est plein.');
  expect(host.querySelector('.settings-notice')).toBeNull();
  expect(disk[field]).toEqual({ ...defaults(), saveDirectory: 'C:\\SYNTH', ...step.start }[field]);
});
