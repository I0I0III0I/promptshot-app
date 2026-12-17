# I02 — candidat privé horizontal + correction layout Pinned

## Résultat et identité
**Vrai build Tauri normal offline/locked : exit 0. Aucun lancement application/UI.** Le candidat intègre le delta horizontal revu et le correctif Pinned vérifié dans Edge headless (`V3_PINNED_LAYOUT_FIX.md`). Il est prêt pour la qualification physique séparée, pas qualifié Windows ni livré/validé V3.

- EXE : `C:/Users/<utilisateur>/Documents/PromptShot/app/tests/out/v3-integrated-02/cargo-target/release/promptshot.exe`
- SHA256 relu après build : **`15deb21febdd3bd8392847f24d91788851c6768a621f9640e6d26f51e354bec0`**.
- Taille réelle : 13 828 608 octets.
- ProductName : `PromptShot SYNTH V3 Integrated 02`.
- Identifier : **`dev.promptshot.qa.v3.integrated02.9989e7e534994e09915af4aed368d821`**.
- Source/config : 240 fichiers figés avant build, tous encore identiques après build et après les validations finales. Les sept fichiers du delta horizontal correspondent exactement à `v3-horizontal-review/reviewed-source-binding.json` (7/7); `horizontal-review-binding.json` l’atteste pour cette source finale.

Preuves build : **`app/tests/out/v3-integrated-02/`** depuis la racine du dépôt, suivant le placement de la recette I01. Ce répertoire est neuf; I01 et ses preuves n’ont pas été réutilisés en écriture. Preuves layout distinctes : **`tests/out/v3-pinned-layout-fix/`** depuis la racine.

## Commandes exécutées et résultats
Depuis `C:/Users/<utilisateur>/Documents/PromptShot/app`, sans npm prebuild/pretest ni sync-ds :

| Commande | Exit / résultat | Preuve |
|---|---|---|
| `"C:/Users/<utilisateur>/AppData/Local/Programs/Python/Python312/python.exe" tests/out/v3-integrated-02/prepare_build.py` | **0**; wrapper configure/copie puis exécute le CLI normal | prepare-command.log, recipe-provenance.json |
| `node.exe node_modules/@tauri-apps/cli/tauri.js build --no-bundle --ci --verbose --config C:/Users/<utilisateur>/Documents/PromptShot/app/tests/out/v3-integrated-02/tauri-private.json -- --offline --locked` | **0**, 128.512 s pour le CLI; compilation release loguée 1m52s | build-command.json, build-result.json, build.log |
| `node node_modules/typescript/bin/tsc --noEmit --incremental false` | **0** | typecheck.log |
| `node node_modules/vitest/vitest.mjs run --no-cache --reporter=default --reporter=json --outputFile=tests/out/v3-integrated-02/frontend-global.json` | **0**, **84 fichiers / 1043 tests PASS**, zéro FAIL | frontend-global.log/json |
| `node node_modules/tsx/dist/cli.mjs ../design/promptshot-ui/tests/appFlow.test.ts` | **0**, 13 parcours PASS | app-flow.log |
| Vérification finale Python des octets EXE, source freeze, identité I01, indépendance de fichiers cache et liaison revue horizontale | **0** | final-verification.json, horizontal-review-binding.json |

La métrique JSON Vitest `numTotalTestSuites=119` inclut les suites imbriquées : **ce ne sont pas 119 fichiers**. Les 84 fichiers viennent de `testResults` et du résumé textuel. Les tests ciblés Pinned (19) et layout ne sont pas ajoutés au total global frontend.

## Recette et préservation
Lecture/réemploi de `V3_INTEGRATION_01.md`, `v3-integrated-01/prepare_build.py`, `effective-prepare-build.py`, et `build-command.json`. `prepare_build.py` I02 adapte uniquement les chemins, identité et origine cache de la recette effective I01; provenance et script effectif conservés.

- **Cache I01 copié par `shutil.copytree`, sans hardlinks**, vers un target I02 privé. Copie indépendante attestée aussi sur cinq rlib représentatives. Les EXE/PDB racine copiés sont retirés avant compilation.
- Le build Cargo crée normalement un lien interne entre son EXE release et un EXE deps : `st_nlink=2` sur l’EXE final. Ce n’est **pas** un lien vers I01 : `samefile(I01,I02)=false`; pas d’affirmation trompeuse « aucun hardlink nulle part ».
- `CARGO_NET_OFFLINE=true`, `CARGO_TARGET_DIR`, `TEMP/TMP/TMPDIR` privés, `CI=true`; variables héritées `TAURI_*` et `PROMPTSHOT_TEST_*` retirées.
- beforeBuildCommand : binaires locaux TypeScript puis Vite vers frontend-dist privé. Aucun prebuild régénérant le DS. Log : `cargo build --offline --locked --bins --features tauri/custom-protocol --release`.
- PE MZ/PE, identifier présent dans les vrais octets, fingerprints Tauri `custom-protocol` et TAURI_CONFIG exact vérifiés par la recette.
- I01 relu inchangé : SHA256 `6d9932f398d2721e5abc27e72c87359168f1a841a2d2c83132ebdd5b37233a77`. Configuration Tauri produit préservée. Aucun reset, commit, push, installation, registre, modèle supérieur ou délégation.

Warnings conservés : 11 warnings Rust (imports/code inutilisés), plus avertissements frontend éventuels dans les logs; aucun cargo fix ni masquage. Pas de nouveau test Rust global lancé : le rouge historique `history_adapter...synthetic_actor_persists_only_under_guard_reserved_history_leaf` documenté I01 reste ouvert, il n’est pas promu vert par ce build.

## Handoff et limites
La correction layout réelle passe 30 cas / 120 états sans échec et 150/150 contrôles via navigation Tab headless; 50/100/150 %, petits viewports, deux thèmes et trois formats PNG. Source produit modifiée par cette mission uniquement dans `src/pinned/Pinned.tsx` et son test; aucune retouche du delta horizontal revu.

**NON VÉRIFIÉ sur I02 :** fenêtres/capture physiques Windows, taille 50 % native, clic traversant et récupération réelle par tray, axes vertical/horizontal sur cible SYNTH, PNG physiques, annulation/publication Quick réelle, DPI/multi-écrans, latence/mémoire, handoff éditeur/historique. Les preuves I01 ne qualifient pas le binaire I02. La revue horizontale n’est pas une recette physique.

Pour une mission native ultérieure autorisée : employer ce chemin et SHA256 exacts, une trace neuve existante sous `app/tests/out`, `PROMPTSHOT_TEST_OUT` pointant vers cette trace, et `PROMPTSHOT_CONFIG_DIR` privé; ne jamais réutiliser un répertoire de trace consommé. Le namespace privé est distinct, mais aucune instance/endpoint n’a été créée ni attestée ici puisque l’application n’a pas été lancée. Aucun remplacement de l’application personnelle.
