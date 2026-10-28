# Étape 0 : rapport (28/10/2026)

**Question :** l'image capturée correspond-elle exactement à la zone choisie, avec Tauri 2, sur 1 et 2 écrans, à 100 % et 150 %, y compris avec un écran à gauche du principal (coordonnées négatives) ?

**Réponse : oui. 60 cas sur 60 sont exacts au pixel près. Tauri tient : le repli Electron n'est pas nécessaire.**

## Méthode

- **Prototype** (`src-tauri/`, `src/`). Au lancement, le prototype gèle l'écran avec une copie GDI de chaque moniteur, en pixels physiques. Il ouvre ensuite un overlay Tauri par moniteur, qui affiche l'image figée à 1:1. La sélection faite dans l'overlay est convertie en pixels physiques absolus, puis découpée dans l'image figée.
- **Banc de test** (`test/harness.py`).
  - **La mire.** Le banc affiche sur chaque écran une mire dont chaque pixel encode sa coordonnée absolue. Aucune couleur ne se répète sur 4096 px, donc le moindre décalage de 1 px se voit.
  - **Le glisser.** Le banc simule le glisser de souris aux coordonnées physiques exactes de la zone voulue.
  - **Les contrôles.** Pour chaque cas, le banc vérifie :
    - la taille de l'image ;
    - la position absolue, décodée depuis les pixels ;
    - chaque pixel, comparé à la mire ;
    - chaque pixel, comparé à une copie d'écran indépendante prise par le banc juste avant le gel.
  - **Les zones testées.** Cinq zones par écran : une petite de 37×23, une de dimensions impaires, une collée au coin haut-gauche, une collée au coin bas-droit, et une quasi plein écran.
- **Réglages d'affichage** (`test/display.py`). Les échelles, la position des écrans et le nombre d'écrans actifs ont été changés par script. La configuration d'origine a été restaurée à la fin et vérifiée.

## Résultats

| Passe | Écrans (x, y, l×h, échelle) | Cas exacts |
|---|---|---|
| G | 1 écran : 4K à 150 % | 5/5 |
| F | 1 écran : 4K à 100 % | 5/5 |
| A | 4K 150 % + portable 150 % dessous (969, 2160) | 10/10 |
| B | 4K 150 % + portable **100 %** dessous : échelles différentes | 10/10 |
| C | 4K 150 % + portable 100 % **à gauche (−1920, 960)** | 10/10 |
| D | 4K 150 % + portable 150 % à gauche | 10/10 |
| E | 4K 100 % + portable 100 % à gauche | 10/10 |

- **Total : 60/60.** Aucun pixel faux, sur 63 millions de pixels comparés.
- **Coordonnées négatives.** Exemple en passe C : zone attendue (−1819, 1037, 37×23), zone obtenue identique.
- **Couverture des overlays.** Dans toutes les passes, chaque overlay couvre exactement son écran. Le processus est en mode DPI `per-monitor-v2`.
- **Test d'acceptation n°1 du cahier des charges** (2 écrans d'échelles différentes) : couvert par les passes B et C.

## Ce que l'étape 0 a appris

1. **La WebView ne mesure pas les pixels.** Il faut capturer et découper en Rust, en pixels physiques, et ne demander à la WebView que la position du pointeur, multipliée par `devicePixelRatio`.
2. **Il faut placer chaque overlay en pixels physiques** (`SetWindowPos`) **et le vérifier**, sinon le changement de DPI d'un écran à l'autre le redimensionne. Les vérifications sont gardées dans le prototype.
3. **La sélection doit inclure le pixel sous le relâchement.** Sinon, il est impossible d'atteindre le dernier pixel de l'écran. C'est corrigé dans le prototype.

## Point d'attention pour la V1 : performance

Le cahier des charges exige moins de 300 ms entre le raccourci et l'écran figé.

| Mesure | 1 écran | 2 écrans |
|---|---|---|
| Gel de l'écran (copie GDI) | 90 ms | 125 à 150 ms |
| Overlays prêts à l'affichage | 0,6 à 0,75 s | 1 à 1,3 s |

Le gel lui-même tient donc dans le budget, mais **l'affichage des overlays ne le tient pas encore**. Le prototype crée les fenêtres à chaque capture et transfère l'image brute de 25 Mo. La correction prévue pour la V1 :

- créer les overlays une seule fois au démarrage et les garder cachés ;
- transférer l'image plus légèrement.

Electron aurait le même coût de création de fenêtre, donc ce point ne justifie pas un repli. Je le mesurerai dès le début de la V1, avant de construire le reste.

## Non couvert par l'étape 0

- **Les échelles 125 %, 175 % et 200 %.** Le cahier des charges demande 100 à 200 % ; la mission de l'étape 0 ne portait que sur 100 % et 150 %. L'échelle 125 % est la plus délicate, car elle donne des positions fractionnaires. Le banc la teste en une commande.
- **Un 3ᵉ écran, et un écran au-dessus du principal.**
- **Le contenu protégé** (vidéo DRM) et le HDR.

## Fichiers

- `src-tauri/src/main.rs` et `gdi.rs` : capture, overlays, découpe.
- `src/Overlay.tsx` : sélection. Le prototype utilise le design system à l'identique, copié par `scripts/sync-ds.mjs`.
- `test/harness.py` : banc de test. `test/display.py` : réglages d'affichage.
- Les résultats bruts sont dans `test/out/*/report.json`, ignorés par git.
