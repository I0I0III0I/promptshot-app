# PLAN V3 — tranches intégrables

## Cadre et sources

Racine : `C:/Users/<utilisateur>/Documents/PromptShot`. Chemins ci-dessous relatifs à cette racine ; numéros de lignes issus des fichiers lus pendant le cadrage.

- Mandat V3 : `app/GOAL_V3.md:3-24`. Périmètre : `docs/cahier_des_charges_V3.md` (CDC), source métier faisant foi (`:3-7`). Règles : `README.md:15-18`, `docs/ORGANISATION_PROJET.md:1-22`. Aucun AGENTS.md/CLAUDE.md trouvé aux niveaux Documents, racine, app, design et kit DS contrôlés ; ce n'est pas un inventaire récursif des sous-dossiers.
- Partir de l'arbre de travail V2 actuel, qui contient de nombreux changements suivis/non suivis et du staging. Aucun reset, commit global, nettoyage ou ancien HEAD de substitution ; worktrees éventuels sous `.worktrees/` seulement (GOAL `:16`, organisation `:20-22`).
- Cette mission produit seulement ce plan : ni code, ni tests exécutés, ni build, ni recette native. Les chemins sources/commandes cités ont été vérifiés par lecture ou inventaire ciblé ; les artefacts historiques de `tests/out` ne sont pas requalifiés ni parcourus massivement.

## Critères de sortie exacts et portée

| ID | Critère / vérification attendue | Référence |
|---|---|---|
| F1 | Épingler une capture dans une fenêtre toujours au premier plan. | CDC `:38-39` ; GOAL `:4` |
| F2 | Régler taille et opacité ; déplacer aux flèches. Ces réglages d'affichage ne doivent pas altérer l'original. Aucun pas clavier ni plage numérique n'est spécifié : ne pas en inventer comme exigence métier. | CDC `:39` ; préservation GOAL `:15,20,23` |
| F3 | Verrouiller avec clic traversant ; récupération accessible, déverrouillage et fermeture effectivement utilisables. Prévoir la récupération AVANT d'activer le verrouillage. | CDC `:39,99` ; GOAL `:23` |
| S1 | Capture défilante verticale puis horizontale ; contenu assemblé contrôlé, fin et annulation, limites explicites des cibles. Une simple image du viewport ne vaut pas capture défilante. | CDC `:34,71` ; GOAL `:4,23` |
| I1 | Intégration aux parcours d'édition/export prévus, absence de perte de données ; préserver capture, éditeur, export, `.pshot`, historique et réglages V1/V2. | GOAL `:15,23` ; CDC `:81` |
| Q1 | Windows 11 x64 ; multi-écrans, échelles 100–200 %, coordonnées négatives ; image en résolution physique. Recette sur les topologies réellement disponibles, autres cas NON VÉRIFIÉS. | CDC `:76-77` ; GOAL `:23` |
| Q2 | Cibles : raccourci→gel <300 ms, éditeur <500 ms, édition fluide jusqu'en 4K, repos <150 Mo. Mesurer réellement et comparer aux réserves V1/V2 ; ne pas annoncer ces seuils atteints ni en faire rétroactivement un blocage global. | CDC `:78` ; GOAL `:18` ; rapport V2 `:70-71,79` |
| Q3 | 100 % local, aucun appel réseau ; fixtures synthétiques sans données 360 Capital ; pas d'installation, registre, association ni remplacement de l'app personnelle sans autorisation spécifique. | CDC `:79,121` ; GOAL `:17` |
| D1 | Réutiliser le DS existant, thèmes et composants Windows ; pas de nouveau design arbitraire. | CDC `:84-100` ; GOAL `:14` |
| L1 | Tests ciblés, build réel puis candidat Windows identifié par chemin/SHA256 ; preuves natives flottante + défilement dans les deux axes ; revue indépendante des risques données/isolation/fichiers. Rapport `app/RAPPORT_V3.md` puis validation finale I0I0III0I ; pas de V4 automatique. | GOAL `:22-24` ; CDC `:73` |

Le report du défilement instable est une possibilité d'arbitrage, pas une conformité ni une exclusion automatique (CDC `:105`). Ne pas élargir V3 aux exclusions CDC `:56-62`.

Contradiction documentaire à conserver visible : CDC `:43` dit anglais seul, mais `:70,80,113` exige anglais/français et la V2 bilingue est validée (`app/RAPPORT_V2.md:5-9,41`). V3 ne rouvre pas l'OCR et ne retire pas le français. Signaler la contradiction ; aucune correction silencieuse du CDC.

## Points d'appui existants

- Le DS décrit déjà `pinned`, `scrolling`, `TOGGLE_PIN_LOCK`, capture préalable obligatoire, annulation et fin : `design/promptshot-ui/src/flow/appFlow.ts:9-25,47-60,97-124,135-141`. C'est un contrat de navigation, PAS une implémentation native du défilement/épinglage.
- Application actuelle : rôles sans `pinned`/`scrolling` (`app/src/route.ts:1-18`), montage par rôle (`app/src/main.tsx:18-45`), IPC enregistrés (`app/src-tauri/src/lib.rs:117-165`). Ajouter les raccordements explicitement, ne pas supposer que le reducer DS pilote déjà tout le natif.
- Quick fournit liste/copie/enregistrement/annotation (`app/src/quick/QuickAccess.tsx:12-20,91-123,150-172`). Rust détient les PNG dans `Arc`, une rétention Quick bornée et des snapshots éditeur indépendants (`app/src-tauri/src/quick.rs:10-29,48-60`). Réutiliser le principe de possession de snapshot pour qu'une flottante survive à la fermeture/expiration d'une carte ; ne pas dépendre seulement de l'ID d'une carte éjectable.
- Défilement absent du type AIO actuel et explicitement refusé (`app/src/capture/allInOne.ts:4,45-47`) ; API physique/session existante dans `app/src/capture/api.ts:4-23`. Préserver sessions/annulations et ne pas réutiliser l'image figée initiale pour tous les pas de défilement.

## Séquence proposée (un ticket = capacité testable)

Les noms de nouveaux fichiers ci-dessous sont des propositions, pas des chemins déjà existants. Ne pas bâtir un banc générique préalable. Chaque tranche conserve les changements V2, ajoute tests ciblés, puis s'intègre avant la suivante.

1. **F01 — Quick → Épingler → fenêtre indépendante → Fermer.** Ajouter une action Épingler au Quick, un rôle `pinned`, un snapshot natif possédé par la flottante et une fenêtre au premier plan. Premier résultat : image originale visible, fermeture de la carte Quick sans disparition de la flottante, fermeture de celle-ci sans toucher aux autres captures/projets. Échec d'ouverture explicite, aucune perte ni succès simulé. Pas encore de verrouillage.
2. **F02 — Taille/opacité/flèches.** Contrôles DS, transformation d'affichage seulement ; séparation CSS/logique/physique, écran à coordonnées négatives et changements de DPI ; retour d'erreur natif visible. Documenter pas/plages choisis comme décisions d'implémentation, non comme seuils CDC.
3. **F03 — Verrouillage récupérable.** Ajouter une voie hors fenêtre traversante (proposition : menu tray avec identification de la flottante), puis activer le clic traversant. Test de rollback si l'activation échoue ; verrouiller/déverrouiller/fermer sans cliquer dans la flottante verrouillée. Ne pas accaparer un raccourci existant.
4. **S01 — Vertical utilisable sur cible synthétique maîtrisée.** Sélection de région/cible, session bornée, acquisition de vues successives, estimation du chevauchement, assemblage et livraison au Quick existant. Réutiliser ce que permet le parcours capture/éditeur, pas un export parallèle. D'abord prouver un contenu vertical exact sur mire ; cas sans mouvement, ambiguïté, fin et annulation explicitement traités, pas de collage silencieusement incorrect. Limites de durée/pixels/mémoire à décider et tracer, pas inventées ici.
5. **S02 — Vertical robuste, sortie utilisateur.** Contrôler contenu à motifs répétés, zones fixes et cible non coopérative ; conserver le résultat confirmé sans falsifier la réussite quand une cible bloque. Vérifier Quick→Annoter→PNG/`.pshot`, annulation sans entrée incomplète ni destruction du travail antérieur. Deux diagnostics infructueux → décision courte, pas nouvelle boucle de banc (GOAL `:20`).
6. **S03 — Horizontal après vertical intégré.** Étendre le moteur au second axe et son interface DS ; mire horizontale exacte, fin/annulation/non-mouvement et export identiques. Pas de promesse d'assemblage bidimensionnel simultané, non demandé explicitement.
7. **L01 — Qualification/livraison.** Hors mission de cadrage : tests source ciblés et build, puis recettes natives sérialisées sur candidat privé identifié ; contrôles F1–L1, comparaison ressources aux réserves, revue risques et `RAPPORT_V3.md`. Seule validation I0I0III0I clôture V3.

Décisions substantielles futures dans `app/DECISIONS_V3.md` (à créer par une mission autorisée) : besoin/options/bénéfice/coût-risque/preuve/limite/réversibilité (GOAL `:10`). Prioriser deux agents à écritures disjointes en réalisation, jamais deux recettes natives concurrentes (GOAL `:7-9`) ; aucune délégation effectuée dans ce cadrage.

## Références DS réutilisables

- Source unique : `design/promptshot-ui/src/styles/promptshot.css` ; tokens, thèmes, animations et réduction de mouvement (kit `README.md:9-15,66-73`). Icônes `scroll`, `pin`, `lock`, `opacity` présentes (CSS `:105,108,136-137` ; `src/components/Icon.tsx:5-8`).
- Barre : `design/promptshot-ui/src/components/Surfaces.tsx:6-28` (`Glass`, `FloatingBar`) ; contrôles Windows `TitleBar` `:35-65`. Boutons et exports existants : `src/components/Button.tsx`, `src/components/index.ts` dans ce même kit.
- Opacité/taille : `design/promptshot-ui/src/components/Fields.tsx:150-187` (`Slider`, input range accessible) ; verrouillage `:95-109` (`Toggle`). États d'erreur : réutiliser Toast et les patterns Quick, pas un nouveau composant visuel arbitraire.
- Thèmes/polices/tailles/animations : CDC `:93-100`, kit `README.md:36-50,66-73` ; rendu sans décoration, transparent, ombre ; `setIgnoreCursorEvents(true)` est l'intention DS, à raccorder à la frontière native appropriée.
- Exports présents sous `design/export-claude-design/` : `PromptShot - Design System.html`, `PromptShot - Design System - Ecran par feature.html`, `PromptShot - Design System - Parcours.html`, `PromptShot - Design System - Prototype.html`. Références visuelles à consulter pour les écrans concernés ; présence vérifiée, pas de qualification visuelle effectuée ici. Si une valeur manque ou contredit le CDC, signaler plutôt qu'inventer (CDC `:100`).
- `app/src/ds/` est une copie générée : `app/scripts/sync-ds.mjs:1-8` la supprime/recrée depuis le kit. Ne pas y mettre une adaptation durable ni lancer la synchronisation dans cette mission en lecture seule.

## Tests et commandes à réutiliser ensuite

Commandes depuis `C:/Users/<utilisateur>/Documents/PromptShot/app`, non exécutées pendant ce cadrage. Outils/dépendances disponibles à vérifier avant réalisation ; ne pas installer automatiquement.

- Premier ticket : `npx --no-install vitest run src/route.test.ts src/quick/QuickAccess.test.tsx` puis les nouveaux tests de flottante. Suites existantes vérifiées ; tests IPC simulés ≠ preuve de fenêtre native (`QuickAccess.test.tsx:8-10,39`).
- Capture/défilement : `npx --no-install vitest run src/capture/allInOne.test.ts src/capture/geometry.test.ts src/capture/AllInOne.integration.test.tsx src/capture/WindowDelivery.integration.test.tsx` ; ajouter des tests d'assemblage à oracles synthétiques et sessions périmées, absents de cette sélection V2.
- Contrat DS existant : `npx --no-install tsx ../design/promptshot-ui/tests/appFlow.test.ts` ; cas actuels dans ce fichier `:1-16`, pas de preuve existante de pixels défilants ni de clic traversant.
- Suite complète existante : `npm test` ; compilation frontend : `npm run build` (`app/package.json:6-14`). ATTENTION : pretest/prebuild exécutent `sync-ds` et le build écrit des artefacts. Ne pas les appeler pendant un inventaire strictement sans modification.
- Vérification Rust future : `cargo check --manifest-path src-tauri/Cargo.toml --offline --locked` ; commande adaptée au manifeste existant, non exécutée ici, écrit dans le target. Pas de nouveau harness Rust générique à créer par défaut.
- Build candidat futur : entrée existante `npm run tauri -- build --help` pour confirmer les options du CLI local, puis build réel offline/locked avec configuration privée explicite (GOAL `:23`, rapport V2 `:87-92`). Ce plan ne fournit pas une configuration privée inventée ni ne promet que l'environnement peut déjà compiler.

## Réserves V2 à maintenir sans les rouvrir

`app/RAPPORT_V2.md:5-9` prévaut sur les anciennes mentions « en attente/non clôturée » (`:13-15,77-81`). V3 est désormais autorisée par GOAL V3, pas par la validation V2.

- Presets après redémarrage du même profil : NON TESTÉ, report accepté ; blocage du dispositif privé, aucune perte observée (`:7,25,38,77`).
- Quick et historique : original sans effets ; présentation/ombre conservée dans `.pshot`, pas dans l'historique (`:60-63`). F01 prend l'original Quick ; ne pas annoncer une flottante d'export composé sans décision complémentaire.
- Export/projet : PASS fonctionnel historique mais FAIL du sceau / payload JS évalué UNKNOWN ; `qualified:false` conservé (`:44,65-68`).
- Historique : capacité 512 transactions, purge différable par verrous, durabilité power-loss non établie ; longue chaîne purge/A/B non entièrement rejouée après correction diagnostic (`:43,63,75,79`).
- Couverture bornée : galerie/visuel, langues indisponibles/copier OCR, fenêtres tierces/device loss, DPI/topologies ; teardown WebView erreur 1412 avec sortie 0, pas certification universelle (`:22-25,35-43,79`).
- Réserves V1 : environ 162 Mio observés, ouverture éditeur, contrôles Windows différés, réseau reporté ; pas de conformité nouvelle présumée ni croissance illimitée autorisée (`:70-71,79`).
- Candidat V2 accepté : chemin documentaire `app/tests/out/v2-final-candidate/cargo-target/release/promptshot.exe`, SHA256 `1ba5f9ad289a66762cd3b1339b584f8043fa35056645beaa14b12566949148de` (`:87-92`). Non relancé, non rehashé dans cette mission ; ne pas transférer sa qualification à un futur EXE.

## Attribution des difficultés et preuves

Employer exactement BUG PRODUIT / LIMITE WINDOWS/APPLICATION CIBLE / PANNE DU BANC / NON VÉRIFIÉ (GOAL `:19`). Reproduction minimale et comparaison sans instrumentation si pertinente avant attribution. L'abort historique final03 est attribué au diagnostic ; la cause de final02 demeure inconnue (`RAPPORT_V2.md:48-56`). Une absence de preuve ne démontre ni conformité ni panne produit. Le refus d'exécution des outils Python dans la session de cadrage est une restriction de l'outillage ; lectures directes utilisées à la place, aucune conséquence produit constatée.

## Premier ticket prêt à attribuer : F01

Objectif : depuis une vraie carte Quick synthétique, ouvrir une flottante indépendante au premier plan et la fermer sans perdre capture ni document existant.

Périmètre proposé : nouveaux `app/src/pinned/Pinned.tsx`, `app/src/pinned/Pinned.test.tsx`, `app/src-tauri/src/pinned.rs` ; raccordements limités à `app/src/route.ts`, `app/src/route.test.ts`, `app/src/main.tsx`, `app/src/quick/QuickAccess.tsx`, `app/src/quick/QuickAccess.test.tsx`, `app/src-tauri/src/quick.rs`, `app/src-tauri/src/lib.rs`. Ces nouveaux chemins sont à créer ; tous les raccordements nommés existent. Réutiliser les snapshots sans modifier historique/projet/export ni les fichiers DS générés.

Acceptation : routage strict `pinned` (rôle voisin rejeté), action Épingler avec erreur visible et anti-double-clic, snapshot détenu indépendamment du Quick, fenêtre always-on-top refermable, source inchangée et autres fenêtres intactes. Tests React/route et tests Rust ciblés du propriétaire de snapshot, puis preuve native synthétique lors d'une mission distincte autorisée ; ne pas annoncer F01 livré sur mocks seuls. F02/F03 restent explicitement hors de ce ticket.
