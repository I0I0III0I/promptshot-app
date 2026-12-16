# S00-R2 — cible accessible, première acquisition obtenue, exactitude intégrale FAIL

## Verdict borné

Une seule campagne verticale a été exécutée, le 03/11/2026, dans `tests/out/v3-scroll-spike/r2-vertical-01/`. Exit 1. La présentation Tk possédée a levé le blocage de clic observé en R1 : identité, hit-tests et foreground après clic ont passé ; une vraie frame GDI a été conservée. La comparaison initiale est toutefois en échec : 36 pixels différents sur 307200. Ce n'est PAS un PASS pixels ni une qualification du moteur de défilement.

Classification : PANNE DU BANC / adéquation mire-acquisition initiale non satisfaite. Cause précise des 36 différences NON ÉTABLIE. Aucun BUG PRODUIT démontré ; aucune limite Windows généralisée démontrée. Arrêt immédiat de cette voie après ce résultat, sans autre réparation native, sans horizontale, sans R3 automatique.

## Modification minimale appliquée

Lecture de `GOAL_V3.md`, `REPRISE_R1.md`, puis des seuls fichiers locaux `target.py` et `probe.py` pour création/présentation, garde et parcours existant. Racine effective des chemins tests : `C:/Users/<utilisateur>/Documents/PromptShot/app/`.

- `target.py` : deiconify/lift de sa propre fenêtre, topmost temporaire limité à cette cible. Publication de readiness par `root.after(250,publish)` dans mainloop, après opportunité réelle de peinture. À WM_DELETE_WINDOW, restauration de la valeur topmost initiale avant destruction, avec observation écrite dans stderr.
- `probe.py` : observation du point exact du clic et des HWND touché/racine dans le runner existant ; en cas de refus de hit-test, conservation du point et de l'identité attendu/observé. Gardes existantes maintenues. Identité et rectangle conservés avant activation pour ne pas les perdre en cas d'échec.
- `analyze_r2.py` : lecture hors écran des fichiers déjà acquis après arrêt, pour compter les écarts et relire les résultats de nettoyage. Ce script ne crée aucune fenêtre et ne lance aucun input/campagne ; ce n'est pas un préflight.

Aucun changement noyau, F01, V2, helper partagé ou protocole de publication. Aucun rebuild, test de verrou, installation, registre, Alt ou AttachThreadInput. Aucune manipulation d'autre fenêtre ni inspection de son contenu. Pas de délégation/modèle supérieur. Aucun historique écrasé.

## Exécution continue unique

Commande, cwd `C:/Users/<utilisateur>/Documents/PromptShot/app` :

    C:/Users/<utilisateur>/AppData/Local/Programs/Python/Python312/python.exe -B tests/v3-scroll-spike/probe.py --armed --axis vertical --out tests/out/v3-scroll-spike/r2-vertical-01 --timeout-s 60 --max-steps 12

Le runner existant a continué de readiness à activation puis acquisition sans programme intermédiaire.

Identité et point :

- PID cible : 17192 ; HWND racine attendu : 2165824 ; canvas : 1443850.
- Identité possédée attestée : Python312/python.exe ; génération `134382148952352110` dans report.json.
- Rectangle physique : [88,111,640,480]. Clic prévu/exécuté : écran [408,351].
- Au point exact, WindowFromPoint = 1443850 ; GetAncestor(GA_ROOT) = 2165824 : racine observée ÉGALE à la cible attendue.
- SetForegroundWindow a encore renvoyé faux ; foreground avant clic : 197992. Aucun contenu de ce HWND étranger n'a été consulté. Le faux retour n'a pas été traité comme une preuve d'impossibilité : clic possédé après gardes, puis garde foreground réussie et acquisition atteinte. Aucun refus de garde dans cette campagne.

## Pixels réellement obtenus

`frame-00.rgb` et `frame-00.png` : 640×480 RGB, même contenu binaire RGB vérifié à la relecture. `oracle.png` conserve la mire indépendante complète 640×1800 ; comparaison de son viewport initial à offset 0.

Relecture exécutée, exit 0 :

    C:/Users/<utilisateur>/AppData/Local/Programs/Python/Python312/python.exe -B tests/v3-scroll-spike/analyze_r2.py

Résultat exact dans `analysis.json` :

- 307200 pixels comparés ; 36 pixels différents.
- Enveloppe des différences en coordonnées locales inclusives : [0,473,639,479], donc bande basse de la cible.
- Valeurs différentes par canal R/G/B : 36 / 36 / 35.
- Premier écart : [0,473], acquis [7,200,21], attendu [0,217,16].
- `initial-diff.png` conserve le masque intégral des écarts.

Un effet de bord/composition ou d'arrondi de la fenêtre est une HYPOTHÈSE compatible avec cette localisation, pas une cause prouvée. Aucun retrait des 36 pixels, recadrage, tolérance ou assouplissement de comparaison n'a été appliqué. Pas de nouvelle capture pour chercher à obtenir un PASS.

## Chemin non atteint et mesures

L'assertion `initial acquisition is not exact synthetic viewport` a arrêté le runner avant la première molette. Une frame ; zéro étape WHEEL ; zéro événement de défilement cible ; offset publié 0. CLI final sélectionné mais invocation NON ATTEINTE ; assemblage/comparaison finale intégrale, recalage, temps input→stabilité et encodage final NON MESURÉS. Aucun result.rgb/result.png fabriqué.

Durée globale réelle, lancement et nettoyage inclus : 1233,2831 ms. Ce n'est pas une latence d'acquisition isolée. Mémoire NON MESURÉE.

Les empreintes déjà relevées par le runner confirment le noyau inchangé `7d20c66b14a3cd7cde41e1c7b4d71a1fdd04e116988fd03721e45c50cff4ee94` et le CLI final existant `6ef6902b61a8dcedc51e442945c2562db85d3b397488cd0583fe6a75fbb95681`. Aucun nouveau dispositif de scellement ajouté.

## Nettoyage et décision

Relecture exacte : `topmost_restored: true` dans target.stderr.txt ; curseur restauré ; fermeture propriétaire ; Popen returncode 0 ; sortie cible et processus possédés vérifiée ; Job vide vérifié ; aucune fenêtre visible restante du PID cible. Aucun cleanup_error. Le script de relecture a vérifié ces assertions et la présence des rapports historiques vertical-01, vertical-02 et r1-vertical-01.

Cette tentative ne justifie PAS une demande d'accès écran : une acquisition de la cible possédée a effectivement réussi. Proposition minimale pour une décision ultérieure : remplacer la présentation de mire par une cible possédée rectangulaire plus simple, sans bord/arrondis susceptibles de composer ses pixels. Il faudrait alors conserver la comparaison intégrale et les mêmes frontières d'identité. Proposition seulement : aucun nouvel essai ni modification en cascade engagé.

La réalisation/revue des flottantes reste indépendante. Aucune UI flottante lancée par cette reprise. Travail commencé vers 22:27, rapport terminé vers 22:30 ; budget de 10 minutes respecté.
