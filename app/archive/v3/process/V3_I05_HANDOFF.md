# I05 — lot final borné : ESSAYABLE

## Livraison et décision

**ESSAYABLE sur contenu SYNTH non confidentiel.** F1 connu reçoit une revue indépendante favorable ; nouveau candidat I05 construit, capture → Annoter → éditeur réellement visible → fermeture → Quit naturel **PASS**, en une seule campagne. Aucun nouveau cycle automatique n'est engagé. Ce verdict n'est ni une validation complète des 13 retours ni une acceptation utilisateur.

Lanceur : **`C:/Users/<utilisateur>/Documents/PromptShot/app/livraison-v3/Lancer-I05.cmd`**, accompagné de `Lancer-I05.ps1` et du README mis à jour. L'application apparaît d'abord dans la zone de notification, éventuellement sous `^` ; utiliser son menu. Rien n'est installé ni substitué à l'app personnelle.

- EXE : `app/tests/out/v3-integrated-05/cargo-target/release/promptshot.exe`.
- SHA256 : **`6698f1ac33e995aaabad38594bb292e0f546c5c9a3aaa4cececfb092ed83b32e`** ; 14 234 112 octets.
- Identifier : `dev.promptshot.qa.v3.integrated05.32cfc377a81d4bb9ab4377bb7ca0eb5b`.
- ProductName : `PromptShot SYNTH V3 Integrated 05`.
- Manifeste as-built : `tests/out/v3-integrated-05/source-before.json`, SHA256 `4c1d25ba7a88164363b4ef0513559339663710ff95279cd647fd7c47cadab190` ; **265 fichiers relus sans drift** après campagne.

Le reçu `candidate.json` conserve son état historique de sortie du build (`application_launched=false`) ; c'est `v3-i05-handoff/campaign/native-result.json` qui atteste le lancement suivant. Aucun reçu historique réécrit.

## Revue indépendante strictement ciblée

Documents F1/correctif, tests adverses et corps actuels de `create`, pool, `open_path`, attribution et retrait Quick relus. Pas d'audit général ni recherche d'améliorations ajoutée comme nouveau critère.

**Favorable pour F1 et conservation testée :** la génération externe survit à la libération du driver et au drain ; `forget` l'invalide avant nettoyage ; publication exclusivement mémoire sous le même verrou ; notification hors verrou ; finalisation de la génération après notification. Une fermeture pendant drain n'attribue pas de projet mort ; pendant notification elle ne rend plus un faux succès. Les captures admises conservent leurs snapshots et leur carte jusqu'à consommation de leur propre complétion ; erreur du projet distincte de leur résultat. Les erreurs builder/dispatch/emit testées préservent les cartes ou rendent une complétion explicite. Pas de nouveau blocage démontré dans ce périmètre.

Réexécutions fraîches sur les sources exactes : **matrice 16 PASS, protocole 8 PASS**, rustc et tests exit **0**. Les sources relues ont les mêmes SHA256 que le correctif F1 : editor `283bdfe7…`, pool `0495d069…`, project `df4dc5a6…`. Manifestes complets conservés. Les doubles restent explicites (WebView/build, dispatch, fenêtres, notification, codec du témoin) ; ces tests seuls ne prouvent pas le comportement Windows, d'où l'unique smoke ci-dessous.

## Build et vérifications exécutées

`<PY>` = `C:/Users/<utilisateur>/AppData/Local/Programs/Python/Python312/python.exe`. Cwd `app/`, sauf cargo check depuis `app/src-tauri/`.

| Commande | Exit réel / résultat |
|---|---|
| `<PY> -B tests/out/v3-i05-handoff/run_review.py` | **0** ; matrice 16 et protocole 8 verts |
| `<PY> -B tests/out/v3-i05-handoff/build_i05.py` | **0** ; CLI Tauri normal, release/custom-protocol, **3m18s** compilation |
| `node.exe node_modules/@tauri-apps/cli/tauri.js build --no-bundle --ci --verbose --config C:/Users/<utilisateur>/Documents/PromptShot/app/tests/out/v3-integrated-05/tauri-private.json -- --offline --locked` | commande effective du build, **0** |
| `<PY> -B tests/out/v3-i05-handoff/checks.py` | **0** ; sous-commandes ci-dessous toutes 0 |
| `node.exe node_modules/vitest/vitest.mjs run --no-cache --reporter=default --reporter=json --outputFile=tests/out/v3-i05-handoff/frontend-global.json` | **0**, **1081 PASS, 0 FAIL** |
| `node.exe node_modules/typescript/bin/tsc --noEmit --incremental false` | **0** |
| `cargo check --offline --locked` | **0** |
| `git diff --check -- src-tauri/src/editor.rs src-tauri/src/project.rs src-tauri/src/editor_pool.rs tests/editor_project_handoff.py tests/editor_pool_harness.rs` | **0** |
| `<PY> -B tests/out/v3-i05-handoff/prepare_native.py` puis `.../campaign/run.py --offline` | **0**, imports/interpréteur, source pins, identité, syntaxe et recette préflight |
| `<PY> -B tests/out/v3-i05-handoff/campaign/run.py --native` | **0**, une seule invocation native |
| `<PY> -B tests/out/v3-i05-handoff/create_launcher.py` | **0** ; parseur PowerShell **PASS**, hash/namespace vérifiés, aucun lancement supplémentaire |
| `<PY> -B tests/out/v3-i05-handoff/verify_final.py` | **0**, source/EXE/pins/préservation/absence de processus relus |

Recette I04 conservée et adaptée à I05 : copie ordinaire `shutil.copytree` du cache I04 vers target privé indépendant, sans hardlinks inter-candidats ; EXE/PDB racine copiés retirés avant build. FrontendDist et temp privés. Aucun lifecycle sync-ds ; binaires locaux tsc/Vite. Namespace distinct embarqué, config effective/fingerprints custom-protocol attestés. **12 warnings Rust release** et logs frontend conservés, pas de cargo fix.

La suite Rust globale n'a pas été relancée : son échec historique diagnostic `history_adapter::tests::synthetic_actor_persists_only_under_guard_reserved_history_leaf` reste explicitement non résolu ; il n'est pas maquillé en vert ni identifié comme perte de capture. Ne pas additionner les suites recouvrantes.

## Unique essai réel et cleanup

Avant toute interaction bureau, psutil trouve **aucun PromptShot** (`prelaunch-processes.json=[]`) et le namespace I05 est libre. Primaire possédé PID **31720**, FILETIME **134382765536861470**, lancé suspendu puis assigné au Job avant resume. Configuration, historique et profils WebView privés. Chaque écran est couvert par une fixture Tk SYNTH opaque possédée avant capture ; aucun screenshot de contenu privé.

1. Vrai raccourci Windows privé et tracé physique 640×480 ; vrai Capturer via handler React/IPC. PNG natif diagnostic décodé : **tous pixels identiques à l'oracle**, sans tolérance. Carte Quick authentique.
2. Vrai contrôle **Annoter** via handler React/IPC. Dans un budget partagé de 25 s : profil effectif `editor-1`, endpoint propriétaire, DOM utilisable, contrôle `Enregistrer en PNG` actif et **HWND 4523442 visible**, attesté au primaire. Ce n'est plus la fenêtre masquée historique.
3. Retrait des seules fixtures possédées ; aucune capture suivante. Vraie croix **Fermer**, inventaire du dialogue `Modifications non enregistrées`, bouton **Non/IDNO=7** strictement identifié, abandon du seul document SYNTH.
4. Menu natif **Quitter PromptShot** : ouverture par callback tray possédé, sélection par vrai SendInput sur son rectangle natif. **Sortie naturelle 0 et Job vide avant le cleanup de sécurité**. Handles fermés, fixtures détruites, curseur restauré sous garde. Contrôle final indépendant : **aucun PromptShot restant**.

Instrumentation : CDP local opt-in pour lire/activer les vrais contrôles React ; ce n'est pas une campagne performance ni un clic physique sur l'icône Shell. Aucun export PNG utilisateur ou save/reopen projet exécuté : priorité à l'ouverture et à une fin propre, sans prolonger en campagne des 13 retours.

Stderr n'est pas vide : **115 octets**, `Failed to unregister class Chrome_WidgetWin_0. Error = 1412`, lors de la fin observée. Sortie naturelle 0, pas de panic/abort relevé ; conserver comme réserve de teardown, pas le masquer.

## Réutilisation des preuves et réserves explicites

Comparaison programmée I04→I05 : seuls `editor.rs`, nouveau `editor_pool.rs`, `project.rs`, `quick.rs` diffèrent dans les inputs compilés. Tous les autres inputs du manifeste I04 sont identiques. Les preuves I04 `V3_I04_NATIVE.md` restent pertinentes pour leurs chemins inchangés (auto vertical/horizontal SYNTH, récupération flottante, croix Réglages) ; `V3_I04_EDITOR_SELECTION.md` pour les gestes de sélection et leur raster. Elles restent attribuées **à I04**, pas présentées comme des requalifications natives I05. Le parcours éditeur I04 échoué n'est pas recyclé comme PASS ; I05 possède sa preuve neuve d'ouverture.

Réserves, pas nouveaux cycles :
- `.pshot` save/reopen, gestes flèche/calques/marge, polices/noms dans les dialogues, export réel depuis cet éditeur : **non vérifiés nativement sur I05**. Preuves unitaires/raster existantes et global frais restent distincts.
- Auto-scroll : queues partielles identiques pouvant produire un raster incorrect, contenu dynamique et support universel **non garantis**. Limite existante documentée, non close par ce smoke.
- Double→Courbe : perte de double tête maintenue ; esthétique/flou/verre et topologies DPI supplémentaires non validés.
- Lanceur adapté de I03 et analysé réellement par PowerShell, mais **pas exécuté jusqu'au lancement réel** : la campagne autorisée a déjà été dépensée via le banc Job ; aucune seconde session pour enjoliver cette couverture. Le premier double-clic reste à essayer par l'utilisateur.
- **SYNTH uniquement** : la garde `PROMPTSHOT_TEST_OUT` peut persister les captures volontaires dans les diagnostics en plus de l'historique. Pas de contenu personnel/confidentiel, pas de promesse zéro copie ni zéro réseau.

Essai utilisateur ciblé proposé, sans automatisme : lancer I05, capturer un contenu factice, Annoter puis tester **un geste prioritaire** et Save/reopen d'un projet factice ; fermer les éditeurs et Quitter. Cela permet d'accepter/refuser les risques résiduels sans attendre qu'un nouvel agent ne trouve plus rien à améliorer. Les 13 retours ne sont pas déclarés intégralement validés.

## Fichiers et préservation

Créés : ce rapport, `livraison-v3/Lancer-I05.cmd/.ps1`, feuilles neuves `tests/out/v3-integrated-05/`, `tests/out/v3-i05-handoff/` et matrice fraîche `tests/out/v3-editor-project-handoff-fix/i05-independent/`. Modifié : README de livraison, ancien texte I03 conservé. **Aucune source produit modifiée** par ce lot ; pas ETAT/DECISIONS, installation, registre, kill utilisateur, commit/reset/push.

I03 relu inchangé : `293a0caa0406309f533adb714387ae89669cc221a8171480d9bff4e2ec3ddfd1` ; I04 : `3cbfc8a656a2b954fba29348c66138112697ef4e01a79f1337c6deea443a0da2`. Anciennes preuves non réécrites. Build/checks terminés et aucun processus de cette mission laissé actif. **Lot clos, aucune relance automatique.**
