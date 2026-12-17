# Complément sélection V3 — Area / Window

## Résultat et périmètre

**Défauts source de duplication corrigés sur les entrées accessibles Zone directe et All-In-One → Fenêtre ; régressions hors bureau vertes. Aucune qualification native ni acceptation utilisateur.** Branche `v3`, base dirty/staging conservée. Aucun UI utilisateur, input système, capture bureau, kill, installation, build release, commit/reset/push. ETAT/DECISIONS et chantiers pinned/recovery/tray/lib/éditeur/scroll_auto/scroll_clock non modifiés.

La revue `V3_SELECTION_REVIEW.md` identifiait correctement deux chemins encore actifs : AreaSelect direct conservait des rectangles locaux concurrents ; WindowSelect, atteint depuis le HUD All-In-One, dupliquait source/ombre et barre sur tous les écrans. Le complément ne se limite pas à cacher une barre.

## Delta exact de cette mission

Sources produit (uniquement trois fichiers) :

- `src-tauri/src/capture.rs` : `trigger(Area)` rejoint le domaine All-In-One existant ; le gel et les frames restent inchangés. `selection_relay` accepte séparément un domaine **Window actif et non-AIO**, avec liste bornée `read/claim/snapshot/window-source/window-shadow/confirm/cancel`. Le prédicat AIO existant n'est pas élargi. Génération chaîne exacte, caller réel `overlay-index`, frame existante, propriétaire/principal et cible courante restent vérifiés. Le transfert est aussi refusé si le dernier snapshot est consommé, en plus de busy/reconnaissance.
- `src/capture/Overlay.tsx` : une entrée directe `area` monte désormais le sélecteur partagé AllInOne, pas AreaSelect ; le propriétaire initial est transmis à WindowSelect. AreaSelect reste dans le dépôt pour compatibilité et ses tests unitaires, sans être monté par ces entrées Overlay.
- `src/capture/WindowSelect.tsx` : barre de choix uniquement sur principal ; source/ombre partagées par snapshots du propriétaire et intentions relayées. Le hit-test demeure local et seul le propriétaire affiche la cible. Un clic sur un autre écran demande le transfert puis acquiert depuis ce renderer, jamais depuis le principal au nom d'un autre écran. Ancien target retiré, générations/révisions obsolètes rejetées, réponse de claim réconciliée même avant broadcast, poursuite tardive après démontage supprimée. **Après admission**, conservation du contrat existant : seul le HUD de progression/erreur de l'initiateur subsiste, y compris sur un écran non principal ; ce n'est plus la barre de choix multi-écrans.

Tests ajoutés : `src/capture/SelectionCompletion.test.tsx`, `tests/selection_completion_guard.py`.
Tests adaptés : `WindowAdmission.integration.test.tsx`, `WindowTerminal.integration.test.tsx`, `WindowSelect.integration.test.tsx` : moniteur principal explicite et snapshot du relais doublé ; les anciennes attentes « deux barres utilisables » deviennent « barre principale utilisable + surface secondaire montée sans contrôles ». Assertions de livraison/refus/terminal/retrigger conservées.
Rapport ajouté : ce fichier. Aucun changement de `api.ts`, `useWindowCapture.ts`, AllInOneHud ou des commandes d'acquisition Window/OCR/scroll.

Preuve du delta produit **par rapport au début de cette mission, pas à HEAD dirty** : `tests/out/v3-selection-completion/baseline.json` et `product-delta.patch`, à la racine du dépôt. `source-sha256.json` lie les huit sources/tests ciblés aux octets finaux ; ce rapport est hors manifeste. Le diff des trois tests adaptés est décrit ci-dessus (ils étaient déjà présents non suivis avant mission).

## Exécution et preuves

Dossier racine : **`tests/out/v3-selection-completion/`**.

| Commande / preuve | Résultat réel |
|---|---|
| `node node_modules/vitest/vitest.mjs run src/capture` ; `capture-suite-final-2.log` | **21 fichiers, 159 tests PASS**, exit 0 |
| `node node_modules/typescript/bin/tsc --noEmit` ; `tsc-final.log` | exit 0 |
| `cargo check --offline --locked` depuis `app/src-tauri` ; `cargo-check.log` | exit 0, 13 warnings hors delta, pas de release |
| `python app/tests/selection_completion_guard.py` ; `native-guard.log` | **2 tests Rust PASS**, exit 0 |
| `git diff --check` sur les trois sources produit | exit 0 ; avertissement de conversion Git LF/CRLF sur WindowSelect, pas d'erreur whitespace |

Le nouveau test monte deux **vrais composants Overlay** avec transport/OS doublés : Zone directe → rectangle unique sur écran gauche à origine négative → confirmation par barre principale (IPC `finish_area` de l'index propriétaire), véritable action AIO Fenêtre puis nouvel événement génération, source WGC/ombre commandées du principal, transfert de cible dans les deux sens, conservation des options, refus préadmission récupérable, snapshot étranger ignoré, annulation et retrigger, vieux cancel ignoré, admission WGC initiée sur secondaire, terminal erreur et dismissal scellé. Topologie théorique 1920×1080/100 % + 2400×1200/150 %, gauche/haut négatifs. jsdom partage `window` : DPR posé avant les handlers pertinents, pas deux WebView Windows.

La suite existante verte conserve Maj=carré temporaire, Espace=déplacement pendant tracé/reprise, champs texte exclus, ratio persistant, handles, pointercancel/lostcapture, flèches, bascules de mode et réponses tardives. Ces contrats passent par le même composant sur Zone directe ; pas de réimplémentation géométrique.

Le harness Rust extrait les deux prédicats exacts actuels : génération étrangère ou représentation non exacte, caller/index étranger, mauvais domaine, troisième écran non propriétaire, publication du principal, opérations pixel/OCR/scroll/arbitraires et opérations AIO dans Window refusées. Les contrôles frame/target et raccordement de mode sont revus en source, **pas exécutés par ce harness de prédicats**. La variante `--baseline` rejoue le domaine préexistant Window sans AIO et échoue sur l'intention Window manquante (`native-baseline.log`, exit 1). Ce replay natif a été ajouté après le correctif ; le RED avant changement produit est celui du test React, pas une affirmation de TDD natif séparé.

## RED et incidents conservés

- `red.log` : Zone directe ne fournit pas le HUD partagé attendu avant correction (ancien AreaSelect monté).
- Après correction Zone et avant modification Window, `window-red-final.log` : **deux** barres Fenêtre au lieu d'une. C'est le RED concret de duplication Window.
- `window-red.log` intermédiaire : banc changeait DPR après le montage initial, mélangeant 100 % et 150 % dans un geste ; prérequis corrigé dans le banc, oracle physique inchangé.
- `green-attempt.log` : assertions de duplication/transfert/options réussies, puis sélecteur « Annuler » incorrect après erreur (le produit affiche déjà « Fermer ») ; correction du banc uniquement.
- `capture-suite.log` : 21 échecs des anciens doubles Window sans `primary` ni retour `selection_relay` et avec attentes de barres dupliquées. Fixtures mises en accord avec le nouveau contrat ; tous les tests repassés, logs conservés.
- L'outil de lint Rust isolé choisit Rust 2015 et signale les `async fn` préexistantes ; le vrai Cargo check du projet passe. Aucun `cargo fix` lancé.

## Limites et suites

**NON VÉRIFIÉ** : HWND/visibilité réelle, focus Windows et clavier sans clic, AZERTY, gel/pixels natifs, latence de relais, vrais DPI mixtes et ordonnancement entre WebView. Aucun binaire produit reconstruit ni lancé. Les doubles d'admission ne qualifient pas WGC matériel.

Le relais reste une autorité UI, pas une nouvelle transaction native d'acquisition. Le refus busy/consumed se fonde sur le dernier snapshot et n'est pas une garantie atomique contre toute commande déjà transmise. `finish_area` et `all_in_one_choose` restent des IPC historiques non liés eux-mêmes au caller/génération ; les gardes natives d'acquisition existantes ne sont ni affaiblies ni présentées comme renforcées. Les générations/caller/index stricts revendiqués ici concernent le relais UI. Un contrôle natif autorisé sur candidat reconstruit et identifié reste requis avant clôture globale du point 9.
