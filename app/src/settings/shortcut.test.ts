import { describe, expect, it } from 'vitest';
import { canonical, parseShortcut, readKeyboard, shortcutKeys, shortcutLabel, shortcutProblem } from './shortcut';
import { settingsError } from './errors';
import { defaults, migrateSettings, validateSettings } from './model';

const ev = (key: string, code: string, mods: Partial<Record<'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey', boolean>> = {}) =>
  ({ key, code, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...mods });

describe('raccourcis (S2)', () => {
  it('affiche « Maj » et « Impr. écran » dans l’ordre Ctrl, Alt, Maj', () => {
    expect(shortcutKeys('Ctrl+Shift+S')).toEqual(['Ctrl', 'Maj', 'S']);
    expect(shortcutLabel(canonical({ modifiers: ['Shift', 'Alt', 'Ctrl'], key: '1' }))).toBe('Ctrl + Alt + Maj + 1');
    expect(shortcutLabel('PrintScreen')).toBe('Impr. écran');
    expect(shortcutKeys('')).toEqual([]);
  });
  it('rejette les formes que le moteur natif ne comprend pas', () => {
    for (const bad of ['Win+S', 'Ctrl+Ctrl+S', 'Ctrl+', 'Ctrl+Space', 'Ctrl+F25']) expect(parseShortcut(bad)).toBeNull();
    expect(shortcutProblem('S')).toContain('ajoutez Ctrl, Alt ou Maj');
    expect(shortcutProblem('PrintScreen')).toBeNull();
    expect(shortcutProblem('F13')).toBeNull();
  });
  it('l’enregistreur refuse les combinaisons qui casseraient la frappe ou les fenêtres', () => {
    expect(shortcutProblem('Ctrl+C')).toContain('presque toutes les applications');
    expect(shortcutProblem('Shift+A')).toContain('majuscules');
    expect(shortcutProblem('Alt+F')).toContain('menus');
    expect(shortcutProblem('Alt+F4')).toContain('ferme les fenêtres');
    expect(shortcutProblem('Ctrl+Shift+S')).toBeNull();
    // Les fichiers existants restent valides (seule la structure est vérifiée au chargement).
    expect(shortcutProblem('Ctrl+C', { structuralOnly: true })).toBeNull();
  });
  it('lit le clavier : lettres selon la disposition, chiffres selon la position, Windows signalé', () => {
    expect(readKeyboard(ev('a', 'KeyQ', { ctrlKey: true, shiftKey: true }))).toEqual({ modifiers: ['Ctrl', 'Shift'], key: 'A', win: false });
    expect(readKeyboard(ev('&', 'Digit1', { ctrlKey: true, altKey: true })).key).toBe('1');
    expect(readKeyboard(ev('F9', 'F9', { altKey: true })).key).toBe('F9');
    expect(readKeyboard(ev('PrintScreen', 'PrintScreen')).key).toBe('PrintScreen');
    expect(readKeyboard(ev('s', 'KeyS', { metaKey: true })).win).toBe(true);
    expect(readKeyboard(ev('Control', 'ControlLeft', { ctrlKey: true })).key).toBeNull();
  });
});

describe('réglages : nouvelles préférences (S1, S2, S5)', () => {
  it('les anciens fichiers reçoivent les valeurs par défaut', () => {
    const { editorDefaultTool: _t, editorThickness: _e, welcomeShown: _w, shortcutArea: _a, ...v3 } = defaults();
    const migrated = migrateSettings(JSON.parse(JSON.stringify(v3)));
    expect(migrated.editorDefaultTool).toBe('rect');
    expect(migrated.editorThickness).toBe(4);
    expect(migrated.welcomeShown).toBe(false);
    expect(migrated.shortcutArea).toBe(defaults().shortcutArea);
  });
  it('refuse un outil inconnu, une épaisseur hors bornes et deux actions sur la même combinaison', () => {
    expect(() => validateSettings({ ...defaults(), editorDefaultTool: 'laser' })).toThrow();
    expect(() => validateSettings({ ...defaults(), editorThickness: 0 })).toThrow();
    expect(() => validateSettings({ ...defaults(), editorThickness: 33 })).toThrow();
    expect(() => validateSettings({ ...defaults(), shortcutWindow: defaults().areaShortcut })).toThrow(/déjà/);
    expect(validateSettings({ ...defaults(), shortcutWindow: '' }).shortcutWindow).toBe('');
  });
});

describe('messages d’erreur (X1)', () => {
  it('masque les erreurs système brutes et garde les messages rédigés', () => {
    expect(settingsError('Access is denied. (os error 5)')).toContain('Réessayez');
    expect(settingsError(new Error('HRESULT 0x80070005'))).toContain('Réessayez');
    expect(settingsError(undefined)).toContain('Réessayez');
    expect(settingsError('Ce dossier n’est pas accessible en écriture.')).toBe('Ce dossier n’est pas accessible en écriture.');
  });
});
