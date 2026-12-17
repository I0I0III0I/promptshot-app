import { beforeEach, describe, expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import { defaults } from './model';
import { getSettings, setSettings } from './api';
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));
const call = vi.mocked(invoke);
beforeEach(() => call.mockReset());
describe('pont de persistance', () => {
  it('valide avant tout appel natif', async () => {
    await expect(setSettings({ ...defaults(), timerSeconds: 0 })).rejects.toThrow();
    expect(call).not.toHaveBeenCalled();
  });
  it('relit exactement la sauvegarde', async () => {
    const s = { ...defaults(), saveDirectory: 'C:/Captures' };
    call.mockResolvedValueOnce(s).mockResolvedValueOnce(s);
    expect(await setSettings(s)).toEqual(s);
    expect(call.mock.calls.map(c => c[0])).toEqual(['set_settings', 'get_settings']);
  });
  it('accepte le dossier par défaut résolu par Rust', async () => {
    const resolved = { ...defaults(), saveDirectory: 'C:/Pictures/PromptShot' };
    call.mockResolvedValueOnce(resolved).mockResolvedValueOnce(resolved);
    expect(await setSettings(defaults())).toEqual(resolved);
  });
  it('refuse une relecture différente', async () => {
    call.mockResolvedValueOnce(defaults()).mockResolvedValueOnce({ ...defaults(), theme: 'light' });
    await expect(setSettings(defaults())).rejects.toThrow('relecture');
  });
  it('fait remonter le conflit Windows sans relire', async () => {
    call.mockRejectedValueOnce('Conflit de raccourci');
    await expect(setSettings(defaults())).rejects.toBe('Conflit de raccourci');
    expect(call).toHaveBeenCalledTimes(1);
  });
  it('refuse les fichiers futurs à la lecture', async () => {
    call.mockResolvedValueOnce({ version: 2 });
    await expect(getSettings()).rejects.toThrow('version plus récente');
  });
});
import { settingsError as humanSettingsError } from './errors';
describe('X1 : erreurs des Réglages', () => {
  it.each(['Accès refusé. (os error 5)', 'dossier C:\\Users\\SYNTH : refusé', 'failed to open file', '0x800401D0'])('%s → message générique', raw =>
    expect(humanSettingsError(new Error(raw))).toBe('Une erreur inattendue est survenue. Réessayez ; si elle persiste, redémarrez PromptShot.'));
  it('garde un message déjà rédigé', () => expect(humanSettingsError('Choisissez un dossier sur ce PC.')).toBe('Choisissez un dossier sur ce PC.'));
});
