# F03-R — revue indépendante courte

Avis : FAVORABLE pour produire le candidat puis exécuter la recette physique ciblée. Aucun bloquant produit concret établi dans F03. Ce n'est pas une qualification native du clic traversant.

Périmètre : sources actuelles F03, GOAL_V3, résultat F03, skills demandés, dépendances locales correspondant au Cargo.lock (tao 0.37.2, tauri-runtime-wry 2.12.3, wry 0.57.1). Pas de réaudit V2, délégation, UI, build candidat, installation ou modification produit/ETAT/DECISIONS. Les fichiers demandés sont sous `app/`, non à la racine du dépôt.

## Bloquants réels

Aucun reproduit. Aucun correctif produit demandé avant candidat. Les tests et la revue S01 parallèles ne conditionnent pas cet avis F03.

## Contrôles source et risque interne Tao/Wry

- Le contournement existe bien : `pinned.rs:188–203` écrit le HWND mais ne met pas à jour `WindowFlags::IGNORE_CURSOR_EVENT` de Tao. Dans le cache Cargo `tao-0.37.2/src/platform_impl/windows/window.rs:530–539`, l'API officielle modifie ce flag. `window_state.rs:282–283` en déduit les bits TRANSPARENT/LAYERED ; `:412–430` réécrit entièrement GWL_EXSTYLE lorsqu'un diff de flags pertinent survient. Déclencheur concret dans la bibliothèque : changement effectif de visibilité par `set_visible` (`window.rs:128–135`), également changement de focusability. Donc un futur hide/show de flottante verrouillée pourrait effacer les bits sans changer son statut Rust.
- Pas de déclencheur de ce type identifié dans le parcours F03 après verrouillage : le show de `quick_pin` précède l'usage du Toggle ; récupération = déverrouillage ou fermeture, sans hide/show. Ne pas assimiler perte de focus, resize ordinaire ou changement DPI à cet écrasement : `WM_SIZE` met MAXIMIZED à jour en place (`event_loop.rs:1176–1185`) ; le chemin DPI ne change que MAXIMIZED vers false (`:1945–1949`), sans diff si déjà false. Le mécanisme de dérive est réel, mais pas un bug bloquant reproduit du parcours actuel. Recetter maintien des styles après transitions Windows réellement disponibles.
- La motivation du readback est fondée : `tauri-runtime-wry-2.12.3/src/lib.rs:2292–2296,3490–3492` soumet l'action et ignore le résultat Tao ; Tao renvoie lui-même Ok après exécution/soumission. Le helper F03 vérifie Get/SetWindowLongPtrW avec remise à zéro du LastError, relit exactement, puis restaure et contrôle l'ancien style en cas de readback refusé/incohérent. Une écriture refusée remonte directement l'erreur ; aucun état verrouillé optimiste.
- Layering : activation ajoute le même couple de bits que Tao ; déverrouillage enlève TRANSPARENT mais conserve LAYERED et les autres bits. Pas de SetLayeredWindowAttributes ni d'alpha global ajouté ; l'opacité reste CSS sur l'image seule (`Pinned.tsx:123–126`). Cela ne prouve pas le rendu WebView ni le hit-testing : visibilité/transparence après le premier lock/unlock restent à recetter.
- Possession : caller WebviewWindow injecté, aucun HWND/label cible fourni par JS ; présence dans owners exigée avant action native. HWND obtenu depuis la fenêtre correspondant à ce propriétaire. IPC lock/close passent par on_main ; callback tray utilise le même chemin métier. Aucun mutex owners tenu pendant HWND/style/close/emit ; snapshot fini des propriétaires pour les actions « toutes ».
- Statut : commit et révision après succès natif ; événements explicitement ciblés ; abonnement avant snapshot, refus des révisions anciennes, libération tardive du listener et refresh focus. Le statut relit le modèle, pas les styles OS : il ne détecterait donc pas seul un écrasement externe ultérieur.
- Récupération : deux actions tray construites avant admission ; activation vérifie aussi l'existence de main. Unlock répété réexécute le natif ; les erreurs par fenêtre n'empêchent pas les autres tentatives. La récupération ne dépend pas du focus ni de l'opacité de la flottante.
- Fermeture : garde closing et absence de propriétaire rendent la soumission idempotente ; libération par Destroyed, pas par l'acquittement close. Les labels ne sont pas réutilisés. Original PNG détenu par Arc via snapshot indépendant de la carte Quick ; aucune réécriture/destruction d'original ajoutée. Destruction réelle et livraison de Destroyed restent non vérifiées ici.

## Tests réellement exécutés

Depuis `C:/Users/<utilisateur>/Documents/PromptShot/app`, chaque commande via `python tests/out/v3-f03-review/run.py <log> ...` ; COMMAND/CWD/EXIT conservés dans le log nommé.

- `node node_modules/vitest/vitest.mjs run src/pinned/Pinned.test.tsx src/quick/QuickAccess.test.tsx src/route.test.ts --no-cache` : exit 0 ; 50 PASS (18 + 24 + 8). Log `frontend.log`.
- `node node_modules/typescript/bin/tsc --noEmit --incremental false` : exit 0. Log `typecheck.log`.
- `python tests/out/v3-f03-review/probe.py` : exit 0. Extraction exacte de confirm_lock/apply_cursor_style et de deux tests existants ; compilation `rustc --edition=2021 --test .../exact_helpers.rs -o .../exact_helpers.exe` exit 0 ; exécution `exact_helpers.exe --nocapture` exit 0, 4 PASS. Deux tests indépendants ajoutent mismatch, refus de rollback explicite, unlock répété et maintien LAYERED. Log `rust-helpers.log`, source et binaire privés conservés.
- `git diff --check -- src/pinned src-tauri/src/pinned.rs src-tauri/src/tray.rs src-tauri/src/lib.rs` : exit 0. Log `diff-check.log` ; ne qualifie pas les fichiers non suivis.

`source-hashes.json` identifie les six sources F03 examinées ; le probe vérifie leur stabilité pendant son exécution. Pas de cargo test intégral rejoué : le harness Rust isole les helpers exacts, avec statut minimal et frontières natives doublées, sans dépendances/app/HWND. Tests DOM et contrats source ne prouvent ni IPC multi-WebView réel, ni clic traversant, ni fermeture OS.

## Suite — recette physique bornée sur nouveau candidat identifié

Produire le candidat privé par la voie normale, puis une session SYNTH : deux flottantes et une cible avec bouton-compteur ; vérifier les deux entrées tray avant lock. À 20 % d'opacité et taille minimale, verrouiller avec le vrai Toggle ; clic physique à travers image ET commandes doit atteindre la cible. Perdre le focus ; depuis le vrai tray (débordement Windows si nécessaire), déverrouiller toutes : contrôles réutilisables, état UI cohérent et clic désormais intercepté par la flottante. Vérifier rendu/transparence et maintien après transitions Windows/DPI disponibles. Reverrouiller puis fermer toutes deux fois : seules les flottantes disparaissent, pas d'orphelin ; Quick, éditeur synthétique modifié et original inchangés. Attester Destroyed séparément de close soumis.

Aucun rapport supplémentaire demandé avant cette décision. Les refus OS réels non provoqués et les topologies indisponibles restent NON VÉRIFIÉS, pas des bugs inventés ni une exigence de certification exhaustive.
