# V3 intégré — recette native ciblée F02/F03, N01

## Verdict utile
**Clic traversant physique prouvé sur l'image visible et sur la commande de verrouillage ; déverrouillage et fermeture par le vrai menu natif tray prouvés.** Réserve : ouverture de ce menu par callback Windows sur le HWND tray possédé, **pas clic physique sur l'icône du shell/débordement**. L'accessibilité complète de cette entrée utilisateur reste donc NON VÉRIFIÉE.

**BUG PRODUIT observé à taille 50 % : l'image affichée a une hauteur nulle.** Le redimensionnement natif fonctionne mais ce réglage ne conserve pas l'aperçu visible. Aucun correctif produit effectué. Pas de clôture F02/F03/V3 globale ; verticale différée.

## Candidat réellement exécuté et isolement
- EXE : `C:/Users/<utilisateur>/Documents/PromptShot/app/tests/out/v3-integrated-01/cargo-target/release/promptshot.exe`.
- SHA256 avant/après chacune des sessions puis en relecture finale : `6d9932f398d2721e5abc27e72c87359168f1a841a2d2c83132ebdd5b37233a77`.
- Identifier : `dev.promptshot.qa.v3.integrated01.5a388106dba54ebaa1c3d3a85d4d1701`. Namespace inutilisé vérifié avant chaque lancement. Métadonnées `candidate.application_launched=false` copiées du build = historiques ; `campaign_started=true` et custody attestent ces lancements.
- Sources I01/F03 non modifiées, aucun rebuild, installation, registre, reset/commit/push. Après changement explicite de mission, lecture supplémentaire de Pinned.tsx, tray.rs et Fields.tsx pour adapter les vrais contrôles.
- Réemploi F01 et helpers V2 : CREATE_SUSPENDED, affectation Job avant reprise, PID/FILETIME/image et HANDLE originaux, historique/configuration/profils privés, CDP local opt-in et endpoint relié au témoin COM Quick/socket loopback/Job. Aucun recours à l'installation personnelle.
- Chaque session a ses `primary-trace`, `primary-config`, `sender-trace`, `sender-config` et `private-temp` neufs sous `app/tests/out/v3-integrated-native-01/`. Source Quick = émetteur secondaire SYNTH `--test-image-4k` ; **ceci ne prouve pas une acquisition physique écran**.

## Commandes réellement exécutées et sorties
Depuis `C:/Users/<utilisateur>/Documents/PromptShot`. Préfixe exact :

```bash
PY="C:/Users/<utilisateur>/AppData/Local/Programs/Python/Python312/python.exe"
N="C:/Users/<utilisateur>/Documents/PromptShot/app/tests/out/v3-integrated-native-01"
```

La notation ci-dessous abrège seulement ces chemins :

| Commande | Exit observé |
|---|---:|
| `"$PY" "$N/prepare.py"` | 0 |
| `"$PY" "$N/run.py" --offline` | 0 |
| `"$PY" "$N/run.py" --native` | 1, PANNE BANC avant Épingler |
| `"$PY" "$N/prepare_retry.py"`, puis `"$PY" "$N/attempt02/run.py" --offline` | 0, 0 |
| `"$PY" "$N/attempt02/run.py" --native` | 1, PANNE BANC avant Épingler |
| `"$PY" "$N/prepare_interactions.py"`, puis `"$PY" "$N/interaction-only/run.py" --offline` | 0, 0 |
| `"$PY" "$N/interaction-only/run.py" --native` | 0, assertions brutes corrigées en analyse ci-dessous |
| `"$PY" "$N/analyze.py"` | 0, oracle pixels et diagnostic image hauteur 0 |
| `"$PY" "$N/prepare_visible_image.py"`, puis `"$PY" "$N/visible-image/run.py" --offline` | 0, 0 |
| `"$PY" "$N/visible-image/run.py" --native` | 0, 11 assertions du runner atteintes |
| `"$PY" "$N/final_analyze.py"` | 0, agrégation/relecture indépendante après cleanup |

Sorties natives des deux dernières sessions redirigées vers leur `command-output.txt`. Chaque session conserve son `native-result.json`, ses preuves PASS/STOP, probes et pins. **Ne pas relancer ces chemins consommés** : créations exclusives, trace non réutilisable. Prévol = imports réels Python/Pillow/psutil/Tk, syntaxe Python/Node, hash EXE ; pas une couverture exhaustive des nouveaux helpers par doubles.

## Résultats utilisateur réellement observés
Preuves principales dans `tests/out/v3-integrated-native-01/visible-image/` ; agrégat compact `tests/out/v3-integrated-native-01/final-analysis.json`.

| Parcours | Observation et niveau de preuve |
|---|---|
| Épingler | Vrai bouton React Quick `Épingler`, activation DOM → IPC natif, HWND distinct visible/topmost, image décodée 3840×2160. Pas un clic souris sur Épingler. |
| Taille | Vrais inputs DOM/input-change → React → IPC. Rectangles natifs : taille initiale 656×489, 50 % = 336×249, 150 % = 976×729. Retour 100 % avant la dernière preuve de passage. La géométrie passe ; visibilité à 50 % échoue (voir bug). |
| Opacité | Réglage réel 20 %, style calculé de l'image `0.2`. À 100 % : viewport 640×480, image CSS x=0, y=200.796875, w=640, h=279.203125, décodée. Pas de capture visuelle du compositing Windows : rendu effectif de la transparence NON VÉRIFIÉ visuellement. |
| Flèches | KeyboardEvent DOM sur la vraie section → handler React et IPC. HWND x=78→79 avec Droite ; y=78→88 avec Maj+Bas. Déplacement physique OS observé, **pas frappe clavier physique**. |
| Préparation récupération | Menu natif possédé collecté avant lock ; deux actions exactes présentes et actives. Vrai Toggle React verrouille ; contrôles désactivés/état confirmés ; style natif lu. |
| Passage physique | À taille 100 % / opacité 20 %, deux clics SendInput : centre de l'image visible `[407,429]`, puis commande de lock `[230,249]`. Garde image positive et contenue dans viewport ; cible sous-jacente SYNTH possédée attestée par hit-test. Compteur reçoit exactement **0→2**, positions et temps journalisés. Ce n'est ni un événement DOM injecté sur la cible ni la seule lecture de WS_EX_TRANSPARENT. |
| Récupération | Menu natif tray ouvert hors de la flottante par PostMessage au HWND `tray_icon_app` possédé ; sélection de « Déverrouiller toutes les flottantes » par **clic physique** sur rectangle GetMenuItemRect, identité/génération et WindowFromPoint gardés. État UI false, contrôles réactivés ; style 786744→786712. Clic physique ensuite au centre de l'image atteint la flottante, pas le compteur (reste 2). L'image focalise sa vraie section. |
| Fermeture | Reverrouillage, même vrai menu natif → clic physique « Fermer toutes les flottantes ». `IsWindow(pin)=false`, carte Quick toujours présente (1). Une seule flottante dans cette campagne ; ni deux fenêtres ni répétition de « toutes » qualifiées ici. |
| Original | PNG full-resolution réellement affiché par pinned avant/après transformations identique : SHA256 `d0175fd62ee447289da89dd643f2ffe965f4e00b05d5327ca836fb7bf04191f9`, 3840×2160. Pillow/NumPy indépendants : **tous** les octets RGBA égaux à la mire de coordonnées. Quick : même src/métadonnées image et carte conservés ; **octets de l'original Quick non extraits**, parité binaire Quick→pinned NON VÉRIFIÉE. |

## BUG PRODUIT et correction d'une assertion du banc
Dans la session `interaction-only`, à 50 %, viewport natif WebView 320×240 ; image décodée mais rectangle `{x:0,y:240,w:320,h:0}`. Même constat au lock et après récupération. Les commandes consomment toute la hauteur : **aperçu de la capture absent à la taille minimale proposée**. Observation DOM du renderer natif instrumenté ; mécanisme CSS exact et comparaison non instrumentée non investigués, aucun blâme Windows/GDI.

Le runner avait initialement marqué PASS deux clics sous lock ; son point « image » était sur cette frontière de hauteur nulle. **Ce PASS brut ne prouve pas le passage à travers une image visible.** Résultat historique préservé, non réécrit. `final-analysis.json` porte la correction. Une unique session diagnostique `visible-image` revient à 100 % et ajoute hauteur positive/confinement viewport ; elle prouve le passage réellement visible sans effacer le bug à 50 %.

## Pannes banc et bornes
1. Session initiale : extracteur suppose src Quick en data URL ; IndexError avant Épingler.
2. `attempt02` : essai canvas sur miniature Quick ; `SecurityError: Tainted canvases may not be exported`, toujours avant Épingler.

**Arrêt de cette route après deux diagnostics**, aucune relaxation CSP, aucun troisième extracteur. Réorientation vers interactions prioritaires indépendantes dans `interaction-only`, puis diagnostic unique du rectangle image à 100 %. Quatre sessions privées au total, pas quatre tentatives du même obstacle. Ces deux refus de preuve ne démontrent ni bug de capture/encodeur ni problème de l'utilisateur. Aucune LIMITE CIBLE établie par F02/F03 ; la cible compteur SYNTH a reçu les événements attendus.

NON VÉRIFIÉ : clic sur l'icône réelle du shell et son débordement, rendu visuel final/opacité Windows, clavier physique flèches, multi-DPI/transitions, Alt+F4, deux flottantes/récupération répétée, éditeur SYNTH modifié, éviction/mémoire, original Quick encodé, refus OS. Capture verticale intégrée/annulation/HUD/historique scroll laissés à la mission suivante. Horizontal non relancé : information H01 conservée dans le plan, sans attribution utilisateur/GDI. Suite Rust globale I01 toujours rouge (120 PASS / 1 FAIL / 1 ignored), non rejouée, ni masquée ni promue verte.

## Cleanup et vérification finale
Pour chacune des quatre sessions : sender attendu par HANDLE original puis Job fermé ; primaire terminé uniquement par son **Job possédé**, HANDLE original attendu, lecture Job actif=0, process/Job handles fermés. Exit primaire **1 après terminaison forcée**, pas une sortie naturelle réussie. Fixtures Tk détruites ; aucun processus natif laissé en attente au retour.

Relecture finale indépendante psutil : aucun processus dont l'image est cet EXE exact. SHA256 final inchangé. Pins des runners/helpers exécutés stables ; EXE F01 historique relu inchangé. Logs primaire/sender des quatre sessions : **0 octet chacun**. Curseur final revenu aux coordonnées initiales `[2143,1064]` ; restauration du focus antérieur NON VÉRIFIÉE. Aucun process personnel arrêté et aucun kill par nom.

Livrables : le présent rapport, `app/V3_RECETTE_INTEGREE_MISSION.md` (plan actualisé), banc/preuves exclusivement sous `app/tests/out/v3-integrated-native-01/`. Aucun fichier source produit modifié.
