# F03 — verrouillage traversant et récupération tray

## Statut et périmètre

Implémentation source livrée et tests ciblés exécutés. Qualification native NON VÉRIFIÉE : aucune fenêtre, aucun candidat, aucune entrée souris/clavier ni recette native lancés. Aucun rebuild de candidat. Sol 6.1, sans délégation.

Écritures produit limitées à `src/pinned/Pinned.tsx`, `src/pinned/Pinned.test.tsx`, `src-tauri/src/pinned.rs`, `src-tauri/src/tray.rs` et deux registrations F03 dans `src-tauri/src/lib.rs`. `pinned.css` conservé. Aucun changement capture/AIO/history, Quick, éditeur, DS généré, ETAT ou DECISIONS par cette mission. L'arbre était déjà fortement modifié ; son diff global n'est pas un delta F03. Preuves et petit lanceur de commandes sous `tests/out/v3-f03/`.

## Revue indépendante ciblée F02

Lecture du code actuel, GOAL_V3, résultat F02 et revue F01, sans réaudit des anciens logs.

- Caller/possession : read/resize/move prennent la WebviewWindow injectée par Tauri et vérifient son attribution exacte. Aucun label cible reçu du JS. Le PNG original reste derrière un Arc, indépendant de l'éviction Quick.
- Coalescence : une demande taille en vol et la dernière demande en attente ; confirmation après réponse, arrêt du travail restant après démontage. Double fermeture gardée. Pas de défaut F02 concret reproduit nécessitant correction.
- CSS : transparence limitée à `.ps-root.ps-pinned-root`, classe retirée au démontage, fond des commandes opaque. Pas de fuite établie vers éditeur/Quick.
- Géométrie : 50–150 % par 10, base logique 640×480, échelle DPI native relue ; flèches en pixels physiques, coordonnées négatives et dépassements vérifiés. Pas de confinement écran ajouté.
- Focus : la surface est focusable, clic image lui rend le focus ; seules les flèches dont la cible est la surface sont détournées, pas les sliders/boutons ou modificateurs système. Focus Windows, visibilité réelle des contrôles à 50 % et DPI restent non qualifiés.

Rejeu AVANT F03 : 11 tests Pinned PASS et `tsc --noEmit` sortie 0. Les commandes et codes sont dans `f02-pinned.log` et `f02-typecheck.log`. Aucun défaut F02 n'est inventé pour justifier une correction. Les corrections décrites plus bas concernent le développement F03.

## Comportement ajouté

### Récupération disponible avant verrouillage

Le menu tray existant `main` reçoit deux actions sans raccourci :

- « Déverrouiller toutes les flottantes » ;
- « Fermer toutes les flottantes ».

Le booléen d'admission n'est activé qu'après réussite de `.build(app)?` du tray contenant ces deux actions. L'activation vérifie également que `main` existe toujours. Le frontend attend son abonnement et le snapshot Rust avant d'autoriser le Toggle, et affiche les deux noms d'actions avant activation. Une erreur d'abonnement conserve le verrou désactivé, sans retirer la fermeture.

Les actions « toutes » parcourent un snapshot fini des clés de possession `PinnedState`, pas les fenêtres globales ni un simple préfixe. Elles n'agissent donc pas sur Quick ou l'éditeur. Chaque échec est collecté sans empêcher les autres tentatives ; le tray affiche les erreurs. Pas de nouvelle infrastructure de verrouillage ou de raccourci global.

### Native et confirmation

`pinned_set_locked` et `pinned_lock_status` prennent uniquement le caller Tauri ; seul `locked: boolean` est fourni par JS. Les mutations IPC sont envoyées sur le thread principal, comme le callback tray ; aucun mutex de possession n'est tenu durant un appel natif. Fermeture et activation sont ainsi ordonnées avec les actions tray.

Point concret trouvé pendant F03 : dans le Wry local, `SetIgnoreCursorEvents` ne propage pas le résultat OS ; l'API Tauri acquitte la soumission. Utiliser seulement son `Ok` aurait confirmé trop tôt. L'implémentation Windows utilise donc le HWND de la WebviewWindow possédée, lit ses styles étendus, écrit WS_EX_LAYERED + WS_EX_TRANSPARENT, puis relit les styles. Les erreurs Win32 sont contrôlées avec SetLastError/GetLastError. Aucun HWND ni label arbitraire ne vient du renderer.

L'état Rust et sa révision ne changent qu'après succès de cette frontière native. Si la relecture refuse/ne correspond pas, restauration des styles précédents et contrôle du rollback ; l'erreur précise un éventuel rollback non confirmé et renvoie au tray. Même un déverrouillage répété réapplique nativement le hit-testing, pour récupérer après un échec partiel. Les bits non liés sont conservés ; déverrouiller retire WS_EX_TRANSPARENT et conserve la couche transparente. La relecture d'un style n'est PAS une preuve qu'un clic physique atteint réellement la cible.

Les états sont publiés par `app.emit_to(label, "pinned-lock-state", status)` : émission explicitement ciblée, pas globale. Une première version F03 utilisait `win.emit`, corrigée après test RED de portée. Les révisions empêchent une réponse IPC/snapshot ancienne de rétablir un état périmé après déverrouillage tray. Abonnement avant snapshot, désabonnement même si sa promesse finit après démontage, rafraîchissement au focus en complément d'un événement éventuellement perdu.

### Contrôles, fermeture et données

Toggle et icône lock du DS existant, sans modification du DS. État visuel non optimiste, garde synchrone contre double activation, erreur réessayable. Taille/opacité/réinitialisation inhibées par un fieldset pendant activation ou verrouillage ; elles sont rendues utilisables après déverrouillage. La zone des commandes peut défiler quand elle manque de place ; aucun changement des bornes taille/opacité ou de la géométrie/flèches F02.

L'opacité reste appliquée uniquement à l'image : 20 % ne conditionne pas la récupération tray. Les touches dans la flottante ne sont pas la voie de secours.

`pinned_close` et le tray utilisent la même fermeture : pas d'effet si possession absente ou fermeture déjà soumise, garde native par propriétaire, aucune libération anticipée. `Destroyed` reste l'autorité de libération. L'idempotence concerne la soumission ; fermeture OS réelle et réception de Destroyed NON VÉRIFIÉES ici. Aucun code de destruction de source, capture, projet ou carte Quick ajouté.

## Tests et compilation réellement exécutés

Toutes les commandes sont lancées depuis `C:/Users/<utilisateur>/Documents/PromptShot/app` via `python tests/out/v3-f03/run.py <nom> <commande...>`. Chaque log conserve COMMAND, CWD, stdout/stderr fusionnés, EXIT et durée. Pas de scripts npm pretest/prebuild régénérant le DS.

| Log | Commande sous-jacente | Résultat |
|---|---|---|
| f02-pinned | `node node_modules/vitest/vitest.mjs run src/pinned/Pinned.test.tsx` | sortie 0, 11 PASS avant F03 |
| f02-typecheck | `node node_modules/typescript/bin/tsc --noEmit` | sortie 0 |
| rust-red | `cargo test --manifest-path src-tauri/Cargo.toml --offline --locked --lib pinned -- --nocapture` | sortie 101, helpers de verrou absents, RED attendu |
| rust-green | même commande | sortie 0, 6 PASS à cette étape |
| lock-red | `node node_modules/vitest/vitest.mjs run src/pinned/Pinned.test.tsx` | sortie 1, 4 échecs/11 PASS, contrôle F03 absent |
| lock-green | même commande | sortie 0, 15 PASS |
| typecheck | `node node_modules/typescript/bin/tsc --noEmit` | sortie 2 : vrai défaut F03 `disabled` non accepté par SliderProps + test S01 intermédiaire `scrollSource.test.ts` important node:fs |
| native-style-red | `cargo test --manifest-path src-tauri/Cargo.toml --offline --locked --lib pinned::display_tests::native_cursor_style -- --nocapture` | sortie 101, helper de style absent, RED attendu |
| rust-final | commande Rust filtre pinned | sortie 0, 7 PASS après helper Windows |
| frontend-final | `node node_modules/vitest/vitest.mjs run src/pinned/Pinned.test.tsx src/quick/QuickAccess.test.tsx src/route.test.ts` | sortie 0, 47 PASS à cette étape |
| typecheck-final | `node node_modules/typescript/bin/tsc --noEmit` | sortie 0 après remplacement des props Slider par fieldset ; l'erreur S01 intermédiaire a aussi disparu sans édition F03 de capture |
| event-scope-red | commande Vitest Pinned seule | sortie 1, 1 échec/17 PASS, émission Rust non explicitement ciblée |
| frontend-verified | commande Vitest trois fichiers ci-dessus | sortie 0, 50 PASS : Pinned 18, Quick 24, route 8 |
| typecheck-verified | `node node_modules/typescript/bin/tsc --noEmit` | sortie 0 |
| rust-verified | commande Rust filtre pinned | sortie 0, 7 PASS, 115 filtrés ; vraie compilation profil test et liaison du module Windows final, 51 warnings des domaines voisins, aucun dans pinned |
| diff-check | `git diff --check -- src/pinned src-tauri/src/pinned.rs src-tauri/src/tray.rs src-tauri/src/lib.rs` | sortie 0 ; ne couvre pas à lui seul les fichiers non suivis |

Les 7 tests Rust comprennent 3 F03 (admission/confirmation, refus caller étranger, styles/rollback injectés), 2 géométrie F02 et 2 durée de vie F01. Les refus Win32/readback sont des doubles de frontière exécutant le vrai helper, PAS des pannes OS provoquées sur une vraie fenêtre. Le test de portée événement/tray est un contrat source statique, pas un test IPC multi-WebView. Les tests DOM couvrent aussi succès retardé, refus, opacité minimale, restauration des contrôles, événement tray récent contre réponse ancienne, abonnement refusé/tardif, snapshot ancien et refresh focus.

Pas de suite globale, de cargo check séparé ou build release/candidat prétendus. Cargo a réutilisé `src-tauri/target` pour compiler les tests, pas le répertoire candidat F01. Les logs dits « final » restent historiques ; les dernières preuves sont les fichiers « verified ».

## Dépendance S01 et suite

La mission S01-I modifie encore les sources voisines pendant ces tests. Sa registration séparée n'a PAS été intégrée : aucun rapport final S01 reçu dans cette mission. `lib.rs` reçoit seulement `pinned_lock_status` et `pinned_set_locked`. Les avertissements `scroll_*` non utilisés ne sont pas une régression F02/F03 ; ne pas raccorder des modules en cours pour les faire disparaître. Les erreurs intermédiaires S01 n'ont pas été corrigées hors périmètre.

Après rapport final S01 : examiner sa registration, l'intégrer de façon minimale dans une tâche coordonnée, rejouer les portes ciblées sur cet état intégré, puis seulement produire un candidat privé identifié par chemin/hash. Aucune qualification native n'est transférée du candidat F01 vers ces nouvelles sources.

## Scénario natif concret à exécuter ensuite — NON EXÉCUTÉ

1. Après gel S01/F03 et nouveau candidat privé, lancer avec namespace/config/profil de test isolés selon le lanceur existant ; mire synthétique uniquement. Conserver une carte Quick et un éditeur synthétique modifié non enregistré. Créer deux flottantes indépendantes. Vérifier les deux entrées tray AVANT activation.
2. Placer la première au-dessus d'un bouton de la cible synthétique avec compteur visible, régler taille 50 % puis 100 % et opacité 20 %. Verrouiller par le vrai Toggle ; vérifier confirmation UI/styles du HWND possédé. Activer une autre fenêtre afin de ne pas dépendre du focus de la flottante.
3. Cliquer physiquement le bouton synthétique à travers une zone image de la flottante : exiger incrément du compteur et réception d'entrée par la cible. Vérifier aussi une zone de commandes de la flottante pour établir que tout le HWND est traversant, sans capture de contenu utilisateur.
4. Depuis l'icône PromptShot de notification (débordement Windows si nécessaire), « Déverrouiller toutes les flottantes ». Sans touche de secours dans la flottante, vérifier que le Toggle est éteint et que taille, opacité, réinitialisation, drag et fermeture redeviennent réellement cliquables ; cliquer le même endroit doit maintenant interagir avec la flottante plutôt qu'incrémenter la cible. Recontrôler taille/flèches F02, minimum et DPI disponibles.
5. Reverrouiller, perdre le focus, puis tray « Fermer toutes les flottantes » deux fois. Vérifier disparition des seules flottantes, aucun orphelin, carte Quick et éditeur modifié intacts, source synthétique inchangée. Contrôler Destroyed/libération séparément de la simple soumission de close.
6. Si une frontière de refus native existante est disponible, vérifier activation refusée sans état verrouillé, rollback, réessai et déverrouillage tray. Sinon laisser les véritables refus OS non qualifiés ; ne pas confondre les doubles unitaires avec cette recette.

À qualifier explicitement : rendu avec styles layered, hit-testing réel interprocessus, maintien de ces styles après événements Windows/DPI, état tray/IPC multi-flottantes, fermeture réelle, focus, contrôle à taille minimale et absence de perte de données en parcours natif. Aucun de ces points n'est annoncé PASS par ce rapport.
