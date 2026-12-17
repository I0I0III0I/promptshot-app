# I02 — recette native défilement / Quick / flottante

## Résultat

**Vertical et horizontal intégrés acquis, assemblés puis exportés par le vrai Quick : égalité intégrale des pixels avec l’oracle indépendant.** Trois vues par axe, un seul résultat Quick par arrêt. **Annulation après première acquisition sans carte ni entrée d’historique, puis nouvelle sélection plein écran : PASS.** À **50 %**, l’image de la flottante I02 a maintenant une hauteur positive.

**Pas de PASS global V3.** Anomalie de visibilité du HUD à la deuxième session défilante d’un même processus ; Annoter atteint une fenêtre éditeur visible, mais la collecte de son original s’arrête sur une panne du collecteur de profils. Aucun correctif produit/rebuild.

## Identité et périmètre

- Candidat : `C:/Users/<utilisateur>/Documents/PromptShot/app/tests/out/v3-integrated-02/cargo-target/release/promptshot.exe`.
- SHA256 **avant/après chacune des cinq sessions et en analyse finale** : `15deb21febdd3bd8392847f24d91788851c6768a621f9640e6d26f51e354bec0`.
- Identifier : `dev.promptshot.qa.v3.integrated02.9989e7e534994e09915af4aed368d821`, présent dans les octets EXE ; namespace inutilisé vérifié avant chaque lancement.
- Preuves neuves exclusivement `app/tests/out/v3-i02-native/`, sessions distinctes `session01` à `session05`. Les champs `candidate.application_launched=false` proviennent du build historique : les custody/checkpoints et `campaign_started=true` attestent ces lancements.
- Réemploi des helpers F01/N01/V2 : `base.py`, `renderer.mjs`, `v2-final-short-checks/native.py`, capture_harness, custody CREATE_SUSPENDED → Job avant reprise, HANDLE original, PID/FILETIME, témoins COM UDF et socket local. Pas de nouveau framework.
- Configuration, trace, profils, historique, sorties PNG et temp privés par session ; `quickAccessSeconds=0`, démarrage automatique désactivé, raccourci privé `Ctrl+Alt+Shift+F24`. `get_settings` relu après `set_settings` : `saveDirectory` = feuille `exports` privée, format PNG.
- Relecture finale : **240/240 fichiers du source-before I02 inchangés**, pins des helpers/runners exécutés stables. Ni installation, registre, affichage Windows modifié, commit/reset/push, ni arrêt par nom de processus. Aucun appel réseau distant effectué par le banc ; le trafic interne éventuel de WebView n’a pas été audité.

## Parcours réellement exercé et nature des entrées

Deux écrans présents : secondaire 1920×1200 à 150 %, origine `[747,1440]` ; principal 3440×1440 à 100 %, origine `[0,0]`. Acquisition sur le principal (`overlay-1`, DPR 1). Toutes les surfaces écran sont couvertes par des fenêtres opaques SYNTH possédées avant le vrai raccourci ; aucune image privée n’est conservée.

1. Vrai raccourci global SendInput → overlay All-In-One. Boutons **Défilement**, **Vertical/Horizontal**, **Capturer** activés par DOM/CDP sur les vrais handlers React, donc vrai dispatch IPC intégré, pas appel direct `scroll_start/step/stop` pour remplacer l’UX.
2. Sélection par **glisser physique SendInput** gardé HWND/PID/foreground : de `[80,80]` à `[719,559]`, sélection relue `[80,80,640,480]`.
3. **Acquérir la vue**, trois fois via vrais boutons React. Le banc déplace uniquement son propre canvas Tk, sur son thread GUI : `yview_scroll(240,'units')` ou **`xview_scroll(240,'units')`**, offsets réels relus 0/240/480. C’est un défilement de cible contrôlé, **pas une preuve de molette, HWHEEL, trackpad ou frappe manuelle utilisateur**. Aucune liaison WHEEL→horizontal ; aucune injection d’offset ou de résultat dans le moteur produit.
4. Avant le gel initial puis avant chaque acquisition, lecture physique GDI indépendante de tout le rectangle intérieur : 0 pixel différent de la vue SYNTH attendue. Les frames physiques sont conservées avant le contrôle. Le succès de la première acquisition et les vues suivantes confirment la séquence stable ; la divergence H01 historique n’est ni effacée ni réalignée.
5. HUD natif visible lors des parcours acquis : rectangle `[0,560,460,780]`, hors rectangle capturé `[80,80,640,480]`. Source physique réelle et vrai backend GDI/registration/codec produit ; aucun PNG assemblé injecté.
6. **Arrêter** → une seule carte native `mode=scroll` ; séquence corrélée session `1` : `first,moved,moved`, puis `scroll-ended` et `capture-done`.
7. **Enregistrer** du Quick réel → `quick_save` → PNG original dans le dossier privé configuré. Contrat lu dans `quick.rs` : PNG sans réencodage pour ce format. Lecture du chemin `saved` renvoyé par `quick_list`, puis relecture du vrai fichier. **Ni hypothèse data URL, ni troisième tentative canvas tainted, ni relaxation CSP.**

## Pixels / Quick : résultats exacts

| Axe / preuve | Export original | Comparaison intégrale indépendante | SHA256 PNG |
|---|---|---|---|
| Vertical, `session02` | **640×960**, 1 carte Quick | **614 400 pixels RGBA ; 0 octet différent** | `fd5504a47299190612a17c479d9e44b712fa2ff01f864c71729adfa5f85c5fc5` |
| Horizontal, `session03` | **1120×480**, 1 carte Quick | **537 600 pixels RGBA ; 0 octet différent** | `60705da60b5572a5e951c197ff4d392658ebeb3ba1f943acfc85b51a226197d5` |

Preuves : `session02/PASS-vertical.json`, `session03/PASS-horizontal.json`, `oracle-vertical.json`, `oracle-horizontal.json`, leurs feuilles `exports/`, `*-view-*.png/json`, et **`final-analysis.json`**. L’analyse finale redécode les PNG et reconstruit l’oracle littéral des coordonnées ; aucun masque, crop ajusté après observation ou tolérance. Les PNG ne comportent donc aucune bande HUD dans le domaine comparé. Cela ne qualifie pas d’autres cibles, chrome fixe, animations ou alignements non exacts.

## Annulation / retour

**`session05`, exit 0 :** première vue physique verticale acquise ; clic DOM du vrai **Annuler** après `first` ; `scroll-ended` session `1` reçu, DOM du HUD vidé, Quick `[] → []`. Nouveau raccourci physique → sélection revenue à **3440×1440 CSS / DPR 1**, puis annulation normale de cette sélection sans carte. `cancel-no-card.json` et `PASS-cancel-retrigger.json`.

Après cleanup, inspection du seul historique privé de cette session : **seul `store.json` d’identité de store**, aucune capture persistée. Pas de revendication de snapshot live byte-identique : le Store retient des handles qui ont justement refusé une lecture live dans la session04. **Nouvelle sélection prouvée ; nouvelle capture publiée après l’annulation non exécutée.** Annulation pendant registration/encodage et courses de générations : NON VÉRIFIÉES ; aucune course artificielle injectée.

## Flottante 50 % / Annoter

`session03/PASS-pinned-50.json` : bouton Quick **Épingler** réel, fenêtre native distincte visible ; réglage **Taille=50** via input/change React → IPC. Viewport natif **320×240**, source décodée **1120×480**, image CSS **320×68.3125**, origine `[0,171.6875]` ; bas exact à 240. Le défaut N01 « hauteur zéro » n’est pas reproduit sur cette source I02.

Fermer, Réinitialiser et Verrouiller présents/actifs ; rectangles et inputs conservés dans le vrai DOM. **Cela prouve leur présence et géométrie, pas l’accès physique complet, clipping de tous les ancêtres, Tab ni un clic à travers.** Pas de capture renderer visuelle ni preuve du compositing Windows. Clic traversant/récupération tray I02 non exécutés ; N01 ne les qualifie pas pour ce binaire.

**Annoter** est réellement déclenché sur la carte horizontale ; l’inventaire exact du primaire montre ensuite **« PromptShot — éditeur » visible**. Le collecteur historique `profiles()` exige `ok=true` pour *tous* les témoins et refuse le nouveau témoin **`pinned-1`, UNKNOWN_LABEL**, avant de sélectionner/connecter l’éditeur. **PANNE BANC** : aucun échec d’ouverture éditeur n’est démontré. Source de l’éditeur, canvas décodé, parité `project_original`, modification et export éditeur restent NON VÉRIFIÉS. La parité du PNG exporté par Quick, elle, est acquise indépendamment.

## Incidents conservés et décisions bornées

| Incident | Évidence / classement / décision |
|---|---|
| `session01`, exit 1 | Nouveau payload de glisser DOM mal généré : remplacement global de `X` corrompt `clientX`, SyntaxError. **PANNE BANC**, avant acquisition. Le runner a malheureusement rejoué ce même payload dans ses branches suivantes ; aucun résultat produit déduit. Historique figé ; abandon de ce payload au profit du glisser physique existant en session02. |
| `session02`, seconde session défilante | Après le vertical publié, l’horizontal entre dans son vrai HUD DOM, mais assertion d’unique HUD visible refusée. Pas d’acquisition horizontale dans cette session. Inventaire au point de refus insuffisant pour attribuer la cause : première observation bornée. |
| `session03`, seconde session défilante | Reproduction indépendante après horizontal et Annoter : `scroll-started` session `2`, DOM vertical prêt 460×220, mais **les DEUX HWND de sélection sont cachés**, inventaire conservé avant assertion (`hud-inventory-vertical-*.json`). **Anomalie produit candidate de visibilité du HUD en répétition**, cause non démontrée ; pas un défaut de pixels/stitcher ni une limitation de cible. Deux observations, arrêt de cette route : aucune troisième répétition pour la « verdir ». Les deux axes fonctionnent en première session d’un processus neuf. |
| `session03`, Annoter | Collecteur de profils refuse le témoin UNKNOWN_LABEL de la flottante ; **PANNE BANC** explicitée ci-dessus. Pas de relance Annoter en boucle. |
| `session04`, annulation | Première vue acquise, puis ajout trop large du banc : lecture live du Store refusée `PermissionError` sur `store.json`, **avant dispatch Annuler**. **PANNE BANC** ; l’assertion non requise est retirée dans une copie neuve et la vérification de l’historique déplacée après cleanup. Une seule reprise de cette tranche : session05 PASS. Aucun pin Store produit affaibli. |

Aucune ancienne preuve n’a été réécrite. Les exits 1 restent des échecs partiels ; `final-analysis.json` est une relecture, pas un changement rétrospectif de leur statut.

## Mesures instrumentées

Temps mesurés du clic DOM/CDP jusqu’au contrôle prêt, **avec coût Node/transport/polling**, pas timings de production purs et aucun seuil inventé :

- Vertical : acquisitions **519.118 / 402.533 / 291.106 ms** ; arrêt → carte + terminal observé **1385.641 ms**.
- Horizontal : **455.580 / 372.884 / 318.450 ms** ; arrêt → carte + terminal **1248.593 ms**.
- Working set total de l’arbre possédé : session02 **642.812 → 491.367 MiB**, 9 processus ; session03 **640.266 → 1299.512 MiB**, 9 → 16 processus après flottante/éditeur ; session05 **650.242 → 695.285 MiB**, 9 processus. Job membership et nombre d’échantillons concordent. Ce n’est **ni private working set, ni une mesure de mémoire stabilisée**, ni une comparaison causale entre sessions ; private commit conservé séparément dans les preuves. Pas de mesure FPS ou budget validé.

## Commandes / exits / cleanup

Cwd : `C:/Users/<utilisateur>/Documents/PromptShot`. Interpréteur exact : `C:/Users/<utilisateur>/AppData/Local/Programs/Python/Python312/python.exe` (Pillow, NumPy, psutil, Tk importés réellement). Préfixe preuves `app/tests/out/v3-i02-native/`.

- Pour chaque `session01`…`session05` : `"<PY>" -B <préfixe>/sessionNN/run.py --offline` → **0** (imports, syntaxe, identité EXE et pins ; pas un test exhaustif de tous les nouveaux helpers).
- `"<PY>" -B <préfixe>/sessionNN/run.py --native` → respectivement **1, 1, 1, 1, 0**. stdout/stderr du runner : `sessionNN/command-output.txt`. Pour session01 la redirection couvre seulement le natif ; les autres appels ont prévol puis natif par `&&`.
- `"<PY>" -B app/tests/out/v3-i02-native/analyze.py` → **0**, stdout `analysis-command.txt`, agrégat `final-analysis.json` : PNG RGBA intégraux, séquences corrélées, 240 sources, pins, Jobs et hash final vérifiés.

Chaque primaire arrêté **seulement par son Job possédé**, HANDLE original attendu, Job actif=0 lu, handles processus/Job fermés ; fixtures Tk détruites. Exit primaire **1 de terminaison forcée**, pas un Quit naturel réussi. Les cinq logs primaire sont vides. Relecture psutil finale : **aucun processus de cet EXE exact restant**. Pas de processus personnel arrêté.

Le banc a déplacé le curseur vers sa cible pour les glissers et raccourcis ; **restauration du curseur/focus non effectuée/qualifiée**. Aucun blocage global de souris, aucune attribution d’inputs inconnus. Aucun changement topologie/registre à restaurer.

## Restant

Corriger/qualifier la répétition du HUD sur le candidat suivant ; adapter la classification de profils du banc à `pinned-*` sans masquer les témoins négatifs, puis compléter Annoter/source et accès natif aux contrôles. Molette/trackpad horizontal, cibles réelles, autre écran/DPI d’acquisition, clic traversant/tray I02, export éditeur/projet/réouverture, annulation en cours de worker et sortie naturelle restent ouverts. Suite Rust globale historique non rejouée, non promue verte. Validation utilisateur V3 et livraison restent à l’orchestrateur/I0I0III0I.
