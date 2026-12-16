# F01 — implémenter Quick → Épingler → fenêtre flottante → Fermer

Racine C:/Users/<utilisateur>/Documents/PromptShot, arbre courant v2 dirty à préserver intégralement. Lire app/GOAL_V3.md, app/PLAN_V3.md §Premier ticket, règles projet et skills desktop-app-development/test-driven-development pertinents. Tu es l'unique agent autorisé à modifier le code produit actuellement. Le repérage parallèle ne fait que lire et écrire V3_REPERAGE_TECHNIQUE.md.

Résultat : action Épingler depuis Quick, fenêtre native indépendante always-on-top affichant l'original, fermeture sans perte du Quick/projet et snapshot survivant à fermeture/éviction de la carte. Erreur d'ouverture visible, anti-double-clic, cleanup possédé, aucun historique/export modifié. Pas de taille/opacité/flèches/clic traversant dans F01.

Écritures autorisées : nouveaux app/src/pinned/Pinned.tsx et tests, app/src-tauri/src/pinned.rs ; raccordements app/src/route.ts, route.test.ts, main.tsx, quick/QuickAccess.tsx et tests, src-tauri/src/quick.rs et lib.rs. Autre fichier indispensable (capabilities par ex.) : modification minimale justifiée dans ton rapport ; pas de refonte. Ne pas modifier DS généré ou kit source. Lire les définitions et appels avant édition. Réutiliser composants DS et possession snapshot existante, sans exposer des données d'une autre fenêtre par ID arbitraire. Fenêtre née/fermée/échec : mémoire détenue puis libérée correctement.

Méthode : tests ciblés RED puis implémentation et GREEN, build/typecheck frontend et cargo check offline/locked pertinent. Réutiliser harness Rust existant si nécessaire, pas en créer un générique. Les tests IPC mock ne prouvent pas le natif : noter explicitement recette native à faire dans campagne séparée. Ne pas lancer UI personnelle ou recette native concurrente. Pas de commit, push, reset, nettoyage ni installation. Ne change pas modèle/effort et ne délègue pas.

Budget : 25 minutes / 55 itérations ; priorité à une tranche intégrée testable plutôt qu'un long rapport. Deux échecs sans progrès : diagnostiquer produit/outillage puis rendre le blocage précis et les modifications préservées. Si une commande shell refusée, préférer outils directs, ne pas désactiver approbations.

Livrer app/V3_F01_RESULTAT.md : fichiers modifiés, décisions/options/risques, commandes exécutées et résultats réels, preuve RED/GREEN, reste non vérifié, prochain contrôle natif concret. Ne pas modifier ETAT_V3/DECISIONS_V3 (coordinateur propriétaire). Résumé final bref. Ne jamais annoncer fonctionnalité nativement qualifiée sans exécution native.
