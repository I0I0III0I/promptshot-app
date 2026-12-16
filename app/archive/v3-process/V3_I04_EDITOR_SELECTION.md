# I04 — sélection native multi-écrans et tranche éditeur

## Résultat

**PASS natif borné sur Zone directe : une seule barre de choix sur principal, transfert réel de la zone secondaire → principal, Maj carré temporaire, Espace déplacement pendant le tracé puis reprise ; capture SYNTH 640×480 exacte vers Quick.**

**Éditeur NON VÉRIFIÉ :** le vrai bouton Annoter et son IPC sont atteints, mais le profil `editor-1` ne devient pas disponible et le HWND reste masqué jusqu'au cleanup. Aucune poignée flèche, drag calque/marge, police, sortie horodatée ou roundtrip `.pshot` exécutés. Deux invocations natives terminent **exit 1**, conservées ; une seule reprise, aucun troisième lancement. Pas de scroll/flottante rejoués, pas de validation utilisateur ni clôture V3.

## Identité / admission / préservation

- Candidat figé : `tests/out/v3-integrated-04/cargo-target/release/promptshot.exe`, SHA256 **`3cbfc8a656a2b954fba29348c66138112697ef4e01a79f1337c6deea443a0da2`** relu avant, dans les deux custodys, après cleanup et par analyse finale.
- Namespace privé : `dev.promptshot.qa.v3.integrated04.388c962d0eae4b8ba222aa5c8d1dc17a`, identifier embarqué contrôlé, garde singleton existante passée avant chaque lancement.
- Inventaire Python312/psutil avant interaction : aucun processus PromptShot ; même contrôle vide avant la reprise. Aucun processus personnel fermé/arrêté.
- Feuille neuve exclusivement : `tests/out/v3-i04-editor-selection/`, avec `campaign/` puis `campaign02/` séparées. Config, historique, profils WebView, trace et temporaires privés. Primaire créé suspendu et assigné au Job possédé avant resume.
- Campagne initiale : PID **29452**, FILETIME **134382727662234468**. Reprise : PID **24424**, FILETIME **134382728795593838**.
- Vérification finale : **264/264 sources** du manifeste I04 `source-final.json` identiques ; **8/8 pins** de chaque campagne identiques. Aucun rebuild ni modification produit/EXE, ancienne preuve réécrite, installation, registre, réseau distant demandé par le banc, commit/reset/push ou ETAT/DECISIONS.
- Documents lus : intégration I04, recette native I04, matrice, flèches, calques/marge, polices/noms et sélection feedback/complément. Skills desktop/computer-use chargées. Réemploi `v3-i04-native` et probe éditeur I03, sans nouveau transport produit.

## Sélection — preuves de `campaign02/`

Topologie réellement observée, non modifiée :

| Index overlay | Écran | Origine physique | Dimensions | Échelle |
|---|---|---|---|---|
| 0 | secondaire | [969,2160] | 1920×1200 | 1.5 |
| 1 | principal | [0,0] | 3840×2160 | 1.5 |

Les deux écrans sont couverts avant gel par des fenêtres Tk SYNTH opaques plein écran ; HWND/PID et étendues physiques vérifiés. Pas de sources privées utilisées. Raccourci global privé **Ctrl+Alt+Maj+F24** par SendInput ; tracés, déplacements et touches maintenues via vrais inputs Windows, pas dispatch synthétique DOM ni invocation de handlers de sélection. Lecture des surfaces réelles par CDP diagnostique dans les WebView natives.

| Geste | Observation | Verdict / preuve |
|---|---|---|
| Entrée Zone directe | Aide Maj/Espace visible dans DOM réel ; `Capturer` sur overlay-1 uniquement, comptage `[0,1]` | **PASS borné**, `s1-selection-initial.json`, `PASS-s1-selection-gestures.json` |
| Tracé sur secondaire | Rectangle uniquement sur overlay-0, ancien rectangle principal absent | **PASS**, `s1-selection-secondary.json` |
| Nouveau tracé principal | Rectangle uniquement sur overlay-1, retrait de celui du secondaire | **PASS**, reçus rectangle/final |
| Maintenir Maj en plein tracé | largeur = hauteur **200.6666717529297 CSS px** | **PASS**, `s1-selection-shift.json` |
| Relâcher Maj puis poursuivre | rectangle **214 × 120.66667175292969 CSS px** | **PASS** carré temporaire, pas ratio verrouillé |
| Maintenir Espace et déplacer | origine **[93.33333587646484,86.66667175292969] → [126.66667175292969,113.33333587646484]**, dimensions inchangées **214 × 120.66667175292969** | **PASS**, `s1-selection-space.json` |
| Relâcher Espace et reprendre | origine conservée, dimensions **227.33334350585938 × 134** | **PASS borné**, reprise sans saut de l'origine, `s1-selection-resume.json` |
| Nouveau rectangle final / Capturer | vraie sélection physique [80,80,640,480], confirmation par vrai bouton React/IPC, carte Quick id 1, mode area | **PASS**, `s1-capture-selected.json`, `PASS-s1-capture.json` |

Ne pas confondre ce comptage de contrôles DOM réels avec une capture visuelle indépendante des pixels de barre. Les HWND natifs existent, les inputs traversent réellement leurs surfaces, mais aucun verdict esthétique de l'aide/barre n'est donné. Activation clavier initiale sans clic supplémentaire, champs texte, Échap, ratio persistant et allers-retours supplémentaires restent non qualifiés. **WindowSelect/AIO→Fenêtre non exécuté** : pas de fixture de fenêtre contrôlée admise dans cette tranche. Pas de DPI mixte ni origine négative prétendus.

### Raster de capture

Analyse hors UI des octets authentiques `campaign02/primary-trace/diagnostic/capture.png` : **640×480, 1 228 800 octets RGBA comparés, zéro différent** à l'oracle indépendant de coordonnées de la cible SYNTH. SHA256 **`2ad13398aaaed1bdf6ec938cba8f1f15f6c4b369c79999b80e3d9e031734af2d`**. Même raster exact dans la première invocation. Cette preuve est le raster diagnostic natif et la carte Quick, **pas un export utilisateur, un original relu depuis l'éditeur ou un `.pshot`**.

## Obstacles et arrêt de la tranche éditeur

1. **Première invocation : PANNE BANC.** Le bouton réel a `textContent = Capturer↵`, pas `Capturer` : égalité stricte erronée, comptage `[0,0]`, bien que le DOM montre une seule barre principale. Le gate indépendant capture poursuit et passe. Après Annoter, le collecteur profils retourne légitimement `None` tant que l'éditeur n'est pas attesté ; le sélecteur strict essaie de l'itérer, `TypeError`. Reçus arrêt, DOM et inventaire conservés. Aucune source exécutée réécrite.
2. **Reprise unique : sélection PASS, readiness éditeur INCONCLUSIVE.** Les deux défauts du banc sont corrigés uniquement dans `campaign02/`, prétestés sur le DOM authentique conservé et le cas `None`. Après le vrai Annoter, attente bornée à 25 s : `TimeoutError('predicate returned after shared deadline')`. Dernier audit : `hub`, `overlay-0`, `overlay-1`, `quick`, **aucun `editor-1`** ; inventaire natif précleanup : HWND éditeur créé mais masqué. Pas de troisième campagne ni de contournement du garde profil.

Deux familles de diagnostics sont durables : `precleanup-windows.json` et audits profils/phases natifs `primary-trace/diagnostic/editor-phase-*.json`. La fin des phases montre `create.label_reserved(editor-1)` puis `webview_create.entered` pour la requête de prewarm ; la requête Annoter suivante atteint `annotate.ipc_entered`, `open.snapshot_returned`, puis `pool.try_before`, sans fin observée avant cleanup. **Cela localise une frontière atteinte, pas une cause racine établie, ni une mesure de latence d'ouverture réussie.** Aucun diagnostic ne prouve la complétion du contrôleur WebView ou du profil effectif. Les timings debug ne sont pas budgets production.

Les gates éditeur indépendants sont écrits dans le runner neuf, mais **n'ont pas été atteints**, faute de surface éditeur utilisable :
- Flèche épaisse, pointe, milieu/extrémités et undo : **NON VÉRIFIÉS**.
- Calques : drag devant/derrière/recouvrement/sélection : **NON VÉRIFIÉS**.
- Marge : mouvement preview, temps input/paint, undo : **NON VÉRIFIÉS**, aucune prétention 60 FPS.
- Geist Mono, glyphes, export au nom horodaté et roundtrip `.pshot` : **NON VÉRIFIÉS**.
- Verre : **NON VÉRIFIÉ**, aucune capture flottante ni déduction de `nativeGlass=true`.

## Commandes / exits réels

Cwd `C:/Users/<utilisateur>/Documents/PromptShot`. `<PY>` = `C:/Users/<utilisateur>/AppData/Local/Programs/Python/Python312/python.exe`, avec imports réels NumPy/Pillow/psutil/Tk, sans installation.

| Commande | Exit |
|---|---:|
| `<PY> -B app/tests/out/v3-i04-editor-selection/prepare.py` | 0 |
| Copie byte-à-byte `steps-source.py` → `campaign/steps.py`, puis `<PY> -B .../campaign/run.py --offline` | 0 |
| `<PY> -B .../campaign/run.py --native` ; `native-command.log` | **1** |
| `<PY> -B .../prepare02.py` ; authentique DOM `[0,1]`, pending None, syntaxe | 0 |
| `<PY> -B .../campaign02/run.py --offline` | 0 |
| psutil avant reprise, aucun PromptShot | 0 |
| `<PY> -B .../campaign02/run.py --native` ; `native02-command.log` | **1** |
| `<PY> -B .../analyze.py` ; `analysis-command.log`, `final-analysis.json` | **0** |

Prétests imports/hash/identifier/syntaxe et publications de noms distincts session+opération ; aucun conflit de reçu rencontré dans ces deux invocations. **Le prétest initial n'exerçait pas toutes les coutures runtime** : les deux erreurs de sélecteur/readiness le démontrent ; ne pas présenter les gestes éditeur non atteints comme qualifiés par syntaxe. La préparation et l'analyse ne transforment jamais les deux exits natifs rouges en succès global.

## Cleanup

Pour chaque primaire : repli limité au **Job créé/possédé**, TerminateJobObject, attente HANDLE original, exit forcé **1**, `job_zero=true`, handles processus/Job fermés ; fixtures détruites. Quit naturel non tenté. Stderr des deux primaires : **0 octet**. Analyse finale indépendante : **aucun PromptShot restant**.

Curseur première invocation restauré sous garde ; reprise **non restaurée**, car position courante [1001,468] différente du dernier point possédé [719,559]. Aucun déplacement correctif aveugle ni restauration de focus prétendue. Sources/candidat/pins stables, preuves des campagnes conservées intactes.

Fichiers créés uniquement : ce rapport et la nouvelle feuille de preuves/adaptation/analyse. La leçon des sélecteurs textContent avec raccourcis imbriqués et du collecteur profils pending a été ajoutée à la skill desktop hors dépôt. Reste minimal pour une future autorisation : diagnostic borné de la readiness éditeur sur ce candidat avant de réserver à nouveau ses gestes ; ne pas rejouer les acquis sélection, scroll et flottantes.
