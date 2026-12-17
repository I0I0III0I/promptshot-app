# I03 — candidat privé, répétition du HUD

## Résultat

**PASS build Tauri normal offline/locked et frontend global.** Candidat privé reconstruit avec le correctif minimal de `V3_SCROLL_REPEAT_FIX.md`. La qualification native propre à I03 est séparée dans `V3_I03_NATIVE.md` ; aucun résultat I02 n'est étendu à ce binaire. Pas de clôture V3 ni d'installation personnelle.

- EXE : `C:/Users/<utilisateur>/Documents/PromptShot/app/tests/out/v3-integrated-03/cargo-target/release/promptshot.exe`
- SHA256 : **`293a0caa0406309f533adb714387ae89669cc221a8171480d9bff4e2ec3ddfd1`**.
- Taille : **13 828 608 octets**.
- ProductName : `PromptShot SYNTH V3 Integrated 03`.
- Identifier : `dev.promptshot.qa.v3.integrated03.624456baa4284255a435cb3361a69b16`.
- Source figée : **241 fichiers**, manifeste `tests/out/v3-integrated-03/source-before.json`, SHA256 `d5867b1db8a8b183b29bc995ab1b0801f2336347236951adf6751dd69bcba81f`.

## Revue ciblée avant build

Lecture de `hide_hud`, `start`, `stop`, `cancel` et des contrats de répétition. **Pas de nouveau défaut établi ni modification produit pendant cette mission.** Les deux appels au helper suivent le retrait du slot exact, sur GUI : stop filtre `id+owner` et cancellation avant `guard.take`, puis hide avant publication Quick ; cancel filtre `id+window.label`, retire, marque l'AtomicBool, libère le mutex, puis hide et terminal. Un vieux callback stop ne passe pas le filtre d'une nouvelle session. `hide_hud` synchronise d'abord le cache du framework par `window.hide()`, puis conserve SW_HIDE natif. Pas d'attente ou tâche différée ajoutée.

Réserve conservée : retour `window.hide()` ignoré ; le fallback natif ne prouve pas le reset du cache en cas d'erreur framework. La synchronisation dépend du dispatch GUI actuel. La revue est ciblée par ce worker, pas une nouvelle revue indépendante de tout V2/horizontal.

Comparaison manifeste I02→I03 : seuls **`src-tauri/src/scroll_capture.rs`** (`97e08b2c…` → `6d87ef09fb3d15e4334f9c10345e647ade18fd704d98f92d220fd1f58ac285f9`) et ajout **`src/capture/ScrollRepeat.test.tsx`** changent. Cargo.lock identique. Les fichiers produit n'ont pas été modifiés ici.

## Commandes et preuves

Cwd des commandes frontend/build : `C:/Users/<utilisateur>/Documents/PromptShot/app` ; Python exact : `C:/Users/<utilisateur>/AppData/Local/Programs/Python/Python312/python.exe`.

| Commande | Résultat | Preuve sous `tests/out/v3-integrated-03/` |
|---|---|---|
| `"<PY>" -B tests/out/v3-integrated-03/prepare_build.py` | **exit 0** | prepare-command.log, effective-prepare-build.py, recipe-provenance.json |
| CLI normal `node.exe node_modules/@tauri-apps/cli/tauri.js build --no-bundle --ci --verbose --config <I03>/tauri-private.json -- --offline --locked` | **exit 0** ; vrai tsc + Vite + Cargo release/custom-protocol | build-command.json, build-result.json, build.log |
| Première validation par `node` (vitest et tsc) | **exit 1 chacun**, seulement `stdin is not a tty` ; aucun test/compilateur exécuté | frontend-global.log, typecheck.log, conservés RED |
| Reprise exacte via **`node.exe`** : `node.exe node_modules/vitest/vitest.mjs run --no-cache --reporter=default --reporter=json --outputFile=tests/out/v3-integrated-03/frontend-global-retry.json` | **exit 0, 85 fichiers / 1045 tests PASS, 0 FAIL** | frontend-global-retry.log/json |
| `node.exe node_modules/typescript/bin/tsc --noEmit --incremental false` | **exit 0**, sortie vide | typecheck-retry.log |
| Depuis racine : `"<PY>" -B app/tests/scroll_repeat_boundary.py green` | **exit 0, 5 PASS** ; frontières OS/framework doublées | repeat-boundary-recheck.log |
| Depuis racine : `"<PY>" -B app/tests/out/v3-integrated-03/verify_final.py` | **exit 0**, sources stables, I02 stable, 5 copies indépendantes, absence processus candidat | final-verification.json |

L'incident `node` est une **PANNE COMMANDE/ENVIRONNEMENT** du wrapper shell interactif, pas une source TypeScript non compilable. Aucun changement source pour le contourner, aucun prebuild/pretest/sync-ds. La campagne n'a commencé qu'après tsc/global/build réellement verts.

## Préservation / limites

Cache I02 copié par **`shutil.copytree`**, sans hardlinks inter-candidats ; cinq rlib comparées avec `samefile=false`. EXE I02/I03 distincts. Le lien interne que Cargo peut créer entre release et deps n'est pas un partage inter-candidats. FrontendDist, Cargo target et temp privés. `CARGO_NET_OFFLINE=true`, `--offline --locked`, configuration singleton neuve attestée dans l'EXE et les fingerprints.

I02 reste au SHA256 `15deb21febdd3bd8392847f24d91788851c6768a621f9640e6d26f51e354bec0`, ni rebuild ni remplacement ; preuves historiques non réécrites. Aucun ETAT/DECISIONS modifié, commit/reset/push, installation ou registre. Warnings du build conservés ; aucune suite Rust globale promue verte, réserves historiques inchangées. Les témoins Rust extraits ne remplacent pas les mesures HWND natives.
