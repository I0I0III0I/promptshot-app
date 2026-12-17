# Répétition capture défilante — correction source

## Résultat et limite

**Défaut source reproduit RED puis corrigé GREEN** : la visibilité Win32 et le cache `VISIBLE` de Tao divergeaient à la retraite du premier HUD. Le second `window.show()` pouvait être un no-op alors que le DOM défilant était prêt. Correction minimale dans **`src-tauri/src/scroll_capture.rs` seulement** : cacher aussi par le framework à la fin/annulation de la session corrélée, en conservant le hide natif immédiat.

**Pas de qualification native du correctif.** Aucun lancement d'application, UI desktop, build release, installation ni nouvelle répétition physique. L'ordre est démontré dans le code et rejoué avec les fonctions produit et des doubles explicites ; les caches Tao historiques n'ont pas été observés dans I02. La validation HWND sur un futur candidat reste nécessaire. Les résultats pixels historiques I02 ne sont ni réécrits ni étendus.

## Sources et diagnostic

Lus : `GOAL_V3.md`, `V3_I02_NATIVE.md`, sources capture/Overlay/ScrollCapture/AllInOne, résultats session02 et session03 I02.

- `session03/probe-040.json` : séquence réelle `scroll-started(1,horizontal)` → `first,moved,moved` → `scroll-ended(1)` → `capture-done` → `scroll-started(2,vertical)`. Au dernier état, `overlay-1`, viewport **460×220**, bouton Acquérir actif.
- `session03/hud-inventory-vertical-40.json` : les deux HWND « sélection » sont cachés, avant cleanup. Cela exclut une simple absence de DOM, sans révéler le cache framework.
- Session02 : deuxième axe refusé au contrôle d'unicité du HUD ; pas d'inventaire suffisant pour une attribution native plus fine. Pas de troisième essai brut.
- `analysis.json` dans la nouvelle feuille atteste que **le hash source RED de scroll_capture.rs correspond exactement au source-before I02**, et que **Cargo.lock correspond aussi**. Source RED : `97e08b2ca16853a618ed0ddc3eb94798562dbf312fd616307eee4c8973b5bf6f`.

Hypothèses confrontées :

1. **Cache framework / Win32 divergent** : prédiction d'un premier show effectif, puis hide physique sans reset du cache, puis second show sans effet. Confirmée au niveau source et au témoin de frontière RED.
2. **Cleanup React tardif qui cache le nouvel HUD** : `Overlay.tsx` filtre les générations, `AllInOneHud.tsx` ne ferme pas le HUD sur la réponse tardive scroll_start, `ScrollCapture.tsx` ne transmet aucun hide au démontage. Les tests complémentaires avec deux vrais Overlay et réponse stop tardive passent. Aucun événement natif historique ne permet toutefois d'exclure toute course imaginable.
3. **Refus show / admission / panne du collecteur** : aucune erreur native show retenue et session2 effectivement admise ; la panne de profils Annoter est distincte. Un refus show injecté est testé : retrait de la génération admise et `scroll-ended`, sans HUD restant. Ce test ne prouve pas le retour show du processus historique.

### Chaîne d'ordre exacte

Avant correction :

1. `capture.rs::show_overlay` montre les sélections par `screen::place(..., true)` (Win32), sans modifier le cache Tao.
2. `scroll_capture::start` valide sélection/génération/caller, place le HUD, appelle `end_session` (hide Win32 de tous les overlays), installe Live et publie `scroll-started`, puis **`window.show()`** sur le seul initiateur.
3. Premier show : cache Tao initial false → true, fenêtre native montrée.
4. Succès stop : callback GUI vérifie `is_current(id, owner)`, retire Live, puis **`screen::hide` seulement** sur son owner. Cancel vérifie aussi id+caller, retire Live et cache pareil. Cache Tao reste true.
5. Sélection suivante : Win32 montre les overlays, puis start les cache. Deuxième `window.show()` demande true → true : cache inchangé, HWND encore caché.
6. React consomme `scroll-started(2)` normalement et prépare son DOM, indépendamment de ce no-op HWND.

Implémentations du cache local, toutes hashées dans `analysis.json` :

- `tauri-runtime-wry-2.12.3/src/lib.rs:263` : `send_user_message` traite immédiatement sur le thread principal ; `:3380-3381` traduit Show/Hide en `window.set_visible(true/false)`.
- `tao-0.34.8/src/platform_impl/windows/window.rs:164-171` : `set_visible` change `WindowFlags::VISIBLE` via `WindowState::set_window_flags`.
- `window_state.rs:172-181` : ancien/nouveau flags puis `apply_diff` ; `:315-335` retourne immédiatement si le diff est vide, avant ShowWindow ; `:420-423` hide quand le nouveau flag n'est pas visible.
- `screen.rs:166-168` : le hide brut appelle seulement `ShowWindow(SW_HIDE)`. Le gestionnaire Windows Tao inspecté ne resynchronise pas VISIBLE via WM_SHOWWINDOW.

**Attribution proportionnée : bug produit source concret et atteignable, cohérent avec la répétition native retenue ; pas une preuve directe de la valeur du cache dans les deux processus historiques.** Aucune limite de cible/stitcher ne justifie ces deux HWND cachés. La panne du banc de profils ne produit pas cette chaîne de visibilité.

## Correctif et périmètre

`hide_hud(&WebviewWindow)` appelle désormais `window.hide()` puis conserve `screen::hide(hwnd)` comme fermeture native immédiate/repli. Utilisé exactement à deux endroits : succès stop après retrait de la session correspondante, et cancel après vérification de génération/caller et retrait. Le reset du cache framework est ainsi effectué **avant toute nouvelle admission** sur le GUI ; aucune minuterie, attente, tâche différée ni show global n'est ajoutée.

Les filtres existants id+owner, le flag cancellation, les workers, les pixels, le stitcher, l'encodage et l'unique publication Quick sont inchangés. Aucun fichier produit pinned/history/Quick, Overlay, lib ou capture.rs modifié par cette mission. Les changements dirty préexistants de branche `v3` sont conservés ; aucun commit/reset/push.

## Tests et commandes exécutées

Cwd racine : `C:/Users/<utilisateur>/Documents/PromptShot`. Logs et sources extraites neuves sous **`app/tests/out/v3-scroll-repeat-fix/`**.

| Commande | Exit / résultat | Preuve |
|---|---|---|
| `python -B app/tests/scroll_repeat_boundary.py red` | **101**, compilation 0 ; **2 FAIL / 3 PASS** | `red.txt`, `red.json`, `red-boundary.rs` |
| `python -B app/tests/scroll_repeat_boundary.py green` | **0**, compilation 0 ; **5 PASS** | `green.txt`, `green.json`, `green-boundary.rs` |
| Depuis app : `node node_modules/vitest/vitest.mjs run src/capture/ScrollCapture.test.tsx src/capture/ScrollHorizontal.test.tsx src/capture/WindowTerminal.integration.test.tsx src/capture/WindowAdmission.integration.test.tsx` | **0**, 25 tests | `frontend.txt` |
| Même commande avec `src/capture/ScrollRepeat.test.tsx` ajouté | **0**, **27 tests / 5 fichiers** | `frontend-final.txt` |
| Depuis app : `node node_modules/typescript/bin/tsc --noEmit` | **0**, sortie vide | `tsc.txt` |
| Depuis app : `cargo check --offline --locked --manifest-path src-tauri/Cargo.toml` | **0**, dev check ; 11 warnings de code existant, pas un build release | `cargo-check.txt` |
| `git diff --check -- app/src-tauri/src/scroll_capture.rs app/src/capture/ScrollRepeat.test.tsx app/tests/scroll_repeat_boundary.py` | **0** ; fichiers nouveaux non suivis non couverts par le diff Git | sortie commande |

Témoin Rust : extraction des fonctions **réelles et inchangées** `start`, `cancel`, `is_current`, `gui`, `region`, `bounds` et du bloc réel de visibilité stop-success ; après correction, extraction aussi du helper `hide_hud`. Les seules adaptations sont la visibilité Rust pour l'appel du test et la qualification du helper dans le bloc extrait. **Tauri, HWND/Win32, cache VISIBLE, géométrie, état de sélection externe et émission transport sont doublés.** Le callback stop complet, les workers et Quick ne sont pas exécutés par ce témoin.

RED exact : répétition après stop et après cancel → `(false,false)` au lieu de `(true,false)`. GREEN : ces deux parcours passent ; caller étranger et annulation ancienne ne cachent pas la nouvelle session ; refus show retire la session admise. Ordre GREEN retenu : `win32.hide → framework.show → framework.hide → win32.hide → win32.hide → framework.show`.

Tests React complémentaires : **deux vrais composants Overlay**, consommation du sibling, stop terminal puis nouvelle génération, réponse stop tardive, anciens terminaux/progrès, annulation puis retrigger et axe admis immuable. Ils étaient déjà verts côté React : ce sont des protections de frontière, pas le RED causal du défaut HWND.

## Fichiers de cette mission

- Modifié : `src-tauri/src/scroll_capture.rs` (deux appels et un helper).
- Créés : `tests/scroll_repeat_boundary.py`, `src/capture/ScrollRepeat.test.tsx`, ce rapport.
- Preuves neuves : `tests/out/v3-scroll-repeat-fix/` (RED/GREEN, logs check/TS/Vitest, manifeste d'analyse/hashes). `product.patch` et `minimal-change-verification.json` attestent que l'inversion de ces seuls deux remplacements et du helper retrouve **exactement le SHA256 RED/I02** : aucun autre changement dans le fichier produit. Les feuilles session02/session03 et source-before I02 ne sont pas écrites par les commandes de cette mission.

## Risques et restant

- **À qualifier nativement sur un candidat reconstruit autorisé** : répétition stop et cancel, seul HWND initiateur visible, siblings cachés, saisie clavier, axes vertical/horizontal, cancellation pendant worker. Aucun de ces critères n'est promu PASS natif par les doubles.
- `window.hide()` conserve une erreur ignorée, comme les opérations de fermeture précédentes ; le hide Win32 reste assuré au même endroit. Un échec du dispatch framework pourrait laisser le cache divergent : aucun tel échec n'est établi historiquement. La correction dépend du traitement GUI synchrone attesté dans le runtime actuel.
- Le test extrait ne valide pas les pompes de messages/reentrances réelles de WebView2/Tao. Le check produit compile le vrai helper et ses usages, pas la visibilité réelle.
- Le lint automatique signale deux écarts rustfmt déjà présents dans scroll_capture.rs (ordre des imports et ligne Manual::with_axis) ; pas de reformatage hors périmètre. Cargo check émet des warnings existants ; aucune revendication de suite Rust globale verte.
- Pas de retest pixels ni export : ces chemins sont inchangés et les preuves historiques restent historiques. Pas de modification ETAT/DECISIONS ni installation personnelle.
