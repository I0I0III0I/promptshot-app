# S00 — résultat PARTIEL, preuve native NON VÉRIFIÉE

## Verdict à ne pas promouvoir

Le livrable prioritaire « vrai défilement → nouveaux pixels acquis → assemblage exact contrôlé intégralement » N'EST PAS démontré. Deux campagnes natives ont été exécutées et arrêtées avant la première acquisition et avant tout événement de molette. Elles sont FAIL BANC, pas des bugs PromptShot. Aucun PASS natif, aucune image native assemblée, aucune mesure de latence de défilement ne sont revendiqués.

Après ces deux diagnostics infructueux : arrêt des recettes natives de S00, pas de troisième tentative, pas de campagne horizontale, pas de raccordement produit. F01 n'est pas bloqué par S00.

## Ce qui existe et ce qui a réellement passé

- `src-tauri/src/scroll_stitch.rs` : noyau RGB pur, autonome, NON déclaré dans lib.rs. Recalage par comparaison exacte de TOUT le recouvrement, sans offsets, décodage des coordonnées ni connaissance de la mire. Recherche de translations positives sur un axe, recouvrement minimal max(2 px, 1/4 du viewport), refus si plusieurs candidats ou aucun.
- `tests/v3-scroll-spike/core_tests.rs` : 9 tests exécutés, 9 PASS, 0 FAIL sur source finale. Ce sont uniquement des images générées en mémoire, PAS la preuve native demandée.
- Tests : nouvelles lignes verticales exactes ; nouvelles colonnes horizontales exactes ; motif périodique déphasé refusé Ambiguous ; changement global animé refusé NoOverlap ; absence de mouvement = NoMotionUnknown et non fin certaine ; annulation après un ajout interdit finish et libère les buffers ; dimensions invalides refusées avant copie ; mathématique de la limite 8192/16 Mpx ; frame 1×1 modifiée refusée sans panic.
- `tests/v3-scroll-spike/stitch_cli.rs` : CLI std Rust, compilation offline par rustc sans Cargo ni dépendance. Inclut le fichier exact du noyau. Entrées : axe, largeur, hauteur, chemin de sortie et fichiers RGB bruts. Ne reçoit ni coordonnées oracle ni offsets réels.
- `probe.py`, `target.py` : banc natif étroit + cible Tk synthétique. Réutilisation après lecture de `capture_harness` (import seulement ; jamais main) et de `native_window_owner.launch_owned`/Win32. Aucun lancement de PromptShot.
- `--offline-selftest` : PASS de l'égalité entre l'oracle séparément écrit et la mire existante, dans les deux géométries 640×1800 et 1800×480. Ce test ne capture rien et ne démontre aucun défilement.

Preuves unitaires : `tests/out/v3-scroll-spike/red.txt`, `red-guards.txt`, `red-cancel-tiny.txt`, `green-vertical.txt`, `green-final.txt`. Les RED conservés montrent notamment NoOverlap au lieu de Moved, annulation initialement ineffective et soustraction débordante sur une frame minuscule ; ces deux derniers défauts sont corrigés dans le noyau final. Les cas horizontal, répétition et animation ont passé dès leur première exécution : ne pas présenter toute la suite comme neuf cycles TDD indépendants.

## Les deux campagnes natives, sans réinterprétation verte

### vertical-01 — FAIL BANC, préparation foreground

Commande native exécutée depuis `C:/Users/<utilisateur>/Documents/PromptShot/app` :

    C:/Users/<utilisateur>/AppData/Local/Programs/Python/Python312/python.exe -B tests/v3-scroll-spike/probe.py --armed --axis vertical --out tests/out/v3-scroll-spike/vertical-01 --timeout-s 60 --max-steps 12

Cible réellement créée. Son état conservé annonce PID 32296, HWND 461904, viewport physique observé `[88,111,640,480]`, contenu 640×1800, offset 0 et zéro événement. Le garde a refusé `owned target is not foreground` après SetForegroundWindow, AVANT le clic préparatoire possédé. Le runner exigeait donc le foreground avant son propre mécanisme normal d'activation. Cause de la non-activation Windows elle-même NON ÉTABLIE ; aucun retour/foreground détaillé conservé pour ce premier essai. Aucun SendInput, aucune acquisition GDI, aucune frame brute.

Correction limitée du banc entre les deux campagnes : avant le clic d'activation, attester identité et hit-test des coins/centre du seul client possédé ; après clic, exiger le foreground avant toute molette/acquisition. Aucun Alt, AttachThreadInput, registre ou modification des restrictions Windows.

### vertical-02 — FAIL BANC, lecture de disponibilité

    C:/Users/<utilisateur>/AppData/Local/Programs/Python/Python312/python.exe -B tests/v3-scroll-spike/probe.py --armed --axis vertical --out tests/out/v3-scroll-spike/vertical-02 --timeout-s 60 --max-steps 12

Échec dans wait_state/read_state : `PermissionError(13, 'Permission denied')` lors de read_text sur le `state.json` privé. Le premier plan et le clic préparatoire ne sont pas atteints. Zéro molette, zéro acquisition, zéro frame. Une collision de publication/lecture Windows est une hypothèse, PAS une cause démontrée ; aucun verrou externe ni panne de GDI n'est établi. Ne pas désactiver les protections ou modifier le helper V2 pour faire disparaître ce refus.

Les deux `report.json` conservent commandes, erreurs, tracebacks, hashes du code/binaire exécutés et résultats de cleanup. La sortie terminal de vertical-02 contient aussi un `Popen.__del__` WinError 6 : le handle avait été fermé après un cleanup forcé sans poll final du Popen. C'est un défaut distinct du banc, PAS un crash PromptShot. Les deux cleanups via handles/job ont néanmoins vérifié la sortie de la racine et l'absence de descendants dans le Job. L'audit final a trouvé zéro fenêtre visible `PromptShot-S00-SYNTH-*` restante. Aucun mouvement du curseur n'a été atteint dans ces campagnes, donc aucune restauration artificiellement annoncée.

## Mesures et preuves disponibles

| Critère | État | Mesure/preuve |
|---|---|---|
| Cible native possédée créée | PASS banc | état Tk et cleanup des deux jobs |
| Viewport physique | PASS observation premier essai | 640×480 ; rectangle ci-dessus |
| Défilement vertical réel | NON VÉRIFIÉ | zéro événement WHEEL atteint |
| Nouveaux pixels acquis | NON VÉRIFIÉ | zéro frame native |
| Assemblage natif/dimensions finales | NON VÉRIFIÉ | aucun résultat natif |
| Comparaison intégrale native, trous/doublons | NON VÉRIFIÉ | aucun diff ni comptage de divergences natif |
| Horizontal natif | NON VÉRIFIÉ | non lancé après l'arrêt vertical |
| Input → stabilité | NON MESURÉ | aucun input de défilement |
| Temps de recalage/encodage natif | NON MESURÉ | chemin non atteint |
| Mémoire de pointe | NON MESURÉ | pas de mesure fiable mise en place |
| Annulation / ambiguïté / animation | PASS noyau uniquement | tests réels du module, pixels générés |
| Bornes avant copie/allocation de raster | PASS ciblé | noyau contrôlant dimensions/produit avant copie et croissance |
| PNG natif ≤8 Mio / sortie réelle à la limite | NON VÉRIFIÉ | aucun PNG capturé ; limite non modifiée |

Le runner prévoit des PNG et RGB bruts par frame, `result.rgb`, `result.png`, `oracle.png`, `diff.png`, commandes, offsets oracle et durées. Aucun de ces fichiers image n'a été créé par les campagnes natives arrêtées. Ne pas les remplacer par des images générées pour présenter un succès.

## Commandes de compilation et vérification

Interpréteur réellement retenu : `C:/Users/<utilisateur>/AppData/Local/Programs/Python/Python312/python.exe` (3.12.10), Pillow 12.3.0, NumPy 2.5.1, Tk disponible. Rustc 1.99.1. Le `python` par défaut 3.14.7 ne disposait pas de NumPy : préflight échoué, puis usage de l'interpréteur déjà installé ; aucune installation.

Commandes effectivement exécutées (hors recettes ci-dessus ; cwd app pour les chemins relatifs) :

    python -B C:/Users/<utilisateur>/Documents/PromptShot/app/tests/v3-scroll-spike/preflight.py
    C:/Users/<utilisateur>/AppData/Local/Programs/Python/Python312/python.exe -B C:/Users/<utilisateur>/Documents/PromptShot/app/tests/v3-scroll-spike/preflight.py
    rustc --edition=2021 -O C:/Users/<utilisateur>/Documents/PromptShot/app/tests/v3-scroll-spike/stitch_cli.rs -o C:/Users/<utilisateur>/Documents/PromptShot/app/tests/out/v3-scroll-spike/stitch-cli.exe
    C:/Users/<utilisateur>/AppData/Local/Programs/Python/Python312/python.exe -B tests/v3-scroll-spike/probe.py --offline-selftest
    rustfmt --edition 2021 --config skip_children=true src-tauri/src/scroll_stitch.rs tests/v3-scroll-spike/core_tests.rs tests/v3-scroll-spike/stitch_cli.rs
    rustc --edition=2021 --test tests/v3-scroll-spike/core_tests.rs -o tests/out/v3-scroll-spike/core-tests.exe
    tests/out/v3-scroll-spike/core-tests.exe > tests/out/v3-scroll-spike/green-final.txt 2>&1
    rustc --edition=2021 -O tests/v3-scroll-spike/stitch_cli.rs -o tests/out/v3-scroll-spike/stitch-cli-final.exe
    C:/Users/<utilisateur>/AppData/Local/Programs/Python/Python312/python.exe -B tests/v3-scroll-spike/audit.py

`stitch-cli.exe` est le binaire historique des essais ; il n'a pas été remplacé après modification du noyau. `stitch-cli-final.exe` est la compilation finale (avertissement bénin : méthode cancel non invoquée par ce CLI). La suite finale compile et passe sans cet avertissement. Le runner natif pointe toujours sur le binaire historique : NE PAS le relancer tel quel pour qualifier le noyau final. Les hashes des essais et du dernier noyau sont distincts dans les rapports et `final-audit.json`.

SHA256 noyau final : `7d20c66b14a3cd7cde41e1c7b4d71a1fdd04e116988fd03721e45c50cff4ee94`.
SHA256 CLI final : `6ef6902b61a8dcedc51e442945c2562db85d3b397488cd0583fe6a75fbb95681`.
SHA256 suite exécutable finale : `d3fbabda27392aa758bdfa4e095236c77ef4634d5dafc783c3e587b8b71879a1`.

## Choix après deux échecs : conserver GDI comme hypothèse, pas comme validation

Besoin : établir d'abord un mouvement et une acquisition exacte sur un client opaque possédé.

- GDI visible : option conservée pour une prochaine preuve bornée. Aucun appel de capture n'a été atteint : les erreurs observées ne justifient pas de changer d'API. Bénéfice : aucun coût GPU/COM ou nouvelle infrastructure ; risque d'occlusion connu.
- WGC : NON retenu maintenant. Ne résout ni disponibilité de la cible ni garde foreground ; reconstruire un chemin WGC serait du coût sans lien avec les deux erreurs.
- Manuel assisté : repli produit possible si une future cible refuse réellement l'injection ; non démontré ici et ne réparerait pas le protocole de disponibilité du banc.

Cette décision est réversible, locale à S00, ne certifie aucune compatibilité Windows/cible, et n'impose aucun blocage à l'épinglage F01. Aucune modification d'ETAT/DECISIONS.

## Limites séparées

PRODUIT : aucun raccordement, aucune entrée utilisateur, aucun import de module, aucun parcours Quick/éditeur/historique/export. Aucun build ni test V2 produit lancé. Le noyau RGB ne gère ni alpha, sticky headers, translation négative, redimensionnement, DPI changeant, ni stabilité temporelle. L'égalité de deux frames peut être pause, retard ou alias périodique : NoMotionUnknown n'est jamais une fin certaine. Une translation unique dans l'intervalle admis n'est pas une garantie universelle contre une périodicité hors intervalle ou du contenu virtualisé. Pas de certification « toutes les zones répétées/animées ».

CIBLE : synthétique Tk opaque uniquement, gestion de wheel possédée ; aucun succès natif, aucune conclusion sur les applications tierces, l'horizontal Windows, UIPI, les surfaces protégées ou les topologies mixtes.

BANC : foreground préparatoire mal ordonné au premier essai ; lecture de readiness refusée au second ; fermeture de handle Popen non harmonisée ; état/erreurs de la cible écrits par fichiers privés ; capture GDI existante dont les retours OS ne sont pas contrôlés par le helper ; hit-test coins/centre ne démontre pas une absence absolue d'occlusion intérieure. Oracle séparé du stitcher par processus, mais ce protocole n'a jamais atteint la comparaison native. La première variante du runner n'a pas été conservée en copie complète : son hash et son traceback sont conservés ; ne pas prétendre à une reproductibilité byte-for-byte de ses sources à partir du runner actuel.

SÉCURITÉ/PÉRIMÈTRE : toutes les écritures de cette mission se limitent au nouveau scroll_stitch.rs et aux deux répertoires autorisés. Pas de taskkill, pas d'arrêt/masquage de l'app personnelle, pas de topologie/registre/install/réseau, pas de commit/reset/push, pas de délégation ou changement de modèle. Les hashes de lib.rs/quick.rs/main.tsx/route.ts ont changé pendant la mission parallèle ; S00 n'y a pas écrit et ne les restaure pas. Les helpers V2 lus ont leurs hashes inchangés. L'audit avant/après ne constitue pas une attribution des écritures concurrentes.

## Prochain raccordement minimal proposé, conditionnel et NON effectué

Avant raccordement : réparer seulement readiness/cleanup du banc avec essais sans écran sur ces deux frontières, conserver la source et les diagnostics cible exécutés, viser le binaire final explicitement et refaire UNE preuve verticale autorisée, puis l'horizontale si la verticale est exacte. Pas besoin d'un framework ou d'une requalification V2 globale.

Après preuve réussie et revue ciblée : session scroll native distincte gardant axe/cible/rectangle physique/annulation ; transfert de la sélection gelée vers acquisition live, frames retenues côté Rust ; arrêt utilisateur explicite (absence de mouvement = inconnu), aucun résultat complet après cancel/refus ; encodage et contrôle PNG ≤8 Mio avant livraison finale unique vers Quick. Le mode scroll doit être accepté explicitement en écriture ET restauration historique plutôt que maquillé en area. Le raccordement à lib.rs/capture/API/AIO/history doit être sérialisé avec F01 et n'est pas autorisé par la présente tranche.
