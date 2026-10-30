# Recette UI/UX V1 — observation native partielle, non qualifiée

Référence : condition de fin de `GOAL_V1.md`. Revue statique sur `0c8910b`, sans observation native. L'identité des composants DS copiés ne prouve pas la conformité de leur assemblage. Les étapes 11/12 et leurs nouveaux écrans doivent être inclus après intégration.

Sources : `design/promptshot-ui/README.md`, CSS/composants/Showcase et quatre exports HTML sous `design/export-claude-design/` (Design System, Écran par feature, Parcours, Prototype). Identifiants ci-dessous : planches retrouvées dans les manifestes HTML par le réviseur. Les écarts de capture, Quick Access et inspecteur ont été relus directement par le parent.

## Première comparaison native — éditeur (avant corrections)

- Binaire construit après `955eb1c`, données SYNTH uniquement. Banc `tests/ui_review_harness.py --armed --label UI03_EDITOR` : fenêtre par défaut **1009,33 × 631,33 CSS**, puis client minimal exact **720 × 480 CSS**, mise à l'échelle 150 %. Aucune configuration d'écran changée. Captures et observations dans `tests/out/ui-review/UI03_EDITOR/`. UI01 est un échec de décodage OEM de tasklist avant lancement ; UI02 a capturé une taille légèrement inférieure au minimum car les bordures natives n'étaient pas ajoutées. UI03 corrige ce prérequis ; ne pas utiliser UI02 pour qualifier la taille minimale.
- Référence réellement rendue : planche Annotate `b3114751-6834-44ae-a18a-8619b79a9c0f`, extraite sans modification du manifeste HTML fourni, screenshot `tests/out/ui-review/UI02_EDITOR/reference-editor.png`. Rendu Edge headless avec profil de test isolé ; le profil personnel verrouillé n'a pas été fermé ni utilisé.
- **Écarts observés, toujours ouverts** : l'inspecteur commence par IMAGE et plusieurs longs paragraphes, au lieu d'outil/sélection → STYLE → COULEUR → IMAGE → CALQUES. Chemin du projet coupé et défilement horizontal indésirable. Actions rotation/miroirs empilées, propriétés de l'outil repoussées sous la zone visible. Nom du fichier/statut absents de la barre de titre. À la taille minimale, barre d'outils coupée par le panneau droit, et infobulles simultanées/décalées à examiner. Ce sont des défauts de fidélité/accès, pas des fonctions V2 manquantes.
- Le scan des rectangles dans le seul viewport ne trouve aucun débordement horizontal ; **cela ne prouve pas l'accès aux outils**, car il ne détecte pas leur occultation par un ancêtre ou un autre panneau. Les captures montrent la coupure. Ne pas transformer ce scan en test de conformité vert.
- La hiérarchie Copier primaire blanc / Exporter secondaire correspond au modèle et n'est pas un défaut à corriger. De même, l'espace libre du canevas dépend de la petite image SYNTH et ne suffit pas à démontrer un défaut de zoom.
- Sorties intégrées : vérifications natives PNG/copie/OLE acceptation, refus et Échap réussies (voir DECISIONS étape 11). Quick Access erreurs/focus corrigés et testés automatiquement ; leur recette visuelle et clavier native reste ouverte. Réglages en cours d'intégration isolée. Aucune conformité complète ni clôture V1 revendiquée.

## Correction et contre-vérification — ajustement de zone

Le défaut P1 de confirmation au relâchement a été reproduit nativement (A01_ADJUST_RED) et par un test de composant React. Après correction, A02_ADJUST_GREEN puis **A03_ADJUST_KEYS 10/10** vérifient le maintien de la sélection après relâchement, l'ajustement par flèches et poignée, les pixels exacts après Entrée, puis deux annulations/réouvertures au clavier sans clic. La capture `tests/out/area-adjust/A03_ADJUST_KEYS/after-release.png` montre huit poignées, dimensions et bouton Capturer ; le rapport atteste le geste et l'absence de capture prématurée. Non-régression capture A14_ADJUST 10/10 et loupe L13_ADJUST 7/7, mémoire 114,3 Mo. Voir DECISIONS pour périmètre physique et mesures. Ce parcours est contre-vérifié ; la comparaison complète des styles/états de capture au modèle reste à terminer.

## Contre-vérification Quick Access — focus clavier et erreur d'enregistrement

Q22_RELEASE_FEEDBACK **8/8** vérifie sans instrumentation navigateur la pause au clavier au-delà des 3 s et entre boutons, l'échec réel d'une destination SYNTH non-dossier et sa récupération avec pixels exacts. Les captures Windows ne montrent pas Quick Access, volontairement exclu par WDA : les images Q18 ne sont donc pas des preuves visuelles de la carte.

Le rendu de sa **WebView native réelle** est capturé en mode explicitement instrumenté (CDP local, WDA conservé). Q20_TOAST_OVERFLOW_RED a révélé le rognage de 442,125 CSS dans une fenêtre de 442 CSS, avec deux scrollbars. Mesure native corrigée par arrondi supérieur du rectangle réel ; test React RED→GREEN. Q21 et **Q23_RETRY_GREEN 12/12** : focus DOM attesté, message complet avec Réessayer, absence de débordement de document, bouton Infos entier ; clic SendInput sur Réessayer et fichier identique aux pixels attendus. Captures/DOM/rapports : `tests/out/quick-feedback/Q23_RETRY_GREEN/` ; comparaison avant/après : Q20 et Q21. Ces observations concernent une carte moyenne sombre à 150 % ; la pile complète en erreur, les autres tailles/thème clair et la reprise à la sortie du focus restent ouverts. Ne pas utiliser le canal CDP pour revendiquer les budgets de production.

## Priorités avant livraison

Toutes les lignes sont **à traiter / à qualifier** ; aucune case verte implicite. P1 = parcours V1 incomplet ou écart à résoudre avant livraison. P2 = fidélité/présentation ou arbitrage à consigner.

| Priorité | Sujet et référence | Écart statique / action attendue |
|---|---|---|
| P1 | Sorties éditeur — Annotate sombre `b3114751-6834-44ae-a18a-8619b79a9c0f`, prototype bloc 8 | Glisser / Exporter / Copier absents du principal audité. Étape 11 en préparation isolée : vérifier son intégration, boutons DS, états occupé/succès/erreur et vrais pixels exportés. |
| P1 | Réglages — `7193983b-8794-4a80-a5b9-94fb556e2a1b`, parcours 4.5 `4996eefd-c619-4867-90a2-f6718d88f8e3` | Composant Settings présent mais route, montage et entrée tray absents. Étape 12 : accès, onglets V1, sauvegarde/annulation/persistance et erreurs des champs. |
| P1 | Sélection de zone — `e3f23b2a-0072-42c0-bb33-f6ea4a04eb70`, parcours 1.3 `e8417765-fe8b-4c1d-b49a-8399e29abf6e` | `AreaSelect.tsx:90–95` confirme au relâchement d'un nouveau tracé, sans phase normale d'ajustement par poignées (`110–114`). Comparer le parcours réel au modèle et corriger ou justifier explicitement ; ne pas prendre le commentaire du code comme preuve. Refaire bancs capture si comportement changé. |
| P1 | Quick Access erreurs — États transverses `56f27f40-029e-496f-83db-1a184824f2cb` | `QuickAccess.tsx:106–114` ne traite pas les rejets des actions asynchrones. Donner un retour DS persistant et une reprise pour écriture impossible, copie ou ouverture éditeur en échec ; bloquer les doubles actions pendant traitement. |
| P1 | Style éditeur — planche Annotate / Showcase | Épaisseur fixe et aucun contrôle général de style. Réutiliser Slider pour épaisseur, objet sélectionné et prochains tracés avec historique. Examiner rayon/ombre du modèle : omission à arbitrer, pas automatiquement à classer V2. |
| P2 | Inspecteur — Annotate / prototype bloc 8 | Le principal commence par Image + aide longue, avant outil/sélection/couleur. Rétablir la hiérarchie du modèle avec sections existantes ; actions image groupées, L/H compacts et mono, panneau défilable sans contrôle inaccessible. |
| P2 | Nom du projet — parcours 2.4 `74f2d207-a775-4aeb-8202-172ccc217ee0` | Titre générique/horodaté ; nom du .pshot et statut dans un paragraphe d'inspecteur. Présenter nom et statut dans TitleBar / meta ; tester noms longs et états modifié/enregistré. |
| P2 | Palette — section Couleur Annotate | Spectrum DS conservé, mais neutres blanc/noir non directement disponibles et composition différente du modèle. Utiliser les tokens existants ; rapprocher favoris/pipette/hex du modèle sans remplacer Spectrum ni créer des couleurs de chrome. |
| P2 | Quick Access clavier | Décompte suspendu au survol/infos, pas au focus clavier (`76–86`). Suspendre tant que focus dans la carte ; recetter Tab puis attente dépassant le délai et reprise à la sortie du focus. |
| P2 | Restauration QA — États transverses / prototype closeQA | Entrée tray présente, pas le toast Restaurer ; restauration sur écran du curseur, pas écran d'origine. Corriger ou consigner l'écart explicitement. Ne pas confondre cette fonction V1 avec l'historique V2. |
| P2 | Dépôt d'images — États transverses | Combinaison toujours à droite et aide dans l'inspecteur, au lieu d'indication dans le canevas / côté déterminé au dépôt. Simplification déjà consignée dans DECISIONS ; comparer et justifier ou aligner, sans étendre vers un outil de composition V2. |

## Captures et parcours natifs obligatoires

- Capture zone : tracé, relâchement, ajustement, poignées, déplacement, Entrée/Échap ; fenêtre : survol/titre long/validation/annulation ; minuteur : décompte, Maintenant et annulation.
- Quick Access : repos, survol, focus clavier, infos, copie/enregistrement, échec et récupération, fermeture/restauration. Comparer carte et disposition aux planches.
- Éditeur : chaque outil et sélection, inspecteur, épaisseurs/styles, palette, transformations, import, projet ouvert/enregistré/modifié, confirmations et erreurs, sorties et Drag me.
- Réglages : tous les onglets V1, thème clair/sombre, champs valides/invalides, raccourcis, persistance et annulation.
- Contrôles transverses : disposition/espacements/typographie/tokens/icônes, contraste/focus, hover/pressed/disabled/loading/error, noms longs, fenêtre minimale, accès par défilement et clavier, infobulles. Examiner le cadrage Canvas (marge d'ajustement 48 px dans le code contre 24 px dans une planche DS) avant toute modification.
- Preuves : utiliser seulement données SYNTH ; conserver capture native, référence correspondante, résultat, défaut/correction et contre-vérification. Distinguer tests logiques/DPI simulés et topologies physiques réellement disponibles. Pas d'exigence de posséder toutes les résolutions physiques.

## Omissions légitimes

V2 : All-In-One, arrière-plans, fenêtre avec fond/transparence, OCR anglais/français et QR, historique 30 jours. V3 : épinglage/verrouillage et captures défilantes. Les omettre ne justifie pas de retirer une fonction V1 (restaurer, éditer, exporter, palette, projet, réglages et thèmes).

Cette matrice prépare la recette ; **aucune conformité visuelle native n'est revendiquée** avant comparaison des captures réelles après intégration et correction.
