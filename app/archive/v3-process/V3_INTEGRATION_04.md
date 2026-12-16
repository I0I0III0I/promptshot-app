# I04 — intégration privée des retours utilisateur

## Résultat

**Candidat I04 neuf réellement construit par le CLI Tauri normal, release/custom-protocol, offline/locked ; aucun lancement UI.** Frontend global final : **1081 PASS / 100 fichiers**, TypeScript PASS. Recovery : **16 tests Rust PASS**, revue ciblée R1–R3 sans nouveau blocage établi. Auto-scroll : **20 tests de frontières PASS**, avec la divergence partial-tail explicitement conservée.

**La suite Rust globale reste ROUGE : 143 PASS, 1 FAIL, 1 ignored, exit 101.** L'unique échec a été réconcilié par nom, assertion et hashes avec le défaut diagnostic historique ; il n'est ni masqué ni transformé en succès. Aucune acceptation utilisateur, qualification native I04 ou clôture V3.

## Identité du candidat

- EXE : `C:/Users/<utilisateur>/Documents/PromptShot/app/tests/out/v3-integrated-04/cargo-target/release/promptshot.exe`
- SHA256 relu après construction et à la vérification finale : **`3cbfc8a656a2b954fba29348c66138112697ef4e01a79f1337c6deea443a0da2`**.
- Taille : **14 000 640 octets**.
- ProductName : `PromptShot SYNTH V3 Integrated 04`.
- Identifier : `dev.promptshot.qa.v3.integrated04.388c962d0eae4b8ba222aa5c8d1dc17a`.
- Manifeste **as-built**, 264 fichiers : `tests/out/v3-integrated-04/source-before.json`, SHA256 **`37d361b0cee9aae1b4abd64d0833cb671461ec34a8a948646c71d182ae7268a0`**. Sources identiques en fin de build (`source-after.json`).
- Manifeste après correction du seul test : `source-final.json`, SHA256 **`114a42ac092758f2494dd5657b249d14ec7926148e27c97d874f37952d1a59e1`**. **Une différence explicite : `src/editor/EditorExport.test.tsx`**, fichier non incorporé au produit compilé. Tous les inputs produit compilés sont inchangés ; aucun second build prétendu. Le reçu historique `candidate.json.source_unchanged` décrit la fenêtre du build, pas l'absence de cette correction ultérieure du banc.

Preuves exclusivement neuves : `app/tests/out/v3-integrated-04/`. `candidate.json`, `final-verification.json`, `delta-I03-I04.json`, `recipe-provenance.json`, logs/commandes et manifestes en conservent la provenance. Le delta d'entrée I03→I04 comprend **58 fichiers ajoutés ou modifiés**, calculés sur les deux manifestes ; ce n'est pas une revendication de 58 corrections indépendantes.

## Recette et préservation

Adaptation de `v3-integrated-03/effective-prepare-build.py` : feuille I04, nom/identifier distincts, copie **ordinaire `shutil.copytree`** du cache I03, sans hardlinks inter-candidats. EXE/PDB racine copiés retirés avant compilation. Cinq paires de rlib vérifiées avec `samefile=false` ; EXE I03/I04 également distincts. Cargo peut conserver ses liens internes dans le nouveau target : aucun partage de fichier modifiable avec I03 par cette copie.

Commande effective depuis `app/` :

`node.exe node_modules/@tauri-apps/cli/tauri.js build --no-bundle --ci --verbose --config C:/Users/<utilisateur>/Documents/PromptShot/app/tests/out/v3-integrated-04/tauri-private.json -- --offline --locked`

`beforeBuildCommand` utilise les binaires locaux **tsc puis Vite**, sans lifecycle npm/prebuild/sync-ds, vers `frontend-dist` privé. `CARGO_TARGET_DIR`, TEMP/TMP/TMPDIR privés ; `CARGO_NET_OFFLINE=true`, CI=true ; variables TAURI/PROMPTSHOT_TEST héritées retirées. Le log atteste `cargo build --offline --locked --bins --features tauri/custom-protocol --release` et **Finished release en 3m49s**. PE, nouvel identifier embarqué et fingerprints TAURI_CONFIG/custom-protocol contrôlés. Warning de taille de chunk Vite et **13 warnings Rust release** conservés, aucun cargo fix.

I03 demeure exactement au SHA256 **`293a0caa0406309f533adb714387ae89669cc221a8171480d9bff4e2ec3ddfd1`** ; ni rebuild ni remplacement ni interaction avec sa session. Aucun install, registre, kill, commit/reset/push, capture ou lancement du candidat. Aucun ETAT/DECISIONS modifié. Les tests Rust utilisent le target dev déjà présent, distinct du target release privé ; pas les anciens EXE de recette. Aucune preuve historique réécrite. La lecture finale n'observe aucun processus du chemin I04 ; elle ne prétend pas attester l'absence de toutes sessions étrangères.

## Vérifications fraîches et sorties brutes

Python : `C:/Users/<utilisateur>/AppData/Local/Programs/Python/Python312/python.exe`. Frontend depuis `app/`, Cargo depuis `app/src-tauri/`. Les fichiers `*-command.json` conservent commande/cwd/**exit réel**. **Les wrappers initiaux `run_checks.py` et `run_rust.py` finissent 0 après continuation : cela n'annule jamais leurs sous-commandes rouges ci-dessous.** Le wrapper de correction `run_fixed.py` propage, lui, les erreurs.

| Commande / portée | Résultat brut | Preuve sous la feuille I04 |
|---|---|---|
| Préparation + CLI Tauri normal ci-dessus | **0** ; build réellement terminé | `prepare-command.log`, `build.log`, `build-result.json` |
| Vitest global initial `run --no-cache` | **1**, 1075 PASS / **6 FAIL**, 100 fichiers | `frontend-global.log/json`, `frontend-global-command.json` |
| `node.exe node_modules/tsx/dist/cli.mjs ../design/promptshot-ui/tests/appFlow.test.ts` | **0**, parcours affichés `ok` | `app-flow.log`, `app-flow-command.json` |
| `node.exe node_modules/typescript/bin/tsc --noEmit --incremental false` initial | **0** | `typecheck.log`, `typecheck-command.json` |
| Vitest ciblé `src/editor/EditorExport.test.tsx` après fix du mock | **0**, **6 PASS** | `frontend-export-fixed.log`, commande JSON |
| Vitest global final mêmes options, sans skip | **0**, **1081 PASS / 100 fichiers, 0 FAIL** | `frontend-global-fixed.log/json`, commande JSON |
| tsc final mêmes options | **0** | `typecheck-fixed.log`, commande JSON |
| `cargo check --offline --locked` | **0**, warnings conservés | `cargo-check.log`, commande JSON |
| `cargo test --offline --locked --lib pinned:: -- --nocapture` | **0**, **16 PASS** | `rust-pinned.log`, commande JSON |
| `cargo test --offline --locked --lib -- --test-threads=1` | **101**, **143 PASS / 1 FAIL / 1 ignored** | `rust-global.log`, commande JSON |
| Banc auto existant `p1_verify.py`, seulement OUT relocalisé en mémoire | rustc **0**, tests **0**, **20 PASS** | `auto-command.log`, `auto-boundary/i04-*`, `auto-recipe-provenance.json` |
| Réconciliation puis vérification finale | **0**, hashes/source/copie/totaux réellement relus | `rust-failure-reconciliation.json`, `final-command.log`, `final-verification.json` |

Ne pas additionner les 6 tests ciblés aux 1081 ni les 16 pinned à la suite Rust globale : ils s'y retrouvent. Le banc auto inclut ses tests Clock ; ce sont des frontières produit réelles avec OS/GDI/temps/codec/Quick doublés, pas une capture bureau.

### Frontend : cause minimale corrigée, premier rouge conservé

Les six échecs sont **tous dans `EditorExport.test.tsx`** : copie/sauvegarde finale ; snapshot avant fonts/concurrence ; erreurs/annulation ; imports incomplets ; close/projet pendant export ; geste Glisser. Même exception à l'initialisation : `TypeError: document.fonts?.load is not a function`, `Editor.tsx:188`.

Diagnostic source : le lot polices appelle désormais la vraie méthode FontFaceSet.load pour charger explicitement les deux faces locales ; ce banc ancien remplaçait `document.fonts` par **`{ready}` sans `load`**. **Défaut d'intégration du double de test**, pas panne de chargement observée dans WebView2. Le correctif ajoute uniquement `load:vi.fn(async()=>[])` au mock, et exige explicitement les appels pour `Geist Variable` et `Geist Mono Variable`. Aucune option défensive affaiblissant le produit, aucune assertion retirée, aucun skip. Les doubles de `ready` différé continuent de vérifier la préparation des sorties. Un diagnostic puis fix ciblé et global verts ; pas de boucle de tentatives. Aucune source runtime modifiée par cet intégrateur.

### Rust : unique échec historique confirmé, pas présumé

Échec exact : **`history_adapter::tests::synthetic_actor_persists_only_under_guard_reserved_history_leaf`**, `history_adapter_tests.rs:73` : obtenu `["diagnostic", "history-data", "webview-data"]`, attendu `["history-data", "webview-data"]`.

`reconcile.py` compare la liste exhaustive des échecs et cette assertion avec `v3-integrated-01/cargo-product-tests.log`. Même unique échec. SHA256 de **`history_adapter_tests.rs`, `test_webview_profile.rs`, `test_diagnostic.rs` identiques à I01 et I03** ; détails dans `rust-failure-reconciliation.json`. Il ne s'agit pas d'un nouvel échec recovery ni d'une compilation rouge. Le diagnostic icône de test sans ressource est aussi conservé. Le test ignoré préexistant est `export::tests::generated_fixture_roundtrips_real_flattened_png` ; aucun ignore ajouté. Pas de modification de ce test V2 pour repeindre la suite verte.

## Revue ciblée du delta recovery

Détail dans `recovery-review.md`, relié au nouveau `rust-pinned.log`. **6/6 entrées du reçu final auteur `v3-recovery-fix/source-receipt.json` correspondent aux fichiers actuels**, dont les quatre sources/tests recovery.

- **R1** : la demande reste pending sous garde ; drain après libération, même sur Err. Test synchrone de vraie sémantique GUI immédiate au milieu du second propriétaire, pas un faux différé. Réadmission du secours après mutation, refus si disparition ; garde HWND/génération et refus partiel puis retry testés. WndProc lu, pas réellement exécuté par ce témoin.
- **R2** : closing interdit le relock, pas l'unlock d'urgence. Close accepté sans Destroyed conserve l'original ; un retry appelle réellement le natif et remonte son refus. Deux propriétaires et destruction idempotente couverts. Bouton/croix routent source vers la même récupération ; aucun clic HWND revendiqué.
- **R3** : work area/DPI recalculés à chaque réutilisation ; SetWindowPos contrôlé, rectangle et WS_EX_TOPMOST relus. Refus et hors-écran/reclamp testés au seam réel ; événements de topologie raccordés. Diffusion Windows, DPI et Z-order physiques restent à éprouver.

**Pas de nouveau défaut bloquant établi dans ce delta ; les trois défauts source antérieurs ont une réponse cohérente.** Ce verdict admet une future recette autorisée, pas la fonction utilisateur. Refus OS simultané d'unlock et création de secours, boutons/DPI et messages réels, verre dynamique/contraste restent réservés. DWM n'a pas changé ; retours de nettoyage toujours non confirmés.

## État des 13 critères — I04, pas transfert des preuves natives I03

Tous les retours sont incorporés au snapshot produit. **Aucune ligne n'est acceptée par I0I0III0I ni qualifiée nativement sur I04.** Les rapports I03 native/finish/editor/project ont été lus : ils attestent l'ancien binaire et ses parcours assistés, pas l'automatique ou les gestes nouveaux.

| ID | État source/offline dans I04 | Réserve / prochain gate natif minimal |
|---|---|---|
| 1 Retournements | Icônes distinctes et actions exercées React, global vert | Lisibilité DPI + clic réel horizontal/vertical sur SYNTH asymétrique |
| 2 Calques | DnD liste, ordre pixel/codec, sélection et historique couverts | Vrai drag WebView, longue liste, Save/reopen utilisateur |
| 3 Marge | Preview bornée et transaction de geste ; bancs raster exécutés dans global | Mesures sous charge ici non budgets production ; préparation froide, input→paint et pauses natives non qualifiés |
| 4 Flèche manipulable | Milieu/extrémités, affine/undo/codec/hit canvas couverts | **Double→Courbe perd double tête**, compromis non accepté ; petits handles et gestes natifs réservés |
| 5 Pointe épaisse | Corps rétracté partagé écran/export, oracle raster vert | Esthétique/DPI, flèches courtes/courbes repliées et vrai export à observer |
| 6 Maj/Espace | Aide et comportements Zone/AIO intégrés, tests globaux verts | Touches Windows/AZERTY, focus initial et relâchement sans saut à essayer |
| 7 Croix Réglages | hide et garde brouillon/sauvegarde intégrés, tests verts | Croix/Alt+F4, fenêtre masquée, app active et relire réglage sur I04 |
| 8 Auto-scroll | Acquisition/assemblage automatiques, admission jitter et bail encode, banc frais 20 PASS | **Queue partielle identique : ready peut être vrai avec raster faux** ; le PASS constate la divergence. Contenu dynamique/incomplet, débit réel, Stop→Quick/unicité/annulation non qualifiés ; aucun support universel |
| 9 Deux écrans | Barre de choix sur principal et transfert de sélection/générations couverts React | Deux HWND/WebView, gel/relais/DPI réels non prouvés ; HUD de progression secondaire distinct de barre de choix |
| 10 Flottante taille/traversant/verre | Taille appliquée au relâchement, recovery indépendant + R1–R3 corrigés/testés | Clic physique sous-jacent puis bouton/croix indépendante, deux locks, pending close/topologie et pixels DWM à qualifier ; API verre ≠ verre observé |
| 11 Flèches clavier flottante | Activation image locale, aide/contour, 1 px/Maj 10, exclusion contrôles couverts | Déplacement HWND et focus réel après clic/Tab, slider/texte sans interférence |
| 12 Polices ; compteurs | Deux familles locales chargées explicitement ; undo/codec/raster verts | Glyphes WebView/save/reopen ; **compteurs 1,2,3 PLUS TARD**, sans refonte ni acceptation esthétique |
| 13 Noms utilisateur | Heure locale/seconde, défauts et publication noclobber ; tests Rust noms inclus dans global | Dialogues renommer/annuler/remplacement, Save existant et récepteur OLE différé ; remplacement explicite distinct d'automatique |

Matrice de référence conservée : `V3_FEEDBACK_ACCEPTANCE.md`. Les réserves **partial-tail/contenu dynamique** et **Double→Courbe** ne sont pas closes par ce build. Prochaine étape uniquement sous autorisation de session native : recette bornée I04 liée au SHA ci-dessus, en priorité 7/10/11 puis automatique 8, sélection 6/9 et gestes/sorties. Utiliser une trace neuve sous `app/tests/out`, configuration privée et namespace I04 ; aucune installation ou substitution silencieuse à I03.
