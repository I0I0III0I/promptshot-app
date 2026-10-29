import { describe, it, expect } from 'vitest';
import { defaults, migrateSettings, validateSettings } from './model';

describe('settings V1', () => {
  it('fournit des valeurs V1 valides et indépendantes', () => {
    expect(validateSettings(defaults())).toEqual(defaults());
    expect(defaults()).toMatchObject({ version: 1, theme: 'system', timerSeconds: 3, quickAccessSeconds: 8, areaShortcut: 'Ctrl+Shift+S' });
  });
  it('migre les fichiers anciens', () => {
    expect(migrateSettings({ theme: 'light' })).toEqual({ ...defaults(), theme: 'light' });
    expect(migrateSettings({ version: 0 })).toEqual(defaults());
  });
  it.each([null, [], { version: 2 }, { timerSeconds: 0 }, { timerSeconds: 1.5 }, { quickAccessSeconds: 301 }, { theme: 'blue' }, { launchAtStartup: 'true' }, { areaShortcut: 'Win+Shift+S' }, { areaShortcut: 'Ctrl+Ctrl+S' }, { saveDirectory: 'relative' }])('refuse %j', value => {
    expect(() => migrateSettings(value)).toThrow();
  });
  it('accepte jamais et les limites', () => {
    const s = { ...defaults(), quickAccessSeconds: 0, timerSeconds: 60, imageFormat: 'jpg' };
    expect(validateSettings(s)).toEqual(s);
  });
  it('exige tous les champs à la sauvegarde', () => expect(() => validateSettings({ version: 1 })).toThrow());
});
