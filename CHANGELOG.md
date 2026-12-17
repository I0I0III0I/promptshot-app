# Journal des modifications

Toutes les évolutions notables de PromptShot sont consignées ici.

Le format suit [Keep a Changelog](https://keepachangelog.com/fr/1.1.0/) et le projet adopte le
[versionnage sémantique](https://semver.org/lang/fr/). La version se change uniquement avec
`npm run version:bump` (voir [docs/RELEASE.md](docs/RELEASE.md)), qui aligne `app/package.json`,
`app/src-tauri/Cargo.toml` et `app/src-tauri/tauri.conf.json`.

## [Non publié]

## [0.2.0] - 2026-12-17

### Modifié

- Capture défilante beaucoup plus rapide : environ 60 vues par seconde pendant le défilement,
  capture faite hors du fil de l'interface, et raccord trouvé même quand on défile de presque
  toute la hauteur de la zone d'un coup. Plus de limite à 127 vues.
- Capture défilante : si le raccord est perdu (défilement trop brusque, retour arrière), la
  capture ne s'arrête plus ; il suffit de remonter un peu pour qu'elle reprenne.
- Capture défilante : arrivée à la taille maximale (8192 px), l'image est gardée et enregistrée
  jusque-là au lieu d'afficher « Le résultat serait trop grand ».
- Fenêtres plus légères : chaque fenêtre ne charge que son propre code et le décodeur QR n'est
  plus chargé au démarrage (−42 % de JavaScript pour l'overlay, l'accès rapide et les captures
  flottantes) ; vignettes de l'Historique plus légères ; application compilée avec plus
  d'optimisations.
- Hygiène de release (axe 9 de l'audit) : les bancs de test natifs (`test_fixture`,
  `test_diagnostic`, `test_webview_profile`, `test_history_handoff`, `history_witness`) ne sont
  plus compilés dans l'application installée, seulement sous `cargo test` ou `--features qa` ;
  le build normal n'en garde que des points d'entrée vides, sans E/S ni FFI.

### Corrigé

- Correctifs de l'audit de décembre 2026 (un commit par axe sur `v3`) :
  - capture : bornes vérifiées avant toute lecture GDI (axe 1).

### Supprimé

- Code mort signalé par clippy dans le build normal (`quick::push_encoded`) ; les aides réservées
  aux bancs (`Store::diagnostic_root`, `Store::list`, `Trace::for_creation`, `Trace::boundary`,
  `quick::push`) ne sont plus compilées hors QA.

### Ajouté

- Ce journal des modifications, reconstruit à partir de l'historique Git.
- Script `app/scripts/bump-version.mjs` (`npm run version:bump -- <x.y.z | patch | minor | major>`,
  `--check`, `--dry-run`).
- Procédure de release `docs/RELEASE.md` (version, journal, installeur NSIS, signature, plan de
  mise à jour automatique).
- Flux GitHub Actions `.github/workflows/release.yml` : installeur NSIS construit sur chaque tag
  `v*` et téléversé comme artefact (signature prête mais commentée).

## [0.1.0] - 2026-12-16

La version est restée à 0.1.0 pendant tout le développement. Cette entrée regroupe les jalons
internes successifs, du plus récent au plus ancien ; aucun installeur intermédiaire n'a été publié.

### Ajouté

- **S14 — mémoire au repos (16 déc. 2026)** : un seul processus de rendu WebView2 partagé par les
  fenêtres de l'application et service réseau intégré au processus (163 → 150 Mo privés au repos) ;
  l'accès rapide n'est plus créé au démarrage mais à la première capture.
- **Finition premium (16 déc. 2026)**, d'après l'audit premium (68 constats) :
  - rendu : texte et compteurs premium, flèches effilées à tête proportionnée, crayon lissé à
    largeur variable, flou doux à bord adouci, surligneur lumineux sur fond sombre, halo de
    lisibilité, fonds avec tramage des dégradés, angle, rayon et ombre réglables, peintre partagé
    (aperçu identique à l'export) ;
  - éditeur : ergonomie revue (E1 à E18), panneaux Arrière-plan et Texte reconnu refondus,
    surlignage des zones de texte reconnues par l'OCR, inspecteur en tiroir sous la barre d'outils,
    lasso et magnétisme sur une boîte géométrique fiable ;
  - capture : zone vierge, badge collé, minuteur (y compris en mode Fenêtre) et HUD premium,
    capture défilante premium, loupe lisible hors du HUD ;
  - accès rapide et captures flottantes : cartes sans jargon, vignettes pleines, pile stable et
    animée, flottante à taille réelle à l'emplacement de la capture ;
  - enveloppe : Réglages appliqués immédiatement, enregistreur de raccourcis, onglets
    « Arrière-plan » et « Reconnaissance de texte », Historique aligné sur la maquette (recherche,
    périodes, groupes par jour), carte d'accueil au premier lancement, menu de notification aligné
    sur la maquette, son de capture, dialogues natifs harmonisés et modaux, entrée et sortie animées
    des fenêtres ;
  - installeur NSIS de marque en français (installation par utilisateur, association `.pshot`),
    signature préparée mais inactive.
- **V3 — Avancé (nov. 2026)** : captures flottantes (épingler, toujours au premier plan, taille,
  opacité, déplacement aux flèches, verrouillage clic-à-travers) ; capture défilante verticale puis
  horizontale, manuelle et automatique ; pool d'éditeurs préchauffés ; capture de fenêtre par
  Windows Graphics Capture (fenêtre transparente avec ombre).
- **V2 — Présenter et retrouver (30 oct. – nov. 2026)** : outil Arrière-plan (fonds inclus et
  personnels, préréglages, marges, ratio, alignement), fenêtre avec arrière-plan ou transparente,
  mode All-In-One, historique local de 30 jours (restaurer, supprimer, filtrer), OCR local anglais
  et français et lecture de QR codes, rayon des coins des rectangles enregistré dans le projet.
- **V1 — Capturer et annoter (29-30 oct. 2026)** : socle (zone de notification, `Ctrl+Maj+S`,
  instance unique) ; capture de zone avec gel de l'écran, viseur et loupe, plein écran, fenêtre et
  minuteur, multi-écrans et DPI mixtes ; accès rapide (copier, enregistrer, infos, restaurer,
  glisser-déposer, fermeture automatique) ; éditeur Konva (sélection, annuler/rétablir, zoom),
  rectangle, ellipse, lignes et quatre styles de flèches, texte en sept styles, compteur, crayon,
  surligneur, recadrage, spotlight, flou et pixelisation destructifs, pipette à l'écran et couleurs
  favorites, rotation, retournement, redimensionnement et combinaison d'images ; projets `.pshot`
  versionnés, enregistrés et rouverts ; Réglages persistants et thèmes clair et sombre.
- **Étape 0 (28 oct. 2026)** : prototype de capture Tauri validé (60/60 cas exacts sur un et deux
  écrans, 100 et 150 %, coordonnées négatives), conservé sur la branche `etape0-prototype`.

### Modifié

- Mémoire au repos ramenée de 217 à 121 Mo en V1 (WebView2 sans processus GPU séparé, overlays
  cachés en mémoire basse), puis tenue sous 150 Mo malgré les fonctions V2 et V3 (S14).
- Vocabulaire unique en français et plus aucune erreur brute à l'écran (X1, X2).

### Corrigé

- Crochets de bancs de test coupés du build normal (variables `PROMPTSHOT_TEST_OUT`,
  `PROMPTSHOT_CONFIG_DIR`… lues seulement sous `cargo test` ou `--features qa`) et l'éditeur ne
  sérialise plus son état à chaque rendu hors QA.
- Fenêtre cachée « hub » retirée du démarrage.
- Barre de capture unique sur l'écran principal ; captures restaurées sur leur écran d'origine.
- Masques de confidentialité appliqués aux annotations antérieures dans l'ordre de peinture ;
  courses d'ouverture de l'éditeur et de fermeture confirmée corrigées.
