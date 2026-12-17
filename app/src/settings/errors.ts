/** Message affichable : jamais de code système brut (« os error 5 », « 0x800401D0 »…). */
export function settingsError(error: unknown): string {
  const raw = (error instanceof Error ? error.message : typeof error === 'string' ? error : '').trim();
  if (raw) console.debug('[PromptShot] réglages', raw);
  // Codes système, piles, chemins (C:\…, \\serveur), messages anglais : détail en console uniquement.
  if (!raw || /os error|0x[0-9a-f]{4,}|panicked|Err\(|Error:|\bat line\b|undefined|null|\\|\b[A-Za-z]:[\\/]|\b(?:the|failed|cannot|unable|invalid|denied|not found)\b/i.test(raw)) {
    return 'Une erreur inattendue est survenue. Réessayez ; si elle persiste, redémarrez PromptShot.';
  }
  return raw;
}
