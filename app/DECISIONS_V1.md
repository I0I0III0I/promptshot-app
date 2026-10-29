# Décisions prises seul pendant la V1 (à valider par I0I0III0I)

| # | Étape | Décision | Raison | Statut |
|---|---|---|---|---|
| 1 | 2 | `Ctrl+Maj+S` lance la capture de zone en V1 ; il ouvrira l'All-In-One en V2 | L'All-In-One est prévu en V2 dans le cahier des charges | À valider |
| 2 | 2 | WebView2 sans processus GPU séparé (`--in-process-gpu`) | Mémoire au repos 217 → 121 Mo (objectif < 150 Mo) | À valider |
| 3 | 3 | Viseur et loupe toujours affichés, en attendant les réglages de l'étape 12 | Les interrupteurs arrivent avec les réglages | À valider |
| 4 | 3 | Transparences du design obtenues par `color-mix` sur les variables du design system | Pas de nouvelle couleur ajoutée | À valider |
| 5 | 4 | Plein écran et minuteur capturent l'écran du curseur (pas tous les écrans assemblés) | Design du minuteur : « Plein écran · écran principal » ; un écran = une image nette | À valider |
| 6 | 4 | Minuteur fixé à 3 s, sans figer l'écran (il capture ce qui se passe à la fin du décompte) | `TIMER_SECONDS = 3` du design system ; la durée réglable viendra avec les réglages | À valider |
| 7 | 4 | Fenêtre capturée = cadre visible Windows 11 (sans la bordure invisible de 7 px), coins arrondis compris tels qu'à l'écran | Correspond à ce que l'utilisateur voit ; les variantes avec arrière-plan ou transparence sont en V2 | À valider |
| 8 | 4 | Les interrupteurs « Ombre » et « Arrière-plan » de la barre fenêtre du prototype sont omis en V1 | Ce sont les captures de fenêtre avec arrière-plan / transparente, prévues en V2 | À valider |
