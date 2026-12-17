import { afterEach, beforeEach, expect, it, vi } from 'vitest';
const native = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: native.invoke }));
import { call, EXPORT_HEADER, exportPixels, reportError, reported } from './ipc';
import { exportCall } from './ipcTestKit';

// Axe 7 de l'audit : client IPC typé, sortie binaire, politique d'erreur explicite.
let log: ReturnType<typeof vi.spyOn>;
beforeEach(() => { native.invoke.mockReset(); log = vi.spyOn(console, 'error').mockImplementation(() => {}); });
afterEach(() => log.mockRestore());

it('call transmet la commande telle quelle, sans argument fantôme', async () => {
  native.invoke.mockResolvedValue([{ id: 1 }]);
  await expect(call('quick_list')).resolves.toEqual([{ id: 1 }]);
  expect(native.invoke.mock.calls).toEqual([['quick_list']]);
  native.invoke.mockResolvedValue('C:/SYNTH.png');
  await expect(call('quick_save', { id: 7 })).resolves.toBe('C:/SYNTH.png');
  expect(native.invoke.mock.calls.at(-1)).toEqual(['quick_save', { id: 7 }]);
});
it('call appelle invoke immédiatement et promet toujours son résultat', async () => {
  native.invoke.mockReturnValue(undefined);
  const pending = call('pinned_close');
  expect(native.invoke).toHaveBeenCalledTimes(1);
  expect(pending).toBeInstanceOf(Promise);
  await expect(pending).resolves.toBeUndefined();
  native.invoke.mockRejectedValue('SYNTH refus');
  await expect(call('pinned_move', { direction: 'left', accelerated: false })).rejects.toBe('SYNTH refus');
});
it('les arguments sont typés par commande', () => {
  native.invoke.mockResolvedValue(null);
  // @ts-expect-error argument obligatoire manquant
  void call('quick_copy');
  // @ts-expect-error commande sans argument
  void call('quick_list', { id: 1 });
  // @ts-expect-error mauvais type d'argument
  void call('pinned_resize', { percent: '100' });
  // @ts-expect-error commande inconnue de la table
  void call('quick_explode');
});
it('exportPixels envoie les pixels bruts sans copie ni base64, métadonnées en en-têtes', async () => {
  native.invoke.mockResolvedValue({ status: 'copied' });
  const rgba = new Uint8ClampedArray([1, 2, 3, 255, 4, 5, 6, 0]);
  await expect(exportPixels({ action: 'copy', w: 2, h: 1 }, rgba)).resolves.toEqual({ status: 'copied' });
  const [command, body, options] = native.invoke.mock.calls[0];
  expect(command).toBe('editor_export');
  expect(body).toBeInstanceOf(Uint8Array);
  expect((body as Uint8Array).buffer).toBe(rgba.buffer);
  expect(Array.from(body as Uint8Array)).toEqual([1, 2, 3, 255, 4, 5, 6, 0]);
  expect(options).toEqual({ headers: { [EXPORT_HEADER.action]: 'copy', [EXPORT_HEADER.w]: '2', [EXPORT_HEADER.h]: '1' } });
  expect(EXPORT_HEADER).toEqual({ action: 'x-export-action', w: 'x-export-w', h: 'x-export-h' });
  expect(exportCall(native.invoke.mock.calls[0])).toMatchObject({ action: 'copy', w: 2, h: 1 });
  // Sous-vue : seuls les octets visibles partent.
  const slice = new Uint8Array([9, 9, 1, 2, 3, 4, 9]).subarray(2, 6);
  await exportPixels({ action: 'save', w: 1, h: 1 }, slice);
  expect(Array.from(native.invoke.mock.calls[1][1] as Uint8Array)).toEqual([1, 2, 3, 4]);
});
it('reportError journalise toujours, puis remonte à l’interface quand elle existe', () => {
  const ui = vi.fn();
  reportError('SYNTH contexte', 'SYNTH erreur', ui);
  expect(log).toHaveBeenCalledWith('[PromptShot] SYNTH contexte', 'SYNTH erreur');
  expect(ui).toHaveBeenCalledWith('SYNTH erreur');
  reportError('sans interface', new Error('SYNTH'));
  expect(log).toHaveBeenCalledTimes(2);
});
it('reported se branche sur .catch sans jamais avaler l’erreur', async () => {
  const ui = vi.fn();
  await Promise.reject('SYNTH promesse').catch(reported('SYNTH catch', ui));
  expect(log).toHaveBeenCalledWith('[PromptShot] SYNTH catch', 'SYNTH promesse');
  expect(ui).toHaveBeenCalledWith('SYNTH promesse');
});
