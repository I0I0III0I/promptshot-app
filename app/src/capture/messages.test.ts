import { expect, it } from 'vitest';
import { friendly } from './messages';

// C5 : la barre compacte de la défilante (440 × 72 px) affiche trois lignes : chaque message tient en entier.
it('keeps every scroll capture message short enough for the compact bar', () => {
  const raws = ['Chevauchement ambigu', 'Réduisez la zone', 'trop grande', 'Écran modifié', 'timeout', 'busy', 'Sélection périmée', 'OpenClipboard', 'os error 5', 'os error 112', 'autre'];
  const fallbacks = ['La capture défilante a échoué. Annulez puis recommencez.', 'La capture défilante n’a pas pu démarrer. Annulez puis recommencez.', 'La capture n’a pas pu être terminée. Réessayez.'];
  for (const raw of raws) for (const fallback of fallbacks) {
    const text = friendly(raw, fallback);
    expect(text.length, text).toBeLessThanOrEqual(92);
    expect(text).not.toMatch(/…$/);
  }
  expect(friendly('Chevauchement ambigu', '')).toContain('plus lentement');
  expect(friendly('Chevauchement ambigu', '')).toContain('sans animation');
  expect(friendly('Chevauchement ambigu', '')).toContain('recommencez');
});
