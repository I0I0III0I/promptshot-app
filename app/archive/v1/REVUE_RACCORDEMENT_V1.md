# Préparation du raccordement des étapes 9 à 11

Revue statique préparatoire sur `95352be`, avec vérification parent des points critiques sur `f94d27d`. Aucun résultat natif ni jalon achevé n'est revendiqué ici. L'étape 8 reste indépendante et en cours. Références de lignes valables avant son intégration.

## 9 — Transformations et combinaison

- Réutiliser `rotate`, `flip`, `resize` de `src/editor/model/ops.ts` via l'historique `commit`, plutôt que rasteriser définitivement les annotations. Préserver les octets originaux.
- Avant activation des transformations, corriger et tester l'origine des objets Konva : `Editor.tsx:350,357,387,397` additionne actuellement x/y locaux à la translation, tandis que le composite applique la matrice complète. Ces expressions divergent après rotation/flip/scale. Contrôler aussi l'épaisseur transformée, les poignées et les déplacements après transformation. Défaut géométrique identifié statiquement, pas encore observé nativement.
- `raster.combine` renvoie seulement un raster ; conserver les annotations comme objets lors de la combinaison, et définir le traitement des sources ajoutées et des crops. Ne pas aplatir les annotations existantes.
- Les tests de `raster.resize` ne prouvent pas que `Canvas.drawImage` emploie le même rééchantillonnage. Vérifier pixels et dimensions du chemin réellement raccordé.
- Réutiliser exclusivement les contrôles du design system (actions de TitleBar, IconButton, Input, Segmented, PanelSection ; icônes rotate/flip/resize existantes).

## 10 — Projet éditable `.pshot`

- Réutiliser le format versionné `model/pshot.ts` et ses tests d'aller-retour. Ajouter lecture/écriture native, affectation d'un document complet indépendante de Quick Access, et ouverture au premier lancement comme dans l'instance existante.
- Aligner validation et noyaux : `pshot.ts:60–61` n'impose qu'un nombre positif pour radius/blockSize, alors que les noyaux imposent un entier (et blockSize >= 2). Ajouter des tests rouges puis corriger avant ouverture de fichiers externes.
- Borner les ressources, afficher les erreurs, refuser les versions futures et ne pas écraser un fichier rejeté. Préserver source, annotations, matrices, crop et historique approprié.
- Ajouter l'association Windows et vérifier le double-clic sur la livraison installable, sans prétendre qu'un test de parsing prouve cette association.

## 11 — Sorties et confidentialité

- Ne pas raccorder les sorties éditeur à `quick_copy`, `quick_save` ou `quick_drag` telles quelles : ces commandes utilisent la source originale de la carte (vérifié notamment `quick.rs:247–251`), et non le document annoté. C'est un risque de réutilisation future, pas une fuite démontrée d'un export existant.
- Chaîne unique : composite ordonné complet → crop final dans un nouveau raster → encodage PNG neuf → copie/enregistrement/drag exclusivement de ce résultat.
- Le crop visuel de l'éditeur est un voile ; `renderComposite` n'applique pas le crop. Exporter son canevas entier divulguerait les pixels exclus du recadrage.
- Ne pas inclure source originale, JSON du document, miniature originale, référence capture ou chemin dans le PNG ; inspecter les chunks et les pixels alpha/RGB cachés.
- Tester texte avant/après masque, masques transformés, annulation puis export, dimensions et crop, et absence de repli vers l'original sur erreur.
- Le `.pshot` conserve volontairement les sources et n'est pas anonymisé. Irréversibilité du PNG ne signifie pas impossibilité universelle de lire ou deviner un contenu insuffisamment masqué.

## Vérifications à exécuter après raccordement

Tests modèle et raster existants, puis vrais contrôles pixels/dimensions et édition après rotation/flip/resize, combinaison et réouverture. Vérifications natives distinctes : association Windows, presse-papiers, PNG et glisser-déposer. Les tests du compositeur à contexte instrumenté ne remplacent pas une validation du rasteriseur réel.
