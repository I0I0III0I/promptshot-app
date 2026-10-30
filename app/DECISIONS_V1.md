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
| 9 | 6–10 | Styles de flèche : standard, courbe, double, fine ; styles de texte : simple, plein, contour, ombre, bandeau, bulle, mono | La checklist ne nomme pas les 4 et 7 styles | À valider |
| 10 | 7 | Recadrage non destructif (l'image d'origine est gardée dans le `.pshot`) | Permet d'annuler et de revenir sur le recadrage | À valider |
| 11 | 7/11 | Flou : rayon minimal 12 px physiques, avec réduction destructive avant flou ; pixelisation par moyenne de bloc | Irréversibilité testée ; l'illisibilité de très grandes lettres ne peut pas être garantie | À valider |
| 12 | 9 | Combinaison d'images sur fond transparent ; redimensionnement par moyenne des aires | Pas de couleur de fond imposée par le cahier des charges | À valider |
| 13 | 12 | Réglages V1 : voir `app/DECISIONS_REGLAGES.md` (onglets V2/V3 masqués) | Liste à valider par I0I0III0I (test de sortie de l'étape 12) | À valider |
| 14 | 5 | Pile d'accès rapide : 3 cartes au plus, la plus récente en bas ; les 5 dernières captures fermées restent restaurables (menu de notification « Restaurer la dernière capture ») | Design : pile de 3 cartes ; « Restaurer un overlay récemment fermé » de la checklist | À valider |
| 15 | 5 | Tailles de carte : petite 224 px, moyenne 272 px (design), grande 336 px | Le design ne donne que la taille moyenne | À valider |
| 16 | 5 | Fermeture auto suspendue au survol et pendant l'affichage des infos ; barre de progression sur la carte la plus récente seulement | Comme le design (barre « Fermeture automatique dans 6 s ») | À valider |
| 17 | 5 | Glisser-déposer : la capture est déposée comme fichier PNG (le fichier enregistré s'il existe, sinon un fichier temporaire) | Forme acceptée par la plupart des applications ; vérifié vers l'Explorateur, Chrome et Edge | À valider |
| 18 | 5 | Paint (Windows 11) n'accepte pas ce dépôt dans le test automatisé ; remplacé par Chrome comme 3e application | Test de sortie : « glisser vers 3 applications » | À vérifier à la main |
| 19 | 5 | La pile est exclue des captures d'écran (elle n'apparaît ni dans l'écran figé ni dans les captures suivantes) | Une capture ne doit pas contenir l'interface de PromptShot | À valider |
| 20 | 5 | Les boutons « Épingler » et « Copier le texte » (OCR) du design sont omis en V1 | Captures épinglées : V3 ; OCR : V2 | À valider |
| 21 | 5 | Nom de fichier : « PromptShot AAAA-MM-JJ à HH.MM.SS.png » (heure locale), suffixe (2), (3)… si déjà pris | Pas de format imposé par le cahier des charges | À valider |
| 22 | 6 | L'éditeur s'ouvre par « Annoter » ; la carte quitte alors la pile mais reste restaurable | Comme le flux du design (Quick Access -> Annotate) | À valider |
| 23 | 6 | Fenêtre d'éditeur : 80 % de la zone de travail de l'écran du curseur, centrée ; image ajustée sans dépasser 100 % ; zoom par paliers (Ctrl+ / Ctrl− / Ctrl+0 = ajuster) | Le cahier des charges ne fixe pas la taille | À valider |
| 24 | 6 | L'éditeur tourne dans un processus WebView séparé, avec processus GPU distinct ; une fenêtre d'éditeur cachée est préparée dès qu'une capture est dans la pile, et libérée quand la pile se vide | Avec le réglage mémoire des overlays (GPU dans le processus), le déplacement tombait à 30 images/s en 4K et l'ouverture dépassait 500 ms ; ainsi : 60 images/s et 250–380 ms, mémoire au repos inchangée (136 Mo) | Technique |
| 25 | 6 | Le code de l'éditeur (Konva) est chargé seulement par la fenêtre d'éditeur | Sans cela, la mémoire au repos passait à 153 Mo | Technique |
| 26 | 6 | Outil Rectangle activé dès l'étape 6 (il faut une annotation pour tester sélection et déplacement) ; les autres outils sont visibles, grisés, jusqu'à l'étape 7 | Un changement à la fois | Technique |
| 27 | 6 | Banc Quick Access : Chrome lancé en instance isolée (profil temporaire), Edge en session invité ; les fenêtres déjà ouvertes par l'utilisateur sont ignorées | Une fenêtre Chrome personnelle ouverte captait le dépôt | Technique |
| 28 | 7 (partiel) | Rectangle plein et ellipse activés, mêmes coordonnées physiques et historique que le rectangle. Rendu contrôlé par pixels écran sur mire synthétique (S09 : 4/4, S07 : 5/5). Les poignées sont masquées avant de contrôler le sommet de l'ellipse. | Livraison outil par outil, sans changer le design system | Technique |

## Étape 8 — palette intégrée et test de sortie réussi

- Intégration `8ac2bf4` (agent `277d453`) : Spectrum reprend les huit variables du DS, couleur appliquée à la sélection avec historique et aux prochains tracés, favoris dans le settings.json natif existant, sans stockage navigateur divergent. Pipette GDI sur écrans figés, clics interceptés par fenêtres natives ; annulation bornée au couple éditeur/jeton.
- Arbitrages **à valider par I0I0III0I** : 64 favoris au maximum, RGB opaque canonique, favoris globaux entre éditeurs, couleur active non persistée, prélèvement au relâchement sur écran figé avec croix native sans nouvelle loupe spécifique.
- `npm ci`, **296 tests Vitest**, **13 scénarios appFlow**, **16 tests Rust** et build Tauri réussis dans le dépôt principal. Six vulnérabilités de dépendances de développement signalées par npm ; aucune mise à niveau majeure hors périmètre effectuée.
- P08_PALETTE échoue avant prélèvement : aucune mire visible car le banc la descendait derrière les autres applications. Oracle inchangé ; banc corrigé pour garder une petite cible synthétique topmost hors éditeur. P09_PALETTE passe : pixel physique (32,32), attendu et prélevé **#202000**, aucun clic transmis à la mire, fenêtres natives libérées, nouvelle sélection possible et Échap conserve la couleur. Configuration écran inchangée (portable 1920 × 1200 à 150 %). Origines négatives couvertes par tests unitaires, pas par ce passage natif.
- Non-régression A12_POST_PALETTE : **10/10 captures exactes**, écran figé maximum **36,3 ms**, sélection prête maximum **85,7 ms**. Mémoire privée totale au repos **100,3 Mo** sur huit processus, sous 150 Mo. Aucun écran reconfiguré. Passage à l'étape 9 ; V1 non terminée.
- Contrôle complémentaire P10_PALETTE_RESTART : prélèvement et annulation repassent ; favori ajouté par l'interface, relu dans le settings.json isolé, restauré dans la palette après arrêt/relance de l'application, sélectionné puis retiré avec relecture disque confirmant la suppression. Aucun réglage personnel utilisé. E28_POST_PALETTE4K : **19/19**, source synthétique 3840 × 2160, cinq ouvertures snapshot inclus 387,6807 / 293,5574 / 352,6586 / 345,2645 / 243,8857 ms ; intervalle RAF p95 de déplacement 16,9 ms. Ce n'est toujours pas une preuve de présentation physique 4K ni de fluidité des masques 4K.

## Qualification 4K synthétique — étapes 6 et 7

### Non-régression après ajout de la fixture (2316fae)

- A11_POST_FIXTURE : **10/10 captures exactes**, zéro pixel différent, cinq géométries répétées deux fois sur le portable 1920 × 1200 à 150 %. Écran figé : médiane 33,1 ms, maximum 86,4 ms (< 300 ms) ; sélection prête : maximum 173,8 ms. Ce sont dix essais sur un seul écran, pas dix topologies.
- Mémoire au repos du même exécutable release : **100,1 Mo privés**, somme de huit processus (application et descendants WebView2), sous 150 Mo. Mesure avec `tests/mem.py`, après quinze secondes au repos. Aucun écran reconfiguré. Ce contrôle précède l'intégration de la palette, il ne la qualifie pas.
- L12_POST_FIXTURE : **7/7 points de loupe exacts** (centre, coordonnées impaires, coins et bords), zéro case de couleur fausse, hors-écran correctement signalé. M12_POST_FIXTURE : **4/4 captures exactes** (plein écran, minuteur, fenêtre sans bordure et décorée), zéro différence avec les pixels écran ; délai minuteur observé 3,54 s. Couverture : un écran portable 1920 × 1200 à 150 %, sans changement de topologie ; ne remplace pas les anciens essais multi-écrans et ne qualifie pas la future pipette.

- Arbitrage confirmé par I0I0III0I : disposer de toutes les tailles/résolutions physiques n'est pas un prérequis. Les tests logiques/synthétiques couvrent les dimensions d'image ; les limites de qualification matérielle sont explicites, sans bloquer artificiellement la V1. Ne pas rétablir une configuration d'écrans absents en forçant les réglages du portable.
- Ajout d'une source déterministe 3840 × 2160, sans donnée utilisateur, injectée seulement si l'application en cours possède `PROMPTSHOT_TEST_OUT` et reçoit `--test-image-4k`. Les pixels BGRA et PNG sont cohérents (test Rust). La fixture rejoint la pile puis emprunte le snapshot et le protocole PNG normaux de l'éditeur ; sa génération n'est pas comptée comme ouverture, comme une capture déjà disponible.
- E25_FIXTURE_RED : échec attendu avant l'ajout du producteur. E26_FIXTURE4K : 19/19. E27_FIXTURE_REQUEST4K : **19/19** après renforcement du seuil sur `request_ms` (snapshot inclus, et non l'ancien `open_ms`). Cinq ouvertures : 433,0527 / 320,243 / 295,8678 / 321,0881 / 408,0966 ms, toutes sous 500 ms. Déplacement d'un rectangle : intervalle RAF p95 16,8 ms, sous 33 ms ; dimensions décodées vérifiées 3840 × 2160.
- Limites : ce chrono commence à l'entrée de la commande native, pas au clic utilisateur ; les RAF ne prouvent pas la présentation par Windows. Image 4K ajustée au portable physique 1920 × 1200 à 150 %, pas un affichage 4K à 100 %. Ce test ne qualifie ni la capture d'un écran physique 4K ni la fluidité d'un empilement de masques 4K. Les échecs 4K physiques précédents restent consignés, sans prétendre en avoir démontré la cause.
- Build Tauri réussi, **10 tests Rust**, **275 tests Vitest**, **13 scénarios appFlow** réussis. Aucun écran reconfiguré. Les outils de l'étape 7 possèdent chacun leurs contrôles de rendu documentés ci-dessous ; passage à l'étape 8, avec extension de la non-régression réservée à la passe finale. V1 non terminée, pas de V2.

## Historique des contrôles — étape 7

### Correctif P1 intégré : composition dans l'ordre des calques

- Compositeur agent intégré par `07d7d84` (source `0d68b70`), **30 tests ciblés** repassés dans le dépôt principal. Le rendu jusqu'au dernier masque contient désormais source et annotations dans leur ordre ; les annotations suivantes restent vectorielles au-dessus. Les objets restent sélectionnables via les nœuds de hit-testing, sans être redessinés au-dessus du masque ; l'aperçu transitoire couvre également les objets du préfixe composité.
- P05_BLUR_ORDER et P06_PIXEL_ORDER : **8/8 chacun**, sur application native et source 1920 × 1200. Texte initial 230 pixels rouges ; après masque 0, annuler rétablit 230, rétablir retrouve 0. Un rectangle plein ajouté après le masque reste visible au-dessus ; son annulation ne réexpose pas le texte. Ces contrôles ne constituent pas une garantie d'anonymisation universelle ni une qualification de l'export PNG (étape 11 toujours à faire).
- S63 pixelisation et S64 flou : **17/17 chacun** après raccordement du compositeur, dont contrôle de pixels pendant déplacement/redimensionnement et historique. Build natif et **275 tests Vitest + 13 scénarios appFlow** passent. Aucun écran reconfiguré ; contrôle global 4K toujours ouvert.
- Limites : les 30 tests Canvas valident les opérations, matrices, ordre, état et perte raster via contexte instrumenté, pas une comparaison graphique de toutes les formes/styles. Les géométries de chaque outil en présence d'un masque et la fluidité 4K restent à étendre à la non-régression ; aucun rapport final V1 déclaré.

### Mesures d'ouverture segmentées (diagnostic, pas correction de performance)

- E24_SPANS : 18/19 ; cinq traces cohérentes, mais précondition 4K absente (source 1920 × 1200). Les traces conservent `open_ms` historique et ajoutent `request_ms` depuis l'entrée `editor::open`, avant le snapshot. Ce second chrono inclut le snapshot, mais pas le temps d'acheminement du clic/CLI vers la commande.
- Marques séparées : module chargé, abonnement prêt, snapshot d'affectation, réception d'affectation, demande/décodage image et dimensions décodées, requête/réponse `quick_info`, début/fin Canvas source, attente RAF. Côté Rust : snapshot, origine pool, protocole PNG (octets/durée handler), entrée ready, placement, retrait topmost et retour de force_foreground. Horloges JS/Rust non soustraites entre elles ; `painted` reste un callback RAF, pas une preuve de présentation OS.
- E24 sur portable : médianes snapshot 0,35 ms, IPC infos 66,2 ms, demande image → décodage 76,0 ms, Canvas source 7,8 ms, attente deux RAF 6,6 ms, request_ms 169,49 ms. Ces segments se chevauchent ; ne pas en additionner les médianes ni extrapoler à la 4K. Cinq traces protocoles persistées à côté des cinq traces d'ouverture.
- Build natif, 245 tests Vitest, 13 scénarios appFlow et 7 tests Rust réussis. P1 et qualification 4K restent ouverts.

### Revue indépendante : deux défauts, correction du suivi en direct

- P1 reproduit sur la vraie application par `tests/mask_layers_harness.py` : P01_BLUR_LAYERS_RED et P02_PIXEL_LAYERS_RED échouent chacun sur le rendu masqué (4/5). Les 230 pixels rouges du texte initial restent à 236/231 après masque, au lieu d'être réduits sous 25 % ; annuler/rétablir fonctionne. PNG de contrôle et configuration sont conservés dans leurs dossiers de résultats. Ce test rouge est ajouté avant intégration du compositeur.

- **P1 ouvert** : l'aperçu actuel ne rasterise que la source, et laisse les textes/formes antérieurs au flou ou à la pixelisation nets. Ne pas présenter ces masques comme qualifiés pour les annotations superposées. Compositeur Canvas ordonné délégué dans `.worktrees/compositor`, sans UI ni tests natifs concurrents ; intégration et test de rendu sur texte encore à faire.
- **P2 corrigé sur portable** : aperçu raster transitoire synchronisé au déplacement et au redimensionnement, coalescé par RAF ; historique modifié seulement au relâchement. S55 rouge avant correction (zone cible encore lisible pendant le geste) ; S61 pixelisation **17/17**, S62 flou **17/17** après correction. Contrôles de pixels effectués bouton maintenu, pendant les deux gestes, pas seulement après validation. Source 1920 × 1200 ; aucune preuve de fluidité de ces effets en 4K.
- Le contrôle des poignées a révélé un autre défaut de géométrie : les callbacks retranchaient x/y directement au nœud Konva avant commit. Sur un déplacement strictement horizontal, la prop y ne changeait pas, donc React-Konva ne rétablissait pas sa position ; la poignée descendait/remontait hors de l'objet. La géométrie locale est désormais soustraite dans le calcul du modèle sans déplacer le nœud. S58/S60 conservés rouges ; S61/S62 confirment la poignée réelle et le redimensionnement correct.
- E23 : 13/14 ; tous les contrôles d'édition passent sur 1920 × 1200 (ouvertures 146,5–207,8 ms, p95 mouvement 16,8 ms), mais la précondition 4K échoue explicitement. Ce n'est pas une validation 4K.
- Suite : 245 tests Vitest et 13 scénarios appFlow passent ; build natif réussi. Le diagnostic indépendant confirme que retirer la lecture RGBA ne suffisait pas ; transport PNG, disponibilité du prewarm, décodage/Canvas/RAF et placement/focus restent à instrumenter séparément. L'ancien chrono commence après le snapshot et n'est pas un délai complet clic → fenêtre.

### Mise à jour : spotlight, flou et pixelisation aléatoire raccordés

- Helper aléatoire intégré sur `v1` par `5ce72ec` (source agent `4a7fd3c`) : 28 tests dédiés. La seed est enregistrée dans l'annotation ; le pavage irrégulier utilise des moyennes RGBA, pas un échantillonnage de pixels originaux.
- Spotlight S49 : 5/5 ; intérieur inchangé, extérieur assombri, historique. Intensité initiale 60 %, noir du DS existant : à valider par I0I0III0I.
- Flou S53 : 7/7 ; pixelisation aléatoire S52 : 7/7. Création clavier, pixels intérieurs modifiés, extérieur inchangé, annuler restaure les pixels originaux, rétablir reproduit les mêmes pixels masqués. Rayon/bloc initial 16 px physiques : à valider par I0I0III0I. L'original reste éditable ; aucune garantie d'export PNG irréversible n'est encore revendiquée (étape 11 non réalisée).
- Aperçu de confidentialité calculé en coordonnées document, bbox conservatrice pour une matrice non alignée aux axes ; le redimensionnement et la rotation des projets seront recontrôlés à l'étape 9. L'aperçu est limité aux régions masquées et évite le mélange alpha avec les pixels originaux par composition copy.
- S38/S42/S43/S47 ont détecté une variation extérieure d'un niveau RGB après la première opération raster, persistant après annulation, sans changement de zoom/origine. Le clipping seul ne l'a pas corrigée. Source Canvas commune à l'affichage et aux effets : S48 puis S52/S53 repassent avec égalité extérieure exacte. Les échecs restent conservés.
- Surligneur S54 : 6/6. Extraction des pixels repoussée au geste et limitée à 129 × 129 px, au lieu d'une lecture RGBA 4K au démarrage. La lecture initiale coûtait 179–285 ms dans E19 ; sa suppression seule n'a PAS suffi à rendre E20 conforme.
- Suite intégrée : **242 tests Vitest**, 13 scénarios appFlow et 7 tests Rust passent. Build TypeScript/Vite et build Tauri release réussis ; deux warnings Rust dead_code préexistants et avertissement identifiant `.app` conservés.
- Les derniers bancs S48–S54 sont exécutés sur **un écran 1920 × 1200 à 150 %**, avec coordonnées des tracés adaptées ; ce n'est pas une validation 4K/multi-écrans. Le banc enregistre configuration et facteur de géométrie dans chaque dossier de résultat.
- **Performance 4K toujours rouge / à reprendre** : E17/E18/E19/E20 dépassent 500 ms. E20 après extraction locale : 688,2 / 762,4 / 607,7 / 650,1 / 798,5 ms. Diagnostic natif sépare maintenant page prête, placement et fin de focus, sans changer la mesure totale ni son seuil.
- **Correction du compte rendu E22** : il affiche 13/13 et 143–188,7 ms mais sa capture est 1920 × 1200, malgré des libellés « 4K » figés dans l'ancien banc. Ce résultat ne valide pas la 4K. Précondition explicite >=3840 × 2160 ajoutée au banc pour empêcher cette fausse qualification.
- Les outils de l'étape 7 ont tous un contrôle de rendu, mais le jalon global et la non-régression 4K restent ouverts. Écrans détectés à la reprise : un seul écran portable ; aucune modification de configuration effectuée et aucune restauration multi-écrans déclarée. Étapes 8–12 non terminées ; pas de V2.

### Mise à jour : compteur, traits et recadrage

- Compteur natif S28 : 7/7, pastille numérotée, ajout séquentiel, suppression et renumérotation, historique.
- Crayon natif S25 : 5/5, points conservés et tracé lissé par le helper pur. Surligneur S27 : 6/6, transparence à 35 %, estimation locale de hauteur d'encre puis repli (20 px) sans OCR. Limites de l'heuristique : fonds complexes, accents séparés et texte incliné ; le banc natif sur mire n'est pas une validation sur tous les textes. Paramètres de base à valider par I0I0III0I.
- Recadrage natif C06 : 9/9, entrée via le véritable bouton Annoter, sélection libre, ratio carré, magnétisme à 8 px, masque extérieur et intérieur préservé, annuler/rétablir. Presets Libre / 1:1 / 16:9 / 4:3 et ratio numérique personnalisé, contrôles existants du DS. Recadrage non destructif stocké dans doc.crop ; l'export recadré relève encore de l'étape 11.
- Les helpers des agents sont intégrés (lissage 7582da8, recadrage 2f04f26). Suite complète : 209 tests Vitest et 13 scénarios appFlow réussis.
- E16 avant raccordement du crop : 13/13, ouverture 311,8 à 419,3 ms sur cinq mesures, p95 déplacement 16,8 ms.
- Les lancements CLI du nouveau banc crop C01, C02 et C04 ont expiré avant editor_open ; C03 a atteint le contrôle rouge du crop. C05/C06 utilisent l'action réelle Annoter et passent. Ce changement de déclencheur ne prouve pas que le défaut CLI intermittent est corrigé ; il reste à qualifier.
- Étape 7 encore incomplète : spotlight, flou et pixelisation à raccorder. Un helper de pixelisation aléatoire est en préparation dans un worktree isolé ; aucune validation de l'étape 7 n'est déclarée.

### Mise à jour : texte et fiabilité intégrés

- Snapshot Rust intégré (`d347dbc`), 7 tests Rust repassés dans le dépôt principal. Chaque éditeur conserve PNG, vignette et infos par propriétaire ; la limite des captures restaurables reste cinq. Le scénario d'éviction est couvert par tests Rust, pas encore par un stress natif multi-fenêtres.
- Outil Texte raccordé : rectangle tracé, contenu éditable, taille et sept styles. Contrôles réutilisés : Input et Segmented du DS. Noms techniques des styles conservés via les libellés accessibles ; boutons numérotés 1 à 7. À valider par I0I0III0I ; saisie multiligne via l'interface pas encore fournie.
- Banc texte S21 : 27/27 (création, historique, sept styles sélectionnés avec rendu raster visible, contenu remplacé par « Validation V1 »). Les silhouettes complètes et la fidélité typographique ne sont pas validées par ce simple contrôle de présence de pixels.
- Le build natif incluant les deux correctifs de fiabilité réussit. Banc éditeur E15 : 13/13 ; cinq ouvertures 296,4 / 222,4 / 230,8 / 223,5 / 219,1 ms ; p95 déplacement 17 ms. Le dépassement E14 reste conservé et sa cause n'est pas attribuée aux correctifs.
- Capture A9 : 9/10, échec de comparaison d'une zone d'interface système sur le grand cas du portable, zéro différence sur les pixels de mire. Rapport conservé. Nouvelle passe A10 : 10/10, délai écran figé maximal 177,3 ms ; mémoire au repos 135,7 Mo. Configuration toujours deux écrans à 150 %, portable sous le principal.
- Suite intégrée : 181 tests Vitest et 13 cas appFlow réussis. Étape 7 encore incomplète : compteur, crayon, surligneur, spotlight, flou, pixelisation et recadrage à raccorder.

### Fiabilité de l'affectation de capture à l'éditeur

- Course reproduite de façon déterministe après extraction de la logique existante : le snapshot était demandé avant que `listen` soit effectivement inscrit. Quatre tests de régression rouges avant correction, verts après.
- L'abonnement est maintenant attendu avant de relire l'affectation ; le démontage nettoie l'écoute et ignore les réponses tardives. Les erreurs d'abonnement sont remontées.
- Suite intégrée : 181 tests Vitest et 13 cas appFlow réussis ; build TypeScript/Vite réussi.
- Reconstruction Tauri pour le contrôle natif de ce correctif interrompue par le délai de 300 s pendant des compilations Rust concurrentes. Aucun succès natif ni gain de latence attribué à ce correctif à ce stade. La reconstruction et le banc S17 restent à exécuter.
- Une seconde correction est déléguée dans un worktree isolé : conserver l'image et les infos tant que leur éditeur est ouvert, sans dépendre des cinq captures restaurables. Non encore intégrée.

- Modules des agents intégrés sur `v1` : géométrie des quatre flèches (`a5b18be`, 19 tests ciblés) et rendu Canvas des sept textes (`4c51cf7`, 21 tests ciblés). Le module texte n'est pas encore raccordé à l'interface : il n'est pas une fonctionnalité livrée.
- Ligne et flèches raccordées à l'éditeur. Style choisi avec le composant Segmented existant ; courbure réglable par les deux coordonnées de contrôle, avec les champs Input existants. Aucun nouveau composant du design system. Ce mode de réglage est à valider par I0I0III0I.
- Banc natif ligne S11 : 4/4. Banc natif flèches S16 : 15/15 (tracé, annuler/rétablir, changements de styles simple/courbe/double/fine, pixel sur la courbe, triangles des deux têtes, modification du point de contrôle). L'épaisseur fine est contrôlée dans les tests de géométrie ; sa finesse raster n'est pas mesurée par le banc natif.
- Saisie numérique du banc : Unicode SendInput, pour ne pas dépendre des touches de la rangée numérique AZERTY.
- Suite intégrée après raccordement : 177 tests Vitest et 13 cas appFlow réussis ; build Tauri release réussi (deux warnings dead_code déjà présents).

- Suite automatique : 137 tests Vitest et 13 cas appFlow réussis.
- Banc éditeur E14 : 12/13. Les fonctions et le déplacement 4K passent (p95 16,9 ms), mais l'ouverture mesurée vaut 818,9 / 585,4 / 533,5 / 523,2 / 490,3 ms et dépasse le plafond de 500 ms. Ce résultat reste rouge : les mesures antérieures de l'étape 6 ne suffisent pas à fermer le contrôle courant. Refaire la mesure hors compilation des agents, puis diagnostiquer si le dépassement persiste ; ne pas relâcher le seuil.
- Une exécution S08 a échoué avant l'ouverture (capture non arrivée) ; relance S09 réussie. Ce défaut intermittent du chemin capture/ouverture reste à qualifier.
- Étape 7 non terminée ; aucun rapport de fin V1 émis.
