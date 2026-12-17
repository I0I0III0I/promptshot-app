# V3 — Intégration référence capture épinglée et contrôles liquides

## Delta livré
- Remplacement du panneau vertical et de la TitleBar par la barre horizontale de `PinnedToolbar.dc.html` : verre DS, hauteur 40 px, rayon 12 px, poignée, taille −/+, opacité compacte (piste 88 px, pouce 12 px), valeur, reset et fermeture. Image rayon 8 px ; intervalle barre/image 10 px. Pas de nouvelle palette.
- `NumberField` officiel, variante `plusminus`, branché sur l'état existant et la file IPC de taille ; `GooeyScroll` officiel pour débordement horizontal des contrôles sur les petites fenêtres et erreurs. Les fichiers officiels restent intacts ; seules les dimensions de composition propres à la référence sont dans `src/pinned/pinned.css`.
- Suppression du clic traversant conservée : aucun bouton/verrou/texte/listener réintroduit depuis la maquette.
- Original immutable, lecture caller-only, opacité image seulement, reset, fermeture indépendante, coalescence des tailles, réponses tardives et déplacement flèches/Maj conservés. Poignée `data-tauri-drag-region`, autorisée par la capability existante ; flèches également utilisables sur cette poignée.
- Bornes métier natives conservées à 50–150 %, pas 10 (la valeur 200 % de démonstration n'est pas une migration métier). Aucun Rust modifié ; topmost et propriété/cache du snapshot restent inchangés.

## Sources exactes
Dépôt officiel `https://github.com/I0I0III0I/promptshot`, commit fourni `c30773c0e22218bf6ec5081c957763261bab6193`, lu depuis les objets Git locaux, sans pull/reset ni synchronisation générale. Inspection de `docs/MISE_A_JOUR_CONTROLES_LIQUIDES.md` puis import ciblé des blobs :
- `design/promptshot-ui/src/components/{GooeyScroll,NumberField}.tsx`, `components/index.ts` ;
- `design/promptshot-ui/src/lib/{liquidPhysics,numberUtils}.ts` ;
- CSS complet du kit principal, pas CSS du kit ciblé ;
- test officiel `design/promptshot-ui/tests/liquid-number.test.ts`.
Les imports et leurs SHA256 sont dans `tests/out/v3-pinned-reference/official-import.json`. Copie générée exacte sous `src/ds/` ; `scripts/sync-ds.mjs` corrigé pour inclure `lib`, sans exécuter son effacement/sync global pendant cette mission.

Archive fournie : `C:/Users/<utilisateur>/AppData/Local/hermes/attachments/Capture épinglée · barre de contrôle (v2)-html.zip`. HTML lu sans exécution ; copie de preuve dans `tests/out/v3-pinned-reference/PinnedToolbar.dc.html`, SHA256 `f5aa2cef511ce817faeff958a949399b7500cf7ce980a9c7b5044e1f60ad9541`.

## Vérification
- RED observé : test de référence échouait sur l'absence de barre glass.
- Suite ciblée : 52 tests PASS (Pinned 16, référence 2, contrat Recovery 2, Quick 24, route 8). Rapport machine `tests/out/v3-pinned-reference/frontend-results.json`.
- Contrôle DOM/CSS : 40 px / 12 px / 8 px / 88 px / 12 px ; absence TitleBar ; véritables composants officiels ; SHA256 sources et copie DS identiques aux blobs.
- Suite officielle liquid-number : 25 assertions PASS ; appFlow : 13 assertions PASS.
- TypeScript `tsc --noEmit` : PASS après correction du typage des imports Node test-only ; dernière exécution en chaîne avec les 52 tests ci-dessus : exit 0. `git diff --check` sur les fichiers suivis du lot : PASS (avertissements LF/CRLF uniquement).
- Rust non modifié, donc pas de nouvelle exécution Rust requise dans ce lot.

## Inventaire restant (non migré dans ce lot)
- `windows/Settings.tsx` : 2 champs numériques (minuteur et fermeture Quick).
- `capture/AllInOneHud.tsx` : largeur/hauteur.
- `editor/Editor.tsx` : courbures X/Y, ratio crop, taille texte, largeur/hauteur image ; sliders épaisseur/rayon.
- `editor/BackgroundPanel.tsx` : slider marge.
Ce relevé est celui des contrôles numériques ; ce n'est pas un inventaire exhaustif des surfaces défilantes. Aucun Editor/Quick/history/settings modifié pour uniformisation.

## Limites
Aucun lancement d'interface, processus utilisateur, kill, installation, build release, commit ou push. Qualification ici CPU/DOM, pas comparaison pixel ni recette WebView/native Windows. Le déplacement natif par poignée, le débordement réel à petite largeur, les ombres natives et les DPI restent à vérifier dans une recette ultérieure autorisée. Les preuves `tests/out/` et la copie `src/ds/` sont Git-ignorées. Les autres travaux dirty préexistants sont préservés. Aucune erreur Device/resource busy rencontrée lors de la création de ce rapport ; aucun contournement de verrou.
