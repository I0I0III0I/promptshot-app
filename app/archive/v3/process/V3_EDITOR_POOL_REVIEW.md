# V3 — revue indépendante du pool éditeur

## Verdict

**DÉFAVORABLE au build I05 : un défaut source de fermeture/handoff projet est reproduit. Aucun I05 construit, aucun lancement UI.**

Le chemin Annoter nominal corrige bien la réentrance du mutex pendant le builder. Cependant le chemin projet peut annoncer une ouverture réussie et publier son document vers un label déjà détruit, après avoir relâché sa réservation. Les six tests du protocole et les cinq sondes produit existants passent ; ils ne couvraient pas cette fenêtre externe.

Ce verdict concerne la source actuelle, pas une explication supplémentaire du blocage natif historique I04. Le projet original sur disque est conservé dans la reproduction : **pas de destruction de fichier ni de perte d’édition existante démontrée**. Le défaut est une fausse réussite d’ouverture et une attribution mémoire orpheline.

## F1 — fermeture après `end_external`, avant publication du projet — bloquant, P2

**Localisation :** `src-tauri/src/editor.rs:71–79`, `src-tauri/src/editor_pool.rs:64–69`, puis `src-tauri/src/project.rs:219–235`.

`create()` mémorise `valid = pool.end_external()`, ce qui efface `building` et libère `busy`. Il appelle ensuite **synchroniquement** `drain_pool()` avant d’utiliser ce booléen et de rendre son label. Ce drain peut construire une fenêtre de capture en attente et pomper des callbacks natifs. Si `Destroyed/forget` du projet arrive pendant ce second builder, `forget` ne peut plus invalider la réservation externe effacée ; `valid` reste vrai. Le label rendu n’a donc plus de fenêtre.

Séquence exercée sans UI :

1. Le builder externe réserve et construit `editor-1` pour un projet.
2. À sa frontière native doublée, une demande capture 7 réentre par le **vrai corps extrait de `submit_open`**. Sa réponse reste pending ; aucune seconde création n’a lieu à cet instant.
3. Au retour du builder externe, `end_external()` rend true. `create()` entre dans le **vrai `drain_pool` extrait** et construit `editor-2` pour la capture.
4. Pendant ce second builder, le double natif délivre la fermeture de `editor-1`, exécutant les vrais corps extraits de `destroy_editor/forget`. La fenêtre projet est effectivement absente de l’inventaire doublé.
5. La capture est attribuée correctement à `editor-2`. Pourtant **`create()` renvoie `Ok("editor-1")`**.
6. Le **vrai corps extrait de `project::open_path`** poursuit : il installe `opening` et le projet pending pour `editor-1`, puis renvoie **`Ok(())`**, alors que seul `editor-2` existe.

Sorties conservées :

```text
external result=Ok("editor-1"), windows={"editor-2"}, capture_owners={7: "editor-2"}
open_path result=Ok(()), project_pending_labels=["editor-1"],
opening_labels=["editor-2", "editor-1"], actual_windows={"editor-2"};
original disk bytes unchanged
```

L’ordre d’affichage des collections n’a aucune signification ; les assertions portent sur leur contenu.

**Pourquoi `emit_to` ne sauve pas ce contrat :** lecture du cache exact **Tauri 2.12.5**, lié au Cargo.lock. `manager/mod.rs:548–575,582–627` filtre les destinataires et rend Ok ; `event/listener.rs:208–232` rend aussi Ok sans listener. Une émission réussie n’est pas une attestation d’existence du renderer destinataire. Aucun cache modifié ; hashes dans `verification.json`.

**Limites de preuve :** builders, fenêtres, dispatch, émission et événement de destruction sont doublés. La destruction est injectée à une frontière réentrante possible ; aucune fréquence ni occurrence historique sur HWND réel n’est prétendue. Le second témoin lit un vrai fichier SYNTH privé, mais double sa validation codec ; il prouve le handoff des corps produit, pas le codec .pshot ni une ouverture native.

**Attendu avant réexamen :** conserver une identité/génération valide jusqu’à la publication du projet, sans intervalle pompant entre validation et attribution ; une fermeture avant publication doit rendre une erreur et ne pas recréer de pending/opening orphelin. Le traitement des captures admises doit rester achevé ou explicitement refusé, sans les perdre. Une simple validation avant le drain ne suffit pas, puisqu’elle est précisément celle qui devient périmée ici. Aucun correctif produit appliqué par cette revue.

## Revue du reste du protocole

- **Annoter async :** la source attend bien `open_traced` puis le canal de complétion, via `spawn_blocking`, avant `annotated`. L’admission seule ne résout pas la promesse. Le frontend garde la même forme `Result<(), String>`. La sonde existante exerce la pending réelle de `submit_open`, pas l’exécution du runtime async Tauri ; son retrait Quick est appelé après lecture du résultat, limite conservée.
- **Conservation :** chaque intention possède son `Arc<EditorSnapshot>`. Les builders ne tiennent pas le mutex du protocole. Refus de builder, dispatch et émission préservent les cartes dans les cas testés. Les attributions 7/7/8 rejoignent un seul propriétaire par capture ; les octets synthétiques exacts restent dans les pins ; le retrait de carte est idempotent.
- **Driver/labels :** les tests existants couvrent création réentrante refusée, labels distincts, réutilisation de réserve, libération du droit de créer après erreur, fermeture pendant le builder du pool et release d’une réserve inutile. La fermeture **après** le builder externe était absente de cette matrice.
- **Projet concurrent :** `begin_external` refuse explicitement `création éditeur déjà en cours`, sans consommer le fichier. `project_open` propage l’erreur ; `handle_launch` affiche un refus au lieu de déclencher une capture. Ce changement transitoire est bien explicite, pas une queue projet promise ni une limitation dissimulée. Il n’efface pas F1.
- **Sécurité ciblée :** pas de nouveau secret, commande shell, SQL/eval ou transfert externe dans ce petit protocole. Pas d’audit V2 étendu, ni de qualification native/readiness/latence/export.

## Exécutions fraîches

Preuves exclusivement nouvelles : **`app/tests/out/v3-editor-pool-review/`**. Les deux scripts de tests existants sont exécutés en mémoire avec uniquement leur dossier OUT relocalisé ; copies des textes exécutés conservées. Aucun ancien résultat écrasé.

| Commande depuis `app/` | Résultat réel |
|---|---|
| `python -B tests/out/v3-editor-pool-review/run_review.py` | **0** ; compilations rustc 0 ; **6 PASS** protocole puis **5 PASS** corps produit |
| `python -B tests/out/v3-editor-pool-review/adversarial.py` | rustc **0**, tests **101** ; **6 PASS / 1 FAIL**, F1 sur le vrai `create` ; inclut le contrôle nominal externe réussi |
| `python -B tests/out/v3-editor-pool-review/project_boundary.py` | rustc **0**, test exact **101** ; **1 FAIL**, confirmation F1 au vrai appelant `open_path` ; 7 tests filtrés, pas revendiqués exécutés dans cette invocation |
| `python -B tests/out/v3-editor-pool-review/run_rust.py` | wrapper **0** par continuation ; sous-commandes ci-dessous font foi |
| `cargo check --offline --locked` depuis `src-tauri/` | **0** |
| `cargo test --offline --locked --lib -- --test-threads=1` depuis `src-tauri/` | **101**, **143 PASS / 1 FAIL / 1 ignored** |
| `python -B tests/out/v3-editor-pool-review/verify.py` | **0**, identités et préservation relues |
| `git diff --check -- src-tauri/src/editor.rs src-tauri/src/quick.rs` | **0** |

Ne pas additionner les PASS recouvrants. **F1 n’est pas présent dans la suite Cargo : celle-ci seule ne valide donc pas le nouveau contrat adverse.**

### Rouge Rust global historique

Unique échec frais : `history_adapter::tests::synthetic_actor_persists_only_under_guard_reserved_history_leaf`, `history_adapter_tests.rs:73`, obtenu `["diagnostic", "history-data", "webview-data"]`, attendu `["history-data", "webview-data"]`. Liste exhaustive et assertion comparées à I04 ; hashes de `history_adapter_tests.rs`, `test_webview_profile.rs`, `test_diagnostic.rs` identiques au reçu I04. Pas de nouvelle régression Cargo établie ; **global toujours ROUGE**, indépendamment du nouveau RED F1. L’ignored préexistant n’a pas été modifié. Warnings et diagnostic icône conservés dans les logs bruts.

## Identité, préservation et décision build

- `source-before.json` lie les **7 fichiers** source/test relus ; aucun changé en fin de revue. **6/6** hashes du reçu auteur `v3-editor-pool-fix/verification.json` correspondent toujours.
- SHA256 `editor.rs` : `76b3a4061a422acdd23fb384bd2a6c8ec4788f82dd6dd14fe3df61dceab735f8` ; `editor_pool.rs` : `222ddd4409e15ab05839d4837930dbb4332c54248341b95a8a9b6b7290b12ccb`. Hashes des témoins exécutés, sorties et sources dans `verification.json`.
- **1 136 fichiers historiques** `tests/out` du manifeste de préservation antérieur relus : **zéro différence**. Ce n’est pas un inventaire de tous les caches.
- I03 EXE relu : `293a0caa0406309f533adb714387ae89669cc221a8171480d9bff4e2ec3ddfd1` ; I04 EXE relu : `3cbfc8a656a2b954fba29348c66138112697ef4e01a79f1337c6deea443a0da2`.
- **Build I05 non admis** selon le mandat « défaut avéré ⇒ rapport, pas build ». Recette I04 lue, mais aucun target/cache/frontendDist/namespace I05 créé. Aucun tsc/frontend global ou release prétendu pour un I05 inexistant. `V3_INTEGRATION_05.md` n’est pas créé puisque le candidat n’est pas construit.
- Seuls ce rapport et la nouvelle feuille de preuves sont créés dans le projet. Aucun produit, ancien test, ETAT/DECISIONS, EXE, staging ou reçu antérieur modifié ; aucune installation, registre, UI, interaction/kill de processus utilisateur, commit/reset/push. Une leçon de handoff externe est ajoutée au skill desktop réutilisé, hors dépôt.

**Suite requise :** corriger F1 dans un lot produit distinct, rendre les deux témoins adverses verts tout en gardant les refus et la conservation nominale, puis refaire la revue avant de figer/construire I05. Les gates natifs I04 restent non qualifiés.
