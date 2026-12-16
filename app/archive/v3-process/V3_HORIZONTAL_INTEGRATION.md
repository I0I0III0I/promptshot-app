# Intégration horizontale — parcours manuel, source qualifiée hors UI

## Résultat et portée

L'axe horizontal est raccordé dans le parcours produit existant All-In-One → Défilement → acquisition manuelle → Arrêter → livraison Quick existante. Sélection explicite **Vertical / Horizontal avant acquisition**, verticale par défaut. Le vrai produit passe `cargo check`; TypeScript passe; les tests ciblés et la suite frontend globale passent. **Ce n'est pas une livraison native horizontale** : aucun build release, aucune UI, aucune capture physique ni installation par cette mission.

Preuves nouvelles : `app/tests/out/v3-horizontal-integration/`. Chaque commande de validation possède son `.json` (cwd, argv exact, exit) et `.log`; `validation-summary.json` recompte les sorties et totaux frontend. Le patch de cette seule mission, relatif aux fichiers dirty lus au départ, est `product-delta.patch` : ne pas utiliser un diff contre HEAD pour isoler cette tranche.

## Delta produit borné

- `src/capture/AllInOneHud.tsx` : réutilise **Segmented du DS existant**, seulement dans le mode Défilement; choix vertical/horizontal local à la sélection, transmis à la confirmation; changement interdit après soumission. Pas de nouveau composant visuel, CSS, couleur ou dépendance.
- `src/capture/api.ts` : `ScrollAxis = 'vertical' | 'horizontal'`; `scrollStart(..., axis = 'vertical')`. L'axe horizontal est envoyé explicitement; la verticale conserve volontairement le payload historique sans champ axis, résolu vertical par le backend. `step/stop/cancel` n'acceptent pas d'axe.
- `src-tauri/src/capture.rs` : enum sérialisée/désérialisée `ScrollAxis`, défaut Vertical; `scroll_start` reçoit `axis: Option<ScrollAxis>`, puis transmet `unwrap_or_default()`. Les chaînes inconnues sont refusées par serde. Deux tests produit supplémentaires couvrent contrat serde et PNG final/vignette aux deux axes.
- `src-tauri/src/scroll_capture.rs` : stocke l'axe au start dans Live, le publie dans `scroll-started`, le copie avec le rectangle immuable vers le worker de première acquisition. Aucun setter ultérieur, aucune génération automatique de molette. `Manual::with_axis` initialise le noyau avec l'axe choisi.
- `src-tauri/src/scroll_session.rs` : politique commune renommée `Manual`, constructeur `with_axis`; alias `Vertical = Manual` et constructeur `new` vertical conservés pour les anciens appelants/tests **sans modifier ces tests**. Politique moved/no_motion/error/128 vues inchangée.
- `src/capture/Overlay.tsx` : transporte l'axe natif admis vers le HUD vivant; conserve les filtres génération/initiator. Un second `scroll-started` de la même session déjà vivante ne remonte plus le HUD et ne peut en changer l'axe.
- `src/capture/ScrollCapture.tsx` : titre et consignes adaptés (droite / bas); mêmes commandes Acquérir / Arrêter / Annuler et messages d'immobilité non concluante.

Traçage effectué : l'unique appel produit à `scrollStart` est AllInOneHud; ScrollCapture est monté par Overlay. Les quatre handlers sont déjà enregistrés par I01 : **lib.rs non modifié**. Aucun changement aux modules pinned/Quick/history, GDI, codec ou noyau stitch.

## Invariants et limites conservés

- L'axe appartient à la session native, pas aux commandes suivantes ni au dernier brouillon React. Une nouvelle sélection repart en vertical. Les événements de session ancienne n'affectent pas un retrigger.
- Immobilité = `NoMotionUnknown`, jamais « fin de page » universelle. Aucun résultat sans mouvement accepté; ambiguïté/no-overlap invalident le préfixe. Arrêter est une intention explicite et Annuler reste disponible pendant l'acquisition.
- Le noyau inchangé applique aux deux dimensions : **8192 px par côté, 16 × 1024 × 1024 pixels**, recouvrement exact et au moins un quart de la dimension défilante (minimum 2 px). Le codec final inchangé impose PNG 8 Mio et vignette 1 Mio. La sortie horizontale croît en largeur et conserve la hauteur; la verticale fait l'inverse. Stop utilise déjà les dimensions du raster final pour le Rect Quick, non celles du viewport.
- `stop`, `cancel`, `is_current` sont identiques octet logique/fonction à l'entrée de mission (comparaison exacte des textes extraits). La correction I01 show → cancel(id, caller exacts) est conservée et retestée avec l'axe horizontal.
- Publication finale : même point de linéarisation GUI, même unique appel `push_encoded_with_presentation`, même Mode::Scroll et originaux. Aucun nouveau chemin Quick/history ni changement de format.
- Limites préexistantes non étendues : expiration vérifiée à step/stop à 300 s, sans timer autonome de libération au repos; cibles animées, chrome fixe et chevauchements non exacts peuvent être refusés. Défilement uniquement dans le sens positif annoncé (bas / droite), pas de bidirectionnel implicite.

## RED/GREEN et commandes réellement exécutées

Cwd de toutes les validations : `C:/Users/<utilisateur>/Documents/PromptShot/app`. Préfixe d'enregistrement : `python tests/out/v3-horizontal-integration/run.py <nom> <commande...>`; les commandes ci-dessous sont les sous-commandes réellement lancées. Pas de npm pretest/prebuild/sync-ds.

| Commande / preuve | Exit et résultat |
|---|---|
| `node node_modules/vitest/vitest.mjs run src/capture/ScrollHorizontal.test.tsx --no-cache` — frontend-red | **1**, 3 FAIL avant implémentation : sélecteur d'axe absent. |
| `rustc --edition=2021 --test tests/v3-horizontal-integration/session_tests.rs -o tests/out/v3-horizontal-integration/session-tests.exe` — session-red | **1**, interface Manual absente (E0432), pas un FAIL runtime du stitcher. |
| `node node_modules/vitest/vitest.mjs run --config tests/out/v3-horizontal-integration/source.config.mjs` — contract-red | **1**, contrat source `axis: Option<ScrollAxis>` absent avant raccord backend. |
| Même commande rustc — session-compile, puis `tests/out/v3-horizontal-integration/session-tests.exe` — session-green | **0 / 0**, **5 PASS** : pixels exacts horizontal/vertical, largeur/hauteur, immobilité, ambiguïté terminale, borne latérale, budget vues/pixels. |
| `node node_modules/vitest/vitest.mjs run src/capture/ScrollHorizontal.test.tsx src/capture/ScrollCapture.test.tsx --no-cache` — frontend-green | **0**, 6 PASS. |
| Même config source — contract-green | **0**, 1 PASS textuel, distinct des tests exécutant le backend. |
| `node node_modules/typescript/bin/tsc --noEmit --incremental false` — tsc | **0**, aucun diagnostic. |
| `node node_modules/vitest/vitest.mjs run src/capture --no-cache` — frontend-targeted | **0**, **17 fichiers / 152 tests PASS**. |
| `node node_modules/vitest/vitest.mjs run --no-cache` — frontend-global | **0**, **84 fichiers / 1042 tests PASS**. Ne pas ajouter les tests ciblés à ce total. |
| `cargo check --manifest-path src-tauri/Cargo.toml --offline --locked` — cargo-check puis cargo-check-final | **0 / 0**, vrai produit, run/Builder/generate_handler conservés; 11 warnings dans le dernier log. |
| `cargo test --manifest-path src-tauri/Cargo.toml --offline --locked --lib capture::scroll_axis_tests -- --nocapture` — product-axis-tests | **0**, **2 PASS**, 122 filtrés : serde/default/refus + encodage/décodage PNG et vignette pixel exact aux deux axes. |
| `rustc --edition=2021 --test tests/v3-scroll-spike/session_tests.rs -o tests/out/v3-horizontal-integration/vertical-tests.exe`, puis cet EXE | **0 / 0**, **6 PASS**, anciens tests non modifiés. |
| `rustc --edition=2021 --test tests/v3-scroll-spike/core_tests.rs -o tests/out/v3-horizontal-integration/core-tests.exe`, puis cet EXE | **0 / 0**, **9 PASS**, noyau inchangé. |
| `cargo test --manifest-path tests/v3-s01-harness/Cargo.toml --offline --locked --target-dir tests/out/v3-horizontal-integration/module-target -- --skip retained_gdi_views_pass_product_session_and_final_codec_without_offsets` — codec-regression | **0**, **3 PASS**, 1 filtré, doc-tests 0. Test retained **non rejoué**, car son ancien chemin écrit une preuve historique. |
| `python tests/v3-horizontal-integration/boundary.py horizontal` — boundary | **0**, rustc **0** puis **4 PASS / 0** : rollback show horizontal, nouvelle admission avec axe horizontal conservé, génération récente non annulée, caller étranger/périmé refusé. |
| `python tests/out/v3-horizontal-integration/verify.py` — preservation | **0**, staging identique, sources protégées/candidat I01/noyau/codec inchangés; stop/cancel/identity inchangés; PNG retained ancien inchangé. |

La couverture nouvelle React exécute les vrais Overlay/AllInOne/ScrollCapture sous jsdom avec IPC/événements doublés : sélection horizontale, payload, axe natif du HUD, absence de sélecteur après admission, direction, immobilité distincte de fin, arrêt explicite, annulation pending et événements périmés après retrigger. Les anciens tests continuent à vérifier le refus de publication d'un préfixe ambigu.

Le témoin boundary est une adaptation dans une **nouvelle feuille** du témoin I01; ses fonctions start/cancel/is_current/active sont extraites des sources courantes. OS, fenêtres, émission et état d'App sont doublés; Quick/history n'y sont pas fournis. Il ne qualifie pas l'IPC natif, la capture GDI, ni un véritable show Windows refusé. Les tests serde/codec supplémentaires sont de la couverture backend réelle exécutée via cargo, pas une prétendue campagne native ni une nouvelle preuve physique horizontale.

## Préservation, incidents et état rouge connu

`preservation-before.json`, `preservation-final.json` et `product-delta.patch` conservent l'entrée dirty, empreintes et delta de mission. L'index/staging est identique. Aucun reset/commit/push, aucune édition ETAT/DECISIONS, aucune source Quick/history/pinned modifiée. L'EXE privé I01 reste à sa place, empreinte inchangée : `6d9932f398d2721e5abc27e72c87359168f1a841a2d2c83132ebdd5b37233a77`; il **ne contient pas** ce nouveau code horizontal et reste disponible pour la recette concurrente F02/F03. Sa feuille et son banc n'ont pas été exécutés ni réécrits ici; seul le script boundary historique a été lu pour adaptation ailleurs.

La suite Rust globale n'a pas été rejouée dans cette mission ciblée. Son rouge historique documenté I01 (`history_adapter...synthetic_actor_persists_only_under_guard_reserved_history_leaf`, attente sans `diagnostic`) **n'est ni corrigé ni masqué**; les 2 tests cargo ciblés verts ne signifient pas suite globale verte. Les filtres ciblés sont explicitement affichés ci-dessus.

Warnings inutilisés conservés, dont l'alias/constructeur vertical de compatibilité maintenant inutilisés dans le produit mais utilisés par les anciens témoins. Le linter ponctuel de l'outil patch utilise une édition Rust incorrecte pour capture.rs (2015); les vrais cargo check/test ci-dessus sont l'autorité et passent. Un premier patch multihunk ambigu a été refusé atomiquement sans mutation; resoumis avec contexte précis. Aucun blocage compilation restant observé.

## Fichiers et handoff

Produit modifié : les sept fichiers du delta ci-dessus. Ajouts pérennes : `src/capture/ScrollHorizontal.test.tsx`, `tests/v3-horizontal-integration/session_tests.rs`, `tests/v3-horizontal-integration/axis_contract.test.ts`, `tests/v3-horizontal-integration/boundary.py`; présent rapport. Logs/configs/snapshots/témoins exécutables de test (pas release) uniquement dans `tests/out/v3-horizontal-integration/`.

**Prochaine qualification, à autoriser séparément** : revue du delta, nouveau candidat Tauri privé construit depuis ces sources, puis SYNTH via vraie UX verticale et horizontale : au moins deux acquisitions manuelles, exactitude du PNG, un seul Quick, Annoter/original, arrêt, annulation pendant registration/encodage sans publication, génération périmée, HUD hors contenu, géométrie restaurée et historique/réouverture. Ne pas utiliser le candidat I01 figé pour qualifier ce delta. Garder le résultat H01 tel quel : callback HWHEEL de fixture diagnostiqué, campagne d'assemblage horizontal physique NON ACQUISE à cause des entrées concurrentes non attribuées. Aucun bug moteur horizontal n'est prouvé par cette panne de banc.

Restent NON VÉRIFIÉS ici : UX/rendu natif du nouveau choix d'axe, molette/trackpad cible, fidélité physique horizontale produit, DPI/multi-écrans natifs, latence/mémoire, livraison Quick/history/éditeur en application réelle. Cette mission livre **une intégration source testée et compilable**, pas une clôture V3 ou une validation utilisateur.
