# I04 — qualification native SYNTH bornée

## Résultat

**PASS natif borné : scroll réellement automatique vertical puis horizontal, sans action d'acquisition ; PNG Quick strictement exacts ; annulation sans résultat ; flottante à 50 %, vrai drag taille appliqué au relâchement, clic image puis flèches physiques, clic traversant physique et récupération par le NOUVEAU bouton natif indépendant ; fermeture flottante ; croix Réglages puis réouverture utilisable.**

**Campagne globale exit 1 conservé : collision d'un nom de reçu du banc après le Stop du retrigger.** Le quatrième parcours a réellement démarré, défilé, terminé et créé une carte ; son export/oracle ne sont pas exécutés. Deux diagnostics sauvés, pas de relance pour repeindre le résultat. Aucun nouveau défaut produit établi. Ni acceptation utilisateur ni clôture globale V3.

## Identité et admission

- EXE inchangé : `app/tests/out/v3-integrated-04/cargo-target/release/promptshot.exe`.
- SHA256 **avant lancement, après cleanup et analyse : `3cbfc8a656a2b954fba29348c66138112697ef4e01a79f1337c6deea443a0da2`**.
- Namespace privé vérifié inutilisé avant launch : `dev.promptshot.qa.v3.integrated04.388c962d0eae4b8ba222aa5c8d1dc17a`, identifier présent dans les octets EXE. Config, history, profils WebView, exports et temp exclusivement sous la nouvelle feuille `tests/out/v3-i04-native/campaign/`.
- Recherche processus avant toute interaction : CIM puis Python312/psutil ne trouvent **aucun PromptShot**, donc aucun I03 utilisateur à toucher. Aucun processus personnel arrêté.
- Primaire unique **PID 20516**, FILETIME **`134382720930155409`**, créé suspendu et assigné au Job possédé avant resume. Le `candidate.application_launched=false` inclus dans le reçu est l'historique du build ; `campaign_started=true` et custody prouvent ce lancement neuf.
- Vérification finale : **264/264 fichiers du manifeste `source-final.json` I04 identiques**, aucun drift ; pins des bancs exécutés identiques. Aucun rebuild ni modification produit.
- Topologie observée, non modifiée : principal **3840×2160 à [0,0], scale 1.5**, secondaire **1920×1200 à [969,2160], scale 1.5**. Initiateur `overlay-1` sur principal. Cela ne qualifie pas les transferts de sélection entre écrans.

Prérequis lus : `V3_INTEGRATION_04.md`, `V3_FEEDBACK_ACCEPTANCE.md`, rapports auto P1/recovery et recettes native/finish I03. Skills desktop/computer-use/scroll chargées. Réemploi des bancs I03 finish, du collecteur de profils corrigé et des gardes Job/HWND/CDP existantes ; aucune nouvelle infrastructure produit.

## Scroll automatique : parcours atteints

SYNTH opaque plein écran possédé sur chaque moniteur ; rectangle utile physique **[80,80,640,480]** sur principal. Cible Tk déterministe à coordonnées RGB indépendantes, offsets **0 / 240 / 480**. Lecture physique GDI indépendante de chaque vue déplacée : zéro pixel source différent. Les PNG Quick enregistrés sont sauvegardés puis redécodés/comparés intégralement à l'oracle, alpha 255 inclus, sans masque ni tolérance.

**Le runner atteint n'appelle aucune acquisition produit.** Le véritable raccourci global et la sélection sont des SendInput physiques ; Défilement/axe/Capturer/Arrêter/Annuler/Enregistrer sont les vrais handlers React via CDP et les IPC natifs. Après Capturer, seul le canvas Tk défile ; timer, GDI, registration, assemblage et encodage sont ceux de l'EXE. Aucun pixel/offset injecté dans le produit. Le HUD ne comporte aucun bouton Acquérir. Déplacement cible par son API Tk sur thread GUI : **pas une preuve molette/trackpad/HWHEEL**.

| Session même primaire | Observé | Verdict |
|---|---|---|
| 1 verticale | Écoute automatique, deux déplacements, Arrêter actif, Stop, une carte, vrai Quick Enregistrer | **PASS natif borné** |
| 2 horizontale | Réadmission, écoute automatique, deux déplacements, Stop, une carte, vrai Quick Enregistrer | **PASS natif borné** |
| 3 verticale | Acquisition automatique et déplacements, Annuler, terminal, Quick vide, aucun capture-done supplémentaire | **PASS annulation**, pas annulation pendant encode |
| 4 horizontale après cancel | Réadmission, acquisitions auto, deux déplacements, Stop et terminal observés, carte utilisable pour épingler | **PASS retrigger/terminal borné ; export/oracle NON VÉRIFIÉS** |

Dernier diagnostic authentique : **4 scroll-started, 4 scroll-ended, 3 capture-done**, soit trois stops et une annulation. Les deux premières publications ont chacune une seule carte après stabilisation. Pas de doublon observé jusqu'au cleanup ; pas de garantie universelle d'unicité hors ce parcours ni audit indépendant de toutes les entrées Store du cancel.

| PNG Quick natif | Dimensions | Octets RGBA comparés / différents | SHA256 |
|---|---:|---:|---|
| Vertical | 640×960 | 2 457 600 / **0** | `fd5504a47299190612a17c479d9e44b712fa2ff01f864c71729adfa5f85c5fc5` |
| Horizontal | 1120×480 | 2 150 400 / **0** | `60705da60b5572a5e951c197ff4d392658ebeb3ba1f943acfc85b51a226197d5` |

Preuves : `oracle-auto-vertical.json`, `oracle-auto-horizontal.json`, `exports/`, `auto-*-probe-*.json/png`, `PASS-auto-cancel.json`, `cancel-after.json`, diagnostics du retrigger et `final-analysis.json`.

### Cadence / finalisation mesurées, limites d'instrumentation

Les progrès natifs observés dans le renderer donnent une cadence effective **4.925 Hz verticale / 5.047 Hz horizontale** ; médiane des intervalles **200.8 / 200.0 ms**, maxima **487.3 / 235.8 ms**. Les sessions cancel/retrigger donnent **5.081 / 5.048 Hz**. Cette mesure inclut un éventuel replay de status et la livraison événementielle ; **ce n'est pas un timestamp GDI par frame, ni une garantie de 10 Hz ou de débit minimal**.

Python Stop→carte Quick observée : **1038.499 ms / 1132.557 ms**. Horloge renderer premier `finishing`→`scroll-ended` : **1788.4 / 1349.9 ms**, dernier `finishing`→terminal **1707.0 / 1304.2 ms** (retrigger : **1498.6 / 1393.1 ms**). Mesures CDP/polling/dispatch instrumentées, **pas une mesure isolée du codec**. Les deux familles de mesures ne coïncident pas ; elles sont conservées séparément, pas soustraites ni fusionnées pour inventer une durée d'encode. Aucun hook release ne permet ici de qualifier séparément encode pur et retour GUI ; ce gate reste partiel. Finalisation observée en dessous du bail provisoire de 15 s sur ces seuls petits rasters.

**Réserve partial-tail maintenue :** les queues blanches partielles identiques peuvent être acceptées avec raster faux, comme établi par le banc P1. Non reproduit dans cette campagne native à source statique exacte, et surtout **non résolu par ses PNG verts**. Aucun support universel du contenu dynamique, des sauts, animations, queues incomplètes ou tailles arbitraires. Aucun test d'annulation en plein encode ou saturation worker.

## Flottante : récupération visible réellement indépendante

Source authentique de la quatrième carte, **1120×480**. `pinned-1` HWND vivant/visible attribué au primaire.

| Geste | Observation / preuve | Verdict |
|---|---|---|
| Taille 50 % | Image décodée, aire CSS positive **304×45.239585876464844**, HWND positif ; `floating-50.json` | **PASS borné** : pas screenshot esthétique ni oracle de la bordure |
| Vrai drag 50→100 | SendInput down/move/up sur le slider réel. Avant et pendant : rect **[380,380,882,753]** ; après relâchement **[380,380,1362,1113]**. Valeur draft 100 pendant le geste ; `size-during-drag.json`, `size-after-release.json` | **PASS** taille différée jusqu'au relâchement |
| Clic image puis touches | Clic physique intercepté par la flottante ; ArrowRight physique **+1 px x**, Maj+ArrowDown **+10 px y** ; `physical-arrows.json` | **PASS** focus local et mouvement HWND |
| Lock | Vrai contrôle React/IPC. Apparition visible HWND **2624746**, classe `PromptShotPinnedRecoveryV3`, différent de la flottante, opaque/interactif ; `independent-recovery.json` | **PASS admission native bornée** |
| Clic traversant | WindowFromPoint vise la cible SYNTH possédée ; vrai SendInput au centre image ; compteur **0→1** ; `physical-click-through.json` | **PASS physique**, pas simple lecture de style |
| Récupération | Clic physique au centre du vrai bouton enfant natif ID 1 de la nouvelle fenêtre indépendante, **sans tray ni clic sur flottante**. État `locked=false`, revision 2 ; fenêtre secours détruite ; `recovered-independent.json` | **PASS fonction visible indépendante** |
| Après récupération | Clic physique image intercepté, compteur reste 1 ; vrai bouton Fermer puis destruction du HWND | **PASS** retour interactif et fermeture |

`nativeGlass=true` est seulement le résultat natif relu. **Aucune qualification visuelle du verre/flou dynamique/contraste.** Deux propriétaires simultanés, croix du secours, destruction réentrante et changement de topologie réels ne sont pas exercés. Pas de preuve clavier sur slider/texte/Tab ni d'isolation COM complète du profil pinned ; le collecteur conserve son négatif historique au lieu de le promouvoir.

## Réglages

Ouverture par vrai menu natif **Réglages…**, puis **croix DS par handler React via CDP** : HWND masqué, primaire toujours vivant. Réouverture par le même menu : HWND visible et DOM utilisable ; les inputs des reçus avant/après sont identiques. Deuxième croix : masquage confirmé. `settings-before.json`, `settings-DOM.json`, `settings-reopened.json`, `PASS-settings-close.json`.

Le menu est ouvert par PostMessage au callback du **seul tray HWND possédé**, puis son entrée choisie physiquement via GetMenuItemRect/SendInput et MenuOracle : **pas un clic physique sur l'icône Shell**. La croix elle-même est DOM, pas un clic souris natif. Les réglages privés avaient été validés par vrai IPC avant les captures ; **pas de changement utilisateur/sauvegarde par formulaire, Alt+F4 ou brouillon non enregistré éprouvés**. PASS limité au masquage/réouverture/conservation observée, pas tout le point 7.

## Obstacle / décision

Après le quatrième Stop et la carte disponible, `pub('quick-auto-horizontal.json', ...)` rencontre le reçu exclusif de la session 2 : **FileExistsError**, avant son Enregistrer et oracle. Les vues avaient bien été namespacées par probe, **pas ce reçu terminal**. C'est une **PANNE BANC**, pas un refus capture/encode produit.

Deux diagnostics durables avant décision : `diagnostic-auto-retrigger.json` (DOM/chronologie complète avec terminal session 4) et `native-diagnostic-auto-retrigger.json` (HWND possédés). `STOP-auto-retrigger.json` conserve la stack. Décision : **pas de retry**, runner exécuté inchangé, export/oracle quatrième session non qualifiés ; continuation des deux parcours indépendants flottante/Réglages dans le même primaire, qui passent. Analyse hors UI exit 0 n'annule jamais l'exit campagne 1.

## Commandes et cleanup

Cwd `C:/Users/<utilisateur>/Documents/PromptShot`. `<PY>` = **`C:/Users/<utilisateur>/AppData/Local/Programs/Python/Python312/python.exe`**, imports réels Pillow/NumPy/psutil/Tk. Le Python par défaut n'avait pas psutil : erreur préalable hors campagne ; aucun package installé. Première requête CIM mal quotée refusée, requête corrigée vide puis psutil vide avant launch.

| Commande / portée | Exit réel |
|---|---:|
| `<PY> -B app/tests/out/v3-i04-native/prepare.py` ; copie allowlist/adaptation I04 et copie steps neuve | **0** |
| `<PY> -B app/tests/out/v3-i04-native/campaign/run.py --offline` ; imports/syntaxe/oracle/hash/pins | **0** |
| `<PY> -B app/tests/out/v3-i04-native/campaign/run.py --native` ; `native-command.log` | **1** |
| `<PY> -B app/tests/out/v3-i04-native/analyze.py` ; pixels/sources/pins/processus, `analysis-command.log` | **0** |

Cleanup : flottante fermée et Réglages masqués par UI avant fin. **Quit naturel non tenté**. Repli limité au **Job créé et possédé** : TerminateJobObject, attente HANDLE original, primaire exit forcé **1**, `job_zero=true`, handles processus/Job fermés, fixtures détruites. Lecture psutil finale : **aucun PromptShot restant**. Stderr primaire **0 octet**. Curseur restauré et relu uniquement parce que position courante = dernier point possédé, aucun mouvement concurrent observé ; focus initial non qualifié. Hash EXE inchangé, pins et 264 sources stables.

Fichiers neufs uniquement : ce rapport et `app/tests/out/v3-i04-native/` (adaptation du banc, scripts/reçus/probes/logs/SYNTH/exports/profils privés). Aucun contenu privé capturé intentionnellement, aucune installation/registre, modification de source/EXE, ancienne preuve réécrite, commit/reset/push ou ETAT/DECISIONS. La leçon générale de noms exclusifs par session a été précisée dans la skill desktop hors dépôt. Trafic interne éventuel WebView non audité.
