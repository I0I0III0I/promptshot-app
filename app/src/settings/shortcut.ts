/**
 * Raccourcis globaux : forme canonique « Ctrl+Alt+Shift+Touche » (comprise par le moteur natif),
 * affichage en français (« Maj », « Impr. écran »), et règles de sécurité de l'enregistreur.
 */
export const MODIFIERS = ['Ctrl', 'Alt', 'Shift'] as const;
export type Modifier = typeof MODIFIERS[number];

const KEY = /^(?:[A-Z]|[0-9]|F(?:[1-9]|1[0-9]|2[0-4])|PrintScreen)$/;
const LABEL: Record<string, string> = { Ctrl: 'Ctrl', Alt: 'Alt', Shift: 'Maj', PrintScreen: 'Impr. écran' };

export interface ParsedShortcut { modifiers: Modifier[]; key: string }

export function parseShortcut(value: string): ParsedShortcut | null {
  const parts = value.split('+');
  const key = parts.pop() ?? '';
  if (!KEY.test(key)) return null;
  const modifiers: Modifier[] = [];
  for (const part of parts) {
    if (!(MODIFIERS as readonly string[]).includes(part) || modifiers.includes(part as Modifier)) return null;
    modifiers.push(part as Modifier);
  }
  return { modifiers, key };
}

export function canonical({ modifiers, key }: ParsedShortcut): string {
  return [...MODIFIERS.filter(m => modifiers.includes(m)), key].join('+');
}

/** Libellés des touches, dans l'ordre d'affichage : ['Ctrl', 'Maj', 'S']. */
export function shortcutKeys(value: string): string[] {
  const parsed = parseShortcut(value);
  if (!parsed) return value ? [value] : [];
  return [...MODIFIERS.filter(m => parsed.modifiers.includes(m)), parsed.key].map(k => LABEL[k] ?? k);
}

/** Texte lisible : « Ctrl + Maj + S ». */
export function shortcutLabel(value: string): string {
  return shortcutKeys(value).join(' + ');
}

/**
 * Message d'explication si la combinaison est refusée, sinon null.
 * structuralOnly : seulement ce que le moteur natif refuse (fichiers existants, validation de sauvegarde).
 */
export function shortcutProblem(value: string, { structuralOnly = false } = {}): string | null {
  const parsed = parseShortcut(value);
  if (!parsed) return 'Utilisez Ctrl, Alt ou Maj avec une lettre, un chiffre, F1 à F24 ou Impr. écran.';
  const { modifiers, key } = parsed;
  const standalone = key === 'PrintScreen' || /^F(1[3-9]|2[0-4])$/.test(key);
  if (!modifiers.length && !standalone) return `${LABEL[key] ?? key} seule ne suffit pas : ajoutez Ctrl, Alt ou Maj.`;
  if (structuralOnly) return null;
  const label = shortcutLabel(value);
  const alnum = /^[A-Z0-9]$/.test(key);
  if (modifiers.length === 1 && alnum && modifiers[0] === 'Ctrl') return `${label} est utilisé par presque toutes les applications : ajoutez Maj ou Alt.`;
  if (modifiers.length === 1 && alnum && modifiers[0] === 'Shift') return `${label} sert à écrire des majuscules : ajoutez Ctrl ou Alt.`;
  if (modifiers.length === 1 && alnum && modifiers[0] === 'Alt') return `${label} ouvre les menus des applications : ajoutez Ctrl ou Maj.`;
  if (key === 'F4' && modifiers.length === 1 && (modifiers[0] === 'Alt' || modifiers[0] === 'Ctrl')) return `${label} ferme les fenêtres : choisissez une autre combinaison.`;
  return null;
}

export interface KeyReading { modifiers: Modifier[]; key: string | null; win: boolean }

/**
 * Lit une frappe pour l'enregistreur. Les lettres suivent la disposition du clavier (e.key, comme
 * les touches virtuelles de Windows) ; chiffres et touches de fonction suivent la position (e.code).
 */
export function readKeyboard(e: Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey'>): KeyReading {
  const modifiers: Modifier[] = [];
  if (e.ctrlKey) modifiers.push('Ctrl');
  if (e.altKey) modifiers.push('Alt');
  if (e.shiftKey) modifiers.push('Shift');
  const win = e.metaKey || e.key === 'Meta' || e.key === 'OS';
  let key: string | null = null;
  if (/^[a-z]$/i.test(e.key)) key = e.key.toUpperCase();
  else if (/^Key[A-Z]$/.test(e.code)) key = e.code.slice(3);
  else if (/^Digit[0-9]$/.test(e.code)) key = e.code.slice(5);
  else if (/^Numpad[0-9]$/.test(e.code)) key = e.code.slice(6);
  else if (/^F(?:[1-9]|1[0-9]|2[0-4])$/.test(e.key)) key = e.key;
  else if (e.key === 'PrintScreen' || e.code === 'PrintScreen') key = 'PrintScreen';
  return { modifiers, key, win };
}
