# I04 — diagnostic hors UI du blocage d’ouverture éditeur

## Verdict

**Diagnostic resserré, aucune correction produit appliquée, aucune ouverture native supplémentaire.** Le chemin observé est compatible avec une **attente réentrante du mutex `EditorState.pool` sur le thread GUI**, avant attribution de la capture à l’éditeur. Un témoin hors UI extrait de la source exacte démontre que `prewarm` conserve réellement ce mutex pendant `create_traced` ; son assertion de sûreté reste **RED, exit 101**. Ce n’est pas un correctif validé ni une preuve de pile native historique.

La cause de la durée de création **avant** l’arrivée d’Annoter demeure inconnue : environnement/controller WebView2, traitement réentrant ou autre frontière interne non observée. Les reçus existants ne permettent pas de distinguer ces attentes internes. **Pas de patch spéculatif sur les polices, les routes, le reveal ou les permissions.** Le nom de ce rapport ne signifie pas que l’ouverture est réparée.

## Périmètre et identité vérifiés

- Rapport de départ `V3_I04_EDITOR_SELECTION.md`, intégration I04, rapport éditeur I03, sources de création/attribution/readiness/profil et runners exécutés lus avant conclusion. Lecture/parsing hors UI de tous les JSON du runner et des diagnostics retenus, hors caches WebView/temporaires : I03 **265 JSON**, première I04 **168**, reprise I04 **436** ; aucune erreur de parsing. Reçus bruts préservés.
- I04 : `tests/out/v3-integrated-04/cargo-target/release/promptshot.exe`, SHA256 **`3cbfc8a656a2b954fba29348c66138112697ef4e01a79f1337c6deea443a0da2`**, relu ici ; **264/264** entrées du manifeste `source-final.json` correspondent aux sources présentes. La différence test-only as-built/final documentée par l’intégration n’est pas effacée.
- Source exacte `src-tauri/src/editor.rs` : **`247f17f18645925c82df457177e22e8fb6d33be73094c4ebf4fbfce8448a7ab6`** ; c’est celle extraite pour le témoin, pas une reconstruction de mémoire.
- I03 : EXE relu au SHA256 **`293a0caa0406309f533adb714387ae89669cc221a8171480d9bff4e2ec3ddfd1`**. Son manifeste historique reste distinct : les sources actuelles ne sont pas présentées comme celles d’I03.
- Vérification finale : **1 400 fichiers** historiques/sources/EXE sélectionnés dans `preservation-before.json`, **zéro changement**. Ce total porte sur l’inventaire explicitement haché, pas tous les caches du dépôt.
- Aucun lancement de PromptShot, session native UI, interaction desktop, kill, build release/install, modification registre, commit/reset/push, ETAT/DECISIONS. Seuls des programmes de tests console sans GUI ont été exécutés. Aucun fichier produit, pinned/scroll/capture, ancien EXE, preuve ou staging modifié.
- Preuves nouvelles exclusivement : `tests/out/v3-editor-opening-fix/` et ce rapport.

## Comparaison temporelle authentique

Temps QPC ramenés à `webview_create.entered` dans chaque session, et non comparaison de `elapsed_ms` entre requêtes différentes :

| Observation | I03 éditeur réussi | I04 première invocation | I04 reprise |
|---|---:|---:|---:|
| Thread GUI création / Annoter | 3344 / 3344 | 19420 / 19420 | 14308 / 14308 |
| Requête création / Annoter | 4 / 6 | 5 / 6 | 5 / 6 |
| `webview_create.returned` | +729,6282 ms | non observé | non observé |
| `pool.released` après prewarm | +729,6933 ms | non observé | non observé |
| `annotate.ipc_entered` | +1 223,9897 ms | +5 094,4390 ms | +1 881,3885 ms |
| `open.snapshot_returned` | présent, succès | présent, succès | présent, succès |
| Acquisition `pool` par Annoter | présente | non observée après `pool.try_before` | non observée après `pool.try_before` |
| Profil effectif `editor-1` | présent | absent | absent |
| Ready/show | atteints | non observés | non observés |

Les inventaires contiennent respectivement **126 / 102 / 102 phases**, IDs contigus et `lost_before=0` dans tous les reçus disponibles. Cela renforce la localisation ; **cela ne garantit pas une queue terminale complètement publiée avant l’arrêt forcé**. Les stderr primaires conservés sont vides ; aucune pile native historique n’existe dans cette preuve.

La reprise conserve un HWND `PromptShot — éditeur` **722988**, propriétaire PID **24424**, `visible=false`. La création de ce HWND n’atteste ni le controller, ni la navigation, ni les polices. Un `DevToolsActivePort` dans le répertoire EditorWebView n’est qu’un indice de démarrage browser : aucun endpoint éditeur vivant n’a été réattesté dans cette mission.

## Chemin source et hypothèses classées

### 1. Réentrance sur `pool` — mécanisme source démontré, attribution historique fortement étayée

`editor.rs:95` prend le mutex ; `create_traced` est appelé ligne 103 ; le `drop(pool)` arrive seulement ligne 107. `open_traced` tente le même mutex ligne 140. `quick_annotate` est une commande **synchrone** (`quick.rs:380–386`), sans attente frontend de readiness dans cette commande.

Dans les deux I04, Annoter apparaît sur le même thread natif pendant l’intervalle de création non terminé, sous une requête distincte. Le dernier reçu est précisément le `pool.try_before` d’Annoter. Dans I03, la création et la libération précèdent Annoter : le cas réentrant n’est pas rencontré.

Le cache exact lié à `Cargo.lock` confirme le mécanisme possible : **wry 0.57.1**, `src/webview2/mod.rs:377,435`, attend environnement et controller par `webview2_com::wait_with_pump`. **webview2-com 0.38.2**, `src/lib.rs:60–76`, utilise `GetMessageA`/`DispatchMessageA` pendant l’attente. Ce cache a seulement été lu ; extraits et hashes dans `verification.json`. Le pumping explique comment un IPC peut réentrer sur le thread occupé à construire une autre vue.

Le témoin compile le **corps exact de `prewarm`**, avec le vrai `std::sync::Mutex`, une façade AppHandle et un `create_traced` doublé. À la frontière de création, un `try_lock` non bloquant constate `WouldBlock` sur le même thread. Trois tests d’observation/contrats passent : verrou détenu, pool existant évite création, erreur de construction laisse pool vide. Une **assertion de sûreté séparée** exige l’absence de verrou pendant création : **échec attendu 101**, message `source prewarm holds pool across create_traced; same-thread open would block`. Aucun thread volontairement bloqué ou processus à tuer.

**Limite :** ce test ne rejoue pas COM/Tauri ni la pile de l’IPC historique. Il établit une couture dangereuse atteignable ; il ne démontre pas ce qui retardait initialement la construction, ni qu’un simple déplacement du verrou serait une correction complète. Cette dernière modification permettrait notamment une seconde création réentrante et exige un protocole de réservation/attribution testé.

### 2. Création WebView lente/bloquée avant Annoter — non résolue

Les traces ne séparent pas les vraies complétions environnement/controller du runtime. Le hook `profile.on_webview_ready` est ultérieur, pas un callback de complétion COM. BrowserVersionString attesté pour les profils disponibles : **156.0.4314.58** dans I03 et I04. Cela ne prouve pas l’identité de toutes les DLL/politiques/conditions de charge. Les profils sont privés et distincts, les scénarios diffèrent : I03 horizontal avec préchauffage achevé ; I04 zone directe et deux overlays. Pas de bisection causale ni de campagne supplémentaire pour choisir arbitrairement entre ces différences.

### 3. Polices / route / reveal — aucune preuve causale à cette frontière

Le delta I03→I04 change bien `Editor.tsx` et ajoute le chargement explicite des deux faces : `document.fonts.load(...)`, puis attente avec image/info avant première peinture. Ce code ne s’exécute qu’après attribution dans `Editor`, alors que l’`open` observé n’a pas encore acquis `pool`, épinglé la capture ni publié `open.bookkeeping`/`editor-load`. Un font load lent pourrait retarder un éditeur déjà attribué ; il n’explique pas à lui seul cet IPC synchrone arrêté avant attribution.

`route.ts`, `main.tsx`, `assignment.ts`, `openingTrace.ts`, `editor_phase.rs`, `test_webview_profile.rs` et `Cargo.lock` ont des hashes **identiques** entre les manifestes I03/I04. `editor.rs`, `quick.rs`, `lib.rs`, `project.rs`, `Editor.tsx` et CSS diffèrent. Aucun blob Rust I03 complet n’est conservé dans les chemins inspectés : ce rapport ne prétend pas produire leur diff ligne à ligne à partir des seuls hashes. Route rôle `?w=editor` et label natif `editor-1` restent deux contrats différents, correctement distingués. Le `editor_ready`/show se trouve après l’attribution ; déplacer le reveal ou allonger son attente masquerait la frontière au lieu de la corriger.

### 4. Collecteur / banc — défauts historiques confirmés, pas la cause suffisante de la reprise

Le vrai collecteur conservé est exécuté hors UI sur les vrais témoins I03 et I04, sans réécriture. `classify` et la fonction `profiles` effectivement installée admettent I03 `editor-1` ; les mêmes fonctions produisent **pending `None`** pour I04, faute de témoin. Dans le test de `install`, seules identité/liveness HANDLE sont doublées ; EXE/hash et JSON sont réels. Aucun garde n’est élargi.

La première invocation a bien le défaut `select_editor(None)` ; la reprise teste `rows` avant sélection. Les traces natives montrent néanmoins la même fin dans les deux. La panne `Capturer↵` est indépendante et déjà corrigée dans la reprise. La dernière erreur de la reprise vient de `steps.py:41`, avant endpoint éditeur et avant son prédicat de bouton PNG ; **ce n’est donc pas un faux timeout du texte icon-only PNG**.

**Rectification documentaire sans modifier l’ancien rapport :** l’inventaire complet contient **271 audits profils** pour `campaign02`, pas seulement le fichier 0078 cité comme dernier audit dans le rapport initial. Leur ensemble de labels est inchangé : hub, overlay-0, overlay-1, quick. Cette lecture supplémentaire ne transforme pas l’absence de témoin en erreur de classification.

## Pourquoi aucun correctif produit ici

La preuve disponible démontre le verrou conservé et étaye fortement la réentrance, mais pas toute la chaîne de complétion native. Il serait arbitraire de supprimer l’attente fonts, montrer le HWND avant ready, changer les profils, déplacer simplement le lock ou renvoyer succès à une ouverture non effectuée.

La sûreté RED est conservée comme **défaut source non réparé** ; elle n’est pas repeinte en GREEN. Une correction de pool exige de spécifier puis éprouver l’admission d’Annoter pendant construction, le maintien du snapshot/carte, les erreurs de construction et l’unicité de la fenêtre. Aucun de ces contrats n’est implicitement remplacé par un timeout plus long ou une commande qui réussit sans éditeur. **Ouverture I04 toujours non qualifiée.**

## Commandes et résultats frais

Cwd dépôt sauf frontend depuis `app/`. `python` est l’interpréteur console disponible, sans import des runners natifs ; toutes les sorties sont dans la feuille neuve.

| Commande | Résultat réel |
|---|---|
| `python -B app/tests/out/v3-editor-opening-fix/diagnose.py` | **0**, lecture/parsing, identités et timelines |
| `python -B app/tests/out/v3-editor-opening-fix/offline_test.py` final | **0**, **7 PASS** ; première version 6 PASS conservée séparément |
| `python -B app/tests/out/v3-editor-opening-fix/prewarm_probe.py` | wrapper **0** parce que les trois exits attendus sont contrôlés, pas parce que la sûreté passe |
| `rustc --edition=2021 --test .../prewarm-extracted.rs -o .../prewarm-extracted.exe` | **0** |
| Témoin, sélection des trois tests d’observation | **0**, **3 PASS**, assertion de sûreté exclue de cette sélection seulement |
| Témoin `--exact safety_creation_must_not_hold_reentered_pool_mutex --nocapture` | **101**, **1 FAIL**, RED conservé |
| `node.exe node_modules/vitest/vitest.mjs run --no-cache src/editor/EditorOpeningTrace.test.tsx src/editor/EditorFonts.test.tsx src/editor/EditorExport.test.tsx src/editor/openingTrace.test.ts src/route.test.ts` | **0**, **19 PASS / 5 fichiers** |
| `node.exe node_modules/typescript/bin/tsc --noEmit --incremental false` | **0** |
| `python -B app/tests/out/v3-editor-opening-fix/verify.py` | **0**, 1 400 hashes inchangés |

Pas de `cargo check/test` global : aucune source Rust produit modifiée ; témoin Rust autonome réellement compilé/exécuté. La suite Rust globale historique I04 reste rouge selon son rapport, non rejouée ni déclarée corrigée ici. Les tests frontend verts ne qualifient ni WebView2 ni l’ouverture physique. Les gestes flèche/calques/marge/fonts/export/projet non atteints restent **NON VÉRIFIÉS**, pas des défauts établis.

## Handoff — prochain test unique

**Ne pas relancer le runner I04.** Prochain test ciblé hors UI : exercer les fonctions natives réelles d’admission/attribution autour d’un builder qui réentre synchroniquement dans Annoter, avec snapshot conservé, résultat de construction différé puis succès/refus. Exiger absence de lock retenu pendant pumping, aucune seconde création, une seule attribution/reply cohérente et aucune carte retirée sur refus. Ce test devra être RED sur le chemin actuel avant toute correction minimale. Le témoin présent fournit le point d’entrée et le hash, pas ce contrat complet.

Pour attribuer définitivement l’attente historique, il manque une pile du thread GUI et/ou de vraies frontières environnement/controller au moment du blocage, liées à la même génération. Toute future qualification native restera une **nouvelle autorisation distincte**, candidat/source figés et un seul essai diagnostic, pas une troisième campagne aveugle de gestes.
