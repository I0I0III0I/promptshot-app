// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Palette } from './Palette';
import { defaults } from '../settings/model';
const native = vi.hoisted(() => ({ invoke: vi.fn(), listen: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: native.invoke }));
vi.mock('@tauri-apps/api/event', () => ({ listen: native.listen }));
let host: HTMLDivElement, root: Root;
const changed = vi.fn();
beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  native.invoke.mockReset(); changed.mockReset();
  native.listen.mockResolvedValue(vi.fn());
  native.invoke.mockImplementation(async command => command === 'get_settings' ? defaults() : null);
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); });
async function mount() { await act(async () => root.render(<Palette color="#123456" onChange={changed} />)); }
async function click(label: string) {
  const button = host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
  expect(button, label).not.toBeNull(); await act(async () => button!.click());
}
it('libère un abonnement dont l’enregistrement termine après le démontage', async () => {
  let registered!: (unlisten: () => void) => void;
  const stop = vi.fn(); native.listen.mockImplementation(() => new Promise(r => { registered=r; }));
  await mount(); await act(async () => root.render(null));
  await act(async () => registered(stop)); expect(stop).toHaveBeenCalledTimes(1);
  expect(host.textContent).toBe(''); expect(native.invoke).not.toHaveBeenCalled();
});
it('une erreur d’abonnement est visible et ne déclenche pas une lecture sans abonnement', async () => {
  // Message français lisible : conservé tel quel (friendlyError).
  native.listen.mockRejectedValue(new Error('Abonnement aux réglages impossible'));
  await mount(); expect(host.querySelector('[role="alert"]')?.textContent).toContain('Abonnement aux réglages impossible');
  expect(native.invoke).not.toHaveBeenCalled();
});
it('une erreur technique d’abonnement est remplacée par un message générique lisible', async () => {
  native.listen.mockRejectedValue(new Error('TypeError: undefined is not a function'));
  await mount();
  const alert = host.querySelector('[role="alert"]')?.textContent ?? '';
  expect(alert).toContain('Favoris indisponibles pour le moment');
  expect(alert).not.toContain('TypeError');
  expect(native.invoke).not.toHaveBeenCalled();
});
it.each(['red', '#12', '#abcdef'])('refuse le résultat pipette invalide %s', async value => {
  native.invoke.mockImplementation(async command => command === 'get_settings' ? defaults() : value);
  await mount(); await click('Pipette écran'); expect(changed).not.toHaveBeenCalled();
  expect(host.querySelector('[role="alert"]')?.textContent).toContain('invalide');
});

it('un accusé de sauvegarde ancien ne remplace pas les favoris plus récents d’un autre éditeur', async () => {
  let receive!: (event: {payload: unknown}) => void, saved!: (colors: string[]) => void;
  native.listen.mockImplementation(async (_name, cb) => { receive=cb; return () => {}; });
  native.invoke.mockImplementation(async command => command === 'get_settings' ? defaults() : new Promise<string[]>(r => { saved=r; }));
  await mount(); await click('Ajouter aux favoris');
  await act(async () => receive({payload: {...defaults(),favoriteColors:['#123456','#ABCDEF']}}));
  await act(async () => saved(['#123456']));
  expect(host.querySelector('[aria-label="Favori #ABCDEF"]')).not.toBeNull();
});

it('nettoie une pipette en vol au démontage et ignore son résultat tardif', async () => {
  let resolve!: (value: string) => void;
  native.invoke.mockImplementation(async command => command === 'get_settings' ? defaults() : command === 'pick_screen_color' ? new Promise<string>(r => { resolve = r; }) : null);
  await mount(); await click('Pipette écran');
  const request = native.invoke.mock.calls.find(([c]) => c === 'pick_screen_color')![1].request;
  await act(async () => root.render(null));
  expect(native.invoke).toHaveBeenCalledWith('cancel_screen_color', { request });
  await act(async () => resolve('#ABCDEF')); expect(changed).not.toHaveBeenCalled();
});

it('les erreurs natives ne changent pas la couleur ni les favoris et sont affichées', async () => {
  native.invoke.mockImplementation(async command => { if (command === 'get_settings') return defaults(); throw new Error('indisponible'); });
  // Erreurs natives sans phrase française : message générique propre à chaque action (friendlyError).
  await mount(); await click('Pipette écran'); expect(changed).not.toHaveBeenCalled();
  expect(host.querySelector('[role="alert"]')?.textContent).toContain('Pipette indisponible pour le moment');
  await click('Ajouter aux favoris'); expect(host.querySelectorAll('.ps-swatch')).toHaveLength(10);
  expect(host.querySelector('[role="alert"]')?.textContent).toContain('Le favori n’a pas pu être enregistré');
  expect(host.querySelector('[aria-label="Retirer des favoris"]')).toBeNull();
});

it('abonne avant la lecture, conserve un événement plus récent que le snapshot et nettoie un abonnement tardif', async () => {
  let registered!: (unlisten: () => void) => void, snapshot!: (s: unknown) => void;
  let receive!: (event: {payload: unknown}) => void;
  const stop = vi.fn();
  native.listen.mockImplementation((_name, cb) => { receive=cb; return new Promise(r => { registered=r; }); });
  native.invoke.mockImplementation(() => new Promise(r => { snapshot=r; }));
  await mount(); expect(native.invoke).not.toHaveBeenCalled();
  await act(async () => registered(stop));
  await act(async () => receive({payload: {...defaults(), favoriteColors:['#ABCDEF']}}));
  await act(async () => snapshot(defaults()));
  expect(host.querySelector('[aria-label="Favori #ABCDEF"]')).not.toBeNull();
  await act(async () => root.render(null)); expect(stop).toHaveBeenCalledTimes(1);
});

it('marque la couleur Spectrum sélectionnée avec le Swatch DS', async () => {
  vi.spyOn(window, 'getComputedStyle').mockReturnValue({ getPropertyValue: (name: string) => name === '--ps-blue' ? '#3D7BFF' : '' } as CSSStyleDeclaration);
  await act(async () => root.render(<Palette color="#3D7BFF" onChange={changed} />));
  expect(host.querySelector('button[aria-label="Bleu"]')?.getAttribute('aria-pressed')).toBe('true');
});

it('pipette : résultat natif exact, annulation sans couleur et refus du double départ', async () => {
  let resolve!: (value: string | null) => void;
  native.invoke.mockImplementation(async command => {
    if (command === 'get_settings') return defaults();
    if (command === 'pick_screen_color') return new Promise<string | null>(r => { resolve = r; });
    return null;
  });
  await mount(); await click('Pipette écran');
  expect(host.querySelector('button[aria-label="Pipette écran"]')?.hasAttribute('disabled')).toBe(true);
  expect(native.invoke.mock.calls.filter(([c]) => c === 'pick_screen_color')).toHaveLength(1);
  await act(async () => resolve('#ABCDEF')); expect(changed).toHaveBeenLastCalledWith('#ABCDEF');
  changed.mockClear(); await click('Pipette écran');
  await act(async () => resolve(null)); expect(changed).not.toHaveBeenCalled();
});

it('charge les favoris natifs et ajoute/retire sans stockage navigateur', async () => {
  native.invoke.mockImplementation(async (command, args) => {
    if (command === 'get_settings') return { ...defaults(), favoriteColors: ['#ABCDEF'] };
    if (command === 'set_favorite_color') return args.present ? ['#ABCDEF', '#123456'] : ['#ABCDEF'];
    throw new Error(command);
  });
  await mount(); await click('Favori #ABCDEF'); expect(changed).toHaveBeenLastCalledWith('#ABCDEF');
  await click('Ajouter aux favoris');
  expect(native.invoke).toHaveBeenCalledWith('set_favorite_color', { color:'#123456', present:true });
  await click('Retirer des favoris');
  expect(native.invoke).toHaveBeenCalledWith('set_favorite_color', { color:'#123456', present:false });
});

it('propose blanc et noir via les tokens sans modifier les favoris globaux', async () => {
  vi.spyOn(window,'getComputedStyle').mockReturnValue({getPropertyValue:(name:string)=>name==='--ps-white'?'#FFFFFF':name==='--ps-black'?'#000000':''} as CSSStyleDeclaration);
  await mount();await click('Blanc');expect(changed).toHaveBeenLastCalledWith('#FFFFFF');
  await click('Noir');expect(changed).toHaveBeenLastCalledWith('#000000');
  expect(native.invoke.mock.calls.some(([command])=>command==='set_favorite_color')).toBe(false);
});
it('affiche les huit Swatch Spectrum et les deux neutres DS et sélectionne une couleur de données', async () => {
  await mount();
  expect(host.querySelectorAll('.ps-swatch')).toHaveLength(10);
  vi.spyOn(window, 'getComputedStyle').mockReturnValue({ getPropertyValue: (name: string) => name === '--ps-blue' ? '#3D7BFF' : '' } as CSSStyleDeclaration);
  await click('Bleu'); expect(changed).toHaveBeenCalledWith('#3D7BFF');
  expect(host.textContent).toContain('Couleur');
});

it('compose le readout dans l’en-tête Couleur et les favoris sous les teintes dans le même bloc DS', async () => {
  native.invoke.mockImplementation(async command => command === 'get_settings' ? { ...defaults(), favoriteColors: ['#ABCDEF'] } : null);
  await mount();
  expect(host.querySelectorAll('.ps-section')).toHaveLength(1);
  const section = host.querySelector('.ps-section')!;
  const heading = section.querySelector('.t-cap')!;
  // Le readout est désormais le champ hexadécimal éditable, compact, dans l’en-tête.
  const readout = section.querySelector<HTMLInputElement>('input[aria-label="Couleur personnalisée"]')!;
  expect(heading.textContent).toBe('Couleur');
  expect(readout).not.toBeNull();
  expect(readout.classList.contains('t-mono')).toBe(true);
  expect(heading.parentElement).toBe(readout.parentElement);
  expect(readout.value).toBe('#123456');
  expect(section.querySelectorAll('input')).toHaveLength(1);
  expect(section.querySelector('button[aria-label="Appliquer la couleur"]')).toBeNull();
  const spectrumRow = section.querySelector('[aria-label="Rose"]')!.parentElement!;
  const favoritesRow = section.querySelector('[aria-label="Favori #ABCDEF"]')!.parentElement!;
  expect(spectrumRow.classList.contains('ed-swatches')).toBe(true);
  expect(spectrumRow.parentElement).toBe(section);
  expect(favoritesRow.parentElement).toBe(section);
  expect(favoritesRow.querySelector('.t-sm.t-3')?.textContent).toBe('Favoris');
  expect(spectrumRow.nextElementSibling).toBe(favoritesRow);
  expect(favoritesRow.querySelector('[aria-label="Ajouter aux favoris"]')).not.toBeNull();
  expect(favoritesRow.querySelector('[aria-label="Pipette écran"]')).not.toBeNull();
});

it('le champ hexadécimal s’applique sur Entrée ou à la sortie, avec ou sans #, et refuse un format invalide', async () => {
  await mount();
  const input = host.querySelector<HTMLInputElement>('input[aria-label="Couleur personnalisée"]')!;
  const type = async (value: string) => act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await type('abcdef');
  await act(async () => input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
  expect(changed).toHaveBeenLastCalledWith('#ABCDEF');
  changed.mockClear();
  await type('#00ff7f'); await act(async () => { input.focus(); input.blur(); });
  expect(changed).toHaveBeenLastCalledWith('#00FF7F');
  changed.mockClear();
  await type('#12');
  await act(async () => input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
  expect(changed).not.toHaveBeenCalled();
  expect(host.querySelector('[role="alert"]')?.textContent).toBe('Format attendu : #RRGGBB');
  expect(input.getAttribute('aria-invalid')).toBe('true');
});
