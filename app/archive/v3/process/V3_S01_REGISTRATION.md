# S01 — raccordement exact pour l'intégrateur

## Changement de dispatch seulement, après coordination avec F03

Lecture S01-R : app/src-tauri/src/lib.rs déclare déjà `mod capture;` (:14), gère déjà `capture::CaptureState::default()` (:72) et possède un unique `.invoke_handler(tauri::generate_handler![` (:122). Les quatre handlers scroll y sont absents. Ne pas remplacer ce fichier ni rétablir une copie antérieure : F03 y travaille, ainsi que sur pinned/tray.

Dans la liste EXISTANTE, immédiatement après `capture::all_in_one_ocr_capabilities,`, insérer exactement :

    capture::scroll_start,
    capture::scroll_step,
    capture::scroll_stop,
    capture::scroll_cancel,

Conserver toutes les autres entrées F03/V2. Aucun import supplémentaire, nouveau `.manage`, plugin, dépendance Cargo ni `mod scroll_*` à la racine n'est nécessaire. Ne pas enregistrer scroll_capture::start directement : c'est un helper privé. Ne pas rendre les quatre commandes async ni les déplacer sur spawn_blocking : elles vérifient le thread GUI ; seuls registration/encodage tournent déjà sur worker.

## Contrats exacts existants

Définitions dans app/src-tauri/src/capture.rs:392-407 :

    #[tauri::command]
    pub fn scroll_start(app: AppHandle, window: tauri::WebviewWindow,
        session_id: String, index: usize, rect: Rect) -> Result<(), String>
    #[tauri::command]
    pub fn scroll_step(app: AppHandle, window: tauri::WebviewWindow,
        session_id: String) -> Result<(), String>
    #[tauri::command]
    pub fn scroll_stop(app: AppHandle, window: tauri::WebviewWindow,
        session_id: String) -> Result<(), String>
    #[tauri::command]
    pub fn scroll_cancel(app: AppHandle, window: tauri::WebviewWindow,
        session_id: String) -> Result<(), String>

`app` et `window` sont injectés par Tauri, jamais acceptés comme identité fournie par le JS. Rect = `{x:i32,y:i32,w:i32,h:i32}` physique absolu. API JS déjà câblée dans src/capture/api.ts:7-10 :

    invoke<void>('scroll_start', {sessionId, index, rect})
    invoke<void>('scroll_step', {sessionId})
    invoke<void>('scroll_stop', {sessionId})
    invoke<void>('scroll_cancel', {sessionId})

sessionId est une CHAÎNE issue de capture-start, pas un nombre ni un nouvel ID inventé. Start exige l'overlay de l'index et une sélection All-In-One de même génération. Les trois autres commandes exigent le même caller et le même ID. Leur retour Ok signifie admission/commande traitée, pas livraison de pixels ni succès final : scroll-progress annonce first/moved/no_motion/error ; scroll-started porte sessionId+initiator ; scroll-ended porte sessionId. Le résultat final transite par Quick existant.

## Dépendances réelles à conserver

- capture.rs:8-12 inclut déjà scroll_stitch.rs, scroll_session.rs, scroll_codec.rs, scroll_gdi.rs, scroll_capture.rs en sous-modules via #[path]. CaptureState possède gui_thread et scroll ; begin initialise gui_thread. Pas de ScrollState supplémentaire à enregistrer.
- GDI : windows-sys 0.59 avec Win32_Foundation et Win32_Graphics_Gdi, déjà présents dans Cargo.toml. Codec : png 0.17 déjà présent. Workers : std::thread::Builder ; événement/retour GUI : tauri::Emitter/Manager/run_on_main_thread, sans nouveau plugin.
- S'appuie sur screen::{Monitor,monitors,hide}, frozen::close_all et capture::end_session ; conserver leur thread GUI.
- Livraison : quick::push_encoded_with_presentation existant, puis history_adapter et éditeur existants. Aucune modification Quick/pinned/tray pour enregistrer S01.
- Historique déjà adapté : Mode::Scroll/parse ; mapping history_adapter ; allowlists add/read de history_store ; filtre History.tsx. Aucun nouveau format de record ni migration. HistoryState est initialisé par le setup actuel : ne pas ajouter un deuxième acteur.
- Overlay.tsx, AllInOneHud.tsx, ScrollCapture.tsx et capture/api.ts contiennent déjà le raccordement React. Pas de nouvelle route/fenêtre scroll : c'est l'overlay réutilisé et redimensionné hors contenu.
- capabilities/default.json contient déjà windows=["*"] et core/event ; aucune permission de plugin nouvelle nécessaire pour ces commandes applicatives. Ne pas élargir les droits pour compenser un défaut de dispatch.

## Validation source directement exécutable après l'insertion

Commandes depuis C:/Users/<utilisateur>/Documents/PromptShot/app, dépendances locales seulement. NON exécutées par S01-R. Utiliser une feuille NOUVELLE ; si ce nom existe déjà, en choisir une autre plutôt que réécrire les preuves. Les commandes ci-dessous utilisent bash du poste. Elles ne lancent aucune UI et ne construisent aucun candidat.

    mkdir -p tests/out/v3-s01-registration-01
    node node_modules/typescript/bin/tsc --noEmit > tests/out/v3-s01-registration-01/tsc.txt 2>&1
    printf 'tsc_exit=%s\n' "$?" > tests/out/v3-s01-registration-01/tsc-exit.txt
    node node_modules/vitest/vitest.mjs run src/capture src/history/History.test.tsx > tests/out/v3-s01-registration-01/frontend.txt 2>&1
    printf 'vitest_exit=%s\n' "$?" > tests/out/v3-s01-registration-01/frontend-exit.txt
    cargo check --manifest-path src-tauri/Cargo.toml --offline --locked --target-dir tests/out/v3-s01-registration-01/product-check-target > tests/out/v3-s01-registration-01/cargo-check.txt 2>&1
    printf 'cargo_check_exit=%s\n' "$?" > tests/out/v3-s01-registration-01/cargo-check-exit.txt

Lire CHAQUE code et journal ; un échec ne doit pas être masqué par le printf ou par la réussite d'une commande suivante. Cargo check doit compiler le vrai lib.rs AVEC run/Builder/generate_handler. C'est la validation qui manque au témoin typecheck-root.rs historique, lequel retranche précisément run(). Elle ne remplace toujours pas un build Tauri ni une recette native.

Pour les modules sans bureau, les tests existants peuvent être rejoués dans la feuille neuve :

    rustc --edition=2021 --test tests/v3-scroll-spike/session_tests.rs -o tests/out/v3-s01-registration-01/session-tests.exe
    tests/out/v3-s01-registration-01/session-tests.exe
    rustc --edition=2021 --test tests/v3-scroll-spike/core_tests.rs -o tests/out/v3-s01-registration-01/stitch-tests.exe
    tests/out/v3-s01-registration-01/stitch-tests.exe
    cargo test --manifest-path tests/v3-s01-harness/Cargo.toml --offline --locked --target-dir tests/out/v3-s01-registration-01/module-target -- --skip retained_gdi_views_pass_product_session_and_final_codec_without_offsets

Le skip du test retained est intentionnel : son écriture PNG est codée en dur vers l'ancienne preuve v3-s01-integration. Ne pas rejouer ce test complet tant que son output n'a pas été rendu explicitement neuf par son propriétaire. Les trois autres tests du harness ne capturent pas le bureau.

Le fichier tests/v3-s01-harness/source.test.ts contient deux contrôles textuels hors de l'include actuel de vite.config.ts (`src/**/*.test.ts[x]`). Ne pas annoncer son exécution avec la commande frontend ci-dessus. Pour le réexécuter sans déplacer les sources, l'intégrateur peut créer dans la feuille neuve une config Vitest dédiée contenant exactement :

    export default { test: { include: ['tests/v3-s01-harness/source.test.ts'] } };

Puis exécuter `node node_modules/vitest/vitest.mjs run --config tests/out/v3-s01-registration-01/source.config.mjs` après avoir enregistré ce contenu sous ce nom. Ce sont des tests de tokens source, pas une preuve de transaction historique ni de cancellation native.

Ne pas lancer npm test/npm run build dans une validation strictement sans modification DS : pretest/prebuild déclenchent sync-ds. Ne pas relancer tests/v3-s01-harness/typecheck.mjs tel quel : il réécrit l'ancienne feuille et ne teste pas le générateur. Aucun `invoke` runtime de scroll avant insertion et cargo check réel.

## Gate utilisateur suivante, distincte et à autoriser

Après traitement de la réserve de revue et validation source, un futur candidat Tauri privé devra démontrer un chemin court : SYNTH intérieure → deux vues acquises avec défilement MANUEL → un seul résultat exact Quick → Annoter ; Annuler en registration/encodage sans nouvelle entrée ; ambiguïté après mouvement sans publication ; HUD natif réellement hors zone ; restauration de la taille overlay à la capture suivante ; historique scroll enregistré, relu et restauré. Cette fiche n'autorise ni UI native, ni installation, ni modification de lib pendant F03. Pas d'audit général V2 ni de scellement demandé.
