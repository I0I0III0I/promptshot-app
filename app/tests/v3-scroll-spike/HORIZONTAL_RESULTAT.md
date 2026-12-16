# H01 — callback HWHEEL réparé ; preuve d'assemblage horizontal NON ACQUISE

## Verdict

Réception et application différée d'un vrai WM_MOUSEHWHEEL : PASS sur diagnostic court sans capture, exit 0. Campagne horizontale nominale unique : FAIL du banc à la comparaison de la frame initiale, exit 1, avant toute injection HWHEEL du runner et avant invocation du stitcher. Nouvelle anomalie => arrêt natif sans deuxième campagne, ni cascade. Ce n'est ni un BUG PRODUIT démontré, ni un non-support universel de Windows. Aucune affirmation d'intégration dans l'application.

Les chemins de cette mission sont relatifs à C:/Users/<utilisateur>/Documents/PromptShot/app : GOAL_V3.md et le banc demandé sont dans app/, non à la racine mère. GOAL_V3.md et CONTENU_RESULTAT.md lus. Verticale acquise non rejouée ; anciens rapports/preuves, ETAT et DECISIONS non modifiés. Aucun autre modèle, délégation, install, registre, topologie, commit/reset/push, ni lancement produit.

## Cause et frontière native / GIL

Le stderr horizontal historique réellement lu est tests/out/v3-scroll-content/horizontal-01/target.stderr.txt : fatal PyEval_RestoreThread, thread state NULL / GIL released ; pile tkinter.mainloop, target.py ligne 55. L'ancien target.py archivé appelle move() directement depuis le ctypes WINFUNCTYPE WNDPROC sur WM_MOUSEHWHEEL. move() entre dans Tk via xview_scroll et after_idle. Il réentre donc dans Tk depuis une frontière de callback natif appelée par le dispatcher Tcl, hors du contexte normal d'une commande Python enregistrée par tkinter.

L'hypothèse technique précise est un déséquilibre du contexte de thread state/GIL lors de cette réentrée _tkinter/Tcl : le fait que ctypes acquiert le GIL pour entrer en Python ne reconstitue pas nécessairement le contexte de rappel Tcl attendu par _tkinter. Le mécanisme C exact n'est PAS démontré par une pile native ; ni symboles natifs ni source _tkinter instrumentée ici. Ne pas transformer cette hypothèse en diagnostic C prouvé. En particulier, « mauvais thread OS » n'est pas une explication démontrée : le diagnostic corrigé constate le MÊME thread natif 1484 à la réception, au GUI et à l'application. La séparation du contexte de rappel, pas un changement arbitraire de thread, est la correction.

Correction limitée à la fixture target.py :

- WNDPROC reçoit toujours le vrai message 0x020e, extrait son delta signé et enfile uniquement des valeurs Python (delta, HWND, horodatage, thread). Aucun appel Tk, y compris after/after_idle, dans cette branche native.
- Un root.after(10, drain_horizontal) installé depuis le contexte GUI normal vide la file et applique xview_scroll, puis publie l'état existant. Assertion du thread GUI à l'application.
- Callback sous try/except BaseException ; erreurs mises en file, retour entier, aucune exception Python volontairement propagée à travers FFI. Ce garde n'est pas une promesse de récupération d'une erreur fatale C.
- Conservation des callbacks pendant leur durée de vie ; restauration des WNDPROC originaux avant destruction de la fenêtre possédée.
- Événements publiés avec message natif, delta, HWND de réception, threads et offsets avant/après.

Le forward des autres messages vers CallWindowProcW est conservé. La chaîne complète GIL/Tcl de ce forward n'est pas certifiée. Pas de reproduction additionnelle du crash historique : comparaison avec preuve historique, puis un diagnostic corrigé. Aucun changement GDI, stitcher ou produit.

probe.py : seul élargissement borné du dossier de preuves vers tests/out/v3-horizontal-01 pour --content horizontal, et conservation des frames RGB/PNG AVANT assertions de stabilité/état/oracle. Les métriques de stabilité sont prises avant l'écriture du PNG. Pas de nouveau framework ou infrastructure de sécurité.

## Définition avant acquisition

tests/out/v3-horizontal-01/DEFINITION_AVANT_EXECUTION.md a été écrit avant diagnostic et campagne. Canvas intérieur entier 640×480 à (32,32), parent 704×544, fond #404040, contenu 1800×480 ; aucune tolérance ni masque.

Vérification physique atteinte en campagne nominale par GetClientRect + ClientToScreen, DPI-awareness per-monitor v2 : parent [88,111,704,544], canvas [120,143,640,480], marges [32,32,32,32]. Activation SetForegroundWindow a retourné false ; clic autorisé seulement après identité et hit-test possédés ; garde foreground ensuite passée. Acquisition limitée au rectangle physique entier de cette cible synthétique.

## Exécutions réelles

Interpréteur : C:/Users/<utilisateur>/AppData/Local/Programs/Python/Python312/python.exe. Cwd : C:/Users/<utilisateur>/Documents/PromptShot/app.

Diagnostic (une tentative, sans capture ni stitcher) :

    C:/Users/<utilisateur>/AppData/Local/Programs/Python/Python312/python.exe -B tests/v3-scroll-spike/diagnose_horizontal.py

Exit 0. Preuves callback-diagnostic/report.json et state-000001.json. PID 12704, HWND racine 527596, canvas 462068. SendInput MOUSEEVENTF_HWHEEL 0x1000, delta +120, retour 1. Un événement WM_MOUSEHWHEEL / message 526 (0x020e), reçu sur canvas 462068 ; offset Tk réel 0 -> 240. Thread réception = GUI = application = 1484. Événement explicitement « native callback queue -> Tk after ». Aucun WHEEL vertical substitué dans ce diagnostic.

Campagne nominale (UNE, pas de relance) :

    C:/Users/<utilisateur>/AppData/Local/Programs/Python/Python312/python.exe -B tests/v3-scroll-spike/probe.py --armed --content --axis horizontal --out tests/out/v3-horizontal-01/nominal --timeout-s 60 --max-steps 12

Exit 1. PID 8440, HWND racine 2885642. Assertion « initial acquisition is not exact synthetic viewport ». Une frame physique frame-00.rgb et frame-00.png 640×480 conservée AVANT assertion ; oracle indépendant 1800×480 conservé. Comparaison intégrale à l'offset initial publié 0 : 307200 pixels comparés, 307200 différents. Aucun pas de campagne, aucune injection HWHEEL du runner, aucun stitch_command, aucun result.rgb/PNG et aucune mesure de stitching ou d'encodage de résultat.

## Nouvelle anomalie : entrées concurrentes observées, non attribuées

La relecture hors écran a découvert dans les cinq états nominaux : état initial offset 0 / aucun événement, puis QUATRE événements WM_MOUSEWHEEL verticaux +120, offset final réel 960. Le runner n'en injecte aucun avant son assertion initiale ; leur producteur n'est pas identifié. Le cleanup observe aussi un déplacement concurrent du curseur. Ne pas attribuer ces entrées à I0I0III0I ou à un autre processus sans preuve.

Limitation préexistante de fixture explicitée : canvas.bind('<MouseWheel>', ...) reste actif même pour axis horizontal ; move() applique alors xview_scroll. Ces quatre WHEEL ont donc fait défiler horizontalement la cible. Ce n'est PAS une preuve HWHEEL et aucune substitution n'est acceptée comme telle. Cette liaison héritée n'a pas été corrigée après l'anomalie : arrêt demandé, pas de deuxième patch/campagne en cascade.

Relecture intégrale de frame-00 contre tous les offsets horizontaux admissibles 0..1160 : égalité de TOUS les octets uniquement à l'offset 480. Il s'agit d'un constat forensique hors écran, PAS d'un réalignement de la campagne : le FAIL à offset initial 0 est conservé, aucun offset oracle n'a été transmis au stitcher et aucune image corrigée n'a remplacé la frame. La cible avait donc effectivement bougé entre readiness et acquisition ; le défaut initial n'établit pas une corruption GDI. L'ordre fin entre capture, publication et les quatre inputs n'est pas instrumenté. La totalité de cette frame est synthétique et correspond à l'oracle, sans contenu étranger.

Campagne totale réelle 7723,7768 ms, lancement/nettoyage compris ; pas une latence produit ou un temps valide de défilement HWHEEL. Mémoire NON MESURÉE. Comparaison complète de séquence HWHEEL et résultat final NON ATTEINTE. La réussite du diagnostic callback ne suffit pas à déclarer PASS horizontal physique/assemblage.

## CLI et invariants

Même CLI final prévu par probe.py : tests/out/v3-scroll-spike/stitch-cli-final.exe ; entrée axe, dimensions et seuls chemins RGB, jamais offsets oracle. Son invocation n'a pas été atteinte et aucun exit CLI ne peut être inventé.

SHA256 CLI réel relu : 6ef6902b61a8dcedc51e442945c2562db85d3b397488cd0583fe6a75fbb95681.
SHA256 noyau scroll_stitch.rs réel relu : 7d20c66b14a3cd7cde41e1c7b4d71a1fdd04e116988fd03721e45c50cff4ee94.
Ils sont égaux aux empreintes historiques. Sources exactes target/probe/protocole/CLI Rust/noyau archivées dans nominal/ avant lancement. Aucune écriture produit par cette mission.

## Cleanup et vérification hors écran

Deux sorties cibles normales 0 ; topmost initial restauré true dans chaque stderr ; sortie processus possédés et Job vide vérifiés, aucune fenêtre visible restante, aucun cleanup_error. Diagnostic : curseur restauré true. Nominal : « NOT MOVED: concurrent cursor change » ; le runner a correctement évité d'écraser une nouvelle position du curseur, restauration NON affirmée. Aucune application personnelle arrêtée, seuls les processus possédés nettoyés.

    C:/Users/<utilisateur>/AppData/Local/Programs/Python/Python312/python.exe -B tests/v3-scroll-spike/analyze_horizontal.py

Première relecture exit 1 sur une attente trop forte « aucun événement nominal » : elle a révélé les quatre WHEEL concurrents. Script de relecture corrigé pour décrire les faits, sans modification des preuves ; seconde relecture exit 0. Ce sont des lectures hors écran, pas des tentatives natives supplémentaires. readback.json recompte une frame, cinq états et quatre événements nominaux uniques, compare intégralement RGB/PNG/oracle, établit l'offset forensique 480, vérifie absence de résultat/CLI atteint, cleanup, topmost et empreintes/sources. Son PASS signifie cohérence des preuves conservées, PAS PASS horizontal.

Une commande initiale combinant git status et python -c a été refusée par le garde avant exécution ; git status a ensuite été lu seul. Aucune configuration de sécurité changée.

## Livraison et limite de relais

Fichiers modifiés : tests/v3-scroll-spike/target.py et probe.py. Ajouts : diagnose_horizontal.py, analyze_horizontal.py, présent rapport ; nouvelles preuves exclusivement tests/out/v3-horizontal-01/.

Pas de contrat d'extension produit validé par H01 : la condition PASS horizontal intégral n'est pas satisfaite. Le diagnostic borne seulement la réparation de réception HWHEEL de cette fixture. Une éventuelle mission ultérieure devrait décider séparément comment exclure la liaison WHEEL verticale pour la cible horizontale et obtenir un créneau sans entrées concurrentes ; aucune nouvelle infrastructure ni relance native engagée ici. Autres cibles, sessions produit, annulation UI, mémoire et généralisation Windows restent non vérifiés. La preuve verticale antérieure demeure acquise indépendamment.
