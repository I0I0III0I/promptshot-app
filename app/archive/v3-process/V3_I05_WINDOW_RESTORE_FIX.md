# I05 — Agrandir / Restaurer → Annoter : qualification source terminée

## Verdict

Correctif `src-tauri/src/editor.rs` antérieur conservé sans modification supplémentaire. Tests permanents intégrés ; qualification ciblée source **PASS**. Aucun lancement UI, release, installation, registre ou commande Git destructive. Pas de fermeture/kill exécuté par ce lot. La validation physique HWND/WebView2 et la livraison restent hors de ce verdict.

## Écriture et session

Le premier inventaire lecture seule retrouvait I05 PID 6968 à son chemin `tests/out/v3-integrated-05/cargo-target/release/promptshot.exe`. La première adaptation du mock par `patch` a réussi. Le parent a ensuite signalé sa fermeture autorisée ; le contrôle CIM suivant ne retrouvait aucun processus `promptshot`, `cargo` ou `rustc`. La création du nouveau test et les patches ont réellement réussi, sans contournement de verrou. Le blocage d'écriture n'est plus reproduit ; son attribution historique à I05 n'est pas démontrée (notamment puisque le premier patch a réussi avant le signalement de fermeture).

## Changements de ce lot

- Ajout `tests/editor_window_visibility.py` : extraction des vrais corps ready/propriétaire existant/déduplication ; 6 assertions, dont refus `show` en déduplication. Option `--source` pour rejouer les mêmes assertions contre un `editor.rs` gelé. Répertoires de preuve exclusifs, par défaut dans le scratch Hermes.
- Adaptation `tests/editor_pool_product_probe.py` : double `Window.show() -> Result<(),String>` nécessaire au drain corrigé ; sortie optionnelle explicite et défaut horodaté exclusif, pour ne plus écraser ses preuves antérieures.
- Aucun autre changement produit. `editor.rs` reste SHA256 `169407cc4e3f42e1c198024e16cffd9f3b09ef870ad73175c21484f34e037dcd`. Pool et projet correspondent encore aux identités documentées du handoff précédent.

## Résultats exécutés

| Contrôle | Résultat |
|---|---|
| Visibilité contre source antérieure gelée, même runner permanent | rustc 0 ; **0 PASS / 6 FAIL**, exit 101 attendu |
| Visibilité contre source actuelle | rustc 0 ; **6 PASS**, exit 0 |
| Produit admission/attribution/retrait Quick | **5 PASS**, exit 0 |
| Protocole pool | **8 PASS**, exit 0 |
| Handoff projet/captures | **16 PASS**, exit 0 |
| `cargo check --offline --locked` | exit **0** |
| `cargo test --offline --locked editor::opening_trace_tests -- --test-threads=1` | **2 PASS**, exit 0 |
| `cargo test --offline --locked project::tests -- --test-threads=1` | **8 PASS**, exit 0 |
| `node node_modules/typescript/bin/tsc --noEmit` | exit **0** |
| Vitest QuickAccess / EditorOpeningTrace / EditorLayersMargin / EditorExport, un worker | **4 fichiers / 34 tests PASS**, exit 0 |
| `git diff --check` ciblé editor et tests | exit **0** |

Ne pas additionner les suites source-bound qui se recouvrent. Warnings Rust (unused/dead code) et avertissement Node localStorage conservés ; pas présentés comme corrigés. La suite Cargo globale n'a pas été exécutée.

## Preuves et limites

Nouvelles sorties brutes, commandes exactes, codes et synthèse vérifiée :

`C:/Users/<utilisateur>/AppData/Local/hermes/cache/scratch/v3-i05-resume-20261104/qualification-summary.json`

Sous-répertoires `visibility-red-evidence`, `visibility-green-evidence`, `product-evidence`, et journaux `cargo-*`, `tsc`, `vitest`. Runner scratch : `i05_resume_checks.py`. Les nouvelles preuves protocole sont `tests/out/v3-editor-pool-fix/i05-resume-20261104.*` ; handoff : `tests/out/v3-editor-project-handoff-fix/i05-resume-20261104/`. Aucun ancien répertoire de preuve n'a été réutilisé comme sortie ; les temporaires de l'ancien refus restent en place. Aucun EXE livré, staging Git ou historique n'a été volontairement modifié par ce lot ; pas d'attestation globale par inventaire avant/après.

La cause source reste le cache VISIBLE Tao non synchronisé par le placement HWND direct, et le faux succès d'un propriétaire caché. Le correctif préexistant appelle `show()` après placement et avant succès/réutilisation. Les tests doublent explicitement fenêtre/OS/cache Tao ; ils ne prouvent ni le HWND historique ni une réparation native déjà livrée. Les suites calques/marge, export et projet ciblées restent vertes ; aucun changement de capture normale, calques/marge ou codec pshot dans ce lot.
