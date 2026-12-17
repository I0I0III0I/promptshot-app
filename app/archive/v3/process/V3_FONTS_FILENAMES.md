# V3 — polices et noms des sorties (points 12–13)

## État
Implémenté et testé hors bureau ; **revue indépendante IO requise avant admission**, qualification native et validation utilisateur non effectuées. Aucun lancement d'app, dialogue utilisateur, installation, réseau, rebuild release, commit ou changement des compteurs. Base dirty préservée ; aucun changement aux flèches/calques/marge existants, ni aux modèles/types/codec.

## Polices
- Choix **Geist / Geist Mono**, les deux familles déjà embarquées via `main.tsx` et `@fontsource-variable`. Aucun téléchargement ni nouvelle dépendance. Chargement explicite des deux faces avant premier document Canvas (un simple `document.fonts.ready` ne déclenche pas une face encore inutilisée).
- Choix avant création et édition de la sélection ; historique undo/redo et `fontFamily` existant persisté en `.pshot` v1. Rendu écran et export passent par `drawText`, inchangé.
- Anciennes familles libres conservées sans migration et affichées dans le choix. Le preset historique `mono` garde son override ; choisir explicitement Geist depuis ce preset repasse à `plain`, pour que la police choisie soit réellement rendue. Autres styles inchangés.
- Test raster réel Skia avec chargement des **WOFF2 locaux réels** : affichage `drawText` et `exportRaster` identiques octet par octet, pour chaque famille, après roundtrip. Ce n'est pas une preuve WebView2/native.

## Contrat des noms / couverture des producteurs
Format : `PromptShot - YYYY-MM-DD HH-mm-ss.ext`, heure locale Windows configurée, seconde entière. Quick et son drag gardent l'instant de capture ; nouvelle sauvegarde projet/export/drag éditeur prennent l'instant de l'action. Conversion Windows vérifiée, erreur explicite si date invalide/hors limites, extensions alphanumériques validées.

| Producteur réel | Couverture |
|---|---|
| `quick.rs::save_capture` via `quick_save` | PNG/JPG suivant réglages ; nouveau nom commun, écriture unique atomique sans écrasement |
| `quick.rs::write_drag_png` via `quick_drag` | PNG visible au destinataire OLE ; même nom horodaté et réservation atomique |
| `export.rs::editor_export(Save)` | Dialogue PNG librement renommable ; défaut horodaté ; refus des autres extensions inchangé |
| `export.rs::prepare_drag` | PNG aplati visible au destinataire OLE ; nom horodaté unique ; publication après préparation miniature |
| `project.rs::project_save` nouveau / Save As | Dialogue `.pshot` librement renommable ; défaut horodaté ; validation extension inchangée |
| `project.rs::project_save` Save existant | **Chemin existant conservé**, pas de copie créée ; contrôle de modification externe et remplacement atomique inchangés |

Les dialogues conservent la confirmation de remplacement native rfd : aucun changement des noms explicitement choisis. L'absence d'écrasement automatique est garantie par `NamedTempFile::persist_noclobber`, pas par `exists()` suivi de `write()` ; collisions suffixées ` (2)`, ` (3)`… avec plafond explicite 10000. Les remplacements explicitement confirmés et Save sur projet existant restent intentionnels. Interaction/confirmation des vrais dialogues NON TESTÉE ici.

Inventaire source : les deux seuls `save_file()` produit sont export PNG et projet. Pas d'autre export texte/CSV/PDF trouvé ; le helper sait formater d'autres extensions mais aucun faux chemin/producteur ajouté. Presse-papiers/OCR/QR n'ont pas de nom fichier. Fichiers de l'historique (`history_store`), réglages, WebView, originaux internes, traces `test_diagnostic`/capture/OCR et fixtures de banc gardent leurs identifiants internes : ils ne sont pas renommés.

## Tests réellement exécutés
- RED puis GREEN : contrôle police absent ; chargement explicite des faces absent ; ancien nom Quick ; extension invalide acceptée ; course `exists/write` (24 auteurs, un seul chemin obtenu au RED).
- TypeScript `node node_modules/typescript/bin/tsc --noEmit` : PASS après correction d'un import `node:path` non typé dans le nouveau test (aucune dépendance ajoutée).
- Vitest ciblé final : **99 tests / 9 fichiers PASS**, dont EditorFonts, fontsRoundtrip, textDrawing, exportRaster, pshot, EditorLayersMargin, EditorArrowFeedback, EditorOpeningTrace, EditorBackground. Log : `tests/out/v3-fonts-filenames/frontend.log`. Avertissement préexistant Node localStorage.
- Cargo produit offline/locked : Quick `editor_lifetime_tests` **20 PASS** ; projet **8 PASS** ; export **6 PASS, 1 ignoré** (fixture explicite historique) ; noms **4 PASS**. Avertissements existants dead_code/unused conservés. Logs séparés `rust-export.log`, `rust-names.log` dans la nouvelle feuille.
- Harness indépendant `tests/v3-fonts-filenames-harness` incluant le **vrai module produit** : **4 PASS**. Date injectée exacte, extensions, fuseaux fixes UTC+1/UTC-1 avec passage d'année sans toucher au fuseau global, date antérieure refusée, 24 publications simultanées même nom/seconde et vérification de chaque contenu.
- `git diff --check` ciblé : PASS.

Commandes depuis `app/` :
```sh
node node_modules/typescript/bin/tsc --noEmit
node node_modules/vitest/vitest.mjs run src/editor/EditorFonts.test.tsx src/editor/fontsRoundtrip.test.ts src/editor/textDrawing.test.ts src/editor/exportRaster.test.ts src/editor/model/pshot.test.ts src/editor/EditorLayersMargin.test.tsx src/editor/EditorArrowFeedback.test.tsx src/editor/EditorOpeningTrace.test.tsx src/editor/EditorBackground.test.tsx
cargo test --offline --locked --manifest-path src-tauri/Cargo.toml --lib quick::editor_lifetime_tests
cargo test --offline --locked --manifest-path src-tauri/Cargo.toml --lib project::tests
cargo test --offline --locked --manifest-path src-tauri/Cargo.toml --lib export::tests
cargo test --offline --locked --manifest-path src-tauri/Cargo.toml --lib editor::output_names::tests
cargo test --offline --locked --manifest-path tests/v3-fonts-filenames-harness/Cargo.toml --target-dir tests/out/v3-fonts-filenames/cargo
```

## Fichiers propres à ce lot
Modifiés par ajouts ciblés : `src/editor/Editor.tsx`, `src-tauri/src/editor.rs` (déclaration du module sans toucher lib), `quick.rs`, `project.rs`, `export.rs` (producteur réel de l'éditeur).
Créés : `src/editor/EditorFonts.test.tsx`, `src/editor/fontsRoundtrip.test.ts`, `src-tauri/src/output_names.rs`, `tests/v3-fonts-filenames-harness/{Cargo.toml,Cargo.lock,lib.rs}`, ce rapport et feuille `tests/out/v3-fonts-filenames/`.

## Portes restantes
Revue indépendante du helper et raccordement IO, vrais dialogues (renommer/annuler/confirmer remplacement), ouverture et sauvegarde répétée d'un projet existant via UI, sélection police/glyphes WebView2, drag réellement reçu. Aucun statut V3 global ou acceptation utilisateur déduit de ces tests. Les compteurs restent expressément différés.
