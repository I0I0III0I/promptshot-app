# F02 — résultat source et clôture documentaire

## Statut
Tranche taille/opacité/flèches livrée au niveau source ; review ciblée à faire, qualification native NON VÉRIFIÉE. L’arrêt de l’agent à 55 itérations (sortie 1) est une limite d’exécution, pas un échec produit. Cette clôture n’a relancé ni tests, ni build, ni UI et ne modifie que ce rapport. S01-I capture/history, staging, ETAT/DECISIONS et preuves laissés intacts.

## Changements réels et décisions d’implémentation
- `src/pinned/Pinned.tsx` : Slider/Button/TitleBar DS, taille confirmée après réponse native, coalescence des demandes rapides, opacité image seule, réinitialisation, focus clavier et erreurs visibles ; protection après démontage et double fermeture. Flèches réservées à la surface : les sliders/boutons et modificateurs système ne sont pas détournés.
- `src/pinned/pinned.css` : fond transparent limité à `.ps-root.ps-pinned-root`, classe posée/retirée par Pinned ; contrôles sur fond opaque. `src/pinned/Pinned.test.tsx` couvre ces comportements avec IPC simulé et CSS lu du fichier.
- `src-tauri/src/pinned.rs` : `pinned_resize` et `pinned_move`, garde de possession par caller Tauri, aucun label cible fourni par le renderer ; validation des paramètres et dépassements. `src-tauri/src/lib.rs` enregistre ces deux commandes (ne pas attribuer tout son diff V2/V3 à F02). Snapshot original F01 conservé, sans réécriture de PNG ni mutation Quick/projet/export.
- Taille 50–150 %, pas 10, défaut/retour 100 % : choix borné et réversible, non exigence CDC. 100 % signifie client logique 640×480, pas zoom 1:1 des pixels source. Conversion en taille physique avec le DPI natif courant à chaque appel ; image entière via `object-fit: contain`, ratio image préservé, cadre 4:3.
- Opacité 20–100 %, pas 5, défaut/retour 100 % : compromis de réglage et récupération, non exigence CDC ; seule l’image s’atténue, pas les commandes. Le fond transparent est nécessaire pour laisser voir derrière l’image.
- Déplacement 1 pixel physique par flèche, Maj = 10 ; coordonnées négatives conservées. Pas de confinement au moniteur : récupération hors écran et changement réel de DPI restent à qualifier. Verrouillage/clic traversant/tray hors F02, réservés à F03.

## Preuves effectivement disponibles
Tous les logs ci-dessous sont sous `app/tests/out/v3-f02/`. Horaires locaux du 03/11/2026 ; les noms « final/verified/pass » ne garantissent pas un succès.

| Étape | Preuve et résultat lu |
|---|---|
| TDD taille | `size-red.log` : 1 échec/5 succès ; `size-green.log` : 6 succès. |
| TDD contrôles | `controls-red.log` : 3 échecs/7 succès ; `controls-green.log` : 10 succès. |
| TDD Rust | `rust-red.log` : E0425, helpers `display_size`/`nudge` absents ; `rust-green.log`, puis `rust-final.log` : 4 succès, 115 filtrés. Deux tests géométrie/DPI et deux tests de durée de vie F01, pas une suite Rust complète. |
| Admission et compilation Rust | `rust-admission.log` : 1 succès, 118 filtrés ; `rust-check.log` : profil dev terminé en 10,95 s. `rust-final.log` : profil test compilé en 10,72 s, 17 warnings. Ces preuves précèdent les retouches frontend/CSS ; elles ne qualifient pas l’arbre intégré modifié ensuite par S01-I. |
| Premier ensemble frontend | `verification.json` reprend `frontend-all.log` : 82 fichiers, 1028 succès. Manifeste antérieur au dernier test CSS ; il ne scelle pas la source finale et ne contient pas `pinned.css`. |
| Transparence : RED puis corrections | `transparency-red.log` à 22:45:06 : 1 échec/10 succès ; le GREEN intermédiaire `transparency-green.log` ne suffit pas : `frontend-verified.log` à 22:47:35 échoue encore sur le fond, 1 échec/1028 succès. `css-verified.log` à 22:48:52 : 11 succès ciblés. |
| Ensemble ultérieur | `frontend-pass.log` à 22:49:51 : 82 fichiers/1029 succès en 21,66 s, après les modifications de Pinned.tsx (22:47:22) et CSS (22:47:29), mais avant la dernière retouche du test (22:50:40). |
| Dernier test ciblé | `pinned-success.log` à 22:51:01 : 11 succès en 1,86 s, après cette retouche. Suite globale sur le fichier de test final : NON VÉRIFIÉE ; ne pas annoncer 1029 tests exécutés sur la totalité de l’état final. |
| TypeScript | `typecheck-pass.log` à 22:50:17 contient TS2307 sur `node:fs` : ce n’est pas un succès. Source finale utilise `vi.importActual` ; `typecheck-success.log` à 22:50:54 est vide, sans diagnostic, mais n’enregistre ni commande ni code retour : succès de sortie NON VÉRIFIÉ par ce seul fichier. |
| Build frontend ultérieur | `build-success.log` à 22:51:00 : Vite 5.4.21, 307 modules, build terminé en 3,73 s dans `tests/out/v3-f02/frontend-success-dist/`, après la retouche du test. Build frontend réel, pas compilation d’un EXE Windows F02. |

Commandes : les logs conservent les sorties Vitest/Vite/Cargo, mais pas les lignes de lancement complètes ni leurs codes retour. Les commandes exactes (flags, filtres, environnement et redirections) sont donc NON VÉRIFIÉES dans ce corpus ; ne pas les reconstruire et les présenter comme exécutées. `verify.py` est un agrégateur historique, pas une campagne finale ; il ne faut pas le relancer pour actualiser artificiellement `verification.json`. Les résultats RED/GREEN initiaux et l’intégrité historique index/candidat y sont consignés, sans étendre leur portée aux retouches suivantes. `ds-flow.log` contient les contrôles de flux, pas une recette visuelle Windows.

## Limites et prochaine décision
Aucune UI native F02 lancée : transparence WebView/Windows, contrôle au minimum 50 %, focus réel, opacité derrière la fenêtre, répétition des flèches, multi-écrans/DPI, absence d’altération originale en parcours réel, fluidité et mémoire NON VÉRIFIÉS. Les unités Rust et jsdom ne prouvent pas ces propriétés natives. Aucun EXE F02 final identifié dans ces preuves ; le candidat F01 figé n’est pas un candidat F02.

Review F02/F03 : relire les quatre fichiers Pinned et le raccordement minimal lib.rs ; vérifier possession/caller, coalescence/fermeture, portée CSS, géométrie et accessibilité. F03 doit prévoir une récupération hors fenêtre avant tout clic traversant, rollback d’activation et fermeture/déverrouillage accessibles, sans dépendre des contrôles devenus traversants.

Candidat suivant : après review et coordination avec S01-I, figer un état intégré identifié, lever les preuves finales manquantes de façon ciblée, puis produire un nouveau candidat Windows privé avec chemin/SHA256 sans écraser F01. Recette native sérialisée sur mire synthétique : taille/opacité/réinitialisation, contrôle toujours accessible, original inchangé, flèches/Maj, coordonnées négatives et DPI disponibles ; ajouter verrouillage/récupération si F03 intégré. Aucun de ces travaux n’a été lancé pendant cette clôture.
