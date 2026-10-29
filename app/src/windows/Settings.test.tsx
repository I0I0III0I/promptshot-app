import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { PsRoot } from '../ds/components';
import { defaults } from '../settings/model';
import { Settings } from './Settings';

describe('fenêtre Réglages V1', () => {
  it('affiche les seuls onglets V1 et les contrôles du DS', () => {
    const html = renderToStaticMarkup(<PsRoot><Settings initialSettings={defaults()} /></PsRoot>);
    for (const text of ['Général', 'Raccourcis', 'Capture', 'Quick Access', 'Éditeur', 'À propos', 'Sombre', 'Clair', 'Système', 'Changer…', 'PNG', 'JPG']) expect(html).toContain(text);
    for (const text of ['Arrière-plan', 'Historique', 'OCR', 'All-In-One']) expect(html).not.toContain(text);
    expect(html).toContain('ps-toggle'); expect(html).toContain('ps-seg');
  });
  it.each(['dark', 'light'] as const)('emploie le thème DS %s sans couleur locale', theme => {
    const html = renderToStaticMarkup(<PsRoot initial={theme}><Settings initialSettings={{ ...defaults(), theme }} /></PsRoot>);
    expect(html).toContain(`data-theme="${theme}"`);
    expect(html.includes('ps-root ps-light')).toBe(theme === 'light');
  });
  it('expose le défaut de fermeture et la position', () => {
    const html = renderToStaticMarkup(<PsRoot><Settings initialSettings={defaults()} initialTab="Quick Access" /></PsRoot>);
    expect(html).toContain('value="8"'); expect(html).toContain('Bas gauche'); expect(html).toContain('Bas droite');
  });
});
