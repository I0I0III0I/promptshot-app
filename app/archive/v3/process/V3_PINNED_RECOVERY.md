# V3 — récupération indépendante des flottantes / bordure Windows

## Résultat et périmètre

Implémentation source et compilation vérifiées ; **aucune qualification de l’UI native ni validation I0I0III0I**. Aucun lancement PromptShot, interaction bureau, arrêt de processus, compilation release, installation, registre, commit, reset ou push. Branche `v3`, état dirty/staging préexistant conservé. Aucun changement capture/scroll/réglages/éditeur/DS partagé/ETAT/DECISIONS.

### Récupération directement visible

- Au premier verrouillage, une petite commande **native Windows indépendante** est créée : « Rendre les flottantes interactives ». HWND opaque interactif, topmost, bouton natif accessible ; il ne partage pas le HWND traversant. Pas de nouvelle WebView, route, permission ou IPC de récupération à élargir. Ce choix évite l’attente de chargement d’un deuxième renderer avant verrouillage.
- Création, bouton, affichage et demande de peinture précèdent l’application du style traversant. Lecture de visibilité, classe, PID, état activé et absence de `WS_EX_TRANSPARENT` avant admission ; le bouton doit exister. Un refus empêche l’activation. En cas d’échec après début de mutation native, retour forcé aux clics normaux ; si le rollback échoue lui-même, état conservateur verrouillé et commande de secours conservée.
- Position initiale en haut à droite de la **zone de travail** du moniteur de la flottante, 400×92 pixels logiques convertis selon son DPI ; rectangle clamped, origines négatives admises, trop petit/DPI invalide refusés. Fenêtre déplaçable par son titre ; pas de panneau plein écran. Un verrouillage suivant remet la commande topmost sans prendre le clavier.
- Durée de vie liée au **nombre réel de propriétaires verrouillés**, pas à un compteur d’intentions : destruction dès le dernier déverrouillage ou `Destroyed`, conservation pendant une fermeture simplement soumise. Nettoyage de l’AppHandle au `WM_NCDESTROY`, garde de propriété pendant les refus de création et de destruction. Une destruction inattendue tente de rétablir les clics via les propriétaires enregistrés. Aucun scan par préfixe de fenêtres étrangères.
- Le clic natif accepte seulement le bouton enfant ID 1 du HWND de récupération. Toute action lock conserve l’identité Tauri injectée et la table d’originaux attribués ; aucun paramètre de cible libre ajouté. Garde de réentrance pendant le pompage Windows et contrôle révision/fermeture avant publication du nouvel état.
- Secours de notification Windows conservé, texte principal unifié : « Rendre les flottantes interactives ». L’aide explique le bouton séparé **avant activation**, ainsi que l’icône près de l’heure et ^. En mode traversant, la flottante ne présente plus de faux boutons/croix inopérants : seulement l’indication d’utiliser la commande séparée. Au retour interactif les commandes et leur état reviennent.

### Verre dynamique : vraie voie native, résultat visuel NON QUALIFIÉ

Inspection : Tauri 2.12.5 et `window-vibrancy` 0.8.1 sont déjà en cache ; Windows/DWM est déjà utilisé dans le projet. Le wrapper Windows de vibrancy emploie notamment `DWMWA_SYSTEMBACKDROP_TYPE` / `DWMSBT_TRANSIENTWINDOW` pour l’acrylique récent ; les wrappers Tauri ne constituent pas une preuve d’effet visible.

Le patch utilise directement les APIs **déjà disponibles** : `DwmExtendFrameIntoClientArea` puis `DwmSetWindowAttribute(38, 3)` et `DwmGetWindowAttribute` pour vérifier l’admission du matériau transitoire Windows 11 22H2+. Le binding local documenté de la structure MARGINS (quatre i32) évite d’ajouter une feature/dependency UI_Controls uniquement pour ce type. Aucun téléchargement, aucune dépendance ajoutée. Les échecs restaurent l’absence de backdrop et une extension de cadre nulle.

Une bande de bordure est réservée ; titre et commandes restent opaques dans les tokens DS. **Fallback solide DS** quand la demande native n’est pas admise, annoncé explicitement dans l’aide. Aucun `backdrop-filter` CSS ni fausse affirmation de floutage du bureau. Le booléen `nativeGlass` signifie admission HRESULT + attribut relu, **pas preuve de pixels floutés**. La politique Windows, la transparence système et le contraste peuvent empêcher l’effet même après admission. La compatibilité avec le HWND transparent WebView2, le déplacement, le hit-test et la qualité du verre restent à qualifier sur candidat neuf autorisé. Pas de promesse d’acrylique universel ni de clôture visuelle du point 10.

## Fichiers

Produit : `src-tauri/src/pinned.rs`, nouveau `src-tauri/src/pinned_recovery.rs`, raccord `Destroyed` dans `src-tauri/src/lib.rs`, libellé `src-tauri/src/tray.rs`, `src/pinned/Pinned.tsx`, `src/pinned/pinned.css`.

Tests : `src-tauri/src/pinned_recovery_tests.rs`, `src-tauri/src/pinned_state_tests.rs`, `src/pinned/Recovery.contract.test.ts`, adaptation/ajout `src/pinned/Pinned.test.tsx`. Route et capabilities inchangées.

## Exécution et preuves

Depuis `app/`, commandes directes sans lifecycle npm qui régénérerait le DS. Répertoire **`tests/out/v3-pinned-recovery/`** ; SHA256 des dix fichiers source/tests dans `source-receipt.json`.

| Commande / étape | Résultat / preuve |
|---|---|
| `node node_modules/vitest/vitest.mjs run src/pinned/Recovery.contract.test.ts` avant implémentation | exit 1, trois contrats absents, `red.log` |
| Test DOM « aucun faux bouton » avant masquage des contrôles verrouillés | exit 1, bouton encore présent, `locked-ui-red.log` |
| `node node_modules/vitest/vitest.mjs run src/pinned` final | exit 0, **26 tests / 2 fichiers**, `vitest-final.log` |
| `node node_modules/typescript/bin/tsc --noEmit` final | exit 0, `tsc-final.log` |
| `cargo check --offline --locked` depuis `src-tauri/` final | exit 0, `cargo-check-final.log` |
| `cargo test --offline --locked --lib pinned:: -- --nocapture` final | exit 0, **10 tests**, `rust-tests-final2.log` |
| `git diff --check -- src-tauri/src/lib.rs src-tauri/src/tray.rs` | exit 0, `diff-check.log` |

Tests Rust : ordre show→lock et refus avant lock avec frontières natives doublées ; unlock ne dépendant jamais de show ; rectangle négatif / DPI 100–300 % / écran trop petit ; table réelle des propriétaires avec snapshots SYNTH en mémoire, deux locks, unlock et destruction idempotente, close soumis distinct de Destroyed ; réentrance/révision plus récente dominante ; fermeture/destruction durant mutation ; styles traversants read/write/read/rollback ; refus des callers étrangers ; taille et déplacement existants. Les données SYNTH ne sont pas des captures utilisateur ; aucun HWND n’est créé par ces tests.

Tests React : véritable composant dans jsdom, commandes natives doublées ; absence de bouton dans la surface verrouillée, récupération adressée/révisions, snapshot tardif, erreurs/teardown, rétablissement des contrôles et conservation opacité, régressions slider/clavier existantes. Les trois tests de contrat source sont des garde-fous de câblage, pas une simulation d’interaction Windows.

**Incident compilation conservé** : premier `cargo check` exit 101 (`cargo-check.log`) : `MARGINS`/extension du cadre requéraient UI_Controls non activé, `IsWindowEnabled` était dans une autre famille de bindings. Corrigé avec ABI DWM locale et lecture du style `WS_DISABLED` ; check final et vrais tests Cargo passent. Avertissements Rust existants hors périmètre conservés dans les logs. Les messages de lint outil « Rust 2015 async » ne sont pas le résultat Cargo : le manifeste réel utilise edition 2021.

## Limites / prochaine recette autorisée

- Aucune preuve physique de clic traversant ni du bouton natif indépendant ; nécessité d’un candidat nouveau lié aux hashes, d’une cible SYNTH sous-jacente, puis récupération sans cliquer la flottante. La lecture des styles ne suffit pas.
- Aucun test visuel verre/bordure/contraste natif, lecteur d’écran ou Tab/espace natif ; couleurs/bouton de récupération sont les contrôles système Windows (pas une imitation HTML du DS). Géométrie testée mathématiquement, pas placement HWND multi-DPI réel.
- Pas de gestion dédiée du changement à chaud de topologie pendant que la commande est déjà ouverte ; placement initial clamped et titre déplaçable, secours notification conservé. À qualifier avant acceptation multi-écrans.
- Une fermeture native déjà soumise conserve son propriétaire jusqu’au Destroyed ; si elle ne se termine pas, la commande reste visible et le refus explicite n’est pas transformé en faux succès.
- Aucun EXE utilisateur remplacé. Ce rapport clôt le patch **source/compilation**, pas l’acceptation native des points 10/11.
