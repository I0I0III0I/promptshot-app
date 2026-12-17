# Bancs de test de `app/tests/`

Classement établi le 17/12/2026 (axe 4 de l'audit) en lançant chaque banc hors ligne quand c'était possible.
Aucun fichier n'a été déplacé : ce document est la carte du dossier. Trois groupes :

1. **Automatisé** : tourne sans bureau ni application lancée, vert à la date du classement.
2. **Natif manuel** : exige un vrai Windows 11 (bureau interactif, écrans réels, application construite).
3. **Archive / spike / obsolète** : ne compile plus, échoue sur le code actuel ou dépend d'une préparation disparue.
   À ne pas lancer tel quel ; à requalifier ou à supprimer.

Sauf mention contraire, les commandes se lancent depuis `app/`. Les sorties vont dans `tests/out/` (ignoré par git) ;
certains bancs anciens écrivent encore dans `../tests/out/` (racine du dépôt, ignorée aussi).

## Suites principales (hors de ce dossier, lancées par la CI)

| Suite | Commande |
| --- | --- |
| Tests front Vitest (`src/**/*.test.ts(x)`) + tests du design system | `npm test` |
| Tests du design system seuls (`design/promptshot-ui/tests/*.test.ts`) | `npm run test:ds` |
| Tests Rust (`src-tauri`, avec et sans la fonctionnalité `qa`) | `npm run test:rust` |
| Typage, tests front, lint et tests Rust d'un coup | `npm run test:all` |
| Lint ESLint | `npm run lint` |

La CI (`.github/workflows/ci.yml`) lance aussi `cargo clippy --lib` et `cargo audit`.

## 1. Automatisé (hors CI, hors ligne)

Ces bancs ne lancent ni l'application ni de fenêtre. Ils ne sont pas encore dans la CI : à y raccorder après
une période de stabilité (un passage de `native_window_owner.test.mjs` a échoué une fois sur deux exécutions).

| Banc | Rôle | Commande |
| --- | --- | --- |
| `editor-layout-theme.test.mjs` | Vérificateur de thème injecté dans l'éditeur (JSDOM) | `node --test tests/editor-layout-theme.test.mjs` |
| `native_cdp.test.mjs` | Client CDP des bancs natifs, WebSocket doublé | `node --test tests/native_cdp.test.mjs` |
| `native_settings_cancel.test.mjs` | Assertion d'annulation du banc natif des réglages | `node --test tests/native_settings_cancel.test.mjs` |
| `native_window_owner.test.mjs` | Courtier de processus des bancs natifs, processus inerte | `node --test tests/native_window_owner.test.mjs` |
| `test_export_fixture.py` | Projet `.pshot` de synthèse et inspecteur PNG | `python -m unittest tests/test_export_fixture.py` |
| `test_network_sampling.py` | Collecteur d'échantillonnage réseau, frontières doublées | `python -m unittest tests/test_network_sampling.py` |
| `test_settings_consumer_isolation.py` | Préparation du banc des consommateurs de réglages | `python -m unittest tests/test_settings_consumer_isolation.py` |
| `test_ui_review_ownership.py` | Appels Win32 du banc de revue UI, frontières inertes | `python -m unittest tests/test_ui_review_ownership.py` |
| `native_window_owner_test.py` | Propriété des fenêtres (module Python), sans DLL Win32 | `python -m unittest tests/native_window_owner_test.py` |
| `editor_pool_reentrance.py` (+ modèle `editor_pool_harness.rs`) | Réentrance du pool d'éditeurs, source réelle compilée par rustc | `python tests/editor_pool_reentrance.py` |
| `editor_window_visibility.py` | Visibilité de la fenêtre d'éditeur, source réelle compilée | `python tests/editor_window_visibility.py <dossier-de-preuves>` |
| `selection_completion_guard.py` | Prédicat de relais de fin de sélection | `python tests/selection_completion_guard.py` |
| `selection_relay_guard.py` | Prédicat d'autorisation du relais de sélection | `python tests/selection_relay_guard.py` |
| `v2-window-capture-harness/` | Matte/composite CPU de `window_capture.rs` | `cargo test --manifest-path tests/v2-window-capture-harness/Cargo.toml` |
| `v3-fonts-filenames-harness/` | Polices locales et noms de fichiers | `cargo test --manifest-path tests/v3-fonts-filenames-harness/Cargo.toml` |
| `v3-pshot-curved-harness/` | Aller-retour `.pshot` des flèches courbes | `cargo test --manifest-path tests/v3-pshot-curved-harness/Cargo.toml` |

Données et utilitaires partagés (pas des bancs) : `fixtures/` (lue par `EditorDeliveryOffline` et
`EditorCurvedSaveOracle`), `background-png-fixtures.ts` (lue par `src/editor/model/backgroundPng.test.ts`),
`export_fixture.py`, `editor-layout-check.js`.

## 2. Natif manuel (Windows 11 réel)

Prérequis communs : Windows 11, Python 3.12, application construite avec les crochets de test
(`cargo build --release --features qa` dans `src-tauri`, ou `npm run tauri build -- --features qa`), bureau
interactif réservé au banc (ne pas toucher souris ni clavier). Plusieurs bancs exigent `--armed` pour
confirmer qu'ils pilotent le vrai bureau. Variables utilisées : `PROMPTSHOT_TEST_OUT`, `PROMPTSHOT_CONFIG_DIR`.

| Banc | Rôle | Commande |
| --- | --- | --- |
| `smoke.ps1` | Fumée : lancement, instance unique, mémoire au repos < 150 Mo | `powershell -File tests/smoke.ps1 [-Exe <promptshot.exe>]` |
| `mem.py`, `mem_types.py` | Mémoire au repos (cahier des charges §4) et détail par processus WebView2 | `python tests/mem.py [promptshot.exe] [attente-s]` ; `python tests/mem_types.py [args WebView2]` |
| `display_inventory.py` | Inventaire des écrans, disposition et DPI (lecture seule) | `python tests/display_inventory.py [sortie.json]` |
| `capture_harness.py` | Capture de zone sur mire synthétique, multi-écrans | `python tests/capture_harness.py [config] [préfixe]` |
| `loupe_harness.py` | Pixels exacts sous le curseur dans la loupe | `python tests/loupe_harness.py [config]` |
| `modes_harness.py` | Plein écran, minuteur, fenêtre | `python tests/modes_harness.py [config]` |
| `quick_harness.py` | Quick Access Overlay | `python tests/quick_harness.py [config]` |
| `keyboard_probe.py` | Focus clavier de l'overlay après le raccourci global | `python tests/keyboard_probe.py` |
| `editor_harness.py` | Éditeur natif, source physique ou synthétique 3840×2160 | `python tests/editor_harness.py [source] [args]` |
| `crop_harness.py` | Recadrage : ratio, magnétisme, historique | `python tests/crop_harness.py [config]` |
| `shapes_harness.py` | Formes V1 : raccourcis, tracé réel, pixels écran | `python tests/shapes_harness.py [config] [outil]` |
| `mask_layers_harness.py` (+ `probe_close.py`) | Ordre des calques et rasterisation des masques | `python tests/mask_layers_harness.py [config] [préfixe]` |
| `filled_parity_harness.py` | Rectangle plein : aperçu et presse-papiers identiques | `python tests/filled_parity_harness.py --armed` |
| `area_adjust_harness.py` | Ajustement de la zone après sélection | `python tests/area_adjust_harness.py --armed --label <nom>` |
| `palette_harness.py` | Palette (étape 8) | `python tests/palette_harness.py --armed` |
| `image_harness.py` (+ `ole_file_source.ps1`) | Image et combinaison (étape 9), glisser-déposer OLE | `python tests/image_harness.py --armed` |
| `project_harness.py` | Projets `.pshot` (étape 10), sans registre | `python tests/project_harness.py --armed` |
| `export_harness.py` (+ `ole_file_target.py`) | Sorties de l'éditeur : copier, exporter, glisser | `python tests/export_harness.py --armed --exe <promptshot.exe>` |
| `association_harness.py` | Ouverture par défaut des `.pshot` via le shell (pas une qualification d'installeur) | `python tests/association_harness.py --armed` |
| `quick_feedback_harness.py` (+ `capture_quick_view.mjs`) | Pause clavier et erreurs d'enregistrement visibles du Quick Access | `python tests/quick_feedback_harness.py --armed --label <NOM>` |
| `settings_consumers_harness.py` | Raccourci persistant, enregistrement JPEG, minuteur non par défaut | `python tests/settings_consumers_harness.py --armed` |
| `ui_review_harness.py` (+ `native_editor_layout.mjs`) | Preuves visuelles de l'éditeur natif | `python tests/ui_review_harness.py --armed --label <NOM>` |
| `network_sampling_harness.py` | Échantillonnage TCP/UDP autour d'un banc natif (100 % local) | `python tests/network_sampling_harness.py --armed` |
| `native_settings_harness.mjs` (+ `native_settings_validation.mjs`) | Fenêtre des réglages réelle et commandes natives | `node tests/native_settings_harness.mjs <NOM> --armed [--validation]` |
| `editor-layout-headless.mjs` | Mise en page de l'éditeur dans Edge sans tête (Edge requis) | `node tests/editor-layout-headless.mjs` |
| `i06-visual-feedback.mjs` | Rendu isolé React/DS du retour visuel I06 | `node tests/i06-visual-feedback.mjs [étape]` |
| `native-ocr/` | OCR WinRT (packs de langue français et anglais requis) | `powershell -File tests/native-ocr/generate-fixtures.ps1` puis `cargo test --manifest-path tests/native-ocr/Cargo.toml` |
| `v2-history-store-harness/` (+ `history_policy_tests.rs`) | Stockage de l'historique : capacité, crash, purge | par ses lanceurs : `python tests/v2-history-store-harness/purge_run.py`, `capacity_run.py`, `crash_run.py`, `purge_qualify.py` (non requalifié : `cargo test` seul échoue faute de `V2_PURGE_FIXTURES`) |

Utilitaires des bancs natifs : `native_cdp.mjs`, `native_window_owner.mjs`, `native_window_owner.py`.

## 3. Archive / spike / obsolète

Constat du 17/12/2026 : ces bancs visaient un état antérieur du code (V2, débuts de V3) ou un chemin disparu.

| Banc | Constat |
| --- | --- |
| `EDITOR_UI_V1.md`, `EXPORT_V1.md`, `IMAGE_V1.md`, `PALETTE.md`, `PROJECT_V1.md` | Notes de livraison V1 (pas des bancs) ; leur place est dans `app/archive/v1/` |
| `run_configs.sh` | Appelle `../prototypes/etape0/test/display.py`, retiré du dépôt (branche `etape0-prototype`) |
| `v2-window-alpha-spike/`, `v3-auto-scroll-spike/`, `v3-scroll-spike/` | Spikes de faisabilité terminés (verdicts dans leurs README / `RESULTAT.md`) |
| `v3-auto-scroll-integration/`, `v3-horizontal-integration/` | Contrats source de l'intégration du défilement ; `axis_contract.test.ts` échoue sur le code actuel |
| `v3-s01-harness/` | Ne compile plus (`capture` absent de la racine du crate) ; `source.test.ts` échoue |
| `v2-history-handoff-harness/`, `v2-history-handoff-integration-harness/` | Dépendent de fichiers extraits dans `tests/out/` par un pré-vol disparu |
| `v2-history-integration-harness/`, `v2-history-private-seam-contracts.py` | Cherchent `test_webview_profile` / `reserve_history` sous une forme qui n'existe plus |
| `v2-history-window-layout.py`, `v2-history-window-layout.mjs` | Chemins de sortie de l'ancienne arborescence |
| `v2-shadow-integration-harness/` | Le build.rs ne retrouve plus les marqueurs de la source extraite |
| `v2-background-project-harness/` | Exige `tests/out/v2-background-core/project-corpus.json` (généré par `scripts/background-project-corpus.ts`), absent |
| `v2-window-wgc-harness/`, `v2-window-wgc-project.ts`, `v2-window-wgc-verify.py` | Ne compile plus (`qa` absent de la racine du crate) |
| `window_staging_collector.py`, `window_staging_collector_test.py`, `prepare_window_collector_followup.py` | Collecteur WGC de V2 ; ses tests échouent (chemins temporaires invalides) |
| `diagnostic_hook_receipts.py`, `diagnostic_hook_receipts_test.py`, `diagnostic_noabort_probe.py` | Ancienne arborescence `tests/out` à la racine ; la sonde ne compile plus |
| `native_window_owner_legacy_test.py` | Régression figée : le code inline qu'elle extrait n'existe plus |
| `editor_pool_product_probe.py`, `editor_project_handoff.py`, `timer_native_probe.py`, `scroll_repeat_boundary.py`, `window_admission_native_probe.py`, `window_terminal_native_probe.py` | Sondes « source-bound » : la source extraite ne compile plus avec leurs doublures |
| `import-pinned-reference.mjs`, `recovery_fix_run.py` | Scripts ponctuels d'une session de correction passée |
