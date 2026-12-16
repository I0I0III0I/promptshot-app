# S00-R1 — frontières corrigées ; preuve pixels native NON OBTENUE

## Verdict et arrêt borné

UNE campagne native R1, `tests/out/v3-scroll-spike/r1-vertical-01`, a été exécutée. FAIL BANC avant clic d'activation, avant molette et avant acquisition. Readiness et cleanup sont cette fois atteints et fonctionnels. Le nouveau blocage est le hit-test de la cible non accessible après un SetForegroundWindow renvoyant zéro. Pas de troisième réparation en cascade, pas de relance et pas d'horizontale. Ce résultat ne démontre ni panne du produit ni insuffisance de GDI.

Travail effectué le 03/11/2026, de 22:21 à environ 22:24 (heure locale). Les chemins de mission existent sous `C:/Users/<utilisateur>/Documents/PromptShot/app/` : GOAL_V3.md, V3_MISSION_S00_R1.md et RESULTAT.md ont été relus. Les chemins `tests/...` ci-dessous sont relatifs à app. Aucun changement de modèle ni délégation.

## Corrections locales du banc

Fichiers modifiés : `probe.py`, `target.py`. Nouveaux fichiers : `state_protocol.py`, `boundary_tests_r1.py`, `verify_r1.py`, ce rapport ; nouvelles feuilles de preuve `r1-boundaries/` et `r1-vertical-01/` uniquement.

### Publication et lecture

L'ancien producteur fermait déjà `state.tmp` avant `replace(state.json)` : il serait faux d'affirmer que son lecteur lisait nécessairement un JSON encore en écriture. En revanche, le remplacement d'un nom actuellement ouvert et une ouverture avec partage incompatible peuvent échouer sous Windows. L'ancien lecteur ne récupérait pas PermissionError.

Reproduction locale sans écran : un HANDLE CreateFileW volontairement sans partage sur un `state.json` privé provoque réellement PermissionError(13) à la lecture et au remplacement. Cela établit un mécanisme Windows possible, PAS la cause historique de vertical-02 : le détenteur du verrou historique et le syscall précis restent inconnus. Aucune preuve contre un antivirus, aucune ACL ni protection Windows modifiée.

Protocole désormais utilisé : écrire `state-NNNNNN.tmp`, fermer le flux, renommer vers un NOUVEAU `state-NNNNNN.json`. Un lecteur ne considère que les noms terminés `.json`, jamais le fichier temporaire, et aucun fichier publié n'est réécrit/remplacé. La cible unique incrémente sa séquence. Les refus temporaires de lecture sont observables dans `availability`, réessayés pendant au plus une seconde par appel ; le démarrage reste borné par le délai global de campagne (60 s). Les erreurs JSON ne sont pas masquées. Les publications restent uniques ; une panne de publication n'est pas cachée et stderr cible est conservé. Pas de boucle infinie, de canal réseau ou de framework.

### Popen et handles

Après `owner.cleanup()`, `process.wait(timeout=3)` puis `poll()` renseignent returncode AVANT `_handle.Close()`. Le destructeur Popen ne doit plus interroger un handle déjà fermé. Les autres handles possédés sont fermés ensuite ; `native_window_owner.py` n'a pas été modifié.

Les contrôles existants de génération/identité et hit-test sont maintenus. Le foreground n'est pas exigé avant l'activation normale par clic possédé ; il reste exigé après activation et avant toute molette/capture. Aucun clic n'est autorisé lorsque le hit-test ne désigne pas le client possédé.

## Preuve corrective exécutée sans capture

Commande, cwd `C:/Users/<utilisateur>/Documents/PromptShot/app` :

    C:/Users/<utilisateur>/AppData/Local/Programs/Python/Python312/python.exe -B tests/v3-scroll-spike/boundary_tests_r1.py

Résultat : exit 0, status PASS, preuve `tests/out/v3-scroll-spike/r1-boundaries/results.json`.

- Lecture et remplacement anciens : vrais refus Windows reproduits avec verrou privé contrôlé.
- Fichier temporaire incomplet : jamais admis par le lecteur ; timeout attendu.
- Ancien snapshot verrouillé : publication d'un nouveau snapshot et lecture de celui-ci réussies.
- Dernier snapshot temporairement verrouillé : 6 refus observables puis lecture réussie après libération du HANDLE.
- Refus persistant : timeout observé après 54,1045 ms pour une borne d'essai de 50 ms, pas d'attente infinie.
- Publication/lecture concurrentes réelles : 200 publications, 20 lectures complètes pendant le writer, zéro panne, dernière séquence 201.
- Enfants Python possédés sans fenêtre : sortie naturelle returncode 0 et terminaison forcée returncode 1 ; Job vide, zéro handle API restant. Destruction Popen exercée par del/gc, aucun diagnostic WinError 6 dans la sortie réelle.

Le test lance seulement des enfants Python privés sous Job ; il n'active aucune fenêtre, n'envoie aucun input et ne capture aucun écran.

Autre commande exécutée :

    C:/Users/<utilisateur>/AppData/Local/Programs/Python/Python312/python.exe -B tests/v3-scroll-spike/probe.py --offline-selftest

Exit 0 : égalité oracle/mire seulement. Aucun PASS natif n'en est déduit.

## Identité réellement sélectionnée

Aucune recompilation. Le runner vise explicitement `tests/out/v3-scroll-spike/stitch-cli-final.exe`, et non `stitch-cli.exe`. Vérification avant lancement par :

    sha256sum src-tauri/src/scroll_stitch.rs tests/out/v3-scroll-spike/stitch-cli-final.exe

Noyau inchangé : `7d20c66b14a3cd7cde41e1c7b4d71a1fdd04e116988fd03721e45c50cff4ee94`.
CLI final existant : `6ef6902b61a8dcedc51e442945c2562db85d3b397488cd0583fe6a75fbb95681`.

Les identités du code réellement exécuté sont dans le report.json R1 ; copies intégrales de probe.py, target.py, state_protocol.py, stitch_cli.rs et scroll_stitch.rs conservées dans la campagne. Leur égalité avec les sources a été vérifiée après l'essai. Ces copies sont des preuves de source, pas une arborescence autonome compilable. Le binaire final a été sélectionné mais son invocation n'a PAS été atteinte. Aucun nouveau scellement global, aucune empreinte de dépendances partagées ajoutée.

## Campagne verticale unique : faits atteints et non atteints

Commande effectivement exécutée :

    C:/Users/<utilisateur>/AppData/Local/Programs/Python/Python312/python.exe -B tests/v3-scroll-spike/probe.py --armed --axis vertical --out tests/out/v3-scroll-spike/r1-vertical-01 --timeout-s 60 --max-steps 12

Exit 1, erreur `AssertionError('target occluded at capture/input guard')` dans `attest(hwnd, rect, foreground=False)`, AVANT H.place et le clic d'activation. Une commande combinant contrôle d'identité via Python -c et campagne avait auparavant été refusée par la politique du terminal sans exécution ; le contrôle a été effectué séparément avec sha256sum. Ce refus n'a lancé aucune campagne ni cible.

Observations conservées :

- Cible Tk réelle créée : PID 30856, HWND 2034752, viewport physique `[88,111,640,480]`, contenu synthétique prévu 640×1800.
- Nouveau snapshot complet lu après 45 observations de fichier pas encore publié ; aucun PermissionError dans cette campagne.
- SetForegroundWindow : retour faux ; foreground observé avant clic 197992, différent de la cible.
- Au moins un des points contrôlés n'a pas pour racine le HWND cible. Le garde a refusé sans cliquer une fenêtre étrangère. Le point exact, l'identité de l'occulteur et la cause du refus Windows n'ont pas été enregistrés : UNKNOWN, pas une attribution à une application.
- Événements cible : 0 ; offset oracle : 0 ; étapes molette : 0 ; frames natives PNG/RGB : 0.
- Assemblage par CLI final : NON ATTEINT. Comparaison intégrale, dimensions assemblées, temps input→stabilité, recalage et encodage : NON MESURÉS. Aucun result.rgb/result.png ni diff.png n'est fabriqué.
- Durée réelle globale, nettoyage inclus : 691,9774 ms. Ce n'est PAS une latence de capture.
- stderr cible conservé, vide (0 octet).

Preuves : `report.json`, `state-000000.json`, `target.stderr.txt` et sources copiées sous `r1-vertical-01/`.

## Nettoyage et relecture

Cette campagne n'a pas atteint le mouvement du curseur ; aucune restauration artificielle n'est revendiquée. Fermeture WM_CLOSE uniquement de la cible attestée puis cleanup du Job possédé. Retour Popen 0, sortie racine et Job vide vérifiés, aucune fenêtre visible du PID cible après fermeture. Handles libérés ; aucun WinError 6 observé.

Commande de vérification exécutée :

    C:/Users/<utilisateur>/AppData/Local/Programs/Python/Python312/python.exe -B tests/v3-scroll-spike/verify_r1.py

Exit 0. Relecture des preuves exactes : frontières PASS, campagne FAIL, zéro événement/frame, sources copiées identiques, cleanup valide. Résumé : `tests/out/v3-scroll-spike/r1-boundaries/verification.json`. Les rapports historiques vertical-01/02 sont toujours présents ; aucune écriture de cette reprise dans ces campagnes ou leurs binaires historiques. Aucun commit/push/reset/install, aucun arrêt d'app personnelle, aucune modification F01/V2/helpers partagés ou scroll_stitch.rs.

## Limites et prochaine étape minimale proposée à Astra

S00 reste sans preuve native pixels. L'indépendance F01 est maintenue. GDI n'a toujours pas été atteint : aucune raison factuelle de le remplacer. Le protocole corrigé et les essais de fermeture ne qualifient pas l'acquisition ni le noyau sur pixels natifs.

Simplification concrète, NON appliquée et nécessitant une nouvelle décision de campagne : faire présenter normalement la cible par son propre Tk (`root.lift()` après création, avant publication de disponibilité), puis effectuer un simple préflight d'activation de CETTE cible, sans capture, avant d'autoriser un nouvel essai pixels. Conserver identité et hit-test exact avant clic, foreground avant molette ; si le hit-test refuse, conserver immédiatement point et HWND racine réellement touchés, sans agir sur l'occulteur. Cela évite de reconstruire une infrastructure : une présentation possédée, une observation et un arrêt. Ce n'est pas une garantie de lever le refus Windows et aucune nouvelle campagne n'a été engagée ici. Ni Alt/AttachThreadInput ni masquage/déplacement d'une fenêtre étrangère ni modification des protections.
