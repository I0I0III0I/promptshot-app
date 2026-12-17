# S01-R — revue indépendante ciblée

## Avis

Favorable conditionnel au raccordement source de la verticale manuelle assistée, PAS à une livraison native. Aucun défaut nominal d'assemblage/publication démontré par les preuves relues. Un défaut de récupération sur erreur native est identifiable dans le code ci-dessous ; le corriger localement par le propriétaire avant de déclarer le parcours utilisable en cas d'échec. Aucun correctif produit effectué ici.

## R1 — P2 : échec d'affichage après consommation laisse une session active sans commandes visibles

app/src-tauri/src/scroll_capture.rs:108-129 : start détruit la sélection figée, installe Live, émet scroll-started, puis fait `window.show().map_err(...)?`. Contrairement à l'échec d'emit (:125-126), l'échec de show ne retire PAS Live et n'émet PAS scroll-ended. capture.rs:169,178 considère encore cette session comme active et refuse une nouvelle capture. Le React a pu recevoir scroll-started, mais son HUD est dans la fenêtre dont l'affichage vient d'échouer. Le catch de AllInOneHud.tsx:92 ne restaure ni sélection ni visibilité native.

Scénario de reproduction précis : admettre une sélection valide, injecter une erreur à l'unique window.show de start après un emit réussi ; vérifier le retour Err, scroll toujours Some, active=true, fenêtre cachée et nouveau begin refusé. Constat par inspection de la branche réelle ; injection/runtime NON exécutés en S01-R, aucune panne Windows historique attribuée à ce scénario.

Action minimale au propriétaire : traiter l'échec show après admission comme terminaison corrélée de cette Live (retirer uniquement le slot de même génération/caller, clôturer le HUD/flow et informer le renderer), ou garantir une voie de récupération visible. Ne pas rappeler aveuglément end_session sur une nouvelle génération. Ajouter un test d'erreur show à cette frontière, avec les seuls effets Windows doublés ; prouver qu'une nouvelle capture redevient admissible et qu'aucun Quick/historique n'a été publié. Aucune refonte capture/V2 nécessaire.

## Conditions et limites non transformées en bugs

- Manque attendu d'intégration : capture.rs:392-407 définit les quatre handlers ; lib.rs:122-177 ne les enregistre pas. REGISTRATION donne l'insertion exacte, sans nouveau state/dépendance. Coordonner avec F03 avant toute édition lib. Pas de test runtime de commandes absentes.
- Annuler pendant un worker retire la session et filtre le résultat avant Quick (:304-337,359-377), mais ne préempte pas le codec ni le BitBlt GUI. Disponibilité visuelle du bouton ≠ latence native d'annulation prouvée. Les 300 s sont vérifiées à l'entrée step/stop, pas une expiration automatique avec libération des buffers.
- HUD géométriquement hors zone, mode « manuel assisté » et consignes d'acquisition explicites : cohérents et utiles pour une cible immobile à chevauchement exact. HWND, DPI, focus/reprise de défilement de la cible et pixels sans HUD restent à vérifier sur candidat autorisé. Pas de promesse automatique ni universelle.
- Historique scroll : chaîne écriture/allowlist lecture/parse/restauration/filtre cohérente à la lecture. Les deux tests source ne font que rechercher des tokens ; ils ne prouvent pas une transaction persistée/reprise. Faire ce contrôle court lors de la future recette, sans auditer tout V2.

## Preuves et action suivante

Journaux vérifiés : 167 frontend dans le premier run, 165 dans le dernier après retrait des deux contrôles source désormais hors include Vitest ; pas de cumul. 6 tests de politique session, 9 stitcher, 4 codec/relecture frames (les 3 précédents sont inclus). Relecture/recompte S01-R exécuté sortie 0 dans ../tests/out/v3-s01-review/. Aucun test produit relancé, aucune UI/build candidat. Le témoin rustc temporaire exclut run/Builder et ne qualifie pas le générateur.

Suite exécutable : propriétaire corrige/teste seulement R1 ; intégrateur applique les quatre entrées de REGISTRATION après F03, passe tsc/tests ciblés et cargo check du vrai produit, puis demande la recette native courte décrite dans RESULTAT. Pas de scellement, d'installation, de refonte ou d'audit général supplémentaire requis par cette revue.
