# Étape 8 — palette V1

## Contrat livré

- `Palette.tsx` compose uniquement `PanelSection`, `Swatch` et `IconButton` du DS. Les huit couleurs Spectrum proviennent des variables `--ps-*`; aucune modification du DS. Les valeurs RGB prélevées et favorites sont des **données utilisateur**, pas des couleurs de chrome.
- Choisir une couleur règle celle des prochains tracés et recolore la sélection courante (une entrée annuler/rétablir; choisir sa couleur existante ne crée pas d'entrée).
- Favoris : champ additif `favoriteColors: string[]` dans le **même** `settings.json` natif version 1. Anciens fichiers migrés vers `[]`. Ordre d'ajout conservé, couleurs RGB opaques `#RRGGBB` majuscules uniques, maximum 64. Pas de localStorage/IndexedDB/fichier divergent.
- `invoke('set_favorite_color', {color, present}) -> string[]` : ajout/retrait idempotent, patch de l'état disque courant sous `WRITE_LOCK`, sauvegarde native existante, relecture exacte, événement `settings-changed`. Pas d'effets registre/raccourci. `set_settings` conserve les favoris courants plutôt que ceux d'un formulaire potentiellement ancien; ce champ s'édite exclusivement par la commande dédiée.
- `invoke('pick_screen_color', {request}) -> string | null` : jeton unique côté appelant, fenêtre appelante `editor-*` identifiée nativement. `#RRGGBB` en succès, `null` à l'annulation, rejet sur erreur/concurrence. **Pipette écran native GDI**, pas EyeDropper Chromium ni lecture du canevas. Image de tous les écrans figée au démarrage de la sélection; coordonnées physiques et origines négatives.
- `invoke('cancel_screen_color', {request})` annule uniquement le couple fenêtre/jeton. Annulation avant départ mémorisée de façon bornée. Démontage React ignore les résultats tardifs et demande l'annulation. Destruction native de l'éditeur nettoie aussi la session.
- Un écran = un bouclier Win32 opaque topmost, classe `PromptShotEyedropper`; `WM_LBUTTONDOWN` **et** `WM_LBUTTONUP` consommés, `SetCapture` pendant le clic. Aucun polling GetAsyncKeyState. Validation au relâchement seulement après une pression reçue. Échap/clic droit/perte d'activation/changement d'affichage/fermeture annulent. Fenêtres détruites avant libération des frames GDI; création partielle nettoyée. Capture et pipette mutuellement exclusives sur le fil principal.
- `editor_report` de test ajoute `page.paletteColor` et les boutons d'aside à `page.controls`.

## Vérifications automatiques, sans bureau

Depuis `app/` :

```sh
node scripts/sync-ds.mjs
npm test
npm run build
cargo test --manifest-path src-tauri/Cargo.toml --lib
cargo build --manifest-path src-tauri/Cargo.toml --release
python -m py_compile tests/palette_harness.py
```

TDD RED observé puis GREEN sur migration/validation, persistance native, coordonnées/couleur et geste, jetons d'annulation, Spectrum/favoris/pipette UI, branchement éditeur + annuler/rétablir, protection contre accusé de sauvegarde périmé et lecture après démontage. Tests DOM sous jsdom (nouvelle dépendance **de développement seulement**); frontières Tauri/Konva/canevas mockées, modèle et historique réels.

## Banc natif fourni, NON exécuté dans cette livraison

Après intégration et reconstruction release par le parent, dans une plage bureau exclusive :

```sh
python tests/palette_harness.py --armed palette
```

Le garde `--armed` est obligatoire. Ce banc réemploie les bancs capture/quick/editor : il **arrête les processus PromptShot existants**, lance l'exécutable release, écrit des réglages de test isolés, affiche des mires synthétiques et manipule souris/clavier. Il ne reconfigure pas les moniteurs. Le programme à tester doit correspondre au commit courant; les dépendances des bancs existants (Pillow, NumPy, Tk) doivent être disponibles.

Il exige un pixel de mire réellement visible hors éditeur sur chaque écran, compare la couleur obtenue à une lecture écran indépendante au curseur physique exact, vérifie l'absence de clic transmis à la mire, la destruction des boucliers, Échap sans changement et un nouveau départ. Un écran sans pixel synthétique visible est une précondition en échec, pas une qualification implicite. Rapport : `tests/out/<label>/report.json`.

**Restent à qualifier par le parent** : exécution de ce banc, pixels écran réels à 100–200 %/origines négatives, focus WebView2/Win32 et annulation/fermeture sur matériel, absence de régression capture (banc 10/10, délai <300 ms, mémoire au repos <150 Mo). Les tests unitaires ne constituent pas une preuve native. La pipette n'ajoute pas de loupe spécifique; elle réemploie les frames de capture et un curseur croix natif, sans toucher à la loupe de capture.

## Arbitrages à remonter (DECISIONS_V1 non modifié)

À valider par I0I0III0I : maximum 64 favoris, RGB opaque canonique, favoris globaux partagés entre éditeurs, couleur active non persistée (seuls les favoris le sont), sélection par clic au relâchement sur l'image écran figée. Le champ additif reste en version 1 car le migrateur existant complète les valeurs manquantes; ne pas redéployer un ancien binaire qui refuse les nouveaux champs.

L'audit npm signale les six vulnérabilités de la chaîne existante Vite/Vitest/esbuild/tinypool (déjà signalées par `npm ci` avant ajout de jsdom). Aucune mise à niveau majeure hors périmètre n'a été tentée. Deux avertissements Rust préexistants restent : `frozen::handles` et `settings::initialize` inutilisés.
