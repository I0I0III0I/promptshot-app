# V3 — Flèches, recadrage et contrôles officiels de l’éditeur

## Résultat
- Deux choix visibles seulement : Simple / Double. La courbure passe par la poignée du milieu et les champs X/Y ; une double courbée conserve ses deux pointes, avec tangentes indépendantes. La finesse reste réglée par Épaisseur. Les styles historiques `curved` / `thin` restent lisibles sans migration implicite.
- Raccord pointe/corps : les extrémités peintes du corps sont centrées sur les axes des triangles et rentrées sous les pointes. La géométrie complète reste dans le repère local ; Canvas et Konva partagent cette géométrie.
- Le recadrage est maintenant un aperçu privé de l’éditeur pendant le tracé et après relâchement. Rectangle déplaçable, quatre coins redimensionnables, bornes image / ratio / snap existants. Valider seul appelle l’opération modèle ; Annuler / Échap ne modifie rien. Une validation = une entrée undo/redo. Une modification du document ou un changement d’outil invalide l’aperçu.
- `NumberField` officiel : épaisseur, rayon, courbures X/Y, ratio, taille texte, largeur/hauteur image et marge. La marge conserve l’aperçu transitoire et un commit par geste pointeur / clavier ; tests réadaptés aux vraies interactions de saisie validée du composant.
- `GooeyScroll` officiel : barre d’outils horizontale, panneaux propriétés / arrière-plan / reconnaissance, résultats texte et QR. Révélation de l’outil focalisé conservée.
- Prose PNG/copie aplatie/projet/confidentialité, dépôt/recadrage et glisser-réordonner retirée. Erreurs, statuts d’import, noms accessibles, confirmations de fermeture/projet et gestes de calques conservés.

## Sources exactes inspectées
- `app/V3_PINNED_REFERENCE_INTEGRATION.md`.
- `docs/MISE_A_JOUR_CONTROLES_LIQUIDES.md` absent du working tree : lecture avec `git show c30773c0e22218bf6ec5081c957763261bab6193:docs/MISE_A_JOUR_CONTROLES_LIQUIDES.md`.
- Sources réelles `design/promptshot-ui/src/components/{NumberField,GooeyScroll}.tsx`, utilitaires importés et CSS principal. Intégration depuis la copie DS existante ; aucune modification/synchronisation des sources DS.
- Égalité octet pour octet design ↔ app/src/ds vérifiée pour NumberField, GooeyScroll, numberUtils, liquidPhysics. SHA256 NumberField : `7262eb4a89874d8e1e656e8709de1a6ad33cb24e7abbabf9e61770d06063ff68` ; GooeyScroll : `39b5fb4081b1e465f9b5b06520bd5c0c9e174bc11af98d7ebd3b3062fb79c161`.

## Fichiers du delta
Sous `app/src/editor/` :
- `Editor.tsx`, `editor.css`, `BackgroundPanel.tsx`, `RecognitionPanel.tsx`, `recognition.css` ;
- `arrowGeometry.ts`, `arrowEditing.ts`, `model/types.ts`, `model/pshot.ts` ;
- nouveaux `arrowRequestedUx.test.ts`, `EditorRequestedUx.test.tsx`, `numberField.testSupport.ts` ;
- tests adaptés `EditorStyle.test.tsx`, `EditorImage.test.tsx`, `EditorLayersMargin.test.tsx`, `EditorShadow.test.tsx`, `EditorProject.test.tsx`, `EditorBackground.test.tsx`.
Les autres modifications dirty préexistantes n’ont pas été réinitialisées.

## Vérification exécutée
- RED observé : perte du style double lors du déplacement milieu ; raccord hors axe (produit vectoriel -66.55 au lieu de 0) ; champs numériques natifs au lieu des composants officiels.
- GREEN géométrie / édition / Canvas réel : tests ciblés passés, dont pointe épaisse et identité preview/export.
- Commande finale depuis `app/` :
  `node node_modules/vitest/vitest.mjs run src/editor --maxWorkers=2 --minWorkers=1 --testTimeout=20000 --reporter=json --outputFile=C:/Users/<utilisateur>/AppData/Local/hermes/cache/scratch/editor-requested-final.json`
  **799 tests PASS, 0 échec ; 93 suites PASS**. Le timeout augmenté et deux workers évitent la saturation des tests Canvas lors de l’exécution parallèle. Avertissement Node expérimental localStorage émis par deux workers.
- `node node_modules/typescript/bin/tsc --noEmit` : **PASS**, chaîne finale exit 0. Une première tentative avait rencontré un diagnostic Settings hors scope ; aucune correction Settings réalisée ici.
- `git diff --check -- src/editor` : **PASS**.
- Roundtrip `.pshot` : double courbée et quatre anciens styles préservent valeurs et géométrie. Nouveau booléen optionnel `curved`, absent = comportement historique ; les anciens lecteurs stricts antérieurs à ce delta peuvent refuser ce champ, ils ne sont pas qualifiés compatibles.

## Limites explicites
Aucun lancement UI, recette WebView/DPI, build release, installation, kill, commit ou commande Git destructive. La qualification est modèle/CPU/Canvas/DOM simulé, pas une validation visuelle native. History, Settings, Quick, pinned, lib Rust et tous les fichiers Rust sont hors delta. Le modèle multi-images et son interaction future ne sont pas modifiés ni annoncés livrés.
