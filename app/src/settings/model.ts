import { shortcutProblem } from './shortcut';

/** Outils proposés au lancement de l'éditeur (mêmes identifiants que editor/tools.ts). */
export const EDITOR_TOOLS = ['arrow', 'line', 'rect', 'rectFill', 'ellipse', 'text', 'counter', 'pencil', 'highlighter', 'blur', 'pixelate', 'spotlight'] as const;
export type EditorDefaultTool = typeof EDITOR_TOOLS[number];
/** Raccourcis globaux, un par action (vide = aucun). `areaShortcut` porte la capture tout-en-un. */
export const SHORTCUT_KEYS = ['areaShortcut', 'shortcutArea', 'shortcutWindow', 'shortcutScreen', 'shortcutTimer', 'shortcutScroll', 'shortcutText', 'shortcutHistory'] as const;
export type ShortcutKey = typeof SHORTCUT_KEYS[number];
/** Langue de la reconnaissance de texte (« auto » = première langue installée, français d’abord). */
export const OCR_LANGUAGE_SETTINGS = ['auto', 'fr-FR', 'en-US'] as const;
export type OcrLanguageSetting = typeof OCR_LANGUAGE_SETTINGS[number];
/** Identifiants stables des préréglages de fond (editor/model/backgroundPresets.ts), « none » = aucun. */
export const DEFAULT_BACKGROUNDS = ['none', 'tide', 'signal', 'ember', 'dawn', 'lagoon', 'iris', 'flare', 'mint', 'graphite', 'paper', 'noir',
  'nuit-bleue', 'nuit-rose', 'braise', 'glacier', 'aube', 'citron', 'ocean', 'prisme', 'halo'] as const;
export type DefaultBackground = typeof DEFAULT_BACKGROUNDS[number];
export const BACKGROUND_PADDING_MAX = 512;

export interface Settings {
  version: 1;
  favoriteColors: string[];
  theme: 'dark' | 'light' | 'system';
  launchAtStartup: boolean;
  /** Empty means the OS Pictures/PromptShot directory. Resolved by get_settings. */
  saveDirectory: string;
  imageFormat: 'png' | 'jpg';
  areaShortcut: string;
  shortcutArea: string;
  shortcutWindow: string;
  shortcutScreen: string;
  shortcutTimer: string;
  shortcutScroll: string;
  /** « Copier du texte » : zone reconnue puis texte copié (S3). */
  shortcutText: string;
  shortcutHistory: string;
  showMagnifier: boolean;
  showCrosshair: boolean;
  /** Son d'obturateur court à la capture (C9). */
  captureSound: boolean;
  timerSeconds: number;
  quickAccessSeconds: number;
  quickAccessPosition: 'bottom-left' | 'bottom-right';
  quickAccessSize: 'small' | 'medium' | 'large';
  editorDefaultTool: EditorDefaultTool;
  editorThickness: number;
  /** Carte d'accueil du premier lancement déjà présentée. */
  welcomeShown: boolean;
  /** Langue utilisée par la reconnaissance automatique (éditeur et capture Texte). */
  ocrLanguage: OcrLanguageSetting;
  /** Fond appliqué à l’ouverture d’une nouvelle capture (jamais à un projet rouvert). */
  defaultBackground: DefaultBackground;
  /** Marge de ce fond, en pixels. */
  defaultBackgroundPadding: number;
}
export const defaults = (): Settings => ({
  version: 1, favoriteColors: [], theme: 'system', launchAtStartup: false, saveDirectory: '', imageFormat: 'png',
  areaShortcut: 'Ctrl+Shift+S', shortcutArea: '', shortcutWindow: '', shortcutScreen: '', shortcutTimer: '', shortcutScroll: '', shortcutText: '', shortcutHistory: '',
  showMagnifier: true, showCrosshair: true, captureSound: true, timerSeconds: 3,
  quickAccessSeconds: 8, quickAccessPosition: 'bottom-left', quickAccessSize: 'medium',
  editorDefaultTool: 'rect', editorThickness: 4, welcomeShown: false,
  ocrLanguage: 'auto', defaultBackground: 'none', defaultBackgroundPadding: 64,
});
export class SettingsValidationError extends Error {
  constructor(public readonly field: keyof Settings, message: string) {
    super(message);
    this.name = 'SettingsValidationError';
  }
}
export function validateSettings(input: unknown): Settings {
  // Validation is strict on save: never silently replace an invalid user choice.
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Réglages illisibles.');
  const s = input as Record<string, unknown>;
  const d = defaults();
  if (!Array.isArray(s.favoriteColors) || s.favoriteColors.length > 64 ||
      s.favoriteColors.some(c => typeof c !== 'string' || !/^#[0-9A-F]{6}$/.test(c)) ||
      new Set(s.favoriteColors).size !== s.favoriteColors.length) throw new SettingsValidationError('favoriteColors', 'Couleurs favorites illisibles.');
  for (const key of Object.keys(d) as (keyof Settings)[]) {
    if (typeof s[key] !== typeof d[key]) throw new SettingsValidationError(key, 'Ce réglage a une valeur inattendue.');
  }
  const oneOf = (key: keyof Settings, values: readonly unknown[]) => { if (!values.includes(s[key])) throw new SettingsValidationError(key, 'Ce réglage a une valeur inattendue.'); };
  oneOf('version', [1]); oneOf('theme', ['dark', 'light', 'system']); oneOf('imageFormat', ['png', 'jpg']);
  oneOf('quickAccessPosition', ['bottom-left', 'bottom-right']); oneOf('quickAccessSize', ['small', 'medium', 'large']);
  oneOf('editorDefaultTool', EDITOR_TOOLS);
  oneOf('ocrLanguage', OCR_LANGUAGE_SETTINGS); oneOf('defaultBackground', DEFAULT_BACKGROUNDS);
  for (const [key, min, max, message] of [
    ['timerSeconds', 1, 60, 'Saisissez une durée entière de 1 à 60 secondes.'],
    ['quickAccessSeconds', 0, 300, 'Saisissez une durée entière de 0 à 300 secondes (0 = jamais).'],
    ['editorThickness', 1, 32, 'Saisissez une épaisseur entière de 1 à 32 px.'],
    ['defaultBackgroundPadding', 0, BACKGROUND_PADDING_MAX, `Saisissez une marge entière de 0 à ${BACKGROUND_PADDING_MAX} px.`],
  ] as const) {
    if (!Number.isInteger(s[key]) || (s[key] as number) < min || (s[key] as number) > max) throw new SettingsValidationError(key, message);
  }
  const used = new Map<string, ShortcutKey>();
  for (const key of SHORTCUT_KEYS) {
    const value = s[key] as string;
    if (value === '' && key !== 'areaShortcut') continue;
    const problem = shortcutProblem(value, { structuralOnly: true });
    if (problem) throw new SettingsValidationError(key, problem);
    if (used.has(value)) throw new SettingsValidationError(key, 'Ce raccourci est déjà attribué à une autre action.');
    used.set(value, key);
  }
  const path = s.saveDirectory as string;
  if (path.includes('\0') || (path !== '' && !/^(?:[A-Za-z]:[\\/]|\\\\[^\\]+\\[^\\]+)/.test(path))) throw new SettingsValidationError('saveDirectory', 'Choisissez un dossier sur ce PC.');
  return Object.fromEntries(Object.keys(d).map(key => [key, s[key]])) as unknown as Settings;
}
/** v0 / unversioned files gain missing defaults; unknown future versions are never overwritten. */
export function migrateSettings(input: unknown): Settings {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Réglages illisibles.');
  const s = input as Record<string, unknown>;
  if (s.version !== undefined && s.version !== 0 && s.version !== 1) throw new Error('Ces réglages viennent d’une version plus récente de PromptShot.');
  return validateSettings({ ...defaults(), ...s, version: 1 });
}
