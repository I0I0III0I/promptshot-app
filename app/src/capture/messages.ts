/**
 * X1 : aucune erreur brute (code Win32, message Rust, `String(e)`) ne s'affiche telle quelle.
 * Le détail technique part dans la console (diagnostic) ; l'utilisateur lit une phrase actionnable.
 */
const RULES: Array<[RegExp, string]> = [
  [/OpenClipboard|presse-papiers|clipboard|0x800401D0/i, 'Le presse-papiers est utilisé par une autre application. Réessayez dans un instant.'],
  [/Accès refusé|access is denied|os error 5|permission denied/i, 'Accès refusé au dossier d’enregistrement. Choisissez un autre dossier dans les Réglages.'],
  [/espace disque|no space|os error 112/i, 'Le disque est plein : libérez de l’espace puis réessayez.'],
  [/Réduisez la zone/i, 'Réduisez la zone : il faut un peu de place à côté pour l’aperçu du défilement.'],
  [/trop grande|8192|16 ?Mpx|Mio/i, 'Le résultat serait trop grand. Capturez une zone plus petite ou défilez moins loin.'],
  [/écran modifié|Écran absent|topolog|écran inconnu/i, 'La disposition des écrans a changé. Relancez la capture.'],
  [/chevauchement|overlap|raccord|ambigu|assemblage|animation|instable/i, 'Le défilement n’a pas pu être assemblé. Faites défiler plus lentement, sans animation à l’écran, puis recommencez.'],
  [/expir|délai|timeout/i, 'La capture a expiré. Recommencez.'],
  [/occupé|busy|déjà en cours|encore active/i, 'Une autre capture est en cours. Patientez un instant.'],
  [/périmé|stale|remplacé|étrang|Relais de sélection refusé|choix d’écran a changé|aucune capture en cours/i, 'Cette sélection n’est plus active. Relancez la capture.'],
];

/** Phrase lisible pour une erreur ; `fallback` décrit l'action qui a échoué, en français courant. */
export function friendly(error: unknown, fallback: string): string {
  const raw = error instanceof Error ? error.message : typeof error === 'string' ? error : JSON.stringify(error ?? '');
  if (raw) console.debug('[PromptShot]', fallback, raw);
  for (const [pattern, text] of RULES) if (pattern.test(raw)) return text;
  return fallback;
}
