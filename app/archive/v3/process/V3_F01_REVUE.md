# F01-R — revue indépendante ciblée

Date : 3 novembre 2026. Revue Sol 6.1, sans délégation, correction produit ni lancement d’UI.

## Verdict

Aucun défaut produit bloquant établi dans le delta F01 examiné. Avis favorable à une recette native F01 séparée et sérialisée, PAS à une qualification native ni à la clôture de V3. Candidat Windows privé réellement construit, identifié ci-dessous, jamais lancé.

Un écart concret de raccordement du témoin de preuve V2 est reproduit : `pinned-*` est classé `UNKNOWN_LABEL`. Il ne démontre pas un mauvais profil réel et ne bloque pas la construction ; il faut en tenir compte dans la future recette pour ne pas transformer ce refus de témoin en faux bug produit ou en fausse preuve de profil privé.

## Périmètre et attribution

Lus : GOAL_V3.md, V3_F01_RESULTAT.md, mission de revue, skills requesting-code-review et desktop-app-development. L’arbre V2 est dirty, avec six fichiers déjà stagés. Pas de comparaison assimilant tout HEAD→working tree à F01, pas de stash/reset/staging.

F01 examiné : `src-tauri/src/pinned.rs`, `src/pinned/Pinned.tsx` et tests ; `QuickState::active_snapshot`, visibilité crate du PNG, trois tests Rust F01 ; bouton/action/verrou Quick et tests ; rôle exact route, montage main, état/handlers/Destroyed dans lib. Les ajouts V2 historique, ombre, Arc préexistant, instrumentation éditeur, WGC et autres changements voisins ne sont pas attribués à F01. Les quelques lectures de project/editor/settings, DS TitleBar, capabilities et configuration servent uniquement ces raccordements.

## Verdict par risque

### Identité IPC et accès aux sources — favorable au niveau source

- `src-tauri/src/pinned.rs:33-43` : `quick_pin` reçoit la WebviewWindow injectée par Tauri ; admission exacte `quick`, pas un label passé en JSON. Refus des autres appelants et d’un ID seulement fermé/attribué à un éditeur.
- `src-tauri/src/pinned.rs:76-87` : lecture/fermeture prennent seulement l’identité injectée du caller, recherchent son attribution exacte et n’exposent pas de paramètre ID/label. Un renderer pinned ne peut choisir une autre attribution via ces commandes.
- `src-tauri/src/lib.rs:165-167` : les trois handlers sont effectivement enregistrés ; le rôle URL ne sert pas d’autorité IPC.
- Preuve exécutée : `pin_admission_rejects_other_callers_and_editor_only_ids` PASS ; `pinned_original_is_window_owned_and_outlives_quick_eviction` PASS. Les injections Tauri et le transport IPC réels ne sont pas exercés par ces unités.

### Propriété et libération — favorable au niveau source

- `src-tauri/src/quick.rs:65-68` ne lit que les cartes actives et clone leurs Arc immuables sous le verrou items ; aucun déplacement/consommation de carte. Le snapshot reste possédé après sortie du verrou et éviction Quick.
- `src-tauri/src/pinned.rs:18-29,43-58` attribue avant création, sans verrou gardé pendant build/show. Labels monotones, retrait exact idempotent ; aucun pin ajouté au lookup global d’images Quick.
- `src-tauri/src/lib.rs:113-120` libère sur Destroyed, pas CloseRequested ; le nettoyage éditeur reste réservé à `editor-*`.
- Preuve : test de deux flottantes sur les mêmes octets, éviction, retrait du premier puis du dernier propriétaire et Weak des octets PASS. La réception réelle de Destroyed et la mémoire WebView restent NON VÉRIFIÉES.

### Création, refus et fermeture asynchrones — pas de défaut établi ; limites ciblées

- `src-tauri/src/pinned.rs:40-74` : commande async, rollback si build échoue ; contrôle d’une fermeture pendant ouverture ; si show échoue, destruction tentée et erreur rendue à Quick. Un double échec show/destroy conserve honnêtement la possession associée à la fenêtre encore existante.
- `src-tauri/src/pinned.rs:84-87` ferme uniquement sa fenêtre et ne libère pas prématurément. `src/pinned/Pinned.tsx:11-24` ignore la lecture après démontage, verrouille la double fermeture et rend un rejet visible/réessayable.
- `src/quick/QuickAccess.tsx:93-135,159` : action pin dans le verrou synchrone commun, suspension du délai pendant busy/failed, erreur persistante avec reprise. La carte reste après succès.
- Preuves DOM PASS : lecture/erreurs/fermeture/démontage, occupation et échec Épingler, conservation carte. Le test Rust `failed_pinned_creation...` teste retain/forget, PAS un vrai échec injecté de Builder. Show/destroy/close OS et leurs courses effectives : NON VÉRIFIÉS, pas annoncés comme couverts.

### Permissions, image, base64 et CSP — cohérence source ; rendu natif non testé

- `src-tauri/capabilities/default.json:4-15` couvre les fenêtres `*`, donc `pinned-*`, avec le démarrage du drag utilisé par `src/ds/components/Surfaces.tsx:52-64`. Aucun ajout de permission F01 nécessaire ; aucune politique V2 générale rouverte.
- `src-tauri/src/pinned.rs:77-80` encode le PNG détenu en data URI ; `src/pinned/Pinned.tsx:29-31` utilise img/contain et signale onError, sans injection HTML ni protocole global additionnel.
- `src-tauri/tauri.conf.json:26` admet explicitement `img-src data:`. Aucun élargissement CSP. Coût connu : chaîne base64 et copies IPC/décodage transitoires ; pas de mesure ni seuil inventé.
- Les images des tests Pinned DOM sont des chaînes synthétiques, pas un décodage PNG WebView. Fidélité, transparence, DPI, topmost, déplacement, focus et conformité visuelle : NON VÉRIFIÉS. Taille fixe et absence d’opacité/clic traversant sont hors F01, pas des défauts.

### Perte d’un projet existant — pas de chemin destructeur ajouté identifié

- `src-tauri/src/pinned.rs:42-87` ne touche ni ProjectState, ni export, ni paramètres, ni fermeture Quick/éditeur ; fenêtre non rattachée à un parent Quick. `lib.rs:115` oublie seulement le snapshot de la fenêtre détruite ; le nettoyage projet reste derrière le label éditeur.
- `Pinned.test.tsx:17-25` vérifie l’absence d’appel quick_*/project_* ; test Quick de conservation PASS ; tests de durée de vie éditeur existants PASS.
- Préservation d’un vrai document synthétique édité non enregistré lors des fermetures : NON VÉRIFIÉE nativement. Aucun fichier utilisateur/projet existant ouvert ou modifié par cette revue.

## Point actionnable prioritaire : témoin de profil V2

Classification : défaut avéré du raccordement de preuve, pas BUG PRODUIT avéré. Non bloquant code F01 ; limitation de la prochaine recette.

Localisation : `src-tauri/src/test_webview_profile.rs:121-132` connaît hub/quick/settings/history, overlay-N et editor-N mais pas pinned-N. Aux lignes 277-300, le hook opt-in publie donc pour pinned un témoin `ok:false`, `group:unknown`, `stage:classification`, `error:UNKNOWN_LABEL`, sans appeler collect_native pour cette vue.

Reproduction réellement exécutée : extraction inchangée de la fonction witness_group dans `tests/out/v3-f01-review/profile-classifier.rs`, compilation rustc sans dépendance et exécution console ; sortie `Existing V2 classifier: quick=main editor-1=editor pinned-1=UNKNOWN_LABEL (reproduced)`. Preuves `verify-0.log`, `verify-1.log`, génération dans verify_review.py. Aucun App/WebView créé.

Action coordinateur : avant une recette exigeant un témoin natif de profil pour chaque flottante, faire adapter/tester ce raccordement dans une mission autorisée et reconstruire si le produit est modifié ; sinon conserver explicitement le profil effectif pinned NON VÉRIFIÉ et ne pas rejeter toute la fonction Épingler à cause de ce seul témoin. Ne pas transformer artificiellement `unknown` en PASS. Aucune correction faite par le reviewer.

## Commandes et résultats réellement rejoués

Depuis `C:/Users/<utilisateur>/Documents/PromptShot/app`, outils installés, pas de npm pretest/prebuild (ils régénèrent le DS).

1. `node node_modules/vitest/vitest.mjs run src/pinned/Pinned.test.tsx src/quick/QuickAccess.test.tsx src/route.test.ts` : sortie 0 ; 3 fichiers, 37 tests PASS : Pinned 5, Quick 24, route 8. Log : `tests/out/v3-f01-review/frontend-tests.log`.
2. `cargo test --manifest-path src-tauri/Cargo.toml --offline --locked --lib pinned -- --nocapture` : sortie 0 ; 2 PASS, 115 filtrés.
3. `cargo test --manifest-path src-tauri/Cargo.toml --offline --locked --lib pin_admission -- --nocapture` : sortie 0 ; 1 PASS, 116 filtrés. Ces deux sorties Cargo ont été lues dans le retour terminal ; 17 warnings existants, aucun dans pinned.rs. Aucun cargo fix.
4. Non-régression ciblée supplémentaire, sans recompilation : `src-tauri/target/debug/deps/promptshot_lib-b2868af8f3363a52.exe quick::editor_lifetime_tests --nocapture` : sortie 0 ; 20 PASS, 97 filtrés. Ce binaire est exactement celui exécuté par Cargo en 2/3 ; log durable `rust-lifetime-tests.log`, commande dans verification.json. Il inclut les trois cas F01 déjà joués : ne pas additionner ces résultats comme 23 tests distincts. TEMP/TMP dirigés vers le répertoire privé de preuves pour ce passage.
5. `node node_modules/tsx/dist/cli.mjs ../design/promptshot-ui/tests/appFlow.test.ts` : sortie 0 ; 13 lignes `ok`, log `verify-2.log`.
6. `git diff --check -- src/route.ts src/route.test.ts src/main.tsx src/quick/QuickAccess.tsx src/quick/QuickAccess.test.tsx src-tauri/src/quick.rs src-tauri/src/lib.rs` : sortie 0, aucun diagnostic ; `diff-check.log`.
7. TypeScript `tsc --noEmit`, Vite et vraie compilation Rust release : rejoués dans le build Tauri ci-dessous, sortie 0 ; Vite 306 modules, 2,56 s ; Cargo release 1 min 23 s et 7 warnings antérieurs.

La suite frontend complète annoncée (1023 tests) n’a pas été relancée : ce rapport ne la prétend pas reproduite. Les anciens passages RED sont historiques, pas des preuves indépendantes refaites ici. `cargo check` n’a pas été rejoué séparément : le build release actuel compile réellement les sources.

Écart d’exécution explicite : les commandes Cargo 2/3 ont réutilisé le target de tests préexistant `src-tauri/target` (terminées sur cache en 0,52/0,39 s), plutôt qu’un target sous les preuves. Aucun fichier source modifié, mais des métadonnées de cache Cargo peuvent y avoir été actualisées ; aucune promesse d’absence totale d’écriture hors preuves pour ces deux commandes. Le target du candidat, son frontendDist, son overlay et ses fichiers temporaires sont tous privés sous le dossier autorisé.

## Candidat réellement construit et provenance

Recette V2 lue : `tests/out/v2-final-candidate/prepare_build.py`, tauri-private.json, build-command.json et finalize.py ; aide du CLI installé également lue. Même voie normale Tauri, cache V2 copié (pas de hardlinks), target séparé, anciens exe/pdb seulement dans la copie retirés avant compilation. Pas de nouvelle dépendance, framework ni installation.

Commande exécutée : `python tests/out/v3-f01-review/prepare_build.py`. Elle appelle le CLI Tauri local avec `build --no-bundle --ci --verbose --config C:/Users/<utilisateur>/Documents/PromptShot/app/tests/out/v3-f01-review/tauri-private.json -- --offline --locked`. Le vrai sous-appel enregistré est `cargo build --offline --locked --bins --features tauri/custom-protocol --release`.

- Chemin : `C:/Users/<utilisateur>/Documents/PromptShot/app/tests/out/v3-f01-review/cargo-target/release/promptshot.exe`
- SHA256 des octets finaux, relu indépendamment par sha256sum puis dans verify_review.py : `84e515e98906f3de77f2bef9a888f1721eb59897d469a867142d3e30803843d0`
- Taille : 13 625 856 octets ; signature PE vérifiée sans exécution.
- ProductName overlay : `PromptShot SYNTH V3 F01 Review`.
- Identifier distinct : `dev.promptshot.qa.v3.f01.review.7795726ca6d647719e83d40368b21efd` ; présence UTF-8 vérifiée dans l’EXE et égalité exacte de TAURI_CONFIG dans l’empreinte Cargo. Isolation de namespace à la compilation attestée, interaction singleton réelle non testée.
- Overlay SHA256 : `14387666ca39505e83498cdf23b4f0a04ba930f256d0acb30764b66b8feb520f`.
- `source-before.json` répertorie 232 fichiers sources/configuration/assets pertinents, incluant src/DS, Rust/vendor/capabilities, manifests/lockfiles, entrée HTML et configuration de build. SHA256 du manifeste : `f37a7b1bc818b46bbc5e0c305b2ae516964255ee67bc185335644e3451a4c543`. Contrôle après build et vérification finale : aucun changement de ces fichiers. Ce manifeste identifie les entrées de l’arbre courant V2+F01 ; ce n’est pas un delta de 232 fichiers attribué à F01.
- `frontend-dist/` est la production issue du build courant ; hashes publiés dans verification.json. Pas de DS régénéré, pas d’écriture dans dist/ standard par le build privé. Configuration originale inchangée. Candidat V2 historique relu SHA256 inchangé.
- `candidate.json`, `build-command.json`, `build-result.json`, `build.log`, `cache-copy.json`, `source-before.json`, `source-after.json`, `verification.json` conservent les détails et empreintes custom-protocol/config réellement lus.

Profil privé : aucun profil runtime créé/utilisé puisque l’EXE n’est pas lancé. Le candidat garde la voie V2 existante `PROMPTSHOT_TEST_OUT` → réservation exclusive webview-data, override Root avant création de fenêtres et historique privé ; le futur lanceur doit fournir une trace neuve et `PROMPTSHOT_CONFIG_DIR` privé. Ne pas lancer manuellement le candidat sans ce plan privé.

## Recette native minimale à transmettre au coordinateur — NON EXÉCUTÉE

Attendre la fin de la recette S00-R1 ; ne pas la concurrencer et ne pas dépenser une nouvelle campagne sans autorisation. Utiliser cet EXE/hash, ou un nouveau hash si une correction est intégrée.

1. Réutiliser le lanceur V2 à propriété de processus existant, avec identifier ci-dessus, trace neuve sous app/tests/out et config privée. Exiger `PROMPTSHOT_TEST_OUT=<trace neuve existante>` et `PROMPTSHOT_CONFIG_DIR=<config privée>` ; ne pas réutiliser un webview-data déjà réservé. Garder le point de témoin pinned ci-dessus visible ; aucun kill par nom d’image ni application personnelle.
2. Injecter une mire PNG synthétique connue (opaque + alpha), maintenir un éditeur synthétique modifié non enregistré. Depuis la vraie carte Quick, double-clic Épingler : une fenêtre seulement pendant l’action en cours ; identité HWND distincte, image originale entière et topmost réel. Vérifier drag/fermeture DS et erreur image éventuelle.
3. Fermer/évincer la carte Quick au-delà de sa rétention puis recontrôler l’image épinglée ; ouvrir une seconde flottante et fermer la première via DS : seule la première disparaît, seconde et éditeur non enregistré intacts.
4. Fermer la seconde par Alt+F4 ; constater destruction réelle, absence de fenêtre orpheline et évolution mémoire du même arbre sur quelques cycles, sans seuil inventé. Vérifier la topologie/DPI disponibles, nommer le reste non testé.
5. Si le banc V2 offre déjà une injection de refus à la frontière de création, vérifier erreur Quick, carte/document conservés et reprise possible ; sinon laisser build/show/destroy OS en panne NON VÉRIFIÉS, sans inventer un nouveau banc ni présenter retain/forget comme panne native.

Aucune UI, capture, entrée clavier/souris, instance du candidat, modification ETAT/DECISIONS, installation, commit/push/reset ou arrêt de l’application personnelle effectué. Seuls le petit témoin console de classification et les tests source ont été exécutés ; construire le candidat ne le qualifie pas nativement.
