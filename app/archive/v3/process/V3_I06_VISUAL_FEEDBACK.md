# I06 — retours visuels ciblés (sources corrigées, pas de nouvelle livraison native)

## Résultat du lot

Les captures utilisateur `101854_03204e`, `101919_c6e2b3` et `image_5f8ce8` ont été inspectées par vision. Régression reproduite dans Edge headless avec les vrais composants React, le DS et les polices locales : Capturer clippé, rails GooeyScroll dans le HUD, sélecteur d'axe étiré ; barre épinglée translucide et liseré/ombre permanents.

- HUD : retrait des **deux wrappers** GooeyScroll, sans toucher au composant officiel. Rangées flex avec retour à la ligne, largeur intrinsèque bornée au viewport ; paramètres et Capturer entièrement visibles dans les cas mesurés. Plus de rail ni de place réservée sous les dimensions. Fond opaque `var(--s1)` du DS pour la lisibilité.
- Axe Vertical/Horizontal : largeur intrinsèque et padding du Segmented officiel ; plus de rectangle pleine largeur.
- Épinglée : surface générale et intervalle entre barre/image transparents ; suppression du halo/contour permanent de l'image. Barre **opaque `var(--ps-black)` = #050506**, filtres/grain désactivés pour respecter le dernier retour, qui remplace le glass antérieur. Sémantiques DS sombres sur la barre même sous un parent clair. Focus clavier conservé à l'intérieur de l'image ; repère de coin visible seulement si l'image possède le focus.
- Le scroller de la barre épinglée reste nécessaire : barre intrinsèque 417px, viewport minimal testé 320px. Pas de réécriture de NumberField ou GooeyScroll.

## Références et contrôle visuel par changement

Références exactes lues : prototype AIO `design/source/prototype_template.html` lignes 670–686 (padding/gap 8px, rayon14, champs104) ; export AIO déjà décodé `tests/out/v3-windows-ds/25cb8792-f9b5-49e1-891c-e0eca241feae.html` ; `PinnedToolbar.dc.html` fourni dans l'archive et conservé sous `tests/out/v3-pinned-reference/`, SHA historique f5aa2cef511ce817faeff958a949399b7500cf7ce980a9c7b5044e1f60ad9541. Référence officielle Git c30773c documentée dans `V3_PINNED_REFERENCE_INTEGRATION.md`.

- HUD/axe : vision effectuée sur `green-area-1280.png` et `green-scroll-900.png` ; Capturer entier, chiffres et ratios entiers, absence de rail, fond lisible et axe serré confirmés. À 900px le retour à la ligne laisse Capturer sur sa propre ligne ; ce n'est pas une reproduction à deux lignes de la référence large. Un vide horizontal reste à droite des dimensions, comme la composition de référence ; **pas de grand vide vertical ajouté sous celles-ci**. Aucune prétention pixel-perfect.
- Épinglée : vision sur `green-pinned-640.png` et sur `reference-pinned.png`, rendu offline de la référence fournie avec interpolation statique de ses valeurs de démo (pas exécution du contrôleur). Géométrie barre40/rayon12/image8 conservée, deux surfaces distinctes et absence du trait vert hors focus observées. Noir opaque et suppression du liseré sont des divergences **explicitement demandées**, pas une nouvelle esthétique inventée. Clic traversant de la démo toujours exclu.
- Les images utilisateur n'ont jamais été incorporées aux fixtures. Les captures de banc ne contiennent que l'UI et un PNG SYNTH généré en mémoire.

## Preuves réelles

Commande reproductible depuis `app/` : `node tests/i06-visual-feedback.mjs green`.
Banc esbuild de qualification seulement, pas build produit/Tauri. Edge headless neuf, endpoint CDP possédé, aucune UI bureau. Tauri/IPC doublés.

| Cas | Géométrie mesurée | Résultat |
|---|---|---|
| HUD Zone viewport900×600 | 868×126, x16, fond rgb(17,17,20) | zéro contrôle clippé, zéro scrollbar |
| HUD Défilement viewport900×600 | 868×166 ; axe148.671875×32 | idem, axe intrinsèque |
| HUD Zone viewport1280×720 | 961.78125×90 | idem |
| HUD Défilement viewport640×480 | 608×166 | idem |
| Épinglée640×410 /320×230 | barre417×40, fond rgb(5,5,6) | aucune ombre CSS image, racine transparente |

Le RED avant correction a réellement refusé Capturer clippé, rail HUD, axe étiré et glass/liseré épinglé. `red-*.png` conservés. Le premier collecteur mesurait la rangée supérieure à la place du panneau complet (rectangles HUD RED **ne sont pas comparables aux GREEN**) ; sélecteur corrigé vers closest `.ps-glass` ensuite. Les verdicts clipping du RED restent fondés sur les contrôles et ancêtres réels. Deux premiers essais de banc ont échoué avant verdict : navigation hash-only ne remontait pas React ; corrigée par URL de cas distincte. Pas de panne produit déduite de ces incidents.

`alpha-pixels.json` : extérieur (0,0), (10,20), intervalle (320,45) = RGBA(0,0,0,0) ; pixels image (100,50)/(320,50) = (35,71,102,255). La transparence du PNG renderer est mesurée, pas celle du compositeur Windows.

Tests : **54/54 PASS, 7 suites**, `tsc --noEmit --incremental false` **exit0**, `git diff --check` **exit0**. Un ancien test exigeant le wrapper retiré a d'abord échoué ; son attente est remplacée par absence de scroll et présence des deux groupes accessibles, sans modifier ses tests de gestes/IPC. Warnings SSR useLayoutEffect préexistants dans le test Settings conservés. Identité DS vérifiée par test SHA officiel : NumberField/GooeyScroll/CSS et utilitaires inchangés. Pas de sync-ds.

Preuves : `app/tests/out/v3-i06-visual-feedback/` **Git-ignoré** : PNG avant/après, JSON géométrie, alpha, référence statique, logs tests/typecheck. Script persistant : `app/tests/i06-visual-feedback.mjs`.

## Limites et points restant à intégrer

- **Pas de qualification native de ces changements** : aucun PromptShot lancé, aucun bureau/utilisateur capturé, build release/installation/kill/commit exclus. I06 existant est inchangé et ne contient pas ces corrections.
- `src-tauri/src/pinned.rs` conserve `.shadow(true)` sur la fenêtre native. Les surfaces CSS sont corrigées, mais un éventuel halo DWM global **n'est ni supprimé ni qualifié** : hors mandat natif limité aux dimensions ; point transmis au parent. Aucun changement de dimensions natif nécessaire démontré.
- Contrôle de clipping HUD réel Chromium effectué ; parcours Tab natif, DPI, focus visible Windows et compositeur transparent restent à qualifier. Le cas épinglé320 utilise le scroller existant ; pas nouvelle qualification exhaustive de tous ses contrôles.
- Pas de rendu autonome complet du contrôleur AIO de la maquette ; contrôle ciblé par source exacte, vrais DS et vision des rendus avant/après. Pas revue générale de l'application.
- Écritures atomiques sous `app/tests` refusées avec Device/resource busy : contenu du temporaire de l'outil copié vers **la seule cible du banc** via copie ordinaire, sans fermeture de handle/processus ni modification de garde. Temporaires conservés, pas purge globale.

## Fichiers du lot
`src/capture/{AllInOneHud.tsx,allInOneHud.css,AllInOne.interactions.test.tsx}`, `src/pinned/{Pinned.tsx,pinned.css}`, `tests/i06-visual-feedback.mjs`, ce rapport et `RETOURS_I06.md`. Aucune modification scroll backend/lib partagés, DS, réglages ou éditeur.
