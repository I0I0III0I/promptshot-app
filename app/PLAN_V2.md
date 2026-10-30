# Plan V2 — Présenter et retrouver

Source : GOAL_V2.md et docs/cahier_des_charges_V3.md. Branche v2 ; réserves V1 non rouvertes.

| Étape | Livrable | Test de sortie | Statut |
|---|---|---|---|
| 1 | Inventaire des écrans DS, points d'entrée, format .pshot et capacités natives OCR ; état initial préservé | Carte sources/références, suites de référence, limites explicites | En cours |
| 2 | Modèle d'arrière-plan versionné, géométrie et compositeur export/projet compatibles | Ancien projet sans fond inchangé ; marges/ratio/alignement/transparence et confidentialité sur raster synthétique | À faire |
| 3 | Background tool complet : 20 fonds, personnel, préréglages et Auto Balance | Parcours UI DS, undo/redo, persistance, exports aux dimensions attendues, assets locaux | À faire |
| 4 | Fenêtre avec fond / transparente, ombre activable | Fenêtre synthétique possédée, capture et export alpha/ombre vérifiés sans prétendre isoler toute app tierce | À faire |
| 5 | All-In-One et routage du raccourci | Sélection modes, taille physique, ratio, mémoire sélection, multi-écrans et annulation/clavier | À faire |
| 6 | Stockage privé historique 30 jours et purge sûre | Tests borne exacte, dates futures/invalides, suppression limitée, symlinks/traversée ; .pshot et fichiers externes intacts | En cours : politique8tests, stockage/ACL21tests ; revue puis purge restantes |
| 7 | UI historique : restaurer/supprimer/filtrer | Recette clavier, erreurs, vide, restauration native et persistance après relance privée | À faire |
| 8 | OCR bilingue et QR locaux intégrés | Anglais + français accentué, QR valides/invalides, erreurs/langues indisponibles, copie texte et aucune dépendance réseau d'exécution | En cours : moteur et commandes OCR revus ; UI/arbitrage et QR restants |
| 9 | Intégration réglages/projets/sorties et revue | Tests complets frontend/Rust et build ; revue des sources ; compatibilité .pshot V1 et export confidentiel | À faire |
| 10 | Recette finale native/visuelle et livraison | Parcours V2 clair/sombre, accessibilité, non-régression, SHA candidat, rapport final et validation I0I0III0I | À faire |

## Cadence
Ne pas déclarer une étape achevée sur des tests d'un sous-module seul. Des sous-tranches peuvent être commitées et documentées. Une absence de spécification visuelle ou d'autorisation système ne bloque pas les étapes indépendantes. Les détails techniques d'Auto Balance et ombre seront tirés des modèles avant implémentation ; pas d'algorithme métier inventé silencieusement.
