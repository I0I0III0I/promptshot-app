# V3 — correctif F1 du handoff éditeur → projet

## Résultat et périmètre

**F1 corrigé au niveau source, RED → GREEN sur `create` et le vrai appelant `project::open_path`. Revue indépendante encore requise avant I05 ; aucune promotion/build I05.**

Seuls les produits `src-tauri/src/editor_pool.rs`, `editor.rs`, `project.rs` sont modifiés. Tests : ajout de `tests/editor_project_handoff.py`, adaptation/extension de `tests/editor_pool_harness.rs`. Preuves exclusivement nouvelles dans `tests/out/v3-editor-project-handoff-fix/`. `quick.rs` reste inchangé. Aucun UI, release, installation, kill, commit/reset/push, ETAT/DECISIONS ou ancien reçu modifié.

## Cause et correction

La réservation précédente était retirée par `end_external` **avant** `drain_pool`. Son booléen devenait périmé si le builder suivant pompait `Destroyed/forget` du projet. L'appelant publiait ensuite `opening` et le document vers un label absent. Un `emit_to` réussi n'attestait pas ce destinataire.

Le correctif sépare maintenant deux durées de vie :

1. La réservation de création/driver est libérée après le builder externe pour permettre le drain des captures admises.
2. Une réservation **externe du label/génération exact** survit à ce drain et à la notification. Les labels viennent du compteur monotone existant, sans réutilisation, même après échec. Une autre création projet reste explicitement refusée tant que le handoff précédent n'est pas terminé.
3. `forget` invalide cette génération **avant** le nettoyage des publications. `admit_external` utilise le même mutex pour valider puis publier uniquement les données mémoire. Pas d'intervalle natif entre cette validation et `opening`/attribution projet ; pas de simple existence-check ni de timeout.
4. `create` reçoit les deux frontières explicites de son vrai appelant : publication mémoire, puis notification potentiellement réentrante. `open_path` ne publie plus après le retour de `create`.
5. Builder, drain, émission et destruction restent hors verrou du protocole. Après notification, `finish_external` vérifie et retire seulement la génération attendue. Une fermeture pendant le drain empêche toute publication ; une fermeture pendant l'émission rend une erreur, sans recréer l'attribution nettoyée. L'erreur d'émission nettoie aussi `opening`, contrairement à l'ancien nettoyage limité au projet.

Le point de linéarisation du succès est la finalisation de génération après notification ; une fermeture ultérieure reste une fermeture normale, pas une garantie de durée de vie éternelle après retour. Le callback de publication est volontairement strictement mémoire : ne pas y déplacer `emit`, dispatch, builder ou autre appel pompant.

Les captures en attente sont toujours drainées, même si la création projet échoue. Elles reçoivent leur propre réussite/erreur explicite. Les snapshots et les cartes Quick sont préservés jusqu'à consommation de leur propre complétion ; une erreur projet ne consomme pas la capture.

## Tests réels et preuves

Toutes les commandes sont lancées depuis `app/`, sauf Cargo depuis `app/src-tauri/`. Les sorties brutes/exit codes et sources exactes sont conservés. Ne pas additionner les suites recouvrantes.

| Exécution | Résultat |
|---|---|
| `python -B tests/editor_project_handoff.py red-valid` **avant modification produit** | rustc 0 ; **10 PASS / 3 FAIL**, exit 101 : faux succès de `create`, faux succès du vrai `open_path` pendant drain et pendant notification |
| `python -B tests/editor_project_handoff.py red-portable --baseline tests/out/v3-editor-project-handoff-fix/red-valid` | matrice finale sur les sources antérieures gelées : rustc 0 ; **12 PASS / 4 FAIL**, exit 101, dont fermeture dans la notification de `create` |
| `python -B tests/editor_project_handoff.py green-portable` | même runner final, hashes identiques RED/GREEN ; rustc 0 ; **16 PASS**, exit 0 |
| `python -B tests/out/v3-editor-project-handoff-fix/run_checks.py` | **8 PASS** protocole source-bound ; Cargo **2 PASS** `editor::opening_trace_tests`, **8 PASS** `project::tests` ; chaque sous-commande exit 0 |
| `cargo check --offline --locked` | exit **0**, `cargo-check.json` ; warnings conservés |
| `python -B tests/out/v3-editor-project-handoff-fix/verify.py` | exit **0**, identité source, runner et préservation vérifiées |
| `git diff --check` sur les fichiers produit/test concernés | exit **0** |

La matrice couvre : fermeture réentrante du projet pendant le deuxième builder, fermeture pendant notification, fermeture dans son builder, erreur du builder externe, succès normal avec générations distinctes, erreur du builder capture résolue explicitement sans refuser le projet valide, erreur d'émission, conservation Quick avant lecture de la complétion, attribution et octets de snapshot exacts. Les cinq scénarios produit capture antérieurs restent verts. Les tests supplémentaires de protocole vérifient les labels étrangers/périmés, le refus de remplacement de génération, et la sérialisation publication/forget avec un véritable thread et canal, sans attente temporelle arbitraire.

### Frontières et limites

Les corps actuels de `create`, `open_path`, `prepare_project`, `submit_open`, `drain_pool`, `assign_request`, `destroy_editor`, `forget` et `quick::annotated` sont extraits ; le pool est compilé à partir de sa source exacte. Le runner permanent réutilise seulement les doubles/scénarios du template permanent `editor_pool_product_probe.py`, pas un ancien corps produit généré.

Doubles explicites : builder WebView, inventaire/fenêtres/destruction, dispatch main-thread inline, émission, trace, transport d'état Quick et validation codec projet. Le projet SYNTH est réellement lu sur disque et ses octets sont comparés après ouverture. Le test Cargo projet complète séparément la couverture codec/IO. Aucune qualification HWND/WebView2, renderer ready, fréquence de fermeture réelle, latence ou cause native historique I04 n'est revendiquée.

Le premier essai `red/` n'est **pas** un RED fonctionnel : compilation refusée à cause de CR doublés dans les commentaires du source extrait. Correction du harness uniquement : normalisation CRLF pour extraction texte, snapshots source conservés octet pour octet. Les vrais RED sont `red-valid/` puis les replays finaux. Les passes intermédiaires `green/`, `green-final/`, `green-verified/` et `red-final/` sont conservées, sans écrasement.

Suite Cargo globale non relancée dans ce lot ciblé : son échec historique `history_adapter::tests::synthetic_actor_persists_only_under_guard_reserved_history_leaf`, documenté dans la revue précédente, n'est ni corrigé ni promu au vert ici. Warnings Cargo et warning du harness conservés ; ils ne sont pas présentés comme absents.

## Préservation et identité

`verification.json` relie les sources finales, sources RED/GREEN, runners, sorties et exécutables de tests. Identités finales :

- `editor.rs` : `283bdfe7a94714fb51702b5501557a6105946607a887c2f388ab0c0af9350262`
- `editor_pool.rs` : `0495d0695dc96c73bc2a70d9e47130c5b42153fa24b693f2f41b75e9a81125f6`
- `project.rs` : `df4dc5a6623b98233c8708643d252ee84ecebd4d3a83cbe00edf505b402b8b71`

**1 136** fichiers historiques du manifeste précédent et **30** fichiers de preuve de la revue relus : aucune différence. Les EXE I03 et I04 ont toujours leurs SHA256 antérieurs (`293a0caa…` et `3cbfc8a6…`). Ce contrôle ne prétend pas inventorier tout cache existant.

**Suite obligatoire : revue indépendante de ce lot avant tout gel/build I05. Les gates natifs antérieurs restent non qualifiés.**
