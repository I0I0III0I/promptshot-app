# Plan de la V1 (cahier des charges §3)

Un changement à la fois, un test après chaque étape, un commit par étape sur la branche `v1`.

| # | Étape | Test de sortie |
|---|---|---|
| 1 | Socle : zone de notification, raccourci `Ctrl+Maj+S`, instance unique, navigation `appFlow` du design system | 13 cas `appFlow` ; 2ᵉ lancement refusé ; mémoire au repos < 150 Mo |
| 2 | Capture de zone : écran figé, overlays créés une seule fois au démarrage, sélection + poignées | Banc à mire de l'étape 0 sur l'app (60 cas) ; raccourci → écran figé < 300 ms |
| 3 | Crosshair et loupe | Position et pixel de la loupe = pixel sous le curseur |
| 4 | Plein écran, minuteur, fenêtre | Banc à mire ; fenêtre capturée = rectangle de la fenêtre |
| 5 | Quick Access Overlay : copier, enregistrer, annoter, infos, restaurer, position/taille, fermeture auto, multi-écrans, glisser-déposer | Presse-papiers vérifié ; fichier écrit ; glisser vers 3 applications |
| 6 | Éditeur : fenêtre, canevas Konva, sélection/déplacement, annuler/rétablir | Ouverture < 500 ms ; édition fluide en 4K |
| 7 | Outils, un par un : Rectangle, Rectangle plein, Ellipse, Ligne, Flèche (4 styles), Crayon, Surligneur, Texte (7 styles), Compteur, Spotlight, Flou, Pixeliser, Recadrage | Un test de rendu par outil |
| 8 | Palette : Spectrum, favoris, pipette | Couleur pipette = pixel de l'écran |
| 9 | Image : rotation, retournement, redimensionnement, combinaison d'images | Dimensions et pixels vérifiés |
| 10 | Fichier `.pshot` : enregistrer, rouvrir, association du double-clic | Aller-retour sans perte ; version lue |
| 11 | Sorties : copier, PNG (flou/pixelisation irréversibles), glisser-déposer « Drag me » | Pixels masqués non récupérables dans le PNG |
| 12 | Réglages de base et thèmes clair/sombre | Liste des réglages validée par I0I0III0I |

Décision provisoire : la V1 n'a pas de mode All-In-One (prévu en V2). Le raccourci `Ctrl+Maj+S` y lance donc la capture de zone ; il ouvrira l'All-In-One en V2, comme dans le design.
