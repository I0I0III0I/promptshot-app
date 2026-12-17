# V3 — revue indépendante récupération native et DWM

## Verdict

**Corrections requises avant feu vert au candidat natif de récupération.** Le chemin nominal est cohérent, mais la destruction réentrante du secours peut perdre définitivement la commande indépendante, et une fermeture soumise interdit ensuite toute récupération de la flottante encore vivante. L'admission d'une commande déjà ouverte ne garantit pas non plus son accès visible/topmost.

Revue limitée à cette fonctionnalité : aucune certification générale, aucune interaction Windows, aucun build/install/kill/commit/reset/push. Aucun fichier produit, ETAT ou DECISIONS modifié. Les scénarios d'erreur ci-dessous sont établis par les branches source ; ils ne sont **pas** présentés comme des reproductions physiques sur HWND.

## Preuves effectivement exécutées

Dossier : `tests/out/v3-pinned-recovery-review/`.

- `python tests/out/v3-pinned-recovery-review/run_review.py` : exit 0.
  - SHA256 relus : **10/10** fichiers identiques à `tests/out/v3-pinned-recovery/source-receipt.json` ; détail dans `source-receipt-check.json`.
  - Vitest direct, sans lifecycle npm : **26 tests / 2 fichiers passent**, `vitest.log`.
  - Exécutable de tests Rust **déjà présent**, exécuté directement sans Cargo/build : `src-tauri/target/debug/deps/promptshot_lib-b2868af8f3363a52.exe pinned:: --nocapture` ; **10 tests passent**, `rust-existing-binary.log`.
  - Commandes et codes de retour : `execution.json`.
- `python tests/out/v3-pinned-recovery-review/static_checks.py` : exit 0, **4 contrôles source** passent ; `static-checks.log`. Ce sont des constats de câblage des défauts décrits, pas quatre tests de bon fonctionnement natif.
- Dépendance Tauri/Wry locale inspectée pour vérifier la sémantique de dispatch. SHA256 de cette source et du binaire de tests dans `dependency-binary-receipt.json`.

Limite de provenance : les dix sources correspondent au reçu de l'implémentation ; le nom du binaire correspond au log Rust fourni, mais aucun reçu original du SHA256 de cet exécutable ne lie indépendamment ses octets à ces sources. Sa réexécution ne remplace pas un nouveau build autorisé. Le premier essai de commande Python de collecte a eu une erreur de syntaxe avant toute exécution ; le script corrigé ci-dessus a ensuite terminé normalement.

## Défauts à corriger

### R1 — P1 : `run_on_main_thread` ne diffère pas le secours ; destruction réentrante perdue

**Localisation :** `src-tauri/src/pinned_recovery.rs:33-41,45-58` ; `src-tauri/src/pinned.rs:223-226,232-243`.

Le commentaire « Queue out of the WndProc » n'est pas vrai avec le runtime exact en cache :

- `tauri-2.12.5/src/app.rs:496-500` délègue au runtime ;
- `tauri-runtime-wry-2.12.3/src/lib.rs:2626-2627` appelle `send_user_message(Message::Task(...))` ;
- `lib.rs:263-271` traite immédiatement le message si l'appel est déjà sur le thread principal ; `lib.rs:3182` exécute `task()`.

**Repro de frontière / séquence source :** une flottante est verrouillée ou en cours de verrouillage ; pendant une mutation native qui réentre dans le traitement Windows, le HWND de récupération subit un `WM_NCDESTROY` inattendu. Le WndProc retire immédiatement `recovery_hwnd`. Son prétendu callback différé exécute alors `recover_all` en ligne. `change_locked` voit `mutating == true`, refuse chaque déverrouillage ; les erreurs sont jetées par `let _ = recover_all`. Le verrouillage extérieur peut ensuite réussir, ou d'autres propriétaires restent verrouillés. `sync` voit un nombre de verrous non nul et retourne sans recréer le secours. Résultat : verrous vivants, `recovery_hwnd == None`, aucune reprise différée. Le tray reste un secours possible ; **la commande indépendante promise n'existe plus**.

**Correction précise :** utiliser un vrai mécanisme différé (message applicatif posté ou file drainée après sortie de la mutation), pas `run_on_main_thread` comme garantie de différé. Mémoriser une demande de récupération pendant `mutating`, la traiter après libération de la garde, et conserver un état d'erreur/retry si un déverrouillage refuse. Avant de publier un nouveau verrou, revalider la présence du secours ou annuler ce verrou. Les callbacks doivent rester liés à la génération/au HWND attendu pour ne pas nettoyer un remplaçant.

**Test manquant :** dans l'orchestrateur réel, injecter la destruction du secours pendant la mutation, avec deux propriétaires ; vérifier qu'après sortie il n'existe jamais de verrou sans secours utilisable ni déverrouillage confirmé. Les tests actuels vérifient la révision des propriétaires, pas cette interaction WndProc/runtime/garde.

### R2 — P2 : une fermeture soumise rend le propriétaire vivant irrécupérable

**Localisation :** `src-tauri/src/pinned.rs:80-82,230,249-260,265-272` ; témoin actuel `src-tauri/src/pinned_state_tests.rs:17-20`.

**Repro de frontière :** verrouiller une flottante, soumettre « Fermer toutes les flottantes », puis retenir/retarder l'événement `Destroyed` après acceptation de `win.close()`. Le propriétaire passe à `closing = true` tout en restant verrouillé et vivant. Cliquer le bouton indépendant, sa croix (`WM_CLOSE`), ou « Rendre les flottantes interactives » au tray : tous passent par `change_locked` et refusent **avant** l'appel natif de déverrouillage. Réessayer « Fermer toutes » renvoie silencieusement `Ok(())` sans nouvelle tentative puisque `closing` est déjà vrai.

La commande de secours reste visible, mais elle ne peut plus rendre cette fenêtre interactive. La conservation correcte de l'original jusqu'au `Destroyed` ne justifie pas d'interdire le hit-test de secours. Le test Rust actuel confirme explicitement ce refus ; il passe, mais encode la mauvaise propriété de sécurité pour ce cas.

**Correction précise :** interdire un nouveau *lock* en fermeture, pas le *déverrouillage d'urgence* d'un propriétaire encore attribué. Autoriser ce dernier sans libérer son original ; conserver la révision et la garde de génération. Une fermeture restée pendante doit permettre un retry explicite ou retourner un état réellement « en attente », pas un faux succès de nouvelle fermeture. Ne pas détruire le secours tant qu'un propriétaire encore verrouillé subsiste.

**Test manquant :** close accepté sans `Destroyed`, puis récupération par bouton et croix ; le bit traversant doit être retiré et confirmé pour tous les HWND encore vivants. Répéter avec deux propriétaires, dont un seul en fermeture.

### R3 — P2 : réutiliser la commande n'en vérifie ni le topmost ni l'accès à l'écran

**Localisation :** `src-tauri/src/pinned_recovery.rs:67-75,109-119`.

**Repro géométrique :** la commande existe déjà après un premier lock ; la déplacer entièrement hors zone utile, ou retirer le moniteur où elle est placée ; verrouiller ensuite une deuxième flottante sur un écran restant. La branche `existing` appelle `SetWindowPos` avec `SWP_NOMOVE | SWP_NOSIZE`. Aucun `GetWindowRect`, intersection avec une zone de travail ou reclamp n'est fait. `IsWindowVisible` reste vrai pour une fenêtre hors écran, donc le verrou est admis sans commande directement accessible.

**Frontière topmost :** le retour de `SetWindowPos(...HWND_TOPMOST...)` est ignoré et `verify` ne relit pas `WS_EX_TOPMOST`. Une remise au-dessus refusée peut donc être annoncée comme succès si les autres propriétés sont satisfaites. Ce défaut de contrôle est avéré dans la source ; aucun échec physique de SetWindowPos n'a été injecté ici.

**Correction précise :** à chaque réutilisation, vérifier le rectangle contre la topologie actuelle, le replacer/clamp si nécessaire, contrôler le retour de `SetWindowPos` puis relire l'état topmost et la géométrie. Si cette admission échoue, refuser le *nouveau* verrou sans perturber les propriétaires déjà verrouillés ni leur secours. Prévoir aussi la récupération après changement de topologie pendant qu'aucun nouveau lock n'arrive.

Le rapport d'implémentation déclare déjà l'absence de gestion à chaud de topologie (`V3_PINNED_RECOVERY.md:54`) : c'est une limite honnête, pas une preuve d'accès utilisateur suffisant. La géométrie initiale négative/DPI est bien testée, contrairement à cette réutilisation.

## Points satisfaisants et portée exacte

- Commande native distincte du HWND transparent : classe privée, bouton enfant, PID/classe contrôlés ; pas d'IPC libre de cible ajouté. Le clic normal est routé vers tous les propriétaires attribués, pas vers un scan de préfixes de fenêtres étrangères.
- `prepare_lock` impose `ensure_visible` avant la mutation ; refus d'affichage avant mutation = aucun lock natif. `change_locked` force le retour interactif après échec d'une tentative de lock ; un rollback refusé conserve un état conservateur verrouillé. Il n'y a pas de faux succès retourné sur ce chemin.
- `apply_cursor_style` conserve les bits non concernés et fait write/readback/rollback ; déverrouiller ne dépend pas d'un nouvel affichage du secours. Les vrais échecs Windows de rollback ne sont toutefois pas injectés dans les tests exécutés.
- Nombre de verrous issu des propriétaires ; unlock/destruction du dernier conduit au nettoyage. Deux propriétaires, destruction idempotente, révision réentrante, close distinct de Destroyed couverts au niveau état. Le raccord `lib.rs:113-120` libère uniquement au `Destroyed`.
- Labels monotones, originaux liés aux propriétaires, accès injecté par Tauri ; pas de cible renderer arbitraire. `RecoveryData` conserve une ownership locale pendant les échecs de création, transfère après réussite, puis libère au `WM_NCDESTROY`. La destruction normale retire le handle avant `DestroyWindow`, évitant de traiter ce nettoyage comme une destruction inattendue.
- Géométrie initiale calculée dans la zone de travail, origines négatives et échelles contrôlées, écran trop petit refusé. Cela ne vérifie pas physiquement les HWND multi-DPI.
- La croix de la commande n'effectue pas une destruction aveugle : elle demande normalement le retour interactif. Elle garde la commande si un unlock échoue. **R1/R2 sont les trous dans cette intention**, pas une fermeture nominale qui détruirait systématiquement le secours.

## DWM : voie réelle, aucune preuve visuelle

`src-tauri/src/pinned.rs:280-306` appelle bien `DwmExtendFrameIntoClientArea`, puis `DwmSetWindowAttribute(38,3)` et relit la valeur. Un résultat positif signifie **admission API**, pas pixels de verre établis. Le rapport existant distingue correctement ces deux choses.

Sur refus, la fonction renvoie `false`, demande backdrop NONE et marge zéro ; le composant choisit `.ps-pinned--solid` et affiche l'aide de secours (`Pinned.tsx:127,163`, `pinned.css:4-5`). Pas de `backdrop-filter` ni d'affirmation de flou du bureau dans cette voie. Les deux retours de nettoyage DWM sont ignorés (`pinned.rs:301-303`) : on peut affirmer « nettoyage demandé », **pas « absence de backdrop restaurée et confirmée »**. Ajouter un diagnostic serait utile ; le fond CSS solide reste le fallback prévu même si le nettoyage natif refuse.

Aucune recette pixels DWM, transparence WebView2, déplacement, contraste, Tab/espace/lecteur d'écran, superposition réelle, click-through physique ou récupération depuis une cible sous-jacente n'a été faite. Le booléen `nativeGlass` ne doit pas devenir une preuve visuelle dans une clôture ultérieure.

## Suite bornée recommandée

Corriger R1–R3 et ajouter les petits tests de frontières indiqués. Ensuite seulement, sur candidat neuf autorisé et lié aux sources : clic réel à travers une flottante vers une cible SYNTH, retour par bouton indépendant et par sa croix sans utiliser la flottante, deux verrous, fermeture pendante/destruction réentrante, placement après retrait d'écran, puis comparaison DWM admis/refusé. Aucun de ces essais UI n'a été exécuté ni implicitement validé par cette revue.
