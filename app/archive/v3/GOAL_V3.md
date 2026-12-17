# Goal V3 — Avancé

## Mandat et résultat
Créer et livrer PromptShot V3 selon docs/cahier_des_charges_V3.md : captures flottantes (épingler, premier plan, taille, opacité, flèches, verrouillage traversant), capture défilante verticale puis horizontale. Intégrer dans l'application existante, produire un candidat Windows exécutable et un rapport de preuves puis demander la validation finale de I0I0III0I. Nouvelle autorisation explicite de démarrer V3 ; clôtures V1/V2 et réserves acceptées conservées.

## Orchestration et moyens
- Astra exclusivement orchestrateur : cadrage, attribution, arbitrages, suivi et lecture des preuves ; code, diagnostic technique, tests et revue délégués à GPT Sol 6.1 (`gpt-6.1-sol`, openai-codex), jamais Astra par repli silencieux.
- Effort low pour inventaire/contrats simples, medium pour développement et diagnostic ordinaires ; high uniquement sur difficulté démontrée (assemblage, DPI, concurrence), avec raison consignée. Pas de Pro, xhigh ou modèle plus coûteux par habitude.
- Deux agents simultanés par défaut, missions courtes : contexte exact, résultat, fichiers autorisés, commande/preuve de sortie, borne d'effort. Écritures disjointes ; recettes natives sérialisées.
- Toute décision substantielle consigne besoin, options, bénéfice attendu, coût/risque, mesure ou preuve, limite et réversibilité dans DECISIONS_V3.md. Hypothèses étiquetées ; pas de mesures inventées.
- Priorité à une tranche utilisateur exécutable. Après deux cycles sans nouvelle capacité prouvée, réorienter ; ne pas multiplier les prérequis ou reconstruire un banc générique.

## Contraintes proportionnées
- Tauri 2, React, TypeScript, Konva ; Windows 11 ; 100 % local. Réutiliser le design/promptshot-ui et les références existantes, pas de nouveau design arbitraire.
- Préserver capture/éditeur/export/.pshot, historique et réglages V1/V2. Ne rouvrir une réserve acceptée que pour une régression V3 observée ou une dépendance directe. Ne pas présenter une réserve acceptée comme conformité testée.
- Conserver tous les changements existants (staging inclus). Aucun reset, nettoyage global, commit, push ou changement de branche destructif. Sources, preuves, documents et éventuels worktrees dans le dossier mère PromptShot ; ne pas partir d'un HEAD ancien ignorant les modifications V2.
- Fixtures synthétiques uniquement ; aucun contenu de 360 Capital. Pas de purge externe, réseau à l'usage, installation système, registre, association ou remplacement de l'application personnelle sans autorisation spécifique. Ne pas arrêter ses processus.
- Mesures réelles : temps d'ouverture/capture, mémoire et fluidité représentative ; comparer aux réserves V1/V2 sans imposer rétroactivement leurs seuils non atteints comme blocage global.
- Distinguer systématiquement BUG PRODUIT, LIMITE WINDOWS/APPLICATION CIBLE, PANNE DU BANC, NON VÉRIFIÉ. Reproduction minimale et comparaison sans instrumentation avant attribution si pertinente. Une panne de preuve ne démontre pas une panne produit ; ne pas masquer un défaut produit comme environnemental.
- Garde-fous centrés sur données, confidentialité, perte de travail et utilisation fluide. Pas de scellement ou certification exhaustive bloquant les tranches indépendantes. Contrôles ciblés réutilisant les preuves non affectées. Deux tentatives de diagnostic infructueuses déclenchent une décision, pas une boucle.

## Livraison vérifiable
Plan V3 traçable aux critères du cahier des charges ; tests ciblés et build réel ; recettes natives synthétiques sur candidat identifié par chemin et SHA256 : flottante, clic traversant avec récupération accessible, fermeture, multi-écrans/DPI disponibles ; défilement vertical et horizontal avec contrôle du contenu assemblé, fin, annulation, limites explicites des cibles. Vérifier intégration vers les parcours d'édition/export prévus, non-régression pertinente et absence de perte de données. Revue indépendante des changements à risque (données, isolation, fichiers) ; revue ciblée ordinaire pour le reste.
Rapport RAPPORT_V3.md : livré, preuves exécutées, écarts, non vérifié, limites et chemin de lancement. Ne pas annoncer achevé sur seuls tests unitaires ou rapport d'agent non vérifié. La validation finale appartient à I0I0III0I ; pas de V4 automatique.

## Arrêts utiles
Demander seulement arbitrage métier indispensable, autorisation sensible ou dépendance réellement indisponible ; avancer sur le reste. Un résultat de diagnostic ou un inventaire n'est pas la livraison V3. Boucle de conversation bornée, reprise au jalon avec état court ; aucune promesse d'exécution après arrêt du runtime.
