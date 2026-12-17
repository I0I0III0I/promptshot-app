import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { PsRoot } from '../ds/components';
import { defaults } from '../settings/model';
import { Settings } from './Settings';
import { BACKGROUND_PRESET_LABELS } from '../editor/model/backgroundPresetLabels';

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
  it('onglet Arrière-plan : « Aucun » puis les 20 fonds aux noms français, marge désactivée sans fond', () => {
    const none = renderToStaticMarkup(<PsRoot><Settings initialSettings={defaults()} initialTab="background" /></PsRoot>);
    expect(none).toContain('Fond par défaut'); expect(none).toContain('aria-label="Aucun"');
    expect(none.match(/role="radio"/g)).toHaveLength(21);
    for (const name of ['Marée', 'Corail', 'Crépuscule', 'Nuit bleue', 'Océan']) expect(none).toContain(`aria-label="${name}"`);
    for (const name of ['Tide', 'Ember', 'Lagoon', 'Dawn']) expect(none).not.toContain(`aria-label="${name}`);
    expect(none).toContain('Un projet .pshot rouvert garde toujours son propre fond.');
    expect(none).toMatch(/role="spinbutton" aria-valuenow="64"[^>]*disabled/);
    const tide = renderToStaticMarkup(<PsRoot><Settings initialSettings={{ ...defaults(), defaultBackground: 'tide', defaultBackgroundPadding: 96 }} initialTab="background" /></PsRoot>);
    expect(tide).toContain('<strong class="settings-bg-name">Marée</strong> : posé à l’ouverture');
    expect(tide).toContain('data-tip="Marée"'); expect(tide).toContain('value="96"');
  });
  it('les 20 fonds portent des noms français tous distincts', () => {
    const names = Object.values(BACKGROUND_PRESET_LABELS);
    expect(names).toHaveLength(20);
    expect(new Set(names.map(n => n.toLowerCase())).size).toBe(20);
    for (const [a, b] of [['Tison', 'Braise'], ['Aurore', 'Aube']]) expect(names.includes(a) && names.includes(b)).toBe(false);
  });
  it('onglet Reconnaissance de texte : Automatique, Français, Anglais', () => {
    const html = renderToStaticMarkup(<PsRoot><Settings initialSettings={{ ...defaults(), ocrLanguage: 'en-US' }} initialTab="recognition" /></PsRoot>);
    for (const text of ['Reconnaissance de texte', 'Langue par défaut', 'Automatique', 'Français', 'Anglais', 'Le texte est toujours lu en anglais.', 'capture tout-en-un']) expect(html).toContain(text);
    expect(html).not.toMatch(/>OCR</);
  });
  it('À propos : marque, dossiers et accueil', () => {
    const html = renderToStaticMarkup(<PsRoot><Settings initialSettings={defaults()} initialTab="about" /></PsRoot>);
    for (const text of ['PromptShot', 'Dossier des captures', 'Dossier des réglages', 'Bienvenue dans PromptShot', '© 2026 PromptShot']) expect(html).toContain(text);
  });
});
