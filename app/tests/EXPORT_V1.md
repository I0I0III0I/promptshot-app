# Étape 11 — sorties de l’éditeur (branche isolée, qualification native restante)

## Raccordé

- **Copier**, **Exporter / Enregistrer en PNG**, **Drag me** utilisent exclusivement le document courant aplati, jamais `quick_copy`, `quick_save`, `quick_drag(id)`, `project_original` ou `Stage.toDataURL`.
- Chaîne commune : snapshot immuable à l’action (document, source, cache des sources, couleurs DS) → attente des polices → `renderComposite` complet dans un Canvas détaché en pixels physiques, sources additionnelles puis annotations dans leur ordre → extraction du crop dans un nouveau raster → RGB sous alpha zéro remis à zéro → RGBA final envoyé à Rust → **PNG neuf canonique**. Seuls IHDR/IDAT/IEND sont écrits. Aucune source originale, annotation JSON, référence capture, chemin ou miniature originale n’entre dans cet encodeur.
- Les masques modifient le buffer déjà composé : texte/annotations antérieurs sont masqués, annotations suivantes restent au-dessus. Rotation/réflexion/redimensionnement des sources et objets passent par les matrices du compositeur existant.
- Enregistrement PNG : dialogue Windows natif `rfd`, annulable, parenté à cette fenêtre. Nom exact choisi, extension autre que `.png` refusée sans renommage silencieux ; temporaire dans le même dossier, sync, remplacement et relecture exacte. Pas d’utilisation des préférences Quick Access/JPEG.
- Copie : `arboard` existant, à partir des pixels **décodés du PNG canonique final**, pas d’une capture référencée.
- Drag : fichier unique `.png` issu des mêmes octets finaux, vignette issue uniquement de ce PNG, `drag::start_drag` sur la **fenêtre éditeur**. Préparation hors boucle OLE puis entrée sur le thread principal ; bouton gauche encore réellement enfoncé et éditeur au premier plan exigés. Un clic/activation clavier ne lance pas le drag. Maintenir le bouton pendant la préparation ; un relâchement avant entrée OLE annule, sans données de substitution. Garde RAII globale contre la réentrance OLE (partagée avec Quick Access via deux lignes ajoutées à `quick.rs`), plus garde des sorties par fenêtre. Aucun verrou Mutex gardé pendant `DoDragDrop`.
- Import/sauvegarde/sortie/fermeture concurrents refusés avec message visible ; un import en cours doit finir avant sortie. Les éditions/undo pendant l’attente des polices n’altèrent pas le snapshot déjà pris. Erreurs de rendu, sources absentes, IO et annulations visibles ; jamais de repli vers l’original. L’erreur de source absente ne reproduit plus son data URL original dans l’UI.

## UI et confidentialité

Réemploi des contrôles DS inchangés : `Button`, `GooeyButton`, `IconButton`, TitleBar et icône `grip`. **Exporter + Copier / secondaire PNG** dans TitleBar, conformément au prototype fourni ; Drag me dans la barre d’état. Aucune nouvelle couleur/composant/CSS DS. Projet éditable et sorties image restent deux actions distinctes. L’UI rappelle que `.pshot` conserve les originaux et doit rester confidentiel ; aplatir un masque n’est **pas une garantie universelle d’illisibilité** ou d’impossibilité de deviner le contenu.

**Arbitrage prudent à remonter au parent / à valider par I0I0III0I** : un crop devenu fractionnaire après redimensionnement conserve seulement les pixels entièrement inclus (`ceil` gauche/haut, `floor` droite/bas), sans rééchantillonnage. Cela évite d’inclure un pixel extérieur au crop ; peut retirer une ligne/colonne partiellement incluse. Un crop sans pixel entier produit une erreur visible, jamais l’image entière.

Les PNG temporaires de drag ne contiennent que le rendu aplati. Ils restent sous le dossier temporaire `PromptShot/flattened` après la boucle OLE pour les destinataires qui lisent le fichier tardivement ; le précontrôle de geste annulé supprime son fichier. Pas de suppression immédiate après dépôt, ni de système général de rétention ajouté en V1.

## TDD et vérifications réellement exécutées, sans bureau

RED observés avant implémentation : API de raster/export absente ; contrôles copie/PNG/Drag me absents ; encodeur PNG et helpers IO/gardes absents ; crop fractionnaire divulguant les bordures ; réentrance OLE inter-éditeurs non protégée ; sauvegarde projet concurrente ; contrôles footer non publiés au banc ; référence originale reproduite dans l’erreur. GREEN ensuite. Les nouveaux tests ont aussi décelé une vignette de minuscule image dont les pixels changeaient à l’agrandissement : la préparation ne l’agrandit plus.

Résultats finaux :

- `npm test` : **440 tests Vitest / 36 fichiers + 13 cas appFlow**.
- `npm run build` : TypeScript et Vite réussis.
- `cargo test` : **30 réussis, 1 ignoré par défaut** (fixture générée explicitement) ; `cargo build` réussi. Target Cargo **exclusif au worktree**.
- Le test ignoré a été lancé séparément avec la fixture réelle : **1 réussi**. `.pshot` synthétique normal (sources PNG, JPEG, WebP) parsé par le vrai codec, rendu par le vrai compositeur sous **Skia** (`@napi-rs/canvas`, dépendance de développement seulement), crop final **624 × 164 / 409344 octets RGBA**, PNG encodé par **le vrai helper Rust**, redécodé et comparé octet par octet au RGBA ; dimensions et trois pixels contrôlés avec un oracle indépendant. PNG Rust de **49386 octets**, CRC/chunks et alpha/RGB inspectés par Pillow. Aucune preuve WebView2 n’est déduite de Skia.
- 30 tests de raster réel Skia : tous les outils/styles de fixtures, texte avant/après masques, effets et sources affines, crop, PNG/JPEG/WebP décodés, sources absentes, buffers détachés, géométrie invalide. Tests UI avec vrai historique/modèle et frontières Tauri/Konva/Canvas mockées : undo avant sortie, snapshot, import/concurrence, erreurs/annulations, geste souris source. Rust : limites, PNG neuf/alpha/chunks, remplacement fichier, garde réentrante et fichier/vignette de drag.
- `python -m unittest discover -s tests -p test_export_fixture.py` : **2 réussis** ; compilation des quatre fichiers Python réussie ; `git diff --check` réussi.

Commandes reproductibles depuis `app/`, sous bash/MSYS (les variables de chemin sont rendues en syntaxe Windows native) :

```sh
npm ci
node scripts/sync-ds.mjs
npm test
npm run build
export CARGO_TARGET_DIR="$(python -c 'from pathlib import Path; print(Path("src-tauri/target").resolve().as_posix())')"
cargo test --manifest-path src-tauri/Cargo.toml
cargo build --manifest-path src-tauri/Cargo.toml
python -m unittest discover -s tests -p test_export_fixture.py
python -m py_compile tests/export_fixture.py tests/export_harness.py tests/ole_file_target.py tests/test_export_fixture.py
python tests/export_fixture.py --out tests/out/export-offline
npx tsx scripts/render-export-fixture.ts 'tests/out/export-offline/SYNTH sortie confidentielle.pshot' tests/out/export-offline
export PROMPTSHOT_EXPORT_FIXTURE_DIR="$(python -c 'from pathlib import Path; print(Path("tests/out/export-offline").resolve().as_posix())')"
cargo test --manifest-path src-tauri/Cargo.toml export::tests::generated_fixture_roundtrips_real_flattened_png -- --ignored
python -c 'import sys;sys.path.insert(0,"tests");from export_fixture import inspect_png;from pathlib import Path;print(inspect_png(Path("tests/out/export-offline/final-rust.png").read_bytes()).size)'
git diff --check
```

Avertissements préexistants conservés : six vulnérabilités npm (3 modérées, 1 haute, 2 critiques), fonctions Rust `frozen::handles` / `settings::initialize` inutilisées. Aucun changement majeur de dépendance existante. Les checks automatiques de l’outil d’édition qui invoquent rustfmt sans édition signalent Rust 2015 : la commande réelle emploie `rustfmt --edition 2021` et Cargo l’édition du manifeste. Deux erreurs de typage des nouvelles fixtures TS ont été corrigées avant la passe finale, sans désactiver TypeScript. L’ancienne assertion qui attendait la référence source dans l’erreur du compositeur est remplacée par l’erreur anonymisée exigée.

## Banc natif automatisable parent — prêt, NON exécuté / NON qualifié ici

Après intégration, reconstruction release et créneau bureau exclusif :

```sh
python tests/export_harness.py --armed --exe 'C:/chemin/vers/promptshot.exe'
```

Le banc **arrête les instances PromptShot**, génère seulement des données SYNTH sous `tests/out/export-v1`, ouvre un vrai `.pshot` par argv (pas de capture ou commande spéciale d’export), utilise les vrais boutons et le dialogue PNG, vérifie annulation, dimensions/pixels/chunks/alpha, compare presse-papiers image et PNG exactement, conduit le véritable geste source **Drag me** vers deux cibles COM `IDropTarget` (acceptation/refus CF_HDROP), vérifie octets du fichier reçu après retour de la boucle OLE et annulation Échap. `ole_file_target.py` est réutilisable, pas WM_DROPFILES/HTML ; il faut une pompe STA Tk active. `export_fixture.write_fixture()` et `inspect_png()` sont indépendants du bureau et réutilisables par les autres bancs. Le script refuse sans `--armed` ; `--help` ne pilote rien.

**Limites / portes parent** : seule la compilation du banc natif a été faite, pas ses callbacks COM réels. La cible Tk synthétique n’est pas une qualification de trois applications externes. À vérifier réellement après intégration : presse-papiers Windows, dialogues/focus/annulations et mauvais noms, rendu Canvas **WebView2** (notamment glyphes, alpha, masques transformés et frontières de rééchantillonnage), drop/Échap/geste relâché durant préparation et réentrance OLE, trois applications destinataires, largeurs de fenêtre et contrôles non coupés, thèmes clair/sombre, survol/focus, comparaison visuelle **DS ET modèles exportés**. C’est une condition de livraison selon GOAL_V1, pas une conclusion de ces tests. Pas de mesure native de fluidité 4K, délai ou mémoire ici ; RGBA/base64 IPC et rasterisation ont des allocations qu’il faut mesurer sur les grandes images.

Aucune application PromptShot, souris/clavier, lecture écran, installation, registre, association Windows ni banc bureau exécuté par le sous-agent. Pas d’intégration dans le principal ; pas de réglages 12/OCR/V2. Aucun changement de DECISIONS/RAPPORT. L’association de l’étape 10 reste à qualifier indépendamment : **ne pas déclarer 10 ou 11 terminées nativement** avec ce seul commit. Préserver à l’intégration la correction parent de fermeture (`destroy` après `onCloseRequested`) et la capability `editor-close` : ces lignes/fichiers ne sont pas remplacés par ce travail.
