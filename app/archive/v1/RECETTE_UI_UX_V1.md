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

## Contre-recette après intégration réglages / éditeur

`b248c2f`, `42cb6e2` et `97b28fe` sont intégrés. Les captures natives `UI05_INTEGRATED_EDITOR` confirment l'inspecteur réordonné, les transformations groupées et le titre du projet. Le test DOM headless ne suffisait pas : `UI07`/`UI08_NATIVE_KEYS_RED` détectent au minimum un Spotlight focalisé mais encore coupé lors de **Tab réel**. Après révélation explicite du contrôle focalisé, **`UI09_NATIVE_KEYS_GREEN` 32/32** : géométrie/ancêtres/occlusion, Début/Fin et chacun des 13 outils activés à **1010 × 632** et **720 × 480 CSS**, véritable WebView native, vraies touches SendInput. Captures Windows avant le parcours et captures WebView après, observations et rapport par taille sont conservés sous `tests/out/ui-review/UI09_NATIVE_KEYS_GREEN/`. L'EXE est lié au SHA-256 `1ff3e327b86514b369dd145858ffd7cb66d8eb6f8f4a24b255c333b9bd628fab`. Les opérations DOM du validateur complètent, mais ne remplacent pas, les touches natives et l'examen visuel.

Réglages : **`S02_FINAL_EDITOR` 15/15**, captures réelles six onglets sombres et Général clair, brouillon/sauvegarde/annulation et refus d'une fermeture Windows WM_CLOSE avec modifications. Le fichier de préférences SYNTH est relu après sauvegarde ; thèmes, format et loupe sont effectivement persistés. Aucun changement du registre ou installation. Ouverture par IPC réel et activations DOM/CDP : le geste physique du menu tray, l'ensemble des champs/erreurs/raccourcis et le démarrage de session ne sont **pas** qualifiés par ce banc. L'examen visuel des captures Général sombre/clair ne trouve pas de contrôle coupé dans ces états ; ce n'est pas une conformité globale de tous les états aux modèles.

Non-régression courante : **A16 10/10, L14 7/7, M13 4/4, E30 SYNTH 4K 19/19**, repos 113,9 Mo. Copie/PNG/OLE natifs réexécutés **38/38**, avec un groupe non qualifié explicite (visuel complet, trois applications externes et performances de ce banc). Quick Access Q25 **10/10** sans drag externe. Voir les mesures et limites dans DECISIONS. Toutes ces données sont SYNTH ; pas de reconfiguration d'écran dans cette passe.

## UI13 — lanceur éditeur lié à l'ownership et Job privé

`UI13_OWNED_JOB` : **32/32 contrôles natifs** sur R1, viewports **2736×1143 et 720×480 CSS**. Le parent réutilise maintenant `native_window_owner` : lancement suspendu/Job avant reprise, choix de la fenêtre par identité, attestation avant appels Win32 et premier plan vérifié avant capture. Le cleanup ne tue plus un PID : handles/job, puis relecture `cleanup.json` positive (app/descendants/job vide). Cinq tests inertes du raccord passent après reproduction de trois défauts comportementaux sur les vrais points d'appel. Revue indépendante du raccord non encore obtenue.

Deux écrans de nouveau disponibles dans ces observations : principal 3440×1440 à 100 %, portable 1920×1200 à 150 % sous le principal. Aucun DPI/topologie modifié par le banc ; ne pas confondre ce retour matériel avec une restauration prouvée des deux écrans à 150 %. Le défaut de timeout broker rapporté séparément reste ouvert : succès normal de UI13 ≠ garantie sur toutes les pannes.

### Contre-vérification du cleanup UI13

La revue initiale du raccord a refusé l'approbation : rapport potentiellement faux vert si `api.close` échoue, absent si le handle Popen échoue. Deux défauts effectivement reproduits en RED, puis `finally` corrigé ; **13/13 tests inertes verts** couvrent désormais fermetures, publication, conservation de l'erreur primaire, lectures Win32 et barrière identité/premier plan avant capture. Preuve `tests/out/ui-review/cleanup-fix/result.json`. Contre-revue indépendante en attente ; **UI13 reste une ancienne preuve native de chemin normal**, pas une qualification native des pannes injectées. SendInput reste global/non atomique.

## UI14/UI15 — nouvelle exécution native, gate thème encore ouverte

**UI14_CLEANUP_REVIEWED 32/32** sur R1 avec le banc intégré ; cleanup app/arbre/Job vide relu positif, tasklist sans PromptShot, inventaire d'affichage identique après sérialisation comparable. Deux viewports contrôlés ; pas de modification d'écran.

**UI15_LIGHT_REFERENCE** : réglages privés light et capture claire, mais les deux rapports du checker annoncent dark. L'assertion indépendante rejette cette incohérence malgré les 32 contrôles géométrie/clavier verts. Le checker `editor-layout-check.js`, conçu pour headless, modifie les classes du body et nomme le thème selon le hash : **ne pas qualifier le thème sur cette base**. Correction du banc en cours, preuves originales intactes. Le minimum montre des régions défilantes toolbar/inspecteur, un titre ellipsé et un chemin d'état tronqué ; couleur/contraste et conformité au modèle restent à qualifier. Aucun défaut de rendu produit déduit du seul thème mal nommé.

## UI16/UI17 — checker sans mutation de thème, nouvelles preuves claire/sombre

**8/8 tests de régression Node** réexécutés après correction : lecture du scope DS appliqué, aucune mutation des classes/attributs existants ; bootstrap hash réservé au HTML offline. **UI16 light 32/32 et UI17 dark 32/32** réellement exécutés, thèmes relus dans chaque viewport ; cleanup app/arbre/Job et inventaire écran relus positifs, aucune instance restante selon tasklist. **Revue indépendante du correctif approuvée**, hashes vérifiés ; intégré dans `9ed264d`, sans push. La revue n'est pas une nouvelle exécution native ni une validation graphique globale.

Viewports réellement observés **1522×952 et 719×480 CSS**, pas les dimensions de UI14 ; ne pas cocher le minimum exact 720×480 sur cette base. La capture desktop initiale présente des zones noires et ne montre pas toute la fenêtre. Le PNG natif CDP est complet ; sa copie ramenée de DPR1,5 à 1 est comparée au modèle clair fourni dans `UI16_LIGHT_OBSERVED/reference-vs-native-light.png`. Original 2283×1428 et référence originale conservés ; pas de preuve de pixel-perfect ou de contraste par ce montage. Agrégation/hashes dans `tests/out/ui-review/theme-fix/native-verification.json`.

Titre, toolbar, inspecteur et ses sections, Exporter/Copier et calques sont effectivement présents. Les écarts de contenu SYNTH/sélection/historique ne sont pas des défauts de design. Présentation de Glisser/statut/palette/favoris/aide de dépôt et propriétés graphiques restent ouvertes ; les actions de projet et avertissements de confidentialité répondent au périmètre V1. La source confirme un `title` de pied avec état/chemin complet : la troncature visible seule ne prouve pas l'absence de recours. **UI15 reste non qualifié ; gate graphique globale toujours ouverte.**

## UI18 — minimum exact et examen de la vraie capture sombre

Après correction du banc pour conserver la position du moniteur (`07e1c26`, `SWP_NOMOVE`), **32/32 contrôles natifs** sur R1, minimum DOM **720×480 CSS** à 100 %, cleanup app/arbre/Job vide et topologie inchangée relus. Anciennes preuves UI16/UI17 à 719×480 conservées. L'image réelle `tests/out/ui-review/UI18_STATIONARY_MINIMUM/keyboard-minimum.png` a maintenant été **ouverte et examinée**, puis comparée structurellement au modèle sombre fourni `REF_V1_02/editor-dark.png`. Dimensions et hashes calculés dans `visual-sources.json`, constats détaillés dans `visual-comparison.md` du dossier UI18.

Hiérarchie et rôle visuel de Copier/Exporter/accent présents ; aucun contrôle visiblement recouvert dans l'état capturé. Toolbar et inspecteur défilés après les touches natives : le haut hors champ n'est pas une absence fonctionnelle. Titre et chemin tronqués ; texte complet du statut confirmé en `title` dans la source, survol non testé. **Écart confirmé supplémentaire de localisation : « Drag me » dans le pied contre « Glisser » dans le titre du modèle**, source `src/editor/Editor.tsx:719`. Ce point reste ouvert avec le placement déjà relevé. Pas de nouvelle couleur/composant, correction produit ou build dans cette passe.

Viewports et sélections différents : aucune égalité pixel, mesure de contraste ou conformité graphique globale déduite. La contre-épreuve minimum à 150 %, les autres écrans/états et les écarts antérieurs restent distincts.

## UI20 — Glisser déplacé et localisé, écart ciblé corrigé

Correction `4da42d3` : même bouton DS et même handler OLE, libellé français, titre avant Exporter au lieu du pied. Nouveau binaire R2 SHA-256 `d22662dcc779c7a731e6d3a2b359036d88fb13bee329ee1b4730705909852969`. **481 tests Vitest + 13 appFlow verts** ; build frontend et Tauri release réussis. UI19 est un échec de précondition conservé (éditeur non ouvert après build Cargo direct, cleanup positif) ; UI20 utilise le build Tauri normal.

**UI20_HEADER_GLISSER 32/32** : viewports DOM 2736×1143 et 720×480 CSS ; positions natives relues, un seul Glisser avant Exporter et entier dans le header, pas de Drag me. Vraie image `keyboard-minimum.png` ouverte/examinée : Glisser/Exporter/Copier séparés, aucun chevauchement visible avec les contrôles de fenêtre, pied sans action anglaise. Cleanup et topologie inchangée vérifiés dans `tests/out/ui-review/UI20_HEADER_GLISSER/verification.json`.

Écart ciblé de libellé/placement corrigé. Réception OLE, réseau, performances et autres écarts graphiques non requalifiés sur R2 ; les résultats R1 restent liés à leur ancien hash.

## UI21 — comparaison native claire sur R2

**UI21_LIGHT_R2 32/32**, même R2 que UI20, préférences privées explicitement light ; thème DOM lu light aux deux tailles, minimum 720×480 CSS, Glisser unique dans le titre. Fermeture app/arbre/Job et topologie inchangée relues. Agrégation programmée UI20+UI21 : **64 contrôles**, sombre/sombre puis clair/clair, sans réattribuer les résultats R1. Preuves et empreintes d'images : `tests/out/ui-review/drag-header-fix/r2-theme-verification.json`.

La vraie capture `UI21_LIGHT_R2/keyboard-minimum.png` et le modèle `REF_V1_02/editor-light.png` ont été ouverts/examinés. Structure titre/outils/canevas/inspecteur/pied, Glisser avant Exporter et Copier primaire noir concordent structurellement ; accent bleu d'état visible, focus distinct de l'outil sélectionné. Pas de chevauchement visible des actions ou de contrôle interactif tronqué dans cette vue ; titre et chemin ellipsés, régions défilées après les touches. Pas de mesure de contraste/couleur/espacement ni d'égalité pixel ; états et viewports différents. Survols, sélection/palette et autres écrans non qualifiés implicitement. Réception OLE et réseau R2 demeurent distincts.

## OLE_R2_01 — geste Glisser réellement reçu après déplacement dans le titre

**3/3 cas natifs sur R2**, pas d'émulation HTML : pression gauche réelle sur Glisser du header, source HWND/identité et premier plan attestés, déplacement vers de vraies cibles COM SYNTH. Acceptation avec CF_HDROP/fichier reçu, refus sans fichier reçu, Échap maintenu pendant le pompage OLE sans dépôt supplémentaire. PNG reçu privé 624×164, inspection canonique et trois points oracle exacts ; pas d'oracle sur tous les pixels. Cleanup app/arbre/Job et topologie inchangée relus dans `tests/out/ui-review/drag-header-fix/OLE_R2_01/report.json`.

Le banc refuse une app préexistante et utilise les handles/Job privés, sans l'ancien taskkill par nom. Aucune application personnelle ni modification d'écran/registre/pare-feu ; profil WebView habituel non redirigé. La réception ciblée OLE sur R2 est acquise dans ce périmètre. Les trois applications externes, les dialogues de sortie/copie système, le réseau et les performances ne sont pas requalifiés par ces trois cas.

## REF_V1_02 — références capture, Quick Access et éditeur sombre/clair

Quatre rendus **réels des pages fournies**, sans réécriture HTML/CSS : `tests/out/ui-review/REF_V1_02/{area,quick,editor-dark,editor-light}.png`. Trace des entrées du manifeste, hashes source/pages/PNG et vérification du contenu dans `index.json` ; examen et limites dans `comparison.md`. Profils headless distincts, 1440×1000, DPR 1 ; la bande hors scène sous y≈900 n'est pas un défaut produit.

Éditeur sombre : hiérarchie partiellement comparée à la capture native R1 UI13 existante ; pas de nouveau parcours natif, de preuve de couleur/contraste ou d'égalité géométrique, les états et viewports étant différents. Rayon/ombre de rectangle, position de Glisser, présentation palette/favoris demeurent des écarts ouverts ; aucun ajouté ni arbitrairement reclassé V2. Les trois autres rendus n'ont pas de nouveau comparateur natif dans cette passe. **Cette préparation n'acquitte aucune des cases natives manquantes.**

## Comparaison visuelle Réglages — R1, modèle fourni contre vraie WebView

Référence : page « PromptShot — Réglages », entrée `7193983b-8794-4a80-a5b9-94fb556e2a1b` de `design/export-claude-design/PromptShot - Design System - Ecran par feature.html`. HTML embarqué décompressé **sans modification**, rendu dans Edge headless avec profil de test privé : `tests/out/ui-review/REF_SETTINGS01/reference-settings.png`. Le navigateur a effectivement produit cette image ; ce n'est pas une reconstruction du modèle. Cette référence statique ne vaut pas essai du produit.

Comparaison côte à côte : `reference-vs-native-dark.png`, modèle à gauche, `settings-ui/S05_CANCEL_VERIFIED/dark-General.png` à droite. Cadre modèle recadré sur `(200,60)-(1240,840)`, soit **1040×780**. La vraie capture native est **1560×1170** à 150 % ; réduction à **1040×780 CSS** pour comparer la disposition. **Pas d'égalité de pixels, pas de mesure de couleurs/contraste à partir de cette réduction.** Les originaux sont conservés.

Constats visuels, complétés par lecture de `src/windows/Settings.tsx` :

- Même structure titre, sidebar, titre Général, groupes Apparence/Enregistrement, thème segmenté, toggle, dossier et PNG/JPG ; aucune coupure visible de ces contrôles à la taille observée.
- Raccourci et Quick Access ne sont **pas absents fonctionnellement** : les captures natives `dark-Raccourcis.png` et `dark-Quick_Access.png` ont été examinées. Raccourci de capture unique visible ; fermeture automatique, position et taille présentes, entières et lisibles. Elles sont réparties dans des onglets dédiés plutôt que répliquées dans Général. Cela reste une différence de composition du modèle, pas une raison de réclamer All-In-One ou OCR en V1.
- **Écarts restant à lever avant de revendiquer une fidélité complète** : recherche sidebar absente ; raccourci en champ texte monospace et non en keycaps/capture de combinaison ; fermeture automatique en champ numérique et non liste déroulante. Aucun composant/couleur n'a été ajouté pour masquer ces différences, aucune approbation utilisateur n'est présumée.
- Différences de disposition également visibles : marges internes des groupes décalées du titre, espacement plus aéré et pied transactionnel placé après le contenu (grand vide dessous). L'ajout documenté Enregistrer/Annuler ne valide pas à lui seul ces choix de placement. L'aide Format explicite la portée Quick Access et les exports PNG ; la version est montrée dans À propos, pas dans le sous-titre Général.
- Le chemin long est tronqué visuellement, **mais son texte complet et `title={settings.saveDirectory}` sont présents dans le DOM source** : ne pas rapporter à tort une disparition de la valeur. Survol/lecteur d'écran non qualifiés par ces seules images. ON/OFF du démarrage et `0` de durée Quick Access sont des états SYNTH, pas des divergences de fonctionnalité.
- Arrière-plan, Historique, OCR et All-In-One restent exclus V2. Les différences de contenu de ces éléments ne sont pas des défauts V1. Les images d'état normal ne prouvent pas la gestion réelle des conflits Windows ni la fermeture au délai choisi.

**Bilan : comparaison de référence maintenant effectivement faite, conformité visuelle globale toujours NON prononcée.** Les écarts sont conservés pour correction ou arbitrage de périmètre ; aucun début V2, aucune modification produit dans cette passe.

## Priorités issues de la revue statique (historique à compléter)

Les lignes ci-dessous décrivent les **écarts de la revue statique initiale**, pas l'état actuel du code. Les corrections et contre-vérifications ci-dessus priment : sorties, réglages, ajustement, épaisseur, inspecteur, titre et erreurs/focus Quick Access sont désormais intégrés et partiellement qualifiés. Les états non parcourus, références non comparées et omissions non arbitrées restent ouverts. P1 = parcours V1 incomplet ou écart à résoudre avant livraison ; P2 = fidélité/présentation ou arbitrage à consigner. Aucune case verte globale implicite.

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
