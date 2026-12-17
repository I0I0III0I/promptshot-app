# V3 — F01 : résultat de réalisation

## Statut

Tranche intégrée au code courant : Quick → Épingler → fenêtre indépendante always-on-top → Fermer. Tests source et compilation frontend/Rust PASS. Qualification native : NON VÉRIFIÉE, aucune application graphique lancée dans cette mission. Ni F01 nativement qualifié, ni V3 terminé.

## Fichiers touchés par cette mission

Nouveaux :
- `src/pinned/Pinned.tsx` : original, barre de titre DS et fermeture indépendante ; erreurs de lecture/image/fermeture visibles.
- `src/pinned/Pinned.test.tsx` : 5 tests DOM avec frontière IPC simulée.
- `src-tauri/src/pinned.rs` : propriétaire de snapshots, admission, création/affichage, lecture et fermeture liées à l'identité Tauri de l'appelant.

Raccordements minimaux sur l'arbre V2 existant :
- `src/route.ts`, `src/route.test.ts` : rôle exact `pinned`, voisin rejeté.
- `src/main.tsx` : montage Pinned dans PsRoot avec synchronisation du thème existante.
- `src/quick/QuickAccess.tsx`, `src/quick/QuickAccess.test.tsx` : bouton DS Épingler ; même verrou synchrone, suspension du minuteur et erreur persistante/réessai que les actions existantes ; conservation de la carte après succès.
- `src-tauri/src/quick.rs` : snapshot des seules cartes actives, réutilisant EditorSnapshot et Arc des octets ; accès PNG au niveau crate ; trois tests de possession/admission.
- `src-tauri/src/lib.rs` : état Pinned, trois commandes et libération au véritable événement Destroyed.
- Ce rapport `V3_F01_RESULTAT.md`.

Aucune modification de capabilities, CSP, dépendances, historique, export, projet, DS généré ou kit source nécessaire. Les modifications antérieures de ces domaines restent dans l'arbre ; elles ne sont pas attribuées à F01. Aucun commit/push/reset/nettoyage/installation. Aucun agent délégué. Aucun changement de modèle/effort. ETAT_V3 et DECISIONS_V3 laissés au coordinateur. Le repérage parallèle n'a pas été modifié.

## Décisions, alternatives et risques

1. Source : original Quick immuable, pas le rendu composé d'un éditeur. `active_snapshot` lit seulement `items`, pas les captures fermées ni les documents d'autres fenêtres. Le backend refuse Quick-extra, hub, editor et pinned comme appelants d'Épingler. Un ID disparu avant admission échoue sans consommation.
2. Possession : état Pinned distinct, réutilisant le type de snapshot existant et ses Arc sans recopier les PNG natifs. Identités `pinned-N` non réutilisées ; snapshot attribué AVANT création WebView, sans verrou pendant création/affichage. Une fermeture Quick ou une éviction de ses piles ne supprime pas la source détenue par la flottante. Aucun rattachement au propriétaire HWND Quick.
3. Lecture : `pinned_read` sans ID ni label fourni par le renderer ; la fenêtre injectée par Tauri détermine son seul snapshot. PNG original transporté en data URI via base64 déjà disponible. Alternative protocole image écartée pour ne pas introduire de route à ID global ni modifier CSP/capabilities. Coût : chaîne base64 transitoire, copie IPC et image décodée côté WebView ; mémoire/latence réelles non mesurées. Le protocole Quick antérieur n'est pas refondu ; les pins ne sont pas ajoutés à son lookup global.
4. Fenêtre : création asynchrone IPC, always_on_top(true), décorations natives désactivées, TitleBar DS, déplacement par sa région de titre, taille initiale fixe 640×480 unités logiques, image entière en contain. Cette taille est un choix initial réversible, pas un contrôle F02 ; aucun réglage de taille/opacité, flèches ou clic traversant. Entrée taskbar conservée pour retrouver la flottante. Thème existant réutilisé. Conformité visuelle et topmost effectif restent à tester nativement.
5. Échecs/cleanup : échec de build → retrait de la réservation ; échec show → tentative de destruction de cette seule fenêtre et erreur retournée au Quick. Destroyed libère l'entrée exacte, de manière idempotente. CloseRequested n'efface pas les octets prématurément. Si show ET destruction OS échouent, l'erreur comporte le cleanup et la possession reste associée à la fenêtre encore existante : aucune fausse affirmation de libération. Ce double refus Windows n'est pas injecté dans les tests exécutés.
6. Fermeture : commande liée au seul appelant possédant un snapshot ; aucun quick_close/project_* appelé depuis Pinned. Erreur de fermeture visible et action réessayable ; verrou anti-double-clic côté composant. La fermeture d'une flottante ne modifie pas un document ouvert. La persistance des flottantes après arrêt du processus n'est pas demandée ni implémentée.

## Commandes et preuves réelles

Toutes les commandes de test/build ci-dessous depuis `C:/Users/<utilisateur>/Documents/PromptShot/app`, sans les lifecycles npm pretest/prebuild qui régénèrent le DS. Outils installés réutilisés, aucun téléchargement.

### RED puis GREEN

- `node node_modules/vitest/vitest.mjs run src/route.test.ts src/quick/QuickAccess.test.tsx`
  - RED : 3 échecs / 28 réussites. Route pinned retournait hub ; bouton Épingler absent, donc les deux parcours occupation/échec ne pouvaient pas cliquer.
- `node node_modules/vitest/vitest.mjs run src/route.test.ts src/quick/QuickAccess.test.tsx src/pinned/Pinned.test.tsx`
  - Après raccordement Quick/route : 31 tests réussis ; nouveau module Pinned encore absent (échec de résolution d'import, pas une preuve comportementale).
- `node node_modules/vitest/vitest.mjs run src/pinned/Pinned.test.tsx`
  - Avec composant vide préparant le test : RED comportemental, 4 échecs / 1 réussite ; notamment aucun appel pinned_read, image/alerte/fermeture absentes.
- Même sélection route/Quick/Pinned après implémentation : GREEN, 36 tests / 3 fichiers. Un test supplémentaire de conservation de carte a ensuite été ajouté et inclus dans la suite finale.
- `cargo test --manifest-path src-tauri/Cargo.toml --offline --locked --lib pinned -- --nocapture`
  - Premier passage RED de compilation : 7 erreurs attendues (module Pinned et active_snapshot absents). Ce passage ne prouve pas un comportement de fenêtre.
  - Après implémentation : 2 tests de possession réussis.
- `cargo test --manifest-path src-tauri/Cargo.toml --offline --locked --lib pin_admission -- --nocapture`
  - RED comportemental de l'admission extraite : 1 test échoué, assertion de refus d'un appelant autre que Quick ; corrigé et raccordé à la commande effective, puis GREEN dans la suite ci-dessous.

### Vérification finale

- `node node_modules/vitest/vitest.mjs run` : PASS, 82 fichiers, 1023 tests. Quick : 24 ; route : 8 ; Pinned : 5. Suite complète exécutée deux fois (1022 puis 1023 après ajout de la conservation explicite de carte). Avertissement Node ExperimentalWarning sur localStorage observé, non masqué.
- `node node_modules/typescript/bin/tsc --noEmit` : PASS, sortie 0, aucun diagnostic.
- `node node_modules/vite/bin/vite.js build` : PASS, 306 modules transformés, dernière exécution 1,85 s ; frontend réel écrit dans `dist/` (pas un EXE Windows de livraison).
- `cargo test --manifest-path src-tauri/Cargo.toml --offline --locked --lib quick::editor_lifetime_tests -- --nocapture` : PASS, 20 tests, 97 filtrés. Dont les 3 ajouts F01 : survivance à éviction et libération du dernier Arc des octets, rollback de réservation sans consommation Quick, refus des appelants/IDs réservés à l'éditeur. Les autres tests du filtre vérifient notamment la rétention éditeur, restauration et codecs synthétiques existants.
- `cargo check --manifest-path src-tauri/Cargo.toml --offline --locked` : PASS, exécuté après les derniers changements Rust ; 7 warnings dans les modules antérieurs, aucun dans Pinned. Les tests lib émettent 17 warnings d'imports/code inutilisés existants. Aucun cargo fix lancé.
- `node node_modules/tsx/dist/cli.mjs ../design/promptshot-ui/tests/appFlow.test.ts` : PASS, toutes les lignes de cas retournent `ok`.
- `git diff --check -- src/route.ts src/route.test.ts src/main.tsx src/quick/QuickAccess.tsx src/quick/QuickAccess.test.tsx src-tauri/src/quick.rs src-tauri/src/lib.rs` : PASS.
- Inventaires `git status --short`, `git diff --stat`, `git diff --cached --stat` lus. Le staging conserve ses six fichiers antérieurs ; aucune commande de staging effectuée. Statut ciblé DS/design/capabilities/tauri.conf : aucune modification signalée. Le diff depuis HEAD comprend les changements V2 préexistants, il ne mesure pas le seul delta F01.

Outillage : execute_code Python refusé en mode single-query ; lectures/patchs directs utilisés ensuite, approbations inchangées. Un patch multi-fichiers a été refusé atomiquement pour contexte ambigu, puis réappliqué avec contexte précis. Les contrôles automatiques de patch Rust utilisent implicitement Rust 2015/du formatage et signalent async/fmt ; le véritable Cargo edition 2021 compile et teste correctement. Aucun formatage global entrepris.

## Limites de preuve et prochain contrôle natif

NON VÉRIFIÉ : création réelle WebView/affichage, style HWND topmost, titre/drag/focus/clavier, taille/DPI/multi-écrans, décodage et fidélité visuelle du PNG dans WebView, fermeture OS/Destroyed effectif, absence de fuite de processus/mémoire après cycles, panne de création/show/destroy réelle, impact mémoire/latence. Les tests React doublent l'IPC ; les tests Rust de possession exercent les structures réelles sans App ni fenêtre. Le test nommé failed_pinned_creation vérifie explicitement retain/forget (rollback de réservation), pas une panne injectée de WebviewWindowBuilder. Aucun BUG PRODUIT natif ni LIMITE WINDOWS/APPLICATION CIBLE attribué faute d'exécution. Pas de nouveau banc générique créé.

Prochaine campagne séparée, sérialisée et autorisée :
1. Construire via le CLI Tauri normal un candidat privé (identifier single-instance distinct, profil/config/historique privés), sans régénérer DS ; publier chemin et SHA256 de l'EXE et ne pas lancer l'installation personnelle.
2. Injecter une mire PNG synthétique avec pixels opaques/transparents connus et conserver un document synthétique édité non enregistré. Depuis la vraie carte Quick, double-cliquer Épingler : une seule fenêtre, son HWND distinct, always-on-top effectif et image originale entière attestés.
3. Fermer la carte Quick, puis dépasser sa rétention fermée avec d'autres captures synthétiques ; recontrôler les octets/image de la première flottante. Épingler une seconde capture et fermer la première par le vrai bouton DS ; attester destruction du seul HWND et maintien de la seconde, du Quick restant et du document non enregistré.
4. Fermer la seconde par Alt+F4 ; contrôler la disparition réelle et la libération après quelques cycles, sans appeler de nettoyage par nom d'image. Comparer mémoire du même arbre détenu avant/après sans annoncer de seuil non mesuré.
5. Refuser une ouverture à la frontière possédée dans le banc existant adapté si possible : erreur Quick visible, carte/projet intacts, reprise possible et aucune réservation orpheline. Garder distincts refus simulé et vraie panne OS. Vérifier aussi le DPI/topologie disponibles, les autres restant NON VÉRIFIÉS.

Les commandes de vérification exécutées ne produisent pas une qualification native et aucune campagne native n'a été consommée dans F01.
