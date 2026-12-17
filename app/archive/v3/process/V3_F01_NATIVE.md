# F01-N — recette native du candidat figé

## Verdict

Tranche prioritaire PROUVÉE avec une source synthétique injectée par la voie de test V2 existante : EXE réellement exécuté → carte Quick réelle → bouton React Épingler réel / IPC Tauri réel → HWND distinct visible et topmost → bouton Fermer réel → HWND détruit, carte conservée. Deux flottantes simultanées, conservation des originaux après fermeture de la carte Quick et fermeture indépendante également PASS.

Recette PARTIELLE, pas de qualification complète F01/V3. Acquisition physique de l’écran, éviction par dépassement de rétention, éditeur synthétique modifié, Alt+F4 et évolution mémoire après cycles NON VÉRIFIÉS. Aucun défaut produit établi par ces essais. Deux sessions privées terminées ; aucun troisième lancement.

## Candidat et périmètre

EXE : C:/Users/<utilisateur>/Documents/PromptShot/app/tests/out/v3-f01-review/cargo-target/release/promptshot.exe
SHA256 avant chacun des lancements, puis après cleanup et analyse : 84e515e98906f3de77f2bef9a888f1721eb59897d469a867142d3e30803843d0
Identifier : dev.promptshot.qa.v3.f01.review.7795726ca6d647719e83d40368b21efd

GOAL_V3.md et V3_F01_REVUE.md lus dans app/ ; candidate.json et lanceur V2 intégralement lus avant emploi. Skills desktop-app-development et computer-use lus. Pas de build, modification source produit, reprise des modifications F02, édition ETAT/DECISIONS, commit, délégation ou installation. Les métadonnées candidate.application_launched=false reproduites dans les JSON sont HISTORIQUES (construction F01-R), pas l’état de cette recette : campaign_started=true et custody-primary prouvent les lancements présents.

Preuves : app/tests/out/v3-f01-native/ ; première session à sa racine, seconde dans attempt02/. Le runner conserve ses versions exécutées, non réécrites après campagne. Un premier fichier renderer.mjs a été créé par erreur sous tests/out/v3-f01-native/ à la racine du projet puis déplacé avant toute exécution sous app/tests/out/v3-f01-native/ ; aucune donnée produit à cet emplacement initial. Aucun helper V2 modifié.

## Commandes effectivement exécutées

Interpréteur : C:/Users/<utilisateur>/AppData/Local/Programs/Python/Python312/python.exe
Depuis tout répertoire, arguments absolus :

1. python.exe C:/Users/<utilisateur>/Documents/PromptShot/app/tests/out/v3-f01-native/run.py --offline
2. python.exe C:/Users/<utilisateur>/Documents/PromptShot/app/tests/out/v3-f01-native/run.py --native
3. python.exe C:/Users/<utilisateur>/Documents/PromptShot/app/tests/out/v3-f01-native/prepare_retry.py
4. python.exe C:/Users/<utilisateur>/Documents/PromptShot/app/tests/out/v3-f01-native/attempt02/run.py --offline
5. python.exe C:/Users/<utilisateur>/Documents/PromptShot/app/tests/out/v3-f01-native/attempt02/run.py --native
6. python.exe C:/Users/<utilisateur>/Documents/PromptShot/app/tests/out/v3-f01-native/analyze.py

Les deux prévols retournent OFFLINE PASS (imports réels exacts, syntaxe Python/Node, hash EXE). Ils ne constituent pas une qualification exhaustive du runner. Les runners native capturent leurs exceptions et retournent 0 même en recette partielle : lire native-result.json, ne PAS déduire PASS du code de sortie.

Adaptation locale : import des fonctions du lanceur app/tests/out/v2-final-short-checks/native.py ; lancement CREATE_SUSPENDED, affectation au Job privé avant reprise, HANDLE original et identité PID/FILETIME/image retenus. renderer.mjs local réutilise cdp.mjs inchangé et sélectionne par vraie identité Tauri (nécessaire pour pinned-N, rôle URL pinned). CDP opt-in local avec port éphémère ; endpoint joint au témoin COM Quick, BrowserProcessId, socket loopback LISTEN et appartenance au Job.

## Isolement observé

Chaque session reçoit une trace neuve existante PROMPTSHOT_TEST_OUT et un PROMPTSHOT_CONFIG_DIR privé, quickAccessSeconds=0, raccourci privé Ctrl+Alt+Shift+F24 et launchAtStartup=false. Aucun lancement sans ces redirections. La seconde trace est attempt02/primary-trace ; configuration attempt02/primary-config/settings.json. L’émetteur synthétique a ses propres sender-trace et sender-config neufs, puisqu’il passe lui aussi par prepare avant transfert singleton.

PASS historique privé : témoin actor-witness/history-root.json, source retained_store_root_handle, PID 32760, observed_root sous attempt02/primary-trace/history-data/history-v1, file_index non nul. PASS profil Quick : observation COM UserDataFolder sous attempt02/primary-trace/webview-data, browser PID 3920. Les témoins hub, overlay-0, overlay-1 et editor-1 sont conservés ; editor-1 est préchauffé, NON une preuve d’un document édité. Son UDF effectif est webview-data/EditorWebView.

Flottantes : pinned-1/2/3 publient bien UNKNOWN_LABEL / stage classification / group unknown sans observation COM. Cette limite connue n’a bloqué ni Épingler ni la recette. Les vrais renderers pinned sont accessibles par le même endpoint appartenant au browser privé attesté de Quick ; cela corrobore leur rattachement à ce navigateur privé. Mais aucun UserDataFolder COM propre à chaque pinned n’est publié : cette preuve individuelle reste NON VÉRIFIÉE, pas de faux PASS et aucun patch/rebuild du témoin.

## Parcours et preuves

PASS — Source synthétique vers carte Quick.
La seconde session lance d’abord l’instance sans argument puis un émetteur possédé --test-image-4k. Le callback singleton existant crée la grille 3840×2160 et appelle Quick::push ; fixture.json annonce synthetic_coordinate_grid et 7 266 702 octets PNG. Carte réelle id=1, miniature décodée 672×378, bouton Épingler actif, aucune alerte DOM. Preuve PASS-synthetic-quick.json. Ceci n’est PAS une capture physique de mire affichée ni une validation du moteur capture écran.

PASS — Épingler et Fermer prioritaires.
Activation du vrai button[aria-label="Épingler"] via HTMLElement.click dans le renderer Quick, donc vrai handler React et vrai IPC ; pas d’appel direct quick_pin, pas de mocks. HWND 4393548 visible, PID 32760, WS_EX_TOPMOST réellement lu. Image WebView complete=true, naturalWidth=3840, naturalHeight=2160, aucune alerte. Quick garde sa carte après succès. Activation du vrai bouton Fermer de pinned-1, puis IsWindow(HWND)=false et carte Quick toujours présente. Preuves PASS-pin-topmost-card-retained.json et PASS-close-only-pin-card-retained.json, probes bruts associés. Activation DOM réelle, mais pas un clic souris SendInput : hit-test physique, survol et double-clic ne sont pas qualifiés.

PASS — Originaux détenus et décodés.
Octets data:image/png réellement reçus et affichés par chaque renderer pinned conservés en pinned-1-original.png, pinned-2-original.png et pinned-3-original.png. Même SHA256 : d0175fd62ee447289da89dd643f2ffe965f4e00b05d5327ca836fb7bf04191f9. Décodage WebView observé et décodage Pillow indépendant. analyze.py compare TOUS les octets RGBA des trois PNG à une oracle NumPy indépendante de coordonnées ; égalité intégrale vraie, pas seulement les quatre points de la première vérification. L’original encodé initial de Quick n’a pas été extrait séparément : égalité binaire Quick→pinned NON VÉRIFIÉE ; égalité pixels à la mire et stabilité binaire entre flottantes prouvées. Fixture opaque uniquement, alpha/transparence non qualifiés. Pas de capture visuelle du renderer ni de comparaison des pixels finaux composités Windows.

PASS — Deux fenêtres indépendantes.
Après fermeture de pinned-1, deux nouvelles activations créent pinned-2 et pinned-3, HWND 8260298 et 4131666 simultanément visibles/topmost. Originaux identiques. Preuve PASS-two-independent.json. L’ordre d’énumération HWND n’est pas utilisé pour inventer une correspondance label.

PASS — Survie après fermeture Quick.
Vrai Fermer de la carte Quick ; nombre de cartes DOM=0. Les deux images pinned restent décodées et leurs octets restent identiques. Preuve PASS-survives-quick-close.json. Cela prouve fermeture/retrait de la carte active, PAS éviction de la réserve récente au-delà de sa rétention.

PASS — Fermer une seule flottante.
Fermer du renderer pinned-2 détruit son HWND 8260298 ; pinned-3 reste seule, HWND 4131666, visible/topmost, original inchangé. Preuve PASS-close-one-preserves-other.json.

NON VÉRIFIÉ — Alt+F4.
Avant SendInput, SetForegroundWindow puis vérification GetForegroundWindow()==HWND attendu échoue. Aucune touche Alt+F4 n’a été envoyée. Classification PANNE/LIMITE DU BANC à la garde de premier plan ; cause Windows exacte INCONNUE (la valeur de retour et le HWND obtenu n’ont pas été consignés). Ce n’est pas un échec de traitement Alt+F4 par le produit. Pas de contournement, d’AttachThreadInput ou de frappe sur une fenêtre étrangère. Traceback à attempt02/run.py:92 ; failure.json et precleanup-windows.json conservés.

NON VÉRIFIÉ — Éditeur SYNTH modifié préservé ; aucune annotation ni document non enregistré créé dans cette recette. Le profil editor-1 préchauffé ne suffit pas.
NON VÉRIFIÉ — Éviction de la carte par nouvelle pile ; glisser, DPI/déplacement multi-écrans, double-clic concurrent, opacité et clic traversant.
NON VÉRIFIÉ — Refus OS build/show/destroy/close et rendu d’erreurs injectées. Aucun nouvel injecteur de panne. Aucune alerte observée sur les vues lues ne prouve pas ces branches d’erreur.

## Temps et mémoire

Source Quick disponible 3,217 s après début de la seconde campagne (inclut démarrage et émetteur). Première activation Épingler jusqu’à image contrôlée et carte conservée : 2,094 s. Mesure diagnostique incluant transports CDP, lecture base64 et décodage Pillow ; PAS une latence utilisateur précise ou un budget production.

Échantillon avant première flottante : Working Set agrégé 1 008 893 952 octets, soit 962,15625 MiB ; 15 processus échantillonnés, 15 membres Job, génération et appartenance vérifiées. Private commit agrégé 430 845 952 octets : métrique distincte, pas private working set. C’est un état après injection 4K et préchauffage éditeur, PAS un idle vierge. Instrumentation CDP active. memory-before-pin.json conserve chaque processus. Pas de mesure après fermeture complète ni tendance multi-cycle : mémoire raisonnable, récupération et absence de fuite NON VÉRIFIÉES ; aucun seuil inventé. Ne pas présenter ce niveau comme une réussite de performance.

## Échecs et arrêt borné

Essai 1 : EXE PID 29456, historique et profil privés attestés, mais aucune mire. Erreur du runner confirmée en lecture : test_fixture::inject_if_requested est appelé dans le callback SECOND lancement singleton, pas au setup initial. Le passage --test-image-4k au lancement primaire ne pouvait pas remplir Quick. Classification PANNE DU BANC, pas bug produit. Session close et preuves inchangées.

Essai 2 : correction locale de cette seule préparation, tranche prioritaire et indépendance effectivement atteintes. Arrêt à la garde de premier plan précédant Alt+F4. Aucun troisième lancement pour chercher un résultat vert ; preuves secondaires non atteintes laissées explicites. Pas de réouverture de la qualification globale V2 ni d’infrastructure nouvelle.

## Cleanup et vérification finale

Pour chacune des deux sessions : fermeture forcée uniquement du Job possédé par HANDLE, attente du HANDLE primaire original, Job actif=0 et aucun HWND du PID primaire après terminaison. Seconde session : l’émetteur a été attendu par son HANDLE original, son Job arrêté et fermé avant la suite. Aucun taskkill par nom, arrêt de l’app personnelle, modification registre/install/topologie ni fixture personnelle.

La dernière flottante est éliminée par cleanup Job, PAS par Alt+F4 réussi. Quit naturel NON VÉRIFIÉ. Lecture finale indépendante psutil dans analyze.py : aucun processus dont l’image est le candidat exact ; hash EXE toujours identique. Stderr redirigé primaire essai1, primaire essai2 et sender : 0 octet chacun. Les flux et fenêtres orphelines du Job ne restent pas ouverts ; cela ne qualifie pas la libération mémoire naturelle de Destroyed. La recette n’a pas déplacé le curseur ; SetForegroundWindow tenté une seule fois sur un HWND possédé, restauration du focus antérieur non attestée.

Synthèse vérifiable sans base64 volumineux : tests/out/v3-f01-native/attempt02/summary.json. Preuves brutes : native-result.json, probe-*.json / .js, all-profile-witnesses.json, checkpoint-* et PNG originaux. Aucun nettoyage des preuves ni réécriture des résultats historiques.
