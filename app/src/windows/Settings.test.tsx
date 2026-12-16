import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { PsRoot } from '../ds/components';
import { defaults } from '../settings/model';
import { Settings } from './Settings';

describe('fenêtre Réglages', () => {
  it('affiche les sept onglets, la recherche et aucun pied Annuler/Enregistrer (application immédiate)', () => {
    const html = renderToStaticMarkup(<PsRoot><Settings initialSettings={defaults()} /></PsRoot>);
    for (const text of ['Général', 'Raccourcis', 'Capture', 'Accès rapide', 'Éditeur', 'Historique', 'À propos', 'Sombre', 'Clair', 'Système', 'Changer…', 'PNG', 'JPG', 'Rechercher un réglage']) expect(html).toContain(text);
    for (const text of ['Quick Access', 'All-In-One', 'Enregistrer</button>', 'Annuler</button>', 'Modifications non enregistrées']) expect(html).not.toContain(text);
    expect(html).toContain('ps-toggle'); expect(html).toContain('ps-seg');
  });
  it.each(['dark', 'light'] as const)('emploie le thème DS %s sans couleur locale', theme => {
    const html = renderToStaticMarkup(<PsRoot initial={theme}><Settings initialSettings={{ ...defaults(), theme }} /></PsRoot>);
    expect(html).toContain(`data-theme="${theme}"`);
    expect(html.includes('ps-root ps-light')).toBe(theme === 'light');
  });
  it('expose le délai de fermeture et la position de l’accès rapide', () => {
    const html = renderToStaticMarkup(<PsRoot><Settings initialSettings={defaults()} initialTab="quick" /></PsRoot>);
    expect(html).toContain('value="8"'); expect(html).toContain('Bas gauche'); expect(html).toContain('Bas droite');
  });
  it('dessine un enregistreur par action avec le vocabulaire « Maj »', () => {
    const html = renderToStaticMarkup(<PsRoot><Settings initialSettings={{ ...defaults(), shortcutArea: 'Ctrl+Shift+A' }} initialTab="shortcuts" /></PsRoot>);
    for (const label of ['Capture tout-en-un', 'Zone', 'Fenêtre', 'Plein écran', 'Plein écran avec minuteur', 'Défilante', 'Copier du texte', 'Ouvrir l’historique']) expect(html).toContain(label);
    expect(html).toContain('aria-label="Zone : Ctrl + Maj + A"');
    expect(html).toContain('>Maj<');
    expect(html).not.toContain('>Shift<');
    expect(html).toContain('Choisir un raccourci pour Fenêtre');
  });
  it('onglet Éditeur : outil à l’ouverture, épaisseur et couleurs favorites', () => {
    const html = renderToStaticMarkup(<PsRoot><Settings initialSettings={{ ...defaults(), editorDefaultTool: 'arrow', editorThickness: 6, favoriteColors: ['#FF4B3E'] }} initialTab="editor" /></PsRoot>);
    expect(html).toContain('Outil sélectionné'); expect(html).toContain('Flèche : prêt à dessiner');
    expect(html).toContain('value="6"');
    expect(html).toContain('Retirer #FF4B3E des favoris');
    expect(html).toContain('Ajouter aux favoris');
  });
  it('À propos : marque, dossiers et accueil', () => {
    const html = renderToStaticMarkup(<PsRoot><Settings initialSettings={defaults()} initialTab="about" /></PsRoot>);
    for (const text of ['PromptShot', 'Dossier des captures', 'Dossier des réglages', 'Bienvenue dans PromptShot', '© 2026 PromptShot']) expect(html).toContain(text);
  });
});
