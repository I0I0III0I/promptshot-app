# V3 — Images manipulables et protection non-enregistré

## Résultat livré / limite explicite
- Dès deux images, lignes Image 1…N dans Calques ; sélectionner une ligne active les images indépendantes sur le canevas, avec déplacement, superposition et poignées du Transformer existant. Choisir un outil / Échap quitte cette sélection : les images ne capturent pas les gestes de dessin des annotations.
- Accrochage horizontal/vertical sur bords des autres images et du canevas, tolérance 6 CSS px convertie par le zoom ; fonctionnement sur matrices affines (rotation/reflet existants conservés).
- Aperçu de geste hors historique, commit à la fin seulement, Échap annule et restaure le nœud ; changement de document invalide le geste. Crop validé, annotations, références sources et marge ne changent pas lors du placement. Les effets de confidentialité utilisent le compositeur existant aussi pendant l’aperçu.
- Confirmation DS exacte **non livrée** : aucune référence de dialogue de perte de modifications identifiée dans les ressources disponibles (voir inventaire ci-dessous). Pas de nouveau style/modal inventé, pas de suppression de la confirmation Windows existante. La demande 10 reste ouverte, et les libellés natifs Oui/Non/Annuler restent une divergence réelle par rapport à Enregistrer/Ne pas enregistrer/Annuler.
- Protection frontend renforcée : seul `save` ou `discard` explicite peut poursuivre la fermeture ; réponse inconnue = rester. Échec/annulation de sauvegarde continue de préserver fenêtre et modifications. La fermeture native X réutilise toujours le même handler. Pas de modification Rust, Quit ou remplacement natif.

## Modèle / handoff compatibilité frontend → Rust
AUCUN nouveau champ, version ou type global. Réutilisation exacte de `document.image.{w,h,ref,transform}` et `document.sources[].{w,h,ref,transform}` déjà lus/écrits par le codec `.pshot`, le compositeur et Rust. Identité UI ordinale `image:0` = original, `image:1…` = sources dans leur ordre stocké ; elle n’est pas sérialisée. Les PNG privés d’origine restent inchangés, sans collage irréversible. `imageLayers.ts` ne modifie que la matrice de l’image ciblée.

Limite volontaire du schéma existant : ordre des images inchangé (original puis sources), toutes sous les annotations. Pas de réordonnancement des images par-dessus les annotations, ni de suppression de l’original. Le réordonnancement des annotations déjà validé reste intact. Le canevas ne s’agrandit pas automatiquement après un déplacement : ce qui sort de ses bornes reste privé et est coupé à l’export. L’import initial conserve son placement bord à bord existant et sa validation de dimensions.

## Références réellement inspectées
- `V3_EDITOR_REQUESTED_UX.md`, `V3_WINDOWS_DS_UNIFORMIZATION.md`, `GOAL_V2.md`, `PLAN_V2.md` et sources actuelles Editor/model/ops/pshot/composite/export ; tests existants import/projet/images.
- Quatre fichiers `design/export-claude-design/*.html` : manifestes décodés base64/gzip, puis JSON `__bundler/template` décodé sans exécution. **36 templates HTML uniques** conservés dans `app/tests/out/v3-images-dialog/` (Git-ignoré).
- Notamment Fondations `e99d2bd1-2dd8-4526-abb9-df4c9fe9043a`, Contrôles et états `a5e7eb45-f6af-46bb-bcd3-7160e468bfe5`, Layouts `a7d2d69b-a1b5-423a-8fa0-630e51a66ad5`, États transverses `56f27f40-029e-496f-83db-1a184824f2cb`, Éditeur `b3114751-6834-44ae-a18a-8619b79a9c0f` et Projet enregistré `74f2d207-a775-4aeb-8202-172ccc217ee0`.
- Recherche `modal|dialog|confirm|non enregistr|ne pas enregistr` dans les templates décodés : aucun résultat ; idem composant Modal/Dialog/Confirm dans les sources officielles React DS disponibles. Prototype lisible inspecté. Cela n’autorise pas une interprétation esthétique : il faut identifier/fournir le composant ou l’écran exact avant de remplacer le dialogue.
- `src-tauri/src/project.rs:366–371` lu seulement : `project_confirm_close` utilise actuellement rfd YesNoCancel et renvoie save/discard/cancel. `EditorWindow` conserve une seule affectation ; ouvrir un projet passe par `project_open`, pas un remplacement frontend improvisé.

## Tests exécutés
- RED nouveau parcours DOM : aucune ligne image indépendante (0 au lieu de 2). RED protection : réponse `unexpected` fermait effectivement la fenêtre. Helpers initialement absents, puis tests modèle passés.
- Première passe élargie : 27/29 PASS ; échec du nouveau double Transformer incomplet (`findOne` absent), corrigé dans le test ; test marge existant > délai 5000 ms. Résultat initial conservé `tests/out/v3-images-dialog/results.json`, non effacé.
- Dernière commande : `node node_modules/vitest/vitest.mjs run src/editor/imageLayers.test.ts src/editor/imageLayersExport.test.ts src/editor/EditorImageLayers.test.tsx src/editor/EditorImage.test.tsx src/editor/EditorProject.test.tsx src/editor/EditorRequestedUx.test.tsx src/editor/EditorLayersMargin.test.tsx src/editor/EditorExport.test.tsx --maxWorkers=1 --minWorkers=1 --testTimeout=20000 --reporter=json --outputFile=tests/out/v3-images-dialog/results-final.json`
- **29 tests / 8 suites PASS, 0 échec**, exit 0. Le test marge prend 6468 ms dans cette exécution : la limite 20 s et worker unique servent la qualification CPU, ne prouvent aucune fluidité/latence native. Avertissement Node localStorage expérimental conservé.
- Export : vrai Canvas offline @napi-rs/canvas ; chaque pixel du raster 10×10 vérifié contre oracle indépendant après PNG decode + roundtrip `.pshot`, transformation d’une source, superposition, pixelisation ordonnée, annotation supérieure, crop et marge. Pas de changement du compositeur.
- DOM : import, deux lignes images, Transformer redimensionnable, aperçu sans commit, déplacement final/undo/redo, resize/undo, Échap sans commit ; conservation recadrage aperçu/validation, calques annotations, marges et exports dans les suites existantes.
- `node node_modules/typescript/bin/tsc --noEmit` **PASS**, exit 0 ; `git diff --check -- src/editor` **PASS**, exit 0.

## Delta de ce lot
- Modifiés : `src/editor/Editor.tsx`, `src/editor/EditorProject.test.tsx`.
- Créés : `src/editor/imageLayers.ts`, `imageLayers.test.ts`, `imageLayersExport.test.ts`, `EditorImageLayers.test.tsx`, ce rapport.
- Aucun Rust, DS officiel, Settings, History ou pinned modifié. Dirty/staging préexistants préservés. Aucun lancement UI, build release, installation, kill, reset, commit ou push.

## Non qualifié
Vrais gestes Konva/WebView2, poignées physiques et accrochage à différents DPI, rendu visuel natif, PNG Windows, Quit/X natifs bout en bout et remplacement natif avec annulation restent non exécutés. Le dialogue DS exact est bloqué par la référence non identifiée, pas prétendu terminé sur tests de protection.
