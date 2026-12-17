# Éditeur V1 — corrections isolées UI/UX

Base : `04190fb`, branche `v1-editor-ui-review`. Aucune clôture V1 ni conformité visuelle native revendiquée.

## Corrections

- Inspecteur : outil/sélection → Style (puis options spécialisées) → Couleur/Favoris → Image → Calques.
  Les contrôles suivent le type de l’objet sélectionné, même si l’outil de dessin est différent.
  Choisir un outil, par bouton ou raccourci, quitte la sélection et montre ses valeurs de prochain tracé.
- Slider **DS existant** pour Rectangle, Ellipse, Ligne, Flèche, Crayon, Surligneur : modification du modèle sélectionné via l’historique existant, et valeurs des prochains tracés. Valeur inchangée sans entrée supplémentaire.
- Épaisseur : 1–32 px pour une nouvelle valeur ; une épaisseur chargée supérieure (test : 96) reste visible, éditable et sauvegardable sans normalisation implicite. Zéro/négatif sont bornés par le range à 1, dépassement à 32. Le format `.pshot` exige une épaisseur **strictement positive** ; permettre zéro aurait créé un document non sauvegardable, et Canvas ignore `lineWidth=0`. Aucun changement de schéma.
- Pas de Slider factice pour rectangle plein, texte, compteur, effets ou recadrage. Le compositeur exporte le rectangle plein par remplissage, sans contour réglable. Le surligneur conserve sa détection automatique initiale ; un réglage manuel désactive `autoSize`, le bouton DS « Taille automatique » permet de la reprendre pour les prochains tracés. Historique testé.
- Barre de titre : nom du fichier ouvert/enregistré, infobulle du nom complet, état Enregistré/modifié ; l’identité du document reste séparée des messages de sortie. Les modifications intervenant pendant une sauvegarde restent sales (test existant conservé).
- Barre d’outils : largeur limitée au canevas, surface DS entière dans une région défilable ; Tab/focus fait défiler les boutons. Région focusable : Gauche/Droite, Début/Fin. Les 13 outils et les deux boutons d’historique restent atteignables aux deux extrémités, y compris à 720 × 480 CSS.
- Suppression du Tip permanent centré sur le canevas : il doublonnait les infobulles natives des IconButton et pouvait désigner un autre outil. Libellés/raccourcis des boutons conservés.
- Image : trois transformations sur une ligne, largeur/hauteur côte à côte en mono, textes/chemins longs cassables sans défilement horizontal ; aide et confidentialité conservées après les contrôles. Inspecteur verticalement défilable sans rétrécir ses sections.
- Palette : huit teintes Spectrum conservées + blanc/noir issus de `--ps-white`/`--ps-black`, via Swatch DS. Aucun changement aux favoris globaux, à la pipette ou à leur protocole d’abonnement.
- Copier primaire blanc, Exporter secondaire et « Drag me » inchangés. Ajustement/zoom et rééchantillonnage inchangés.

## TDD et vérifications automatisées

Échecs observés avant correction : Slider absent ; titre `PromptShot` au lieu du fichier ; barre flottante hors canevas et crop inaccessible ; dimensions empilées ; Blanc absent ; Taille automatique absente ; inspecteur resté sur Rectangle après choix Flèche ; Slider inapplicable exposé sur Rectangle plein. Les assertions et contre-tests sont conservés.

Commandes depuis `app/` :

```text
npm test
# 38 fichiers Vitest, 462 tests réussis ; 13 cas appFlow réussis.
npm run build
# tsc --noEmit + Vite : réussite (274 modules).
node tests/editor-layout-headless.mjs
# 720×480 et 1009×631 CSS exacts, sombre et clair : errors=[], tools=15.
git diff --check
# aucune erreur.
```

Le banc headless utilise le vrai DOM généré par Editor et le CSS DS réel, données SYNTH, avec Tauri/Konva simulés. Il contrôle les boutons après focus/défilement, les ancêtres qui clippent et le viewport, les extrémités crop/redo, le titre/statut, les actions de fenêtre, le panneau et la grille de dimensions. Ce n’est **pas** un simple scan des rectangles à l’intérieur du viewport. Il calibre et vérifie `innerWidth/innerHeight` : sous Edge Windows, `--window-size=720,480` donnait initialement un viewport 690×385, insuffisant pour revendiquer la taille demandée.

Le banc headless inclut également `fonts.css` (variables de polices et reset global réel). Un premier contrôle du footer a révélé l’oubli de ce reset dans la fixture : marge body par défaut de 8 px ; corrigé côté banc, pas en modifiant le produit. Les quatre cas finaux vérifient aussi les actions du footer et une zone de message non nulle.

Fixture HTML et profils Edge privés dans le scratch Hermes ; aucun profil personnel utilisé. `EDGE_HEADLESS` permet de choisir le binaire Edge. Aucun bureau, application native, souris/clavier globaux, registre ou configuration écran manipulé. Pas de nouvelle dépendance. Les tests image/projet/export simulent maintenant explicitement les événements Tauri et des réglages valides : leur ancienne frontière incomplète produisait une erreur palette parasite révélée par le nouvel ordre de l’inspecteur.

## Arbitrages et limites à transmettre au parent

- **Rayon des rectangles / ombre générale** : présents sur la planche Annotate, mais aucun paramètre général correspondant dans le modèle courant et aucune exigence explicite dans le CDC §§2.1/3. Non ajoutés pour éviter d’étendre schéma, rendu/export et V1 sans mandat. Ce sont des écarts de référence **à arbitrer par I0I0III0I**, pas des fonctionnalités automatiquement classées V2. Le preset texte `shadow` existant est conservé.
- Les huit teintes sont conservées, dont Rose, même si la référence place son rose dans les favoris. Blanc/noir ajoutés sans modifier les favoris utilisateurs.
- Rectangle plein : l’absence de contrôle d’épaisseur correspond au rendu du compositeur. Différence préexistante à examiner séparément : Konva dessine aussi son trait partagé de 4 px, tandis que le compositeur le remplit sans trait ; aucun changement de ce pipeline hors périmètre ici.
- Messages d’opération et erreurs déplacés vers la barre d’état persistante (status/alert), avec ellipse visuelle et infobulle complète : ils ne doivent pas disparaître sous le défilement de l’inspecteur. Test de l’erreur d’écriture explicitement rouge avant ce déplacement. Parcours natif à contre-vérifier.
- Le banc headless ne qualifie ni les pixels Konva, ni les polices chargées par le vrai bootstrap, ni les filtres gooey/verre de PsRoot, ni le rendu WebView2 ou le placement natif des tooltips. Thèmes vérifiés géométriquement, pas contraste/pixels natifs.
- Aucune reconstruction EXE, aucun test Rust ni banc natif dans ce worktree. Les résultats PNG/copie/OLE précédents ne sont pas présentés comme des contre-tests de ce commit. `npm ci` signale 6 vulnérabilités préexistantes (3 modérées, 1 haute, 2 critiques) ; dépendances/lockfile inchangés.

## Contre-recette native requise après intégration

1. Fenêtre par défaut et client exact 720×480 CSS à 150 %, sombre/clair, avec fixture SYNTH connue ; nouvelle comparaison aux trois captures fournies et à Annotate `b3114751-6834-44ae-a18a-8619b79a9c0f`.
2. Accès crop ↔ redo par scrollbar horizontale et Tab ; région + Gauche/Droite/Début/Fin ; aucun bouton ni focus caché par inspecteur/ancêtre ; une seule infobulle cohérente au survol/focus.
3. Sélection de chaque calque, changement d’outil/raccourci, épaisseur minimale/maximale et importée élevée, dessin suivant, undo/redo, surligneur automatique/manuel ; contrôles des quatre flèches/sept textes/ratios.
4. Nom très long, ouvrir/enregistrer/sous, modifié/enregistré, sauvegarde annulée/en erreur/en cours avec nouvelle édition ; largeur stable et actions de fenêtre accessibles.
5. Rotation/miroirs/dimensions, palette neutres/favoris/pipette, erreurs visibles et récupérables, PNG/copie/OLE acceptation/refus/Échap ; confidentialité finale RGBA→PNG neuf et projet éditable inchangés.
6. Ouverture <500 ms et édition 4K : à remesurer dans le vrai binaire si exigé par la qualification finale ; aucune mesure de performance inventée à partir des tests unitaires.
