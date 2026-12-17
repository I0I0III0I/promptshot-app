# V3 — acquisition défilante automatique : intégration source

## Verdict

**Chaîne produit raccordée et compilée, qualification native NON effectuée.** Point 8 : plus de bouton d'acquisition ni de consigne d'acquisitions/recouvrement manuels. Un timer natif acquiert les pixels frais pendant que l'utilisateur défile. Pas de build candidat, lancement UI, capture bureau, installation, fermeture de processus, commit/reset/push. La session I03 de l'utilisateur n'est pas touchée. Ceci n'est pas une validation utilisateur ni une garantie universelle d'exactitude.

## Delta exact de cette intervention

- `src-tauri/src/capture.rs` : seulement deux déclarations de modules `scroll_auto` / `scroll_clock` ajoutées à la base déjà dirty. Les autres écarts de ce fichier préexistaient.
- `src-tauri/src/scroll_auto.rs` (nouveau) : politique du spike réutilisant le stitcher produit inchangé ; import relatif, arrêt idempotent après observations ultérieures, exposition de l'état de quarantaine. Confirmation provisoire et queue stable conservées. Les règles de géométrie/HUD de `scroll_session` restent utilisées ; son ancien moteur manuel n'est plus utilisé par la chaîne live.
- `src-tauri/src/scroll_clock.rs` (nouveau) : bail atomique par génération, un tick/traitement admis, watchdog indépendant des samples, expiration sticky, stop non prolongeable, six tests.
- `src-tauri/src/scroll_capture.rs` : `Live` possède Auto/Clock/stop/error ; timer natif nominal 100 ms, revalidation id+owner/moniteur/deadline sur GUI avant GDI. Conversion/registration et encodage hors GUI. Un seul worker global ; handle rejoint après dispatch asynchrone et avant libération du permis, y compris pour une génération annulée. Stop accepté pendant registration, passage finishing, acquisition suivante fraîche obligatoire ; annuler retire la génération et désarme son timer. Publication unique par la voie Quick existante, seulement si génération et bail restent valides après encodage. **Toute quarantaine détectée après amorçage abandonne la session native**, sans publication d'un préfixe ni reprise silencieuse. Aucune activation/focalisation ajoutée aux ticks ; l'ancien `set_focus` initial a été supprimé. Correctif `hide_hud` framework + Win32 conservé pour stop/cancel.
- `src/capture/api.ts` : `scrollStep` remplacé par `scrollStatus` ; ancien nom IPC `scroll_step` conservé pour compatibilité d'enregistrement, désormais strictement lecture/rejeu de statut avec validation id+owner, jamais acquisition. Pas de modification de `lib.rs` nécessaire.
- `src/capture/ScrollCapture.tsx` : Écoute automatique → faites défiler → Arrêter/Annuler. Statuts automatiques, limites de contenu affichées ; progress tardif ne réactive pas Arrêter pendant finishing ; Annuler disponible. Écoute enregistrée avant replay natif, pour ne pas perdre une erreur survenue avant montage. Escape reste local au HUD, pas annoncé comme raccourci global.
- Tests modifiés : `ScrollCapture.test.tsx`, `ScrollHorizontal.test.tsx`, `ScrollRepeat.test.tsx` (ancien contrat manuel remplacé ; axes et générations conservés).
- Nouveaux bancs : `tests/v3-auto-scroll-integration/main.rs`, `native_boundary.py`, `verify.py`. Preuves nouvelles exclusivement sous `tests/out/v3-auto-scroll-integration/` ; premier RED HUD initialement écrit aussi dans `tests/out/v3-auto-scroll-red.log`. Rapports antérieurs/spike/preuves historiques inchangés. Pas de modification pinned/settings/editor/tray/ETAT/DECISIONS.

## Vérification réelle

Commande finale depuis `app/` : `python tests/v3-auto-scroll-integration/verify.py`, **exit 0**. Le runner refuse de réutiliser son dossier final ; pour le rejouer changer la feuille `final3` en un nouveau nom. Reçus détaillés : `tests/out/v3-auto-scroll-integration/final3/receipt.json` (commandes, codes, SHA-256 des sources testées).

| Commande exécutée (arguments précis dans receipt.json) | Exit / résultat | Log final3 |
|---|---|---|
| rustfmt --edition 2021, fichiers scroll seulement | 0 | 00.log |
| cargo check --offline --locked --manifest-path src-tauri/Cargo.toml | **0**, vraie compilation produit, warnings conservés | 01.log |
| node node_modules/typescript/bin/tsc --noEmit | **0** | 02.log |
| node node_modules/vitest/vitest.mjs run (trois suites ScrollCapture/Horizontal/Repeat) | **10 tests / 3 suites**, exit 0 | 03.log |
| rustc --edition 2021 --test tests/v3-auto-scroll-integration/main.rs puis exécution | compilation 0 ; **26 assertions/scénarios**, exit 0 | 04–05.log |
| rustc --edition 2021 --test src-tauri/src/scroll_clock.rs puis exécution | compilation 0 ; **6 tests**, exit 0 | 06–07.log |
| python tests/v3-auto-scroll-integration/native_boundary.py | compilation 0 ; **17 tests**, exit 0, dont les 6 Clock également inclus | 08.log |

Ne pas additionner ces nombres comme tests indépendants. Les 26 du corpus incluent **le témoin délibéré d'un raster faux**, pas 26 preuves de correction. Le 26e ajouté vérifie qu'un second stop ancien, après une nouvelle sample, ne poisonne pas la queue : RED conservé `stop-red.log`, puis GREEN. RED HUD : absence réelle d'automatique, puis GREEN. RED Clock : admission absente, puis GREEN (`clock-red.log`, `clock-green.log`). Le raccord complet n'a pas été développé intégralement en cycles RED/GREEN unitaires : les autres nouvelles frontières sont couvertes par les exécutions finales, pas revendiquées comme RED historiques.

Le premier cargo check a réellement échoué E0382 (Arc déplacé dans la closure puis utilisé en cas de spawn refusé) ; copie dédiée corrigée, échec conservé `cargo-check.log`, compilations suivantes à 0. Pas deux diagnostics natifs infructueux : aucune campagne native engagée. Warnings de code mort/imports existants et avertissement d'affectation du banc conservés, pas masqués.

### Ce que prouvent les bancs

- Corpus synthétique : pixels RGB complets verticaux/horizontaux, mouvement continu, capacité/tailles, ambiguïtés, grands sauts, sens arrière, défaut de queue, stop frais, annulation. La politique seule permet de récupérer certaines quarantaines ; **la frontière native `process_sample` est volontairement plus stricte et abandonne dès leur détection**.
- Clock réel : pas de backlog malgré 999 tentatives supplémentaires pendant un travail admis, retard = un tick frais, expiration sans samples GUI, stop idempotent, annulation n'ouvre pas un nouveau permis, ancien callback isolé du nouveau Clock.
- Banc boundary : fonctions produit **exactes extraites** `start`, `stop`, `step` (status), `cancel`, `join_worker`, `process_sample`, guards et hide. Tauri/OS/placement/dispatch timer sont explicitement doublés ; Auto/Clock/Stitcher sont les vrais fichiers. Stop pendant busy conserve le permis ; stop→cancel→retrigger, owner/id étrangers refusés ; replay de refus ; quarantaine détectée poisonne le core avant publication ; join observe la sortie d'un vrai thread ; hide/repeat conserve le correctif Tao. **Ce n'est pas une exécution de tick/GDI/Quick dans Tauri**, ni une preuve du scheduling OS réel.
- React : deux overlays réels avec frontières natives doublées, axes, statut snapshot après abonnement, stop/annuler/erreur, anciens événements et réponse stop après retrigger. Pas de validation HWND ou physique de focus.

## Limites et risques explicitement ouverts

1. **Défaut connu NON résolu** : deux captures ayant exactement la même queue partiellement rendue peuvent se confirmer. `known_limit_identical_corrupt_tail_is_indistinguishable` continue de produire un raster différent de l'oracle et son test vérifie ce fait. Le refus sur quarantaine n'aide pas si cette corruption est indétectable. Ni 100 ms ni une queue stable ne prouvent l'atomicité du rendu GDI. Source intégrée avec réserve explicite, pas promue en capture universellement fidèle.
2. Contenu statique, bas/droite uniquement, raccord RGB exact unique avec recouvrement minimum du stitcher (25 %), sans offsets fournis ni scroll injecté. Défilement arrière, saut trop grand, répétitions ambiguës, zoom/changement de pixels : refus ; aucune interpolation. HUD ne demande pas de préparer des acquisitions manuelles.
3. Toute erreur/quarantaine détectée/annulation/expiration empêche la publication ; aucune publication de préfixe. Limites : 127 mouvements, 300 s, 8192 px/côté, 16 Mpx, stop stable dans 500 ms. Cette dernière échéance inclut aussi la livraison d'encodage : un encode/GUI tardif abandonne au lieu de publier tardivement. Amorçage suppose une courte immobilité ; démarrer immédiatement en mouvement peut être refusé.
4. Timer std propriétaire (réveil nominal 100 ms), un tick/worker admis ; pas de rattrapage. Si GUI bloque, watchdog rend le bail invalide et bloque les résultats tardifs, mais ne peut ni interrompre un appel GDI déjà bloqué ni afficher son message avant retour GUI. Si le dispatch GUI est lui-même refusé, état read-only replay informe d'un bail abandonné ; pas de garantie de notification spontanée dans une boucle GUI arrêtée.
5. GDI acquiert un rectangle, pas une fenêtre attestée : occlusion/vidéo/sticky headers/cursor/sous-pixels/DPI/focus et apps étrangères non qualifiés. L'absence de `set_focus` répétitif est vérifiée source, **l'acheminement réel du scroll à la cible reste à prouver**. Pas de mesure native de cadence/latence/RSS ; les mesures du spike ne sont pas des chiffres produit.
6. Escape uniquement quand le HUD reçoit le clavier ; Annuler reste le contrôle explicite. Aucun nouveau hook clavier global installé.

## Handoff revue et prochaine preuve (non autorisée/exécutée ici)

Revoir en priorité : admission Clock + THREAD/join au retour GUI, stop pendant sample antérieure (y compris même milliseconde), invalidation pendant encodage, erreur de spawn/dispatch, guards id/owner et strict abandon quarantine, replay statut sans acquisition. Vérifier les SHA-256 du reçu final3 avant toute promotion source/candidat.

Après revue seulement et autorisation séparée : build privé par commande Tauri normale, nouvelle identité source/EXE ; une session SYNTH propriétaire sans perturber I03. Défilement réel lent/rapide sans bouton, vertical puis horizontal ; oracle pixels intégral incluant queue partielle répétée ; Arrêter/Annuler pendant traitement et retrigger, un seul Quick final, visibilité HUD/frères et réception du scroll par cible. Conserver toute image fausse/refus et distinguer explicitement limites de cible, bug produit et panne banc. Les tests hors bureau et cargo/tsc ne remplacent aucune de ces preuves.
