# Réglages V1 — décisions à valider par I0I0III0I

Sources : `docs/cahier_des_charges_V3.md` §§2.1, 3–5, `docs/checklist_features_CleanShot.md` §§1, 3, 4, 12, étape 12 de `PLAN_V1.md` et référence `R_glages.html`. Le cahier des charges ne fixe pas une liste exhaustive de préférences : la liste ci-dessous est proposée, **à valider par I0I0III0I**.

| Onglet | Réglages retenus | Défaut / limites | Source |
|---|---|---|---|
| Général | Thème sombre / clair / système | Système | CDC §3 ; design Général |
| Général | Lancer au démarrage de Windows | Non | design Général ; icône en notification V1 |
| Général | Dossier d’enregistrement | Dossier Images Windows / PromptShot | design Général |
| Général | Format PNG / JPG | PNG | design Général ; sortie PNG V1 |
| Raccourcis | Capture de zone, modifiable ; conflit natif signalé avant sauvegarde | Ctrl+Shift+S ; Ctrl/Alt/Shift + A–Z, 0–9 ou F1–F24 ; Win exclu | CDC §4 ; décision V1 n°1 |
| Capture | Afficher la loupe ; afficher le viseur | Oui / oui | CDC §2.1 ; checklist §4.4 |
| Capture | Durée du minuteur | 3 s ; entier 1–60 s | CDC §3 ; décision V1 n°6 |
| Quick Access | Fermeture automatique | 8 s ; entier 0–300 s, 0 = jamais | checklist §3 ; design |
| Quick Access | Position | Bas gauche / bas droite ; défaut bas gauche, écran du curseur | checklist §3 ; design |
| Quick Access | Taille | Petite / moyenne / grande ; défaut moyenne | checklist §3 ; paliers proposés |
| Éditeur | Aucun interrupteur global inventé ; information sur les réglages contextuels | Styles d’outils, favoris et ratios restent dans l’éditeur | CDC §2.1 n’impose aucun réglage global d’éditeur |
| À propos | Information locale, version 0.1.0 | Lecture seule | design / Cargo.toml |

## Arbitrages — tous à valider par I0I0III0I

- Système par défaut conformément au `PsRoot initial="system"` de l’application ; lancement automatique désactivé par prudence (le prototype le montre activé).
- Bornes minuteur 1–60 s et fermeture 0–300 s ; pas de décimales. Trois tailles sémantiques ; l’intégrateur choisit leurs dimensions à partir du DS, sans ajouter de valeur visuelle ici.
- Le bouton **Changer…** révèle un champ de chemin Windows absolu (lettre de lecteur ou UNC), plutôt qu’un sélecteur natif : aucun plugin/commande supplémentaire ajouté. Un champ vide rétablit le dossier Images/PromptShot résolu par Rust. À valider : remplacer par une boîte native lors de l’intégration, si souhaité.
- Pas de préférence globale d’éditeur non spécifiée ; pas de mémorisation de style, lissage désactivable ou autre nouvelle fonction inventée. Gel de l’écran non désactivable en V1. Aucun onglet Arrière-plan, Historique, OCR, aucune option V2/V3.
- Sauvegarde explicite **Enregistrer** / **Annuler** ; thème appliqué après réussite, pas d’aperçu non sauvegardé. Fermer une fenêtre avec modifications affiche une demande d’enregistrer ou annuler ; aucun dialogue visuel ajouté.
- Pas de recherche décorative : les six onglets sont directs. Navigation bâtie avec les `Button` du DS, pas de composant visuel de navigation ajouté. La page n’emploie que les composants exportés du DS ; CSS local limité à la disposition et aux tokens du DS.
- Fichier `settings.json` dans `app.path().app_config_dir()` ; schéma version 1. Ancien JSON sans version ou version 0 : complété avec les défauts. Version future, contenu corrompu ou champ invalide : erreur visible, fichier conservé, pas de réinitialisation silencieuse. Écriture temporaire + sync + remplacement ; sérialisation des sauvegardes. Échec du registre ou de l’écriture : tentative de restauration du raccourci/démarrage avec résultat dans l’erreur.
- Lancement au démarrage via valeur `PromptShot` dans `HKCU\Software\Microsoft\Windows\CurrentVersion\Run`, chemin exécutable cité, sans élévation ni réseau. Aucun appel au registre n’est exécuté par les tests.
- Conflits : validation syntaxique côté TS/Rust puis réservation Windows avec le plugin global-shortcut avant écriture. Les applications concurrentes doivent tourner : impossible d’identifier une combinaison Raycast/PowerToys inactive. L’ancien raccourci est conservé si le nouveau est indisponible. Pas de promesse de nommer l’application propriétaire.

## Contrat d’intégration (fenêtre et menu volontairement non créés)

1. Importer `Settings` depuis `src/windows/Settings.tsx` dans le routage de l’intégrateur (route suggérée `?w=settings`, **non installée ici**). Monter sous le `PsRoot` existant, avec `SettingsThemeSync` à ses côtés. Dimension de référence 1040 × 780, fenêtre sans décorations conforme au README DS ; permission Tauri `core:window:allow-close` pour Fermer.
2. Le pont TS `settings/api.ts` appelle `get_settings` / `set_settings`, valide les réponses et relit le fichier après sauvegarde. `initialSettings` et `initialTab` servent aux tests SSR, pas de stockage navigateur parallèle.
3. Dans le setup Rust, **remplacer** le bloc de réservation du raccourci fixe par `settings::initialize(app.handle())` avec traitement visible de l’erreur. Garder le handler global actuel du défaut dans `lib.rs` : `settings.rs` ne le double pas. Ce remplacement est laissé à l’intégrateur pour respecter la contrainte de diff minimal de `lib.rs` (ici uniquement `mod settings;` et les deux commandes).
4. `main.tsx` monte déjà `SettingsThemeSync` dans le PsRoot non-capture ; les overlays de capture restent sombres conformément au prototype. `settings-changed` diffuse les préférences ; chaque fenêtre non-capture doit monter ce composant pour le thème persistant et les mises à jour interfenêtres. Le DS gère lui-même `prefers-color-scheme` et ses changements.
5. **À câbler par l’intégrateur des autres étapes** : `showMagnifier`, `showCrosshair`, `timerSeconds` dans la capture ; durée/position/taille dans Quick Access ; dossier/format dans les sorties (PNG/JPG réellement encodé, pas un PNG renommé). Les options sont persistées et exposées, mais ces consommateurs ne sont pas modifiés sur cette branche pour éviter les conflits avec les autres agents. Un réglage persisté n’est donc pas présenté comme un comportement de capture déjà vérifié.
6. Aucun lancement d’application, banc de capture, accès à l’écran, souris ou clavier global effectué pendant ce travail. La validation graphique et les essais réels registre/conflits sont à faire à l’intégration.
