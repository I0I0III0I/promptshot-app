# Revue indépendante ciblée — delta horizontal V3

## Verdict

**Aucun défaut bloquant avéré dans le delta horizontal. Feu vert au prochain candidat privé pour la qualification native prévue.** Ce verdict porte sur l'intégration source, pas sur une livraison horizontale physiquement qualifiée ni sur la clôture V3.

Revue indépendante en lecture seule du produit : axe immutable, admission/identité de session, événements périmés, annulation et publication unique. Référentiel : `GOAL_V3.md`, `V3_HORIZONTAL_INTEGRATION.md` et **`tests/out/v3-horizontal-integration/product-delta.patch`**, relatif à l'entrée dirty, pas à HEAD. Le chemin annoncé sans préfixe `app/` depuis la racine du dépôt n'existe pas ; la preuve est bien sous `app/tests/out/`.

Les sept sources du delta correspondent exactement aux SHA256 de `preservation-final.json` de l'intégration : contrôle enregistré dans `tests/out/v3-horizontal-review/reviewed-source-binding.json`. Aucune lecture/requalification des corrections pinned concurrentes ; aucun changement produit, staging, ETAT ou DECISIONS. Ni UI, ni build release, ni nouveau banc, ni commit/reset/push.

## Contrôles et scénarios

Chemins ci-dessous relatifs à `app/`, numéros de ligne des sources revues.

| Invariant / scénario | Conclusion et emplacement |
|---|---|
| Axe du caller et contrat serde | L'unique appel produit est `src/capture/AllInOneHud.tsx:83-86`. Le brouillon part en vertical (`:15`), l'envoi conserve l'axe choisi ; le changement est gardé par `submitting.current` (`:187`). `src/capture/api.ts:8` conserve le payload vertical historique et transmet explicitement horizontal. `src-tauri/src/capture.rs:17-27,459-460` fournit enum lowercase et défaut vertical via `Option`; une valeur inconnue est refusée, absence/null restent compatibles. |
| Axe et rectangle immutables pendant l'acquisition | `src-tauri/src/scroll_capture.rs:111-123` fige l'axe et le rectangle dans Live. `:144-182` copie ces deux valeurs avec les pixels pour le worker ; `:207` initialise `Manual::with_axis` une seule fois. Les acquisitions suivantes réutilisent le core existant (`:199-204`). Step/stop/cancel ne prennent aucun axe. `src-tauri/src/scroll_session.rs:22-30` transmet l'axe au stitcher sans setter. |
| Caller étranger / start périmé | `scroll_capture.rs:75-93` refuse occupation, identité de sélection différente, overlay ne correspondant pas à l'écran, écran changé et zone invalide avant consommation. La génération vient des frames sélectionnées, non d'un choix React. `capture.rs:252` transforme aussi l'entrée Scroll en sélection Area All-In-One : la garde React `current.mode === 'scroll'` n'empêche donc pas l'admission initiale du parcours produit. |
| Admission React, doublon et retrigger | `src/capture/Overlay.tsx:43-47` ne transforme que la génération correspondante ; le sibling non initiateur disparaît. Un second scroll-started d'une session déjà scroll est ignoré : il ne remonte pas le composant et ne change pas l'axe. Un terminal ancien ne retire pas la nouvelle session. `:53` protège aussi le callback de fin par clé de génération. |
| Refus de show après consommation | `scroll_capture.rs:132-136` appelle le cancel avec id/caller exacts, et non une annulation globale. Le témoin existant couvre libération, admission suivante horizontale, génération plus récente préservée et caller étranger refusé. Cette correction I01 n'est pas réécrite par le delta. |
| Résultat de worker périmé après annulation | `scroll_capture.rs:38-39,218-236` vérifie id **et** owner avant de restaurer un core/progress. `:367-384` retire le slot exact puis marque son jeton AtomicBool. Un callback ancien ne trouve plus son slot ; un start/retrigger natif est également bloqué pendant WORKER (`capture.rs:244`). |
| Annuler pendant registration / encodage | Registration vérifie le jeton avant et après calcul (`scroll_capture.rs:190-212`). Le worker d'encodage n'interrompt pas le codec en plein calcul, mais son callback GUI vérifie présence du slot exact et jeton avant publication (`:309-319`). Annuler avant ce point retire le slot, donc aucune publication de ce résultat. `src/capture/ScrollCapture.tsx:32-40,48` conserve Annuler/Échap pendant pending et ignore progress pendant annulation (`:16`). C'est une lecture du chemin réel, pas une preuve de course native exécutée ici. |
| Stop répété / publication unique | `scroll_capture.rs:262-286` refuse busy/failed et prend le core ; au callback, `:330` retire définitivement le slot avant **l'unique** appel `push_encoded_with_presentation` (`:338-345`). Un second stop est occupé puis périmé, sans deuxième core ni deuxième publication. Annuler après ce point ne peut plus retirer une capture déjà publiée : limite cohérente du point de linéarisation GUI. Aucun nouveau chemin de livraison n'est ajouté par le delta. |
| Géométrie finale horizontale | `scroll_capture.rs:297-305` prend largeur/hauteur du raster final, conserve seulement l'origine du viewport puis encode. Le Rect Quick n'est pas celui du viewport. `capture.rs:54-78` teste PNG/vignette et pixels exacts aux deux axes ; le témoin session vérifie aussi la sortie horizontale 14×4 et verticale 4×11. |
| Pas de publication d'un préfixe invalide | `scroll_session.rs:32-60` rend terminales ambiguïté/erreur/limite et refuse finish sans mouvement. `ScrollCapture.tsx:18,47` désactive Arrêter après erreur. Immobilité reste « fin non certaine », pas une détection de fin universelle. |

## Preuves réellement utilisées

Nouvelles sorties uniquement dans **`tests/out/v3-horizontal-review/`** :

- `frontend.log`, `commands.json` : commande existante `node node_modules/vitest/vitest.mjs run src/capture/ScrollHorizontal.test.tsx src/capture/ScrollCapture.test.tsx --no-cache`, **exit 0, 2 fichiers / 6 tests PASS**. Exécute Overlay/AllInOne/ScrollCapture sous jsdom, IPC et événements doublés ; pas une UX Windows.
- `session.log`, même `commands.json` : réexécution de l'EXE de tests existant `tests/out/v3-horizontal-integration/session-tests.exe`, **exit 0, 5 PASS**. Aucun nouveau banc ni recompilation ; les sources de ce témoin ont été lues.
- `boundary.log`, `boundary-command.json` : réexécution du témoin compilé existant `tests/out/v3-horizontal-integration/show-boundary-horizontal.exe --nocapture`, **exit 0, 4 PASS**. Ce témoin double OS/fenêtres/état et ne fournit pas Quick/history ; il ne prouve pas une annulation native pendant encodage ni une insertion Quick observée.
- `reviewed-source-binding.json` : comparaison SHA256 des sept sources produit avec la clôture d'intégration, toutes correspondantes. Ce contrôle ne constitue pas une nouvelle attestation du binaire de test réutilisé.

Preuves d'intégration réutilisées sans les modifier : `product-axis-tests.log` contient **2 tests backend réels PASS**, 122 filtrés (serde et codec final). `validation-summary.json` et le rapport d'intégration consignent cargo check, TypeScript, suites frontend et préservation ; ils ne sont pas présentés comme relancés par cette revue. Le maintien logique de stop/cancel/is_current est également attesté par `preservation-final.json` et cohérent avec le patch exact.

## Défauts démontrés, limites et suite

- **BUG PRODUIT bloquant démontré : aucun dans ce delta.** Pas de défaut path:line inventé à partir d'une absence de recette physique.
- **Couverture non bloquante :** la branche anti-doublon de `Overlay.tsx:44` est correcte à la lecture mais les tests horizontaux existants n'injectent pas deux scroll-started de la même génération avec axes contradictoires. Ils couvrent en revanche les événements de l'ancienne génération après retrigger. Aucune nouvelle infrastructure n'est requise pour poursuivre.
- **NON VÉRIFIÉ natif :** sélecteur et HUD Windows, cible horizontale réelle, exactitude du PNG physique, un seul Quick réellement affiché, annulation pendant registration/codec et callback GUI, restauration de géométrie, DPI/multi-écrans, latence/mémoire et handoff éditeur/historique. Ces points appartiennent à la recette du prochain candidat, pas à une requalification générale V2.
- **Limite conservée, non introduite ici :** expiration de 300 s évaluée aux commandes step/stop (`scroll_capture.rs:153,265`), sans timer autonome au repos. Pas d'engagement de deadline pendant le worker. L'annulation empêche la publication mais n'interrompt pas immédiatement le calcul codec déjà engagé.
- **Rouge Rust historique non masqué :** la suite Rust globale n'a pas été relancée ; l'échec documenté `history_adapter...synthetic_actor_persists_only_under_guard_reserved_history_leaf` (attente sans `diagnostic`) reste ouvert tel quel. Les tests ciblés verts ne signifient pas une suite globale verte.

**Handoff :** le delta horizontal peut entrer dans le prochain candidat privé. La correction pinned suit sa propre revue/qualification ; cette revue ne l'approuve pas et ne l'attend pas. Aucun feu vert de livraison finale ni validation utilisateur n'est implicite.
