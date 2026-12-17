# V3 — correction des deux P1 du défilement automatique

## Résultat et périmètre

**Les deux P1 sont corrigés dans les sources, avec RED → GREEN, vrai `cargo check --offline` et vrai `tsc --noEmit` réussis. Prêt pour revue ciblée ; pas de promotion de candidat ni de qualification native.**

Sources produit modifiées exclusivement :
- `src-tauri/src/scroll_capture.rs` : admission du tick avant grab ; transition queue prête → encodage avant retrait du core.
- `src-tauri/src/scroll_clock.rs` : bail par phase, partagé avec le watchdog.

`scroll_auto.rs`, Stitcher et Codec sont inchangés (hashes vérifiés contre le reçu de revue). Aucun UI, processus utilisateur, installation, build/rebuild release, commit/reset/push. Ancien candidat non touché ; seuls cargo check et bancs rustc hors UI ont compilé. Aucun ETAT/DECISIONS ni fichier éditeur modifié par cette intervention. Un autre agent travaille simultanément sur l'éditeur/noms ; le check Rust porte sur l'arbre partagé présent à son exécution, pas sur un snapshot isolé de ses changements.

## Delta exact des contrats

### P1 admission / jitter

Après les contrôles GUI, identité, annulation, délai et écran, `tick` vérifie maintenant `core.due(elapsed(s))`, **avant** `WORKER` et `scroll_gdi::grab`. Un tick trop tôt relâche seulement le pending de son Clock et retourne : pas d'acquisition, conversion, registration, `fail`, retrait de core ni effacement de Stop. La prochaine échéance admissible acquiert une frame fraîche.

Le moteur conserve intégralement ses contrôles `sample not due`, monotonicité, forme et quarantaine. Aucune erreur moteur n'est interceptée pour la transformer en succès. La cadence demeure une cadence de posts, sans promesse de débit minimal ni catch-up.

### P1 Stop / budget encodage

- Premier Stop : **500 ms** pour acquérir et faire admettre une queue fraîche/stable. Stop répété ne déplace pas cette échéance.
- Avant encodage : possession GUI de `core.ready()` et du permis WORKER ; `begin_encode(now)` vérifie le bail courant et le Stop avant de basculer une seule fois.
- Encodage **et retour GUI** : budget explicite **15 000 ms**, à partir de la transition ; deadline `min(transition + 15 000, 300 000)`.
- Durée globale conservée : **300 000 ms** depuis le démarrage. À une deadline exacte, refus (`now >= deadline`). Une registration ou réponse GUI tardive reste refusée.
- `valid` et `begin_encode` prennent le **même mutex de bail** : vérification d'expiration, expiration sticky et changement de phase forment une décision sérialisée. Pas de couple d'écritures susceptible de ressusciter une deadline expirée. Une transition après expiration est refusée même avec un timestamp ultérieur artificiellement plus petit.
- Stop pendant encode est idempotent : il ne raccourcit ni ne renouvelle le budget. Annulation, génération/owner, contrôle après encode, join réel et retrait du slot avant l'unique appel Quick restent en place.

**15 s est une politique bornée provisoire, pas une mesure release ni une garantie de support de toutes les tailles.** Ce n'est pas une hausse du délai de queue : ses 500 ms et ses refus demeurent inchangés. Le budget encode est nommé, indépendant, plafonné par la durée globale et testé aux frontières ; son calibrage sur un nouveau candidat autorisé reste à faire. Un encode plus lent sera honnêtement refusé, pas publié hors bail. Le watchdog ne peut pas interrompre GDI ou un encode en cours : le permis reste détenu jusqu'au vrai retour.

## RED → GREEN et commandes réelles

Depuis `app/`, sorties dans **`tests/out/v3-auto-scroll-p1-fix/`**, sans réécrire `v3-auto-scroll-review/`.

| Commande / étape | Exit et constat |
|---|---|
| `python tests/v3-auto-scroll-integration/p1_verify.py red` | **101** ; compilation 0 ; 11 tests passent, 2 échouent : grab prématuré et refus d'encode lent. Sources non corrigées. `red-tests.log`, `red-receipt.json`. |
| `python tests/v3-auto-scroll-integration/p1_verify.py jitter-green` | **101** ; jitter vert, seul encode encore rouge : 12 passent, 1 échoue. |
| `python tests/v3-auto-scroll-integration/p1_verify.py green` | **0**, 13 passent après les deux corrections. |
| `python tests/v3-auto-scroll-integration/p1_verify.py acceptance` | **0**, **20 passent**, compilation 0 ; corpus complémentaire détaillé ci-dessous. |
| `python tests/v3-auto-scroll-integration/p1_checks.py` | **0**, toutes ses commandes réussissent ; args/cwd/exits dans `checks-receipt.json`. |
| ↳ `cargo check --offline`, cwd `app/src-tauri` | **0**, vrai check dev ; 16 warnings dans l'arbre partagé (unused/dead code), pas de correction hors périmètre. |
| ↳ `node node_modules/typescript/bin/tsc --noEmit`, cwd `app` | **0**, aucune sortie. |
| ↳ `rustc --edition=2021 --test tests/v3-auto-scroll-integration/main.rs -o …/policy.exe`, puis exe `--nocapture` | **0 / 0**, **26 passent**, dont témoin de raster volontairement incorrect ; 2 warnings du banc existant. |
| ↳ rejeu relocalisé `original_boundary_replay.py` | **0**, **17 passent** : vrais start/stop/cancel/join extraits, frontières doublées. |
| ↳ compilation puis exécution du banc Codec existant | **0 / 0**, mesures fraîches ci-dessous. |

Ne pas additionner ces suites comme preuves indépendantes : les tests Clock sont notamment inclus dans plusieurs bancs. `red-*`, `jitter-green-*`, `green-*` sont conservés ; `final-*` contient le lot intermédiaire de 18 tests, `acceptance-*` le lot complet. Le runner retourne réellement le code du sous-processus de tests, y compris le RED 101.

### Ce que les 20 tests d'acceptation exercent

Le banc extrait les **fonctions produit exactes** `tick`, `process_sample`, `publish_ready`, `stop`, `cancel`, `fail`, `join_worker`, `worker_busy` et leurs gardes ; seuls temps, GDI/écran, dispatch/événements Tauri, codec et insertion Quick sont doublés. Auto/Clock/Stitcher sont les fichiers produit réels. Les threads de registration/encode et leur join s'exécutent réellement ; les callbacks GUI sont explicitement vidés par le banc. Ce n'est pas une exécution native Tauri/GDI/Quick.

- Reproduction exacte 108 → 201 : à 201, zéro grab/erreur et core intact ; à 208, une seule acquisition et deuxième sample admise.
- Tick prématuré à 393 après sample 300 : Stop 350 conservé, zéro grab ; fresh 400 puis une publication.
- Queue à temps à 400, retour encode 2000 : publication permise malgré dépassement de l'ancien bail 850.
- Queue ou registration admise trop tard : aucun encode publiable.
- Encode dépassant son budget et retour GUI retardé : aucune publication.
- Stop répété pendant encode : ni réduction au budget de queue ni prolongation du budget encode.
- Frontières exactes 599/600, transition unique, expiration sticky sans résurrection, refus sans Stop, refus annulé, plafond global 300000.
- Course watchdog / transition, **100 itérations avec barrière** : si l'expiration gagne, transition refusée ; si la transition gagne, watchdog voit le bail encode. Les ordres explicitement séquentiels sont aussi testés.
- Annulation pendant encode, worker réellement joint avant libération, nouvelle session seulement après libération ; ancien résultat non publié.
- Unicité : slot retiré, nouvelle tentative `publish_ready` et tick périmé ne produisent aucun second push.
- Frame invalide non masquée, horloge non monotone toujours refusée, tests Clock existants préservés.
- Témoin de queue partielle identique conservé au seam `process_sample` : queue blanche répétée, Stop puis frame fraîche, `ready` vrai mais raster différent de l'oracle logique.

### Mesure fraîche du codec inchangé

`rustc` non optimisé et PNG rlib debug déjà disponible, identité dans `checks-receipt.json`. Raster gradient synthétique compressible ; **pas du release**, pas stop→Quick natif.

| Taille | `encode_delivery` | PNG complet / vignette |
|---|---:|---:|
| 640×640 | 205 ms | 2760 / 1608 octets |
| 1920×4280 | 4212 ms | 36907 / 1549 octets |
| 2048×8192 | 11623 ms | 74172 / 1285 octets |

Le premier passage frais a également mesuré 199/5532/10316 ms ; la table est le dernier passage conservé dans `codec.log`. Ces variations sont incompatibles avec une prédiction universelle de latence. Le budget provisoire ne dispense pas de qualification du candidat.

## Fichiers ajoutés et traçabilité

- `tests/v3-auto-scroll-integration/p1_boundary.rs.in` : template des doubles et assertions ; `.in` car fonctions produit injectées au lancement.
- `tests/v3-auto-scroll-integration/p1_verify.py` : extraction, compilation, tests, reçus SHA-256 et propagation d'exit.
- `tests/v3-auto-scroll-integration/p1_checks.py` : vrais checks, corpus existants relocalisés et codec.
- Ce rapport et `tests/out/v3-auto-scroll-p1-fix/` : sources de banc générées, logs, exécutables de tests et reçus.

`preservation.json` vérifie les hashes Auto/Stitcher/Codec contre le reçu historique, les trois sources de banc référencées dans `followup-receipt.json` et l'identité des cinq sources produit du reçu d'acceptation avec les sources finales. Tous vrais. Les anciennes sorties de revue et le candidat livré n'ont été ni rejoués en place ni modifiés. La règle procédurale de séparation des budgets/admission a aussi été mémorisée dans la skill `native-scroll-acquisition-integration`, hors dépôt.

## Ce qui reste ouvert

**La limite de fidélité des queues partielles identiques demeure avérée et volontairement non corrigée.** Deux ou trois frames identiques ne prouvent pas le rendu complet d'un contenu inconnu. Le test vert affirme ici une divergence, pas une exactitude. Aucune certification de fidélité universelle.

Prochaine étape autorisable séparément : revue ciblée de ces deux corrections, puis nouveau candidat/reçu lié à leurs hashes et recette native SYNTH bornée. Garder l'oracle logique, les frames et le raster final séparés ; mesurer posts/GUI/GDI/registration/transition/encode/Quick, annuler pendant encode et vérifier un seul Quick. Aucun de ces gates natifs n'est revendiqué dans ce rapport.
