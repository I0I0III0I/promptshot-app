# V3 — Compatibilité réelle `.pshot` double courbe

## Conclusion
**Compatible avec le frontend et le backend Rust actuels ; aucune correction du codec nécessaire.** Six projets synthétiques avec vrai PNG ont traversé `serialize` frontend → validation Rust → écriture atomique sur disque → relecture Rust → `parse` frontend. Les octets, annotations et géométries sont conservés. Le format général reste `version: 1`.

Les variantes sont : double avec `curved: true` créée par `moveArrowHandle`, les quatre anciens styles `standard`, `curved`, `double`, `thin` sans ce champ, et double avec `curved: false`. Les anciens styles ne reçoivent aucun champ ni migration implicite. La double courbe relue conserve ses deux pointes et une trajectoire non rectiligne.

## Chemin inspecté et exécuté
- `src/editor/model/types.ts` : `ArrowAnnotation.curved?: boolean` ; styles historiques conservés.
- `src/editor/model/pshot.ts` : champ optionnel autorisé uniquement sur les flèches, présence exigeant un booléen ; contrôle strict des clés frontend.
- `src-tauri/src/project.rs` : `project_save` appelle `validate_json`, `atomic_write`, puis `read_project` pour vérifier l'écriture ; `open_path` appelle `read_project`. Ces fonctions transportent la chaîne JSON sans réencoder les annotations.
- Le backend utilise `serde_json::Value`, pas une structure d'annotation `deny_unknown_fields`. Il ne rejette donc pas `curved` ; il ne valide pas lui-même son type non plus. Le test des types invalides concerne explicitement le frontend, pas un durcissement Rust nouveau.
- Le harnais `tests/v3-pshot-curved-harness/build.rs` extrait le bloc **contigu exact** de production (imports Path, limites, validation, lecture, écriture atomique, launch_paths), avant l'état Tauri. Il copie le validateur de fond inclus sans le modifier. Aucun faux codec ni mock IO. Les fichiers effectivement relus par Rust sont ensuite consommés par le frontend.

Limites conservées inspectées : 96 Mio de JSON, dimensions 16384 px / 64 Mpx, sources cumulées 128 Mpx, 256 sources Rust ; 10000 annotations et booléen `curved` strict côté frontend. Cette vérification n'ajoute aucune nouvelle limite ni version.

## Exécutions
Depuis `app/` :

```sh
node node_modules/tsx/dist/cli.mjs tests/v3-pshot-curved-harness/roundtrip.ts generate
cargo fmt --manifest-path tests/v3-pshot-curved-harness/Cargo.toml
cargo test --offline --manifest-path tests/v3-pshot-curved-harness/Cargo.toml
node node_modules/tsx/dist/cli.mjs tests/v3-pshot-curved-harness/roundtrip.ts verify
```

Résultat : **6 fixtures générées, 3 tests Rust PASS, 6 relectures frontend PASS**, ainsi que refus frontend de `curved: "true"`, `1`, `null`. Égalité octet pour octet des fixtures et fichiers relus ; égalité des annotations et de `arrowGeometry`. Le remplacement atomique d'un ancien projet par une double courbe fonctionne ; JSON format/version/dimension invalide ne remplace pas les octets valides ; cible de version future jamais écrasée.

Depuis `app/src-tauri/` :

```sh
cargo check --offline --lib
cargo test --offline --lib project::tests:: -- --test-threads=2
```

Résultat : **check exit 0 ; 8 tests projet PASS, 125 tests filtrés**. Les avertissements existants de code/imports inutilisés restent présents (12 au check, 21 au test). Aucune suite Rust générale lancée.

Depuis `app/` :

```sh
node node_modules/typescript/bin/tsc --noEmit
node node_modules/vitest/vitest.mjs run src/editor/arrowRequestedUx.test.ts src/editor/model/pshot.test.ts --maxWorkers=2 --minWorkers=1
```

Résultat : **typecheck global exit 0, sans diagnostic, exécuté deux fois pendant cette vérification** ; **43 tests PASS dans 2 suites**. L'erreur Windows/input antérieure n'est pas reproduite sur le working tree actuel. Cela réconcilie le statut présent avec le PASS final de `V3_EDITOR_REQUESTED_UX.md`, mais ne permet pas d'attribuer rétrospectivement l'échec antérieur à une modification simultanée précise. Aucun fichier Windows ou test frontend propriétaire n'a été édité.

## Delta et limites
- Ajout uniquement de `tests/v3-pshot-curved-harness/` : manifeste/lock, extraction build, tests Rust, script frontend lecture seule du modèle, six fixtures `.pshot` synthétiques reproductibles. Sorties de lecture sous son `target/readback`.
- Aucun changement de production Rust/frontend ; aucun cycle RED/GREEN correctif car aucune incompatibilité constatée et aucun correctif produit. Les tests ajoutés qualifient un comportement existant, ils ne revendiquent pas avoir corrigé un défaut.
- Correctifs préexistants de visibilité, pool éditeur et staging laissés intacts ; aucun changement de l'index Git.
- Aucun lancement UI/dialogue, build release, installation, kill ou opération Git destructive. Les dialogues et le routage natif de fenêtres ne sont pas exercés ; leurs primitives codec/IO réelles le sont.
- **Aucune promesse de compatibilité avec les anciens lecteurs stricts antérieurs au champ `curved`.** Les fixtures historiques sans champ restent lisibles par le lecteur actuel ; cela ne qualifie pas un ancien binaire.
