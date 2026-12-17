# I03 — recette native répétition stop / cancel

## Résultat : partiel, pas de clôture V3

**PASS natif sur I03 : vertical stop → horizontal stop → nouvelle session verticale acquise puis cancel → nouvelle session horizontale et première acquisition, dans le MÊME processus.** Le HUD reste visible à chacune des quatre admissions. Les deux axes à trois vues sont assemblés, publiés une seule fois chacun et exportés par le vrai Quick, avec **zéro octet RGBA différent** de l'oracle indépendant.

**NON VÉRIFIÉ : stop du quatrième parcours, Annoter/original/export éditeur, clic traversant/récupération, siblings multi-écrans.** Deux campagnes arrêtées pour deux préconditions du banc distinctes ; aucun défaut produit nouveau établi. Aucun troisième lancement.

## Candidat / isolation / topologie réellement observée

- EXE : `C:/Users/<utilisateur>/Documents/PromptShot/app/tests/out/v3-integrated-03/cargo-target/release/promptshot.exe`.
- SHA256 avant/après et analyse finale : **`293a0caa0406309f533adb714387ae89669cc221a8171480d9bff4e2ec3ddfd1`**.
- Identifier : `dev.promptshot.qa.v3.integrated03.624456baa4284255a435cb3361a69b16` ; octets/fingerprints vérifiés avant launch, mutex/event-window privés inutilisés contrôlés.
- Preuves neuves : **`app/tests/out/v3-i03-native/session01` et `session02`**. `candidate.application_launched=false` reste le reçu historique du build ; les custody et `campaign_started=true` attestent les vrais lancements.
- **Un seul écran disponible**, `DISPLAY1`, **1920×1200, scale 1.5**, origine `[0,0]`. Ce n'est pas la topologie à deux écrans I02, et le banc n'a pas modifié les écrans. Initiateur réel **`overlay-0`**. **Pas de sibling physique disponible** : aucune qualification multi-écrans par déduction d'une liste vide.
- SYNTH opaque plein écran possédé, géométrie/PID relus avant chaque vrai raccourci ; rectangle physique source `[80,80,640,480]` intégralement comparé par GDI indépendant avant chaque acquisition. Aucun contenu privé persisté. HUD physique `[0,560,690,890]`, hors source ; DOM 460×220, DPR 1.5.
- Config, exports, history, temp, trace, profils WebView privés par campagne ; timeout Quick désactivé, startup désactivé et raccourci privé `Ctrl+Alt+Shift+F24`. `saveDirectory` privé relu par le vrai IPC.

## Interaction réellement exercée

Raccourci global et glisser de sélection par **SendInput physique**, garde HWND/PID/foreground. Actions Défilement, Vertical/Horizontal, Capturer, Acquérir, Arrêter, Annuler, Enregistrer et Fermer par **vrais handlers DOM React via CDP**, puis vrais IPC/backend GDI/stitcher/PNG produit. Ce n'est pas une recette tout-souris ni une mesure production sans instrumentation.

Le banc fait défiler **son propre canvas Tk** sur thread GUI, offsets physiques **0 / 240 / 480**, sans injecter de pixels ni d'offsets dans le produit. Pas de preuve molette, trackpad ou HWHEEL. Aucune route canvas tainted relancée, aucun assouplissement CSP. Quick Enregistrer utilise `quick_save` et le chemin privé `saved`, puis le fichier réellement écrit est redécodé.

## Séquence complète réellement atteinte — session02

Primaire unique **PID 30244**, FILETIME **`134382218541460249`**, identité conservée par HANDLE/Job. `diagnostic-retrigger-stop.json` retient toute la chronologie corrélée :

| Session scroll | Actions / résultat | Statut |
|---|---|---|
| `1`, vertical | HUD visible ; `first,moved,moved` ; Arrêter ; `scroll-ended(1)` ; un `capture-done`, une carte Quick, PNG exact ; carte fermée | **PASS** |
| `2`, horizontal | Même primaire ; HUD de nouveau visible ; `first,moved,moved` ; Arrêter ; `scroll-ended(2)` ; un `capture-done`, une carte Quick, PNG exact ; carte fermée | **PASS** |
| `3`, vertical | Même primaire ; HUD visible ; première acquisition physique ; vrai Annuler ; `scroll-ended(3)` ; Quick `[] → []`, pas de nouveau capture-done ; tous les HWND de sélection cachés | **PASS** |
| `4`, horizontal | Même primaire ; nouvelle sélection/glisser ; HUD visible ; vraie acquisition, progrès `first` ; aucune erreur/alerte | **PASS acquisition / répétition après cancel** |
| `4`, Arrêter | Le banc tente Arrêter après **une seule vue**, alors que le vrai bouton est **disabled** tant que `moved=false`. Le garde refuse **avant clic et avant IPC stop** | **NON VÉRIFIÉ ; PANNE PRÉCONDITION BANC** |

La source réelle `ScrollCapture.tsx:47` rend Arrêter disabled si `!moved` ; le DOM conservé montre exactement Première vue acquise, Acquérir actif, Arrêter disabled, zéro alerte. Ce n'est ni un retour IPC stop en erreur ni une panne de visibilité. La suite aurait dû déplacer la cible et acquérir une seconde vue. **Aucune modification produit n'est justifiée.** Les quatre admissions et les deux terminaux stop plus le terminal cancel ne sont pas effacés par l'exit 1.

Aucune carte/doublon supplémentaire jusqu'au point d'arrêt : **4 started, 3 ended, 2 capture-done**. L'absence d'entrée historique spécifique au cancel n'a pas été comparée indépendamment : ne pas confondre l'absence Quick/terminal avec un audit complet du Store. Annulation en plein worker non testée.

## Pixels : nouvel oracle I03, pas extension I02

`analyze.py` redécode les véritables PNG enregistrés, reconstruit l'oracle littéral x/y et compare **chaque octet RGBA, alpha 255 inclus**, sans masque/crop adaptatif/tolérance. Trois vues physiques par axe, zéro pixel source différent avant les acquisitions.

| Axe | Dimensions | Pixels comparés / différences RGBA | SHA256 PNG |
|---|---|---|---|
| Vertical session02 | **640×960** | **614 400 / 0 octet** | `fd5504a47299190612a17c479d9e44b712fa2ff01f864c71729adfa5f85c5fc5` |
| Horizontal session02 | **1120×480** | **537 600 / 0 octet** | `60705da60b5572a5e951c197ff4d392658ebeb3ba1f943acfc85b51a226197d5` |

Session01 a également ces deux PNG exacts dans son propre dossier : elle n'est pas substituée à session02 pour combler ses critères manquants. Égalité des hashes avec les anciennes mires attendue pour une source déterministe ; les fichiers acquis I03 ont été indépendamment relus. Preuves : `PASS-vertical.json`, `PASS-horizontal.json`, `oracle-*.json`, vues physiques, `exports/`, `final-analysis.json`.

## Deux obstacles conservés, reprise bornée

1. **Session01, exit 1 :** vertical/horizontal stop/pixels PASS, troisième HUD visible. Avant acquisition de la session cancel, publication exclusive de `vertical-view-0.json` déjà existant : **FileExistsError du banc**, pas erreur capture. `STOP-cancel.json`, inventaires et cleanup conservés. Le runner n'a pas dispatché Annuler. Reprise unique dans une feuille neuve, sans éditer ce runner exécuté.
2. **Session02, exit 1 :** ajout du numéro de probe aux noms de vues ; l'exacte fonction de publication modifiée est exécutée deux fois hors UI avec GDI doublé, unicité prouvée (`retry-admission.json`). L'ordre complet est rejoué pour garder l'acceptation même-processus. Le cancel puis retrigger/acquisition passent. Nouvel obstacle distinct, bouton stop volontairement disabled après première vue, détaillé ci-dessus. **Arrêt de la campagne et pas de session03.**

Les deux erreurs originales, exits et runners restent inchangés. L'analyse finale **exit 0** qualifie les preuves retenues, **pas le runner global**.

## Annoter et collecteur

Copie byte-for-byte du **`profile_collector.py` corrigé**, installation en mémoire avec chemin/hash I03, vérification de tous les reçus, publication `profile-audit-*.json` et gardes endpoint existantes (COM UDF, navigateur retenu, Job, socket loopback frais). Le code préparé sélectionne **un label editor exact depuis le témoin positif unique préchauffé avant Annoter**, puis impose ce label ; pas de choix arbitraire `[-1]`.

**Parcours non atteint** à cause de l'arrêt avant sa ligne : aucune action Annoter, aucun original/canvas/export éditeur collecté. La flottante prévue pour exercer le négatif du collecteur n'est **pas créée** : `pinned-*` reste explicitement **NON ATTESTÉ**, ni isolation COM ni clic traversant/récupération I03 qualifiés. Les tests historiques du collecteur ne deviennent pas une preuve native I03. Aucun nouveau défaut Annoter attribué.

## Mesures instrumentées honnêtes

Session02, transport Node/CDP/polling inclus : acquisitions verticales **325.716 / 263.502 / 260.392 ms**, horizontales **317.278 / 259.730 / 264.136 ms** ; Arrêter → carte/terminal observé **1012.916 / 1058.763 ms**. Pas de prétention input→paint ou performance sans instrumentation, pas de seuil validé.

Working set **total arbre possédé au début** : session01 **479.566 MiB**, session02 **472.898 MiB**, **8 processus** chacun, comptes Job concordants. Private commit conservé séparément. **Pas d'échantillon fin de charge**, car arrêt avant gate memory-end ; aucune conclusion de récupération mémoire ni budget FPS/latence.

## Commandes / cleanup / stable source

Cwd `C:/Users/<utilisateur>/Documents/PromptShot`, Python **`C:/Users/<utilisateur>/AppData/Local/Programs/Python/Python312/python.exe`** (Pillow/NumPy/psutil/Tk importés réellement).

| Commande | Exit |
|---|---|
| `"<PY>" -B app/tests/out/v3-i03-native/prepare_campaign.py` | **0** |
| `"<PY>" -B app/tests/out/v3-i03-native/session01/run.py --offline` (puis re-pin avant lancement après correction du suivi curseur) | **0**, deux reçus conservés |
| `"<PY>" -B app/tests/out/v3-i03-native/session01/run.py --native` | **1**, command-output.txt |
| `"<PY>" -B app/tests/out/v3-i03-native/prepare_retry.py` | **0**, test fonction publication exacte |
| `"<PY>" -B app/tests/out/v3-i03-native/session02/run.py --offline` | **0** |
| `"<PY>" -B app/tests/out/v3-i03-native/session02/run.py --native` | **1**, command-output.txt |
| `"<PY>" -B app/tests/out/v3-i03-native/analyze.py` | **0**, analysis-command.txt / final-analysis.json |
| `"<PY>" -B app/tests/out/v3-integrated-03/verify_final.py` après cleanup | **0** |

Chaque primaire est créé suspendu, assigné à son **Job possédé avant resume** ; cleanup uniquement ce Job, attente HANDLE original, `job_zero=true`, exit primaire forcé **1**, handles processus/Job fermés, fixtures détruites. Pas de Quit naturel revendiqué. Les deux stderr primaires sont vides. Lecture psutil finale : **aucun processus de cet EXE exact restant**. **Curseur restauré dans les deux sessions**, seulement parce que position courante = dernier point possédé et aucun mouvement concurrent observé ; résultat relu. Focus initial non restauré/qualifié.

**241/241 sources figées identiques**, pins des runners exécutés vérifiés, hash EXE stable, I02 intact. Pas de processus personnel arrêté, réseau distant sollicité par le banc, installation, registre, commit/reset/push ni ETAT/DECISIONS modifié. Le trafic interne éventuel WebView n'a pas été audité. Aucun autre écran/DPI/target réel, export éditeur/projet/réouverture, clavier seul, Annuler pendant worker ou validation finale utilisateur promu PASS.

**Handoff précis :** priorité restante = dans une future autorisation, quatrième session faire une seconde vue déplacée avant Arrêter, puis seulement Annoter/original/export. Réutiliser les deux premières acquisitions exactes sans requalifier tout V2 ; conserver les réserves multi-écrans/pinned et ne pas confondre partialité de banc avec régression produit.
