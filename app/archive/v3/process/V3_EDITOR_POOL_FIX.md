# V3 — protocole de création et admission du pool éditeur

## Verdict

**Défaut source reproduit, protocole corrigé et compilé ; ouverture native I04 toujours NON QUALIFIÉE.** Aucun lancement UI supplémentaire. La correction supprime le mutex conservé pendant la création WebView et conserve les demandes réentrantes jusqu’à leur attribution réelle ou leur erreur explicite.

La pile native historique n’est pas établie. La cause du temps passé dans la construction **avant Annoter** reste inconnue. Les deux I04 arrêtées, leurs EXE et leurs preuves ne sont pas remplacés par ces tests console.

## Défaut démontré et portée du RED

Lecture intégrale de `V3_EDITOR_OPENING_FIX.md`, du témoin RED conservé, de `editor.rs` et des usages Quick/projet/Destroyed/quit. Les preuves se trouvent sous **`app/tests/out/v3-editor-opening-fix`**, pas le `tests/out` de la racine.

Avant modification, `python -B app/tests/editor_pool_reentrance.py red` compile le corps exact de `prewarm` et utilise le vrai `std::sync::Mutex`. À la frontière de création doublée, l’acquisition non bloquante de la couture d’admission échoue : **exit 101**, `reentrant Annoter admission cannot acquire product pool during create; would deadlock before attribution`. Aucun thread volontairement suspendu ni processus à tuer. La compilation préalable sort **0** (avertissement de visibilité de façade).

Ce RED démontre le verrou conservé, pas une pile COM historique. Il n’exécute pas l’ancien `open_traced` jusqu’à un blocage : la sonde refuse justement cette attente infinie. La matrice complète admission/attribution ci-dessous est une preuve source extraite post-correction, **pas la prétention que chacune de ses assertions a été exécutée RED avant correction**.

## Delta produit borné

- `src-tauri/src/editor_pool.rs` : protocole privé du seul éditeur, état court sous mutex, réservation exclusive du driver et du label/génération avant construction ; création, recherche native, attribution, complétion et destruction **hors mutex du protocole**. Une entrée réentrante ajoute une intention ; elle ne lance pas un second builder. Publication seulement après revalidation de la réservation et du marqueur de fermeture.
- `src-tauri/src/editor.rs` : préchauffage et Annoter utilisent ce protocole commun. Le snapshot `Arc<EditorSnapshot>` est conservé dans chaque intention. Les demandes visant une capture déjà attribuée rejoignent son propriétaire existant. `opening` et pin sont installés avant `editor-load`. Échec de construction : toutes les intentions attendant cette construction reçoivent une erreur ; close pendant création invalide le label ; refus d’émission nettoie propriétaire/pin/fenêtre.
- `src-tauri/src/quick.rs` : `quick_annotate` devient **async**, même API frontend `Result<(), String>`. Sa promesse n’est résolue avec succès qu’après attribution/émission réussies. L’attente du canal se fait via `spawn_blocking`, jamais sur le GUI. La carte ne quitte Quick qu’après ce succès ; le retrait est centralisé dans `annotated`, idempotent pour deux demandes du même ID. `annotate_last` lance réellement cette future et journalise une erreur.
- `create`, utilisé par les projets, participe à la réservation exclusive : une création projet réentrante/concurrente reçoit explicitement `création éditeur déjà en cours`, sans seconde création inconnue. Le projet n’est ni consommé ni oublié ; ouverture projet normale inchangée hors cette fenêtre de contention. **Ce refus transitoire est un changement de contrat à revoir avant qualification native**, pas une queue implicite des projets.
- Vidage Quick pendant préchauffage : pas de publication tardive d’une réserve inutile ; destruction après retour du builder. Vidage Quick avec demandes déjà admises ne supprime pas leurs snapshots. Le préchauffage prêt est réutilisé et une référence devenue absente est invalidée. Les chemins de capture/annulation, frontend, lib partagée, manifestes et dépendances ne sont pas modifiés.

Pas de sleep, timeout augmenté, ni `try_lock` produit entraînant une perte. `try_lock` n’existe que dans les sondes de sûreté. Les labels restent monotones et sont réservés avant le builder. Les anciennes phases `pool.acquired/released` ne décrivent plus un verrou entourant le builder ; les futurs collecteurs ne doivent pas exiger cette ancienne séquence.

## Tests réels sans UI

Cwd racine pour le RED, puis `app/` pour les sondes Python ; Cargo depuis `app/src-tauri` sauf dernière vérification par manifest-path.

| Commande | Exit / résultat |
|---|---|
| `python -B app/tests/editor_pool_reentrance.py red` (avant correction) | **101**, 1 assertion RED attendue ; compilation **0** |
| `python -B tests/editor_pool_reentrance.py green-final` | **0**, **6 tests PASS** du module exact `editor_pool.rs` |
| `python -B tests/editor_pool_product_probe.py` | **0**, **5 tests PASS**, corps produit réellement extraits |
| `cargo check --lib --offline --locked` première tentative | **101**, adaptation locale `&&str` passée au builder ; erreur corrigée, journal conservé |
| `cargo check --lib --offline --locked` après correction | **0** |
| `cargo test --lib --offline --locked editor:: -- --nocapture` | **0**, **7 PASS**, 138 tests filtrés ; ce n’est pas la suite globale |
| `cargo check --manifest-path app/src-tauri/Cargo.toml --lib --offline --locked` final | **0** |
| `git diff --check -- app/src-tauri/src/editor.rs app/src-tauri/src/quick.rs` | **0** |

Le module testé prouve : réentrance succès/échec, demandes `[7,7,8]`, consommation unique par capture, pas de seconde création réentrante, réserve déjà prête, fermeture pendant création, vidage pendant création, erreur d’attribution et libération du droit de créer ensuite.

La sonde produit compile les **corps exacts** de `submit_open`, `prewarm`, `drain_pool`, `assign_request`, `forget`, `destroy_editor`, `next_label`, les structs produit et le retrait Quick `annotated`. Elle double uniquement les frontières natives/dispatch/émission, la façade Tauri, les données Quick synthétiques et les hooks annexes. Elle exige :

1. Trois demandes réellement soumises par `submit_open` pendant le builder restent **pending**, sans réponse de succès précoce.
2. Succès : deux propriétaires distincts pour 7 et 8, snapshot original synthétique exact dans chaque pin, deux cartes retirées/archivées une seule fois malgré le doublon 7.
3. Échec builder : trois réponses d’erreur, deux cartes préservées, aucun propriétaire/pin/fenêtre résiduel.
4. `forget` pendant création : génération refusée, aucun propriétaire publié.
5. Refus `editor-load` : pins/owners/fenêtres nettoyés, cartes préservées ; refus de dispatch : aucune demande en queue ni création.

Les avertissements Cargo concernent notamment les imports/types histoire existants ; un warning `ready` inutilisé appartient au harness du module seul. Les avertissements automatiques du tool d’édition sur `async fn` invoquent Rust 2015 ; **le vrai Cargo édition 2021 compile et teste avec succès**. Aucun TypeScript modifié : pas de tsc nécessaire pour ce delta.

## Fichiers et préservation

Produit modifié : `src-tauri/src/editor.rs`, `src-tauri/src/quick.rs`. Nouveau module : `src-tauri/src/editor_pool.rs`.

Tests pérennes : `tests/editor_pool_reentrance.py`, `tests/editor_pool_product_probe.py`, `tests/editor_pool_harness.rs`. Résultats/RS extraits/EXE console/journaux/manifeste : `tests/out/v3-editor-pool-fix/`.

`verification.json` relit les **1 136** entrées historiques `tests/out` du manifeste de préservation précédent : **zéro différence**, EXE historiques inclus selon cet inventaire. Les 264 sources de l’ancien inventaire ne sont pas présentées comme inchangées après ce correctif. Le manifeste neuf nomme les six fichiers source/test du candidat ; il ne réécrit aucun manifeste I03/I04.

Aucun UI, rebuild release, installation, kill, interaction avec processus utilisateur, commit/reset/push ou modification ETAT/DECISIONS. Aucun frontend, ancien EXE ni ancien reçu touché. Pas de commande sur l’index Git ; dirty/staging antérieurs conservés.

## Handoff candidat

**Candidat source seulement**, identité dans `tests/out/v3-editor-pool-fix/verification.json`. Aucun EXE release candidat n’a été produit ou qualifié. Pour la suite : revue du petit protocole et du refus projet concurrent ; décider si ce refus explicite doit devenir une intention projet différée. Puis, seulement avec autorisation séparée, build normal candidat figé et un essai natif borné avec diagnostics adaptés : préchauffage → Annoter réentrant → ready/show ; conserver les limites des deux I04 existantes et ne pas les relancer aveuglément.

Non vérifié ici : COM/WebView2 réel, ouverture physique I04, fidélité/latence/UI, readiness native, export/projet natif et cause de l’attente interne initiale. Les tests source et Cargo verts ne lèvent aucun de ces gates.
