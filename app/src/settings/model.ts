export interface Settings {
  version: 1;
  favoriteColors: string[];
  theme: 'dark' | 'light' | 'system';
  launchAtStartup: boolean;
  /** Empty means the OS Pictures/PromptShot directory. Resolved by get_settings. */
  saveDirectory: string;
  imageFormat: 'png' | 'jpg';
  areaShortcut: string;
  showMagnifier: boolean;
  showCrosshair: boolean;
  timerSeconds: number;
  quickAccessSeconds: number;
  quickAccessPosition: 'bottom-left' | 'bottom-right';
  quickAccessSize: 'small' | 'medium' | 'large';
}
export const defaults = (): Settings => ({
  version: 1, favoriteColors: [], theme: 'system', launchAtStartup: false, saveDirectory: '', imageFormat: 'png',
  areaShortcut: 'Ctrl+Shift+S', showMagnifier: true, showCrosshair: true, timerSeconds: 3,
  quickAccessSeconds: 8, quickAccessPosition: 'bottom-left', quickAccessSize: 'medium',
});
export class SettingsValidationError extends Error {
  constructor(public readonly field: keyof Settings, message: string) {
    super(message);
    this.name = 'SettingsValidationError';
  }
}
export function validateSettings(input: unknown): Settings {
  // Validation is strict on save: never silently replace an invalid user choice.
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Réglages invalides');
  const s = input as Record<string, unknown>;
  const d = defaults();
  if (!Array.isArray(s.favoriteColors) || s.favoriteColors.length > 64 ||
      s.favoriteColors.some(c => typeof c !== 'string' || !/^#[0-9A-F]{6}$/.test(c)) ||
      new Set(s.favoriteColors).size !== s.favoriteColors.length) throw new Error('Favoris invalides');
  for (const key of Object.keys(d) as (keyof Settings)[]) {
    if (typeof s[key] !== typeof d[key]) throw new Error(`Réglage invalide : ${key}`);
  }
  const oneOf = (key: string, values: unknown[]) => { if (!values.includes(s[key])) throw new Error(`Réglage invalide : ${key}`); };
  oneOf('version', [1]); oneOf('theme', ['dark', 'light', 'system']); oneOf('imageFormat', ['png', 'jpg']);
  oneOf('quickAccessPosition', ['bottom-left', 'bottom-right']); oneOf('quickAccessSize', ['small', 'medium', 'large']);
  for (const [key, min, max] of [['timerSeconds', 1, 60], ['quickAccessSeconds', 0, 300]] as const) {
    if (!Number.isInteger(s[key]) || (s[key] as number) < min || (s[key] as number) > max) throw new SettingsValidationError(key, key === 'timerSeconds'
      ? 'Saisissez une durée entière de 1 à 60 secondes pour le minuteur.'
      : 'Saisissez une durée entière de 0 à 300 secondes pour la fermeture automatique (0 = jamais).');
  }
  if (!/^(?:(?:Ctrl|Alt|Shift)\+)+(?:[A-Z]|[0-9]|F(?:[1-9]|1[0-9]|2[0-4]))$/.test(s.areaShortcut as string)) throw new SettingsValidationError('areaShortcut', 'Raccourci : Ctrl/Alt/Maj + lettre, chiffre ou F1–F24 requis (Win réservé)');
  const parts = (s.areaShortcut as string).split('+');
  if (new Set(parts).size !== parts.length) throw new SettingsValidationError('areaShortcut', 'Modificateur répété');
  const path = s.saveDirectory as string;
  if (path.includes('\0') || (path !== '' && !/^(?:[A-Za-z]:[\\/]|\\\\[^\\]+\\[^\\]+)/.test(path))) throw new Error('Dossier : chemin Windows absolu requis');
  return Object.fromEntries(Object.keys(d).map(key => [key, s[key]])) as unknown as Settings;
}
/** v0 / unversioned files gain missing defaults; unknown future versions are never overwritten. */
export function migrateSettings(input: unknown): Settings {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Réglages invalides');
  const s = input as Record<string, unknown>;
  if (s.version !== undefined && s.version !== 0 && s.version !== 1) throw new Error('Version de réglages non prise en charge');
  return validateSettings({ ...defaults(), ...s, version: 1 });
}
