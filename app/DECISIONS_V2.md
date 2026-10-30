# Décisions V2

## Démarrage autorisé
I0I0III0I : « Créé un goal pour la v2 comme on a fait pour la v1 et commence la v2 ». Branche v2 créée depuis v1 sans reset ni déplacement des changements existants. GOAL_V2.md et PLAN_V2.md définissent le mandat et les critères. Ne pas commiter les restes V1 par inadvertance.

## OCR bilingue
Le §2.1 du cahier contient une ancienne mention anglais seul, contredite par tableau V2, §4, test d'acceptation et mandat final GOAL_V1.md : anglais ET français retenus. Moteur à déterminer d'après les capacités locales et sans réseau à l'exécution.

## Réserves héritées et sécurité
Ne pas réouvrir réseau/délai/mémoire acceptés ; les garder identifiés. Aucune nouvelle autorisation registre/installateur/reboot, aucune fonction V3. L'app personnelle actuellement lancée n'est pas une cible de tests ni de cleanup. La purge historique ne doit jamais effacer les projets utilisateur, y compris les originaux référencés par une entrée.

## Première tranche
Inventaire des modèles/composants existants et des points d'intégration avant modification produit. Commencer ensuite par le modèle et le compositeur d'arrière-plan, afin que l'UI ne soit jamais un panneau factice sans rendu/export/projet.

## Inventaire arrière-plan et compatibilité initiale
Inventaire réel : `tests/out/v2-start/background-inventory.md`. Les références décrivent le panneau, les20 fonds et9 alignements, mais leur aperçu CSS (56px/78%) n'est pas un contrat de résolution raster ; Auto Balance ne fait que basculer un booléen. Pas de rendu arbitraire implémenté. Nouveau test de caractérisation `src/editor/backgroundCompatibility.test.ts` :4 cas JSON/RGBA V1, rotations/reflets, crop fractionnaire et confidentialité après réouverture. Coordinateur a relancé ces4 tests et TypeScript : succès. Les508 tests/13 parcours annoncés par l'agent restent dans ses logs ; aucune étape V2 complète ni recette native déduite.

OCR : préflight lecture seule Windows retourne en-US et fr-FR, voir `tests/out/v2-start/ocr-capabilities.md`. Poursuivre la tranche OCR indépendante pendant la résolution du contrat raster, sans installation de langues ni mutation de l'app personnelle.

## Politique historique retenue et vérifiée isolément
Rétention fixe glissante UTC de30×24h : conserve exactement30jours, éligibilité au-delà seulement. Date de capture initiale inchangée à la restauration ; dates futures/invalides ou horloge invalide conservées avec anomalie, jamais réparées en zéro. Identifiants canoniques32hex minuscules, sans normalisation. Le module pur `src-tauri/src/history_policy.rs` n'a ni IO ni autorité de suppression. Coordinateur a compilé avec `rustc --test -D warnings` et relancé les8 tests :8 réussis. Pas encore d'intégration, de stockage ou de purge qualifiée ; étapes6/7 restent ouvertes.

## OCR réel bilingue : sous-module validé, revue avant intégration
`src-tauri/src/ocr.rs` compilé par le banc isolé `tests/native-ocr` avec windows0.62.2 en cache, sans modifier Cargo produit ni lib.rs. Le coordinateur a relancé les6 tests offline/locked : succès, dont reconnaissance exacte de « SYNTH English local OCR » et « SYNTH été français déjà Noël », ainsi que requêtes répétées/concurrentes. Un crash WinRT initial0xc0000005 et une fixture française mal encodée restent archivés ; correction de lease MTA process-wide et du générateur documentée dans `tests/out/v2-ocr/summary.md`. Revue indépendante demandée avant intégration du module. API bloquante à déporter hors thread UI, sans annulation/délai maximum OS garantis ; pas encore d'interface, copie texte ou QR. Aucun audit réseau global revendiqué.

## Progression OCR et stockage — sans clôture de fonctionnalité
Défaut création thread OCR corrigé après revue : erreur typée, pool borné,12tests relancés parent ; contre-revue approuvée et empreintes concordantes. Commandes Tauri et adaptateur frontend ensuite ajoutés : rendu final/crop/confidentialité seulement, rejet alpha non opaque, traitement hors thread UI. Revue `tests/out/v2-ocr-integration-review/review.json` approuve le code non visuel ; pas de qualification IPC WebView/UI. Parent a relancé4tests front et TypeScript avec succès. Références OCR anglais seul contredisent demande bilingue : adaptation visuelle soumise à I0I0III0I, réponse encore absente ; ne pas traiter les continuations automatiques comme cet accord.

Stockage historique : module non intégré `history_store.rs`, création/lecture/écriture bornées, publication par marqueur vide exclusif après synchronisation des assets ; données restent sous staging, pas de renommage avec relâchement dangereux des pins. ACL protégée current-user-only créée atomiquement, contrôle de réouverture ;21tests au reçu ACL et témoins inchangés, SHA source/reçu recalculés par parent. Revue sécurité en cours. Aucun effacement/purge implémenté et aucune garantie contre même compte malveillant/administrateur, chiffrement ou coupure électrique. Scan128 entrées sans pagination et contraintes ASCII locales restent des limites à lever avant intégration générale.

Arbitrage arrière-plan également demandé : conserver résolution capture et agrandir fond pour ratio/marges, ou sortie fixe adaptée. Sans réponse, ne pas inventer de contrat raster ni présenter les tests de compatibilité V1 comme arrière-plan V2 livré.
