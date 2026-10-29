# Raster pur de l'éditeur

Aucun DOM, canvas, réseau, état global ni dépendance d'exécution. Importer depuis
`./raster`. Les coordonnées sont des **pixels physiques**, origine en haut à gauche.
Toutes les sorties possèdent un nouveau `Uint8ClampedArray` ; les entrées restent
intactes, y compris quand l'opération est une identité.

```ts
interface RasterImage { width: number; height: number; data: Uint8ClampedArray }
interface Rect { x: number; y: number; width: number; height: number }
type RotationDirection = 'cw' | 'ccw';
type CombineDirection = 'horizontal' | 'vertical';
type Alignment = 'start' | 'center' | 'end';

pixelate(img: RasterImage, rect: Rect, blockSize: number): RasterImage;
blur(img: RasterImage, rect: Rect, radius: number): RasterImage;
rotate90(img: RasterImage, direction: RotationDirection): RasterImage;
flipH(img: RasterImage): RasterImage;
flipV(img: RasterImage): RasterImage;
resize(img: RasterImage, width: number, height: number): RasterImage;
combine(images: readonly RasterImage[], direction: CombineDirection,
        gap: number, alignment: Alignment): RasterImage;
pixelAt(img: RasterImage, x: number, y: number): string; // '#RRGGBB', majuscules
const MIN_BLUR_RADIUS = 12;
```

## Conventions et choix à valider

- Dimensions d'image strictement positives, données RGBA de longueur exacte ;
  coordonnées et paramètres entiers sûrs. Entrées invalides : `RangeError`.
- Les rectangles sont intersectés avec l'image, sans accès extérieur. Largeur ou
  hauteur nulle, sélection entièrement extérieure : copie inchangée. Largeurs
  négatives refusées. La grille commence au coin de l'intersection, pas de l'image.
- **Pixelisation** : `blockSize >= 2`. Chaque bloc, même partiel au bord, devient
  la moyenne arithmétique de chaque canal RGBA, arrondie avec `Math.round`.
  Pas de simple agrandissement nearest-neighbor de pixels échantillonnés : les
  détails sous-bloc sont effectivement détruits. Algorithme volontairement
  déterministe pour l'API pure et les moyennes exactes demandées ; l'effet
  aléatoire de la checklist n'est pas implémenté dans ce noyau.
- **Flou** : rayon demandé entier >= 1, relevé à **12 pixels physiques minimum**.
  D'abord réduction destructive par blocs de côté `max(12, radius)` (moyennes
  étendues sur le bloc), puis **trois passes de flou boîte séparable**, noyau
  `2 * rayon + 1`. Les bords de la sélection sont répliqués ; aucun pixel situé
  hors sélection n'est lu par le filtre ni modifié. Les quatre canaux, y compris
  l'alpha et le RGB caché par transparence, subissent la perte d'information.
  Chaque demi-passe est arrondie en octets ; complexité O(surface), indépendante
  du rayon grâce aux sommes glissantes, deux buffers temporaires de la sélection.
- **Redimensionnement** : intégration des aires couvertes par les pixels source,
  y compris pour les facteurs non entiers et pour l'agrandissement. Réduction
  anti-aliasée, agrandissement en blocs aux facteurs entiers (pas bilinéaire).
  RGB prémultiplié par alpha pendant le calcul pour éviter les halos ; sortie
  RGBA non prémultipliée, RGB nul si alpha arrondi nul. Identité : copie exacte.
- **Combinaison** : ordre de la liste, aucune mise à l'échelle, copie exacte des
  RGBA, fond/gap transparents `[0,0,0,0]`, gap entier >= 0, liste non vide.
  L'alignement s'applique à l'axe transverse ; centre arrondi vers le début.
- **Pipette** : lit les RGB stockés, sans composition avec un fond ; ignore alpha.
  Ce noyau ne capture pas l'écran : l'intégration devra fournir le bon raster.

## Portée réelle de la protection

Le rayon minimal et la réduction préalable suppriment les traits fins, plutôt
que de compter uniquement sur une convolution potentiellement déconvoluable.
Les tests produisent des bandes de 1 pixel, un damier, du texte synthétique fin
et de l'alpha variable : énergie moyenne des différences adjacentes normalisée
par 255² < **0,001**, et atténuation > **100×**. Deux images différentes ayant
les mêmes moyennes de blocs donnent exactement le même raster pixelisé **et**
flouté : il n'existe donc pas d'inverse unique du détail détruit.

**Ce n'est pas une preuve qu'aucun texte ne sera jamais lisible ou devinable.**
De grandes lettres, les moyennes de blocs, un alphabet restreint ou le contexte
peuvent révéler de l'information. Un bloc de 2 pixels est destructif mais pas
une garantie de confidentialité du texte. Une sélection d'un seul pixel ne peut
pas en cacher la valeur par moyenne. Sélectionner entièrement le secret avec
une marge, et choisir un rayon/bloc adapté à la taille des caractères ; pour
une garantie de non-divulgation, utiliser le rectangle plein déjà au périmètre.
Le seuil de 12 est une politique testée sur les motifs synthétiques ci-dessus,
pas une validation OCR universelle ni une certification de confidentialité.

Les fonctions ne renvoient que les pixels aplatis, sans calque/source embarqué.
L'export PNG devra **encoder ce résultat uniquement**, jamais l'original dans
les métadonnées. Le `.pshot` garde volontairement la source et les annotations
éditables : il n'est pas anonymisé et ne doit pas être partagé comme tel.
L'intégration export/projet reste hors du périmètre de ce dossier.

## Vérification

Depuis `app/` : `npx vitest run src/editor/raster` (environnement Node), puis
`npm test` et `npm run build`. Aucun écran ni interaction utilisateur requis.
