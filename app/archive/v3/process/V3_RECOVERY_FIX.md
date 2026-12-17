# V3 — corrections récupération R1 / R2 / R3

## Résultat

Les trois défauts de la revue sont corrigés au niveau source, avec RED/GREEN exécutés et compilation réussie. **Aucune recette physique HWND ni qualification utilisateur.** Aucun lancement de PromptShot, interaction bureau, installation, arrêt de processus, release, commit, reset ou push. Les autres deltas dirty/stagés sont conservés ; ni tray/lib, ni ETAT/DECISIONS, ni interface renderer modifiés par cette correction.

## Delta produit

### R1 — destruction réentrante

- Suppression de l'hypothèse « run_on_main_thread diffère sur le GUI » dans le WndProc : bouton, croix et destruction inattendue enregistrent une demande de récupération.
- La demande reste pendante pendant une mutation. `with_mutation` libère la garde **avant** de drainer, y compris quand l'action retourne une erreur. Le drain est borné à une tentative, non réentrant ; un refus conserve le bit pending pour un retry explicite. Pas de boucle de sécurité générale ni de timer.
- `prepare_lock` réadmet le secours après la mutation native, laquelle peut pomper les messages Windows. Un échec de cette seconde admission rejoint le rollback natif existant ; un rollback refusé conserve l'état conservateur verrouillé.
- `sync` tente de recréer un secours absent si des propriétaires restent verrouillés après un refus de récupération. Le secours notification reste indépendant. Une impossibilité OS simultanée d'afficher ET de déverrouiller n'est pas transformée en succès garanti.
- Le WndProc clone l'AppHandle avant toute récupération et ne relit pas sa donnée après un appel susceptible de détruire le HWND. Destruction inattendue liée au couple HWND/génération ; admission et restitution après refus de DestroyWindow ne doivent pas écraser un remplaçant.

### R2 — close accepté sans Destroyed

- `closing` interdit un nouveau lock, **pas** le déverrouillage d'un propriétaire encore vivant ; révision et attribution restent contrôlées.
- La fermeture marque l'intention avant l'appel natif, sans conserver de mutex pendant l'appel ; un refus restaure l'intention précédente. La garde de mutation est aussi utilisée autour de la fermeture et draine ensuite une récupération réentrante.
- Un retry explicite resoumet réellement `close()`, même si une demande précédente est encore pendante. Ses erreurs ne sont plus masquées par un retour Ok anticipé.
- L'original reste détenu jusqu'au seul `Destroyed`, y compris après unlock, close accepté ou close refusé.

### R3 — réutilisation/reclamp/topmost

- À chaque admission, y compris réutilisation, la zone de travail est relue via MonitorFromWindow/GetMonitorInfoW et le DPI de la flottante est relu ; la commande est replacée dans cette zone courante. Les flags NOMOVE/NOSIZE ont disparu de ce chemin.
- Le résultat de SetWindowPos(HWND_TOPMOST) est contrôlé ; GetWindowRect et WS_EX_TOPMOST sont relus et comparés à la cible. Un refus interdit le nouveau lock sans déverrouiller arbitrairement les autres propriétaires.
- WM_DISPLAYCHANGE / WM_SETTINGCHANGE demandent une remise en place événementielle, sans attendre un nouveau lock. En cas de refus, demande de retour interactif plutôt qu'une admission optimiste. Ce raccord n'est pas une preuve de diffusion effective des messages Windows sur une machine multi-écrans.

## Fichiers de cette correction

- `src-tauri/src/pinned.rs`
- `src-tauri/src/pinned_recovery.rs`
- `src-tauri/src/pinned_state_tests.rs`
- `src-tauri/src/pinned_recovery_tests.rs`
- `tests/recovery_fix_run.py` : exécution directe et conservation des sorties/codes, sans lifecycle npm.
- `V3_RECOVERY_FIX.md` et preuves nouvelles `tests/out/v3-recovery-fix/`.

## Preuves exécutées

Chaque exécution est conservée intégralement dans `<nom>.log`, avec commande, cwd et exit code dans `<nom>.json`. Commandes depuis `app/`, sauf Cargo depuis `app/src-tauri/`. Le runner commun est `python tests/recovery_fix_run.py <nom> <commande...>`.

| Nom | Commande exécutée | Résultat |
|---|---|---|
| `r1-red` | `cargo test --offline --locked --lib pinned::recovery::tests::destruction_reentrant -- --nocapture` | **101**, admission après destruction absente : assertion fonctionnelle échoue |
| `r1-green` | `cargo test --offline --locked --lib pinned:: -- --nocapture` | **0**, 12 tests passent |
| `r2-red` | `cargo test --offline --locked --lib pinned::state_tests::actual_owner -- --nocapture` | **101**, unlock refusé : « fermeture en cours » |
| `r2-retry-red` | `cargo test --offline --locked --lib pinned::state_tests::accepted_close -- --nocapture` | **101**, retry masqué par faux succès |
| `r3-red` | `cargo test --offline --locked --lib pinned:: -- --nocapture` | **101**, refus SetWindowPos ignoré ; 13 autres tests passent, dont les deux cas R2 corrigés |
| `rust-final` | `cargo test --offline --locked --lib pinned:: -- --nocapture` | **0**, **16 tests passent** |
| `cargo-check-final` | `cargo check --offline --locked` | **0** |
| `tsc` | `node node_modules/typescript/bin/tsc --noEmit` | **0** |
| `vitest` | `node node_modules/vitest/vitest.mjs run src/pinned` | **0**, **26 tests / 2 fichiers** |

Les tests compilent les fonctions réelles de préparation/admission, la table des propriétaires, la garde de mutation, le drain pending, le close et la garde HWND/génération. Les appels Windows/Tauri nécessitant une UI sont remplacés **uniquement aux frontières** par des closures synchrones en mémoire : destruction pendant mutation et dispatch GUI immédiat, deux propriétaires, refus d'un unlock puis retry après Destroyed d'un autre propriétaire, close accepté sans Destroyed puis close refusé et nouveau retry, maintien de l'original, destruction idempotente, ancien HWND réutilisé avec génération différente, refus de placement/topmost et rectangle hors écran. Le seam de placement a d'abord conservé le comportement historique permissif (résultat ignoré), câblé au chemin de réutilisation, pour observer RED avant contrôle strict GREEN.

Les avertissements Cargo préexistants hors pinned restent visibles dans les logs (21 pour lib test, 13 pour check) ; aucun échec de compilation. Le message « SYNTH unlock refusal » de `rust-final.log` est l'injection attendue du test de retry, pas un échec produit.

## Portée exacte / restant

- Vérification source et compilation uniquement : pas de clic traversant physique, clic bouton/croix HWND, fermeture Windows réellement retenue, retrait physique d'écran, DPI Windows ou ordre Z réellement observé.
- Les tests synchrones ne prétendent pas exécuter Tauri/Wry ni son WndProc Windows : ils éprouvent les frontières source réelles avec la sémantique immédiate identifiée par la revue. Le raccord des messages et les appels natifs restent à qualifier sur candidat neuf autorisé.
- Aucun changement DWM : les limites visuelles et les retours de nettoyage DWM de la revue restent hors périmètre.
- Les logs et le reçu de sources dans le même dossier sont les preuves de cette correction, distinctes des preuves historiques conservées.
