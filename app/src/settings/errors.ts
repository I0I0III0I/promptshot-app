/** Message affichable : jamais de code système brut (« os error 5 », « 0x800401D0 »…). */
export function settingsError(error: unknown): string {
  const raw = (error instanceof Error ? error.message : typeof error === 'string' ? error : '').trim();
  if (!raw || /os error|0x[0-9a-f]{6,}|panicked|Err\(|Error:|\bat line\b|undefined|null/i.test(raw)) {
    return 'Une erreur inattendue est survenue. Réessayez ; si elle persiste, redémarrez PromptShot.';
  }
  return raw;
}
