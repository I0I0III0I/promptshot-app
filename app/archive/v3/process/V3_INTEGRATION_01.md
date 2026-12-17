# I01 — candidat intégré F01/F02/F03 et verticale manuelle assistée

## Résultat

Candidat Windows privé réellement compilé via le CLI Tauri normal, offline/locked, après correction locale du P2 show et raccordement des quatre commandes scroll. Build sortie 0, profil release terminé en 2 min 50 s. Aucun lancement UI ni installation. Ce résultat n'est pas une qualification native ni une clôture V3 ; l'horizontale n'est pas intégrée par cette mission.

EXE : `C:/Users/<utilisateur>/Documents/PromptShot/app/tests/out/v3-integrated-01/cargo-target/release/promptshot.exe`

SHA256 relu sur les octets après build : `6d9932f398d2721e5abc27e72c87359168f1a841a2d2c83132ebdd5b37233a77`

Taille : 13 893 120 octets. ProductName : `PromptShot SYNTH V3 Integrated 01`. Identifiant privé : `dev.promptshot.qa.v3.integrated01.5a388106dba54ebaa1c3d3a85d4d1701`.

Preuves : `app/tests/out/v3-integrated-01/`. `candidate.json`, `build-command.json`, `build-result.json`, `build.log` et `final-verification.json` conservent identité, commande, sortie, configuration effective et vérification finale. Les 239 entrées du manifeste d'entrée correspondent encore aux fichiers courants après build.

## Delta produit limité

- `src-tauri/src/scroll_capture.rs` : remplacer le `?` direct sur show par une branche d'erreur appelant le cancel existant avec l'id et le caller exacts, puis rendre l'erreur show d'origine. Le cancel ne retire le slot qu'après correspondance id ET owner, positionne cancelled, masque ce seul HUD, envoie CANCEL et scroll-ended corrélé. Aucun nouvel end_session global, aucun Quick/historique publié par ce chemin. Une session reentrante plus récente n'est pas annulée ; le refus du cancel ancien est volontairement sans effet.
- `src-tauri/src/lib.rs` : exactement `capture::scroll_start`, `capture::scroll_step`, `capture::scroll_stop`, `capture::scroll_cancel` ajoutés après all_in_one_ocr_capabilities au generate_handler existant. Aucun autre state/mod/plugin/import/dépendance/permission nouveau. CaptureState et les sous-modules capture existaient déjà.
- Aucun changement F03 : cinq fichiers Pinned/tray/CSS ont exactement leurs empreintes de revue ; lib.rs retrouve exactement son empreinte de revue après retrait des quatre lignes ajoutées. Contrôle dans `integration-integrity.json`.

Pas de refonte de l'échec emit antérieur ni du timer de session. Les limites S01 restent explicites : refus d'une session de 300 s à l'entrée step/stop, mais pas d'expiration automatique/libération de buffers au repos. Ce candidat ne prétend pas corriger cette limite.

## Reproduction P2 et récupération

`boundary.py` extrait les vraies fonctions start, cancel, is_current et active dans un témoin Rust. Doubles explicites : App/événements/flow, disposition et show/hide Windows, consommation des fenêtres figées, géométrie validée et thread GUI. Il ne lance pas d'App, de fenêtre, de capture GDI ou de worker. Aucune API Quick/history n'est fournie au témoin ; une publication ajoutée à ces fonctions ferait échouer sa compilation.

- `python tests/out/v3-integrated-01/boundary.py red` : rustc 0 ; exécution 101, 2 PASS/1 FAIL précisément sur « failed show must release active session », après sélection consommée et emit réussi. `show-red.log` et source/binaire RED conservés.
- Même commande avec `green` après correction : 3 PASS, sortie 0, dans `show-green.log`.
- Même commande avec `final` : 4 PASS, sortie 0, dans `show-final.log`. Ajouts de couverture : ancien id incapable d'annuler le nouveau slot, nouveau id capable de l'annuler ; sélection périmée refusée avant consommation.

Les quatre cas finaux vérifient : show refusé après consommation libère active et émet la terminaison/flow ; une nouvelle sélection est ensuite admise par le vrai start ; show ancien ne détruit pas la génération récente ; caller étranger refusé ; sélection périmée refusée sans mutation. Ce sont des preuves de frontière source avec effets OS doublés, pas une panne show réellement provoquée sur Windows ni une preuve de livraison événementielle IPC multi-WebView. L'Overlay actuel filtre déjà scroll-ended par sessionId.

## Commandes réellement exécutées et sorties

Depuis `C:/Users/<utilisateur>/Documents/PromptShot/app`, sans npm pretest/prebuild ni sync-ds. `validate.py` conserve COMMAND/CWD/EXIT dans chaque log et les commandes détaillées dans `results-front.json` / `results-rust.json`. Ne pas additionner les suites ciblées à la suite globale.

| Commande | Résultat | Preuve |
|---|---|---|
| `node node_modules/typescript/bin/tsc --noEmit --incremental false` | 0 | typecheck.log |
| `node node_modules/vitest/vitest.mjs run src/capture src/pinned src/quick/QuickAccess.test.tsx src/route.test.ts src/history/History.test.tsx --no-cache` | 0 ; 20 fichiers, 215 tests PASS | frontend-targeted.log |
| `node node_modules/vitest/vitest.mjs run --no-cache` | 0 ; 83 fichiers, 1039 tests PASS | frontend-global.log |
| `node node_modules/vitest/vitest.mjs run --config tests/out/v3-integrated-01/source.config.mjs` | 0 ; 2 contrats textuels scroll/history PASS, hors include habituel | scroll-source.log |
| `cargo check --manifest-path src-tauri/Cargo.toml --offline --locked` | 0 ; vrai produit avec run/Builder/generate_handler, target dev existant réutilisé | cargo-check.log |
| `cargo test --manifest-path src-tauri/Cargo.toml --offline --locked --lib` | 101 ; 120 PASS, 1 FAIL, 1 ignored préexistant | cargo-product-tests.log |
| `cargo test --manifest-path tests/v3-s01-harness/Cargo.toml --offline --locked --target-dir tests/out/v3-integrated-01/module-target -- --skip retained_gdi_views_pass_product_session_and_final_codec_without_offsets` | 0 ; 3 PASS, 1 filtré ; doc-tests 0 | scroll-codec.log |
| `rustc --edition=2021 --test tests/v3-scroll-spike/session_tests.rs -o tests/out/v3-integrated-01/session-tests.exe`, puis cet EXE | 0 puis 0 ; 6 PASS | scroll-session-compile.log / scroll-session.log |
| `rustc --edition=2021 --test tests/v3-scroll-spike/core_tests.rs -o tests/out/v3-integrated-01/stitch-tests.exe`, puis cet EXE | 0 puis 0 ; 9 PASS | scroll-stitch-compile.log / scroll-stitch.log |
| `python tests/out/v3-integrated-01/verify_integrity.py` | 0 ; F03 préservé, contrats textuels exécutés | integration-integrity.json / scroll-source.log |
| `python tests/out/v3-integrated-01/final_verify.py` | 0 ; EXE relu, sources et F01 inchangés, totaux frontend recomptés par programme | final-verification.json |

Le test ignored Rust exige déjà une fixture SYNTH explicite d'export ; aucune désactivation ajoutée. Les cinq tests du module pinned sont PASS dans la suite produit, ainsi que les tests quick (dont possession/admission pinned) et les autres tests history. Warnings Rust de code/imports inutilisés conservés (10 au build), avertissements frontend conservés ; pas de cargo fix ni masquage.

### Échec Rust élargi conservé, non assimilé à un succès

`history_adapter::tests::synthetic_actor_persists_only_under_guard_reserved_history_leaf`, history_adapter_tests.rs:73 : attendu `[history-data, webview-data]`, obtenu `[diagnostic, history-data, webview-data]`. Le chemin atteint a bien persisté/restauré les octets avant cette assertion. `test_webview_profile::prepare` appelle déjà `test_diagnostic::reserve` avant de réserver webview-data. Le test a exactement les mêmes octets que dans le manifeste du candidat F01 (`history_failure_test_unchanged_since_f01: true`). Il s'agit d'une attente de test devenue incompatible avec la réservation diagnostic préexistante ; aucune preuve de régression des écritures historique due à I01. Le journal signale aussi l'absence de ressource icône du binaire de test.

Pas de retouche de ce test V2 ni de suppression/skip pour repeindre la suite en vert. La suite Rust globale reste donc ROUGE. Le cargo check et le build release sont réellement verts ; ce sont des affirmations distinctes. L'historique scroll persisté/repris dans l'application n'est toujours pas qualifié par les deux contrôles de tokens ni par ces tests.

## Build privé et préservation

Lecture préalable puis adaptation de `tests/out/v3-f01-review/prepare_build.py`. `prepare_build.py`, `effective-prepare-build.py` et `recipe-provenance.json` conservent la recette et son origine. Réutilisation du cache F01 par `shutil.copytree`, sans hardlinks ; EXE/PDB produits copiés retirés avant rebuild. Frontend-dist, Cargo target et répertoires temporaires appartiennent uniquement à la nouvelle feuille. Namespace distinct ; pas d'écrasement de F01.

Commande exécutée :

`node.exe node_modules/@tauri-apps/cli/tauri.js build --no-bundle --ci --verbose --config C:/Users/<utilisateur>/Documents/PromptShot/app/tests/out/v3-integrated-01/tauri-private.json -- --offline --locked`

Environnement conservé dans build-command.json : CARGO_NET_OFFLINE=true, CARGO_TARGET_DIR privé, TEMP/TMP/TMPDIR privés, CI=true ; variables TAURI_* et PROMPTSHOT_TEST_* héritées retirées. beforeBuildCommand limité aux binaires locaux tsc puis Vite vers frontend-dist privé. Le log atteste `cargo build --offline --locked --bins --features tauri/custom-protocol --release`. Le PE contient le nouvel identifier ; fingerprints custom-protocol et TAURI_CONFIG vérifiés. Aucun accès réseau demandé par cette recette offline.

F01 conservé à son emplacement original avec SHA256 `84e515e98906f3de77f2bef9a888f1721eb59897d469a867142d3e30803843d0`. Configuration Tauri originale inchangée. DS non édité/régénéré, source produit stable pendant le build.

Test retained volontairement filtré : il écrit dans l'ancienne preuve. Réutilisation historique explicite de `tests/out/v3-s01-integration/codec-retained-final.txt` (4 PASS dont relecture des neuf frames SYNTH, résultat 640×1800), sans prétendre nouveau rejeu. `retained-vertical.png` inchangé, SHA256 `e1230f48822272feda2803527bfb2a5b24e68687125168e0e21c637a5d9abd67`. Aucun changement du test ni écrasement de cette preuve.

## Handoff et limites

Le candidat est prêt pour une recette native séparément autorisée, après libération du créneau horizontal. Ne pas le lancer sans trace neuve existante sous app/tests/out, PROMPTSHOT_TEST_OUT vers cette trace et PROMPTSHOT_CONFIG_DIR privé ; le guard existant réserve les profils WebView et l'historique privés. Ne pas réutiliser une trace ni remplacer une installation personnelle.

Restent NON VÉRIFIÉS : clic traversant physique/récupération tray F03, rendu/opacité/taille/flèches/DPI natifs F02, véritable show refusé, placement HUD/pixels hors HUD, cycle vertical manuel réel vers un seul Quick puis Annoter, annulation worker sans publication réelle, restauration de géométrie à la capture suivante, transaction historique scroll et réouverture/restauration. L'horizontale a seulement ses travaux/preuves séparés ; le test stitch horizontal unitaire n'est pas une livraison horizontale.

Aucune UI, install, registre, commande réseau, commit, reset, push, délégation ou édition ETAT/DECISIONS par I01. Aucun fichier du worker HWHEEL modifié. Delta produit limité aux deux fichiers ci-dessus ; preuves et présent rapport ajoutés. Aucun handle build restant : processus `proc_474466ecd0b4` terminé sortie 0.
