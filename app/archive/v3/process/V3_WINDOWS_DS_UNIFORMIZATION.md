# V3 — Uniformisation fenêtres / contrôles liquides

## Livré dans ce lot
- Historique : correction minimale du remplissage (`height:100vh`). Cause source : l'enfant utilisait `height:100%` sous `PsRoot`, dont le DS fournit seulement `min-height:100%`, sans hauteur définie. Conservation de la colonne 220 px, de la grille cinq colonnes, des cartes et de la barre de sélection ancrée hors du défilement ; pas de nouvelle présentation.
- `GooeyScroll` officiel pour le contenu et la navigation Historique/Réglages ; observation différée des vignettes raccordée au véritable viewport défilant.
- Réglages : deux `NumberField` officiels (minuteur 1–60 s, fermeture Quick 0–300 s). Brouillon/sauvegarde/annulation et validation métier conservés ; saisie bornée et arrondie selon le composant officiel, commit blur/Entrée. Indication fonctionnelle `0 = jamais` conservée.
- Sélection AIO : deux `NumberField` officiels largeur/hauteur, limites physiques du moniteur conservées ; deux surfaces `GooeyScroll` horizontales pour modes/actions et dimensions/ratio. Saisie invalide bloque toujours la capture ; les handlers de dimensions existants restent raccordés, y compris relais multi-écran. Commit synchrone avant Entrée pour éviter une capture utilisant une ancienne géométrie.
- Prose supprimée : paragraphe permanent « Tout reste… », aide longue Ctrl/Alt/Shift/Raycast/PowerToys, paragraphe explicatif de l'onglet Éditeur, notice pédagogique du tracé AIO. Erreurs, statuts d'opération, actions et libellés accessibles conservés.

## Sources inspectées
- `app/V3_PINNED_REFERENCE_INTEGRATION.md`.
- `docs/MISE_A_JOUR_CONTROLES_LIQUIDES.md` lu depuis le blob Git exact `c30773c0e22218bf6ec5081c957763261bab6193` (absent du checkout local), sans import/sync général.
- `design/source/prototype_template.html`, Historique lignes 1017–1076, Réglages 1084–1127.
- Manifeste `__bundler/manifest` de l'export « Ecran par feature » décodé base64/gzip, HTML lisibles inspectés pour Historique `3f9161d9-746b-4b8c-8ab9-b104cd8ac0df`, Réglages `7193983b-8794-4a80-a5b9-94fb556e2a1b` et AIO `25cb8792-f9b5-49e1-891c-e0eca241feae`. Copies offline dans `tests/out/v3-windows-ds/`, sans exécution des scripts.
- Sources officielles `NumberField`/`GooeyScroll` et CSS déjà importés : aucune modification de DS dans ce lot.

## Vérification réellement exécutée
- RED observés avant correction : hauteur Historique, contrôle numérique Réglages et contrôles liquides AIO absents.
- Dernière suite ciblée : **89 tests PASS, 0 FAIL**, résultat machine `tests/out/v3-windows-ds/frontend-results.json`. Historique, HistoryWindow, Settings et intégrations AIO/gestes/OCR/réglages/multi-écran.
- `tsc --noEmit` : première exécution après correction du typage PanelSection PASS ; dernière exécution bloquée par des modifications concurrentes hors scope dans `src/editor/EditorLayersMargin.test.tsx` (`input` introuvable). Aucun fichier éditeur corrigé par ce lot ; ne pas présenter le dernier contrôle global comme PASS.
- Les anciens tests ont été adaptés au contrat réel du NumberField : association label/htmlFor, `role=spinbutton`, bornes/pas officiels, valeur ARIA plutôt que chaîne française groupée. Invariants de sécurité de capture, erreurs et absence de persistance avant sauvegarde restent exercés.

## Fichiers du lot
- `src/history/{History.tsx,history.css,historyStyles.test.ts}`.
- `src/windows/{Settings.tsx,Settings.css,Settings.integration.test.tsx}`.
- `src/capture/{AllInOneHud.tsx,allInOneHud.css,AllInOne.interactions.test.tsx,AllInOne.integration.test.tsx,AllInOne.ocr.test.tsx,SelectionMultiMonitor.test.tsx}`.
- Ce rapport ; preuves sous `tests/out/` (Git-ignorées).

## Limites / lots restants
Qualification CPU/DOM/source seulement : pas de lancement UI, processus utilisateur, recette WebView/DPI/visuelle native, release, installation ou commit. Les styles de composition conservent les dimensions fournies ; le rendu liquide réel à petite fenêtre reste à vérifier dans une recette autorisée. Aucun backend, raccourci natif, Quick, pinned ou source éditeur modifié. État dirty/staging préexistant préservé. Uniformisation globale non déclarée terminée : contrôles/surfaces éditeur restent à l'agent éditeur. Confirmation des pertes de document et multi-image restent un futur lot éditeur, non touchés ici.
