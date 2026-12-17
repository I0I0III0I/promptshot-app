# V3 — calques réordonnables et marge (retours 2/3)

**Implémenté, tests hors bureau PASS ; recette native et validation utilisateur NON VÉRIFIÉES.** Aucune UI utilisateur, capture bureau, application native, installation, release, commit, reset ou push. Branche `v3` et modifications dirty antérieures préservées. Ni police/noms, ni capture/pinned/settings/tray/lib, ni DS généré, ni ETAT/DECISIONS modifiés.

## Résultat et propriété des données

- Calques : vrais handlers HTML dragstart/dragover/drop/dragend sur les boutons existants, poignée `grip` DS et indicateur avant/après utilisant `--sel`. Liste affichée en ordre inverse du tableau modèle : **haut = devant**, index modèle final croissant = peinture plus tardive. La moitié haute du bouton cible insère devant, la moitié basse derrière, après retrait de la source. Alt+↑/↓ fournit aussi le déplacement adjacent au clavier.
- Le déplacement utilise `model/ops.ts::reorderAnnotation` existant, sans nouveau format ni opération concurrente parallèle. Aucune transaction pendant survol ; une transaction au drop effectif, zéro pour même position, abandon ou geste rendu obsolète par un autre document. La sélection reste l'identifiant existant, pas l'index de liste. Les compteurs gardent le contrat de renumérotation existant.
- La vraie propriété de la marge est **`EditorDocument.background.padding`**, entier 0–16384, validé par `presentationGeometry`/`backgroundGeometry`. Le Slider DS est contrôlé par `BackgroundPanel` ; auparavant chaque input appelait `changeBackground` → commit historique → `BackgroundPreview` → `exportRaster` plein format.
- Marge : le composant DS généré est inchangé. Un wrapper local garde son nombre/curseur immédiatement contrôlé, transmet le fond temporaire à l'éditeur et commit une seule fois au pointerup ou keyup. Pointercancel, blur et Échap annulent. Changement de révision/document invalide le geste. Les interactions sans pointer/key gesture continuent à être des opérations ponctuelles annulables. Valeur finale refusée : retour au modèle, pas de fond impossible sauvegardé.
- L'aperçu temporaire reste hors `hist.present` et hors `latestDoc` : sauvegarde/export ne prennent jamais les valeurs provisoires. L'image évolue **pendant** le déplacement, pas seulement à la fin.
- `marginPreview.ts` prépare une tuile par identité de contenu : raster ordonné confidentiel déjà recadré destructivement, avec l'ombre finie réelle si active. Pendant déplacement, seul fond + placement de cette tuile sont recalculés, sur un backing Canvas borné (800 px maximum, encore limité par la vue). Aucun nouveau readback plein format à chaque pas. Retour à l'export exact existant dès fin/annulation. Le chemin PNG/copie/OCR/projet n'utilise jamais cet aperçu réduit.

## Diagnostic mesuré, pas une hypothèse de simple React lent

Banc réel `@napi-rs/canvas`, sans bureau : source SYNTH opaque 1920×1080 et 3840×2160, ratio 16:9, marge 64/80/96/112/128, fond uni puis gradient Tide. Cinq pas par cas, timings bruts et instrumentations conservés. Pas de dépendance ajoutée.

`03-baseline-perf.log`, avant correction, reproduit le coût du chemin effectivement appelé à chaque input : gradient 1080p ≈92–98 ms/pas, gradient 4K ≈451–816 ms/pas. Les exports détachés allouent trois Canvas et lisent deux rasters. L'historique ne copie pas les octets d'image : il retient des snapshots de documents. Le travail plein format du rendu/export est donc un coût réel identifié ; aucune prétention de décomposition de la latence Windows historique.

Comparaison appariée isolée `10-paired-perf.log` (médianes calculées en Python depuis les JSON, **ms**, le nouveau coût inclut la copie vers un Canvas d'affichage ; borne représentative 472 px pour une vue 800×600) :

| Source / fond | Ancien export par pas médiane | Nouveau rendu + copie médiane | Nouveau maximum des 5 pas | Préparation froide de tuile |
|---|---:|---:|---:|---:|
| 1080p uni | 28,27 | 0,64 | 5,74 | 32,37 |
| 1080p Tide | 190,82 | 7,21 | 23,15 | 35,12 |
| 4K uni | 132,22 | 1,76 | 45,75 | 192,37 |
| 4K Tide | 854,70 | 10,79 | 57,42 | 202,72 |

À marge 128 : allocation Canvas ancienne 29 376 576 octets (1080p) / 108 035 136 (4K), nouvelle tuile mobile 500 320 octets, hors Canvas d'affichage. Readback nouveau par pas = **0 octet**, assertion automatisée. Préparation froide : 24 883 200 / 99 532 800 octets de Canvas cumulés ; ce n'est pas une mesure de mémoire résidente. La tuile est préparée à l'ouverture/changement réel de contenu, pas au premier mouvement. L'aperçu exact au repos est conservé : ce choix ajoute un coût de préparation et un cache à l'ouverture, et n'améliore pas l'export final.

Le gradient est peint par boucle JS par pixel (`backgroundDrawing.ts`) ; son différentiel uni/Tide est net. Dans la comparaison 4K, médiane des seuls readbacks ≈62,80 ms uni /108,05 ms Tide, écritures ≈10,69 /102,65 ms. Ces sous-mesures incluent le comportement du rasterizer et la pression allocation/GC ; elles ne constituent pas un profil CPU natif. La variation entre la baseline et la comparaison ultérieure est conservée, pas effacée.

**Pas de garantie 60 FPS** : les pires pas ci-dessus dépassent un frame, même si les médianes sont fortement réduites. Ni ces mesures raster, ni jsdom ne prouvent une fluidité native. Le banc de suite parallèle est aussi conservé mais non utilisé comme timing de référence.

## Tests et preuves

Dossier : `app/tests/out/v3-layers-margin/` (commandes ci-dessous depuis `app/`).

| Commande / étape | Exit | Preuve |
|---|---:|---|
| `node node_modules/vitest/vitest.mjs run src/editor/EditorLayersMargin.test.tsx` avant correction | 1 | `02-red.log` : ligne non draggable, marge déjà commit pendant geste |
| même premier essai, avant réparation du double Transformer | 1 | `01-red.log` : panne de banc `findOne` absent, pas RED produit |
| `node node_modules/vitest/vitest.mjs run src/editor/marginPerformance.test.ts` avant correction | 0 | `03-baseline-perf.log`, vraie charge raster mesurée |
| `node node_modules/vitest/vitest.mjs run src/editor/marginPreview.test.ts` avant implémentation | 1 | `04-preview-red.log`, module absent |
| tests ciblés après implémentation | 1 | `05-green.log`, assertion banc null/undefined à corriger |
| `node node_modules/typescript/bin/tsc --noEmit` | 0 | `06-typecheck.log`, puis `08-typecheck.log` |
| suite éditeur avant réparation ResizeObserver du banc existant | 1 | `07-editor-suite.log` : 791 PASS, vue de test restée à zéro donc preview bornée à 1 px ; pas défaut produit |
| tests interaction EditorLayersMargin + EditorBackground | 0 | `09-interaction-green.log` |
| `node node_modules/vitest/vitest.mjs run src/editor/pairedMarginPerformance.test.ts` | 0 | `10-paired-perf.log` |
| `node node_modules/vitest/vitest.mjs run src/editor` final | **0** | `11-final-editor.log` : **64 fichiers, 793 tests PASS** |
| `node node_modules/typescript/bin/tsc --noEmit` final | **0** | `12-final-typecheck.log` |
| `git diff --check` | **0** | `13-diff-check.log` ; avertissements CRLF seulement |

Deux avertissements Node `localStorage` expérimentale subsistent dans la suite, sans échec. Aucun prétest/prebuild générant le DS exécuté.

Couverture ajoutée :
- `EditorLayersMargin.test.tsx` : vrais Editor/DS et événements DOM, Konva/IPC/preview doublés ; drag dans deux sens, sélection après undo/redo, same-row/noop/abandon/stale, sauvegarde de l'ordre réellement modifié ; preview marge intermédiaire, sauvegarde hors preview, transaction unique, undo/redo, pointercancel, clavier répété, Échap, refus final.
- `EditorBackground.test.tsx` étendu : vrais raster Canvas et vraie preview React, valeur visuelle 4→6→8 px pendant drag, sauvegarde du modèle avant release, undo/redo ; export exact/PNG-backed project/import/presets/OCR/QR antérieurs conservés. ResizeObserver doublé corrigé pour délivrer sa notification réelle.
- `layerOrdering.test.ts` : oracle pixel indépendant rouge/bleu superposés, ordre avant/arrière, undo/redo et roundtrip codec .pshot avec véritable PNG encodé. Pas dialogue natif ni IO disque projet.
- `marginPreview.test.ts` : chaque octet comparé à l'export exact pour petits crops avec/sans ombre ; allocations mobiles bornées, pas de réallocation source par pas.
- tests flèches existants tous verts : delta précédent préservé.

## Delta exact / audit

Modifiés par ce lot : `src/editor/Editor.tsx`, `editor.css`, `BackgroundPanel.tsx`, `BackgroundPreview.tsx`, `EditorBackground.test.tsx`.

Créés : `src/editor/marginPreview.ts`, `marginPreview.test.ts`, `marginPerformance.test.ts`, `pairedMarginPerformance.test.ts`, `layerOrdering.test.ts`, `EditorLayersMargin.test.tsx`, ce rapport, preuves sous `tests/out/v3-layers-margin/`.

Les quatre sources produit avant ce lot sont dans `before/`. `owned-delta.patch` compare ces seules sources à leur snapshot initial : il ne réattribue pas l'ensemble du diff Git dirty. `source-manifest.json` lie les 11 sources/tests du lot par SHA-256. Les opérations modèle, codec, compositor, `exportRaster`, géométrie/flèches et DS n'ont pas été modifiés par ce lot. Les ajustements du test EditorBackground sont ceux décrits ci-dessus, dans un test déjà présent non suivi avant intervention.

## Limites et prochaine recette autorisée

- **NON VÉRIFIÉ** : vrai drag HTML dans WebView2/Tauri, DPI, tactile/perte de capture native, autoscroll sur longue liste, focus/annonce lecteur d'écran, latence input→paint/FPS sur application construite. Aucun lancement natif autorisé dans ce lot.
- Le rendu mobile est volontairement une représentation réduite ; gradient rééchantillonné et zoom fort peuvent différer visuellement pendant drag. Le repos et toute sortie gardent le raster exact, et aucun original extérieur au crop n'est réintroduit.
- Le cas de perf est une source synthétique opaque sans annotations/ombre. La confidentialité/ombre est testée en raster fonctionnel séparément ; pas de budget performance prétendu pour une scène 4K avec effets lourds. Le cache évite de refaire ces effets à chaque marge, mais son coût initial et la mémoire résidente totale restent à qualifier.
- Recette native ultérieure requise, sur candidat distinct autorisé : curseur + preview en déplacement long, annulation/clavier, calques superposés et longue liste, un undo par geste, sauvegarde/réouverture réelle. Les observations ci-dessus ne valent ni validation V3 globale ni accord utilisateur.
