# S01-P — contenu intérieur : verticale PASS réel ; horizontale arrêtée sur crash cible

## Verdict et périmètre

Une campagne verticale puis une horizontale, sans nouvelle tentative après anomalie. La verticale prouve l'acquisition physique puis l'assemblage exact du contenu défilant intérieur. L'horizontale n'est PAS qualifiée : erreur fatale de la cible Python/Tk lors du premier HWHEEL, avant invocation du moteur. Classification : PANNE DU BANC / cible synthétique native ; aucun BUG de scroll_stitch démontré, aucune incapacité générale de HWHEEL Windows démontrée. Le statut brut FAIL horizontal du runner n'est pas un verdict moteur.

La cause des 36 divergences historiques reste INCONNUE. Ni arrondis ni composition de coins prouvés. Anciens rapports et campagnes non retouchés. Aucun masque, tolérance ou recadrage correctif ; aucune seconde campagne par axe. Pas de build produit, installation, modification noyau/V2/F02, réglage système, délégation ou autre modèle.

## Géométrie fixée avant exécution

Définition consignée avant lancement dans `tests/out/v3-scroll-content/DEFINITION_AVANT_EXECUTION.md` : option `target.py --content`, fenêtre client 704×544, fond uni #404040, canvas 640×480 à (32,32). Marge raisonnable de 32 pixels de chaque côté, séparant le contenu de tous les bords de la fenêtre. Ce n'est pas un masque d'écarts : le viewport et tous ses pixels sont définis avant acquisition.

Les deux campagnes ont vérifié, avec GetClientRect + ClientToScreen en DPI-awareness per-monitor v2 :

- Client parent physique [88,111,704,544].
- Client canvas physique [120,143,640,480], égal au rectangle Tk publié.
- Marges gauche/haut/droite/bas [32,32,32,32].

Contenu vertical 640×1800 ; horizontal 1800×480. Source : motif synthétique existant capture_harness.pattern ; oracle indépendant conservé dans chaque campagne. Sources runner/cible/protocole/CLI et source noyau archivées avant lancement de la cible dans chaque feuille, pas copie des anciennes campagnes.

## Exécutions

Cwd : `C:/Users/<utilisateur>/Documents/PromptShot/app` ; Python : `C:/Users/<utilisateur>/AppData/Local/Programs/Python/Python312/python.exe`.

    python.exe -B tests/v3-scroll-spike/probe.py --armed --content --axis vertical --out tests/out/v3-scroll-content/vertical-01 --timeout-s 60 --max-steps 12
    python.exe -B tests/v3-scroll-spike/probe.py --armed --content --axis horizontal --out tests/out/v3-scroll-content/horizontal-01 --timeout-s 60 --max-steps 12

Codes réels : verticale 0, horizontale 1. Horizontale lancée uniquement après vérification du PASS vertical, du curseur restauré, de la cible sortie/Job vide et du topmost restauré. Une commande intermédiaire de vérification par Python -c a été refusée par le garde du terminal, sans exécution ; lecture directe du journal utilisée à la place. Aucune configuration de sécurité modifiée.

Activation/readiness/publication immutable/capture physique GDI/SendInput/CLI final/cleanup réutilisés. SetForegroundWindow a renvoyé faux dans les deux cas ; clic possédé après identité et hit-tests, puis garde foreground réussie. Aucun input dirigé vers une application étrangère.

## Verticale : frames et résultat CLI réels

Cible PID 24872, HWND racine 790144 ; identité avec génération et exécutable dans report.json. Neuf frames RGB + PNG, chacune 640×480 ; offsets oracle de frame-00 à frame-08 :

    0, 240, 480, 720, 960, 1200, 1320, 1320, 1320

Chaque frame : 307200 pixels comparés intégralement, zéro écart. Huit SendInput WHEEL réels (-120), huit événements WM_MOUSEWHEEL publiés par la cible. Les six mouvements ont changé les 307200 pixels chacun. Les deux dernières observations n'ont aucun mouvement.

CLI final existant effectivement exécuté, exit 0. Arguments : axe vertical, dimensions 640 480, chemin result.rgb, neuf chemins frame-NN.rgb SEULEMENT. Aucun offset ni delta oracle transmis au moteur. Deltas déduits par le moteur : 240,240,240,240,240,120, égaux aux deltas oracle après comparaison hors moteur.

Sortie réelle `vertical-01/stitch.stdout.txt` :

    step=1 progress=Moved(240) registration_us=396
    step=2 progress=Moved(240) registration_us=218
    step=3 progress=Moved(240) registration_us=619
    step=4 progress=Moved(240) registration_us=200
    step=5 progress=Moved(240) registration_us=199
    step=6 progress=Moved(120) registration_us=171
    step=7 progress=NoMotionUnknown registration_us=103
    step=8 progress=NoMotionUnknown registration_us=78
    result=640x1800 stop=ExplicitCallerStop_NotAutomaticEnd

Résultat RGB et PNG 640×1800 : 1152000 pixels comparés intégralement, zéro différent ; égalité de TOUS les octets RGB. PNG 7148 octets ; diff.png entièrement nul. Ce PASS repose sur les frames GDI physiques, non sur le seul oracle généré.

Fin : deux observations sans mouvement puis arrêt EXPLICITE de l'appelant. L'oracle confirme la fin de cette seule fixture à 1320 ; NoMotionUnknown n'est pas une détection certaine de fin par le moteur.

Temps réels : input→stabilité observée sur les six mouvements 174,1835 à 199,2843 ms ; observations sans mouvement 1205,4484 et 1205,0189 ms. Processus CLI 187,9007 ms ; encodage PNG 24,9929 ms ; campagne avec lancement/nettoyage 5385,4013 ms. Ce ne sont pas des latences produit ni une mesure isolée de GDI.

## Horizontale : anomalie conservée, arrêt définitif de la mission native

Cible PID 12008, HWND racine 4129382. Initial frame-00.rgb/PNG 640×480 exacte : 0/307200 pixels différents à offset 0. Un SendInput HWHEEL réel (+120) accepté (retour 1). Aucun événement horizontal ni nouvel offset publié : seul state-000000.json existe, offset 0, événements vides.

Le journal cible conserve :

    Fatal Python error: PyEval_RestoreThread: the function must be called with the GIL held, after Python initialization and before Python finalization, but the GIL is released (the current Python thread state is NULL)

Pile dans tkinter.mainloop / target.py ; sortie processus 3221226505. Cause technique plus fine non recherchée ; aucun patch ni nouvelle acquisition. Ce n'est pas un simple manque de support horizontal à classer comme défaut moteur : la cible du banc a planté et le stitcher n'a pas été invoqué.

Le runner observe au premier pas 307200 pixels changés et 307200 différents de l'oracle resté à 0, puis s'arrête sur acquisition mismatch. Ces compteurs sont conservés dans partial.json/report.json ; ils ne sont PAS une frame de contenu horizontal validée. Le temps 203,8211 ms de stabilité observée n'est PAS une latence de défilement valide.

Limite de preuve explicite : le runner existant conserve une frame de pas seulement APRÈS son assertion de comparaison. L'image physique du pas divergent n'a donc pas été écrite ; elle n'est pas reconstructible depuis les fichiers. Sont conservés la frame initiale réelle, l'oracle, l'état initial, les sources exactes, compteurs/traceback, stdout et stderr fatal. Aucun nouveau lancement pour combler cette lacune. Aucun frame-01 ou result.rgb/PNG fabriqué. Comparaison finale/dimensions assemblées/CLI/encodage horizontal NON ATTEINTS. Campagne totale 1739,9539 ms.

## Nettoyage et relecture

Deux campagnes : curseur restauré ; sortie cible et processus possédés vérifiée ; Job vide vérifié ; aucune fenêtre visible restante du PID cible ; aucun cleanup_error. Verticale : topmost initial restauré (journal true), sortie normale 0. Horizontale : restauration topmost par callback NON ATTEINTE à cause du crash ; fenêtre détruite avec le processus, aucune ressource de fenêtre possédée restante. Aucun arrêt d'application personnelle.

Relecture purement hors écran exécutée, exit 0 :

    python.exe -B tests/v3-scroll-spike/analyze_content.py

Elle a relu toutes les frames conservées, comparé RGB/PNG/oracle, recompté les neuf frames verticales et la seule frame horizontale, vérifié le résultat RGB/PNG vertical, le diff nul, les deltas CLI, les géométries, les empreintes des sources et du CLI, ainsi que les preuves de cleanup. Agrégat : `tests/out/v3-scroll-content/readback.json`. Aucun input ni fenêtre dans cette relecture.

Noyau inchangé SHA256 : 7d20c66b14a3cd7cde41e1c7b4d71a1fdd04e116988fd03721e45c50cff4ee94. CLI final inchangé : 6ef6902b61a8dcedc51e442945c2562db85d3b397488cd0583fe6a75fbb95681. Deux seules sources existantes modifiées : target.py et probe.py, ajout d'option de contenu et contrôle géométrique, code GDI intact ; ajout analyse_content.py et présent rapport. Pas de protocole nouveau.

## Suite minimale proposée, non exécutée

Le succès nominal VERTICAL autorise à proposer le raccordement minimal : rectangle de contenu choisi avant acquisition en coordonnées physiques ; acquisition existante de ce rectangle ; transmission des seules frames au Stitcher ; commande utilisateur d'arrêt explicite et état honnête sans mouvement ; résultat vers le parcours éditeur existant. Aucun besoin démontré d'une nouvelle campagne de certification pour proposer ce raccordement. Ce rapport ne vaut pas autorisation d'écrire le produit.

La preuve horizontale reste NON VÉRIFIÉE ; ne pas annoncer les deux axes opérationnels. Ne pas bloquer la lecture du résultat vertical sur une révision du banc horizontal. Réparation éventuelle de la cible HWHEEL à décider séparément, pas lancée ici. Autres cibles, animation, contenu répétitif, multi-DPI/multi-écrans, annulation UI, intégration produit et mémoire non qualifiés par cette mission.
