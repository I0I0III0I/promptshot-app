# Étape 9 — image et combinaison (livraison isolée)

## Fonctionnel raccordé

- Contrôles existants du DS : rotation horaire 90°, flip horizontal/vertical, largeur/hauteur physiques et application du redimensionnement. Aucun nouveau style, composant DS, couleur de chrome ni dépendance.
- `rotate`, `flip`, `resize` du modèle agissent sur la source **et toutes les annotations** via le même repère affine, crop compris, dans l'historique existant. Aucun changement des originaux.
- Correction de toute la classe d'origine locale : nœud = `M · translation(x,y)`, et écriture après déplacement/redimensionnement = `matriceDuNœud · translation(-x,-y)`. Les cadres complets, y compris réflexions, épaisseurs, polices et effets, sont conservés. Plus de remise à zéro de l'échelle Konva ni de multiplication des dimensions locales par une échelle déjà globale. Rectangles/ellipses ne désactivent plus l'échelle de leur trait; géométrie de rectangle alignée sur le compositeur (pas d'arrondi ajouté seulement à l'écran).
- Dépôt **dans le canevas réel de l'éditeur** : PNG, JPEG, WebP locaux, décodage vers la même source Canvas pour affichage/composite. Windows : interception Tauri désactivée pour cette fenêtre seulement afin que le `drop` HTML reçoive les `File`. Les autres fenêtres sont inchangées. Erreurs visibles, batch atomique, un commit annuler/rétablir par dépôt réussi. L'état courant est relu après décodage pour ne pas écraser les modifications faites pendant l'import.
- Les sources additionnelles sont peintes avant les annotations; le compositeur ordonné existant les inclut avant les masques. Spotlight passe aussi par ce compositeur plein canevas : un grand rectangle de voile en espace local ne couvrirait plus le document après certaines réductions/redimensionnements. Les annotations antérieures/postérieures à un masque gardent leur ordre. Aucun appel réseau et aucun nouvel accès arbitraire au système de fichiers natif.

## Minimum de combinaison choisi — à remonter au parent / à valider par I0I0III0I

**Ajout à droite, alignement haut, sans intervalle ni rééchantillonnage**, dans l'ordre des fichiers du dépôt. Le canevas s'étend; les zones non couvertes restent transparentes. Le crop existant est retiré pour montrer la combinaison complète (indiqué dans l'UI); Annuler restaure aussi ce crop. Sources et annotations précédentes ne sont ni déplacées ni aplaties. Les transformations globales ultérieures s'appliquent à toutes les sources.

Pas de grille, placement libre/repositionnement individuel des sources, fusion de projets, réordonnancement des images ou nouveaux contrôles de composition. Ce minimum est réellement raccordé, pas seulement `raster.combine`. Les annotations restent individuellement modifiables avec leurs outils actuels. Les sources sont conservées comme originaux distincts, pas transformées en annotations bitmap.

Limites d'import : 1–16 fichiers par dépôt, 32 Mo encodés par batch, dimensions maximales 16384 px par côté / 64 Mpx pour chaque source et le canevas combiné. Redimensionnement UI borné de la même façon. Le rééchantillonnage raccordé reste celui de Canvas/WebView2, et n'est **pas** présenté comme identique au rééchantillonnage par couverture d'aire du helper `raster.resize`.

## Contrat additif minimal pour l'étape 10 (pas d'IO projet ici)

`EditorDocument.image` reste la source historique inchangée. Nouveau champ optionnel :

```ts
sources?: readonly { w: number; h: number; ref: string; transform: Matrix }[]
```

- Absence = document mono-image existant; aucun champ obligatoire ajouté aux anciens documents.
- Pour un dépôt, `ref` est un data URL base64 raster contenant **les octets originaux du fichier**, pas un export de son Canvas. `w/h` sont les dimensions décodées, `transform` place cette source dans le canevas courant. Le cache Canvas est extérieur au document/historique et reste disponible pour redo.
- Le parseur/sérialiseur pur `.pshot` v1 accepte cette extension optionnelle et conserve les données sans perte; refuse URL réseau/SVG, matrices singulières et données PNG invalides. JPEG/WebP : contrôle du framing, décodage/dimensions à vérifier lors du futur chargement de projet. Maximum 256 sources dans ce parseur. Les anciens lecteurs stricts ne savent pas lire un document combiné : ne pas les présenter comme compatibles en lecture descendante.
- `renderComposite` prend un résolveur optionnel `ref => CanvasImageSource | undefined`; une source absente lève une erreur, sans repli silencieux ni omission. L'étape 10 devra décoder les sources conservées et peupler ce résolveur à la réouverture. Aucun enregistrement/ouverture natif, association Windows ou sortie PNG/presse-papiers ajouté dans cette livraison.

## Vérifications sans bureau

Depuis `app/` :

```sh
npm ci
node scripts/sync-ds.mjs
npm test
npm run build
CARGO_TARGET_DIR="$PWD/src-tauri/target" cargo test --manifest-path src-tauri/Cargo.toml
CARGO_TARGET_DIR="$PWD/src-tauri/target" cargo build --manifest-path src-tauri/Cargo.toml
python -m py_compile tests/image_harness.py
git diff --check
```

En MSYS, donner un chemin Windows `C:/.../src-tauri/target` à Cargo si `$PWD` n'est pas converti.

TDD : RED observé pour l'absence des API de conversion/import, du contrôle rotation, du contrôle resize et du dépôt réel; tests comportementaux rouges pour combinaison absente, source non peinte par le compositeur, champ sources refusé par le codec et interception native encore activée. GREEN ensuite. Tests affines sur les fixtures de **tous** les outils et styles (masques compris), déplacements puis redimensionnements après rotation/réflexion/échelle non uniforme; test UI avec vrai modèle/historique pour rotation, flips, drag, resize d'annotation, resize image, dépôt, erreurs et undo/redo. Frontières Tauri/Konva/Canvas mockées sous jsdom : **pas une preuve de rasterisation native**.

## Banc natif prêt, NON exécuté / NON qualifié

Dans le créneau bureau exclusif du parent, après intégration et reconstruction release :

```sh
python tests/image_harness.py --armed image-v1 --drop
```

Réemploie les bancs capture/quick/editor (Pillow, NumPy, Tk nécessaires). **Arrête les instances PromptShot**, lance la release et écrit des réglages de test isolés. Affiche des mires synthétiques à quatre aplats, prend une capture normale, utilise les vrais contrôles rotation/flips/resize, contrôle les dimensions et compare des pixels intérieurs à un oracle RGB indépendant, exactement, malgré le zoom. Exerce undo/redo du resize. Ne reconfigure pas les moniteurs. Rapports et états : `tests/out/image-v1/`.

Le sous-test `--drop` est explicitement **interactif** : il génère `SYNTH-drop.png`, demande de le déposer depuis Explorer dans le canevas (90 s), puis vérifie dimensions, pixels et undo/redo de combinaison. Sans `--drop`, cette porte est enregistrée **skipped**, jamais prétendue réussie. Le banc n'est pas une mesure de performances, ni une preuve exhaustive de tous les pixels de bord/rééchantillonnage. Les tests existants de formes/masques restent à rejouer après intégration; vérifier aussi leurs poignées et déplacement/redimensionnement après rotation/flip, sur WebView2 réel.

**Restent au parent** : bureau réel, drag OS/Explorer, pixels Canvas/WebView2 et édition de masques transformés, focus, tailles 4K, non-régression capture/délai/mémoire. Aucune app native, souris/clavier, lecture de pixels écran ni banc natif n'a été lancé par ce sous-agent. Le test `nativeDrop.test.ts` est seulement une garde statique de configuration.

Dépendances : `npm ci` signale les six vulnérabilités préexistantes (3 modérées, 1 haute, 2 critiques); aucune mise à niveau majeure hors périmètre. Cargo conserve les avertissements préexistants `frozen::handles` et `settings::initialize` inutilisés.
